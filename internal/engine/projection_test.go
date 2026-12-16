package engine

import (
	"testing"
	"time"

	"stageglowdmx/internal/config"
)

func TestProjectionColoursFollowMoodClockWithoutFixtures(t *testing.T) {
	c := testRig()
	c.Loadouts[0].Fixtures = []config.Fixture{}
	c.Moods[0].Groups = []config.MoodGroup{{GroupID: "front", ColorMode: "palette",
		Palette: []string{"#ff0000", "#0000ff"}, IntensityMin: 1, IntensityMax: 1}}
	e, now := testEngine(t, c)
	start := e.State().ProjectionColours
	*now = now.Add(2 * time.Second)
	middle := e.State().ProjectionColours
	*now = now.Add(2 * time.Second)
	end := e.State().ProjectionColours
	if len(start) != 1 || len(middle) != 1 || len(end) != 1 || start[0].Color == middle[0].Color || middle[0].Color == end[0].Color {
		t.Fatalf("palette did not evolve on the mood clock: %v %v %v", start, middle, end)
	}
}

func TestProjectionColoursFollowMoodCrossfadeAndEffects(t *testing.T) {
	c := testRig()
	c.Loadouts[0].Fixtures = []config.Fixture{}
	c.Moods[0].Groups = []config.MoodGroup{{GroupID: "front", ColorMode: "static",
		Palette: []string{"#ff0000"}, IntensityMin: 1, IntensityMax: 1}}
	blue := c.Moods[0]
	blue.ID, blue.Name, blue.CrossfadeSeconds = "blue", "Blue", 4
	blue.Groups = []config.MoodGroup{{GroupID: "front", ColorMode: "static",
		Palette: []string{"#0000ff"}, IntensityMin: 1, IntensityMax: 1}}
	fx := blue
	fx.ID, fx.Name, fx.Type = "fx", "Effect", "effect"
	fx.Effect = &config.Effect{Pattern: "accent", Activation: "toggle", DurationBeats: 4, OverrideColour: true}
	fx.Groups = []config.MoodGroup{{GroupID: "front", ColorMode: "static",
		Palette: []string{"#00ff00"}, IntensityMin: 1, IntensityMax: 1}}
	c.Moods = append(c.Moods, blue, fx)
	e, now := testEngine(t, c)
	if err := e.Select("blue"); err != nil {
		t.Fatal(err)
	}
	*now = now.Add(2 * time.Second)
	if got := e.State().ProjectionColours; len(got) != 1 || got[0].Color != "#800080" {
		t.Fatalf("projection did not follow midpoint of four-second lighting fade: %v", got)
	}
	*now = now.Add(2 * time.Second)
	if got := e.State().ProjectionColours; len(got) != 1 || got[0].Color != "#0000ff" {
		t.Fatalf("projection did not complete lighting fade: %v", got)
	}
	if err := e.TriggerEffect("fx"); err != nil {
		t.Fatal(err)
	}
	*now = now.Add(time.Second)
	if got := e.State().ProjectionColours; len(got) != 1 || got[0].Color != "#00ff00" {
		t.Fatalf("projection did not follow effect colour: %v", got)
	}
	e.StopEffect("fx")
	*now = now.Add(2 * time.Second)
	if got := e.State().ProjectionColours; len(got) != 1 || got[0].Color != "#008080" {
		t.Fatalf("projection did not follow effect release fade: %v", got)
	}
}

func TestProjectionColoursWithBaseOnly(t *testing.T) {
	c := testRig()
	c.Loadouts[0].Fixtures = []config.Fixture{}
	c.Moods[0].Type = "base"
	c.Moods[0].Groups = c.Moods[0].Groups[:1]
	e, _ := testEngine(t, c)
	if got := e.State().ProjectionColours; len(got) != 1 || got[0].Color != "#804000" {
		t.Fatalf("base colour missing from projection: %v", got)
	}
}
