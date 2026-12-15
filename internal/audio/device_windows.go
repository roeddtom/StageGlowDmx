package audio

import (
	"encoding/binary"
	"errors"
	"fmt"
	"math"
	"runtime"
	"sync"
	"time"

	ma "github.com/intermernet/gominiaudio"
)

const sharedRate = 48000
const sharedFrames = sharedRate / 50
const maxSharedFrames = 4096

var errAudioOverrun = errors.New("audio analysis could not keep up with the input")

type sharedStream struct {
	free    chan []float64
	samples chan []float64
	fault   chan error
	done    chan struct{}
	stopped chan struct{}
	once    sync.Once
}

func openDevice(id string) (stream, error) {
	if err := validateDevice(id); err != nil {
		return nil, err
	}
	if len(id) > len(ma.DeviceID{}) {
		return nil, errors.New("audio input identifier is too long")
	}
	s := &sharedStream{
		free: make(chan []float64, 32), samples: make(chan []float64, 32), fault: make(chan error, 1),
		done: make(chan struct{}), stopped: make(chan struct{}),
	}
	for i := 0; i < cap(s.free); i++ {
		s.free <- make([]float64, maxSharedFrames)
	}
	ready := make(chan error, 1)
	go s.run(id, ready)
	if err := <-ready; err != nil {
		return nil, err
	}
	return s, nil
}

func (s *sharedStream) run(id string, ready chan<- error) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	defer close(s.stopped)
	ctx, err := ma.InitContext([]ma.Backend{ma.BackendWASAPI}, nil)
	if err != nil {
		ready <- fmt.Errorf("initialize Windows audio: %w", err)
		return
	}
	defer ctx.Uninit()
	var deviceID ma.DeviceID
	copy(deviceID[:], id)
	cfg := ma.DeviceConfigInit(ma.DeviceTypeCapture)
	cfg.SampleRate = sharedRate
	cfg.PeriodSizeInFrames = sharedFrames
	cfg.Capture.DeviceID = &deviceID
	cfg.Capture.Format = ma.FormatF32
	cfg.Capture.Channels = 1
	dev, err := ma.InitDevice(ctx, cfg, ma.DeviceCallbacks{
		Data: func(_ *ma.Device, _, input []byte, frames uint32) {
			s.onData(input, frames)
		},
	})
	if err != nil {
		ready <- fmt.Errorf("open Windows audio input: %w", err)
		return
	}
	defer dev.Uninit()
	if err = dev.Start(); err != nil {
		ready <- fmt.Errorf("start Windows audio input: %w", err)
		return
	}
	ready <- nil
	<-s.done
}

func (s *sharedStream) onData(input []byte, frames uint32) {
	if uint64(frames)*4 > uint64(len(input)) {
		select {
		case s.fault <- errors.New("audio input delivered an invalid buffer"):
		default:
		}
		return
	}
	for offset := 0; offset < int(frames); {
		n := min(maxSharedFrames, int(frames)-offset)
		select {
		case buf := <-s.free:
			buf = buf[:n]
			for i := range buf {
				v := float64(math.Float32frombits(binary.LittleEndian.Uint32(input[(offset+i)*4:])))
				if math.IsNaN(v) || math.IsInf(v, 0) {
					v = 0
				}
				buf[i] = v
			}
			select {
			case s.samples <- buf:
			default:
				s.free <- buf[:cap(buf)]
				select {
				case s.fault <- errAudioOverrun:
				default:
				}
				return
			}
		default:
			select {
			case s.fault <- errAudioOverrun:
			default:
			}
			return
		}
		offset += n
	}
}

func (s *sharedStream) Rate() int { return sharedRate }

func (s *sharedStream) ReadSamples() ([]float64, error) {
	timer := time.NewTimer(2 * time.Second)
	defer timer.Stop()
	select {
	case buf := <-s.samples:
		samples := append([]float64(nil), buf...)
		s.free <- buf[:cap(buf)]
		return samples, nil
	case err := <-s.fault:
		return nil, err
	case <-s.done:
		return nil, errors.New("audio input stopped")
	case <-timer.C:
		return nil, errors.New("audio input stopped delivering samples")
	}
}

func (s *sharedStream) Close() error {
	s.once.Do(func() { close(s.done) })
	<-s.stopped
	return nil
}
