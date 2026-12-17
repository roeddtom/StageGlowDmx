package server

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

const maxVisualisationImageBytes = 8 << 20
const maxVisualisationImagePixels = 8_000_000

var imageID = regexp.MustCompile(`^[a-f0-9]{64}$`)

func serveVisualisationImages(w http.ResponseWriter, r *http.Request, dataDir string) {
	dir := filepath.Join(dataDir, "visualisation-images")
	if r.URL.Path != "/api/visualisation/images" {
		if !requireMethod(w, r, http.MethodGet) {
			return
		}
		id := strings.TrimPrefix(r.URL.Path, "/api/visualisation/images/")
		if !imageID.MatchString(id) {
			http.NotFound(w, r)
			return
		}
		data, err := os.ReadFile(filepath.Join(dir, id))
		if err != nil {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", http.DetectContentType(data))
		w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
		_, _ = w.Write(data)
		return
	}
	switch r.Method {
	case http.MethodGet:
		entries, err := os.ReadDir(dir)
		if err != nil && !os.IsNotExist(err) {
			fail(w, http.StatusInternalServerError, "could not list pictures")
			return
		}
		ids := make([]string, 0)
		for _, entry := range entries {
			if entry.Type().IsRegular() && imageID.MatchString(entry.Name()) {
				ids = append(ids, entry.Name())
			}
		}
		writeJSON(w, http.StatusOK, map[string]any{"images": ids})
	case http.MethodPost:
		r.Body = http.MaxBytesReader(w, r.Body, maxVisualisationImageBytes)
		defer r.Body.Close()
		data, err := io.ReadAll(r.Body)
		if err != nil {
			fail(w, http.StatusRequestEntityTooLarge, "picture must be at most 8 MB")
			return
		}
		info, format, err := image.DecodeConfig(bytes.NewReader(data))
		if err != nil || (format != "png" && format != "jpeg") || info.Width < 1 || info.Height < 1 || int64(info.Width)*int64(info.Height) > maxVisualisationImagePixels {
			fail(w, http.StatusBadRequest, "picture must be a PNG or JPEG with at most 8 million pixels")
			return
		}
		if _, _, err = image.Decode(bytes.NewReader(data)); err != nil {
			fail(w, http.StatusBadRequest, "picture is damaged")
			return
		}
		hash := sha256.Sum256(data)
		id := hex.EncodeToString(hash[:])
		if err := os.MkdirAll(dir, 0700); err != nil {
			fail(w, http.StatusInternalServerError, "could not save picture")
			return
		}
		f, err := os.CreateTemp(dir, ".upload-*")
		if err != nil {
			fail(w, http.StatusInternalServerError, "could not save picture")
			return
		}
		defer os.Remove(f.Name())
		_, err = f.Write(data)
		if closeErr := f.Close(); err == nil {
			err = closeErr
		}
		if err == nil {
			err = os.Rename(f.Name(), filepath.Join(dir, id))
		}
		if err != nil {
			fail(w, http.StatusInternalServerError, "could not save picture")
			return
		}
		writeJSON(w, http.StatusCreated, map[string]string{"id": id})
	default:
		requireMethod(w, r, http.MethodGet, http.MethodPost)
	}
}
