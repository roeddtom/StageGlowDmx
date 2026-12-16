package server

import (
	"encoding/json"
	"net/http"
	"reflect"
	"testing"
	"time"

	"stageglowdmx/internal/config"
	"stageglowdmx/internal/engine"
	"stageglowdmx/internal/output"
)

func TestVisualisationFollowsMoodEffectAndBlackout(t *testing.T) {
	_, store, _ := setup(t)
	c := store.Get()
	c.Groups = []config.Group{{ID: "g", Name: "Group"}}
	mood := config.Mood{ID: "m", Name: "Mood", Visualisation: "aurora", BeatsPerChange: 8, Smoothness: 1,
		Groups: []config.MoodGroup{{GroupID: "g", ColorMode: "static", Palette: []string{"#ff0000"}, IntensityMin: 1, IntensityMax: 1}}}
	fx := mood
	fx.ID, fx.Name, fx.Type, fx.Visualisation = "fx", "Effect", "effect", "blank"
	fx.Effect = &config.Effect{Pattern: "accent", Activation: "hold", DurationBeats: 4}
	c.Moods = []config.Mood{mood, fx}
	if err := store.Save(c); err != nil {
		t.Fatal(err)
	}

	now := time.Unix(1000, 0)
	h := NewWithEngine(store, nil, engine.New(c, func() time.Time { return now }, 42))
	get := func() visualisationState {
		t.Helper()
		w := request(h, http.MethodGet, "/api/visualisation", "")
		var s visualisationState
		if err := json.Unmarshal(w.Body.Bytes(), &s); err != nil || w.Code != 200 {
			t.Fatalf("projection response: %s %v", w.Body.String(), err)
		}
		return s
	}
	if !get().Blackout {
		t.Fatal("initial projection must be blacked out")
	}
	if w := request(h, "POST", "/api/simulation", `{"action":"play","moodId":"m"}`); w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	now = now.Add(time.Second)
	if s := get(); s.Blackout || s.Look != "aurora" || len(s.Colours) != 1 || s.Colours[0] != "#ff0000" || s.BeatPosition != 2 {
		t.Fatalf("mood projection: %+v", s)
	}
	if w := request(h, "POST", "/api/simulation", `{"action":"effect","moodId":"fx"}`); w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	if s := get(); s.Look != "blank" {
		t.Fatalf("effect override: %+v", s)
	}
	request(h, "POST", "/api/simulation", `{"action":"stop-effect","moodId":"fx"}`)
	if s := get(); s.Look != "aurora" {
		t.Fatalf("effect release: %+v", s)
	}
	request(h, "POST", "/api/simulation", `{"action":"blackout","enabled":true}`)
	if !get().Blackout {
		t.Fatal("blackout must blank projection")
	}
}

func TestVisualisationUsesVisibleFixturesAndMoodFallback(t *testing.T) {
	cfg := config.Config{Moods: []config.Mood{{
		ID: "m", Groups: []config.MoodGroup{{GroupID: "g", Palette: []string{"#ff8000", "#0000ff"}}},
	}}}
	state := engine.State{ActiveMoodID: "m", ProjectionColours: []engine.ProjectionColour{{GroupID: "g", Color: "#ff8000"}}}
	for i := 0; i < 8; i++ {
		state.Fixtures = append(state.Fixtures, engine.FixtureState{GroupID: "g", Color: "#000000"})
	}

	state.Fixtures = append(state.Fixtures, engine.FixtureState{GroupID: "g", Color: "#00ff00"})
	if got := projectionState(cfg, state, output.Status{}).Colours; !reflect.DeepEqual(got, []string{"#00ff00"}) {
		t.Fatalf("lit fixture after dark fixtures was ignored: %v", got)
	}
	for i := 0; i < 8; i++ {
		state.Fixtures[i].Color = "#ffffff"
	}
	if got := projectionState(cfg, state, output.Status{}).Colours; !reflect.DeepEqual(got, []string{"#ffffff", "#00ff00"}) {
		t.Fatalf("repeated fixture colours hid later colours: %v", got)
	}
	for i := 0; i < 8; i++ {
		state.Fixtures[i].Color = "#000000"
	}
	state.Fixtures = state.Fixtures[:8]
	state.Fixtures = append(state.Fixtures, engine.FixtureState{GroupID: "base-only", Color: "#ffffff"})
	if got := projectionState(cfg, state, output.Status{}).Colours; !reflect.DeepEqual(got, []string{"#ff8000"}) {
		t.Fatalf("unrelated base fixtures should not hide live atmosphere colours: %v", got)
	}
	state.ProjectionColours = []engine.ProjectionColour{{GroupID: "g", Color: "#ff00ff"}}
	if got := projectionState(cfg, state, output.Status{}).Colours; !reflect.DeepEqual(got, []string{"#ff00ff"}) {
		t.Fatalf("changing live fallback ignored: %v", got)
	}
	state.ActiveMoodID = ""
	if got := projectionState(cfg, state, output.Status{}).Colours; len(got) != 0 {
		t.Fatalf("no active mood or visible fixtures should remain empty: %v", got)
	}
}
