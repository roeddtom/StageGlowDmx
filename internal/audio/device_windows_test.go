package audio

import (
	"encoding/binary"
	"errors"
	"math"
	"testing"
)

func TestSharedCaptureHandlesVariableCallbackSizes(t *testing.T) {
	s := &sharedStream{
		free: make(chan []float64, 2), samples: make(chan []float64, 2),
		fault: make(chan error, 1), done: make(chan struct{}),
	}
	for i := 0; i < 2; i++ {
		s.free <- make([]float64, maxSharedFrames)
	}
	frames := maxSharedFrames + 123
	data := make([]byte, frames*4)
	for i := 0; i < frames; i++ {
		binary.LittleEndian.PutUint32(data[i*4:], math.Float32bits(0.25))
	}
	s.onData(data, uint32(frames))
	for _, want := range []int{maxSharedFrames, 123} {
		samples, err := s.ReadSamples()
		if err != nil || len(samples) != want || samples[0] != 0.25 {
			t.Fatalf("capture chunk: length %d, error %v", len(samples), err)
		}
	}
}

func TestSharedCaptureReportsQueueOverrun(t *testing.T) {
	s := &sharedStream{
		free: make(chan []float64, 1), samples: make(chan []float64, 1),
		fault: make(chan error, 1), done: make(chan struct{}),
	}
	s.free <- make([]float64, maxSharedFrames)
	s.onData(make([]byte, (maxSharedFrames+1)*4), maxSharedFrames+1)
	if err := <-s.fault; !errors.Is(err, errAudioOverrun) {
		t.Fatalf("capture overrun = %v", err)
	}
}
