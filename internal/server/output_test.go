package server

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"testing"
	"time"

	"stageglowdmx/internal/config"
	"stageglowdmx/internal/engine"
	"stageglowdmx/internal/output"
)

type usbDevice struct {
	frames []output.Frame
}

func (d *usbDevice) WriteFrame(_ context.Context, frame output.Frame) error {
	d.frames = append(d.frames, frame)
	return nil
}
func (d *usbDevice) Close(context.Context) error { return nil }

func TestUSBOutputAPI(t *testing.T) {
	for _, mode := range []string{"enttec", "eurolite-mk2"} {
		t.Run(mode, func(t *testing.T) { testUSBOutputAPI(t, mode) })
	}
}

func testUSBOutputAPI(t *testing.T, mode string) {
	t.Helper()
	_, store, _ := setup(t)
	c := store.Get()
	c.Output = config.Output{Mode: mode, SerialPort: "COM3"}
	c.Profiles = []config.Profile{{
		ID: "rgb", Name: "RGB", Footprint: 3, WhiteMix: 1, AmberMix: 1,
		Channels: []config.Channel{{Offset: 0, Kind: "red"}, {Offset: 1, Kind: "green"}, {Offset: 2, Kind: "blue"}},
	}}
	c.Groups = []config.Group{{ID: "front", Name: "Front"}}
	c.Loadouts = []config.Loadout{{ID: "rig", Name: "Rig", Fixtures: []config.Fixture{{
		ID: "one", Name: "One", ProfileID: "rgb", GroupID: "front", StartAddress: 1,
	}}}}
	c.ActiveLoadoutID = "rig"
	c.Moods = []config.Mood{{
		ID: "red", Name: "Red", BeatsPerChange: 8, Smoothness: 1,
		Groups: []config.MoodGroup{{GroupID: "front", ColorMode: "static", Palette: []string{"#ff0000"}, IntensityMin: 1, IntensityMax: 1}},
	}}
	c.Moods = append(c.Moods, config.Mood{ID: "base", Name: "Front base", Type: "base", BeatsPerChange: 8, Smoothness: 1,
		Groups: []config.MoodGroup{{GroupID: "front", ColorMode: "static", Palette: []string{"#0000ff"}, IntensityMin: 0.25, IntensityMax: 0.25}}})
	c.Moods = append(c.Moods, config.Mood{ID: "fx", Name: "Blue highlight", Type: "effect", BeatsPerChange: 4, Smoothness: 1,
		Effect: &config.Effect{Pattern: "solo", Activation: "toggle", DurationBeats: 4, OverrideColour: true},
		Groups: []config.MoodGroup{{GroupID: "front", ColorMode: "static", Palette: []string{"#0000ff"}, IntensityMin: 1, IntensityMax: 1}}})
	if err := store.Save(c); err != nil {
		t.Fatal(err)
	}
	device := &usbDevice{}
	now := time.Unix(1000, 0)
	controller := output.New(c, engine.New(c, func() time.Time { return now }, 1), func(string) (output.Device, error) { return device, nil })
	defer controller.Shutdown()
	h := NewWithOutput(store, nil, controller)
	call := func(method, path, body string, status int) {
		t.Helper()
		w := request(h, method, path, body)
		if w.Code != status {
			t.Fatalf("%s %s: %d %s", method, path, w.Code, w.Body.String())
		}
	}
	state := func() struct {
		engine.State
		Output output.Status `json:"output"`
	} {
		t.Helper()
		var result struct {
			engine.State
			Output output.Status `json:"output"`
		}
		if err := json.Unmarshal(request(h, "GET", "/api/state", "").Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		return result
	}
	for _, invalid := range []string{`{}`, `{"enabled":null}`, `{"enabled":true,"port":"COM4"}`, `{"enabled":true} {}`} {
		call("POST", "/api/output", invalid, 400)
	}
	call("POST", "/api/output/reconnect", `{"enabled":true}`, 400)
	call("POST", "/api/output/reconnect", `{}`, 409)
	call("POST", "/api/lighting", `{"action":"blackout","enabled":false}`, 409)
	call("POST", "/api/simulation", `{"action":"select","moodId":"red"}`, 200)
	call("POST", "/api/simulation", `{"action":"blackout","enabled":false}`, 200)
	call("POST", "/api/output", `{"enabled":true}`, 200)
	if s := state(); !s.Blackout || !s.OutputEnabled || s.EngineStatus != mode || s.Output.State != "enabled" {
		t.Fatal("enable must send blackout and publish hardware status", s)
	}
	if len(device.frames) != 1 || device.frames[0][0] != 0 {
		t.Fatal("unsafe first frame", device.frames)
	}
	call("POST", "/api/simulation", `{"action":"blackout","enabled":false}`, 409)
	call("POST", "/api/simulation", `{"action":"master","value":0.5}`, 409)
	call("POST", "/api/simulation", `{"action":"play","moodId":"red"}`, 409)
	call("POST", "/api/simulation", `{"action":"clear-base"}`, 409)
	call("POST", "/api/lighting", `{"action":"select","moodId":"base"}`, 200)
	if s := state(); s.ActiveBaseMoodID != "base" || s.ActiveMoodID != "red" || !s.Blackout {
		t.Fatal("hardware base selection did not preserve atmosphere/blackout", s)
	}
	call("POST", "/api/lighting", `{"action":"clear-base","enabled":true}`, 400)
	call("POST", "/api/lighting", `{"action":"clear-base"}`, 200)
	if s := state(); s.ActiveBaseMoodID != "" || s.ActiveMoodID != "red" {
		t.Fatal("No base altered atmosphere", s)
	}
	call("POST", "/api/lighting", `{"action":"blackout","enabled":false}`, 200)
	if device.frames[len(device.frames)-1][0] != 255 {
		t.Fatal("hardware release did not send mood")
	}
	count := len(device.frames)
	call("POST", "/api/output/reconnect", `{}`, 200)
	if s := state(); s.Blackout || !s.OutputEnabled || s.Output.State != "enabled" || len(device.frames) != count+1 || device.frames[count][0] != 255 {
		t.Fatal("reconnect changed live state or sent blackout", s)
	}
	call("POST", "/api/simulation", `{"action":"effect","moodId":"fx"}`, 409)
	call("POST", "/api/lighting", `{"action":"effect","moodId":"fx"}`, 200)
	now = now.Add(time.Second)
	call("POST", "/api/lighting", `{"action":"master","value":1}`, 200)
	// Force a synchronous hardware write of the effect frame.
	call("POST", "/api/lighting", `{"action":"blackout","enabled":false}`, 200)
	if frame := device.frames[len(device.frames)-1]; frame[0] != 0 || frame[2] != 255 {
		t.Fatal("effect was not rendered through USB", frame[:3])
	}
	call("POST", "/api/simulation", `{"action":"stop-effect"}`, 409)
	call("POST", "/api/lighting", `{"action":"stop-effect","moodId":"fx"}`, 200)
	call("POST", "/api/lighting", `{"action":"effect","moodId":"fx"}`, 200)
	call("POST", "/api/simulation", `{"action":"blackout","enabled":true}`, 200)
	if state().ActiveEffectID != "" {
		t.Fatal("hardware blackout retained effect")
	}
	if device.frames[len(device.frames)-1][0] != 0 {
		t.Fatal("emergency simulation blackout must also darken USB")
	}
	call("POST", "/api/lighting", `{"action":"play","moodId":"missing"}`, 400)
	call("POST", "/api/lighting", `{"action":"play","moodId":"red","enabled":true}`, 400)
	if !state().Blackout {
		t.Fatal("invalid play released blackout")
	}
	call("POST", "/api/lighting", `{"action":"play","moodId":"base"}`, 200)
	if s := state(); s.Blackout || s.ActiveBaseMoodID != "base" || s.ActiveMoodID != "red" {
		t.Fatal("performance Base button did not resume both layers", s)
	}
	call("POST", "/api/lighting", `{"action":"blackout","enabled":true}`, 200)
	call("POST", "/api/lighting", `{"action":"play","moodId":"red"}`, 200)
	if state().Blackout || device.frames[len(device.frames)-1][0] != 255 {
		t.Fatal("performance atmosphere button did not release blackout")
	}
	modified := c.Copy()
	modified.Loadouts[0].Fixtures[0].StartAddress = 10
	call("PUT", "/api/config", payload(t, modified), 409)
	modified = c.Copy()
	modified.Output.Mode = "simulation"
	call("PUT", "/api/config", payload(t, modified), 409)
	call("POST", "/api/config/import", payload(t, c), 409)
	modified = c.Copy()
	modified.BPM = 60
	call("PUT", "/api/config", payload(t, modified), 200)
	var exported config.Config
	if err := json.Unmarshal(request(h, "GET", "/api/config/export", "").Body.Bytes(), &exported); err != nil {
		t.Fatal(err)
	}
	if exported.Output.Mode != "simulation" || exported.Output.SerialPort != "" || store.Get().Output.SerialPort != "COM3" {
		t.Fatal("export must strip local output without changing saved settings")
	}
	call("POST", "/api/output", `{"enabled":false}`, 200)
	call("POST", "/api/lighting", `{"action":"blackout","enabled":false}`, 409)
	call("POST", "/api/config/import", payload(t, c), 200)
	if s := state(); !s.Blackout || s.OutputEnabled || s.Output.Mode != "simulation" || store.Get().Output.SerialPort != "" {
		t.Fatal("import must reset local hardware settings and latch blackout", s)
	}

	failed := output.New(c, engine.New(c, nil, 1), func(string) (output.Device, error) {
		return nil, errors.New("device unplugged")
	})
	h = NewWithOutput(store, nil, failed)
	call(http.MethodPost, "/api/output", `{"enabled":true}`, 409)
	if s := state(); s.OutputEnabled || !s.Blackout || s.Output.State != "fault" || s.Output.Error == "" {
		t.Fatal("open error must be visible and disarmed", s)
	}

	opens := 0
	failedReconnect := output.New(c, engine.New(c, nil, 1), func(string) (output.Device, error) {
		opens++
		if opens == 1 {
			return &usbDevice{}, nil
		}
		return nil, errors.New("reconnect device unplugged")
	})
	defer failedReconnect.Shutdown()
	h = NewWithOutput(store, nil, failedReconnect)
	call("POST", "/api/output", `{"enabled":true}`, 200)
	call("POST", "/api/lighting", `{"action":"play","moodId":"red"}`, 200)
	w := request(h, "POST", "/api/output/reconnect", `{}`)
	if w.Code != http.StatusConflict || !strings.Contains(w.Body.String(), "reconnect device unplugged") {
		t.Fatal("reconnect error not returned", w.Code, w.Body.String())
	}
	if s := state(); s.OutputEnabled || !s.Blackout || s.Output.State != "fault" || !strings.Contains(s.Output.Error, "reconnect device unplugged") {
		t.Fatal("reconnect fault not published", s)
	}
}
