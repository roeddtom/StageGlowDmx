package engine

import (
	"reflect"
	"testing"
	"time"

	"stageglowdmx/internal/config"
)

func pilotRig() config.Config {
	c := testRig()
	zero := 0
	kinds := []string{"fixed", "fixed", "fixed", "pilot150-shutter", "pan", "tilt", "fixed", "fixed"}
	p := config.Profile{ID: "pilot", Name: "Pilot", Footprint: 8}
	for offset, kind := range kinds {
		ch := config.Channel{Offset: offset, Kind: kind}
		if kind == "fixed" {
			ch.Value, ch.BlackoutValue = &zero, &zero
		}
		p.Channels = append(p.Channels, ch)
	}
	c.Profiles = append(c.Profiles, p)
	c.Loadouts[0].Fixtures = append(c.Loadouts[0].Fixtures, config.Fixture{ID: "pilot", Name: "Pilot", ProfileID: "pilot", GroupID: "front", StartAddress: 10})
	return c
}

func TestPilotWheelPresetsAndSpeed(t *testing.T) {
	c := pilotRig()
	c.Moods[0].Groups[0].Wheels = &config.Wheels{Color: "white", Gobo: "open", Rotation: "stopped"}
	e, _ := testEngine(t, c)
	for name, want := range map[string]int{"white": 14, "red": 41, "yellow": 69, "light-green": 97, "pink": 125, "uv": 153, "cyan": 181, "green": 209, "blue": 237, "orange": 253} {
		e.cfg.Moods[0].Groups[0].Wheels.Color = name
		if got := e.State().DMX[11]; got != want {
			t.Fatalf("%s color: %d != %d", name, got, want)
		}
	}
	for name, want := range map[string]int{"open": 0, "swirl": 50, "tri-ring": 83, "windmill": 116, "multi-circle": 149, "stars": 182, "ring": 216, "three-prong": 244} {
		e.cfg.Moods[0].Groups[0].Wheels.Gobo = name
		if got := e.State().DMX[9]; got != want {
			t.Fatalf("%s gobo: %d != %d", name, got, want)
		}
	}
	for _, tc := range []struct {
		direction string
		speed     float64
		want      int
	}{{"stopped", 0, 0}, {"stopped", 1, 0}, {"direction1", 0, 164}, {"direction1", 1, 205}, {"direction2", 0, 214}, {"direction2", 1, 255}} {
		w := e.cfg.Moods[0].Groups[0].Wheels
		w.Rotation, w.Speed = tc.direction, tc.speed
		if got := e.State().DMX[10]; got != tc.want {
			t.Fatalf("%s %v: %d != %d", tc.direction, tc.speed, got, tc.want)
		}
	}
	for i := 0; i <= 1000; i++ {
		for _, direction := range []string{"direction1", "direction2", "stopped"} {
			w := e.cfg.Moods[0].Groups[0].Wheels
			w.Rotation, w.Speed = direction, float64(i)/1000
			state := e.State()
			if (state.DMX[9] >= 5 && state.DMX[9] <= 7) || (state.DMX[10] > 0 && state.DMX[10] < 164) || (state.DMX[12] > 110) {
				t.Fatal("unsafe DMX", state.DMX[9:13])
			}
		}
	}
}

func TestPilotPaletteAndLayers(t *testing.T) {
	c := pilotRig()
	base := c.Moods[0]
	base.ID, base.Type = "base", "base"
	base.Groups = []config.MoodGroup{{GroupID: "front", ColorMode: "static", Palette: []string{"#ff0000"}, IntensityMin: 0, IntensityMax: 0, Wheels: &config.Wheels{Color: "palette", Gobo: "swirl", Rotation: "direction1"}}}
	atmosphere := c.Moods[0]
	atmosphere.ID, atmosphere.CrossfadeSeconds = "atmosphere", 3
	atmosphere.Groups[0].Wheels = &config.Wheels{Color: "blue", Gobo: "stars", Rotation: "direction2", Speed: 1}
	effect := base
	effect.ID, effect.Type, effect.CrossfadeSeconds = "effect", "effect", 0
	effect.Groups = []config.MoodGroup{{GroupID: "front", ColorMode: "static", Palette: []string{"#00ff00"}, IntensityMin: 1, IntensityMax: 1}}
	effect.Effect = &config.Effect{Pattern: "solo", Activation: "toggle", DurationBeats: 4}
	c.Moods = []config.Mood{base, atmosphere, effect}
	e, now := testEngine(t, c)
	check := func(want []int) {
		t.Helper()
		state := e.State()
		if got := state.DMX[9:12]; !reflect.DeepEqual(got, want) {
			t.Fatalf("wheels %v, want %v", got, want)
		}
	}
	check([]int{50, 164, 41})
	e.SetMaster(0)
	check([]int{50, 164, 41})
	e.Select("atmosphere")
	check([]int{182, 255, 237})
	e.TriggerEffect("effect")
	*now = now.Add(time.Second)
	check([]int{182, 255, 237})
	e.StopEffect("")
	e.State()
	e.cfg.Moods[2].Effect.OverrideColour = true
	e.cfg.Moods[2].Groups[0].Wheels = &config.Wheels{Color: "green", Gobo: "ring", Rotation: "stopped"}
	e.TriggerEffect("effect")
	check([]int{216, 0, 209})
	e.StopEffect("")
	check([]int{182, 255, 237})
	e.Blackout(true)
	check([]int{182, 0, 237})
	if e.State().DMX[12] != 0 {
		t.Fatal("blackout must close shutter")
	}
	e.Blackout(false)
	check([]int{182, 255, 237})
	if nearestPilotColor([3]float64{}) != "white" || nearestPilotColor([3]float64{0.1, 0.1, 0.1}) != "white" || nearestPilotColor([3]float64{0, 0, 0.1}) != "blue" {
		t.Fatal("black/white/blue palette mapping")
	}
	for _, color := range pilotPalette {
		if nearestPilotColor(color.rgb) != color.name {
			t.Fatalf("palette mapping for %s", color.name)
		}
	}
}

func TestPilotOldAndEditedProfiles(t *testing.T) {
	c := pilotRig()
	e, _ := testEngine(t, c)
	state := e.State()
	if got := state.DMX[9:12]; !reflect.DeepEqual(got, []int{0, 0, 0}) {
		t.Fatal("legacy defaults", got)
	}

	red := 41
	c.Profiles[1].Channels[2].Value = &red
	c.Moods[0].Groups[0].Wheels = &config.Wheels{Color: "blue", Gobo: "stars", Rotation: "direction1"}
	e.Configure(c)
	if err := e.Blackout(false); err != nil {
		t.Fatal(err)
	}
	state = e.State()
	if got := state.DMX[9:12]; !reflect.DeepEqual(got, []int{0, 0, 41}) {
		t.Fatal("edited profile must retain fixed channels", got)
	}
}

func TestPilotPaletteUsesUnscaledTargetAndMixedFixture(t *testing.T) {
	c := pilotRig()
	g := &c.Moods[0].Groups[0]
	g.ColorMode = "palette"
	g.Palette = []string{"#ff0000", "#0000ff"}
	g.IntensityMin, g.IntensityMax = 0, 0
	g.Wheels = &config.Wheels{Color: "palette", Gobo: "windmill", Rotation: "direction1", Speed: 0.5}
	e, now := testEngine(t, c)
	for i := 0; i < 80; i++ {
		*now = now.Add(500 * time.Millisecond)
		state := e.State()
		if state.DMX[12] != 0 || state.DMX[11] == pilotColors["uv"] {
			t.Fatal("disabled intensity or forbidden UV mapping", state.DMX[9:13])
		}
		group := e.mood("warm").Groups[0]
		progress := e.beats / e.mood("warm").BeatsPerChange
		segment := uint64(progress)
		blend := glide(progress-float64(segment), e.mood("warm").Smoothness)
		key := "warm\x00pilot"
		pos := lerp(e.random(key, segment, 0), e.random(key, segment+1, 0), blend)
		want := pilotColors[nearestPilotColor(palette(group.Palette, pos))]
		if state.DMX[11] != want {
			t.Fatalf("palette mapping got %d want %d", state.DMX[11], want)
		}
		if !reflect.DeepEqual(state.DMX[0:3], []int{0, 0, 0}) {
			t.Fatal("wheel settings changed RGB fixture", state.DMX[0:3])
		}
	}
}
