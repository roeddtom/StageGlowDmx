# StageGlow design and usability review

**Reviewed:** 7 December 2026, against commit `b012451`

**Purpose:** Agree a focused redesign and release plan for the current feature set.

## Executive summary

StageGlow already has the right ingredients: a fixture library and patch,
reusable moods and effects, named shows, and a dedicated performance screen.
Its safety messages distinguish simulation, physical output and unknown
connection state. The main design problem is that the application grew as
feature pages rather than as three different jobs:

1. **Inventory** — a technical person prepares and commissions the rig.
2. **Design** — a designer creates, previews and organizes looks and shows.
3. **Show** — a volunteer runs an already-prepared show with minimal decisions.

The highest-value change is **a safe, simple way for an operator to choose a
prepared show without entering the editing interface**. Follow it with clearer
readiness and fault states, a manageable performance layout on small screens,
and a less crowded design and inventory workflow. Preserve existing behavior
unless a change is explicitly called out and approved; visual mockups are not
an implementation specification.

**Release status:** software features exist, but this review does not certify
them for a live event. The repository explicitly says USB commissioning,
Raspberry Pi service acceptance and physical rehearsal are still required.
Treat this report as a design review and implementation plan, not an assurance
that a rig or fixture is safe.

## Evidence and limits

This review examines the React screens, their control and save flows, the
configuration model, project documentation and an isolated local application
in simulation. Earlier isolated browser checks exercised named shows, loadout
associations and mismatch handling. It is an expert assessment, **not** a
moderated usability study or a physical-lighting test. Recommendations about
what volunteers find easy, target sizes, timing and wording must be verified
with actual operators and their devices.

Key references: [navigation, loading and saves](../../web/src/ui/App.tsx),
[Show setup and performance](../../web/src/ui/Show.tsx),
[mood editor](../../web/src/ui/Moods.tsx),
[USB output](../../web/src/ui/Output.tsx),
[microphone controls](../../web/src/ui/MicrophoneTempo.tsx),
[responsive layout](../../web/src/ui/styles.css),
[current operating instructions](../../README.md), and
[commissioning guidance](../../deploy/README.md).

## Three workflows

| Job | Primary person | Main question | Successful handoff |
| --- | --- | --- | --- |
| Inventory | Technician | What is connected and is the patch safe for this rig? | A named loadout is patched, reviewed, physically checked and backed up. |
| Design | Lighting designer | What should the room look like and which controls will the show need? | Reusable looks and a named show are prepared, simulated and rehearsed against the intended loadout. |
| Show | Non-technical volunteer | Which prepared show and button should I use now? | The right show is running, the output state is understood, and blackout and assistance are always easy to find. |

These are **workspaces, not security roles**. A hidden editing interface or a
confirmation dialog prevents accidental navigation, not another browser from
changing settings. Authentication and multi-operator ownership are outside
this redesign.

Suggested navigation:

```text
Inventory: Profiles & templates -> Groups -> Loadouts & patch -> Output & backup
                                              |
Design:    Mood library -> Edit & simulate -> Prepare named show
                                              |
Show:      Choose show -> Check readiness -> Run -> Blackout / Pause / exit
```

Reusing a mood in multiple shows remains normal. Mood loadout associations
remain organizational; a show-loadout association remains optional but, when
present, must match the active loadout before entering that show. Switching
shows must not silently change the patch or the lighting.

## What works today

- The performance screen removes the setup navigation and has a fixed
  Blackout / Pause / Tap tempo row, a master fader, distinguishable Base,
  Atmosphere and Effect buttons, and selected-state labels.
- Saved shows, searchable mood tags and loadout associations allow preparation
  for different events without rebuilding the rig each time.
- Editing the patch is locked while USB output is enabled. Output, connection
  and save states are visible; configuration validation and backups exist.
- The engine runs independently of the browser. Effects and blackout have
  explicit behavior, and the effect preview is software-only.
- Imported fixture definitions can be searched and manually reviewed rather
  than blindly treated as a verified patch.

## Priority findings and recommendations

| Priority | Finding and evidence | Proposed change |
| --- | --- | --- |
| **P0 — live-use risk** | A volunteer cannot pick another named show from the performance screen: show selection is in `ShowSetup`, behind **Exit show** and editing. Reload starts directly in Show when moods exist and the loadout matches. | Add a simple **Choose show** entry accessible without exposing editing. Present show names and readiness; selecting one must not change lighting or loadout. If the required loadout differs, explain that a technician must change it with USB disabled. Show active selections even if they are absent from the newly selected layout. |
| **P0 — live-use risk** | Show startup can automatically enable a configured USB interface in blackout. Mood, Base and Pause presses release blackout; effects do not. These important distinctions are in setup help and documentation, not necessarily understood by a first-time operator. | Show a concise, persistent output/blackout status and a first-use readiness explanation: **“Selecting a look turns the lights on.”** Preserve the current automatic-enable and press-to-resume semantics in the initial redesign; do not silently add confirmations or change the automatic-enable behavior. Treat any future change to either as a separate safety decision with migration and hardware testing. |
| **P0 — live-use risk** | Connection loss or a USB fault can leave the physical interface repeating its last frame. A successful write is not fixture feedback. The blackout command is only best effort when disconnected. | Give fault/unknown states a prominent, plain-language instruction: **“Connection lost. Lights may still be on. Use the physical backup and contact the technician.”** Never label blackout as a guaranteed emergency stop or imply that the fixture has confirmed a state. Keep blackout available as best effort, and retain the independent physical means of stopping output. |
| **P1 — show usability** | The fixed screen supports 8–24 assignments; the grid compresses to two columns in portrait, potentially 12 rows, while toolbar and fixed controls consume the same viewport. Long names are clamped. | Design for the actual tablet first. Keep Blackout, Pause and tempo fixed and readable; use stable pages or an accessible scroll region for larger shows rather than shrinking buttons indefinitely. Include a visible page indicator, full names, predictable order, keyboard/touch support and an always-visible stop-effect control when needed. Do not silently hide active effect state. |
| **P1 — show usability** | The live toolbar combines status, microphone controls, USB reconnect, no-base, fullscreen and exit; it uses terms such as Base and Atmosphere. | Make show name, connection/output/blackout state and active look the primary information. Keep live microphone and tempo functionality, but put secondary controls in a clearly labelled **Sound** area. Place technical reconnect behind an explicit troubleshooting action without making fault recovery undiscoverable. Use plain-language labels and retain type distinctions in text, not color alone. |
| **P1 — design flow** | The mood library, a long group editor, effects and a live/simulation control panel share one page. An effect has an isolated preview, but normal mood selection can control physical USB when enabled. Opening another draft can replace an unapplied draft. | Separate library, editing and preview into clear regions; use progressive disclosure for movement, wheels and advanced parameters. Label **simulation preview** separately from **live output**, and never suggest live controls are a safe preview. Warn before replacing or discarding a dirty draft; show applying, saving, saved and failed states. Preserve existing per-group capabilities. |
| **P1 — preparation** | Show setup uses individual slot dropdowns and tag filtering; there is no compact preview of the volunteer's final grid or readiness summary. | Add a show editor with a faithful preview of slot order, type, Pause and intended loadout. Provide a clear assignment path and indicate unassigned controls and mismatched loadouts without changing the existing 8–24-slot model. Distinguish blockers from advice; do not claim a show is physically verified just because its configuration validates. |
| **P1 — inventory flow** | Profiles, groups, loadouts and patching are related but require technical context; imported definitions and fixed/blackout values need physical review. | Give technicians explicit sections for **Profiles & templates**, **Groups**, **Loadouts & patch**, and **Output & backup**, with current loadout and USB lock state visible. Link template review to the patch and a manual commissioning checklist; do not automatically mark a fixture verified or energize it. |
| **P1 — inventory safety** | Imported-template review calls out that zero is not necessarily safe and requires channel-by-channel confirmation, whereas the general profile editor defaults fixed-channel values to zero. A default is not evidence that a fixture is safe. | Put the manual-review warning beside fixed and blackout fields in both paths. Ask the technician to check the fixture's actual DMX chart and values before commissioning; retain explicit nonzero values where required. Do not equate any checkbox with physical verification. |
| **P2 — inventory orientation** | Adding a fixture starts with the first available profile and group and address 1; selecting a loadout immediately changes the active loadout. These defaults and the consequence of selection are easy to miss. | Show prerequisites and the chosen profile, group and address clearly before adding a fixture. Label the active loadout prominently and explain that selecting another changes the active patch. If a separate “edit without activating” flow is later introduced, specify and test that behavior rather than silently changing the existing selection semantics. |
| **P2 — accessibility and consistency** | Compact labels, collapsible panels and color-coded state can be difficult on a dim touch screen; panel expansion is remembered per browser. | Use readable text and non-color state cues, clear focus indicators, meaningful button names and adequate contrast. Test 44×44 CSS-pixel minimum touch targets where feasible, including fixed controls, on actual devices. Explain disabled actions and give an obvious next step. |
| **P2 — recovery** | Output recovery and backup/restore are technical workflows; a browser disconnect does not stop the server. | Provide a short troubleshooting path for the volunteer and a separate technician recovery guide. Keep backup import/export and interface settings out of the performance path, and make restore-to-simulation explicit. |

## Proposed screens

These are **AI-generated visual concepts**, not screenshots or pixel-perfect
specifications. Labels, counts and decorative images in the concepts can be
inaccurate. The current model and the behavior in this report take precedence.
No concept demonstrates real fixture feedback.

### 1. Inventory — technician

![Inventory and patch concept](inventory-concept.png)

Use the structure and checklist to make the workflow scannable. The checklist
is a **manual aid**, not a persisted certification or an automatic fixture
test. Review the actual channel mapping, fixture DMX mode, safe and blackout
values, patch addresses, moving-head limits and clearances before live output.
The existing template search, custom manual review, groups, profile editing,
loadout controls and USB-disabled patch lock must remain available.

### 2. Design — lighting designer

![Mood library and editor concept](design-concept.png)

Use the library/editor split, filters and clearly separated simulation action.
The pictured color-temperature control, fixture imagery, per-row mixed
included/excluded counts, descriptions and drag handles are **illustrative
only**: they are not current capabilities or requirements for this release.
Actual group inclusion is per mood group. Preserve all existing palette,
intensity, UV, tempo, crossfade, movement, wheel and effect controls, plus
the current safe preview boundaries. A layout adaptation is needed for phones.

### 3. Show — volunteer

![Show performance concept](show-concept.png)

The concept demonstrates hierarchy, not the exact button layout: the current
show has **8–24 slots**, not six. In the image the highlighted look and
“BLACKOUT ON” are ambiguous; the implemented screen must explicitly distinguish
a previously selected look from a look currently producing output. Preserve
the actual behavior: pressing a Mood, Base or Pause while blacked out resumes
lighting; an Effect cannot release blackout. Preserve the sound controls,
current effect activation modes, master, fullscreen and explicit exit behavior.
No decorative icon may replace the button's name or state.

## Detailed flow

### Inventory: prepare and commission

1. Choose or create fixture profiles; search/filter templates by manufacturer,
   category and name. Review the chosen mode and every required channel,
   including safe and blackout values.
2. Define groups, create or select a named loadout, and patch each fixture at
   its real address. Show address ranges, overlaps and the output-edit lock.
3. Configure movement limits where applicable and verify clearances.
4. Configure the physical output separately. With an independent physical
   stop available, follow the commissioning guide and test the actual rig.
5. Export a backup. A backup excludes machine-local output settings; restoring
   returns to simulation and the interface/port must be configured again.

### Design: create looks and prepare a show

1. Find or create a Base, Atmosphere or Effect; tag it and optionally associate
   it with several loadouts. No association means all loadouts.
2. Choose included groups and their settings, review the result in simulation,
   apply the draft and wait for the persisted **Saved** state. Keep live
   control visually distinct from preview.
3. Create or duplicate a named show, choose its optional loadout and assign
   slots and Pause. Preview the actual operator layout, including unassigned
   buttons and effect activation types.
4. Rehearse on the intended loadout and hand over the name of the show and
   plain-language cue instructions. Configuration validity is not a substitute
   for that rehearsal.

### Show: handoff to a volunteer

1. Open the controller and choose the prepared show in an operator-safe
   selector. Display the intended show and meaningful readiness information.
2. If the active loadout does not match, do not switch it automatically or
   invite the volunteer to edit the patch: explain whom to contact. A
   simulation-only state must not be presented as live output.
3. Run the show using named buttons. Keep the current Base, Atmosphere,
   Effect and blackout state understandable; make the behavior of held,
   timed and toggle effects visible.
4. Use **Pause** for the prepared low-light look and **Blackout** for the
   software blackout command; neither guarantees physical isolation. Manual
   tempo and browser microphone controls remain available.
5. On fault or loss of connection, show actionable guidance and do not replay
   queued commands. Exiting Show must clearly say that lighting continues.

## Delivery plan and release gates

1. **Agree the interaction contract.** Review the three concepts with a
   technician, a designer and at least two intended show volunteers. Decide
   the target device/orientation and validate language, show selection,
   startup behavior and safety instructions. Record any intentionally changed
   behavior before implementation.
2. **Performance first.** Implement the safe show selector, readiness/fault
   messaging and responsive large-show layout. Preserve active lighting,
   output enablement, blackout, Pause, effects and the single-editor
   assumption; add focused browser and backend tests for these invariants.
3. **Preparation workspaces.** Reorganize inventory and design without
   changing the saved schema or losing any editing or preview capability.
   Add draft-loss protection and show-layout preview; test old backups,
   import/export and migration with representative configurations.
4. **Regression and appliance verification.** Run frontend typecheck/tests,
   Go tests, build the Pi 2 ARMv7 package and verify its checksums and embedded
   UI. Install it on the target Pi using the documented procedure; verify
   offline boot, saved configuration, rollback, restore-to-simulation and
   service restart. Measure responsiveness with a realistic fixture library,
   multiple loadouts/moods and 24 slots on the actual device.
5. **Physical acceptance.** With a technician present and a physical stop
   available, verify each actual fixture's DMX mode, channels, safe values,
   movement limits and output. Rehearse enable, blackout, Pause, restore,
   effects and output faults. Test browser loss, USB disconnect, process
   restart and power loss and document what the interface actually does;
   never assume a failed connection produces blackout.
6. **Volunteer acceptance.** Without coaching, volunteers select the right
   show, identify simulation vs live, operate normal cues, distinguish Pause
   from Blackout, stop an effect, understand connection loss and find help.
   Test landscape and portrait on the intended tablet/phone, including long
   names, 8 and 24 slots, keyboard/focus and readable text. Observe errors and
   revise before declaring the interface ready.

**Release decision:** all automated checks must pass, backup/restore and
deployment must be rehearsed, and the technician and event owner must sign
off the physical and volunteer acceptance for the actual rig. If a hardware
or usability check has not occurred, report it as pending, not passed.

## Deliberately deferred

- Art-Net output, new fixture-control capabilities and new effect types.
- Pi-side USB microphone tempo detection, already tracked as a future feature;
  the existing browser microphone and manual sound controls remain.
- Authentication, multi-operator ownership, an automatic fixture-certification
  system and any unsupported claim of fixture feedback.
