package server

import (
	"bytes"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"stageglowdmx/internal/config"
	"stageglowdmx/internal/engine"
	"stageglowdmx/internal/output"
)

func TestVisualisationPictureUpload(t *testing.T) {
	h, _, dir := setup(t)
	img := image.NewRGBA(image.Rect(0, 0, 2, 1))
	img.Set(0, 0, color.RGBA{R: 255, A: 255})
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	w := request(h, http.MethodPost, "/api/visualisation/images", buf.String())
	var uploaded struct{ ID string }
	if w.Code != http.StatusCreated || json.Unmarshal(w.Body.Bytes(), &uploaded) != nil || !imageID.MatchString(uploaded.ID) {
		t.Fatalf("upload: %d %s", w.Code, w.Body.String())
	}
	w = request(h, http.MethodGet, "/api/visualisation/images/"+uploaded.ID, "")
	if w.Code != http.StatusOK || !bytes.Equal(w.Body.Bytes(), buf.Bytes()) || w.Header().Get("Content-Type") != "image/png" {
		t.Fatalf("image response: %d %s", w.Code, w.Header().Get("Content-Type"))
	}
	w = request(h, http.MethodGet, "/api/visualisation/images", "")
	if !strings.Contains(w.Body.String(), uploaded.ID) {
		t.Fatal("picture missing from list", w.Body.String())
	}
	if _, err := os.Stat(filepath.Join(dir, "visualisation-images", uploaded.ID)); err != nil {
		t.Fatal(err)
	}
	for _, invalid := range []string{"<svg/>", buf.String()[:20]} {
		if w := request(h, http.MethodPost, "/api/visualisation/images", invalid); w.Code != http.StatusBadRequest {
			t.Fatalf("invalid image accepted: %d", w.Code)
		}
	}
	if w := request(h, http.MethodPost, "/api/visualisation/images", strings.Repeat("x", maxVisualisationImageBytes+1)); w.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("large image accepted: %d", w.Code)
	}
	if w := request(h, http.MethodGet, "/api/visualisation/images/..%2fconfig.json", ""); w.Code != http.StatusNotFound {
		t.Fatalf("path traversal accepted: %d", w.Code)
	}
}

func TestProjectionPictureOverrideAndInheritance(t *testing.T) {
	first, second := strings.Repeat("a", 64), strings.Repeat("b", 64)
	cfg := config.Config{Moods: []config.Mood{
		{ID: "m", Visualisation: "image", VisualisationImage: first},
		{ID: "fx", Visualisation: "image", VisualisationImage: second},
	}}
	state := engine.State{ActiveMoodID: "m", ActiveEffectID: "fx"}
	check := func(look, id string) {
		t.Helper()
		if got := projectionState(cfg, state, output.Status{}); got.Look != look || got.Image != id {
			t.Fatalf("got %+v, want %s %s", got, look, id)
		}
	}
	check("image", second)
	cfg.Moods[1].Visualisation = ""
	check("image", first)
	cfg.Moods[1].Visualisation = "blank"
	check("blank", "")
}
