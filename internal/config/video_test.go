package config

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestVisualisationVideoValidation(t *testing.T) {
	c := moodRig()
	c.Moods[0].Visualisation = "video"
	if err := c.Validate(); err == nil {
		t.Fatal("video without ID accepted")
	}
	c.Moods[0].VisualisationVideo = strings.Repeat("a", 64)
	data, _ := json.Marshal(c)
	decoded, err := Decode(strings.NewReader(string(data)))
	if err != nil || decoded.Moods[0].VisualisationVideo != c.Moods[0].VisualisationVideo {
		t.Fatalf("video round trip failed: %v", err)
	}
	c.Moods[0].VisualisationVideo = "../config.json"
	if err := c.Validate(); err == nil {
		t.Fatal("unsafe video ID accepted")
	}
}
