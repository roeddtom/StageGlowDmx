package audio

import (
	"errors"
	"math"
	"sync"
	"testing"
	"time"
)

func TestTempoDetectorPulseTrainsAndSilence(t *testing.T) {
	for _, bpm := range []float64{60, 90, 120, 150, 180} {
		var onsets []float64
		for i := 0; i < 16; i++ {
			onsets = append(onsets, float64(i)*60000/bpm)
		}
		if got := estimateTempo(onsets, bpm); math.Abs(got-bpm) > 2 {
			t.Fatalf("estimate %v BPM = %v", bpm, got)
		}
	}
	d := newDetector()
	var got float64
	for tms := 0.0; tms < 12000; tms += 20 {
		energy := 0.001
		if math.Mod(tms, 500) < 40 {
			energy = 0.1
		}
		if bpm := d.sample(tms, energy, 120); bpm != 0 {
			got = bpm
		}
	}
	if got != 120 {
		t.Fatalf("pulse train tempo = %v", got)
	}
	for tms := 12000.0; tms < 20000; tms += 20 {
		if bpm := d.sample(tms, 0.001, 120); bpm != 0 {
			t.Fatalf("silence invented tempo %v", bpm)
		}
	}
}

type fakeStream struct {
	mu     sync.Mutex
	frame  int
	closed chan struct{}
	once   sync.Once
}

func (s *fakeStream) Rate() int { return 48000 }
func (s *fakeStream) Close() error {
	s.once.Do(func() { close(s.closed) })
	return nil
}
func (s *fakeStream) ReadSamples() ([]float64, error) {
	s.mu.Lock()
	start := s.frame
	s.frame += 960
	s.mu.Unlock()
	if start >= 48000*20 {
		<-s.closed
		return nil, errors.New("closed")
	}
	samples := make([]float64, 960)
	for i := range samples {
		t := float64(start+i) / 48000
		phase := math.Mod(t, 0.5)
		if phase < 0.10 {
			samples[i] = 0.5 * math.Exp(-phase*25) * math.Sin(2*math.Pi*90*t)
		}
	}
	return samples, nil
}

func TestHostCaptureFollowsAndStops(t *testing.T) {
	s := &fakeStream{closed: make(chan struct{})}
	updated := make(chan float64, 1)
	m := New(func(bpm float64) {
		select {
		case updated <- bpm:
		default:
		}
	}, func() float64 { return 100 })
	m.open = func(string) (stream, error) { return s, nil }
	if err := m.Start("input", "kick"); err != nil {
		t.Fatal(err)
	}
	select {
	case bpm := <-updated:
		if math.Abs(bpm-120) > 3 {
			t.Fatalf("host tempo = %v", bpm)
		}
	case <-time.After(15 * time.Second):
		t.Fatal("host capture did not follow synthetic beat")
	}
	m.Stop()
	deadline := time.Now().Add(time.Second)
	for m.Status().State != "off" {
		if time.Now().After(deadline) {
			t.Fatal("capture did not stop")
		}
		time.Sleep(time.Millisecond)
	}
}

func TestStopDuringOpening(t *testing.T) {
	s := &fakeStream{closed: make(chan struct{})}
	opening := make(chan struct{})
	release := make(chan struct{})
	m := New(func(float64) {}, func() float64 { return 120 })
	m.open = func(string) (stream, error) {
		close(opening)
		<-release
		return s, nil
	}
	if err := m.Start("input", "kick"); err != nil {
		t.Fatal(err)
	}
	<-opening
	m.Stop()
	close(release)
	deadline := time.Now().Add(time.Second)
	for m.Status().State != "off" {
		if time.Now().After(deadline) {
			t.Fatal("stopped opening did not finish")
		}
		time.Sleep(time.Millisecond)
	}
	select {
	case <-s.closed:
	default:
		t.Fatal("late-opened device was not closed")
	}
}
