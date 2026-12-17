package server

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"stageglowdmx/internal/config"
	"stageglowdmx/internal/engine"
)

func TestVisualisationMatchesLightingFade(t *testing.T) {
	for _, patched := range []bool{false, true} {
		t.Run(map[bool]string{false: "unpatched", true: "fixture"}[patched], func(t *testing.T) {
			_, store, _ := setup(t)
			c := store.Get()
			c.Groups = []config.Group{{ID: "g", Name: "Group"}}
			c.Profiles = []config.Profile{{ID: "rgb", Name: "RGB", Footprint: 3, WhiteMix: 1, AmberMix: 1,
				Channels: []config.Channel{{Offset: 0, Kind: "red"}, {Offset: 1, Kind: "green"}, {Offset: 2, Kind: "blue"}}}}
			c.Loadouts = []config.Loadout{{ID: "rig", Name: "Rig", Fixtures: []config.Fixture{}}}
			c.ActiveLoadoutID = "rig"
			if patched {
				c.Loadouts[0].Fixtures = append(c.Loadouts[0].Fixtures, config.Fixture{ID: "fixture", Name: "Fixture", ProfileID: "rgb", GroupID: "g", StartAddress: 1})
			}
			red := config.Mood{ID: "red", Name: "Red", BeatsPerChange: 8, Smoothness: 1,
				Groups: []config.MoodGroup{{GroupID: "g", ColorMode: "static", Palette: []string{"#ff0000"}, IntensityMin: 1, IntensityMax: 1}}}
			blue := red
			blue.ID, blue.Name, blue.CrossfadeSeconds = "blue", "Blue", 4
			blue.Groups = []config.MoodGroup{{GroupID: "g", ColorMode: "static", Palette: []string{"#0000ff"}, IntensityMin: 1, IntensityMax: 1}}
			c.Moods = []config.Mood{red, blue}
			if err := store.Save(c); err != nil {
				t.Fatal(err)
			}
			now := time.Unix(1000, 0)
			h := NewWithEngine(store, nil, engine.New(c, func() time.Time { return now }, 42))
			for _, id := range []string{"red", "blue"} {
				w := request(h, http.MethodPost, "/api/simulation", `{"action":"play","moodId":"`+id+`"}`)
				if w.Code != http.StatusOK {
					t.Fatal(w.Body.String())
				}
			}
			now = now.Add(2 * time.Second)
			var projection visualisationState
			w := request(h, http.MethodGet, "/api/visualisation", "")
			if err := json.Unmarshal(w.Body.Bytes(), &projection); err != nil || len(projection.Colours) != 1 || projection.Colours[0] != "#800080" {
				t.Fatalf("halfway through four-second fade: %s (%v)", w.Body.String(), err)
			}
		})
	}
}
