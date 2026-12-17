// Package engine generates simulated lighting frames; it never sends network output.
package engine

import (
	"fmt"
	"hash/fnv"
	"math"
	"reflect"
	"strconv"
	"sync"
	"time"

	"stageglowdmx/internal/config"
)

type light struct {
	RGB       [3]float64
	Intensity float64
	UV        float64
	coverage  float64
}

type position struct {
	pan  float64
	tilt float64
}

type lightKey struct {
	id         string
	projection bool
}

type moodLayer struct {
	active      string
	start       float64
	fadeFrom    map[lightKey]light
	fadeAt      time.Time
	fadeFor     float64
	motionStart float64
	motionFrom  map[string]position
	motionAt    time.Time
	motionFor   float64
}

type FixtureState struct {
	ID            string  `json:"id"`
	Name          string  `json:"name"`
	GroupID       string  `json:"groupId"`
	StartAddress  int     `json:"startAddress"`
	Color         string  `json:"color"`
	Intensity     float64 `json:"intensity"`
	UV            float64 `json:"uv"`
	UnsupportedUV bool    `json:"unsupportedUV"`
	HasMovement   bool    `json:"hasMovement"`
	Pan           float64 `json:"pan"`
	Tilt          float64 `json:"tilt"`
	Channels      []int   `json:"channels"`
}

type ProjectionColour struct {
	GroupID string
	Color   string
}

type State struct {
	Blackout          bool               `json:"blackout"`
	OutputEnabled     bool               `json:"outputEnabled"`
	EngineStatus      string             `json:"engineStatus"`
	ActiveMoodID      string             `json:"activeMoodId"`
	ActiveBaseMoodID  string             `json:"activeBaseMoodId"`
	ActiveEffectID    string             `json:"activeEffectId"`
	BPM               float64            `json:"bpm"`
	BeatPosition      float64            `json:"beatPosition"`
	Master            float64            `json:"master"`
	Fixtures          []FixtureState     `json:"fixtures"`
	DMX               [512]int           `json:"dmx"`
	ProjectionColours []ProjectionColour `json:"-"`
}

type Engine struct {
	mu         sync.Mutex
	cfg        config.Config
	clock      func() time.Time
	last       time.Time
	epoch      time.Time
	anchor     float64
	beats      float64
	seed       uint64
	blackout   bool
	master     float64
	atmosphere moodLayer
	base       moodLayer
	effect     effectLayer
	positions  map[string]position
	restoreAt  time.Time
	restoreFor float64
}

func New(c config.Config, clock func() time.Time, seed int64) *Engine {
	if clock == nil {
		clock = time.Now
	}
	now := clock()
	e := &Engine{
		cfg: c.Copy(), clock: clock, last: now, epoch: now, seed: uint64(seed),
		blackout: true, master: 1, positions: make(map[string]position),
	}
	e.resetPositions()
	return e
}

// Configure preserves the current clock for unrelated saves. Patch changes force
// blackout; changes to the selected mood crossfade from the rendered state.
func (e *Engine) Configure(c config.Config) {
	e.mu.Lock()
	defer e.mu.Unlock()
	now := e.advance()
	e.updatePositions(now)
	beforeAtmosphere := e.layerLights(e.atmosphere, now)
	beforeBase := e.layerLights(e.base, now)
	patchChanged := e.cfg.ActiveLoadoutID != c.ActiveLoadoutID ||
		!reflect.DeepEqual(e.cfg.Loadouts, c.Loadouts) || !reflect.DeepEqual(e.cfg.Profiles, c.Profiles)
	oldMood, oldBase, oldEffect := e.mood(e.atmosphere.active), e.mood(e.base.active), e.mood(e.effect.active)
	if c.BPM != e.cfg.BPM {
		e.anchor, e.epoch = e.beats, now
	}
	e.cfg = c.Copy()
	nextMood, nextBase := e.mood(e.atmosphere.active), e.mood(e.base.active)
	if patchChanged || !sameMoodBehavior(oldEffect, e.mood(e.effect.active)) {
		e.effect = effectLayer{}
	}
	if patchChanged {
		e.blackout = true
		e.atmosphere.fadeFrom, e.base.fadeFrom = nil, nil
		e.atmosphere.fadeFor, e.base.fadeFor = 0, 0
		e.resetPositions()
	}
	if nextMood == nil || nextMood.IsBase() || nextMood.IsEffect() {
		if e.atmosphere.active != "" {
			e.blackout = true
		}
		e.atmosphere = moodLayer{}
	} else if !sameMoodBehavior(oldMood, nextMood) {
		e.atmosphere.start = e.beats
		e.atmosphere.fadeFrom, e.atmosphere.fadeAt, e.atmosphere.fadeFor = beforeAtmosphere, now, nextMood.CrossfadeSeconds
		e.atmosphere = withMovement(e.atmosphere, now, nextMood, e.beats, e.positions)
	}
	if nextBase == nil || !nextBase.IsBase() {
		if e.base.active != "" {
			e.blackout = true
			e.base = moodLayer{}
		}
	} else if !sameMoodBehavior(oldBase, nextBase) {
		e.base.fadeFrom, e.base.fadeAt, e.base.fadeFor = beforeBase, now, nextBase.CrossfadeSeconds
	}
}

func sameMoodBehavior(a, b *config.Mood) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	left, right := *a, *b
	left.Tags, right.Tags = nil, nil
	left.LoadoutIDs, right.LoadoutIDs = nil, nil
	left.Visualisation, right.Visualisation = "", ""
	left.VisualisationImage, right.VisualisationImage = "", ""
	left.VisualisationVideo, right.VisualisationVideo = "", ""
	return reflect.DeepEqual(left, right)
}

// Select updates the matching layer without releasing blackout or restarting the other.
func (e *Engine) Select(id string) error {
	e.mu.Lock()
	defer e.mu.Unlock()
	var selected *config.Mood
	for i := range e.cfg.Moods {
		if e.cfg.Moods[i].ID == id {
			selected = &e.cfg.Moods[i]
			break
		}
	}
	if selected == nil {
		return fmt.Errorf("select an existing saved mood")
	}
	if selected.IsEffect() {
		return fmt.Errorf("use the effect trigger for effect moods")
	}
	if id == e.cfg.Show.PauseMoodID {
		e.effect = effectLayer{}
	}
	now := e.advance()
	e.updatePositions(now)
	layer := &e.atmosphere
	if selected.IsBase() {
		layer = &e.base
	}
	layer.fadeFrom = e.layerLights(*layer, now)
	layer.fadeAt, layer.fadeFor = now, selected.CrossfadeSeconds
	layer.active, layer.start = id, e.beats
	if !selected.IsBase() {
		*layer = withMovement(*layer, now, selected, e.beats, e.positions)
	}
	return nil
}

func (e *Engine) ClearBase() {
	e.mu.Lock()
	defer e.mu.Unlock()
	now := e.advance()
	duration := e.base.fadeFor
	if mood := e.mood(e.base.active); mood != nil {
		duration = mood.CrossfadeSeconds
	}
	e.base.fadeFrom = e.layerLights(e.base, now)
	e.base.fadeAt, e.base.fadeFor, e.base.active = now, duration, ""
}

func (e *Engine) Blackout(enabled bool) error {
	e.mu.Lock()
	defer e.mu.Unlock()
	now := e.advance()
	mood, base := e.mood(e.atmosphere.active), e.mood(e.base.active)
	if !enabled && mood == nil && base == nil {
		return fmt.Errorf("select a mood before releasing simulation blackout")
	}
	if e.blackout && !enabled {
		e.atmosphere.fadeFor, e.base.fadeFor = 0, 0
		e.atmosphere.fadeFrom, e.base.fadeFrom = nil, nil
		e.restoreAt, e.restoreFor = now, 0
		if mood != nil {
			e.restoreFor = mood.CrossfadeSeconds
		}
		if base != nil {
			e.restoreFor = math.Max(e.restoreFor, base.CrossfadeSeconds)
		}
		if mood != nil {
			e.atmosphere = withMovement(e.atmosphere, now, mood, e.beats, e.positions)
		}
	}
	if !e.blackout && enabled {
		e.updatePositions(now)
	}
	e.blackout = enabled
	if enabled {
		e.effect = effectLayer{}
	}
	return nil
}

func (e *Engine) SetMaster(value float64) error {
	if !finite(value, 0, 1) {
		return fmt.Errorf("master must be a finite number from 0 to 1")
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	e.master = value
	return nil
}

func (e *Engine) State() State {
	e.mu.Lock()
	defer e.mu.Unlock()
	now := e.advance()
	if !e.blackout {
		e.updatePositions(now)
	}
	values := e.lights(now)
	state := State{
		Blackout: e.blackout, EngineStatus: "simulation", ActiveMoodID: e.atmosphere.active, ActiveBaseMoodID: e.base.active,
		ActiveEffectID: e.effect.active,
		BPM:            e.cfg.BPM, BeatPosition: e.beats, Master: e.master, Fixtures: []FixtureState{},
	}
	for _, group := range e.cfg.Groups {
		value := values[projectionKey(group.ID)]
		for i := range value.RGB {
			value.RGB[i] *= e.master
		}
		if !e.blackout && value.coverage > 0 {
			state.ProjectionColours = append(state.ProjectionColours, ProjectionColour{GroupID: group.ID, Color: colorHex(value.RGB)})
		}
	}
	profiles := make(map[string]config.Profile, len(e.cfg.Profiles))
	for _, profile := range e.cfg.Profiles {
		profiles[profile.ID] = profile
	}
	for _, loadout := range e.cfg.Loadouts {
		if loadout.ID != e.cfg.ActiveLoadoutID {
			continue
		}
		for _, fixture := range loadout.Fixtures {
			profile := profiles[fixture.ProfileID]
			value := values[lightKey{id: fixture.ID}]
			currentPosition := e.positions[fixture.ID]
			channels, unsupported := render(profile, value, e.master, e.blackout, currentPosition)
			if config.Pilot150Wheels(profile) {
				channels[0], channels[1], channels[2] = e.pilotWheelValues(fixture)
			}
			display := value
			for i := range display.RGB {
				display.RGB[i] *= e.master
			}
			display.Intensity *= e.master
			display.UV *= e.master
			if whiteOnly(profile) {
				display.RGB = [3]float64{display.Intensity, display.Intensity, display.Intensity}
			}
			if e.blackout {
				display = light{}
			}
			state.Fixtures = append(state.Fixtures, FixtureState{
				ID: fixture.ID, Name: fixture.Name, GroupID: fixture.GroupID,
				StartAddress: fixture.StartAddress, Color: colorHex(display.RGB),
				Intensity: display.Intensity, UV: display.UV,
				UnsupportedUV: unsupported, Channels: channels,
				HasMovement: hasMovement(profile), Pan: currentPosition.pan, Tilt: currentPosition.tilt,
			})
			for offset, value := range channels {
				state.DMX[fixture.StartAddress-1+offset] = value
			}
		}
	}
	return state
}

func withMovement(layer moodLayer, now time.Time, mood *config.Mood, beat float64, positions map[string]position) moodLayer {
	layer.motionStart = beat
	layer.motionFrom = copyPositions(positions)
	layer.motionAt = now
	layer.motionFor = math.Max(1, mood.CrossfadeSeconds)
	return layer
}

func copyPositions(positions map[string]position) map[string]position {
	copy := make(map[string]position, len(positions))
	for id, value := range positions {
		copy[id] = value
	}
	return copy
}

func (e *Engine) resetPositions() {
	e.positions = make(map[string]position)
	profiles := make(map[string]config.Profile, len(e.cfg.Profiles))
	for _, profile := range e.cfg.Profiles {
		profiles[profile.ID] = profile
	}
	for _, loadout := range e.cfg.Loadouts {
		if loadout.ID != e.cfg.ActiveLoadoutID {
			continue
		}
		for _, fixture := range loadout.Fixtures {
			profile := profiles[fixture.ProfileID]
			if hasMovement(profile) {
				limits := movementLimits(fixture)
				e.positions[fixture.ID] = position{
					pan:  (limits.PanMin + limits.PanMax) / 2,
					tilt: (limits.TiltMin + limits.TiltMax) / 2,
				}
			}
		}
	}
}

func movementLimits(fixture config.Fixture) config.MovementLimits {
	if fixture.MovementLimits != nil {
		return *fixture.MovementLimits
	}
	return config.MovementLimits{PanMin: 0.25, PanMax: 0.75, TiltMin: 0.25, TiltMax: 0.75}
}

func hasMovement(profile config.Profile) bool {
	pan, tilt := false, false
	for _, channel := range profile.Channels {
		pan = pan || channel.Kind == "pan"
		tilt = tilt || channel.Kind == "tilt"
	}
	return pan && tilt
}

func (e *Engine) updatePositions(now time.Time) {
	if e.blackout {
		return
	}
	mood := e.mood(e.atmosphere.active)
	if mood == nil || mood.IsBase() || mood.IsEffect() {
		return
	}
	settings := make(map[string]config.MoodGroup, len(mood.Groups))
	for _, group := range mood.Groups {
		settings[group.GroupID] = group
	}
	profiles := make(map[string]config.Profile, len(e.cfg.Profiles))
	for _, profile := range e.cfg.Profiles {
		profiles[profile.ID] = profile
	}
	for _, loadout := range e.cfg.Loadouts {
		if loadout.ID != e.cfg.ActiveLoadoutID {
			continue
		}
		for _, fixture := range loadout.Fixtures {
			profile := profiles[fixture.ProfileID]
			if !hasMovement(profile) {
				continue
			}
			group, ok := settings[fixture.GroupID]
			if !ok || group.Movement == nil {
				continue
			}
			e.positions[fixture.ID] = e.movementPosition(fixture, mood, *group.Movement, now)
		}
	}
}

func (e *Engine) movementPosition(fixture config.Fixture, mood *config.Mood, movement config.Movement, now time.Time) position {
	limits := movementLimits(fixture)
	panCenter := lerp(limits.PanMin, limits.PanMax, movement.PanCenter)
	tiltCenter := lerp(limits.TiltMin, limits.TiltMax, movement.TiltCenter)
	panAmplitude := (limits.PanMax - limits.PanMin) * movement.PanRange / 2
	tiltAmplitude := (limits.TiltMax - limits.TiltMin) * movement.TiltRange / 2
	progress := math.Max(0, e.beats-e.atmosphere.motionStart) / movement.PeriodBeats
	phase := 2 * math.Pi * progress
	target := position{pan: panCenter, tilt: tiltCenter}
	panMotion, tiltMotion := 0.0, 0.0
	switch movement.Pattern {
	case "circle":
		panMotion, tiltMotion = math.Cos(phase), math.Sin(phase)
	case "sweep":
		panMotion = math.Sin(phase)
	case "random":
		segment := uint64(math.Floor(progress))
		blend := glide(progress-math.Floor(progress), 1)
		key := fixture.ID + "\x00" + mood.ID
		panMotion = lerp(2*e.random(key, segment, 10)-1, 2*e.random(key, segment+1, 10)-1, blend)
		tiltMotion = lerp(2*e.random(key, segment, 11)-1, 2*e.random(key, segment+1, 11)-1, blend)
	case "horizontal-scan":
		panMotion = triangle(progress)
	case "vertical-scan":
		tiltMotion = triangle(progress)
	case "horizontal-figure-eight":
		panMotion, tiltMotion = math.Sin(2*phase), math.Sin(phase)
	case "horizontal-triple-eight":
		panMotion, tiltMotion = math.Sin(3*phase), math.Sin(phase)
	case "vertical-triple-eight":
		panMotion, tiltMotion = math.Sin(phase), math.Sin(3*phase)
	case "square":
		panMotion, tiltMotion = square(progress)
	}
	target.pan += panAmplitude * panMotion
	target.tilt += tiltAmplitude * tiltMotion
	target.pan = math.Max(limits.PanMin, math.Min(limits.PanMax, target.pan))
	target.tilt = math.Max(limits.TiltMin, math.Min(limits.TiltMax, target.tilt))
	if from, ok := e.atmosphere.motionFrom[fixture.ID]; ok && e.atmosphere.motionFor > 0 {
		fade := fadeProgress(now, e.atmosphere.motionAt, e.atmosphere.motionFor)
		target.pan = lerp(from.pan, target.pan, fade)
		target.tilt = lerp(from.tilt, target.tilt, fade)
	}
	return target
}

func triangle(progress float64) float64 {
	phase := progress - math.Floor(progress)
	if phase < 0.5 {
		return -1 + 4*phase
	}
	return 3 - 4*phase
}

func square(progress float64) (float64, float64) {
	phase := progress - math.Floor(progress)
	switch int(phase * 4) {
	case 0:
		return 1, 1 - 8*phase
	case 1:
		return 3 - 8*phase, -1
	case 2:
		return -1, 8*phase - 5
	default:
		return 8*phase - 7, 1
	}
}

func (e *Engine) advance() time.Time {
	now := e.clock()
	if now.Before(e.last) {
		return e.last
	}
	e.beats = e.anchor + now.Sub(e.epoch).Seconds()*e.cfg.BPM/60
	e.last = now
	return now
}

func (e *Engine) mood(id string) *config.Mood {
	for i := range e.cfg.Moods {
		if e.cfg.Moods[i].ID == id {
			return &e.cfg.Moods[i]
		}
	}
	return nil
}

func (e *Engine) lights(now time.Time) map[lightKey]light {
	base := e.layerLights(e.base, now)
	atmosphere := e.layerLights(e.atmosphere, now)
	restore := fadeProgress(now, e.restoreAt, e.restoreFor)
	for id, value := range atmosphere {
		fallback := base[id]
		for i := range value.RGB {
			value.RGB[i] = (value.RGB[i] + fallback.RGB[i]*(1-value.coverage)) * restore
		}
		value.Intensity = (value.Intensity + fallback.Intensity*(1-value.coverage)) * restore
		value.UV = (value.UV + fallback.UV*(1-value.coverage)) * restore
		value.coverage += fallback.coverage * (1 - value.coverage)
		base[id] = value
	}
	e.applyEffect(base, now)
	return base
}

func fadeProgress(now time.Time, at time.Time, duration float64) float64 {
	if duration <= 0 {
		return 1
	}
	t := math.Min(1, math.Max(0, now.Sub(at).Seconds()/duration))
	return t * t * (3 - 2*t)
}

func (e *Engine) layerLights(layer moodLayer, now time.Time) map[lightKey]light {
	result := make(map[lightKey]light)
	mood := e.mood(layer.active)
	settings := make(map[string]config.MoodGroup)
	segment, blend := uint64(0), 0.0
	if mood != nil {
		for _, group := range mood.Groups {
			settings[group.GroupID] = group
		}
		progress := math.Max(0, e.beats-layer.start) / mood.BeatsPerChange
		segment = uint64(math.Floor(progress))
		blend = glide(progress-math.Floor(progress), mood.Smoothness)
	}
	fade := fadeProgress(now, layer.fadeAt, layer.fadeFor)
	renderFixture := func(id lightKey, groupID string) {
		var value light
		if group, ok := settings[groupID]; ok {
			value.coverage = 1
			key := mood.ID + "\x00" + id.id
			position := 0.0
			if group.ColorMode == "palette" {
				position = lerp(e.random(key, segment, 0), e.random(key, segment+1, 0), blend)
			}
			color := palette(group.Palette, position)
			if group.ColorMode == "palette" && mood.HueVariance > 0 {
				shift := lerp(e.random(key, segment, 2), e.random(key, segment+1, 2), blend)
				color = rotateHue(color, (2*shift-1)*mood.HueVariance)
			}
			intensity := lerp(group.IntensityMin, group.IntensityMax,
				lerp(e.random(key, segment, 1), e.random(key, segment+1, 1), blend))
			value.Intensity, value.UV = intensity, group.UV*intensity
			for i := range color {
				value.RGB[i] = color[i] * intensity
			}
		}
		previous := layer.fadeFrom[id]
		for i := range value.RGB {
			value.RGB[i] = lerp(previous.RGB[i], value.RGB[i], fade)
		}
		value.Intensity = lerp(previous.Intensity, value.Intensity, fade)
		value.UV = lerp(previous.UV, value.UV, fade)
		value.coverage = lerp(previous.coverage, value.coverage, fade)
		result[id] = value
	}
	for _, group := range e.cfg.Groups {
		renderFixture(projectionKey(group.ID), group.ID)
	}
	for _, loadout := range e.cfg.Loadouts {
		if loadout.ID != e.cfg.ActiveLoadoutID {
			continue
		}
		for _, fixture := range loadout.Fixtures {
			renderFixture(lightKey{id: fixture.ID}, fixture.GroupID)
		}
	}
	return result
}

func projectionKey(groupID string) lightKey {
	return lightKey{id: "\x00projection:" + groupID, projection: true}
}

// Hashing segment targets avoids catch-up loops and makes output independent of
// browser polling frequency, fixture order, and time spent without a client.
func (e *Engine) random(key string, segment, stream uint64) float64 {
	hash := fnv.New64a()
	_, _ = hash.Write([]byte(key))
	x := hash.Sum64() ^ e.seed ^ (segment * 0x9e3779b97f4a7c15) ^ (stream * 0xd1b54a32d192ed03)
	x = (x ^ (x >> 30)) * 0xbf58476d1ce4e5b9
	x = (x ^ (x >> 27)) * 0x94d049bb133111eb
	x ^= x >> 31
	return float64(x>>11) / (1 << 53)
}

func glide(phase, smoothness float64) float64 {
	t := math.Min(1, phase/smoothness)
	return t * t * (3 - 2*t)
}

func lerp(a, b, t float64) float64 { return a + (b-a)*t }

func finite(value, min, max float64) bool {
	return !math.IsNaN(value) && !math.IsInf(value, 0) && value >= min && value <= max
}

func palette(colors []string, position float64) [3]float64 {
	location := position * float64(len(colors)-1)
	index := int(location)
	first := parseColor(colors[index])
	if index == len(colors)-1 {
		return first
	}
	second := parseColor(colors[index+1])
	for i := range first {
		first[i] = lerp(first[i], second[i], location-float64(index))
	}
	return first
}

// rotateHue shifts hue by turns of the colour wheel, keeping HSV saturation and value.
func rotateHue(color [3]float64, turns float64) [3]float64 {
	max := math.Max(color[0], math.Max(color[1], color[2]))
	min := math.Min(color[0], math.Min(color[1], color[2]))
	chroma := max - min
	if chroma == 0 || turns == 0 {
		return color
	}
	var hue float64
	switch max {
	case color[0]:
		hue = math.Mod((color[1]-color[2])/chroma, 6)
	case color[1]:
		hue = (color[2]-color[0])/chroma + 2
	default:
		hue = (color[0]-color[1])/chroma + 4
	}
	hue = math.Mod(hue+turns*6, 6)
	if hue < 0 {
		hue += 6
	}
	x := chroma * (1 - math.Abs(math.Mod(hue, 2)-1))
	var rgb [3]float64
	switch int(hue) {
	case 0:
		rgb = [3]float64{chroma, x, 0}
	case 1:
		rgb = [3]float64{x, chroma, 0}
	case 2:
		rgb = [3]float64{0, chroma, x}
	case 3:
		rgb = [3]float64{0, x, chroma}
	case 4:
		rgb = [3]float64{x, 0, chroma}
	default:
		rgb = [3]float64{chroma, 0, x}
	}
	for i := range rgb {
		rgb[i] += min
	}
	return rgb
}

func parseColor(color string) [3]float64 {
	value, _ := strconv.ParseUint(color[1:], 16, 24)
	return [3]float64{float64(value>>16) / 255, float64((value>>8)&255) / 255, float64(value&255) / 255}
}

func colorHex(color [3]float64) string {
	return fmt.Sprintf("#%02x%02x%02x", channel(color[0]), channel(color[1]), channel(color[2]))
}

func channel(value float64) int {
	return int(math.Round(math.Max(0, math.Min(1, value)) * 255))
}

func whiteOnly(profile config.Profile) bool {
	hasWhite := false
	for _, ch := range profile.Channels {
		if ch.Kind == "red" || ch.Kind == "green" || ch.Kind == "blue" {
			return false
		}
		hasWhite = hasWhite || ch.Kind == "white" || ch.Kind == "pilot150-shutter"
	}
	return hasWhite
}

func render(profile config.Profile, value light, master float64, blackout bool, position position) ([]int, bool) {
	kinds := make(map[string]bool)
	for _, ch := range profile.Channels {
		kinds[ch.Kind] = true
	}
	rgb := value.RGB
	uv := value.UV
	// With a dimmer, put brightness there once, not on both the colour and dimmer.
	if kinds["dimmer"] && value.Intensity > 0 {
		for i := range rgb {
			rgb[i] /= value.Intensity
		}
		uv /= value.Intensity
	}
	white, amber := 0.0, 0.0
	if kinds["white"] {
		if whiteOnly(profile) {
			white = value.Intensity
			if kinds["dimmer"] {
				white = 1
			}
		} else {
			white = math.Min(rgb[0], math.Min(rgb[1], rgb[2])) * profile.WhiteMix
		}
		for i := range rgb {
			rgb[i] -= white
		}
	}
	// Approximate an amber emitter as full red plus half green.
	if kinds["amber"] {
		amber = math.Min(rgb[0], rgb[1]*2) * profile.AmberMix
		rgb[0] -= amber
		rgb[1] -= amber * 0.5
	}
	scale := master
	if kinds["dimmer"] {
		scale = 1
	}
	mapped := map[string]float64{
		"red": rgb[0] * scale, "green": rgb[1] * scale, "blue": rgb[2] * scale,
		"white": white * scale, "amber": amber * scale, "uv": uv * scale,
		"dimmer": value.Intensity * master,
		"pan":    position.pan, "tilt": position.tilt,
	}
	channels := make([]int, profile.Footprint)
	for _, ch := range profile.Channels {
		if ch.Kind == "fixed" {
			if blackout && ch.BlackoutValue != nil {
				channels[ch.Offset] = *ch.BlackoutValue
			} else {
				channels[ch.Offset] = *ch.Value
			}
		} else if ch.Kind == "pan" || ch.Kind == "tilt" {
			channels[ch.Offset] = channel(mapped[ch.Kind])
		} else if ch.Kind == "pilot150-shutter" {
			if !blackout {
				intensity := math.Max(0, math.Min(1, value.Intensity*master))
				if intensity > 0 {
					channels[ch.Offset] = 22 + int(math.Round(intensity*88))
				}
			}
		} else if !blackout {
			channels[ch.Offset] = channel(mapped[ch.Kind])
		}
	}
	return channels, value.UV > 0 && !kinds["uv"]
}
