package config

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net"
	"regexp"
	"strings"
)

const SchemaVersion = 1
const MaxShowSlots = 24

type Channel struct {
	Offset        int    `json:"offset"`
	Kind          string `json:"kind"`
	Value         *int   `json:"value,omitempty"`
	BlackoutValue *int   `json:"blackoutValue,omitempty"`
}

type Profile struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	Footprint int       `json:"footprint"`
	Channels  []Channel `json:"channels"`
	WhiteMix  float64   `json:"whiteMix"`
	AmberMix  float64   `json:"amberMix"`
}

type Group struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type Fixture struct {
	ID             string          `json:"id"`
	Name           string          `json:"name"`
	ProfileID      string          `json:"profileId"`
	StartAddress   int             `json:"startAddress"`
	GroupID        string          `json:"groupId"`
	MovementLimits *MovementLimits `json:"movementLimits,omitempty"`
}

type MovementLimits struct {
	PanMin  float64 `json:"panMin"`
	PanMax  float64 `json:"panMax"`
	TiltMin float64 `json:"tiltMin"`
	TiltMax float64 `json:"tiltMax"`
}

type Movement struct {
	Pattern     string  `json:"pattern"`
	PanCenter   float64 `json:"panCenter"`
	TiltCenter  float64 `json:"tiltCenter"`
	PanRange    float64 `json:"panRange"`
	TiltRange   float64 `json:"tiltRange"`
	PeriodBeats float64 `json:"periodBeats"`
}

type Loadout struct {
	ID       string    `json:"id"`
	Name     string    `json:"name"`
	Fixtures []Fixture `json:"fixtures"`
}

type ArtNet struct {
	DestinationIP string `json:"destinationIp"`
	PortAddress   int    `json:"portAddress"`
}

type Output struct {
	Mode       string `json:"mode"`
	SerialPort string `json:"serialPort"`
}

type Audio struct {
	Source string `json:"source"`
	Device string `json:"device"`
}

type MoodGroup struct {
	GroupID      string    `json:"groupId"`
	ColorMode    string    `json:"colorMode"`
	Palette      []string  `json:"palette"`
	IntensityMin float64   `json:"intensityMin"`
	IntensityMax float64   `json:"intensityMax"`
	UV           float64   `json:"uv"`
	Movement     *Movement `json:"movement,omitempty"`
	Wheels       *Wheels   `json:"wheels,omitempty"`
}

type Wheels struct {
	Color    string  `json:"color"`
	Gobo     string  `json:"gobo"`
	Rotation string  `json:"rotation"`
	Speed    float64 `json:"speed"`
}

// Pilot150Wheels recognizes only the exact, safe 8-bit template, not a profile name.
func Pilot150Wheels(p Profile) bool {
	if p.Footprint != 8 || len(p.Channels) != 8 {
		return false
	}
	expected := []string{"fixed", "fixed", "fixed", "pilot150-shutter", "pan", "tilt", "fixed", "fixed"}
	seen := [8]bool{}
	for _, ch := range p.Channels {
		if ch.Offset < 0 || ch.Offset >= 8 || seen[ch.Offset] || ch.Kind != expected[ch.Offset] {
			return false
		}
		seen[ch.Offset] = true
		if ch.Kind == "fixed" && (ch.Value == nil || *ch.Value != 0 || (ch.BlackoutValue != nil && *ch.BlackoutValue != 0)) {
			return false
		}
		if ch.Kind != "fixed" && (ch.Value != nil || ch.BlackoutValue != nil) {
			return false
		}
	}
	return true
}

// MaxHueVariance is the largest random hue shift, as a fraction of the colour wheel in each direction.
const MaxHueVariance = 0.15

type Mood struct {
	ID                 string      `json:"id"`
	Name               string      `json:"name"`
	Type               string      `json:"type,omitempty"`
	Tags               []string    `json:"tags,omitempty"`
	LoadoutIDs         []string    `json:"loadoutIds,omitempty"`
	Visualisation      string      `json:"visualisation,omitempty"`
	VisualisationImage string      `json:"visualisationImage,omitempty"`
	VisualisationVideo string      `json:"visualisationVideo,omitempty"`
	BeatsPerChange     float64     `json:"beatsPerChange"`
	Smoothness         float64     `json:"smoothness"`
	HueVariance        float64     `json:"hueVariance,omitempty"`
	CrossfadeSeconds   float64     `json:"crossfadeSeconds"`
	Groups             []MoodGroup `json:"groups"`
	Effect             *Effect     `json:"effect,omitempty"`
}

type Effect struct {
	Pattern        string  `json:"pattern"`
	Activation     string  `json:"activation"`
	DurationBeats  float64 `json:"durationBeats"`
	OverrideColour bool    `json:"overrideColour"`
}

// Missing types in schema-1 configurations retain their original atmosphere behavior.
func (m Mood) IsBase() bool   { return m.Type == "base" }
func (m Mood) IsEffect() bool { return m.Type == "effect" }

type Show struct {
	ID          string   `json:"id,omitempty"`
	Name        string   `json:"name,omitempty"`
	LoadoutID   string   `json:"loadoutId,omitempty"`
	Slots       []string `json:"slots"`
	SlotIcons   []string `json:"slotIcons,omitempty"`
	PauseMoodID string   `json:"pauseMoodId"`
}

type Config struct {
	SchemaVersion   int       `json:"schemaVersion"`
	Profiles        []Profile `json:"profiles"`
	Groups          []Group   `json:"groups"`
	Loadouts        []Loadout `json:"loadouts"`
	ActiveLoadoutID string    `json:"activeLoadoutId"`
	ArtNet          ArtNet    `json:"artNet"`
	BPM             float64   `json:"bpm"`
	Moods           []Mood    `json:"moods"`
	Output          Output    `json:"output"`
	Audio           Audio     `json:"audio"`
	Show            Show      `json:"show"`
	SavedShows      []Show    `json:"savedShows,omitempty"`
}

func Defaults() Config {
	return Config{
		SchemaVersion: SchemaVersion,
		Profiles:      []Profile{},
		Groups:        []Group{},
		Loadouts:      []Loadout{},
		BPM:           120,
		Moods:         []Mood{},
		Output:        Output{Mode: "simulation"},
		Audio:         Audio{Source: "browser"},
		Show:          Show{ID: "default", Name: "Default show", Slots: make([]string, 8)},
	}
}

type ValidationError struct{ Message string }

func (e *ValidationError) Error() string { return e.Message }

func invalid(format string, args ...any) error {
	return &ValidationError{Message: fmt.Sprintf(format, args...)}
}

// Decode accepts one complete configuration, never a partial update.
func Decode(r io.Reader) (Config, error) {
	c := Defaults()
	d := json.NewDecoder(r)
	var raw json.RawMessage
	if err := d.Decode(&raw); err != nil {
		return c, fmt.Errorf("decode configuration: %w", err)
	}
	var extra any
	if err := d.Decode(&extra); !errors.Is(err, io.EOF) {
		if err == nil {
			return c, errors.New("configuration must contain exactly one JSON value")
		}
		return c, fmt.Errorf("trailing configuration data: %w", err)
	}
	strict := json.NewDecoder(bytes.NewReader(raw))
	strict.DisallowUnknownFields()
	if err := strict.Decode(&c); err != nil {
		return c, fmt.Errorf("decode configuration: %w", err)
	}
	var object map[string]json.RawMessage
	if err := json.Unmarshal(raw, &object); err != nil {
		return c, fmt.Errorf("configuration must be an object: %w", err)
	}
	if err := required(object, "schemaVersion", "profiles", "groups", "loadouts", "activeLoadoutId", "artNet", "bpm"); err != nil {
		return c, err
	}
	for collection, fields := range map[string][]string{
		"profiles": {"id", "name", "footprint", "channels", "whiteMix", "amberMix"},
		"groups":   {"id", "name"},
		"loadouts": {"id", "name", "fixtures"},
	} {
		var items []map[string]json.RawMessage
		_ = json.Unmarshal(object[collection], &items)
		for _, item := range items {
			if err := required(item, fields...); err != nil {
				return c, err
			}
			nested, nestedFields := "channels", []string{"offset", "kind"}
			if collection == "loadouts" {
				nested, nestedFields = "fixtures", []string{"id", "name", "profileId", "startAddress", "groupId"}
			} else if collection != "profiles" {
				continue
			}
			var children []map[string]json.RawMessage
			_ = json.Unmarshal(item[nested], &children)
			for _, child := range children {
				if err := required(child, nestedFields...); err != nil {
					return c, err
				}
			}
		}
	}
	var artNet map[string]json.RawMessage
	_ = json.Unmarshal(object["artNet"], &artNet)
	if err := required(artNet, "destinationIp", "portAddress"); err != nil {
		return c, err
	}
	if data, exists := object["output"]; exists {
		var output map[string]json.RawMessage
		if err := json.Unmarshal(data, &output); err != nil {
			return c, err
		}
		if data, exists := object["audio"]; exists {
			var audio map[string]json.RawMessage
			if err := json.Unmarshal(data, &audio); err != nil {
				return c, err
			}
			if err := required(audio, "source", "device"); err != nil {
				return c, err
			}
		}
		if err := required(output, "mode", "serialPort"); err != nil {
			return c, err
		}
	}
	if data, exists := object["show"]; exists {
		var show map[string]json.RawMessage
		if err := json.Unmarshal(data, &show); err != nil {
			return c, err
		}
		if err := required(show, "slots", "pauseMoodId"); err != nil {
			return c, err
		}
		if err := validateShowIconsJSON(show); err != nil {
			return c, err
		}
		var slots []json.RawMessage
		_ = json.Unmarshal(show["slots"], &slots)
		for _, slot := range slots {
			if bytes.Equal(bytes.TrimSpace(slot), []byte("null")) {
				return c, invalid("show slots must be mood IDs or empty strings, not null")
			}
		}
	}
	if data, exists := object["savedShows"]; exists {
		var shows []map[string]json.RawMessage
		if err := json.Unmarshal(data, &shows); err != nil {
			return c, err
		}
		if shows == nil {
			return c, invalid("savedShows must be an array")
		}
		for _, show := range shows {
			if err := required(show, "id", "name", "slots", "pauseMoodId"); err != nil {
				return c, err
			}
			if err := validateShowIconsJSON(show); err != nil {
				return c, err
			}
			var slots []json.RawMessage
			if err := json.Unmarshal(show["slots"], &slots); err != nil {
				return c, err
			}

			for _, slot := range slots {
				if bytes.Equal(bytes.TrimSpace(slot), []byte("null")) {
					return c, invalid("show slots must be mood IDs or empty strings, not null")
				}
			}
		}
	}
	if moods, exists := object["moods"]; exists {
		var items []map[string]json.RawMessage
		if err := json.Unmarshal(moods, &items); err != nil {
			return c, err
		}
		for _, item := range items {
			if err := required(item, "id", "name", "beatsPerChange", "smoothness", "crossfadeSeconds", "groups"); err != nil {
				return c, err
			}
			for _, field := range []string{"visualisation", "visualisationImage", "visualisationVideo"} {
				if data, exists := item[field]; exists && bytes.Equal(bytes.TrimSpace(data), []byte("null")) {
					return c, invalid("%s must be a string", field)
				}
			}
			if data, exists := item["effect"]; exists {
				var effect map[string]json.RawMessage
				if err := json.Unmarshal(data, &effect); err != nil {
					return c, err
				}
				if err := required(effect, "pattern", "activation", "durationBeats", "overrideColour"); err != nil {
					return c, err
				}
			}
			var settings []map[string]json.RawMessage
			_ = json.Unmarshal(item["groups"], &settings)
			for _, setting := range settings {
				if err := required(setting, "groupId", "colorMode", "palette", "intensityMin", "intensityMax", "uv"); err != nil {
					return c, err
				}
				if data, exists := setting["wheels"]; exists {
					var wheels map[string]json.RawMessage
					if err := json.Unmarshal(data, &wheels); err != nil {
						return c, err
					}
					if err := required(wheels, "color", "gobo", "rotation", "speed"); err != nil {
						return c, err
					}
				}
			}
		}
	}
	return c, c.Validate()
}

func validateShowIconsJSON(show map[string]json.RawMessage) error {
	data, exists := show["slotIcons"]
	if !exists {
		return nil
	}
	var icons []json.RawMessage
	if err := json.Unmarshal(data, &icons); err != nil {
		return err
	}
	if icons == nil {
		return invalid("show.slotIcons must be an array")
	}
	for _, icon := range icons {
		if bytes.Equal(bytes.TrimSpace(icon), []byte("null")) {
			return invalid("show.slotIcons must contain icon IDs or empty strings")
		}
	}
	return nil
}

func required(object map[string]json.RawMessage, fields ...string) error {
	for _, field := range fields {
		if _, ok := object[field]; !ok {
			return invalid("configuration field %q is required", field)
		}
	}
	for field, value := range object {
		if bytes.Equal(bytes.TrimSpace(value), []byte("null")) {
			return invalid("configuration field %q must not be null", field)
		}
	}
	return nil
}

func identity(id, name, collection string, seen map[string]bool) error {
	if strings.TrimSpace(id) == "" || strings.TrimSpace(name) == "" {
		return invalid("%s requires nonblank id and name", collection)
	}
	if seen[id] {
		return invalid("%s has duplicate id %q", collection, id)
	}
	seen[id] = true
	return nil
}

func unit(v float64) bool { return !math.IsNaN(v) && !math.IsInf(v, 0) && v >= 0 && v <= 1 }

func (c Config) Validate() error {
	if c.SchemaVersion != SchemaVersion {
		return invalid("unsupported schemaVersion %d; this application supports version %d", c.SchemaVersion, SchemaVersion)
	}
	if c.Profiles == nil || c.Groups == nil || c.Loadouts == nil {
		return invalid("profiles, groups and loadouts must be arrays, not null or missing")
	}
	if c.Audio.Source != "browser" && c.Audio.Source != "host" {
		return invalid("audio.source must be browser or host")
	}
	if len(c.Audio.Device) > 1024 || strings.ContainsRune(c.Audio.Device, 0) {
		return invalid("audio.device is invalid")
	}
	if c.Output.Mode != "simulation" && c.Output.Mode != "enttec" && c.Output.Mode != "eurolite-mk2" && c.Output.Mode != "artnet" {
		return invalid("output.mode must be simulation, enttec, eurolite-mk2 or artnet")
	}
	if c.Output.SerialPort != "" && (!serialPath.MatchString(c.Output.SerialPort) ||
		strings.HasSuffix(c.Output.SerialPort, "/.") || strings.HasSuffix(c.Output.SerialPort, "/..")) {
		return invalid("output.serialPort must be COM1 or higher, /dev/ttyUSB*, /dev/ttyACM*, or /dev/serial/by-id/<device>")
	}
	profiles := make(map[string]Profile)
	ids := make(map[string]bool)
	for _, p := range c.Profiles {
		if err := identity(p.ID, p.Name, "profiles", ids); err != nil {
			return err
		}
		if p.Footprint < 1 || p.Footprint > 512 || len(p.Channels) != p.Footprint {
			return invalid("profile %q must cover every channel of a footprint from 1 to 512", p.ID)
		}
		if !unit(p.WhiteMix) || !unit(p.AmberMix) {
			return invalid("profile %q mix values must be finite numbers from 0 to 1", p.ID)
		}
		offsets := make(map[int]bool)
		kinds := make(map[string]bool)
		for _, ch := range p.Channels {
			if ch.Offset < 0 || ch.Offset >= p.Footprint || offsets[ch.Offset] {
				return invalid("profile %q has an invalid or duplicate channel offset %d", p.ID, ch.Offset)
			}
			offsets[ch.Offset] = true
			switch ch.Kind {
			case "red", "green", "blue", "white", "amber", "uv", "dimmer", "pan", "tilt", "pilot150-shutter":
				if (ch.Kind == "dimmer" || ch.Kind == "pan" || ch.Kind == "tilt" || ch.Kind == "pilot150-shutter") && kinds[ch.Kind] {
					return invalid("profile %q has duplicate %s channels", p.ID, ch.Kind)
				}
				if ch.Kind == "pilot150-shutter" && (ch.Value != nil || ch.BlackoutValue != nil) {
					return invalid("profile %q Pilot 150 shutter cannot have fixed or blackout values", p.ID)
				}
				kinds[ch.Kind] = true
			case "fixed":
				if ch.Value == nil {
					return invalid("profile %q fixed channel requires value", p.ID)
				}
			default:
				return invalid("profile %q has unsupported channel kind %q", p.ID, ch.Kind)
			}
			for _, value := range []*int{ch.Value, ch.BlackoutValue} {
				if value != nil && (*value < 0 || *value > 255) {
					return invalid("profile %q channel values must be from 0 to 255", p.ID)
				}
			}
		}
		hasRGB := kinds["red"] || kinds["green"] || kinds["blue"]
		if kinds["pilot150-shutter"] && (hasRGB || kinds["white"] || kinds["amber"] || kinds["uv"] || kinds["dimmer"]) {
			return invalid("profile %q Pilot 150 shutter cannot be combined with other lighting channels", p.ID)
		}
		if kinds["pan"] != kinds["tilt"] {
			return invalid("profile %q must define both pan and tilt channels", p.ID)
		}
		if (hasRGB || (!kinds["white"] && !kinds["pilot150-shutter"])) && (!kinds["red"] || !kinds["green"] || !kinds["blue"]) {
			return invalid("profile %q requires complete RGB channels or white-only lighting", p.ID)
		}
		profiles[p.ID] = p
	}
	groups := make(map[string]bool)
	for _, g := range c.Groups {
		if err := identity(g.ID, g.Name, "groups", groups); err != nil {
			return err
		}
	}
	loadouts := make(map[string]bool)
	for _, l := range c.Loadouts {
		if err := identity(l.ID, l.Name, "loadouts", loadouts); err != nil {
			return err
		}
		if l.Fixtures == nil {
			return invalid("loadout %q fixtures must be an array", l.ID)
		}
		fixtures := make(map[string]bool)
		var occupied [512]bool
		for _, f := range l.Fixtures {
			if err := identity(f.ID, f.Name, "fixtures in "+l.ID, fixtures); err != nil {
				return err
			}
			p, ok := profiles[f.ProfileID]
			if !ok || !groups[f.GroupID] {
				return invalid("fixture %q must reference an existing profile and group", f.ID)
			}
			if f.StartAddress < 1 || f.StartAddress > 512 || p.Footprint > 513-f.StartAddress {
				return invalid("fixture %q footprint must fit in addresses 1 to 512", f.ID)
			}
			moving := false
			for _, ch := range p.Channels {
				moving = moving || ch.Kind == "pan" || ch.Kind == "tilt"
			}
			if moving {
				if f.MovementLimits != nil && (!unit(f.MovementLimits.PanMin) || !unit(f.MovementLimits.PanMax) ||
					!unit(f.MovementLimits.TiltMin) || !unit(f.MovementLimits.TiltMax) ||
					f.MovementLimits.PanMin > f.MovementLimits.PanMax || f.MovementLimits.TiltMin > f.MovementLimits.TiltMax) {
					return invalid("fixture %q movement limits must be ordered values from 0 to 1", f.ID)
				}
			} else if f.MovementLimits != nil {
				return invalid("fixture %q has movement limits but its profile has no pan/tilt channels", f.ID)
			}
			for offset := 0; offset < p.Footprint; offset++ {
				address := f.StartAddress - 1 + offset
				if occupied[address] {
					return invalid("fixture %q overlaps another fixture at address %d", f.ID, address+1)
				}
				occupied[address] = true
			}
		}
	}
	if c.ActiveLoadoutID != "" && !loadouts[c.ActiveLoadoutID] {
		return invalid("activeLoadoutId must reference an existing loadout or be empty")
	}
	if c.ArtNet.DestinationIP != "" {
		ip := net.ParseIP(c.ArtNet.DestinationIP)
		if ip == nil || ip.To4() == nil || strings.Contains(c.ArtNet.DestinationIP, ":") ||
			(!ip.IsGlobalUnicast() && !ip.IsLoopback() && !ip.IsLinkLocalUnicast()) || ip.To4()[0] == 0 {
			return invalid("artNet.destinationIp must be an IPv4 unicast address or empty")
		}
	}
	if c.ArtNet.PortAddress < 0 || c.ArtNet.PortAddress > 32767 {
		return invalid("artNet.portAddress must be from 0 to 32767")
	}
	if math.IsNaN(c.BPM) || math.IsInf(c.BPM, 0) || c.BPM < 20 || c.BPM > 300 {
		return invalid("bpm must be a finite number from 20 to 300")
	}
	if err := validateMoods(c.Moods, groups); err != nil {
		return err
	}
	for _, mood := range c.Moods {
		seenTags, seenLoadouts := map[string]bool{}, map[string]bool{}
		for _, tag := range mood.Tags {
			key := strings.ToLower(strings.TrimSpace(tag))
			if key == "" || seenTags[key] {
				return invalid("mood %q tags must be nonblank and unique", mood.ID)
			}
			seenTags[key] = true
		}
		for _, id := range mood.LoadoutIDs {
			if !loadouts[id] || seenLoadouts[id] {
				return invalid("mood %q loadouts must reference existing loadouts at most once", mood.ID)
			}
			seenLoadouts[id] = true
		}
	}
	moodIDs := make(map[string]bool)
	for _, mood := range c.Moods {
		moodIDs[mood.ID] = true
	}
	showIDs := map[string]bool{}
	for index, show := range append([]Show{c.Show}, c.SavedShows...) {
		if index > 0 || show.ID != "" || show.Name != "" {
			if err := identity(show.ID, show.Name, "shows", showIDs); err != nil {
				return err
			}
		}
		if show.LoadoutID != "" && !loadouts[show.LoadoutID] {
			return invalid("show loadout must reference an existing loadout or be empty")
		}
		if len(show.Slots) < 8 || len(show.Slots) > MaxShowSlots {
			return invalid("show.slots must contain 8-24 mood IDs or empty strings")
		}
		if len(show.SlotIcons) != 0 && len(show.SlotIcons) != len(show.Slots) {
			return invalid("show.slotIcons must match the number of show slots")
		}
		for _, icon := range show.SlotIcons {
			if icon != "" && !showIconID.MatchString(icon) {
				return invalid("show.slotIcons must contain valid icon IDs or empty strings")
			}
		}
		for _, id := range append(append([]string{}, show.Slots...), show.PauseMoodID) {
			if id != "" && !moodIDs[id] {
				return invalid("show must reference existing moods or empty strings")
			}
			for _, mood := range c.Moods {
				if mood.ID == show.PauseMoodID && (mood.IsBase() || mood.IsEffect()) {
					return invalid("show.pauseMoodId must reference an atmosphere mood")
				}
			}
		}
	}
	return nil
}

var showIconID = regexp.MustCompile(`^[a-z0-9-]{1,48}$`)
var visualisationImageID = regexp.MustCompile(`^[a-f0-9]{64}$`)
var serialPath = regexp.MustCompile(`^(COM[1-9][0-9]*|/dev/tty(USB|ACM)[0-9]+|/dev/serial/by-id/[A-Za-z0-9_:.+-]+)$`)

func validateMoods(moods []Mood, groups map[string]bool) error {
	if moods == nil {
		return invalid("moods must be an array, not null")
	}
	ids := make(map[string]bool)
	for _, m := range moods {
		if err := identity(m.ID, m.Name, "moods", ids); err != nil {
			return err
		}
		if m.Type != "" && m.Type != "atmosphere" && m.Type != "base" && !m.IsEffect() {
			return invalid("mood %q type must be atmosphere, base or effect", m.ID)
		}
		switch m.Visualisation {
		case "", "flow", "aurora", "constellation", "ripples", "kaleidoscope", "waves", "background", "blank", "image", "video":
		default:
			return invalid("mood %q has an unsupported visualisation", m.ID)
		}
		if (m.VisualisationImage != "" && !visualisationImageID.MatchString(m.VisualisationImage)) || (m.Visualisation == "image" && m.VisualisationImage == "") {
			return invalid("mood %q picture must reference an uploaded image", m.ID)
		}
		if (m.VisualisationVideo != "" && !visualisationImageID.MatchString(m.VisualisationVideo)) || (m.Visualisation == "video" && m.VisualisationVideo == "") {
			return invalid("mood %q video must reference an uploaded video", m.ID)
		}
		if m.IsEffect() {
			if m.Effect == nil {
				return invalid("effect mood %q requires effect settings", m.ID)
			}
			fx := m.Effect
			if fx.Pattern != "swell" && fx.Pattern != "accent" && fx.Pattern != "solo" && fx.Pattern != "pulse" {
				return invalid("effect pattern must be swell, accent, solo or pulse")
			}
			if fx.Activation != "timed" && fx.Activation != "hold" && fx.Activation != "toggle" {
				return invalid("effect activation must be timed, hold or toggle")
			}
			if !finiteRange(fx.DurationBeats, 0.25, 128) {
				return invalid("effect duration must be 0.25-128 beats")
			}
			if len(m.Groups) == 0 || m.HueVariance != 0 {
				return invalid("effects need at least one group and no hue variance")
			}
		} else if m.Effect != nil {
			return invalid("only effect moods may have effect settings")
		}
		if !finiteRange(m.BeatsPerChange, 0.25, 128) || !finiteRange(m.Smoothness, 0.05, 1) ||
			!finiteRange(m.CrossfadeSeconds, 0, 30) {
			return invalid("mood %q requires beatsPerChange 0.25-128, smoothness 0.05-1 and crossfadeSeconds 0-30", m.ID)
		}
		if !finiteRange(m.HueVariance, 0, MaxHueVariance) {
			return invalid("mood %q hueVariance must be 0-%.2f", m.ID, MaxHueVariance)
		}
		if m.IsBase() && m.HueVariance != 0 {
			return invalid("base mood %q must not use hue variance", m.ID)
		}
		if m.Groups == nil {
			return invalid("mood %q groups must be an array", m.ID)
		}
		seen := make(map[string]bool)
		for _, g := range m.Groups {
			if !groups[g.GroupID] || seen[g.GroupID] {
				return invalid("mood %q must reference each existing group at most once", m.ID)
			}
			seen[g.GroupID] = true
			if g.ColorMode != "static" && g.ColorMode != "palette" {
				return invalid("mood %q colorMode must be static or palette", m.ID)
			}
			if len(g.Palette) < 1 || len(g.Palette) > 32 {
				return invalid("mood %q palette must contain 1-32 #RRGGBB colours", m.ID)
			}
			for _, color := range g.Palette {
				if len(color) != 7 || color[0] != '#' || strings.Trim(color[1:], "0123456789abcdefABCDEF") != "" {
					return invalid("mood %q palette colours must use #RRGGBB", m.ID)
				}
			}
			if !unit(g.IntensityMin) || !unit(g.IntensityMax) || g.IntensityMin > g.IntensityMax || !unit(g.UV) {
				return invalid("mood %q intensity must be an ordered range from 0 to 1, and UV from 0 to 1", m.ID)
			}
			if g.Wheels != nil {
				w := g.Wheels
				switch w.Color {
				case "white", "red", "yellow", "light-green", "pink", "uv", "cyan", "green", "blue", "orange", "palette":
				default:
					return invalid("unsupported Pilot 150 wheel colour %q", w.Color)
				}
				switch w.Gobo {
				case "open", "swirl", "tri-ring", "windmill", "multi-circle", "stars", "ring", "three-prong":
				default:
					return invalid("unsupported Pilot 150 gobo %q", w.Gobo)
				}
				if (w.Rotation != "stopped" && w.Rotation != "direction1" && w.Rotation != "direction2") || !unit(w.Speed) {
					return invalid("Pilot 150 rotation must be stopped, direction1 or direction2 with speed 0-1")
				}
				if m.IsEffect() && !m.Effect.OverrideColour {
					return invalid("intensity-only effects cannot override wheels")
				}
			}
			if g.Movement != nil {
				if m.IsBase() || m.IsEffect() {
					return invalid("only atmosphere moods may define movement")
				}
				movement := g.Movement
				switch movement.Pattern {
				case "circle", "sweep", "random", "horizontal-scan", "vertical-scan",
					"horizontal-figure-eight", "horizontal-triple-eight", "vertical-triple-eight", "square":
				default:
					return invalid("unsupported movement pattern %q", movement.Pattern)
				}
				if !unit(movement.PanCenter) || !unit(movement.TiltCenter) ||
					!unit(movement.PanRange) || !unit(movement.TiltRange) ||
					!finiteRange(movement.PeriodBeats, 1, 128) {
					return invalid("movement centers and ranges must be 0-1 and periodBeats 1-128")
				}
			}
			if m.IsBase() && (g.ColorMode != "static" || len(g.Palette) != 1 || g.IntensityMin != g.IntensityMax) {
				return invalid("base mood %q requires one static colour and fixed intensity per group", m.ID)
			}
			if m.IsEffect() && (g.ColorMode != "static" || len(g.Palette) != 1 || g.IntensityMin != g.IntensityMax) {
				return invalid("effects require one static target colour and intensity per group")
			}
		}
	}
	return nil
}

func finiteRange(v, min, max float64) bool {
	return !math.IsNaN(v) && !math.IsInf(v, 0) && v >= min && v <= max
}

func clone(c Config) Config {
	c.Show.Slots = append([]string{}, c.Show.Slots...)
	c.Show.SlotIcons = append([]string(nil), c.Show.SlotIcons...)
	c.SavedShows = append([]Show(nil), c.SavedShows...)
	for i := range c.SavedShows {
		c.SavedShows[i].Slots = append([]string{}, c.SavedShows[i].Slots...)
		c.SavedShows[i].SlotIcons = append([]string(nil), c.SavedShows[i].SlotIcons...)
	}
	c.Profiles = append([]Profile{}, c.Profiles...)
	for i := range c.Profiles {
		c.Profiles[i].Channels = append([]Channel{}, c.Profiles[i].Channels...)
		for j := range c.Profiles[i].Channels {
			ch := &c.Profiles[i].Channels[j]
			if ch.Value != nil {
				value := *ch.Value
				ch.Value = &value
			}

			if ch.BlackoutValue != nil {
				value := *ch.BlackoutValue
				ch.BlackoutValue = &value
			}
		}
	}
	c.Groups = append([]Group{}, c.Groups...)
	c.Loadouts = append([]Loadout{}, c.Loadouts...)
	for i := range c.Loadouts {
		c.Loadouts[i].Fixtures = append([]Fixture{}, c.Loadouts[i].Fixtures...)
		for j := range c.Loadouts[i].Fixtures {
			if c.Loadouts[i].Fixtures[j].MovementLimits != nil {
				limits := *c.Loadouts[i].Fixtures[j].MovementLimits
				c.Loadouts[i].Fixtures[j].MovementLimits = &limits
			}
		}
	}
	c.Moods = append([]Mood{}, c.Moods...)
	for i := range c.Moods {
		c.Moods[i].Tags = append([]string(nil), c.Moods[i].Tags...)
		c.Moods[i].LoadoutIDs = append([]string(nil), c.Moods[i].LoadoutIDs...)
		if c.Moods[i].Effect != nil {
			effect := *c.Moods[i].Effect
			c.Moods[i].Effect = &effect
		}
		c.Moods[i].Groups = append([]MoodGroup{}, c.Moods[i].Groups...)
		for j := range c.Moods[i].Groups {
			c.Moods[i].Groups[j].Palette = append([]string{}, c.Moods[i].Groups[j].Palette...)
			if c.Moods[i].Groups[j].Movement != nil {
				movement := *c.Moods[i].Groups[j].Movement
				c.Moods[i].Groups[j].Movement = &movement
			}
			if c.Moods[i].Groups[j].Wheels != nil {
				wheels := *c.Moods[i].Groups[j].Wheels
				c.Moods[i].Groups[j].Wheels = &wheels
			}
		}
	}
	return c
}

func (c Config) Copy() Config { return clone(c) }
