package engine

import (
	"math"

	"stageglowdmx/internal/config"
)

var pilotColors = map[string]int{
	"white": 14, "red": 41, "yellow": 69, "light-green": 97,
	"pink": 125, "uv": 153, "cyan": 181, "green": 209, "blue": 237, "orange": 253,
}

var pilotGobos = map[string]int{
	"open": 0, "swirl": 50, "tri-ring": 83, "windmill": 116,
	"multi-circle": 149, "stars": 182, "ring": 216, "three-prong": 244,
}

// Approximate visible colours, excluding UV, which cannot be represented by RGB.
var pilotPalette = []struct {
	name string
	rgb  [3]float64
}{
	{"white", [3]float64{1, 1, 1}},
	{"red", [3]float64{1, 0, 0}},
	{"yellow", [3]float64{1, 1, 0}},
	{"light-green", [3]float64{0.5, 1, 0.3}},
	{"pink", [3]float64{1, 0.3, 0.65}},
	{"cyan", [3]float64{0, 1, 1}},
	{"green", [3]float64{0, 1, 0}},
	{"blue", [3]float64{0, 0, 1}},
	{"orange", [3]float64{1, 0.5, 0}},
}

func nearestPilotColor(rgb [3]float64) string {
	max := math.Max(rgb[0], math.Max(rgb[1], rgb[2]))
	if max == 0 {
		return "white"
	}
	for i := range rgb {
		rgb[i] /= max
	}
	best, distance := "white", math.Inf(1)
	for _, candidate := range pilotPalette {
		d := 0.0
		for i := range rgb {
			d += (rgb[i] - candidate.rgb[i]) * (rgb[i] - candidate.rgb[i])
		}
		if d < distance {
			best, distance = candidate.name, d
		}
	}
	return best
}

func (e *Engine) pilotWheelValues(fixture config.Fixture) (int, int, int) {
	var selected *config.MoodGroup
	var mood *config.Mood
	layer := e.base
	for _, candidate := range []moodLayer{e.base, e.atmosphere} {
		m := e.mood(candidate.active)
		if m == nil {
			continue
		}
		for i := range m.Groups {
			if m.Groups[i].GroupID == fixture.GroupID {
				selected, mood, layer = &m.Groups[i], m, candidate
				break
			}
		}
	}
	if !e.blackout {
		if m := e.mood(e.effect.active); m != nil && m.IsEffect() && m.Effect.OverrideColour {
			for i := range m.Groups {
				if m.Groups[i].GroupID == fixture.GroupID {
					selected, mood = &m.Groups[i], m
					break
				}
			}
		}
	}
	if selected == nil || selected.Wheels == nil {
		return 0, 0, 0
	}
	w := selected.Wheels
	color := w.Color
	if color == "palette" {
		position := 0.0
		if selected.ColorMode == "palette" {
			progress := math.Max(0, e.beats-layer.start) / mood.BeatsPerChange
			segment := uint64(math.Floor(progress))
			blend := glide(progress-math.Floor(progress), mood.Smoothness)
			key := mood.ID + "\x00" + fixture.ID
			position = lerp(e.random(key, segment, 0), e.random(key, segment+1, 0), blend)
			rgb := palette(selected.Palette, position)
			if mood.HueVariance > 0 {
				shift := lerp(e.random(key, segment, 2), e.random(key, segment+1, 2), blend)
				rgb = rotateHue(rgb, (2*shift-1)*mood.HueVariance)
			}
			color = nearestPilotColor(rgb)
		} else {
			color = nearestPilotColor(palette(selected.Palette, 0))
		}
	}
	rotation := 0
	if !e.blackout {
		switch w.Rotation {
		case "direction1":
			rotation = 164 + int(math.Round(w.Speed*41))
		case "direction2":
			rotation = 214 + int(math.Round(w.Speed*41))
		}
	}
	return pilotGobos[w.Gobo], rotation, pilotColors[color]
}
