# Changelog

All notable changes to StageGlow are documented here.

## [Unreleased]

### Added
- Show-button image library expanded from 28 to 85 icons. New groups:
  **Seasons & ceremonies**, **Energetic songs** (high energy, fast, exciting,
  build-up, drop, strobe, fast changes, beat, anthem) and **Slow & emotional
  songs** (ballad, slow, fade, flowing, sad, heartbreak, dreamy, calm). There
  are also more church icons (worship, prayer, sermon, communion, baptism) and
  live-music icons (solo spot, vocal, drum and keys solos, encore, interval).
- The image picker now has keyword search.

## 2026-12-07

### Changed
- Reorganised the app into three workspaces: **Inventory** (fixtures, loadouts,
  output and backup), **Design** (moods and effects) and **Show** (running the
  show). Output settings now live under **Inventory > Output & backup**.
- Inventory now shows an overview, DMX-chart warnings, loadout consequences,
  patch-range information and a commissioning checklist.
- Design separates the mood library from the editor, collapses advanced
  sections, and makes the difference between live output and simulation clearer.
- The status pill now reports "BLACKOUT REQUESTED" or "RUNNING REQUESTED" while
  a request is pending.

### Added
- Show mode: **Choose show** popover, eight buttons per page with Previous and
  Next, a **Sound** popover for microphone controls, a **Troubleshooting**
  popover with **Reconnect USB**, and guidance when the controller is
  disconnected or faulted.
- Standard show-button image library (28 icons for church, conference, party,
  live music and general use) based on Lucide (ISC license, see
  `third_party/lucide-LICENSE.txt`). Icons are stored per button as
  `slotIcons` in the show layout.
- Warning before an unapplied mood draft is lost when entering Show, reloading
  or importing a backup.
- Design, usability and flow review in `docs/design-review/`.

### Fixed
- Mood controls are disabled while a show switch is being saved (Stop effect
  remains available), and shows requiring a different loadout cannot be
  selected.
- Removed nested scrollbars on Show buttons at 1200×800; long mood names are
  now clamped to three lines.

### Compatibility
- Backups that contain button images (`slotIcons`) cannot be imported by older
  releases.

## Earlier changes
- Mood tags, mood membership in multiple loadouts, and named shows.
- Manual channel review for custom QLC+ fixtures.
- Imported QLC+ fixture catalogue and searchable fixture template picker.
