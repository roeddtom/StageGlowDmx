//go:build !linux && !windows

package audio

import "errors"

func Devices() ([]Device, error) {
	return nil, errors.New("host audio is supported on Windows and Linux only")
}
func openDevice(string) (stream, error) {
	return nil, errors.New("host audio is supported on Windows and Linux only")
}
