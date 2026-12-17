package config

import (
	"encoding/json"
	"math"
	"strings"
	"testing"
)

func moodRig() Config {
	c := rig()
	c.Moods = []Mood{{
		ID: "warm", Name: "Warm", BeatsPerChange: 8, Smoothness: 1, CrossfadeSeconds: 3,
		Groups: []MoodGroup{{
			GroupID: "front", ColorMode: "palette", Palette: []string{"#ff8000", "#ffffff"},
			IntensityMin: 0.2, IntensityMax: 0.6, UV: 0,
		}},
	}}
	return c
}

func TestMoodValidation(t *testing.T) {
	if err := moodRig().Validate(); err != nil {
		t.Fatal(err)
	}

	for name, edit := range map[string]func(*Config){
		"duplicate ID":       func(c *Config) { c.Moods = append(c.Moods, c.Moods[0]) },
		"blank name":         func(c *Config) { c.Moods[0].Name = " " },
		"unknown group":      func(c *Config) { c.Moods[0].Groups[0].GroupID = "missing" },
		"duplicate group":    func(c *Config) { c.Moods[0].Groups = append(c.Moods[0].Groups, c.Moods[0].Groups[0]) },
		"mode":               func(c *Config) { c.Moods[0].Groups[0].ColorMode = "strobe" },
		"empty palette":      func(c *Config) { c.Moods[0].Groups[0].Palette = []string{} },
		"invalid colour":     func(c *Config) { c.Moods[0].Groups[0].Palette[0] = "#gg0000" },
		"unordered range":    func(c *Config) { c.Moods[0].Groups[0].IntensityMin = 0.8 },
		"negative intensity": func(c *Config) { c.Moods[0].Groups[0].IntensityMin = -0.1 },
		"UV":                 func(c *Config) { c.Moods[0].Groups[0].UV = 2 },
		"tempo division":     func(c *Config) { c.Moods[0].BeatsPerChange = 0 },
		"snapping":           func(c *Config) { c.Moods[0].Smoothness = 0 },
		"NaN":                func(c *Config) { c.Moods[0].Smoothness = math.NaN() },
		"fade":               func(c *Config) { c.Moods[0].CrossfadeSeconds = math.Inf(1) },
		"hue variance":       func(c *Config) { c.Moods[0].HueVariance = 0.16 },
		"negative hue":       func(c *Config) { c.Moods[0].HueVariance = -0.01 },
		"movement pattern":   func(c *Config) { c.Moods[0].Groups[0].Movement = &Movement{Pattern: "strobe", PeriodBeats: 8} },
		"movement range": func(c *Config) {
			c.Moods[0].Groups[0].Movement = &Movement{Pattern: "circle", PanRange: 1.1, PeriodBeats: 8}
		},
		"movement period": func(c *Config) { c.Moods[0].Groups[0].Movement = &Movement{Pattern: "circle", PeriodBeats: 0.5} },
		"null groups":     func(c *Config) { c.Moods[0].Groups = nil },
		"null moods":      func(c *Config) { c.Moods = nil },
	} {
		t.Run(name, func(t *testing.T) {
			c := moodRig()
			edit(&c)
			if c.Validate() == nil {
				t.Fatal("invalid mood accepted")
			}
		})
	}
}

func TestVisualisationSettings(t *testing.T) {
	for _, look := range []string{"", "flow", "aurora", "constellation", "ripples", "kaleidoscope", "waves", "background", "blank"} {
		c := moodRig()
		c.Moods[0].Visualisation = look
		data, err := json.Marshal(c)
		if err != nil {
			t.Fatal(err)
		}
		decoded, err := Decode(strings.NewReader(string(data)))
		if err != nil || decoded.Moods[0].Visualisation != look {
			t.Fatalf("look %q did not round-trip: %v", look, err)
		}
	}
	c := moodRig()
	c.Moods[0].Visualisation = "unknown"
	if c.Validate() == nil {
		t.Fatal("unsupported visualisation accepted")
	}
}

func TestMovementIsAtmosphereOnly(t *testing.T) {
	for _, moodType := range []string{"base", "effect"} {
		c := moodRig()
		c.Moods[0].Type = moodType
		if moodType == "effect" {
			c.Moods[0].Effect = &Effect{Pattern: "swell", Activation: "timed", DurationBeats: 4}
		}
		c.Moods[0].Groups[0].ColorMode = "static"
		c.Moods[0].Groups[0].Palette = []string{"#ffffff"}
		c.Moods[0].Groups[0].Movement = &Movement{Pattern: "sweep", PanCenter: 0.5, TiltCenter: 0.5, PanRange: 0.2, TiltRange: 0.2, PeriodBeats: 8}
		if c.Validate() == nil {
			t.Fatalf("%s mood accepted movement", moodType)
		}
	}
}

func TestSupportedMovementPatternsValidate(t *testing.T) {
	for _, pattern := range []string{
		"circle", "sweep", "random", "horizontal-scan", "vertical-scan",
		"horizontal-figure-eight", "horizontal-triple-eight", "vertical-triple-eight", "square",
	} {
		c := moodRig()
		c.Moods[0].Groups[0].Movement = &Movement{
			Pattern: pattern, PanCenter: 0.5, TiltCenter: 0.5,
			PanRange: 0.5, TiltRange: 0.5, PeriodBeats: 8,
		}
		if err := c.Validate(); err != nil {
			t.Errorf("%s rejected: %v", pattern, err)
		}
	}
}

func TestMoodDecodeLegacyAndRequiredFields(t *testing.T) {
	c := moodRig()
	data, _ := json.Marshal(c)
	var document map[string]any
	json.Unmarshal(data, &document)
	delete(document, "moods")
	legacy, _ := json.Marshal(document)
	loaded, err := Decode(strings.NewReader(string(legacy)))
	if err != nil || loaded.Moods == nil || len(loaded.Moods) != 0 {
		t.Fatal("old schema 1 backups must load with empty moods", err)
	}
	for _, field := range []string{"beatsPerChange", "smoothness", "crossfadeSeconds", "groups"} {
		var object map[string]any
		json.Unmarshal(data, &object)
		delete(object["moods"].([]any)[0].(map[string]any), field)
		invalid, _ := json.Marshal(object)
		if _, err := Decode(strings.NewReader(string(invalid))); err == nil {
			t.Fatal("missing mood field accepted", field)
		}
	}
	for _, field := range []string{"palette", "intensityMin", "intensityMax", "uv", "colorMode"} {
		var object map[string]any
		json.Unmarshal(data, &object)
		group := object["moods"].([]any)[0].(map[string]any)["groups"].([]any)[0].(map[string]any)
		group[field] = nil
		invalid, _ := json.Marshal(object)
		if _, err := Decode(strings.NewReader(string(invalid))); err == nil {
			t.Fatal("null mood group field accepted", field)
		}
	}
}

func TestMoodStoreRoundTripAndIsolation(t *testing.T) {
	store, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}

	c := moodRig()
	if err := store.Save(c); err != nil {
		t.Fatal(err)
	}
	c.Moods[0].Groups[0].Palette[0] = "#000000"
	copy := store.Get()
	if copy.Moods[0].Groups[0].Palette[0] != "#ff8000" {
		t.Fatal("save retained caller's palette")
	}
	copy.Moods[0].Groups[0].Palette[0] = "#000000"
	if store.Get().Moods[0].Groups[0].Palette[0] != "#ff8000" {
		t.Fatal("get leaked palette references")
	}
	c.Profiles[0].Footprint = 5
	c.Profiles[0].Channels = append(c.Profiles[0].Channels, Channel{Offset: 3, Kind: "pan"}, Channel{Offset: 4, Kind: "tilt"})
	c.Loadouts[0].Fixtures[0].StartAddress = 1
	c.Moods[0].Groups[0].Movement = &Movement{Pattern: "circle", PeriodBeats: 8}
	c.Loadouts[0].Fixtures[0].MovementLimits = &MovementLimits{PanMin: 0.2, PanMax: 0.8, TiltMin: 0.2, TiltMax: 0.8}
	data, err := json.Marshal(c)
	if err != nil {
		t.Fatal(err)
	}
	decoded, err := Decode(strings.NewReader(string(data)))
	if err != nil || decoded.Moods[0].Groups[0].Movement.Pattern != "circle" ||
		decoded.Loadouts[0].Fixtures[0].MovementLimits.PanMin != 0.2 {
		t.Fatal("strict configuration decode lost movement settings", err)
	}
	if err := store.Save(c); err != nil {
		t.Fatal(err)
	}
	copy = store.Get()
	copy.Moods[0].Groups[0].Movement.Pattern = "random"
	copy.Loadouts[0].Fixtures[0].MovementLimits.PanMin = 0.5
	if store.Get().Moods[0].Groups[0].Movement.Pattern != "circle" ||
		store.Get().Loadouts[0].Fixtures[0].MovementLimits.PanMin != 0.2 {
		t.Fatal("store leaked movement configuration references")
	}
}

func TestVisualisationPictureValidation(t *testing.T) {
	c := moodRig()
	c.Moods[0].Visualisation = "image"
	if err := c.Validate(); err == nil {
		t.Fatal("picture without image ID accepted")
	}

	c.Moods[0].VisualisationImage = strings.Repeat("a", 64)
	data, err := json.Marshal(c)
	if err != nil {
		t.Fatal(err)
	}
	decoded, err := Decode(strings.NewReader(string(data)))
	if err != nil || decoded.Moods[0].VisualisationImage != c.Moods[0].VisualisationImage {
		t.Fatalf("picture round trip failed: %v", err)
	}
	c.Moods[0].VisualisationImage = "../config.json"
	if err := c.Validate(); err == nil {
		t.Fatal("unsafe picture ID accepted")
	}
}
