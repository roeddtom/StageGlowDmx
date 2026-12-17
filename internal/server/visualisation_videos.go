package server

import (
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

const maxVisualisationVideoBytes = 100 << 20

func serveVisualisationVideos(w http.ResponseWriter, r *http.Request, dataDir string) {
	dir := filepath.Join(dataDir, "visualisation-videos")
	if r.URL.Path != "/api/visualisation/videos" {
		if !requireMethod(w, r, http.MethodGet, http.MethodHead) {
			return
		}
		id := strings.TrimPrefix(r.URL.Path, "/api/visualisation/videos/")
		if !imageID.MatchString(id) {
			http.NotFound(w, r)
			return
		}
		file, err := os.Open(filepath.Join(dir, id))
		if err != nil {
			http.NotFound(w, r)
			return
		}
		defer file.Close()
		info, err := file.Stat()
		if err != nil || !info.Mode().IsRegular() {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "video/mp4")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
		http.ServeContent(w, r, id+".mp4", info.ModTime(), file)
		return
	}
	switch r.Method {
	case http.MethodGet:
		entries, err := os.ReadDir(dir)
		if err != nil && !os.IsNotExist(err) {
			fail(w, http.StatusInternalServerError, "could not list videos")
			return
		}
		ids := make([]string, 0)
		for _, entry := range entries {
			if entry.Type().IsRegular() && imageID.MatchString(entry.Name()) {
				ids = append(ids, entry.Name())
			}
		}
		writeJSON(w, http.StatusOK, map[string]any{"videos": ids})
	case http.MethodPost:
		if r.ContentLength > maxVisualisationVideoBytes {
			fail(w, http.StatusRequestEntityTooLarge, "video must be at most 100 MiB")
			return
		}
		if err := os.MkdirAll(dir, 0700); err != nil {
			fail(w, http.StatusInternalServerError, "could not save video")
			return
		}
		file, err := os.CreateTemp(dir, ".upload-*")
		if err != nil {
			fail(w, http.StatusInternalServerError, "could not save video")
			return
		}
		defer os.Remove(file.Name())
		defer file.Close()
		r.Body = http.MaxBytesReader(w, r.Body, maxVisualisationVideoBytes)
		defer r.Body.Close()
		hash := sha256.New()
		size, err := io.Copy(io.MultiWriter(file, hash), r.Body)
		if err != nil {
			var limit *http.MaxBytesError
			if errors.As(err, &limit) {
				fail(w, http.StatusRequestEntityTooLarge, "video must be at most 100 MiB")
			} else {
				fail(w, http.StatusBadRequest, "could not read video")
			}
			return
		}
		if !validMP4(file, size) {
			fail(w, http.StatusBadRequest, "video must be a complete MP4 file")
			return
		}
		id := hex.EncodeToString(hash.Sum(nil))
		if err := file.Close(); err != nil {
			fail(w, http.StatusInternalServerError, "could not save video")
			return
		}
		if existing, err := os.Stat(filepath.Join(dir, id)); err == nil && existing.Mode().IsRegular() && existing.Size() == size {
			writeJSON(w, http.StatusCreated, map[string]string{"id": id})
			return
		}
		if err := os.Rename(file.Name(), filepath.Join(dir, id)); err != nil {
			fail(w, http.StatusInternalServerError, "could not save video")
			return
		}
		writeJSON(w, http.StatusCreated, map[string]string{"id": id})
	default:
		requireMethod(w, r, http.MethodGet, http.MethodPost)
	}
}

func validMP4(file *os.File, size int64) bool {
	if size < 24 {
		return false
	}
	var ftyp, moov, mdat bool
	var header [16]byte
	for offset, boxes := int64(0), 0; offset < size && boxes < 10000; boxes++ {
		if size-offset < 8 {
			return false
		}
		if _, err := file.ReadAt(header[:8], offset); err != nil {
			return false
		}
		boxSize := int64(binary.BigEndian.Uint32(header[:4]))
		headerSize := int64(8)
		if boxSize == 1 {
			if size-offset < 16 {
				return false
			}
			if _, err := file.ReadAt(header[8:16], offset+8); err != nil {
				return false
			}
			extended := binary.BigEndian.Uint64(header[8:16])
			if extended > uint64(size-offset) {
				return false
			}
			boxSize, headerSize = int64(extended), 16
		} else if boxSize == 0 {
			boxSize = size - offset
		}
		if boxSize < headerSize || boxSize > size-offset {
			return false
		}
		switch string(header[4:8]) {
		case "ftyp":
			if offset != 0 || boxSize < headerSize+8 {
				return false
			}
			ftyp = true
		case "moov":
			moov = boxSize > headerSize
		case "mdat":
			mdat = boxSize > headerSize
		}
		offset += boxSize
		if offset == size {
			return ftyp && moov && mdat
		}
	}
	return false
}
