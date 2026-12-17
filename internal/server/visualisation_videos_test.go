package server

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"stageglowdmx/internal/config"
	"stageglowdmx/internal/engine"
	"stageglowdmx/internal/output"
)

func testMP4() []byte {
	box := func(kind, data string) []byte {
		result := make([]byte, len(data)+8)
		binary.BigEndian.PutUint32(result, uint32(len(result)))
		copy(result[4:], kind)
		copy(result[8:], data)
		return result
	}
	return append(append(box("ftyp", "isom\x00\x00\x00\x00"), box("mdat", "videodata")...), box("moov", "metadata")...)
}

func TestVideoUploadStreamingAndValidation(t *testing.T) {
	h, _, dir := setup(t)
	data := testMP4()
	w := request(h, http.MethodPost, "/api/visualisation/videos", string(data))
	var result struct{ ID string }
	if w.Code != http.StatusCreated || json.Unmarshal(w.Body.Bytes(), &result) != nil || !imageID.MatchString(result.ID) {
		t.Fatalf("upload: %d %s", w.Code, w.Body.String())
	}
	w = request(h, http.MethodGet, "/api/visualisation/videos", "")
	if !strings.Contains(w.Body.String(), result.ID) {
		t.Fatal("uploaded video not listed")
	}
	if _, err := os.Stat(filepath.Join(dir, "visualisation-videos", result.ID)); err != nil {
		t.Fatal(err)
	}
	w = request(h, http.MethodPost, "/api/visualisation/videos", string(data))
	if w.Code != http.StatusCreated {
		t.Fatalf("re-upload failed: %d", w.Code)
	}
	large := httptest.NewRequest(http.MethodPost, "http://stageglow.local:8080/api/visualisation/videos", nil)
	large.ContentLength = maxVisualisationVideoBytes + 1
	w = httptest.NewRecorder()
	h.ServeHTTP(w, large)
	if w.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("oversized video accepted: %d", w.Code)
	}
	r := httptest.NewRequest(http.MethodGet, "http://stageglow.local:8080/api/visualisation/videos/"+result.ID, nil)
	r.Header.Set("Range", "bytes=3-9")
	w = httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Code != http.StatusPartialContent || !bytes.Equal(w.Body.Bytes(), data[3:10]) || w.Header().Get("Content-Type") != "video/mp4" {
		t.Fatalf("streaming response: %d %q", w.Code, w.Body.Bytes())
	}
	for _, invalid := range [][]byte{[]byte("<svg/>"), data[:12], append([]byte{}, data[:len(data)-1]...)} {
		if w := request(h, http.MethodPost, "/api/visualisation/videos", string(invalid)); w.Code != http.StatusBadRequest {
			t.Fatalf("invalid video accepted: %d", w.Code)
		}
	}
	if w := request(h, http.MethodGet, "/api/visualisation/videos/..%2fconfig.json", ""); w.Code != http.StatusNotFound {
		t.Fatalf("path traversal accepted: %d", w.Code)
	}
	if w := request(h, http.MethodPost, "/api/visualisation/videos/"+result.ID, ""); w.Code != http.StatusMethodNotAllowed {
		t.Fatalf("invalid method accepted: %d", w.Code)
	}
}

func TestProjectionVideoOverrideAndInheritance(t *testing.T) {
	first, second := strings.Repeat("a", 64), strings.Repeat("b", 64)
	cfg := config.Config{Moods: []config.Mood{
		{ID: "m", Visualisation: "video", VisualisationVideo: first},
		{ID: "fx", Visualisation: "video", VisualisationVideo: second},
	}}
	state := engine.State{ActiveMoodID: "m", ActiveEffectID: "fx"}
	check := func(look, id string) {
		t.Helper()
		if got := projectionState(cfg, state, output.Status{}); got.Look != look || got.Video != id {
			t.Fatalf("got %+v, want %s %s", got, look, id)
		}
	}
	check("video", second)
	cfg.Moods[1].Visualisation = ""
	check("video", first)
	cfg.Moods[1].Visualisation = "blank"
	check("blank", "")
}
