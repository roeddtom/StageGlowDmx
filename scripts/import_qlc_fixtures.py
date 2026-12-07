#!/usr/bin/env python3
"""Convert local QLC+ fixture definitions into the StageGlow template catalogue."""

from __future__ import print_function, unicode_literals

import argparse
import io
import json
import os
import xml.etree.ElementTree as ET

PRESETS = {
    "IntensityRed": "red", "IntensityGreen": "green", "IntensityBlue": "blue",
    "IntensityWhite": "white", "IntensityAmber": "amber", "IntensityUV": "uv",
    "IntensityDimmer": "dimmer", "IntensityMasterDimmer": "dimmer",
    "PositionPan": "pan", "PositionTilt": "tilt", "NoFunction": "fixed",
}
LIGHT_TYPES = {"Color Changer", "Moving Head", "Scanner", "LED Bar (Beams)", "LED Bar (Pixels)", "Dimmer"}


def local_name(element):
    return element.tag.rsplit("}", 1)[-1]


def children(element, name):
    return [child for child in element if local_name(child) == name]


def text(element, name):
    return next(((child.text or "").strip() for child in children(element, name)), "")


def review_channel(channel):
    preset = channel.get("Preset", "")
    return {
        "name": channel.get("Name", ""),
        "preset": preset,
        "group": text(channel, "Group"),
        "suggestedKind": PRESETS.get(preset) if not children(channel, "Capability") else None,
        "capabilities": [
            {"min": cap.get("Min", ""), "max": cap.get("Max", ""), "description": (cap.text or "").strip()}
            for cap in children(channel, "Capability")
        ],
    }


def convert(path, source):
    root = ET.parse(path).getroot()
    if local_name(root) != "FixtureDefinition":
        raise ValueError("{}: not a fixture definition".format(path))
    manufacturer = text(root, "Manufacturer") or "Unknown"
    model = text(root, "Model") or os.path.splitext(os.path.basename(path))[0]
    category = text(root, "Type") or "Other"
    creator = children(root, "Creator")
    author = text(creator[0], "Author") if creator else ""
    definitions = {}
    for channel in children(root, "Channel"):
        definitions.setdefault(channel.get("Name", ""), []).append(channel)
    modes = children(root, "Mode")
    if not modes:
        modes = [None]
    result = []
    for mode in modes:
        mode_name = mode.get("Name", "") if mode is not None else ""
        name = "{} {}".format(manufacturer, model) + (" ({})".format(mode_name) if mode_name else "")
        entry = {
            "name": name, "manufacturer": manufacturer, "category": category,
            "model": model, "mode": mode_name, "author": author, "source": source,
            "kinds": [], "channelNames": [],
        }
        if mode is not None:
            entry["channelNames"] = [(ref.text or "").strip() for ref in children(mode, "Channel")]
        reason = ""
        if category not in LIGHT_TYPES:
            reason = "This fixture type is not supported by StageGlow."
        elif mode is None:
            reason = "The definition has no DMX mode or channel order."
        else:
            channels = children(mode, "Channel")
            try:
                ordered = sorted(channels, key=lambda c: int(c.get("Number", "")))
                if not 1 <= len(ordered) <= 512 or [int(c.get("Number", "")) for c in ordered] != list(range(len(ordered))):
                    raise ValueError("invalid offsets")
            except ValueError:
                ordered = []
                reason = "The mode has missing, duplicate or invalid channel offsets."
            kinds = []
            entry["channelNames"] = []
            for ref in ordered:
                channel_name = (ref.text or "").strip()
                entry["channelNames"].append(channel_name)
                definition = definitions.get(channel_name, [])
                if len(definition) != 1:
                    reason = "The mode references missing or ambiguous channel definitions."
                    continue
                channel = definition[0]
                kind = PRESETS.get(channel.get("Preset", ""))
                if not kind or children(channel, "Capability"):
                    reason = "This mode has channels requiring manual mapping or unsupported functions."
                else:
                    kinds.append(kind)
            if not reason:
                if kinds.count("dimmer") == 1 and not any(k in kinds for k in ("red", "green", "blue", "white", "amber", "uv")):
                    kinds[kinds.index("dimmer")] = "white"
                if (any(kinds.count(k) > 1 for k in ("dimmer", "pan", "tilt"))
                        or ("pan" in kinds) != ("tilt" in kinds)
                        or (any(k in kinds for k in ("red", "green", "blue")) and not all(k in kinds for k in ("red", "green", "blue")))
                        or not any(k in kinds for k in ("red", "white"))):
                    reason = "This channel combination is not supported by StageGlow."
                else:
                    entry["kinds"] = kinds
        if reason:
            entry["unavailableReason"] = reason
            if source == "Custom" and category in LIGHT_TYPES:
                if mode is None:
                    candidates = children(root, "Channel")
                    entry["orderUnconfirmed"] = True
                else:
                    candidates = []
                    for ref in ordered:
                        definition = definitions.get((ref.text or "").strip(), [])
                        if len(definition) != 1:
                            candidates = []
                            break
                        candidates.append(definition[0])
                if 1 <= len(candidates) <= 512:
                    entry["reviewChannels"] = [review_channel(channel) for channel in candidates]
        result.append(entry)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--custom", required=True)
    parser.add_argument("--library", required=True)
    parser.add_argument("--output", required=True)
    args = parser.parse_args()
    entries = []
    for source, root in (("Custom", args.custom), ("QLC+ library", args.library)):
        if not os.path.isdir(root):
            parser.error("Fixture directory not found: {}".format(root))
        for directory, _, filenames in os.walk(root):
            for filename in sorted(filenames):
                if filename.lower().endswith(".qxf"):
                    entries.extend(convert(os.path.join(directory, filename), source))
    entries.sort(key=lambda item: (item["manufacturer"].lower(), item["model"].lower(), item["mode"].lower(), item["source"]))
    with io.open(args.output, "w", encoding="utf-8", newline="\n") as output:
        output.write(json.dumps(entries, ensure_ascii=False, separators=(",", ":")) + "\n")
    available = sum(not entry.get("unavailableReason") for entry in entries)
    reviewable = sum(bool(entry.get("reviewChannels")) for entry in entries)
    print("Imported {} modes/definitions; {} can start a profile, {} need manual review, {} remain unavailable.".format(
        len(entries), available, reviewable, len(entries) - available - reviewable))


if __name__ == "__main__":
    main()
