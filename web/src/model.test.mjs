import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import qlcFixtures from './qlc-fixtures.json' with { type: 'json' }
import { defaultPilotWheels, emptyConfig, filterTemplates, hasPilotWheels, makeTemplate, makeMovement, moodMatchesLoadout, profileFromTemplate, profileFromReviewedTemplate, selectCompatibleShow, templates, makeMood, makeEffect, randomBrightColor, removeMood, tapBPM, validateConfig } from './model.ts'

describe('template picker', () => {
  it('filters by search, category and manufacturer', () => {
    const builtins = templates.filter(t => !t.source)
    assert.deepEqual(filterTemplates(builtins, 'fusion 9ch', 'Moving heads', 'Equinox').map(t => t.name), ['Equinox Fusion 50 MKIII (9ch)'])
    assert.equal(filterTemplates(builtins, 'fusion', 'Bars', '').length, 0)
    assert.equal(filterTemplates(builtins, '', '', 'Generic').length, 5)
  })
  it('creates a profile with the selected template defaults', () => {
    const template = templates.find(t => t.name.startsWith('Equinox Fusion'))
    const profile = profileFromTemplate(template)
    assert.equal(profile.name, `${template.name} fixture`)
    assert.equal(profile.channels[7].value, 255)
    assert.equal(profile.channels[7].blackoutValue, 255)
  })
  it('only offers valid converted QLC+ profiles and preserves catalogue metadata', () => {
    const imported = qlcFixtures
    assert.ok(imported.some(t => t.source === 'Custom'))
    assert.ok(imported.some(t => t.source === 'QLC+ library'))
    assert.ok(imported.some(t => t.unavailableReason))
    assert.throws(() => profileFromTemplate(imported.find(t => t.unavailableReason)))
    for (const template of imported.filter(t => !t.unavailableReason)) {
      assert.deepEqual(validateConfig({ ...emptyConfig(), profiles: [profileFromTemplate(template)] }), [], template.name)
      assert.equal(template.kinds.length, template.channelNames.length, template.name)
    }
  })
  it('requires explicit review and safe/blackout values for manual mappings', () => {
    const template = qlcFixtures.find(t => t.source === 'Custom' && t.name === 'Algam Slimpar 1210 (8 channel)')
    assert.ok(template.reviewChannels)
    const rows = template.reviewChannels.map((channel, index) => ({
      offset: String(index), kind: channel.suggestedKind ?? 'fixed', value: '0', blackoutValue: '0', confirmed: true,
    }))
    const profile = profileFromReviewedTemplate(template, rows)
    assert.deepEqual(profile.channels.map(c => c.kind), ['dimmer', 'red', 'green', 'blue', 'white', 'fixed', 'fixed', 'fixed'])
    assert.equal(profile.channels[5].blackoutValue, 0)
    for (const change of [
      r => { r[0].confirmed = false },
      r => { r[5].kind = '' },
      r => { r[5].value = '' },
      r => { r[5].blackoutValue = '' },
      r => { r[5].blackoutValue = '256' },
      r => { r[5].offset = r[4].offset },
    ]) {
      const invalid = structuredClone(rows)
      change(invalid)
      assert.throws(() => profileFromReviewedTemplate(template, invalid))
    }
  })
  it('keeps unordered definitions reviewable without assuming a mode', () => {
    const template = qlcFixtures.find(t => t.source === 'Custom' && t.name === 'Lucky Bastards RGBA')
    assert.equal(template.orderUnconfirmed, true)
    assert.deepEqual(template.reviewChannels.map(c => c.name), ['Red', 'Green', 'Blue', 'Amber'])
  })
})

function patchedRig() {
  const config = emptyConfig()
  const profile = makeTemplate('RGB par', ['red', 'green', 'blue'])
  const group = { id: 'front', name: 'Front' }
  const fixture = { id: 'par-1', name: 'Front left', profileId: profile.id, startAddress: 1, groupId: group.id }
  const loadout = { id: 'gig', name: 'Gig', fixtures: [fixture] }
  return { ...config, profiles: [profile], groups: [group], loadouts: [loadout], activeLoadoutId: loadout.id }
}

describe('configuration validation', () => {
  it('accepts legacy audio settings and validates host source selections', () => {
    const config = emptyConfig()
    delete config.audio
    assert.deepEqual(validateConfig(config), [])
    config.audio = { source: 'host', device: 'device-id' }
    assert.deepEqual(validateConfig(config), [])
    for (const audio of [null, { source: 'other', device: '' }, { source: 'host', device: 'bad\0id' }, { source: 'host' }]) {
      assert.ok(validateConfig({ ...config, audio }).length > 0)
    }
  })
  it('validates named shows and shared mood metadata without changing legacy layouts', () => {
    const config = patchedRig()
    const mood = makeMood(config.groups)
    mood.tags = ['Sunday', 'Concert']
    mood.loadoutIds = ['gig']
    config.moods = [mood]
    config.show.slots[0] = mood.id
    config.show.slotIcons = ['cross', '', '', '', '', '', '', '']
    config.savedShows = [{ id: 'youth', name: 'Youth', loadoutId: 'gig', slots: [mood.id, '', '', '', '', '', '', ''], slotIcons: ['guitar', '', '', '', '', '', '', ''], pauseMoodId: mood.id }]
    assert.deepEqual(validateConfig(config), [])
    assert.equal(moodMatchesLoadout(mood, 'gig'), true)
    assert.equal(moodMatchesLoadout(mood, 'other'), false)
    assert.equal(moodMatchesLoadout({ ...mood, loadoutIds: [] }, 'other'), true)
    for (const edit of [
      c => { c.savedShows[0].id = c.show.id },
      c => { c.savedShows[0].loadoutId = 'missing' },
      c => { c.savedShows[0].slots[0] = 'missing' },
      c => { c.savedShows[0].slotIcons = ['guitar'] },
      c => { c.savedShows[0].slotIcons[0] = null },
      c => { c.show.slotIcons = null },
      c => { c.show.slotIcons[0] = 'not valid' },
      c => { c.moods[0].tags = ['Sunday', ' sunday '] },
      c => { c.moods[0].loadoutIds = ['missing'] },
      c => { c.moods[0].loadoutIds = ['gig', 'gig'] },
    ]) {
      const bad = structuredClone(config)
      edit(bad)
      assert.ok(validateConfig(bad).length > 0)
    }
    const removed = removeMood(config, mood.id)
    assert.equal(removed.show.slots[0], '')
    assert.equal(removed.savedShows[0].slots[0], '')
    assert.equal(removed.savedShows[0].pauseMoodId, '')
    assert.equal(config.savedShows[0].slots[0], mood.id)
    assert.deepEqual(validateConfig(removed), [])
  })
  it('switches compatible shows without changing the patch or mutating assignments', () => {
    const config = patchedRig()
    config.savedShows = [
      { id: 'gig-show', name: 'Gig', loadoutId: 'gig', slots: Array(8).fill(''), slotIcons: ['guitar', '', '', '', '', '', '', ''], pauseMoodId: '' },
      { id: 'other', name: 'Other', loadoutId: 'other', slots: Array(8).fill(''), pauseMoodId: '' },
    ]
    assert.equal(selectCompatibleShow(config, 'other'), null)
    assert.equal(selectCompatibleShow(config, 'missing'), null)
    const next = selectCompatibleShow(config, 'gig-show')
    assert.equal(next.show.id, 'gig-show')
    assert.equal(next.show.slotIcons[0], 'guitar')
    assert.equal(next.savedShows.find(s => s.id === config.show.id).slotIcons, config.show.slotIcons)
    assert.equal(next.activeLoadoutId, config.activeLoadoutId)
    assert.deepEqual(next.loadouts, config.loadouts)
    assert.equal(config.show.id, 'default')
  })
  it('accepts supported projection looks and rejects invalid values', () => {
    const config = patchedRig()
    const mood = makeMood(config.groups)
    config.moods = [mood]
    for (const look of ['flow', 'aurora', 'constellation', 'ripples', 'kaleidoscope', 'waves', 'background', 'blank']) {
      mood.visualisation = look
      assert.deepEqual(validateConfig(config), [], look)
    }
    for (const look of ['unknown', null]) {
      mood.visualisation = look
      assert.ok(validateConfig(config).length > 0)
    }
  })
  it('requires a valid picture reference for picture projection', () => {
    const config = patchedRig()
    const mood = makeMood(config.groups)
    config.moods = [mood]
    mood.visualisation = 'image'
    assert.ok(validateConfig(config).length)
    mood.visualisationImage = 'a'.repeat(64)
    assert.deepEqual(validateConfig(config), [])
    mood.visualisationImage = '../config.json'
    assert.ok(validateConfig(config).length)
  })
  it('requires a valid video reference for video projection', () => {
    const config = patchedRig()
    const mood = makeMood(config.groups)
    config.moods = [mood]
    mood.visualisation = 'video'
    assert.ok(validateConfig(config).length)
    mood.visualisationVideo = 'a'.repeat(64)
    assert.deepEqual(validateConfig(config), [])
    mood.visualisationVideo = '../config.json'
    assert.ok(validateConfig(config).length)
  })
  it('recognizes only exact safe Pilot maps and validates wheel settings', () => {
    const config = patchedRig()
    const template = templates.find(item => item.name.startsWith('PR Lighting Pilot 150'))
    const profile = makeTemplate('renamed', template.kinds)
    assert.ok(hasPilotWheels(profile))
    const edited = structuredClone(profile)
    edited.channels[0].value = 7
    assert.equal(hasPilotWheels(edited), false)
    config.profiles.push(profile)
    const mood = makeMood(config.groups)
    mood.groups[0].wheels = { ...defaultPilotWheels(), color: 'palette', gobo: 'stars', rotation: 'direction2', speed: 1 }
    config.moods = [mood]
    assert.deepEqual(validateConfig(JSON.parse(JSON.stringify(config))), [])
    for (const edit of [
      w => { w.color = 'invalid' }, w => { w.gobo = 'reset' },
      w => { w.rotation = 'orientation' }, w => { w.speed = -1 },
      w => { delete w.speed }, w => { w.speed = null },
      w => { w.extra = true },
    ]) {
      const next = structuredClone(config)
      edit(next.moods[0].groups[0].wheels)
      assert.ok(validateConfig(next).length > 0)
    }
    const effect = makeEffect(config.groups)
    effect.groups[0].wheels = defaultPilotWheels()
    config.moods = [effect]
    assert.ok(validateConfig(config).length > 0)
    effect.effect.overrideColour = true
    assert.deepEqual(validateConfig(config), [])
  })
  it('creates and round-trips the 8-bit Pilot 150 without allowing incompatible shutter mappings', () => {
    const config = patchedRig()
    const template = templates.find(item => item.name === 'PR Lighting Pilot 150 PR-2150 (8ch, 8-bit)')
    assert.ok(template)
    const profile = makeTemplate(`${template.name} fixture`, template.kinds)
    assert.equal(profile.footprint, 8)
    assert.deepEqual(profile.channels.map(c => c.kind), ['fixed', 'fixed', 'fixed', 'pilot150-shutter', 'pan', 'tilt', 'fixed', 'fixed'])
    assert.ok(profile.channels.filter(c => c.kind === 'fixed').every(c => c.value === 0 && c.blackoutValue === 0))
    config.profiles = [profile]
    config.loadouts[0].fixtures[0].profileId = profile.id
    const roundTrip = JSON.parse(JSON.stringify(config))
    assert.deepEqual(validateConfig(roundTrip), [])
    for (const edit of [
      c => { c.profiles[0].channels[0] = { offset: 0, kind: 'pilot150-shutter' } },
      c => { c.profiles[0].channels[0] = { offset: 0, kind: 'white' } },
      c => { c.profiles[0].channels[0] = { offset: 0, kind: 'dimmer' } },
      c => { c.profiles[0].channels[3].value = 0 },
      c => { c.profiles[0].channels[3].blackoutValue = 0 },
    ]) {
      const next = structuredClone(roundTrip)
      edit(next)
      assert.ok(validateConfig(next).length > 0)
    }
  })
  it('validates temporary effects, their targets and Show assignments', () => {
    const config = patchedRig()
    const effect = makeEffect(config.groups)
    config.moods = [effect]
    config.show.slots[0] = effect.id
    assert.deepEqual(validateConfig(config), [])
    for (const change of [
      c => { delete c.moods[0].effect },
      c => { c.moods[0].effect.pattern = 'strobe' },
      c => { c.moods[0].effect.activation = 'forever' },
      c => { c.moods[0].effect.durationBeats = 0 },
      c => { c.moods[0].effect.overrideColour = 'yes' },
      c => { delete c.moods[0].effect.overrideColour },
      c => { c.moods[0].groups = [] },
      c => { c.moods[0].groups[0].intensityMin = 0.2 },
      c => { c.moods[0].groups[0].colorMode = 'palette' },
      c => { c.moods[0].hueVariance = 0.1 },
      c => { c.moods[0].type = 'atmosphere' },
      c => { c.show.pauseMoodId = effect.id },
    ]) {
      const next = structuredClone(config)
      change(next)
      assert.ok(validateConfig(next).length > 0)
    }
    assert.equal(removeMood(config, effect.id).show.slots[0], '')
  })
  it('accepts linked RGB and white-only bar templates with programs fixed off', () => {
    const config = patchedRig()
    const expected = new Map([
      ['Algam Lighting BARWASH 244 (8ch H001)', ['dimmer', 'red', 'green', 'blue', 'white', 'fixed', 'fixed', 'fixed']],
      ['Eurolite LED CBB-2 COB RGB Bar (11ch)', ['dimmer', 'fixed', 'red', 'green', 'blue', 'red', 'green', 'blue', 'fixed', 'fixed', 'fixed']],
      ['Eurolite LED CBB-2 COB WW Bar (5ch)', ['dimmer', 'fixed', 'white', 'white', 'fixed']],
    ])
    for (const [name, kinds] of expected) {
      const template = templates.find((item) => item.name === name)
      assert.ok(template)
      const profile = makeTemplate(template.name, template.kinds)
      config.profiles = [profile]
      config.loadouts[0].fixtures[0].profileId = profile.id
      assert.equal(profile.footprint, kinds.length)
      assert.deepEqual(profile.channels.map((channel) => channel.kind), kinds)
      assert.ok(profile.channels.filter((channel) => channel.kind === 'fixed').every((channel) => channel.value === 0 && channel.blackoutValue === 0))
      assert.deepEqual(validateConfig(config), [])
      const next = structuredClone(config)
      next.profiles[0].channels[1] = { offset: 1, kind: 'dimmer' }
      assert.match(validateConfig(next).join(' '), /repeats its master dimmer/)
    }
  })

  it('accepts a one-channel white spot profile', () => {
    const config = patchedRig()
    const template = templates.find((item) => item.name === 'White spot (1ch)')
    assert.ok(template)
    const profile = makeTemplate(template.name, template.kinds)
    config.profiles = [profile]
    config.loadouts[0].fixtures[0].profileId = profile.id
    assert.equal(profile.footprint, 1)
    assert.deepEqual(validateConfig(config), [])
  })

  it('builds the Equinox Fusion 50 MKIII 9-channel map and validates bounded movement', () => {
    const config = patchedRig()
    const template = templates.find((item) => item.name === 'Equinox Fusion 50 MKIII (9ch)')
    assert.ok(template)
    const profile = makeTemplate(template.name, template.kinds)
    const namedProfile = makeTemplate(`${template.name} fixture`, template.kinds)
    assert.deepEqual(profile.channels.map((channel) => channel.kind), ['pan', 'tilt', 'dimmer', 'red', 'green', 'blue', 'white', 'fixed', 'fixed'])
    assert.deepEqual(profile.channels.slice(7).map((channel) => channel.value), [255, 0])
    assert.deepEqual(profile.channels.slice(7).map((channel) => channel.blackoutValue), [255, 0])
    assert.deepEqual(namedProfile.channels, profile.channels)
    config.profiles = [profile]
    config.loadouts[0].fixtures[0].profileId = profile.id
    config.loadouts[0].fixtures[0].movementLimits = { panMin: 0.2, panMax: 0.8, tiltMin: 0.25, tiltMax: 0.75 }
    const mood = makeMood(config.groups)
    mood.groups[0].movement = makeMovement()
    config.moods = [mood]
    assert.deepEqual(validateConfig(config), [])
    for (const pattern of ['circle', 'sweep', 'random', 'horizontal-scan', 'vertical-scan', 'horizontal-figure-eight', 'horizontal-triple-eight', 'vertical-triple-eight', 'square']) {
      mood.groups[0].movement.pattern = pattern
      assert.deepEqual(validateConfig(config), [], `${pattern} should be supported`)
    }
    for (const edit of [
      c => { c.profiles[0].channels[1].kind = 'fixed'; c.profiles[0].channels[1].value = 0 },
      c => { c.loadouts[0].fixtures[0].movementLimits.panMin = 0.9 },
      c => { c.moods[0].groups[0].movement.pattern = 'strobe' },
      c => { c.moods[0].groups[0].movement.periodBeats = 0.5 },
      c => { c.moods[0].type = 'base'; c.moods[0].groups[0].intensityMax = c.moods[0].groups[0].intensityMin },
    ]) {
      const next = structuredClone(config)
      edit(next)
      assert.ok(validateConfig(next).length > 0)
    }
  })

  it('creates an eight-channel SLIMPAR1210 QUAD profile with effects safely fixed off', () => {
    const config = patchedRig()
    const template = templates.find((item) => item.name === 'Algam Lighting SLIMPAR1210 QUAD (8ch)')
    assert.ok(template)
    const profile = makeTemplate(template.name, template.kinds)
    config.profiles = [profile]
    config.loadouts[0].fixtures[0].profileId = profile.id
    assert.equal(profile.footprint, 8)
    assert.deepEqual(profile.channels, [
      { offset: 0, kind: 'dimmer' },
      { offset: 1, kind: 'red' },
      { offset: 2, kind: 'green' },
      { offset: 3, kind: 'blue' },
      { offset: 4, kind: 'white' },
      { offset: 5, kind: 'fixed', value: 0, blackoutValue: 0 },
      { offset: 6, kind: 'fixed', value: 0, blackoutValue: 0 },
      { offset: 7, kind: 'fixed', value: 0, blackoutValue: 0 },
    ])
    assert.deepEqual(validateConfig(config), [])
  })

  it('defaults new moods to 80-100% and validates optional hue variance', () => {
    const config = patchedRig()
    const mood = makeMood(config.groups)
    assert.equal(mood.hueVariance, 0)
    assert.deepEqual([mood.groups[0].intensityMin, mood.groups[0].intensityMax], [0.8, 1])
    config.moods = [mood]
    for (const hueVariance of [0, 0.15]) {
      mood.hueVariance = hueVariance
      assert.deepEqual(validateConfig(config), [])
    }
    delete mood.hueVariance
    assert.deepEqual(validateConfig(config), [])
    for (const hueVariance of [-0.01, 0.16, null, '0.1']) {
      mood.hueVariance = hueVariance
      assert.ok(validateConfig(config).length > 0)
    }
  })

  it('suggests vivid colours at full saturation and brightness', () => {
    assert.equal(randomBrightColor(() => 0), '#ff0000')
    assert.equal(randomBrightColor(() => 0.5), '#00ffff')
    for (let i = 0; i < 50; i++) {
      const rgb = randomBrightColor().slice(1).match(/../g).map((part) => parseInt(part, 16))
      assert.equal(Math.max(...rgb), 255)
      assert.equal(Math.min(...rgb), 0)
    }
  })

  it('accepts legacy atmospheres and validates static base moods and Pause type', () => {
    const config = patchedRig()
    const mood = makeMood(config.groups)
    delete mood.type
    config.moods = [mood]
    assert.deepEqual(validateConfig(config), [])
    mood.type = 'base'
    mood.groups[0].intensityMax = mood.groups[0].intensityMin
    config.show.slots[0] = mood.id
    assert.deepEqual(validateConfig(config), [])
    for (const edit of [
      (c) => { c.moods[0].type = 'unknown' },
      (c) => { c.moods[0].type = null },
      (c) => { c.moods[0].hueVariance = 0.05 },
      (c) => { c.moods[0].groups[0].colorMode = 'palette' },
      (c) => { c.moods[0].groups[0].palette.push('#ffffff') },
      (c) => { c.moods[0].groups[0].intensityMax = 1 },
      (c) => { c.show.pauseMoodId = c.moods[0].id },
    ]) {
      const next = structuredClone(config)
      edit(next)
      assert.ok(validateConfig(next).length > 0)
    }
  })

  it('validates show slots and pause references while accepting old backups', () => {
    const config = patchedRig()
    const mood = makeMood(config.groups)
    config.moods = [mood]
    for (const count of [8, 10, 12, 16, 24]) {
      config.show = { slots: Array(count).fill(mood.id), pauseMoodId: mood.id }
      assert.deepEqual(validateConfig(config), [])
    }
    for (const show of [null, {}, { slots: [], pauseMoodId: '' },
      { slots: Array(25).fill(''), pauseMoodId: '' }, { slots: Array(8).fill(null), pauseMoodId: '' },
      { slots: Array(8).fill('missing'), pauseMoodId: '' }, { slots: Array(8).fill(''), pauseMoodId: 'missing' },
      { slots: Array(8).fill(''), pauseMoodId: null }, { slots: Array(8).fill(''), pauseMoodId: '', extra: 1 }]) {
      config.show = show
      assert.ok(validateConfig(config).length > 0)
    }
    delete config.show
    assert.deepEqual(validateConfig(config), [])
  })

  it('clears every show and pause assignment when deleting a mood without mutating config', () => {
    const config = patchedRig()
    const first = makeMood(config.groups), second = makeMood(config.groups)
    config.moods = [first, second]
    config.show.slots[0] = first.id
    config.show.slots[1] = second.id
    config.show.slots[2] = first.id
    config.show.pauseMoodId = first.id
    const next = removeMood(config, first.id)
    assert.deepEqual(validateConfig(next), [])
    assert.deepEqual(next.show.slots.slice(0, 3), ['', second.id, ''])
    assert.equal(next.show.pauseMoodId, '')
    assert.equal(config.show.pauseMoodId, first.id)
    assert.equal(config.moods.length, 2)
  })

  it('accepts legacy output defaults and only safe machine-local serial paths', () => {
    const config = patchedRig()
    delete config.output
    assert.deepEqual(validateConfig(config), [])
    for (const mode of ['enttec', 'eurolite-mk2']) {
      for (const serialPort of ['', 'COM3', '/dev/ttyUSB0', '/dev/ttyACM1', '/dev/serial/by-id/usb-ENTTEC_123-if00-port0']) {
        config.output = { mode, serialPort }
        assert.deepEqual(validateConfig(config), [])
      }
    }
    for (const output of [null, {}, { mode: 'raw', serialPort: '' }, { mode: 'enttec', serialPort: '/etc/passwd' },
      { mode: 'enttec', serialPort: '/dev/serial/by-id/..' }, { mode: 'enttec', serialPort: 'COM0' },
      { mode: 'enttec', serialPort: '', enabled: true }]) {
      config.output = output
      assert.ok(validateConfig(config).length > 0)
    }
  })

  it('accepts a valid profile and fixture patch', () => {
    assert.deepEqual(validateConfig(patchedRig()), [])
  })

  describe('moods and tempo', () => {
    it('builds a starter with steady front, evolving back and UV off', () => {
      const config = patchedRig()
      config.groups.push({ id: 'back', name: 'Back' })
      const mood = makeMood(config.groups, true)
      config.moods = [mood]
      assert.deepEqual(validateConfig(config), [])
      assert.equal(mood.groups[0].colorMode, 'static')
      assert.equal(mood.groups[0].intensityMin, mood.groups[0].intensityMax)
      assert.equal(mood.groups[1].colorMode, 'palette')
      assert.ok(mood.groups.every((group) => group.uv === 0))
    })

    it('rejects invalid palettes, ranges, modes, timing and references', () => {
      for (const edit of [
        (mood) => { mood.groups[0].palette = [] },
        (mood) => { mood.groups[0].palette = ['red'] },
        (mood) => { mood.groups[0].intensityMin = 1; mood.groups[0].intensityMax = 0.9 },
        (mood) => { mood.groups[0].colorMode = 'strobe' },
        (mood) => { mood.groups[0].groupId = 'deleted' },
        (mood) => { mood.groups[0].uv = 1.1 },
        (mood) => { mood.groups.push(structuredClone(mood.groups[0])) },
        (mood) => { mood.smoothness = 0 },
        (mood) => { mood.beatsPerChange = NaN },
        (mood) => { mood.crossfadeSeconds = 31 },
      ]) {
        const config = patchedRig()
        config.moods = [makeMood(config.groups)]
        edit(config.moods[0])
        assert.ok(validateConfig(config).length > 0)
      }
    })

    it('accepts old schema-1 backups without moods and rejects explicit null', () => {
      const config = patchedRig()
      delete config.moods
      assert.deepEqual(validateConfig(config), [])
      config.moods = null
      assert.match(validateConfig(config).join(' '), /Moods must be an array/)
    })

    it('calculates tapped tempo, rejects bounce, and resets after a long pause', () => {
      let result = tapBPM([], 1000)
      assert.equal(result.bpm, undefined)
      result = tapBPM(result.taps, 1500)
      assert.equal(result.bpm, 120)
      assert.deepEqual(tapBPM(result.taps, 1550).taps, result.taps)
      result = tapBPM(result.taps, 2000)
      assert.equal(result.bpm, 120)
      result = tapBPM(result.taps, 6000)
      assert.deepEqual(result, { taps: [6000] })
    })
  })

  it('accepts finite fractional mix and tempo settings in the backend ranges', () => {
    const config = patchedRig()
    config.profiles[0].whiteMix = 0.45
    config.profiles[0].amberMix = 0.8
    config.bpm = 120.5
    assert.deepEqual(validateConfig(config), [])
  })

  it('requires a complete profile map, RGB, and safe values for fixed channels', () => {
    const config = patchedRig()
    const profile = config.profiles[0]
    profile.channels[0] = { offset: 1, kind: 'fixed' }
    profile.channels.push({ offset: 2, kind: 'fixed' })
    const errors = validateConfig(config).join(' ')
    assert.match(errors, /fixed channel at offset 2 needs a safe value/)
    assert.match(errors, /needs a red channel/)
    assert.match(errors, /repeats offset 1/)
  })

  it('rejects overlapping fixtures and patches extending past address 512', () => {
    const config = patchedRig()
    config.loadouts[0].fixtures.push({
      id: 'par-2', name: 'Front right', profileId: config.profiles[0].id, startAddress: 3, groupId: 'front',
    })
    assert.match(validateConfig(config).join(' '), /overlapping fixtures at address 3/)
    config.loadouts[0].fixtures[1].startAddress = 511
    assert.match(validateConfig(config).join(' '), /extends past DMX address 512/)
  })

  it('rejects broken references, non-unicast destinations, and invalid settings', () => {
    const config = patchedRig()
    config.loadouts[0].fixtures[0].groupId = 'missing'
    config.artNet.destinationIp = '239.1.2.3'
    config.bpm = 301
    const errors = validateConfig(config).join(' ')
    assert.match(errors, /existing group/)
    assert.match(errors, /unicast IPv4/)
    assert.match(errors, /BPM must be between 20 and 300/)
  })

  it('reports malformed records and unsupported schema fields without throwing', () => {
    const config = patchedRig()
    config.surprise = true
    config.profiles.push(null)
    assert.doesNotThrow(() => validateConfig(config))
    const errors = validateConfig(config).join(' ')
    assert.match(errors, /unsupported field "surprise"/)
    assert.match(errors, /Profile must be a JSON object/)
  })
})
