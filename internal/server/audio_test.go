package server

import (
	"encoding/json"
	"net/http"
	"testing"

	"stageglowdmx/internal/config"
	"stageglowdmx/internal/engine"
	"stageglowdmx/internal/output"
)

func TestAudioSettingsAndManualTempo(t *testing.T) {
	_, store, _ := setup(t)
	c := store.Get()
	controller := output.New(c, engine.New(c, nil, 1), nil)
	h := NewWithOutput(store, nil, controller)
	if w := request(h, "POST", "/api/audio", `{"enabled":true,"focus":"kick"}`); w.Code != http.StatusConflict {
		t.Fatalf("browser source enabled host: %d", w.Code)
	}
	for _, body := range []string{`{}`, `{"bpm":19}`, `{"bpm":301}`, `{"bpm":120,"extra":true}`} {
		if w := request(h, "POST", "/api/tempo", body); w.Code != http.StatusBadRequest {
			t.Fatalf("invalid tempo %s accepted: %d", body, w.Code)
		}
	}
	if w := request(h, "POST", "/api/tempo", `{"bpm":135}`); w.Code != http.StatusOK {
		t.Fatalf("manual tempo: %d %s", w.Code, w.Body.String())
	}
	if state, _ := controller.State(); state.BPM != 135 || store.Get().BPM != 120 {
		t.Fatalf("runtime tempo was not isolated from config: %+v", state)
	}
	c.Audio = config.Audio{Source: "host", Device: "private-device"}
	if w := request(h, "PUT", "/api/config", payload(t, c)); w.Code != http.StatusOK {
		t.Fatalf("save audio: %d %s", w.Code, w.Body.String())
	}
	if state, _ := controller.State(); state.BPM != 135 {
		t.Fatalf("unrelated config save reset runtime tempo: %v", state.BPM)
	}
	if w := request(h, "POST", "/api/audio", `{"enabled":true,"focus":"invalid"}`); w.Code != http.StatusConflict {
		t.Fatalf("invalid focus was accepted: %d", w.Code)
	}
	var exported config.Config
	if err := json.Unmarshal(request(h, "GET", "/api/config/export", "").Body.Bytes(), &exported); err != nil {
		t.Fatal(err)
	}
	if exported.Audio != (config.Audio{Source: "browser"}) {
		t.Fatalf("export leaked machine-local audio: %+v", exported.Audio)
	}
	if w := request(h, "POST", "/api/config/import", payload(t, c)); w.Code != http.StatusOK {
		t.Fatalf("import: %d %s", w.Code, w.Body.String())
	}
	if got := store.Get().Audio; got != (config.Audio{Source: "browser"}) {
		t.Fatalf("import restored machine-local audio: %+v", got)
	}
}
