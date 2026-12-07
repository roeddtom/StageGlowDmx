from __future__ import unicode_literals

import io
import os
import tempfile
import unittest

from import_qlc_fixtures import convert


class FixtureImportTests(unittest.TestCase):
    def convert_xml(self, xml):
        fd, path = tempfile.mkstemp(suffix=".qxf")
        try:
            with io.open(fd, "w", encoding="utf-8") as output:
                output.write(xml)
            return convert(path, "Custom")
        finally:
            os.unlink(path)

    def test_orders_channels_by_mode_and_retains_metadata(self):
        entries = self.convert_xml("""<FixtureDefinition>
          <Creator><Author>Author</Author></Creator><Manufacturer>Maker</Manufacturer>
          <Model>Model</Model><Type>Color Changer</Type>
          <Channel Name="R" Preset="IntensityRed"/><Channel Name="G" Preset="IntensityGreen"/>
          <Channel Name="B" Preset="IntensityBlue"/>
          <Mode Name="3ch"><Channel Number="2">B</Channel><Channel Number="0">R</Channel>
          <Channel Number="1">G</Channel></Mode></FixtureDefinition>""")
        self.assertEqual(entries[0]["kinds"], ["red", "green", "blue"])
        self.assertEqual(entries[0]["channelNames"], ["R", "G", "B"])
        self.assertEqual((entries[0]["manufacturer"], entries[0]["model"], entries[0]["mode"], entries[0]["author"]), ("Maker", "Model", "3ch", "Author"))

    def test_unknown_channel_and_unsafe_fixture_are_unavailable(self):
        xml = """<FixtureDefinition><Manufacturer>Maker</Manufacturer><Model>Model</Model>
          <Type>{}</Type><Channel Name="R" Preset="IntensityRed"/>
          <Channel Name="G" Preset="IntensityGreen"/><Channel Name="B" Preset="IntensityBlue"/>
          <Channel Name="Shutter" Preset="ShutterStrobeSlowFast"/>
          <Mode Name="4ch"><Channel Number="0">R</Channel><Channel Number="1">G</Channel>
          <Channel Number="2">B</Channel><Channel Number="3">Shutter</Channel></Mode></FixtureDefinition>"""
        for fixture_type in ("Color Changer", "Laser"):
            result = self.convert_xml(xml.format(fixture_type))[0]
            self.assertIn("unavailableReason", result)
            self.assertEqual(result["kinds"], [])

    def test_missing_mode_and_invalid_offsets_are_unavailable(self):
        for mode in ("", '<Mode Name="bad"><Channel Number="1">Dimmer</Channel></Mode>'):
            xml = '<FixtureDefinition><Type>Dimmer</Type><Channel Name="Dimmer" Preset="IntensityDimmer"/>{}</FixtureDefinition>'.format(mode)
            self.assertIn("unavailableReason", self.convert_xml(xml)[0])

    def test_custom_review_keeps_capabilities_and_does_not_guess_fixed_values(self):
        xml = """<FixtureDefinition><Type>Color Changer</Type>
          <Channel Name="Strobe"><Group>Shutter</Group><Capability Min="0" Max="9">Off</Capability></Channel>
          <Mode Name="1ch"><Channel Number="0">Strobe</Channel></Mode></FixtureDefinition>"""
        result = self.convert_xml(xml)[0]
        self.assertIn("unavailableReason", result)
        channel = result["reviewChannels"][0]
        self.assertIsNone(channel["suggestedKind"])
        self.assertEqual(channel["group"], "Shutter")
        self.assertEqual(channel["capabilities"], [{"min": "0", "max": "9", "description": "Off"}])

    def test_missing_mode_provides_unconfirmed_definition_order(self):
        xml = """<FixtureDefinition><Type>Color Changer</Type>
          <Channel Name="Red" Preset="IntensityRed"/><Channel Name="Green" Preset="IntensityGreen"/>
          <Channel Name="Blue" Preset="IntensityBlue"/></FixtureDefinition>"""
        result = self.convert_xml(xml)[0]
        self.assertTrue(result["orderUnconfirmed"])
        self.assertEqual([c["name"] for c in result["reviewChannels"]], ["Red", "Green", "Blue"])


if __name__ == "__main__":
    unittest.main()
