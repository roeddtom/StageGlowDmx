//go:build linux || windows

package audio

import (
	"errors"
	"testing"

	capture "github.com/tphakala/go-audio-capture"
)

func TestOpenCandidatesPreservesDeviceErrors(t *testing.T) {
	calls := 0
	_, err := openCandidates("input", "windows", func(c capture.Config) (*capture.Stream, error) {
		calls++
		if calls == 1 {
			return nil, &capture.BadFormatError{Format: c.Format}
		}
		return nil, capture.ErrExclusiveNotAllowed
	})
	if !errors.Is(err, capture.ErrExclusiveNotAllowed) || calls != 2 {
		t.Fatalf("exclusive access error masked or retried: %v, %d calls", err, calls)
	}
}

func TestOpenCandidatesOnlyTriesFormatsSupportedOnPlatform(t *testing.T) {
	for _, tc := range []struct {
		osName string
		want   int
	}{{"windows", 12}, {"linux", 20}} {
		t.Run(tc.osName, func(t *testing.T) {
			calls := 0
			_, err := openCandidates("input", tc.osName, func(c capture.Config) (*capture.Stream, error) {
				calls++
				if tc.osName == "windows" && (c.Format == capture.FormatS24LE || c.Format == capture.FormatS243LE) {
					t.Fatal("Windows tried Linux-only format")
				}
				return nil, &capture.BadFormatError{Format: c.Format}
			})
			var badFormat *capture.BadFormatError
			if !errors.As(err, &badFormat) || calls != tc.want {
				t.Fatalf("format retries: %v, %d calls", err, calls)
			}
		})
	}
}
