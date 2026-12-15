// Package audio captures a host input only after an explicit operator request.
package audio

import (
	"errors"
	"math"
	"sync"
	"time"
)

type Device struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Stable bool   `json:"stable"`
}

type Status struct {
	State string `json:"state"`
	Error string `json:"error"`
	Level int    `json:"level"`
	Beat  bool   `json:"beat"`
	Focus string `json:"focus"`
}

type stream interface {
	ReadSamples() ([]float64, error)
	Rate() int
	Close() error
}

type session struct {
	mu        sync.Mutex
	stream    stream
	canceled  bool
	closeOnce sync.Once
}

func (s *session) attach(input stream) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.canceled {
		return false
	}
	s.stream = input
	return true
}

func (s *session) stop() {
	s.mu.Lock()
	s.canceled = true
	input := s.stream
	s.mu.Unlock()
	if input != nil {
		s.close()
	}
}

func (s *session) close() {
	s.closeOnce.Do(func() { _ = s.stream.Close() })
}

type Manager struct {
	mu         sync.Mutex
	status     Status
	current    *session
	open       func(string) (stream, error)
	tempo      func(float64)
	currentBPM func() float64
}

func New(tempo func(float64), currentBPM func() float64) *Manager {
	return &Manager{status: Status{State: "off", Focus: "kick"}, open: openDevice, tempo: tempo, currentBPM: currentBPM}
}

func (m *Manager) Status() Status {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.status
}

func (m *Manager) Start(device, focus string) error {
	if device == "" {
		return errors.New("select a host audio input in setup")
	}
	if focus != "kick" && focus != "snare" && focus != "full" {
		return errors.New("invalid microphone rhythm focus")
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.current != nil {
		return errors.New("microphone is already active or stopping")
	}
	s := &session{}
	m.current = s
	m.status = Status{State: "opening", Focus: focus}
	go m.run(s, device, focus)
	return nil
}

func (m *Manager) Stop() {
	m.mu.Lock()
	s := m.current
	if s != nil {
		m.status.State = "stopping"
		m.status.Level, m.status.Beat = 0, false
	}
	m.mu.Unlock()
	if s != nil {
		go s.stop()
	}
}

func (m *Manager) run(s *session, device, focus string) {
	input, err := m.open(device)
	if err != nil {
		m.finish(s, err)
		return
	}
	if !s.attach(input) {
		_ = input.Close()
		m.finish(s, nil)
		return
	}
	var runErr error
	defer func() {
		s.close()
		m.finish(s, runErr)
	}()
	m.mu.Lock()
	if m.current == s && m.status.State == "opening" {
		m.status.State = "listening"
	}
	m.mu.Unlock()
	detector := newDetector()
	rate := input.Rate()
	step := rate / 50
	var pending []float64
	var frames int64
	lastUpdate := math.Inf(-1)
	lastBeat := math.Inf(-1)
	lastRead := time.Now()
	for {
		chunk, readErr := input.ReadSamples()
		now := time.Now()
		if readErr != nil {
			runErr = readErr
			return
		}
		if now.Sub(lastRead) > 2*time.Second {
			detector = newDetector()
			pending = nil
			lastBeat = math.Inf(-1)
		}
		lastRead = now
		pending = append(pending, chunk...)
		for len(pending) >= fftSize {
			t := float64(frames) * 1000 / float64(rate)
			flux, level := detector.spectrum(pending[:fftSize], rate, focus)
			reference := m.currentBPM()
			bpm := detector.sample(t, flux, reference)
			m.mu.Lock()
			if m.current != s || m.status.State == "stopping" {
				m.mu.Unlock()
				return
			}
			m.status.Level = level
			m.status.Beat = t-detector.lastOnset < 150
			if bpm != 0 {
				lastBeat = t
				m.status.State = "following"
				if t-lastUpdate >= 5000 && math.Abs(bpm-reference) >= 2 {
					if math.Abs(bpm-reference) <= 10 {
						bpm = math.Round(reference*0.6 + bpm*0.4)
					}
					m.tempo(bpm)
					lastUpdate = t
				}
			} else if t-lastBeat > 4000 {
				m.status.State = "listening"
			}
			m.mu.Unlock()
			pending = pending[step:]
			frames += int64(step)
		}
	}
}

func (m *Manager) finish(s *session, err error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.current != s {
		return
	}
	stopping := m.status.State == "stopping"
	m.current = nil
	m.status.Level, m.status.Beat = 0, false
	if err != nil && !stopping {
		m.status.State, m.status.Error = "fault", err.Error()
	} else {
		m.status.State, m.status.Error = "off", ""
	}
}
