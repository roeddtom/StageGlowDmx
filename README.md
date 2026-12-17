# StageGlowDmx

Local, mood-based stage lighting over Art-Net, operated from a touchscreen
browser and hosted on a Raspberry Pi.

**Current stage: mood generation and ENTTEC / Eurolite MK2 USB home output.**
USB hardware commissioning is still required. A full-screen Show grid is
available; Art-Net is not implemented and the system still needs rehearsal
and physical acceptance before live use.

Fixture profiles, groups, loadouts, channel patching, Art-Net destination settings,
and configuration backups are implemented. The mood editor and server-side
generator support static lighting, independent palette/intensity drift,
RGB/white/amber mixing, separate UV, tempo divisions, and smooth mood transitions.
Explicitly enabled USB output uses the same generated frames as the simulation.
Art-Net venue output remains deferred until after home testing and adjustments.

## Run locally

### Portable Windows

Build `.\scripts\build.ps1 -Target windows` on a development machine, then
extract `build\stageglow-windows.zip` into a writable folder on a 64-bit Windows
laptop. Double-click `Start-StageGlow.cmd` and leave its window open. It opens
`http://localhost:8080` in your default browser. Go and Node.js are not needed on the laptop. Settings
are kept in the extracted folder's `data` directory; retain it when updating.
The launcher accepts connections only from the laptop. USB drivers may require
separate installation, and physical output still needs commissioning.

The setup footer shows the build version; `stageglow.exe -version` prints it
without starting the server. Local builds use `0.1.0-dev` plus the Git revision
(and `.dirty` for tracked changes). When a pull request is merged into `main`,
GitHub Actions builds the merged commit and publishes the Windows ZIP as release
`v0.1.<PR number>`. Tags must be unique; a rerun cannot replace an existing release.
No release is created for a closed, unmerged pull request.

### Development build

Install Go 1.27 or newer and Node.js 24 LTS or newer. On Windows, from this directory:

```powershell
.\scripts\build.ps1
.\build\stageglow.exe -listen 127.0.0.1:8080 -data .\data
```

Open `http://localhost:8080`. Configuration is saved locally in the selected data
directory. Use a single configuration browser at a time; multi-operator ownership
is a later milestone. Do not expose this trusted-LAN application to the internet.

For frontend development, run the Go service, then in a second terminal:

```powershell
Set-Location .\web
npm ci
npm run dev
```

Vite proxies `/api` requests to the Go service on port 8080.
After installing dependencies, `-SkipInstall` skips `npm ci` on subsequent builds.

Frontend tests use Node's built-in test runner.

## Create and simulate moods

The workspaces are **Inventory** (profiles, groups, loadouts, output and backups),
**Design** (moods and effects), and **Show**. Sections can be collapsed by tapping their
titles; the browser remembers which are open. Longer explanations sit behind
the **?** buttons.

1. Define profiles and groups, patch fixtures into a loadout, and select that
   loadout as active in Inventory.
2. Open Design and create a starter or a new mood. New moods start at 80-100%
   intensity. The starter keeps groups named Front steady at 80% and gives
   other groups a blue/purple palette. Edit colours, intensity bounds, UV, beats
   per change, smoothness, hue variance, and crossfade duration.
   Equal intensity bounds hold brightness steady; excluded groups use the
   selected Base, or stay dark without one.
   Intensity, smoothness, hue variance, and crossfade have sliders with precise
   numeric inputs. Intensity is shown as a percentage; the **?** buttons explain
   each control. **Add colour** suggests a vivid colour with a random hue, so
   phone colour pickers do not open on black.
3. Apply the mood and wait for Saved. Select it in the mood list, then explicitly
   start the simulation. Inspect fixture colours and generated DMX values.

Use global BPM or tap tempo to control the flow. For example, 8 beats at 120 BPM
means a new target every 4 seconds. Smoothness 1 glides for the whole interval;
lower values glide sooner and then hold. Palette targets and intensity targets
are chosen independently for each fixture. Hue variance (0-15%, default 0)
randomly shifts each new palette-drift colour target by up to that share of the
colour wheel in either direction, keeping saturation and brightness. It does not
affect static groups or Base moods. White/amber extraction is approximate
and controlled by the fixture profile; UV follows intensity and master brightness.

On the Moods editor page, simulation blackout is immediate and stays latched
across preview selections. In Show, pressing a Mood, Base or Pause button
selects it and releases blackout immediately.
Releasing it fades into the selected mood; it does not enable physical output.
The server uses elapsed time rather than browser timers, so reconnecting does
not restart the mood. Process restarts clear the selected mood and start blacked
out. Patch changes and configuration imports also latch simulation blackout.
Schema-1 backups from the configuration-only release load with an empty mood list.

### Organizing moods

Edit a mood to add comma-separated tags (such as Sunday, Youth or Concert) and
associate it with any number of loadouts. No loadout association means it is
available to all loadouts. Use the Design search and tag/loadout filters to find
saved moods. Associations are organizational: they do not prevent selecting
or playing a mood, and do not change its lighting.

### Base and Atmosphere lighting

Each mood has a **Mood type**: Atmosphere (the default, including all older
backups), Base or Effect. One Base and one Atmosphere can be selected independently,
with one temporary Effect over the top.

- **Base** provides static fallback lighting: one colour and fixed intensity per
  included group. Create looks such as "Band front" and "Announcer", including
  only their relevant groups.
- **Atmosphere** controls its included groups, overriding the Base rather than
  adding brightness. Exclude Front from atmospheric moods to keep front lighting
  unchanged. Explicitly including Front at 0% makes it dark, even with a Base.
- Switching either layer crossfades without restarting the other layer's timing.
  **No base** fades out the base using its current crossfade duration and leaves
  the Atmosphere running. Uncovered groups become dark.

Both selections have independent selected indicators. In Show, Atmosphere buttons
are teal with an **ATMOSPHERE** label; Base buttons are violet with a **BASE** label
and dashed border. Selected buttons retain their type colour with a brighter fill
and inset ring. They occupy any ordinary grid position you assign; unassigned
slots are neutral. The compact top strip includes **No base**.

Pause must be an Atmosphere. It leaves the Base selected, but its included groups
still override the Base: exclude Front from Pause to preserve Base front lighting.
The supplied Pause starter includes every group, so adjust its group assignments
when using it with a Base.

Blackout overrides all layers and immediately cancels Effects. Moods-editor selections made while blacked out
remain pending; Show mood buttons instead select and resume immediately.
Releasing blackout fades in their combination over the longer selected
crossfade duration. Master applies to the combined output once. Base-only
lighting works without selecting an Atmosphere. Neither selection persists after
restart. Deleting a selected mood or changing its type clears that layer and
latches blackout; changing a Pause mood to Base or Effect clears its Pause assignment.

### Temporary Effects

Choose **Design > New effect**, select groups and target intensities, then save.
Effects can be assigned to any Show button alongside Base and Atmosphere moods;
their buttons are orange with a **TEMP EFFECT** label, distinct from saved
Atmosphere/Base selections and the fixed amber Pause control.

| Pattern | Behaviour |
|---|---|
| Swell | Smoothly rises toward the target and falls back |
| Accent | Short attack followed by a soft decay |
| Solo highlight | Fades into a target look, sustains, then fades back |
| Gentle pulse | Smoothly cycles between the running look and the target |

**Timed one-shot** runs for the configured beat duration on the Pi, even without
a browser connected. Duration and pulse cycle follow the global tempo.
**Hold** runs while the button is pressed (mouse, touch, Space or Enter) and fades
out on release, cancellation, focus loss or leaving the page. A lost release
has a hard **30-second server-side limit**. Held Swell rises and sustains, Accent
and Solo sustain, and Pulse repeats. **Toggle** uses the same sustained behaviour
until triggered again or stopped; it intentionally continues if the browser disconnects.

Effects default to **intensity only**, preserving the underlying colour and UV
proportions. They cannot introduce colour into an otherwise dark RGB group.
Enable **Override colour and UV** to supply a target colour/UV as well, including
for groups with no underlying lighting. Target intensity can brighten or dim;
the master fader still applies once to the final result.

Only one Effect is active; a new trigger replaces it. Base and Atmosphere clocks
keep running underneath, so an ending Effect reveals their current look rather
than restarting them. **Stop release** controls the fade after a manual stop;
timed Effects shape their own ending. **Stop effect** is available while an
Effect runs. Blackout and selecting the assigned Pause mood cancel it immediately.
Effects cannot release blackout, be assigned as Pause, or survive a restart.
Editing or deleting the active Effect cancels it; unrelated saves do not.

Use an Effect's **Preview** button (or create/edit an Effect) to open its
**Effect preview**. Choose a **Preview Base** and/or **Preview Atmosphere**;
the currently selected live moods are offered initially. Choose **No background**
to preview the effect alone from darkness, then press **Preview effect**.
Unsaved edits work too. **Release preview effect** shows the manual release fade.
The fixture swatches, intensity/UV and DMX values are software-only: preview
never changes live selections, blackout, master, USB output or saved settings.
It uses the active loadout, global tempo and a separate 100% master. Intensity-only
effects cannot add colour to dark RGB fixtures; enable colour override for that,
or preview over a lit background. White-only spots can preview intensity alone.
Changing settings or leaving the Moods page stops the preview.

### Algam Lighting SLIMPAR1210 QUAD

In Inventory, select **Algam Lighting SLIMPAR1210 QUAD (8ch)** and apply the
profile, then assign it to fixtures at their actual DMX addresses. Set the light
to DMX mode; this profile uses its eight-channel map:

| Channel | Function | Control |
|---|---|---|
| 1 | Master dimmer | Mood intensity and global master |
| 2-5 | Red, Green, Blue, White | Mood colour with white extraction |
| 6 | Strobe | Fixed 0 (off) |
| 7 | Effect | Fixed 0 (normal dimming, no built-in program) |
| 8 | Speed | Fixed 0 (unused without a built-in effect) |

Strobe, Effect and Speed remain separate fixed profile settings (offsets 5-7),
not evolving mood controls. Their blackout values are also 0. Leave them at
these defaults for gentle lighting. Editing a shared profile affects every
fixture using it; disable USB before changing the channel map or fixed values.
See the [manual's DMX chart](https://www.manualslib.com/manual/3524258/Algam-Lighting-Slimpar1210-Quad.html?page=16).

### Linked-emitter bar profiles

The fixture templates also include:

| Profile | Mode | Mood control | Fixed at 0 |
|---|---|---|---|
| Algam Lighting BARWASH 244 | 8ch **H001**, not E001 | Master + RGBW | Strobe, colour macros/programs, function speed |
| Eurolite LED CBB-2 COB RGB Bar | 11ch | Master + identical RGB on both emitters | Strobe, both colour presets, internal programs |
| Eurolite LED CBB-2 COB WW Bar | 5ch | Master + linked warm-white emitters | Strobe, internal programs |

Both emitters are treated as one fixture, not independent zones. Repeated
colour/white channels receive the same generated value. Only one channel is
the master dimmer; on the WW bar its Left and Right dimmers are mapped as
`white`, held fully open while the master controls brightness. White-only
fixtures ignore mood colours (even black) and use mood intensity instead;
set intensity to zero or use blackout to darken them. Their preview uses
neutral white to indicate brightness, not calibrated colour temperature.

For single-colour LED spots with just one intensity channel, use the
**White spot (1ch)** template: its only channel follows mood intensity and the
master fader. If the spot has extra channels (strobe, modes), add them as
fixed channels at their no-effect values.

In **Inventory**, choose **Choose template** to search and filter the template
library by category and manufacturer. Selecting a template opens its profile
editor for review. The QLC+ catalogue includes modes that cannot yet be
converted automatically; these explain why they are unavailable. Custom QLC+
definitions can be reviewed and manually mapped: confirm every channel's
offset and function, and explicitly enter safe and blackout values for fixed
channels. If no mode is defined, the initial order is only a guess based on
the definition list and must be checked against the fixture manual. Modes
without supported lighting controls or with unsupported channel combinations
cannot be used until StageGlow supports them. Imported modes
are unverified, and repeated colour channels are linked, not independently
controlled. Always check the exact mode and safe values against the manual
and test before use. To build
your own map instead, click **New custom profile**, which remains visible even
when the section is collapsed. It starts with one white intensity channel;
set the channel count (1-512), name and functions to match your fixture manual,
then click **Apply profile**. Assign the saved profile to a fixture in your loadout.

The catalogue is generated from QLC+ `.qxf` files with
`python scripts\import_qlc_fixtures.py --custom <custom-directory> --library <qlc-library-directory> --output web\src\qlc-fixtures.json`.
Both input directories are scanned recursively; generated profiles do not
include fixture addresses or other rig settings.

Strobe and built-in programs remain separate fixed profile values, outside mood
control, with zero blackout values. Verify these no-effect defaults against
your fixture's manual/revision before enabling USB. The Barwash H001 map is
documented in its [manual](https://www.manualslib.com/manual/3457847/Algam-Lighting-Barwash-244.html?page=22);
the Eurolite maps follow the supplied channel order.

## Moving-head movement

### PR Lighting Pilot 150 PR-2150

The **PR Lighting Pilot 150 PR-2150 (8ch, 8-bit)** template is for the
[manufacturer manual](https://ia801809.us.archive.org/3/items/manualzilla-id-5946171/5946171.pdf),
not other Pilot models or variants without verification. Set setup option 6
**OFF** (8-bit) and disable all standalone options. Reserve all eight DMX
addresses even though CH7/8 are unused in this mode:

| CH | Function | StageGlow output |
|---|---|---|
| 1 | Gobo wheel | Open 0, or named pattern; never reset 5–7 |
| 2 | Gobo rotation | Stop 0, or directional rotation 164–205 / 214–255 |
| 3 | Colour wheel | Open white or named colour, or approximate palette match |
| 4 | Shutter | Off/blackout 0; positive intensity 22–110, increasing monotonically |
| 5 | Pan | 8-bit 0–255 (370°) |
| 6 | Tilt | 8-bit 0–255 (265°) |
| 7–8 | Fine pan/tilt | Reserved, fixed 0; no 16-bit control |

CH4's manual ranges are 0–21 blackout, 22–110 gradual opening, 111–135
open, 136–247 strobe, and 248–255 open. Never use a normal 0–255 white or
dimmer channel for CH4: it would enter strobe. The dedicated
`pilot150-shutter` channel follows intensity and master. It cannot be combined
with other lighting channels in a profile.
Zero intensity or blackout closes the shutter; a small positive intensity jumps
to the start of the opening range. Simulation shows neutral white, not a
calibrated brightness or colour.

The exact eight-channel template, including older saved copies, enables the
per-group Wheels editor. It is recognized by its complete channel map and safe
fixed values, not its name; edited maps remain unchanged. Other fixtures ignore
wheel settings. Old moods default to white, open and stopped. Palette matching
uses the current unscaled colour, approximates the physical filters, maps black
to white, and never selects UV automatically. Wheel values switch discretely,
not through crossfades; direction 1 and 2 correspond to the manual's rotation
bands, not guaranteed physical clockwise directions. Blackout stops rotation.
An Atmosphere overrides Base wheels for its included groups, even when dark.
Colour-override Effects temporarily replace wheels for included groups; their
settings default to white/open/stopped. Intensity-only Effects preserve wheels.
Wheels return to the underlying layer when the Effect ends.

Disable physical output while editing the shared profile. Verify the exact
fixture, settings, address, fixed values and DMX ranges in simulation first;
then set conservative pan/tilt limits and check mounting and clearances with the
area clear before commissioning physical output. Standalone modes or a
different model/revision can change behavior; the template is not proof of
compatibility.

The **Equinox Fusion 50 MKIII (9ch)** template maps CH1 Pan, CH2 Tilt, CH3
Master Dimmer, CH4-7 RGBW, CH8 Pan/Tilt Speed, and CH9 Reset. It is intended for
the fixture's 9-channel mode. CH8 is set to 255 as a slow-speed starting
assumption; the manual does not specify which end of the speed scale is slower,
so verify the setting locally. CH9 stays at 0, outside its documented reset
range of 150-200. See the [Fusion 50 MKIII manual, page 5](https://www.easymanua.ls/equinox-systems/fusion-50-mkiii/manual?p=5).

On each patched moving fixture, set a **Pan/Tilt safe area** as percentages of
the fixture's full DMX travel. New movers start with 25-75% on both axes; these
are only software limits, not a guarantee of clearance. Adjust them for the
fixture's mounting orientation and the actual stage, and test with the area
clear before enabling USB. Blackout holds the last pan/tilt values while
extinguishing the light.

Atmosphere groups containing moving fixtures can optionally add a **circle**,
**smooth pan sweep**, **Horizontal Scan**, **Vertical Scan**,
**Horizontal Figure 8**, **Horizontal Triple 8**, **Vertical Triple 8**,
**Square**, or **smooth random waypoints**. Center is a position within each
fixture's safe window; width/height are fractions of that window. The
beat-based period controls the cycle or waypoint interval. A group without
movement holds its last position, including when switching to a static mood.
Base and Effect moods do not move fixtures. Movement and color/intensity
continue together in one Atmosphere; no separate movement playback is needed.

## Test moods through USB

Connect an original **ENTTEC DMX USB PRO** or **Eurolite USB-DMX512 PRO MK2** to the computer running the Go service
and its DMX output to your fixtures. This is server-side serial output, not
browser WebUSB; ENTTEC Open DMX USB is unsupported.

1. Configure and simulate the same fixture profiles, loadout, and moods first.
   Verify each fixture manual's channel mode and safe fixed values.
2. Under **Inventory > Output & backup**, select the exact interface model, refresh serial ports,
   choose the correct device, and apply settings. Windows uses a port such as
   `COM3`; on the Pi prefer a stable `/dev/serial/by-id/` path.
3. Wait for Saved, then explicitly enable USB output. The first frame is blacked
   out, even if a simulation was running.
4. In Design, select a mood, lower master brightness, and confirm **Release USB
   blackout (real lights)**. Controls and saved mood edits now affect real lights.
5. Use Blackout at any time, or **Black out & disable USB** before repatching or
   disconnecting. Faults disarm USB and require an explicit retry after cleanup.

The server sends full frames at 30 Hz independently of browser activity. The
interface repeats DMX at its own configured refresh rate; the application does
not modify its persistent timing settings. Check the device's rate when
commissioning smooth fades. A protocol handshake and successful writes do not
prove that fixtures received the intended output.

**Eurolite MK2 is a separate output mode**, not an ENTTEC device. It uses
250,000 baud and the same full-universe label-6 framing, but does not support the
ENTTEC widget-parameter handshake used by our ENTTEC mode. Selecting ENTTEC for
this interface causes an initialization timeout. The MK2's generic FTDI port
name cannot identify its model: select it explicitly from its physical label.
Its enabled status confirms serial writes only, not device or fixture feedback.
The original Eurolite PRO (non-MK2) and Open DMX USB are not targeted.

Saved output settings never auto-enable USB after restart. Exports omit the
machine-local port and reset output mode to simulation; imports do the same.
Old schema-1 configurations without output settings default to simulation.

**A fault may leave lights on.** USB PRO buffers its last frame. Browser loss
does not stop lighting; USB disconnection, application crash, or power loss
cannot guarantee blackout. Test physical loss behavior and keep a hardware means
of stopping output available. See the [commissioning checklist](deploy/README.md).

## Run a show

1. On **Show**, create, rename or duplicate named shows for different events.
   Each show has its own 8-24 mood buttons and Pause assignment; moods can be
   reused in several shows. Filter mood choices by tag when assigning buttons.
   A show can optionally be associated with one loadout. Select the matching
   loadout in Inventory before entering Show; switching shows never changes the
   patch or current lighting automatically. Disable USB before changing loadout.
   Older configurations retain their existing layout as the Default show.
   Choose a dedicated low-light **Pause** mood, or create the supplied starting
   point (static warm lighting at 10% intensity with UV off). Adjust its settings
   in Design for your fixtures and stage. Unassigned buttons are disabled.
   Pick an optional image for each button from the built-in Lucide icon library
   (church, ceremonies, conference, party, live music, energetic songs and slow
   or emotional songs). Search by words such as "solo", "ballad" or "fast".
   Images belong to the show slot, not the mood, and persist in backups. Older
   releases cannot import backups containing button images; keep an older
   backup if you may roll back. Preview the layout before handing it to the
   operator.
2. Wait for Saved and choose **Enter show mode**. The grid fills the browser
   viewport; setup headers, navigation, and backups are hidden. **Fullscreen**
   optionally hides browser chrome where supported.
   In Show, **Choose show** switches to another compatible saved layout without
   changing the patch or lighting. A show requiring a different loadout is
   unavailable until a technician changes the loadout with USB disabled.
   The grid shows eight buttons per page on touch-sized windows, up to 16 when
   the browser viewport exceeds 1200x800, and up to 24 at 1600x900 or above.
   Remaining buttons use pages. Resizing resets to the first page; Blackout,
   Pause, Tap tempo and the master remain available on every page.
3. Use the fixed bottom row: **Blackout**, **Pause**, **Tap tempo**. Blackout is
   immediate, but is **not latched against Show selections**: tapping any Mood,
   Base or Pause button selects it and resumes lighting through its crossfade.
   Tap **Blackout** again to restore the existing combination instead. Neither
   action requires a separate release or confirmation, including for physical USB.
4. Use the vertical **Master** fader on the right to adjust light output; it
   does not change pan, tilt, shutter, programs or other fixed channels. With
   a fixture dimmer, scaling happens there once rather than twice on colours.
   Tap **Tap tempo** repeatedly to set global BPM; tempo autosaves without
   locking the performance buttons.
   While blacked out, the previous selections show "Tap to resume".
5. **Exit show** requires confirmation to unlock editing and does not change
   lighting. Shows, assignments, mood tags and loadout associations persist in
   backups. Deleting a mood clears its assignments in every show; deleting a
   show does not delete its moods. Deleting a loadout removes its associations;
   a mood with none remaining becomes available for all loadouts. Performance
   mode, master brightness, selected Base/Atmosphere, and USB enablement do not persist
   across process restart.

### Projected visualisations

In Design, choose a visualisation for each mood or effect. Liquid oil is
the default; effects can inherit the current mood, override it, or blank the
projection. In Show, **Open visualisation** opens a separate window; use its
Fullscreen control on the projector. The view goes black during blackout,
output faults, connection loss, or when a selected picture is unavailable.
Choose **Soft colours** for a gently moving, blurred background without
foreground shapes. Its colours follow the live mood.

Choose **Picture** to upload or reuse a PNG or JPEG (maximum 8 MB and
8 megapixels). Pictures are stored in `data/visualisation-images` (under the
configured data directory), not in exported configuration backups. Copy that
directory as well as importing the configuration to transfer a show to another
host. Older releases cannot import backups containing visualisation settings.

Choose **Video loop** to upload or reuse an MP4 clip (up to 100 MiB). Use
H.264 video for broad browser compatibility; clips play muted and loop. If
autoplay is blocked, move the pointer over the projection and select **Start
video**. The projection is black during blackout, disconnection, or when a
video cannot be played. Videos are stored separately under
`data/visualisation-videos` and must be copied alongside configuration backups.
Playback happens on the projection computer; test codec support and performance
there before a show.

For a separate projection computer, connect both devices to the same trusted
LAN and open `http://HOST:8080/?view=visualisation`, replacing `HOST` with
the StageGlow host's LAN IP address or `.local` hostname. When Show itself is
accessed using that address, the Visualisation menu displays the exact URL.
The host must listen on its LAN interface, and its firewall must permit the
port. Use the actual listener port; the standard Pi service uses port 80
(`http://HOST/?view=visualisation`) and is configured for network access. The portable
Windows launcher deliberately listens only on localhost: close it, then run
`.\stageglow.exe -listen :8080 -data .\data` from the extracted folder for
LAN access. Open the LAN URL on the projection computer. This exposes the full
lighting controls to the network, not just the projection, so use only a
trusted LAN and never the internet. Browsers require a click on the projection
page to enter fullscreen.

Entering Show enables a saved USB interface with a configured port once, in
blackout. Simulation-only settings stay simulated. Already-enabled output is
left unchanged; failed attempts are not automatically retried. A USB
fault disables normal performance actions until addressed outside Show.
While USB output is enabled, **Troubleshooting > Reconnect USB** closes and
reopens the selected interface and sends the current frame without commanding
blackout or changing the current selections. The interface may retain its last
frame during the interruption; this is not a safety stop. A reconnect failure
disarms output and latches software blackout like any USB fault. Check the
displayed error and wait for cleanup before retrying on the Output page.
Connection loss shows unknown output state and disables mood/tempo controls;
commands are not queued for replay. Server lighting continues independently of
the browser. Blackout remains available as a best-effort command.

Use one operator. The Show editing lock prevents accidental local navigation,
not changes from another browser; multi-operator ownership is not implemented.

### Microphone tempo

Under **Inventory > Output & backup > Audio input**, select either **Browser
device** or **StageGlow host**. For host capture, refresh the list and select
an input connected to the computer running StageGlow, then apply and wait for
Saved. The Pi service needs access to `/dev/snd` (the installer adds its user
to the `audio` group when available). Windows uses shared-mode audio. Linux host
capture uses exclusive access and requires a device supporting mono or stereo
at 44.1 or 48 kHz; another audio application may prevent opening it. Inputs with unstable
identifiers cannot be saved. Audio settings are machine-local and excluded
from backups.

In Show, open **Sound** and toggle **Mic OFF / ON**; for browser capture, grant
microphone access. Choose **Kick**
(40-180 Hz, default), **Snare** (700-5000 Hz), or **Full band**. These frequency
bands emphasize likely drum transients; they do not isolate instruments from
a live mix. Audio is analysed on the selected device, never recorded, uploaded,
or played through the speakers. Host tempo changes apply to the running engine
but are not saved to the configuration; restarting restores the saved BPM.
Detection uses positive spectral changes rather than overall loudness, so
sustained instruments are less likely to hide drum attacks. Repeated beat
alignment tolerates occasional extra hits and missed beats; dense or heavily
syncopated mixes can still be ambiguous.
The small **Signal** light brightens with microphone input level. **Beat** flashes
on each detected attack, even before BPM locks; it is not a metronome. Use these
to check microphone placement and rhythm focus. Both go dark when Mic is off.

Detection stays within **50-180 BPM**. Slower estimates are doubled until in
range; faster estimates are halved until in range (40 becomes 80, 200 becomes
100). Manual/tap tempo keeps its existing range. Detection needs several consistent beats
(typically 5-10 seconds), suppresses rapid retriggers, smooths small adjustments,
and updates global tempo at most once every five seconds. The mood's existing
beats-per-change setting still determines how slowly the lighting moves.
Silence or uncertain rhythm holds the last tempo; it never creates flashes.
Half/double-time ambiguity is resolved toward the current BPM, so tap an
approximate tempo first if the detector settles on the wrong octave.

**Tap tempo switches the microphone off** for immediate manual override.
Turning Mic off retains the last BPM. Exiting Show stops either capture mode.
Browser capture also stops if the page is hidden, the connection is lost, or
an output fault occurs. Host capture continues if the browser disconnects or
is hidden; reconnect and turn Mic off to stop it. A disconnected input stops
capture and requires an explicit retry. Mic state is never persisted. Rehearse
with the actual band and microphone placement: a clean kick/snare signal works
best.

Browser microphone capture requires **localhost or HTTPS with a certificate trusted by
the browser/device**. `http://localhost:8080` works on the computer running the
app; `http://<pi-address>:8080` generally cannot use a phone's microphone.
Optional `-tls-cert` and `-tls-key` flags serve HTTPS directly; see
[local HTTPS setup](deploy/README.md#local-https-for-browser-microphone).
There are no cloud services or internet requirements at show time.

## Raspberry Pi

```powershell
.\scripts\build.ps1 -Target pi2
```

See [deployment instructions](deploy/README.md) for installing the self-contained
ARMv7 binary as a boot service on **32-bit Raspberry Pi OS Lite**. The build also
produces `build\stageglow-pi2.tar.gz` with an installer, service, guide and
checksums. Import your downloaded rig backup on the Pi, then select its USB
interface and Linux serial port separately. Phone/tablet microphone access
requires the guide's trusted HTTPS setup.
The Pi needs no Go/Node.js runtime and no internet connection to serve the app.

The Pi service uses HTTP port 80 (`http://<pi-address>`). With TLS configured,
add `-http-listen :80` alongside `-listen :8443` to serve both protocols from
the same engine. HTTP controls do not need a trusted certificate; browser
microphone access and app installation use HTTPS.

### Home-screen app

StageGlow includes an installable web app manifest and home-screen icons.
From a trusted HTTPS address, use the browser's **Install app / Add to home
screen** menu (Safari: Share > Add to Home Screen). The installed app requests
fullscreen at launch, including when opening directly in Show. This applies to
editing too; unsupported platforms fall back to a standalone window or browser.
Ordinary browser tabs still require the Show **Fullscreen** button.
Installation does not bypass microphone permissions
or certificate trust, and still needs a live connection to the Pi. No commands
or rig data are cached for offline replay. Use only one microphone follower
and one configuration editor at a time, even when devices use different URLs.
Opening StageGlow starts in Show mode when the saved configuration contains
at least one mood; an empty setup opens the editor. Use **Exit show** to edit.
This does not select a mood, release blackout, or start microphone
capture. Reopening a browser does not change lighting already running on the Pi.

## Plan

For a code-oriented introduction, see [program flow and Go fundamentals](PROGRAM_FLOW.md).

See [the implementation plan](IMPLEMENTATION_PLAN.md) for the agreed first-release
scope, architecture, safety behavior, and delivery milestones.