package server

import (
	"stageglowdmx/internal/config"
	"stageglowdmx/internal/engine"
	"stageglowdmx/internal/output"
)

type visualisationState struct {
	Look         string   `json:"look"`
	Colours      []string `json:"colours"`
	BPM          float64  `json:"bpm"`
	BeatPosition float64  `json:"beatPosition"`
	Blackout     bool     `json:"blackout"`
	Image        string   `json:"image,omitempty"`
	Video        string   `json:"video,omitempty"`
}

func projectionState(cfg config.Config, state engine.State, status output.Status) visualisationState {
	result := visualisationState{Look: "flow", Colours: []string{}, BPM: state.BPM, BeatPosition: state.BeatPosition,
		Blackout: state.Blackout || status.State == "fault"}
	var atmosphere, base, effect *config.Mood
	for i := range cfg.Moods {
		mood := &cfg.Moods[i]
		switch mood.ID {
		case state.ActiveMoodID:
			atmosphere = mood
		case state.ActiveBaseMoodID:
			base = mood
		case state.ActiveEffectID:
			effect = mood
		}
	}
	selected := atmosphere
	if selected == nil {
		selected = base
	}
	if selected != nil && selected.Visualisation != "" {
		result.Look = selected.Visualisation
	}
	if effect != nil && effect.Visualisation != "" {
		result.Look = effect.Visualisation
		if result.Look == "image" {
			result.Image = effect.VisualisationImage
		} else if result.Look == "video" {
			result.Video = effect.VisualisationVideo
		}
	} else if selected != nil && result.Look == "image" {
		result.Image = selected.VisualisationImage
	} else if selected != nil && result.Look == "video" {
		result.Video = selected.VisualisationVideo
	}
	groups := make(map[string]bool)
	if selected != nil {
		for _, group := range selected.Groups {
			groups[group.GroupID] = true
		}
	}
	if effect != nil {
		for _, group := range effect.Groups {
			groups[group.GroupID] = true
		}
	}
	seen := make(map[string]bool)
	for _, fixture := range state.Fixtures {
		if len(result.Colours) >= 8 {
			break
		}
		if !groups[fixture.GroupID] || fixture.Color == "#000000" || seen[fixture.Color] {
			continue
		}
		seen[fixture.Color] = true
		result.Colours = append(result.Colours, fixture.Color)
	}
	if len(result.Colours) == 0 && selected != nil {
		for _, colour := range state.ProjectionColours {
			if groups[colour.GroupID] && len(result.Colours) < 8 {
				result.Colours = append(result.Colours, colour.Color)
			}
		}
	}
	return result
}
