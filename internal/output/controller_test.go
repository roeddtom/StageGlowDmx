package output

import (
	"context"
	"errors"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"stageglowdmx/internal/config"
	"stageglowdmx/internal/engine"
)

type recordingDevice struct {
	mu        sync.Mutex
	frames    []Frame
	fail      error
	closed    bool
	closeErr  error
	closeGate <-chan struct{}
}

type failingInitDevice struct{ *recordingDevice }

func (d *failingInitDevice) initialize(context.Context) error {
	return errors.New("initialization failed")
}

func (d *recordingDevice) WriteFrame(_ context.Context, frame Frame) error {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.fail != nil {
		return d.fail
	}
	if d.closed {
		return errors.New("already closed")
	}
	d.frames = append(d.frames, frame)
	return nil
}

func (d *recordingDevice) Close(context.Context) error {
	if d.closeGate != nil {
		<-d.closeGate
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	d.closed = true
	return d.closeErr
}

func usbRig() config.Config {
	c := config.Defaults()
	c.Output = config.Output{Mode: "enttec", SerialPort: "COM1"}
	v, b := 200, 16
	c.Profiles = []config.Profile{{
		ID: "rgb", Name: "RGB", Footprint: 4, WhiteMix: 1, AmberMix: 1,
		Channels: []config.Channel{{Offset: 0, Kind: "red"}, {Offset: 1, Kind: "green"}, {Offset: 2, Kind: "blue"},
			{Offset: 3, Kind: "fixed", Value: &v, BlackoutValue: &b}},
	}}
	c.Groups = []config.Group{{ID: "front", Name: "Front"}}
	c.Loadouts = []config.Loadout{{ID: "rig", Name: "Rig", Fixtures: []config.Fixture{{
		ID: "wash", Name: "Wash", ProfileID: "rgb", GroupID: "front", StartAddress: 1,
	}}}}
	c.ActiveLoadoutID = "rig"
	c.Moods = []config.Mood{{
		ID: "warm", Name: "Warm", BeatsPerChange: 8, Smoothness: 1,
		Groups: []config.MoodGroup{{GroupID: "front", ColorMode: "static", Palette: []string{"#ff0000"}, IntensityMin: 0.5, IntensityMax: 0.5}},
	}}
	return c
}

func readyController(t *testing.T, device Device) *Controller {
	t.Helper()
	c := usbRig()
	if err := c.Validate(); err != nil {
		t.Fatal(err)
	}
	lighting := engine.New(c, nil, 1)
	return New(c, lighting, func(string) (Device, error) { return device, nil })
}

func waitCleanup(t *testing.T, c *Controller) {
	t.Helper()
	deadline := time.Now().Add(time.Second)
	for {
		_, status := c.State()
		if !status.CleanupPending {
			return
		}
		if time.Now().After(deadline) {
			t.Fatal("cleanup did not finish")
		}
		time.Sleep(time.Millisecond)
	}
}

func TestEnableStartsWithSafeFrameAndRequiresHardwareRelease(t *testing.T) {
	d := &recordingDevice{}
	c := readyController(t, d)
	defer c.Shutdown()
	c.Select("warm")
	c.Blackout(false, false)
	if err := c.Enable(); err != nil {
		t.Fatal(err)
	}
	state, status := c.State()
	if !state.Blackout || !state.OutputEnabled || !status.Enabled || d.frames[0][0] != 0 || d.frames[0][3] != 16 {
		t.Fatal("enable must first send a profile-safe blackout", state, status, d.frames)
	}
	if c.Blackout(false, false) == nil {
		t.Fatal("simulation control released hardware blackout")
	}
	if err := c.Blackout(false, true); err != nil {
		t.Fatal(err)
	}
	c.Tick()
	if d.frames[len(d.frames)-1][0] != 128 || d.frames[len(d.frames)-1][3] != 200 {
		t.Fatal("mood output differs from engine")
	}
	before := len(d.frames)
	if err := c.Blackout(true, true); err != nil || len(d.frames) != before+1 || d.frames[before][0] != 0 {
		t.Fatal("blackout must send immediately")
	}
	if err := c.Disable(); err != nil {
		t.Fatal(err)
	}
	waitCleanup(t, c)
	state, status = c.State()
	if !state.Blackout || state.OutputEnabled || status.Enabled || !d.closed || d.frames[len(d.frames)-1][3] != 16 {
		t.Fatal("disable must send safe frame, disarm and close")
	}
}

func TestUSBFailureLatchesBlackoutAndNeverReconnects(t *testing.T) {
	d := &recordingDevice{}
	c := readyController(t, d)
	var opens atomic.Int32
	c.open = func(string) (Device, error) { opens.Add(1); return d, nil }
	if err := c.Enable(); err != nil {
		t.Fatal(err)
	}
	c.Select("warm")
	c.Blackout(false, true)
	d.fail = errors.New("USB unplugged")
	c.Tick()
	waitCleanup(t, c)
	for i := 0; i < 10; i++ {
		c.Tick()
	}
	state, status := c.State()
	if status.Enabled || status.State != "fault" || status.Error == "" || !state.Blackout || opens.Load() != 1 {
		t.Fatal("fault did not fail closed", state, status, opens.Load())
	}
	if c.Play("warm", false) == nil || c.Play("warm", true) == nil {
		t.Fatal("performance action must not bypass fault")
	}
}

func TestPerformancePlayReleasesBlackoutAndWritesImmediately(t *testing.T) {
	for _, hardware := range []bool{false, true} {
		d := &recordingDevice{}
		c := readyController(t, d)
		if hardware {
			if err := c.Enable(); err != nil {
				t.Fatal(err)
			}
		}
		for i := 0; i < 2; i++ {
			c.Blackout(true, hardware)
			if c.Play("missing", hardware) == nil {
				t.Fatal("invalid mood accepted")
			}
			if state, _ := c.State(); !state.Blackout {
				t.Fatal("invalid mood released blackout")
			}
			if c.Play("warm", !hardware) == nil {
				t.Fatal("stale output mode released blackout")
			}
			before := len(d.frames)
			if err := c.Play("warm", hardware); err != nil {
				t.Fatal(err)
			}
			if state, _ := c.State(); state.Blackout || state.ActiveMoodID != "warm" {
				t.Fatal("performance selection did not resume lighting")
			}
			if hardware && (len(d.frames) != before+1 || d.frames[before][0] != 128) {
				t.Fatal("performance selection did not immediately write mood")
			}
		}
		c.Shutdown()
		if c.Play("warm", hardware) == nil {
			t.Fatal("shutdown controller allowed performance play")
		}
	}
}

func TestPendingCleanupBlocksReenable(t *testing.T) {
	gate := make(chan struct{})
	d := &recordingDevice{closeGate: gate}
	c := readyController(t, d)
	if err := c.Enable(); err != nil {
		t.Fatal(err)
	}
	c.Disable()
	if c.Enable() == nil {
		t.Fatal("re-enabled while old serial handle still active")
	}
	close(gate)
	waitCleanup(t, c)
	next := &recordingDevice{}
	c.open = func(string) (Device, error) { return next, nil }
	if err := c.Enable(); err != nil {
		t.Fatal("explicit re-enable after cleanup failed", err)
	}
	state, _ := c.State()
	if !state.Blackout || next.frames[0][0] != 0 {
		t.Fatal("reconnect replayed an old frame")
	}
	c.Shutdown()
}

func TestOutputModesPatchGuardsAndStartup(t *testing.T) {
	d := &recordingDevice{}
	c := readyController(t, d)
	before, status := c.State()
	if status.Enabled || !before.Blackout {
		t.Fatal("unsafe startup")
	}
	for _, mode := range []string{"simulation", "artnet"} {
		next := usbRig()
		next.Output.Mode = mode
		c.Configure(next)
		if c.Enable() == nil {
			t.Fatal("unsupported transport armed", mode)
		}
	}
	c.Configure(usbRig())
	if err := c.Enable(); err != nil {
		t.Fatal(err)
	}
	next := usbRig()
	next.Output.SerialPort = "COM2"
	if c.CanConfigure(next, false) == nil || c.CanConfigure(usbRig(), true) == nil {
		t.Fatal("live patch/import was not blocked")
	}
	next = usbRig()
	next.BPM = 60
	if err := c.CanConfigure(next, false); err != nil {
		t.Fatal("tempo changes must remain available", err)
	}
	c.Disable()
	c.Configure(next)
	state, _ := c.State()
	if !state.Blackout || state.OutputEnabled || state.BPM != 60 {
		t.Fatal("configuration did not remain safe")
	}
	c.Shutdown()
	if c.Enable() == nil {
		t.Fatal("shutdown output reopened")
	}
}

func TestOpenAndFirstWriteFailuresDoNotArm(t *testing.T) {
	for _, open := range []Opener{
		func(string) (Device, error) { return nil, errors.New("port missing or busy") },
		func(string) (Device, error) { return &recordingDevice{fail: errors.New("write failed")}, nil },
	} {
		c := readyController(t, nil)
		c.open = open
		if c.Enable() == nil {
			t.Fatal("failure armed output")
		}
		state, status := c.State()
		if state.OutputEnabled || !state.Blackout || status.State != "fault" {
			t.Fatal("failed enable was not safe")
		}
		c.Shutdown()
	}
}

func TestBackgroundCadenceRunsWithoutBrowser(t *testing.T) {
	d := &recordingDevice{}
	c := readyController(t, d)
	c.Enable()
	c.Select("warm")
	c.Blackout(false, true)
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { c.Run(ctx); close(done) }()
	time.Sleep(180 * time.Millisecond)
	cancel()
	<-done
	d.mu.Lock()
	count := len(d.frames)
	d.mu.Unlock()
	if count < 4 {
		t.Fatal("frames did not continue without a browser", count)
	}
	c.Shutdown()
}

func TestLateOpenIsRetiredBeforeRetry(t *testing.T) {
	gate := make(chan struct{})
	d := &recordingDevice{}
	c := readyController(t, d)
	var opens atomic.Int32
	c.open = func(string) (Device, error) {
		opens.Add(1)
		<-gate
		return d, nil
	}
	if err := c.Enable(); err == nil {
		t.Fatal("blocked open must time out")
	}
	state, status := c.State()
	if state.OutputEnabled || !state.Blackout || status.State != "fault" || !status.CleanupPending {
		t.Fatal("timed out open must disarm and gate cleanup", state, status)
	}
	if c.Enable() == nil || opens.Load() != 1 {
		t.Fatal("retry opened a second connection during cleanup")
	}
	close(gate)
	waitCleanup(t, c)
	if !d.closed || len(d.frames) != 0 {
		t.Fatal("late connection must be closed without sending stale data")
	}
	c.Shutdown()
}

func TestCloseFailureRequiresRestart(t *testing.T) {
	c := readyController(t, &recordingDevice{closeErr: errors.New("driver close failed")})
	if err := c.Enable(); err != nil {
		t.Fatal(err)
	}
	c.Disable()
	waitCleanup(t, c)
	_, status := c.State()
	if status.State != "fault" || status.Error == "" || c.Enable() == nil {
		t.Fatal("failed close must prevent another connection", status)
	}
	c.Shutdown()
}

func TestEnableRejectsNewlyObservedCloseFailure(t *testing.T) {
	c := readyController(t, &recordingDevice{})
	done := make(chan error, 1)
	done <- errors.New("driver close failed")
	c.retiring = done
	c.status.CleanupPending = true
	if c.Enable() == nil {
		t.Fatal("enabled after observing failed cleanup")
	}
	_, status := c.State()
	if status.Enabled || status.State != "fault" || status.Error == "" {
		t.Fatal("close failure not retained", status)
	}
}

func TestReconnectPreservesLiveAndBlackoutState(t *testing.T) {
	for _, blackedOut := range []bool{false, true} {
		t.Run(map[bool]string{false: "live", true: "blackout"}[blackedOut], func(t *testing.T) {
			first, second := &recordingDevice{}, &recordingDevice{}
			c := readyController(t, first)
			opens := 0
			c.open = func(port string) (Device, error) {
				if port != "COM1" {
					return nil, errors.New("wrong port")
				}
				opens++
				if opens == 1 {
					return first, nil
				}
				if !first.closed {
					return nil, errors.New("reopened before closing")
				}
				return second, nil
			}
			if err := c.Enable(); err != nil {
				t.Fatal(err)
			}
			if err := c.Play("warm", true); err != nil {
				t.Fatal(err)
			}
			if blackedOut {
				if err := c.Blackout(true, true); err != nil {
					t.Fatal(err)
				}
			}
			before, _ := c.State()
			last := first.frames[len(first.frames)-1]
			count := len(first.frames)
			if err := c.Reconnect(); err != nil {
				t.Fatal(err)
			}
			after, status := c.State()
			if !status.Enabled || status.State != "enabled" || after.Blackout != before.Blackout || after.ActiveMoodID != before.ActiveMoodID || len(first.frames) != count || len(second.frames) != 1 || second.frames[0] != last {
				t.Fatal("reconnect altered state or sent blackout", before, after, status)
			}
			c.Shutdown()
		})
	}
}

func TestReconnectFailureRetainsFaultSafety(t *testing.T) {
	for _, failure := range []string{"close", "open", "initialize", "write"} {
		t.Run(failure, func(t *testing.T) {
			first := &recordingDevice{}
			c := readyController(t, first)
			if err := c.Enable(); err != nil {
				t.Fatal(err)
			}
			if err := c.Play("warm", true); err != nil {
				t.Fatal(err)
			}
			if failure == "close" {
				first.closeErr = errors.New("close failed")
			}
			c.open = func(string) (Device, error) {
				if failure == "open" {
					return nil, errors.New("open failed")
				}
				if failure == "initialize" {
					return &failingInitDevice{&recordingDevice{}}, nil
				}
				return &recordingDevice{fail: errors.New("write failed")}, nil
			}
			count := len(first.frames)
			if err := c.Reconnect(); err == nil {
				t.Fatal("failure was hidden")
			}
			state, status := c.State()
			if status.Enabled || status.State != "fault" || status.Error == "" || !state.Blackout || len(first.frames) != count {
				t.Fatal("reconnect failure did not fail closed", state, status)
			}
			if c.Play("warm", false) == nil {
				t.Fatal("fault bypassed")
			}
			c.Shutdown()
		})
	}
}

func TestReconnectLateOpenIsRetiredWithoutWriting(t *testing.T) {
	first := &recordingDevice{}
	c := readyController(t, first)
	if err := c.Enable(); err != nil {
		t.Fatal(err)
	}
	if err := c.Play("warm", true); err != nil {
		t.Fatal(err)
	}
	gate := make(chan struct{})
	late := &recordingDevice{}
	c.open = func(string) (Device, error) {
		<-gate
		return late, nil
	}
	if c.Reconnect() == nil {
		t.Fatal("blocked open must fail")
	}
	state, status := c.State()
	if !state.Blackout || status.Enabled || !status.CleanupPending || c.Enable() == nil {
		t.Fatal("late open did not fail closed and gate retries", state, status)
	}
	close(gate)
	waitCleanup(t, c)
	if !late.closed || len(late.frames) != 0 {
		t.Fatal("late open was not closed without writing")
	}
	c.Shutdown()
}

func TestReconnectWaitsForBlockedClose(t *testing.T) {
	gate := make(chan struct{})
	first := &recordingDevice{closeGate: gate}
	c := readyController(t, first)
	if err := c.Enable(); err != nil {
		t.Fatal(err)
	}
	if err := c.Play("warm", true); err != nil {
		t.Fatal(err)
	}
	opens := 0
	c.open = func(string) (Device, error) { opens++; return &recordingDevice{}, nil }
	if c.Reconnect() == nil {
		t.Fatal("blocked close did not fail")
	}
	state, status := c.State()
	if !state.Blackout || status.Enabled || !status.CleanupPending || opens != 0 || c.Enable() == nil {
		t.Fatal("blocked close did not gate retries", state, status)
	}
	close(gate)
	waitCleanup(t, c)
	c.Shutdown()
}
