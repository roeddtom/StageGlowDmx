package config

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestNamedShowsAndMoodOrganizationRoundTrip(t *testing.T) {
	c := Defaults()
	c.Loadouts = []Loadout{
		{ID: "church", Name: "Church", Fixtures: []Fixture{}},
		{ID: "youth", Name: "Youth", Fixtures: []Fixture{}},
	}

	c.Moods = []Mood{{ID: "warm", Name: "Warm", Tags: []string{"Sunday", "Concert"}, LoadoutIDs: []string{"church", "youth"}, BeatsPerChange: 8, Smoothness: 1, Groups: []MoodGroup{}}}
	c.Show = Show{ID: "sunday", Name: "Sunday", LoadoutID: "church", Slots: []string{"warm", "", "", "", "", "", "", ""}, SlotIcons: []string{"cross", "", "", "", "", "", "", ""}, PauseMoodID: "warm"}
	c.SavedShows = []Show{{ID: "event", Name: "Event", LoadoutID: "youth", Slots: []string{"", "warm", "", "", "", "", "", ""}, SlotIcons: []string{"", "guitar", "", "", "", "", "", ""}}}
	if err := c.Validate(); err != nil {
		t.Fatal(err)
	}
	copy := c.Copy()
	copy.SavedShows[0].Slots[1] = ""
	copy.Show.SlotIcons[0] = "changed"
	copy.SavedShows[0].SlotIcons[1] = "changed"
	copy.Moods[0].Tags[0] = "changed"
	copy.Moods[0].LoadoutIDs[0] = "changed"
	if c.SavedShows[0].Slots[1] != "warm" || c.Show.SlotIcons[0] != "cross" || c.SavedShows[0].SlotIcons[1] != "guitar" || c.Moods[0].Tags[0] != "Sunday" || c.Moods[0].LoadoutIDs[0] != "church" {
		t.Fatal("copy shares show or mood metadata")
	}
	dir := testDirectory(t)
	store, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.Save(c); err != nil {
		t.Fatal(err)
	}
	reopened, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	got := reopened.Get()
	if got.Show.ID != "sunday" || got.Show.SlotIcons[0] != "cross" || got.SavedShows[0].SlotIcons[1] != "guitar" || got.SavedShows[0].Slots[1] != "warm" || len(got.Moods[0].LoadoutIDs) != 2 || len(got.Moods[0].Tags) != 2 {
		t.Fatal("shows and mood metadata did not survive restart", got)
	}
	for _, change := range []func(*Config){
		func(c *Config) { c.SavedShows[0].ID = c.Show.ID },
		func(c *Config) { c.SavedShows[0].LoadoutID = "missing" },
		func(c *Config) { c.SavedShows[0].Slots[1] = "missing" },
		func(c *Config) { c.Show.SlotIcons = []string{"cross"} },
		func(c *Config) { c.SavedShows[0].SlotIcons[1] = "bad icon" },
		func(c *Config) { c.Moods[0].Tags = []string{"Sunday", " sunday "} },
		func(c *Config) { c.Moods[0].LoadoutIDs = []string{"missing"} },
		func(c *Config) { c.Moods[0].LoadoutIDs = []string{"church", "church"} },
	} {
		bad := c.Copy()
		change(&bad)
		if err := bad.Validate(); err == nil {
			t.Fatal("invalid show or mood metadata accepted", bad)
		}
	}
}

func TestDecodeRejectsMalformedShowLibrary(t *testing.T) {
	c := Defaults()
	data, _ := json.Marshal(c)
	var document map[string]json.RawMessage
	_ = json.Unmarshal(data, &document)
	delete(document, "moods")
	delete(document, "output")
	for _, invalidShows := range []string{
		`null`,
		`[{"id":"other","name":"Other","slots":[null,"","","","","","",""],"pauseMoodId":""}]`,
		`[{"id":"other","name":"Other","slots":["","","","","","","",""],"pauseMoodId":null}]`,
		`[{"id":"other","slots":["","","","","","","",""],"pauseMoodId":""}]`,
		`[{"id":"other","name":"Other","slots":["","","","","","","",""],"pauseMoodId":"","slotIcons":null}]`,
		`[{"id":"other","name":"Other","slots":["","","","","","","",""],"pauseMoodId":"","slotIcons":[null,"","","","","","",""]}]`,
	} {
		document["savedShows"] = json.RawMessage(invalidShows)
		input, _ := json.Marshal(document)
		if _, err := Decode(strings.NewReader(string(input))); err == nil {
			t.Fatal("accepted malformed saved shows without moods/output", invalidShows)
		}
	}
}
