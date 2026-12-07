# StageGlowDmx implementation plan

## Implementation status (2026-10-27)

Show blackout is now non-latching against explicit Mood/Base/Pause presses:
the `play` command atomically selects and releases blackout, retaining existing
crossfades and output-mode/fault guards. The Moods editor keeps its guarded
select/restore preview workflow. USB enablement and startup still begin blacked
out; entering Show alone does not release it.

Browser-microphone tempo is implemented as an opt-in Show toggle, with kick,
snare or full-band emphasis, spectral-flux attacks and recurring-beat alignment
with confidence gating, 50-180 BPM limits
(slower/faster estimates doubled/halved into range),
smoothed/rate-limited tempo updates and manual tap override. Audio stays local
to the browser; silence holds tempo. Capture stops on Show exit, page hiding,
backend loss or output faults. Optional HTTPS certificate/key flags support
secure local microphone access on phones/tablets. Live-band accuracy still
requires rehearsal with the actual browser and microphone placement.

Eurolite USB-DMX512 PRO MK2 is also supported through an explicit
`eurolite-mk2` output mode: 250,000 baud, full-universe framed output, and no
ENTTEC parameter handshake. It retains the shared enable/blackout/fault
lifecycle. The ENTTEC mode and its handshake remain unchanged. The MK2's FTDI
identity is generic, so selecting its physical model is required. Protocol
reference: [OLA's Eurolite MK2 driver](https://github.com/OpenLightingProject/ola/blob/master/plugins/usbdmx/EurolitePro.cpp).

Base/Atmosphere layering is implemented: mood type is explicit, with missing
types retaining Atmosphere behavior. One static Base and one Atmosphere are
selected independently; Atmosphere overrides its included groups and Base fills
unassigned groups. Each layer has independent crossfades; Base changes do not
restart Atmosphere timing. No base fades out fallback lighting. Blackout covers
both layers, and release fades in the combination using the longer selected
crossfade. Runtime reports both selections and never persists them.

Base buttons can occupy any Show slot and have a BASE label and dashed border.
The editor restricts Base groups to one static colour and fixed intensity.
Pause remains an Atmosphere and retains Base selection, with fallback only for
groups excluded from Pause. Existing Pause starters include every group and
should be edited accordingly. There is no arbitrary multilayer/additive mixing.

The first configuration slice is implemented: a Go HTTP service with bundled
React UI, validated fixture profiles/groups/loadouts, channel conflict checks,
atomic local persistence with backups, and import/export. Host and Linux ARMv7
builds are available through the Windows build script. Phone/tablet browser
flows and process-restart persistence have been exercised locally.

The mood editor and server-side simulation engine are now implemented, including
static and independently drifting palette/intensity behavior, global BPM/tap
tempo, per-mood timing, approximate RGBWA mixing, separate UV, crossfades, master
brightness, and latched simulation blackout. Simulated fixture colours and
512-channel frames are visible on the Moods page. Generation is evaluated from
elapsed server time, independent of browser polling cadence. Existing schema-1
backups without a moods field remain compatible.

ENTTEC DMX USB PRO home output is implemented in software: full-universe
framing, read-only widget handshake, 30 Hz server-driven output, explicit
enablement in blackout, physical blackout-release confirmation, master control,
and bounded I/O with fault disarming and cleanup gating. The Fixtures page
provides server port selection and diagnostics. Patch/output changes and imports
are rejected while output is enabled. Exports/imports remove machine-local USB
settings; old backups default to simulation. Runtime enablement never persists.

Milestone 4a software is complete; its physical acceptance remains pending.
The original USB PRO API v1.44 (70304) is the protocol reference; no persistent
device timing settings are changed. Protocol and lifecycle tests use fake serial
devices, not a physical interface. Deployment instructions include USB
permissions and a home commissioning checklist.

The Show interface is implemented: persisted 8-12 ordered mood slots, a dedicated
Pause mood, viewport-filling responsive grid, and a fixed bottom row for
Blackout, Pause, and Tap Tempo. A compact strip provides master brightness,
active/pending mood, USB/simulation/fault/connection status, optional browser
fullscreen, and a confirmed exit to unlock editing. Show's Blackout button is a
direct on/off toggle with no separate release control or confirmation dialog;
restoring output requires a selected mood and a healthy connection.
Normal Show mood/Pause changes do not prompt; they resume lighting from blackout.
Unassigned slots are disabled. The Pause starter is static warm 10% light with
UV off and remains editable. Schema-1 backups without a show layout receive
eight unassigned slots.

Art-Net remains deferred until after the user's USB testing and adjustments.
There is no separate timed commissioning-preview session yet. Browser state uses
polling rather than WebSockets. Milestone 6's local performance controls and
editing lock are complete; multi-operator ownership is still deferred. Sustained
Pi 2 operation, physical boot verification, and real fixture/controller
commissioning remain pending. The systemd unit has not been tested on the Pi.
The Pi build now includes a checksummed `stageglow-pi2.tar.gz` deployment bundle
and repeatable installer for 32-bit ARMv7 Raspberry Pi OS. The deployment guide
covers transferring the bundle, importing the working rig, choosing the Pi's
serial port, and trusted HTTPS for browser microphone testing. This preparation
does not replace physical Pi acceptance.
Home-screen installation is supported by a web app manifest and Android/iOS
icons, without offline command or configuration caching. Optional simultaneous
HTTP/HTTPS listeners share one controller and configuration. The Pi service
uses HTTP port 80 with only the low-port binding capability; HTTPS stays on
8443 in the documented setup. Browser microphone and PWA installation still
require trusted HTTPS.

## Goal and agreed scope

Create gentle, evolving stage lighting that a musician can operate from a
touchscreen while playing. A mood describes lighting behavior, not just a
snapshot of DMX values. Everything runs on the closed local network, without
cloud services, accounts, CDNs, or an internet connection during a show.

Release one supports:

- One Art-Net universe and approximately 8-16 mixed RGB, RGBA, and RGBWAUV fixtures.
- Alternative single-universe output through the existing ENTTEC DMX USB PRO,
  for home testing without the venue's Art-Net controller.
- Manually defined, reusable fixture profiles and saved rig loadouts.
- Named fixture groups such as Front, Back, Side Left, and Side Right.
- Static colours or independently drifting colours from a chosen palette.
- Fixed intensity or smoothly varying intensity within a range.
- Approximate automatic RGB/white/amber mixing and separate UV control.
- Global manual BPM and tap tempo, with beats-per-change and smoothness per mood.
- A show page with 8-12 ordinary mood slots plus dedicated Break and Blackout.
- Local autosave and downloadable/importable configuration backups.

No fixed gig deadline. Moving-head automation, Pi-side microphone tempo detection,
Bluetooth MIDI, haze control, strobing, bounded colour-space ranges, and Luminair
import are outside release one.

## Deployment and architecture

Use the existing Raspberry Pi 2, connected by Ethernet to the closed-network
router. Phones and tablets connect to that router over Wi-Fi. Buying a newer Pi
is not necessary for the initial scope; assess the existing hardware before
considering an upgrade.

Recommended software:

- A currently supported Raspberry Pi OS Lite image compatible with the exact
  Pi 2 revision, preferably 32-bit for a common ARMv7 deployment target.
- A Go backend owning configuration, mood timing, DMX rendering, and either
  ENTTEC USB output or Art-Net UDP.
- A React/TypeScript frontend built with Vite and served locally by the backend.
- HTTP APIs for configuration and commands, with a WebSocket for live state.
- Versioned JSON configuration, atomically saved on disk, with a last-known-good
  backup. A database is unnecessary for this small, single-writer configuration.
- One systemd service, starting on boot and restarting after a crash.

Build frontend assets and the Pi-compatible backend on a development machine;
deploy a self-contained application with no Node.js runtime needed on the Pi.
All browser assets, including icons and fonts if used, must be bundled locally.

The backend is authoritative. Browser timers must never drive lighting output.
The current mood continues if a browser disconnects or a phone sleeps. Reconnecting
clients retrieve the actual engine state rather than replaying old commands.

Use one active operator; additional clients may view state but cannot issue
competing changes. An explicit takeover releases the previous operator. Blackout
remains available to every connected client. This is a trusted-LAN application,
not an internet-facing service; reject cross-origin control requests and do not
enable permissive CORS.

## Configuration model

### Fixture profiles

A profile defines a name, DMX footprint, and zero-based channel offsets:

- Red, green, blue, optional white and amber, and optional UV.
- Optional master dimmer.
- Fixed safe values for all other channels, including a shutter-open value when
  needed to produce light without activating strobe or fixture macros.
- Explicit blackout values where a channel needs a different safe value.
- Per-profile white and amber contribution adjustments for approximate mixing.

Require every channel in the footprint to have an explicit supported function or
fixed value. Reject duplicate offsets, invalid offsets, and values outside 0-255.
Profiles support complete RGB maps or white-only intensity fixtures. Repeated
colour/white channels link multiple emitters to one fixture's mood values;
only one master dimmer is allowed. White-only profiles ignore palette colours
and follow intensity. Independent emitter zones remain deferred.
Profiles with colour wheels or 16-bit movement channels are not automatically
supported merely because fixed channel values can be entered.

Provide a guarded live preview for commissioning. Preview requires deliberately
enabling output, never overrides blackout, and stops when the preview session
ends or disconnects. The default preview is dim and steady, without UV.

### Loadouts and groups

A loadout stores fixture instances, profile references, DMX start addresses, and
group membership. Addresses are shown as 1-512 in the UI. Reject overlapping
fixture footprints and any footprint extending beyond channel 512.

Groups have stable identities independent of a particular loadout. Moods target
these group identities, so the same mood works on a small or large rig. Each
fixture belongs to exactly one group within a loadout; individual mood overrides
are deferred.

Only one loadout is active. Switching loadouts or changing live patch/profile
definitions requires blackout and explicit confirmation. Changes invalidate
pending previews and rebuild the output map before output can be re-enabled.
Missing groups and unsupported channels are reported without blocking use of
otherwise compatible fixtures; unsupported UV is ignored with a visible warning.
Deleting referenced profiles or groups requires resolving references first.

### Moods and show

Each mood stores:

- Name and group assignments.
- Per group: static colour or palette drift, and fixed intensity or an intensity
  range. Front lighting can remain entirely static while other groups evolve.
- Per group: a separate fixed UV level, defaulting to zero.
- Beats per target change and smoothness, plus a mood-switch crossfade duration.

Palettes are ordered colour-stop lists. Each drifting fixture independently
chooses successive random target positions along the interpolated palette;
its current output glides to the next target without abrupt jumps. Static groups
do not change with tempo. Colour and intensity can vary independently.

A show stores 8-12 ordered ordinary mood slots and a designated Break mood.
Blackout is an engine override, not an editable mood. Break is an ordinary,
explicitly configured low-light mood accessible from its dedicated button.
Provide master brightness and prevent unassigned show buttons from activating.

### Runtime state and persistence

Persist profiles, loadouts, groups, moods, show layout, network configuration,
and the selected global BPM. Do not persist an armed/output-enabled state.
After process or Pi restart, always initialize in blackout; never automatically
resume light output from a saved mood.

Persist the selected output backend and its settings, but not output enablement.
Support Simulation, ENTTEC DMX USB PRO, and Art-Net as mutually exclusive modes.
Keep output settings separate from fixture loadouts: changing the connection at
the venue must not require recreating moods, groups, or DMX addresses. Existing
backups default to Simulation when output settings are absent.

Imports are schema-versioned and validated in full before replacing configuration.
Export configuration rather than transient DMX frames. Require blackout for an
import, retain the previous valid configuration, and reject unsupported future
schema versions with an actionable message. Corrupt configuration must not arm
output or silently overwrite the last-known-good backup.

## Lighting engine and output transports

Keep the renderer separate from networking and browser code. Use monotonic time
and injectable clocks/randomness so output behavior is repeatably testable.

Begin with a fixed 30 Hz output cadence and measure sustained operation on the
Pi 2. Maintain a complete 512-channel frame; browser activity must not interrupt
the cadence. Avoid disk writes and unbounded queues in the render loop.

Rendering steps:

1. Evaluate each fixture's current colour, intensity, and UV from its group mood.
2. Blend mood transitions from the currently rendered state, including when a
   second mood is selected before the previous transition finishes.
3. Convert logical colour to RGB/white/amber using bounded, nonnegative
   white/amber extraction and profile contribution settings.
4. Apply intensity and master brightness once: use the master dimmer where
   available, otherwise scale emitting channels. UV follows these controls too.
5. Apply profile channel mapping and safe fixed values.
6. Apply blackout last, setting all emitting channels/dimmers to zero and
   retaining appropriate safe values for non-light channels.

RGB-only fixtures receive RGB fallback. Approximate matching is acceptable;
physical colour matching is not promised without fixture calibration.

Ordinary mood changes and Break use configurable crossfades, defaulting to
3 seconds. Blackout takes effect immediately and remains until explicitly
released or a Show Mood/Base/Pause button is pressed. Editor selections retain
blackout for guarded previews. The underlying mood clock continues; release
fades into its current state using the configured transition duration.

Global tempo changes preserve the current rendered value and timing phase,
retiming future targets without snapping. Label timing as "every 4 beats" or
"every 8 beats", not ambiguous fractions such as "1/4". For example, at 120 BPM,
8 beats is 4 seconds. Smoothness controls the proportion of each interval spent
gliding rather than holding.

### Shared output lifecycle

Feed the same complete, safety-processed 512-channel frame into one selected
transport. Keep transport code outside the mood generator. Use a small shared
output interface for opening, writing frames, reporting status, and closing;
do not implement a general plugin system.

Hardware output requires explicit enablement and starts with blackout frames.
Releasing simulation blackout alone must never enable physical output.
Changing transports or device settings requires blackout and disables output
until explicitly re-enabled. Never send to USB and Art-Net simultaneously,
silently fall back to another transport, or automatically re-arm after a fault.
Bound transport writes and retain only the latest pending frame, so a slow or
failed device cannot stall the mood clock or accumulate obsolete transitions.

### ENTTEC DMX USB PRO: home testing first

Connect the interface by USB to the machine running the Go backend, normally
the Raspberry Pi, and connect its DMX output to the home fixture chain. The
phone remains a browser controller; this is not browser WebUSB or Android USB
support. No Art-Net node is needed for this path.

Target the original ENTTEC DMX USB PRO first. The implementation uses ENTTEC's
[DMX USB PRO API v1.44](https://cdn.enttec.com/pdf/assets/70304/70304_DMX_USB_PRO_API.pdf).
Confirm the physical model before enabling output; do not assume the Open DMX
USB, USB PRO Mk2, or compatible-looking interfaces use identical protocols or
device setup.

Implement its documented framed USB/serial protocol and DMX output command.
Include the DMX start code and all 512 channel values; let the PRO hardware
generate DMX wire timing rather than trying to bit-bang it from the Pi.
Check the documented device refresh limits when selecting the host update rate.
Identify the smallest maintained Go serial dependency that supports Linux ARMv7
and Windows without unnecessarily losing the existing cross-build workflow.

On the Pi, prefer a stable serial-device identity, such as a supported
`/dev/serial/by-id/` path, rather than assuming `/dev/ttyUSB0`. Offer device
selection/refresh and show a useful error when absent, busy, unsupported, or
permission-denied. Set serial parameters according to the official API, and
ensure another lighting application is not holding the interface open.
For local Windows development, support the corresponding COM port when its
driver and the physical device are available.

Extend appliance setup with the necessary USB serial driver and service-user
device permissions. Review systemd device access and group membership on the
actual Pi OS image; never run the lighting service as root just to access USB.
Keep device selection machine-local or explicitly remap imported USB paths,
since a Windows COM port will not be valid on the Pi.

On USB disconnect or write failure, report a fault, disable output, and latch
blackout. Reconnection may make the device available again but requires explicit
re-enablement starting with blackout frames. Attempt safe blackout before a
normal disable or shutdown while the device is writable.

### Art-Net: venue output

Implement ArtDmx over UDP port 6454, initially using a manually configured
unicast node IP and Art-Net Port-Address. Clearly distinguish the node's universe
label from protocol addressing; confirm the mapping against the actual controller.
Include valid packet fields, length, byte order, and sequence handling. Discovery
and multiple universes are deferred.

Transmit full frames continuously while blacked out as well as while active.
Show output-enabled status, configured destination, and send errors. Successful
UDP sends do not prove the node is receiving; do not label them as confirmed
controller connectivity.

## User interface

### 1. Fixtures and loadouts

Profile editor, fixture patch table, group assignment, loadout save/duplicate,
address-conflict feedback, guarded preview, and output mode/settings. Show USB
device selection for ENTTEC and destination/universe settings for Art-Net.
Keep advanced/raw DMX details away from the show page.

### 2. Mood editor

Group-based controls for colour mode, palettes, intensity, UV, tempo division,
smoothness, and crossfade. Include a simulation preview without hardware output
and a separately enabled live preview. Provide a starter mood with steady warm
front lighting and slowly drifting blue/purple back lighting.

### 3. Show page

High-contrast, large touch targets for 8-12 mood slots, persistent Blackout and
Break controls, master brightness, tap tempo/BPM, active/pending mood indication,
and controller/browser connection status. Avoid confirmations for normal
performance actions. Make active blackout visibly bright red; tapping Blackout
again restores the previous combination. Mood/Base/Pause presses select and
resume directly, without a separate release control or confirmation.

An edit lock prevents accidental navigation into configuration. It does not
claim to be authentication. Avoid reliance on hover, tiny sliders, or colour
alone to indicate state. Verify landscape and portrait phone/tablet layouts.
On browser connection loss, show a prominent disconnected state; do not queue
performance commands for later replay.

## Safety and operational boundaries

No strobe behavior is generated in release one. Profile authors must use fixture
manuals to identify safe shutter/macro values: arbitrary DMX profiles cannot be
made safe by assuming every unused channel should be zero.

UV is opt-in and defaults to zero. A software intensity limit is not a guarantee
of safe UV exposure; fixture guidance and venue practices still apply.

The app cannot guarantee blackout if the Pi loses power, Ethernet or USB is
unplugged, or an output device stops receiving updates. A buffered USB interface
may retain its last frame; do not assume closing its serial port stops DMX or
turns fixtures off. Physically test the ENTTEC's behavior on application crash,
USB removal, and host power loss. Identify and configure the Art-Net node's
DMX-loss behavior during commissioning and physically verify it too. Recommend
a hardware-accessible means of stopping light output.

On graceful shutdown, attempt to send safe blackout frames, but never treat
that as a substitute for verified hardware loss-of-signal behavior.

## Implementation milestones and commits

Complete and commit each coherent milestone after its relevant checks pass.
Use additional small commits within a milestone when useful; do not commit
unrelated changes, generated build outputs, or deployment-specific secrets.

| Milestone | Deliverable | Acceptance gate |
|-----------|-------------|-----------------|
| 0. Planning | Record interview decisions and implementation sequence | This document committed; hardware unknowns listed |
| 1. Skeleton | Go service, bundled React UI, shared API contract, local development scripts | Serve the built app offline; produce an ARMv7 binary |
| 2. Configuration | Profiles, groups, loadouts, validated patching, atomic persistence, import/export | Invalid/overlapping patches rejected; backup round-trip and restart recovery |
| 3. Engine | Static/palette moods, intensity drift, colour mixing, tap tempo, crossfades, blackout | Deterministic engine tests cover timing, bounds, continuity, and safety overrides |
| 4a. ENTTEC home output | Shared transport lifecycle, output-mode selection, DMX USB PRO sender, USB diagnostics and Pi permissions | Protocol tests; home fixtures reproduce simulated moods; enable/disable, blackout, USB loss/reconnect, and restart behavior physically verified |
| 4b. Art-Net venue output | Single-universe unicast sender using the same engine frames and lifecycle | Packet-level receiver tests; real node emits expected steady colours and blackout |
| 5. Editors | Profile/loadout and mood editors, simulation and guarded live preview | Complete a rig and reusable moods through the UI without editing files |
| 6. Performance UI | Show slots, Break, master level, tap tempo, operator ownership, edit lock | Touchscreen operation and reconnect behavior work without interrupting output |
| 7. Appliance deployment | OS setup guide, service installation, backup/restore and commissioning checklist | Pi boots blacked out and serves the app without internet; live-rig rehearsal |

Dependencies: configuration and the engine precede transport integration.
Implement milestone 4a before 4b so home mood testing does not wait for access
to the venue controller. USB acceptance enables home testing and guarded
hardware preview, not a claim that Art-Net has been commissioned. Art-Net
acceptance remains required before using that output at a show. The same saved
loadout and moods must work through either transport without repatching.

## Verification strategy

- Backend unit tests: profile/address validation, schema import, atomic-save
  recovery, RGBWA bounds and fallback, intensity applied once, UV scaling,
  independent deterministic drift, tap tempo, phase-preserving tempo changes,
  interrupted fades, blackout precedence, and startup blackout.
- Art-Net integration tests: capture local UDP packets and assert destination,
  addressing, packet format, frame contents, and blackout output.
- ENTTEC transport tests: verify framing, documented command and length fields,
  start code, full universe payload, partial writes, timeouts, disconnects, and
  close/reopen errors using a fake serial connection. Test that faults and
  transport switches cannot re-arm output or replay stale frames.
- Home hardware acceptance: connect the real DMX USB PRO and representative
  fixtures; compare static colours, drift, intensity, UV, and transitions against
  simulation. Verify blackout, ordinary disable, process restart, USB removal,
  and deliberate re-enable after reconnection. Record actual last-frame behavior.
- UI tests: configuration creation, error handling, mood selection, Break,
  blackout latch/release, disconnected controls, and backup import/export.
- End-to-end tests with a simulated node: browser disconnect/reconnect, operator
  takeover, process restart, preview cleanup, and patch changes under blackout.
- Pi acceptance: sustained output for at least a full rehearsal, responsive
  touch controls, stable memory, and measured frame timing under UI activity.
- Physical commissioning: representative RGB/RGBA/RGBWAUV fixtures, safe shutter
  values, actual colour mixing, dimming, node universe mapping, and unplug/reboot
  behavior. Software tests cannot replace these hardware checks.

Add test tooling with the corresponding implementation, not as planning work.
Keep tests focused on introduced behavior and use the smallest relevant checks
for each commit.

## Later releases

1. Moving heads: extend profiles with 8/16-bit pan/tilt, calibrated limits,
   patterns and bounded random movement. Add fixture-specific beam/shutter
   handling and commissioning before enabling motion on a live rig.
2. Pi-side microphone tempo: after acquiring a USB microphone, add audio capture
   and tempo detection on the Pi so a remote browser does not need microphone
   permission or HTTPS for tempo detection. The Pi 2's 3.5 mm socket is output
   only; a compatible USB microphone or USB audio input is required. Adapt the
   existing detector and retain Show's mic toggle, kick/snare/full-band focus,
   signal and beat indicators, and tap-tempo override. Keep confidence gating,
   smoothing, and last-tempo fallback on silence or capture failure; never map
   audio transients directly to flashes. Define capture lifecycle and shared
   control behavior for multiple browsers, and test Pi 2 performance, device
   permissions, microphone disconnects, and live-band accuracy with the actual
   hardware. HTTPS may still be needed for PWA installation.
3. Bluetooth MIDI: validate Android/browser support with the actual pedal.
   Web MIDI plus Bluetooth support is not universal; consider a native Android
   bridge or Pi-side MIDI input only if needed.
4. Haze: add dedicated fixture semantics, explicit enable/disable, maximum
   output, and a timed cutoff. Do not treat haze as another colour channel or
   send it through random mood intensity.
5. Optional enhancements: bounded colour ranges, fixture overrides, calibration,
   Art-Net discovery, and additional universes only when required.

## Hardware details to resolve before live output

- Exact Pi 2 revision, compatible OS image, power supply, and storage condition.
- Exact ENTTEC DMX USB PRO model/revision, documented API, available USB cable,
  stable device identity, OS driver, permissions, and behavior on lost updates.
- Which home fixtures and required DMX cables/adapters are available for the
  first USB commissioning test; use the same fixture profiles as at the venue.
- Art-Net controller model, IP/subnet, Port-Address mapping, and DMX-loss options.
- Fixture manuals and channel modes, especially shutter/strobe/macro channels.
- Router address reservation for the Pi and node; provide an IP fallback if
  local hostname resolution is unavailable.

Unknown Art-Net hardware details do not block implementing or commissioning
ENTTEC home output. Each physical transport must be verified independently;
USB success alone does not declare the Art-Net show system ready.
