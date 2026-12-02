package engine

import (
	"math"
	"reflect"
	"testing"
	"time"

	"stageglowdmx/internal/config"
)

func testRig() config.Config {
	c := config.Defaults()
	c.Profiles = []config.Profile{{
		ID: "rgb", Name: "RGB", Footprint: 3, WhiteMix: 1, AmberMix: 1,
		Channels: []config.Channel{{Offset: 0, Kind: "red"}, {Offset: 1, Kind: "green"}, {Offset: 2, Kind: "blue"}},
	}}
	c.Groups = []config.Group{{ID: "front", Name: "Front"}, {ID: "back", Name: "Back"}}
	c.Loadouts = []config.Loadout{{ID: "rig", Name: "Rig", Fixtures: []config.Fixture{
		{ID: "front", Name: "Front", ProfileID: "rgb", GroupID: "front", StartAddress: 1},
		{ID: "back-1", Name: "Back 1", ProfileID: "rgb", GroupID: "back", StartAddress: 4},
		{ID: "back-2", Name: "Back 2", ProfileID: "rgb", GroupID: "back", StartAddress: 7},
	}}}
	c.ActiveLoadoutID = "rig"
	c.Moods = []config.Mood{{
		ID: "warm", Name: "Warm", BeatsPerChange: 8, Smoothness: 1, CrossfadeSeconds: 0,
		Groups: []config.MoodGroup{
			{GroupID: "front", ColorMode: "static", Palette: []string{"#ff8000"}, IntensityMin: 0.5, IntensityMax: 0.5},
			{GroupID: "back", ColorMode: "palette", Palette: []string{"#0000ff", "#ff00ff"}, IntensityMin: 0.2, IntensityMax: 0.8},
		},
	}}
	return c
}

func testEngine(t *testing.T, c config.Config) (*Engine, *time.Time) {
	t.Helper()
	if err := c.Validate(); err != nil {
		t.Fatal(err)
	}
	now := time.Unix(1000, 0)
	e := New(c, func() time.Time { return now }, 42)
	if err := e.Select(c.Moods[0].ID); err != nil {
		t.Fatal(err)
	}
	if err := e.Blackout(false); err != nil {
		t.Fatal(err)
	}
	return e, &now
}

func TestPilot150ShutterAndSimulation(t *testing.T) {
	c := testRig()
	zero := 0
	kinds := []string{"fixed", "fixed", "fixed", "pilot150-shutter", "pan", "tilt", "fixed", "fixed"}
	p := &c.Profiles[0]
	p.Footprint, p.Channels = len(kinds), nil
	for offset, kind := range kinds {
		ch := config.Channel{Offset: offset, Kind: kind}
		if kind == "fixed" {
			ch.Value, ch.BlackoutValue = &zero, &zero
		}
		p.Channels = append(p.Channels, ch)
	}
	for _, tc := range []struct {
		intensity float64
		expected  int
	}{{0, 0}, {0.00001, 22}, {0.5, 66}, {1, 110}} {
		actual, _ := render(*p, light{Intensity: tc.intensity}, 1, false, position{pan: 0.25, tilt: 0.75})
		want := []int{0, 0, 0, tc.expected, 64, 191, 0, 0}
		if !reflect.DeepEqual(actual, want) {
			t.Fatalf("intensity %v: got %v want %v", tc.intensity, actual, want)
		}
	}
	last := 0
	for i := 1; i <= 10000; i++ {
		actual, _ := render(*p, light{Intensity: float64(i) / 10000}, 1, false, position{})
		if actual[3] < 22 || actual[3] > 110 || actual[3] < last {
			t.Fatalf("unsafe or nonmonotonic shutter %d after %d", actual[3], last)
		}
		last = actual[3]
	}
	c.Loadouts[0].Fixtures = c.Loadouts[0].Fixtures[:1]
	c.Moods[0].Groups[0].Palette = []string{"#0000ff"}
	c.Moods[0].Groups[0].IntensityMin, c.Moods[0].Groups[0].IntensityMax = 1, 1
	e, _ := testEngine(t, c)
	e.SetMaster(0.5)
	state := e.State()
	if state.DMX[3] != 66 || state.Fixtures[0].Color != "#808080" {
		t.Fatal("master or white-only simulation incorrect", state.Fixtures[0])
	}
	before := state.DMX
	e.Blackout(true)
	state = e.State()
	if state.DMX[3] != 0 || state.DMX[4] != before[4] || state.DMX[5] != before[5] || state.Fixtures[0].Color != "#000000" {
		t.Fatal("blackout must close shutter and hold position", state.Fixtures[0])
	}
	e.Blackout(false)
	e.SetMaster(0)
	if e.State().DMX[3] != 0 {
		t.Fatal("zero master must close shutter")
	}
}

func TestHueVarianceShiftsOnlyPaletteGroupsWithinBounds(t *testing.T) {
	c := testRig()
	c.Moods[0].HueVariance = 0.1
	c.Moods[0].Groups[1].Palette = []string{"#ff0000"}
	c.Moods[0].Groups[1].IntensityMin, c.Moods[0].Groups[1].IntensityMax = 1, 1
	e, now := testEngine(t, c)
	front := e.State().Fixtures[0]
	sawGreen, sawBlue := false, false
	for i := 0; i < 400; i++ {
		*now = now.Add(100 * time.Millisecond)
		state := e.State()
		if !reflect.DeepEqual(state.Fixtures[0], front) {
			t.Fatal("hue variance changed a static group")
		}
		for _, fixture := range state.Fixtures[1:] {
			r, g, b := fixture.Channels[0], fixture.Channels[1], fixture.Channels[2]
			if r != 255 || (g != 0 && b != 0) || g > 154 || b > 154 {
				t.Fatal("hue escaped +/-10% of the wheel or lost saturation", fixture.Channels)
			}
			sawGreen, sawBlue = sawGreen || g > 0, sawBlue || b > 0
		}
	}
	if !sawGreen || !sawBlue {
		t.Fatal("hue variance must shift both directions")
	}
}

func TestRotateHueKeepsSaturationAndValue(t *testing.T) {
	got := rotateHue([3]float64{1, 0.2, 0.2}, 1.0/3)
	want := [3]float64{0.2, 1, 0.2}
	for i := range got {
		if math.Abs(got[i]-want[i]) > 1e-9 {
			t.Fatal(got)
		}
	}
	if grey := rotateHue([3]float64{0.5, 0.5, 0.5}, 0.1); grey != [3]float64{0.5, 0.5, 0.5} {
		t.Fatal("grey must not change", grey)
	}
}

func TestStaticFrontAndIndependentBoundedDrift(t *testing.T) {
	e, now := testEngine(t, testRig())
	initial := e.State()
	front := initial.Fixtures[0]
	if front.Color != "#804000" || front.Intensity != 0.5 {
		t.Fatal("static light was not mapped", front)
	}
	changed, independent := false, false
	for i := 0; i < 100; i++ {
		*now = now.Add(100 * time.Millisecond)
		state := e.State()
		if !reflect.DeepEqual(state.Fixtures[0], front) {
			t.Fatal("static front light drifted")
		}
		changed = changed || !reflect.DeepEqual(initial.Fixtures[1], state.Fixtures[1])
		independent = independent || state.Fixtures[1].Color != state.Fixtures[2].Color
		for _, fixture := range state.Fixtures[1:] {
			if fixture.Intensity < 0.2 || fixture.Intensity > 0.8 {
				t.Fatal("intensity escaped mood bounds", fixture.Intensity)
			}
			if fixture.Channels[1] != 0 || fixture.Channels[0] > fixture.Channels[2] {
				t.Fatal("colour escaped the blue/magenta palette", fixture.Channels)
			}
		}
	}
	if !changed || !independent {
		t.Fatal("drift must change independently across fixtures")
	}
}

func TestSamplingDoesNotControlClockAndTargets(t *testing.T) {
	first, now := testEngine(t, testRig())
	second, later := testEngine(t, testRig())
	for i := 0; i < 500; i++ {
		*now = now.Add(100 * time.Millisecond)
		first.State()
	}
	*later = *now
	if !reflect.DeepEqual(first.State(), second.State()) {
		t.Fatal("a disconnected browser changed mood generation")
	}
	*now = now.Add(24 * time.Hour)
	*later = *now
	if !reflect.DeepEqual(first.State(), second.State()) {
		t.Fatal("long gaps must not change deterministic targets")
	}
}

func TestIntervalBoundaryAndTempoChangeAreContinuous(t *testing.T) {
	c := testRig()
	e, now := testEngine(t, c)
	*now = now.Add(4*time.Second - time.Microsecond)
	before := e.State()
	*now = now.Add(2 * time.Microsecond)
	after := e.State()
	for i := range before.DMX {
		if math.Abs(float64(before.DMX[i]-after.DMX[i])) > 1 {
			t.Fatal("palette/intensity snapped at interval boundary")
		}
	}
	*now = now.Add(time.Second)
	before = e.State()
	c.BPM = 60
	e.Configure(c)
	if !reflect.DeepEqual(before.DMX, e.State().DMX) {
		t.Fatal("tempo change snapped the rendered output")
	}
	// One second at 60 BPM advances as far as half a second at 120 BPM.
	baseline, baselineNow := testEngine(t, testRig())
	*baselineNow = now.Add(500 * time.Millisecond)
	*now = now.Add(time.Second)
	if !reflect.DeepEqual(baseline.State().DMX, e.State().DMX) {
		t.Fatal("tempo did not retime the remaining interval")
	}
}

func TestCrossfadeAndInterruptedFadeUseRenderedLight(t *testing.T) {
	c := testRig()
	c.Moods[0].Groups = c.Moods[0].Groups[:1]
	c.Moods[0].Groups[0].Palette = []string{"#ff0000"}
	c.Moods[0].Groups[0].IntensityMin, c.Moods[0].Groups[0].IntensityMax = 1, 1
	blue := c.Moods[0]
	blue.ID, blue.Name, blue.CrossfadeSeconds = "blue", "Blue", 2
	blue.Groups = []config.MoodGroup{{
		GroupID: "front", ColorMode: "static", Palette: []string{"#0000ff"}, IntensityMin: 1, IntensityMax: 1,
	}}
	c.Moods = append(c.Moods, blue)
	c.Moods[0].CrossfadeSeconds = 2
	e, now := testEngine(t, c)
	*now = now.Add(2 * time.Second)
	e.Select("blue")
	*now = now.Add(time.Second)
	half := e.State()
	if half.DMX[0] != 128 || half.DMX[2] != 128 {
		t.Fatal("expected half red, half blue", half.DMX[:3])
	}
	e.Select("warm")
	if !reflect.DeepEqual(half.DMX, e.State().DMX) {
		t.Fatal("interrupted fade jumped")
	}
}

func TestFadeFromBlackDoesNotSquareDimmerIntensity(t *testing.T) {
	c := testRig()
	c.Moods[0].CrossfadeSeconds = 2
	c.Profiles[0].Channels = append(c.Profiles[0].Channels, config.Channel{Offset: 3, Kind: "dimmer"})
	c.Profiles[0].Footprint = 4
	c.Loadouts[0].Fixtures = c.Loadouts[0].Fixtures[:1]
	e, now := testEngine(t, c)
	*now = now.Add(time.Second)
	state := e.State()
	if state.DMX[0] != 255 || state.DMX[3] != 64 || state.Fixtures[0].Intensity != 0.25 {
		t.Fatal("fade should apply brightness once", state.DMX[:4], state.Fixtures[0])
	}
}

func TestMixingIntensityUVAndSafeBlackout(t *testing.T) {
	for _, dimmer := range []bool{false, true} {
		c := testRig()
		c.Loadouts[0].Fixtures = c.Loadouts[0].Fixtures[:1]
		safe, blackout := 240, 16
		p := &c.Profiles[0]
		for _, kind := range []string{"white", "amber", "uv", "fixed"} {
			p.Channels = append(p.Channels, config.Channel{
				Offset: p.Footprint, Kind: kind, Value: &safe, BlackoutValue: &blackout,
			})
			p.Footprint++
		}
		if dimmer {
			p.Channels = append(p.Channels, config.Channel{Offset: p.Footprint, Kind: "dimmer", BlackoutValue: &safe})
			p.Footprint++
		}
		g := &c.Moods[0].Groups[0]
		g.Palette, g.UV = []string{"#ffffff"}, 0.4
		e, _ := testEngine(t, c)
		e.SetMaster(0.5)
		state := e.State()
		if dimmer {
			if state.DMX[3] != 255 || state.DMX[5] != 102 || state.DMX[7] != 64 {
				t.Fatal("dimmer applied twice or UV incorrect", state.DMX[:8])
			}
		} else if state.DMX[3] != 64 || state.DMX[5] != 26 {
			t.Fatal("white/UV scaling incorrect", state.DMX[:7])
		}
		if state.DMX[0] != 0 || state.DMX[1] != 0 || state.DMX[2] != 0 || state.DMX[6] != safe {
			t.Fatal("white extraction/fixed channel incorrect", state.DMX[:8])
		}
		e.Blackout(true)
		state = e.State()
		for i, value := range state.DMX {
			if i == 6 {
				if value != blackout {
					t.Fatal("fixed blackout value ignored")
				}
			} else if value != 0 {
				t.Fatal("blackout must override emitting channel's configured blackout value", i, value)
			}
		}
		// Amber extraction must preserve nonnegative, bounded RGB fallback.
		g.Palette = []string{"#ff8000"}
		e.Configure(c)
		e.Blackout(false)
		state = e.State()
		if state.DMX[4] == 0 {
			t.Fatal("amber was not extracted")
		}
		for _, value := range state.DMX {
			if value < 0 || value > 255 {
				t.Fatal("DMX out of bounds")
			}
		}
	}
}

func TestMovementPatternsStayInsideFixtureLimitsAndHoldAcrossMoods(t *testing.T) {
	c := testRig()
	profile := &c.Profiles[0]
	kinds := []string{"pan", "tilt", "dimmer", "red", "green", "blue", "white", "fixed", "fixed"}
	profile.ID, profile.Name, profile.Footprint, profile.Channels = "mover", "Fusion 50 MKIII", len(kinds), nil
	slow, reset := 255, 0
	for offset, kind := range kinds {
		channel := config.Channel{Offset: offset, Kind: kind}
		if offset == 7 {
			channel.Value = &slow
		} else if offset == 8 {
			channel.Value = &reset
		}
		profile.Channels = append(profile.Channels, channel)
	}
	c.Loadouts[0].Fixtures = c.Loadouts[0].Fixtures[:1]
	fixture := &c.Loadouts[0].Fixtures[0]
	fixture.ProfileID = profile.ID
	fixture.MovementLimits = &config.MovementLimits{PanMin: 0.2, PanMax: 0.8, TiltMin: 0.3, TiltMax: 0.7}
	c.Moods[0].BeatsPerChange = 4
	c.Moods[0].Groups = c.Moods[0].Groups[:1]
	c.Moods[0].Groups[0].Movement = &config.Movement{
		Pattern: "circle", PanCenter: 0.5, TiltCenter: 0.5,
		PanRange: 1, TiltRange: 1, PeriodBeats: 4,
	}
	e, now := testEngine(t, c)
	initial := e.State().Fixtures[0]
	if initial.Channels[0] != 128 || initial.Channels[1] != 128 ||
		initial.Channels[2] != 128 || initial.Channels[3] != 255 ||
		initial.Channels[4] != 128 || initial.Channels[5] != 0 ||
		initial.Channels[6] != 0 || initial.Channels[7] != 255 || initial.Channels[8] != 0 {
		t.Fatal("Fusion 50 9-channel map did not render as expected", initial.Channels)
	}
	for i := 0; i < 80; i++ {
		*now = now.Add(100 * time.Millisecond)
		state := e.State()
		if !state.Fixtures[0].HasMovement || state.Fixtures[0].Pan < 0.2 || state.Fixtures[0].Pan > 0.8 ||
			state.Fixtures[0].Tilt < 0.3 || state.Fixtures[0].Tilt > 0.7 {
			t.Fatal("movement escaped the fixture's configured safe area", state.Fixtures[0])
		}
		if state.DMX[0] < 51 || state.DMX[0] > 204 || state.DMX[1] < 77 || state.DMX[1] > 179 {
			t.Fatal("pan/tilt DMX output escaped the safe range", state.DMX[:9])
		}
	}
	c.Moods[0].Groups[0].Movement.Pattern = "random"
	e.Configure(c)
	randomPositions := make(map[position]bool)
	for i := 0; i < 80; i++ {
		*now = now.Add(100 * time.Millisecond)
		fixture := e.State().Fixtures[0]
		if fixture.Pan < 0.2 || fixture.Pan > 0.8 || fixture.Tilt < 0.3 || fixture.Tilt > 0.7 {
			t.Fatal("random waypoints escaped the fixture's safe area", fixture)
		}
		randomPositions[position{pan: fixture.Pan, tilt: fixture.Tilt}] = true
	}
	if len(randomPositions) < 3 {
		t.Fatal("random movement should smoothly visit multiple waypoints")
	}
	moving := e.State().Fixtures[0]
	if err := e.Blackout(true); err != nil {
		t.Fatal(err)
	}
	blackout := e.State().Fixtures[0]
	*now = now.Add(10 * time.Second)
	frozen := e.State().Fixtures[0]
	if blackout.Pan != moving.Pan || blackout.Tilt != moving.Tilt ||
		frozen.Pan != blackout.Pan || frozen.Tilt != blackout.Tilt ||
		blackout.Channels[0] != moving.Channels[0] || blackout.Channels[1] != moving.Channels[1] ||
		blackout.Channels[2] != 0 || blackout.Channels[3] != 0 || blackout.Channels[7] != 255 {
		t.Fatal("blackout must hold head position and slow-speed value while extinguishing the light", moving, blackout, frozen)
	}
	if err := e.Blackout(false); err != nil {
		t.Fatal(err)
	}
	plain := c.Moods[0]
	plain.ID, plain.Name = "plain", "Hold position"
	plain.Groups = append([]config.MoodGroup{}, plain.Groups...)
	plain.Groups[0].Movement = nil
	c.Moods = append(c.Moods, plain)
	e.Configure(c)
	if err := e.Select("plain"); err != nil {
		t.Fatal(err)
	}
	held := e.State()
	*now = now.Add(10 * time.Second)
	if after := e.State(); after.Fixtures[0].Pan != held.Fixtures[0].Pan || after.Fixtures[0].Tilt != held.Fixtures[0].Tilt {
		t.Fatal("a mood without movement must hold the last fixture position", held.Fixtures[0], after.Fixtures[0])
	}
}

func TestAdditionalMovementPatternsStayBoundedAndUseExpectedAxes(t *testing.T) {
	patterns := []struct {
		name        string
		panMoves    bool
		tiltMoves   bool
		needsCorner bool
	}{
		{name: "horizontal-scan", panMoves: true},
		{name: "vertical-scan", tiltMoves: true},
		{name: "horizontal-figure-eight", panMoves: true, tiltMoves: true},
		{name: "horizontal-triple-eight", panMoves: true, tiltMoves: true},
		{name: "vertical-triple-eight", panMoves: true, tiltMoves: true},
		{name: "square", panMoves: true, tiltMoves: true, needsCorner: true},
	}
	for _, pattern := range patterns {
		t.Run(pattern.name, func(t *testing.T) {
			c := testRig()
			profile := &c.Profiles[0]
			kinds := []string{"pan", "tilt", "dimmer", "red", "green", "blue", "white", "fixed", "fixed"}
			profile.ID, profile.Footprint, profile.Channels = "mover", len(kinds), nil
			zero := 0
			for offset, kind := range kinds {
				channel := config.Channel{Offset: offset, Kind: kind}
				if kind == "fixed" {
					channel.Value = &zero
				}
				profile.Channels = append(profile.Channels, channel)
			}
			c.Loadouts[0].Fixtures = c.Loadouts[0].Fixtures[:1]
			c.Loadouts[0].Fixtures[0].ProfileID = profile.ID
			c.Loadouts[0].Fixtures[0].MovementLimits = &config.MovementLimits{PanMin: 0.2, PanMax: 0.8, TiltMin: 0.3, TiltMax: 0.7}
			c.Moods[0].Groups = c.Moods[0].Groups[:1]
			c.Moods[0].Groups[0].Movement = &config.Movement{
				Pattern: pattern.name, PanCenter: 0.5, TiltCenter: 0.5,
				PanRange: 1, TiltRange: 1, PeriodBeats: 4,
			}
			e, now := testEngine(t, c)
			minPan, maxPan := 1.0, 0.0
			minTilt, maxTilt := 1.0, 0.0
			for i := 0; i <= 800; i++ {
				*now = time.Unix(1000, 0).Add(time.Duration(i) * 5 * time.Millisecond)
				fixture := e.State().Fixtures[0]
				if fixture.Pan < 0.2 || fixture.Pan > 0.8 || fixture.Tilt < 0.3 || fixture.Tilt > 0.7 {
					t.Fatalf("position escaped limits: %+v", fixture)
				}
				if fixture.Channels[0] < 51 || fixture.Channels[0] > 204 || fixture.Channels[1] < 77 || fixture.Channels[1] > 179 {
					t.Fatalf("DMX escaped limits: %v", fixture.Channels)
				}
				minPan, maxPan = math.Min(minPan, fixture.Pan), math.Max(maxPan, fixture.Pan)
				minTilt, maxTilt = math.Min(minTilt, fixture.Tilt), math.Max(maxTilt, fixture.Tilt)
			}
			if pattern.panMoves && maxPan-minPan < 0.5 {
				t.Fatalf("expected wider pan travel, got %.3f-%.3f", minPan, maxPan)
			}
			if !pattern.panMoves && maxPan-minPan > 0.01 {
				t.Fatalf("unexpected pan movement, got %.3f-%.3f", minPan, maxPan)
			}
			if pattern.tiltMoves && maxTilt-minTilt < 0.3 {
				t.Fatalf("expected wider tilt travel, got %.3f-%.3f", minTilt, maxTilt)
			}
			if !pattern.tiltMoves && maxTilt-minTilt > 0.01 {
				t.Fatalf("unexpected tilt movement, got %.3f-%.3f", minTilt, maxTilt)
			}
			if pattern.needsCorner && (minPan > 0.21 || maxPan < 0.79 || minTilt > 0.31 || maxTilt < 0.69) {
				t.Fatalf("square should reach all safe-window corners; got pan %.3f-%.3f tilt %.3f-%.3f", minPan, maxPan, minTilt, maxTilt)
			}
		})
	}
}

func TestBlackoutLatchesAcrossMoodChangesAndRestart(t *testing.T) {
	c := testRig()
	e := New(c, nil, 1)
	if !e.State().Blackout || e.State().OutputEnabled {
		t.Fatal("unsafe startup")
	}
	if e.Blackout(false) == nil || e.Select("missing") == nil {
		t.Fatal("invalid simulation control accepted")
	}
	e.Select("warm")
	if !e.State().Blackout {
		t.Fatal("mood selection released blackout")
	}
	e.Blackout(false)
	e.Blackout(true)
	e.Select("warm")
	if !e.State().Blackout {
		t.Fatal("blackout was not latched")
	}
	e.Blackout(false)
	if e.State().Fixtures[0].Intensity != 0.5 {
		t.Fatal("blackout release did not restore mood")
	}
	restarted := New(c, nil, 1)
	if !restarted.State().Blackout || restarted.State().ActiveMoodID != "" {
		t.Fatal("runtime armed state persisted")
	}
}

func TestConfigurationChangesAndMissingGroupsFailClosed(t *testing.T) {
	c := testRig()
	c.Moods[0].Groups[0].UV = 0.4
	e, now := testEngine(t, c)
	if !e.State().Fixtures[0].UnsupportedUV {
		t.Fatal("missing UV capability must be visible")
	}
	*now = now.Add(time.Second)
	before := e.State()
	e.Configure(c)
	if !reflect.DeepEqual(before, e.State()) {
		t.Fatal("unrelated save reset generation")
	}
	c.Loadouts[0].Fixtures[0].Name = "Renamed"
	e.Configure(c)
	if !e.State().Blackout {
		t.Fatal("patch change must latch blackout")
	}
	e.Blackout(false)
	c.Moods[0].Groups = c.Moods[0].Groups[1:]
	e.Configure(c)
	if e.State().Fixtures[0].Intensity != 0 {
		t.Fatal("unassigned group must be dark")
	}
	c.Moods = []config.Mood{}
	e.Configure(c)
	if !e.State().Blackout || e.State().ActiveMoodID != "" {
		t.Fatal("deleting selected mood must black out")
	}
}
