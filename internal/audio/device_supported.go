//go:build linux || windows

package audio

import (
	"encoding/binary"
	"errors"
	"fmt"
	"math"
	"runtime"

	capture "github.com/tphakala/go-audio-capture"
)

func Devices() ([]Device, error) {
	inputs, err := capture.Devices()
	if err != nil {
		return nil, err
	}
	devices := make([]Device, 0, len(inputs))
	counts := make(map[string]int)
	for _, input := range inputs {
		counts[input.ID]++
	}
	for _, input := range inputs {
		id, stable := input.ID, input.IDStable
		if counts[id] > 1 {
			id, stable = input.PortID, input.PortID != ""
		}
		devices = append(devices, Device{ID: id, Name: input.Name, Stable: stable})
	}
	return devices, nil
}

type captureStream struct {
	input          *capture.Stream
	format         capture.Format
	rate, channels int
	buf            []byte
}

func validateDevice(id string) error {
	devices, err := Devices()
	if err != nil {
		return err
	}
	for _, device := range devices {
		if device.ID == id && device.Stable {
			return nil
		}
	}
	return fmt.Errorf("selected audio input is missing or has no stable identifier; refresh inputs in setup")
}

func openExclusiveDevice(id string) (stream, error) {
	if err := validateDevice(id); err != nil {
		return nil, err
	}
	return openCandidates(id, runtime.GOOS, capture.Open)
}

func openCandidates(id, osName string, open func(capture.Config) (*capture.Stream, error)) (stream, error) {
	formats := []capture.Format{capture.FormatS16LE, capture.FormatF32LE, capture.FormatS32LE}
	if osName == "linux" {
		formats = append(formats, capture.FormatS243LE, capture.FormatS24LE)
	}
	var last error
	for _, rate := range []int{48000, 44100} {
		for _, channels := range []int{1, 2} {
			for _, format := range formats {
				input, err := open(capture.Config{Device: id, Rate: rate, Channels: channels, Format: format})
				if err != nil {
					var badFormat *capture.BadFormatError
					var badRate *capture.BadRateError
					if !errors.As(err, &badFormat) && !errors.As(err, &badRate) {
						return nil, fmt.Errorf("could not open audio input: %w", err)
					}
					last = err
					continue
				}
				if err = input.Start(); err != nil {
					_ = input.Close()
					return nil, err
				}
				period := input.Negotiated().PeriodFrames
				if period <= 0 || period > rate*2 {
					_ = input.Close()
					return nil, fmt.Errorf("audio input reported an invalid buffer size")
				}
				return &captureStream{input: input, format: format, rate: rate, channels: channels,
					buf: make([]byte, period*channels*format.BytesPerSample())}, nil
			}
		}
	}
	return nil, fmt.Errorf("could not open audio input at 44.1 or 48 kHz: %w", last)
}

func (s *captureStream) Rate() int    { return s.rate }
func (s *captureStream) Close() error { return s.input.Close() }

func (s *captureStream) ReadSamples() ([]float64, error) {
	frames, err := s.input.Read(s.buf)
	if err != nil {
		return nil, err
	}
	samples := make([]float64, frames)
	size := s.format.BytesPerSample()
	for frame := 0; frame < frames; frame++ {
		for channel := 0; channel < s.channels; channel++ {
			b := s.buf[(frame*s.channels+channel)*size:]
			var value float64
			switch s.format {
			case capture.FormatS16LE:
				value = float64(int16(binary.LittleEndian.Uint16(b))) / 32768
			case capture.FormatS32LE:
				value = float64(int32(binary.LittleEndian.Uint32(b))) / 2147483648
			case capture.FormatF32LE:
				value = float64(math.Float32frombits(binary.LittleEndian.Uint32(b)))
			case capture.FormatS243LE, capture.FormatS24LE:
				v := int32(b[0]) | int32(b[1])<<8 | int32(b[2])<<16
				value = float64(v<<8>>8) / 8388608
			}
			if !math.IsNaN(value) && !math.IsInf(value, 0) {
				samples[frame] += value / float64(s.channels)
			}
		}
	}
	return samples, nil
}
