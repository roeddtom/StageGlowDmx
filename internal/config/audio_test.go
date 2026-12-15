package config

import (
	"bytes"
	"encoding/json"
	"testing"
)

func TestAudioConfigDefaultsAndValidation(t *testing.T) {
	raw, err := json.Marshal(Defaults())
	if err != nil {
		t.Fatal(err)
	}
	var object map[string]any
	if err := json.Unmarshal(raw, &object); err != nil {
		t.Fatal(err)
	}
	delete(object, "audio")
	legacy, _ := json.Marshal(object)
	c, err := Decode(bytes.NewReader(legacy))
	if err != nil || c.Audio != (Audio{Source: "browser"}) {
		t.Fatalf("legacy audio defaults = %+v, %v", c.Audio, err)
	}
	for _, invalid := range []any{
		nil,
		map[string]any{"source": "other", "device": ""},
		map[string]any{"source": "host"},
		map[string]any{"source": "host", "device": "bad\x00id"},
	} {
		object["audio"] = invalid
		data, _ := json.Marshal(object)
		if _, err := Decode(bytes.NewReader(data)); err == nil {
			t.Fatalf("accepted invalid audio settings: %s", data)
		}
	}
	object["audio"] = map[string]any{"source": "host", "device": "host-input"}
	data, _ := json.Marshal(object)
	c, err = Decode(bytes.NewReader(data))
	if err != nil || c.Audio != (Audio{Source: "host", Device: "host-input"}) {
		t.Fatalf("host audio settings = %+v, %v", c.Audio, err)
	}
}
