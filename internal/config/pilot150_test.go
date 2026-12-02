package config

import (
	"bytes"
	"encoding/json"
	"strings"
	"testing"
)

func TestPilotWheelValidationAndCopy(t *testing.T) {
	c := rig()
	c.Moods = []Mood{{ID: "m", Name: "Mood", BeatsPerChange: 8, Smoothness: 1, Groups: []MoodGroup{{
		GroupID: "front", ColorMode: "static", Palette: []string{"#ffffff"}, Wheels: &Wheels{Color: "palette", Gobo: "stars", Rotation: "direction1", Speed: 0.5},
	}}}}
	data, _ := json.Marshal(c)
	decoded, err := Decode(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	copy := decoded.Copy()
	copy.Moods[0].Groups[0].Wheels.Color = "red"
	if decoded.Moods[0].Groups[0].Wheels.Color != "palette" {
		t.Fatal("wheel settings shared with copy")
	}
	for _, edit := range []func(*Wheels){
		func(w *Wheels) { w.Color = "invalid" },
		func(w *Wheels) { w.Gobo = "reset" },
		func(w *Wheels) { w.Rotation = "orientation" },
		func(w *Wheels) { w.Speed = 1.01 },
	} {
		next := c.Copy()
		edit(next.Moods[0].Groups[0].Wheels)
		if next.Validate() == nil {
			t.Fatal("invalid wheel settings accepted")
		}
	}
	for _, text := range []string{
		strings.Replace(string(data), `"speed":0.5`, `"speed":null`, 1),
		strings.Replace(string(data), `,"speed":0.5`, ``, 1),
		strings.Replace(string(data), `"speed":0.5`, `"speed":0.5,"other":1`, 1),
	} {
		if _, err := Decode(strings.NewReader(text)); err == nil {
			t.Fatal("invalid wheel object accepted", text)
		}
	}
	c.Moods[0].Type = "effect"
	c.Moods[0].Effect = &Effect{Pattern: "solo", Activation: "toggle", DurationBeats: 4}
	if c.Validate() == nil {
		t.Fatal("intensity-only effect cannot specify wheels")
	}
	c.Moods[0].Effect.OverrideColour = true
	if err := c.Validate(); err != nil {
		t.Fatal(err)
	}
}
