package server

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"stageglowdmx/internal/config"
	"stageglowdmx/internal/engine"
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
