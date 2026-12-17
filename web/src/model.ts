export const channelKinds = ['red', 'green', 'blue', 'white', 'amber', 'uv', 'dimmer', 'pan', 'tilt', 'fixed', 'pilot150-shutter'] as const
export type ChannelKind = (typeof channelKinds)[number]

export type ProfileChannel = {
  offset: number
  kind: ChannelKind
  value?: number
  blackoutValue?: number
}

export type Profile = {
  id: string
  name: string
  footprint: number
  channels: ProfileChannel[]
  whiteMix: number
  amberMix: number
}

export type Group = { id: string; name: string }
export type MovementLimits = { panMin: number; panMax: number; tiltMin: number; tiltMax: number }
export type Fixture = { id: string; name: string; profileId: string; startAddress: number; groupId: string; movementLimits?: MovementLimits }
export type Loadout = { id: string; name: string; fixtures: Fixture[] }
export type Movement = {
  pattern: 'circle' | 'sweep' | 'random' | 'horizontal-scan' | 'vertical-scan' | 'horizontal-figure-eight' | 'horizontal-triple-eight' | 'vertical-triple-eight' | 'square'
  panCenter: number
  tiltCenter: number
  panRange: number
  tiltRange: number
  periodBeats: number
}
export type MoodGroup = {
  groupId: string
  colorMode: 'static' | 'palette'
  palette: string[]
  intensityMin: number
  intensityMax: number
  uv: number
  movement?: Movement
  wheels?: PilotWheels
}
export type PilotWheels = {
  color: 'white' | 'red' | 'yellow' | 'light-green' | 'pink' | 'uv' | 'cyan' | 'green' | 'blue' | 'orange' | 'palette'
  gobo: 'open' | 'swirl' | 'tri-ring' | 'windmill' | 'multi-circle' | 'stars' | 'ring' | 'three-prong'
  rotation: 'stopped' | 'direction1' | 'direction2'
  speed: number
}
export const defaultPilotWheels = (): PilotWheels => ({ color: 'white', gobo: 'open', rotation: 'stopped', speed: 0 })
export const visualisationLooks = ['flow', 'aurora', 'constellation', 'ripples', 'kaleidoscope', 'waves', 'background', 'blank', 'image', 'video'] as const
export type VisualisationLook = (typeof visualisationLooks)[number]
export type Mood = {
  id: string
  name: string
  type?: 'atmosphere' | 'base' | 'effect'
  tags?: string[]
  loadoutIds?: string[]
  visualisation?: VisualisationLook
  visualisationImage?: string
  visualisationVideo?: string
  effect?: {
    pattern: 'swell' | 'accent' | 'solo' | 'pulse'
    activation: 'timed' | 'hold' | 'toggle'
    durationBeats: number
    overrideColour: boolean
  }
  beatsPerChange: number
  smoothness: number
  hueVariance?: number
  crossfadeSeconds: number
  groups: MoodGroup[]
}
export type RuntimeState = {
  blackout: boolean
  outputEnabled: boolean
  engineStatus: string
  activeMoodId: string
  activeBaseMoodId: string
  activeEffectId: string
  bpm: number
  master: number
  output: {
    mode: string; port: string; enabled: boolean; state: string
    error: string; framesSent: number; cleanupPending: boolean
  }
  audio: { state: string; error: string; level: number; beat: boolean; focus: string }
  dmx: number[]
  fixtures: {
    id: string; name: string; groupId: string; startAddress: number
    color: string; intensity: number; uv: number; unsupportedUV: boolean; channels: number[]
    hasMovement: boolean; pan: number; tilt: number
  }[]
}
export type Config = {
  schemaVersion: 1
  profiles: Profile[]
  groups: Group[]
  loadouts: Loadout[]
  activeLoadoutId: string
  artNet: { destinationIp: string; portAddress: number }
  bpm: number
  moods: Mood[]
  output: { mode: 'simulation' | 'enttec' | 'eurolite-mk2' | 'artnet'; serialPort: string }
  audio: { source: 'browser' | 'host'; device: string }
  show: ShowLayout
  savedShows?: ShowLayout[]
}

export type ShowLayout = { id?: string; name?: string; loadoutId?: string; slots: string[]; slotIcons?: string[]; pauseMoodId: string }
export const maxShowSlots = 24
export function showGridLayout(width: number, height: number) {
  if (width >= 1600 && height >= 900) return { columns: 6, pageSize: 24 }
  if (width > 1200 && height > 800) return { columns: 4, pageSize: 16 }
  return { columns: width <= height ? 2 : 4, pageSize: 8 }
}
export const emptyShow = (): ShowLayout => ({ id: 'default', name: 'Default show', slots: Array<string>(8).fill(''), pauseMoodId: '' })

export function selectCompatibleShow(config: Config, id: string): Config | null {
  const current = { ...emptyShow(), ...(config.show ?? {}) }
  const next = (config.savedShows ?? []).find((show) => show.id === id)
  if (!next || (next.loadoutId && next.loadoutId !== config.activeLoadoutId)) return null
  return { ...config, show: next, savedShows: [...(config.savedShows ?? []).filter((show) => show.id !== id), current] }
}

export function moodMatchesLoadout(mood: Mood, loadoutId: string): boolean {
  return !mood.loadoutIds?.length || mood.loadoutIds.includes(loadoutId)
}

export function removeMood(config: Config, moodId: string): Config {
  const clean = (show: ShowLayout): ShowLayout => ({
    ...show, slots: show.slots.map((id) => id === moodId ? '' : id), pauseMoodId: show.pauseMoodId === moodId ? '' : show.pauseMoodId,
  })
  return {
    ...config, moods: config.moods.filter((mood) => mood.id !== moodId),
    show: clean(config.show ?? emptyShow()),
    ...(config.savedShows ? { savedShows: config.savedShows.map(clean) } : {}),
  }
}

export const emptyConfig = (): Config => ({
  schemaVersion: 1,
  profiles: [],
  groups: [],
  loadouts: [],
  activeLoadoutId: '',
  artNet: { destinationIp: '', portAddress: 0 },
  bpm: 120,
  moods: [],
  output: { mode: 'simulation', serialPort: '' },
  audio: { source: 'browser', device: '' },
  show: emptyShow(),
})

export const maxHueVariance = 0.15

// Full saturation and brightness so native colour pickers open on a vivid suggestion, not black.
export function randomBrightColor(random = Math.random): string {
  const hue = random() * 6
  const x = 1 - Math.abs((hue % 2) - 1)
  const rgb = [[1, x, 0], [x, 1, 0], [0, 1, x], [0, x, 1], [x, 0, 1], [1, 0, x]][Math.min(5, Math.floor(hue))]
  return `#${rgb.map((value) => Math.round(value * 255).toString(16).padStart(2, '0')).join('')}`
}

export function makeMoodGroup(group: Group, evolving = false): MoodGroup {
  return {
    groupId: group.id, colorMode: evolving ? 'palette' : 'static',
    palette: evolving ? ['#1644ff', '#a020f0', '#1634a0'] : ['#ffbb66'],
    intensityMin: 0.8, intensityMax: 1, uv: 0,
  }
}

export function makeMood(groups: Group[], starter = false): Mood {
  return {
    id: makeId(), name: starter ? 'Warm stage' : 'New mood', type: 'atmosphere',
    beatsPerChange: 8, smoothness: 1, hueVariance: 0, crossfadeSeconds: 3,
    groups: groups.map((group) => {
      const front = /front/i.test(group.name)
      const settings = makeMoodGroup(group, starter && !front)
      // The starter keeps front light steady so faces stay evenly lit.
      return starter && front ? { ...settings, intensityMax: settings.intensityMin } : settings
    }),
  }
}

export function makeEffect(groups: Group[]): Mood {
  return {
    ...makeMood(groups), name: 'New effect', type: 'effect', crossfadeSeconds: 0.5,
    effect: { pattern: 'swell', activation: 'timed', durationBeats: 4, overrideColour: false },
    groups: groups.map((group) => ({ ...makeMoodGroup(group), intensityMin: 1, intensityMax: 1 })),
  }
}

export function tapBPM(taps: number[], now: number): { taps: number[]; bpm?: number } {
  const last = taps.at(-1)
  if (last === undefined || now - last > 3000 || now <= last) return { taps: [now] }
  if (now - last < 200) return { taps }
  const next = [...taps, now].slice(-5)
  return { taps: next, bpm: Math.round(60000 * (next.length - 1) / (now - next[0])) }
}

export type FixtureTemplate = {
  name: string
  manufacturer: string
  category: string
  kinds: ChannelKind[]
  fixedValues?: Record<number, number>
  blackoutValues?: Record<number, number>
  model?: string
  mode?: string
  author?: string
  source?: string
  channelNames?: string[]
  unavailableReason?: string
  orderUnconfirmed?: boolean
  reviewChannels?: TemplateReviewChannel[]
}

export type TemplateReviewChannel = {
  name: string
  preset: string
  group: string
  suggestedKind: ChannelKind | null
  capabilities: { min: string; max: string; description: string }[]
}

export type ReviewedChannel = {
  offset: string
  kind: ChannelKind | ''
  value: string
  blackoutValue: string
  confirmed: boolean
}

export const templates: FixtureTemplate[] = [
  { name: 'RGB', manufacturer: 'Generic', category: 'Generic', kinds: ['red', 'green', 'blue'] },
  { name: 'RGBA', manufacturer: 'Generic', category: 'Generic', kinds: ['red', 'green', 'blue', 'amber'] },
  { name: 'RGBW', manufacturer: 'Generic', category: 'Generic', kinds: ['red', 'green', 'blue', 'white'] },
  { name: 'RGBWAUV', manufacturer: 'Generic', category: 'Generic', kinds: ['red', 'green', 'blue', 'white', 'amber', 'uv'] },
  { name: 'White spot (1ch)', manufacturer: 'Generic', category: 'Generic', kinds: ['white'] },
  { name: 'PR Lighting Pilot 150 PR-2150 (8ch, 8-bit)', manufacturer: 'PR Lighting', category: 'Moving heads', kinds: ['fixed', 'fixed', 'fixed', 'pilot150-shutter', 'pan', 'tilt', 'fixed', 'fixed'] },
  { name: 'Equinox Fusion 50 MKIII (9ch)', manufacturer: 'Equinox', category: 'Moving heads', kinds: ['pan', 'tilt', 'dimmer', 'red', 'green', 'blue', 'white', 'fixed', 'fixed'], fixedValues: { 7: 255, 8: 0 }, blackoutValues: { 7: 255, 8: 0 } },
  { name: 'Algam Lighting SLIMPAR1210 QUAD (8ch)', manufacturer: 'Algam Lighting', category: 'PARs', kinds: ['dimmer', 'red', 'green', 'blue', 'white', 'fixed', 'fixed', 'fixed'] },
  { name: 'Algam Lighting BARWASH 244 (8ch H001)', manufacturer: 'Algam Lighting', category: 'Bars', kinds: ['dimmer', 'red', 'green', 'blue', 'white', 'fixed', 'fixed', 'fixed'] },
  { name: 'Eurolite LED CBB-2 COB RGB Bar (11ch)', manufacturer: 'Eurolite', category: 'Bars', kinds: ['dimmer', 'fixed', 'red', 'green', 'blue', 'red', 'green', 'blue', 'fixed', 'fixed', 'fixed'] },
  { name: 'Eurolite LED CBB-2 COB WW Bar (5ch)', manufacturer: 'Eurolite', category: 'Bars', kinds: ['dimmer', 'fixed', 'white', 'white', 'fixed'] },
]

export function filterTemplates(items: FixtureTemplate[], search: string, category: string, manufacturer: string): FixtureTemplate[] {
  const words = search.toLowerCase().trim().split(/\s+/).filter(Boolean)
  return items.filter((item) => {
    const count = item.reviewChannels?.length ?? item.channelNames?.length ?? item.kinds.length
    const text = `${item.name} ${item.manufacturer} ${item.category} ${item.model ?? ''} ${item.mode ?? ''} ${item.source ?? ''} ${count}ch`.toLowerCase()
    return (!category || item.category === category) && (!manufacturer || item.manufacturer === manufacturer) && words.every((word) => text.includes(word))
  })
}

export function profileFromReviewedTemplate(template: FixtureTemplate, review: ReviewedChannel[]): Profile {
  if (!template.reviewChannels || review.length !== template.reviewChannels.length || !review.length) {
    throw new Error('This template cannot be reviewed as a profile.')
  }
  const byte = (value: string) => /^(0|[1-9]\d*)$/.test(value) && Number(value) <= 255
  const channels = review.map((row) => {
    if (!row.confirmed || !row.kind || !/^(0|[1-9]\d*)$/.test(row.offset)) {
      throw new Error('Choose and confirm the offset and function for every channel.')
    }
    if (row.kind === 'fixed' && (!byte(row.value) || !byte(row.blackoutValue))) {
      throw new Error('Enter both a safe value and a blackout value (0-255) for every fixed channel.')
    }
    return row.kind === 'fixed'
      ? { offset: Number(row.offset), kind: row.kind, value: Number(row.value), blackoutValue: Number(row.blackoutValue) }
      : { offset: Number(row.offset), kind: row.kind }
  })
  const profile: Profile = { id: makeId(), name: `${template.name} fixture`, footprint: channels.length, channels, whiteMix: 1, amberMix: 1 }
  const errors = validateConfig({ ...emptyConfig(), profiles: [profile] })
  if (errors.length) throw new Error(errors[0])
  return profile
}

export function profileFromTemplate(template: FixtureTemplate): Profile {
  if (template.unavailableReason) throw new Error('This template cannot be converted to a profile.')
  return {
    id: makeId(),
    name: `${template.name} fixture`,
    footprint: template.kinds.length,
    channels: template.kinds.map((kind, offset) => kind === 'fixed'
      ? { offset, kind, value: template.fixedValues?.[offset] ?? 0, blackoutValue: template.blackoutValues?.[offset] ?? 0 }
      : { offset, kind }),
    whiteMix: 1,
    amberMix: 1,
  }
}

export function makeTemplate(name: string, kinds: ChannelKind[]): Profile {
  const template = templates.find((item) => item.name === name || `${item.name} fixture` === name)
  return {
    id: makeId(),
    name,
    footprint: kinds.length,
    channels: kinds.map((kind, offset) => kind === 'fixed'
      ? { offset, kind, value: template?.fixedValues?.[offset] ?? 0, blackoutValue: template?.blackoutValues?.[offset] ?? 0 }
      : { offset, kind }),
    whiteMix: 1,
    amberMix: 1,
  }
}

export function hasMovement(profile: Profile | undefined): boolean {
  return Boolean(profile?.channels.some((channel) => channel.kind === 'pan') &&
    profile?.channels.some((channel) => channel.kind === 'tilt'))
}

export function hasPilotWheels(profile: Profile | undefined): boolean {
  if (!profile || profile.footprint !== 8 || profile.channels.length !== 8) return false
  const kinds = ['fixed', 'fixed', 'fixed', 'pilot150-shutter', 'pan', 'tilt', 'fixed', 'fixed']
  return kinds.every((kind, offset) => {
    const matches = profile.channels.filter((channel) => channel.offset === offset)
    if (matches.length !== 1 || matches[0].kind !== kind) return false
    const ch = matches[0]
    return kind === 'fixed' ? ch.value === 0 && (ch.blackoutValue === undefined || ch.blackoutValue === 0)
      : ch.value === undefined && ch.blackoutValue === undefined
  })
}

export function defaultMovementLimits(): MovementLimits {
  return { panMin: 0.25, panMax: 0.75, tiltMin: 0.25, tiltMax: 0.75 }
}

export function makeMovement(pattern: Movement['pattern'] = 'circle'): Movement {
  return { pattern, panCenter: 0.5, tiltCenter: 0.5, panRange: 0.25, tiltRange: 0.25, periodBeats: 8 }
}

export function makeId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `id-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

function isIntegerIn(value: unknown, min: number, max: number): value is number {
  return Number.isInteger(value) && typeof value === 'number' && value >= min && value <= max
}

function isFiniteIn(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isUnicastIPv4(value: string): boolean {
  if (!value) return true
  const parts = value.split('.')
  if (parts.length !== 4 || parts.some((part) => !/^(0|[1-9]\d{0,2})$/.test(part))) return false
  const octets = parts.map(Number)
  if (octets.some((part) => part > 255)) return false
  return octets[0] > 0 && octets[0] < 224
}

export function validateConfig(input: unknown): string[] {
  const errors: string[] = []
  if (!isRecord(input)) return ['Configuration must be a JSON object.']
  const checkShape = (value: unknown, label: string, required: string[], optional: string[] = []): value is Record<string, unknown> => {
    if (!isRecord(value)) {
      errors.push(`${label} must be a JSON object.`)
      return false
    }
    for (const key of required) if (!(key in value)) errors.push(`${label} is missing "${key}".`)
    for (const key of Object.keys(value)) if (![...required, ...optional].includes(key)) errors.push(`${label} contains unsupported field "${key}".`)
    return true
  }
  checkShape(input, 'Configuration', ['schemaVersion', 'profiles', 'groups', 'loadouts', 'activeLoadoutId', 'artNet', 'bpm'], ['moods', 'output', 'audio', 'show', 'savedShows'])
  const config = input as Partial<Config>
  if (config.schemaVersion !== 1) errors.push('Only configuration schema version 1 is supported.')
  if (!Array.isArray(config.profiles) || !Array.isArray(config.groups) || !Array.isArray(config.loadouts)) {
    errors.push('Profiles, groups, and loadouts must be arrays.')
    return errors
  }
  if (typeof config.activeLoadoutId !== 'string') errors.push('Active loadout ID must be text.')
  if (!checkShape(config.artNet, 'Art-Net settings', ['destinationIp', 'portAddress'])) errors.push('Art-Net settings are missing.')
  else {
    if (typeof config.artNet.destinationIp !== 'string' || !isUnicastIPv4(config.artNet.destinationIp)) {
      errors.push('Art-Net destination must be a unicast IPv4 address or blank.')
    }
    if (!isIntegerIn(config.artNet.portAddress, 0, 32767)) errors.push('Art-Net Port-Address must be between 0 and 32767.')
  }
  if (!isFiniteIn(config.bpm, 20, 300)) errors.push('BPM must be between 20 and 300.')
  if ('output' in input && checkShape(config.output, 'Output settings', ['mode', 'serialPort'])) {
    if (!['simulation', 'enttec', 'eurolite-mk2', 'artnet'].includes(config.output.mode)) errors.push('Output mode must be simulation, enttec, eurolite-mk2, or artnet.')
    const port = config.output.serialPort
    if (typeof port !== 'string' || (port !== '' && (
      !/^(COM[1-9][0-9]*|\/dev\/tty(USB|ACM)[0-9]+|\/dev\/serial\/by-id\/[A-Za-z0-9_:.+-]+)$/.test(port) ||
      port === '/dev/serial/by-id/.' || port === '/dev/serial/by-id/..'
    ))) errors.push('Serial port must be COMn, /dev/ttyUSBn, /dev/ttyACMn, or a /dev/serial/by-id/ path.')
  }
  if ('audio' in input && checkShape(config.audio, 'Audio settings', ['source', 'device'])) {
    if (!['browser', 'host'].includes(config.audio.source)) errors.push('Audio source must be browser or host.')
    if (typeof config.audio.device !== 'string' || config.audio.device.length > 1024 || config.audio.device.includes('\0')) errors.push('Audio device is invalid.')
  }

  const uniqueIds = (items: { id: string }[], label: string) => {
    const seen = new Set<string>()
    for (const item of items) {
      if (!isText(item.id)) { errors.push(`${label} IDs must not be blank.`); continue }
      if (seen.has(item.id)) errors.push(`${label} IDs must be unique.`)
      seen.add(item.id)
    }
  }
  const profiles = config.profiles.filter(isRecord) as Profile[]
  const groups = config.groups.filter(isRecord) as Group[]
  const loadouts = config.loadouts.filter(isRecord) as Loadout[]
  uniqueIds(profiles, 'Profile')
  uniqueIds(groups, 'Group')
  uniqueIds(loadouts, 'Loadout')

  for (const rawProfile of config.profiles) {
    if (!checkShape(rawProfile, 'Profile', ['id', 'name', 'footprint', 'channels', 'whiteMix', 'amberMix'])) continue
    const profile = rawProfile as Profile
    if (!isText(profile.name)) errors.push('Every profile needs a name.')
    if (!isIntegerIn(profile.footprint, 1, 512)) {
      errors.push(`Profile "${profile.name || profile.id}" footprint must be 1-512 channels.`)
      continue
    }
    if (!Array.isArray(profile.channels)) {
      errors.push(`Profile "${profile.name}" channels must be an array.`)
      continue
    }
    const offsets = new Set<number>()
    const kinds = new Set<string>()
    for (const rawChannel of profile.channels) {
      if (!checkShape(rawChannel, `Profile "${profile.name}" channel`, ['offset', 'kind'], ['value', 'blackoutValue'])) continue
      const channel = rawChannel as ProfileChannel
      if (!isIntegerIn(channel.offset, 0, profile.footprint - 1)) {
        errors.push(`Profile "${profile.name}" has a channel offset outside its footprint.`)
        continue
      }
      if (offsets.has(channel.offset)) errors.push(`Profile "${profile.name}" repeats offset ${channel.offset}.`)
      offsets.add(channel.offset)
      if (!channelKinds.includes(channel.kind)) {
        errors.push(`Profile "${profile.name}" has an unsupported channel kind.`)
        continue
      }
      if (['dimmer', 'pan', 'tilt', 'pilot150-shutter'].includes(channel.kind) && kinds.has(channel.kind)) {
        errors.push(channel.kind === 'dimmer' ? `Profile "${profile.name}" repeats its master dimmer channel.` : `Profile "${profile.name}" repeats its ${channel.kind} channel.`)
      }
      if (channel.kind !== 'fixed') kinds.add(channel.kind)
      if (channel.kind === 'fixed' && !isIntegerIn(channel.value, 0, 255)) {
        errors.push(`Profile "${profile.name}" fixed channel at offset ${channel.offset} needs a safe value from 0 to 255.`)
      }
      if (channel.value !== undefined && !isIntegerIn(channel.value, 0, 255)) errors.push(`Profile "${profile.name}" has an invalid channel value.`)
      if (channel.blackoutValue !== undefined && !isIntegerIn(channel.blackoutValue, 0, 255)) {
        errors.push(`Profile "${profile.name}" has an invalid blackout value.`)
      }
      if (channel.kind === 'pilot150-shutter' && (channel.value !== undefined || channel.blackoutValue !== undefined)) errors.push(`Profile "${profile.name}" Pilot 150 shutter cannot have fixed or blackout values.`)
    }
    if (offsets.size !== profile.footprint) errors.push(`Profile "${profile.name}" must define every offset from 0 to ${profile.footprint - 1}.`)
    if (kinds.has('pan') !== kinds.has('tilt')) errors.push(`Profile "${profile.name}" must define both pan and tilt channels.`)
    if (kinds.has('pilot150-shutter') && ['red', 'green', 'blue', 'white', 'amber', 'uv', 'dimmer'].some((kind) => kinds.has(kind))) errors.push(`Profile "${profile.name}" Pilot 150 shutter cannot be combined with other lighting channels.`)
    if (['red', 'green', 'blue'].some((kind) => kinds.has(kind)) || (!kinds.has('white') && !kinds.has('pilot150-shutter'))) {
      for (const kind of ['red', 'green', 'blue']) if (!kinds.has(kind)) errors.push(`Profile "${profile.name}" needs a ${kind} channel for RGB lighting.`)
    }
    if (!isFiniteIn(profile.whiteMix, 0, 1)) errors.push(`Profile "${profile.name}" white mix must be 0-1.`)
    if (!isFiniteIn(profile.amberMix, 0, 1)) errors.push(`Profile "${profile.name}" amber mix must be 0-1.`)
  }

  for (const rawGroup of config.groups) {
    if (!checkShape(rawGroup, 'Group', ['id', 'name'])) continue
    const group = rawGroup as Group
    if (!isText(group.name)) errors.push('Every group needs a name.')
  }
  const profileIds = new Set(profiles.map((profile) => profile.id))
  const groupIds = new Set(groups.map((group) => group.id))
  for (const rawLoadout of config.loadouts) {
    if (!checkShape(rawLoadout, 'Loadout', ['id', 'name', 'fixtures'])) continue
    const loadout = rawLoadout as Loadout
    if (!isText(loadout.name) || !Array.isArray(loadout.fixtures)) {
      errors.push('Every loadout needs a name and a fixtures array.')
      continue
    }
    const fixtureIds = new Set<string>()
    const occupied = new Set<number>()
    for (const rawFixture of loadout.fixtures) {
      if (!checkShape(rawFixture, `Loadout "${loadout.name}" fixture`, ['id', 'name', 'profileId', 'startAddress', 'groupId'], ['movementLimits'])) continue
      const fixture = rawFixture as Fixture
      if (!isText(fixture.name) || !isText(fixture.id)) {
        errors.push(`Loadout "${loadout.name}" has a fixture with missing identity or name.`)
        continue
      }
      if (fixtureIds.has(fixture.id)) errors.push(`Loadout "${loadout.name}" has duplicate fixture IDs.`)
      fixtureIds.add(fixture.id)
      if (!profileIds.has(fixture.profileId)) errors.push(`Fixture "${fixture.name}" references a missing profile.`)
      if (!groupIds.has(fixture.groupId)) errors.push(`Fixture "${fixture.name}" must belong to an existing group.`)
      if (!isIntegerIn(fixture.startAddress, 1, 512)) {
        errors.push(`Fixture "${fixture.name}" start address must be 1-512.`)
        continue
      }
      const profile = profiles.find((item) => item.id === fixture.profileId)
      if (fixture.movementLimits !== undefined) {
        const limits = fixture.movementLimits
        if (!hasMovement(profile)) errors.push(`Fixture "${fixture.name}" has movement limits but its profile has no pan/tilt channels.`)
        if (!checkShape(limits, `Fixture "${fixture.name}" movement limits`, ['panMin', 'panMax', 'tiltMin', 'tiltMax'])) continue
        if (!isFiniteIn(limits.panMin, 0, 1) || !isFiniteIn(limits.panMax, 0, 1) ||
          !isFiniteIn(limits.tiltMin, 0, 1) || !isFiniteIn(limits.tiltMax, 0, 1) ||
          limits.panMin > limits.panMax || limits.tiltMin > limits.tiltMax) {
          errors.push(`Fixture "${fixture.name}" movement limits must be ordered values from 0 to 1.`)
        }
      }
      if (!profile || !isIntegerIn(profile.footprint, 1, 512)) continue
      if (fixture.startAddress + profile.footprint - 1 > 512) {
        errors.push(`Fixture "${fixture.name}" extends past DMX address 512.`)
      }
      for (let address = fixture.startAddress; address < fixture.startAddress + profile.footprint && address <= 512; address++) {
        if (occupied.has(address)) errors.push(`Loadout "${loadout.name}" has overlapping fixtures at address ${address}.`)
        occupied.add(address)
      }
    }
  }
  const loadoutIds = new Set(loadouts.map((loadout) => loadout.id))
  if (config.activeLoadoutId && !loadoutIds.has(config.activeLoadoutId)) errors.push('Active loadout must reference an existing loadout.')
  if ('moods' in input && !Array.isArray(config.moods)) errors.push('Moods must be an array.')
  if (Array.isArray(config.moods)) {
    uniqueIds(config.moods.filter(isRecord) as Mood[], 'Mood')
    for (const rawMood of config.moods) {
      if (!checkShape(rawMood, 'Mood', ['id', 'name', 'beatsPerChange', 'smoothness', 'crossfadeSeconds', 'groups'], ['type', 'hueVariance', 'effect', 'tags', 'loadoutIds', 'visualisation', 'visualisationImage', 'visualisationVideo'])) continue
      const mood = rawMood as Mood
      if ('visualisation' in mood && !visualisationLooks.includes(mood.visualisation as VisualisationLook)) errors.push('Mood visualisation is unsupported.')
      if ((mood.visualisationImage !== undefined && (typeof mood.visualisationImage !== 'string' || !/^[a-f0-9]{64}$/.test(mood.visualisationImage))) ||
        (mood.visualisation === 'image' && !mood.visualisationImage)) errors.push('Select an uploaded picture for the visualisation.')
      if ((mood.visualisationVideo !== undefined && (typeof mood.visualisationVideo !== 'string' || !/^[a-f0-9]{64}$/.test(mood.visualisationVideo))) ||
        (mood.visualisation === 'video' && !mood.visualisationVideo)) errors.push('Select an uploaded video for the visualisation.')
      if ('tags' in mood && (!Array.isArray(mood.tags) || mood.tags.some((tag) => !isText(tag)) ||
        new Set(mood.tags.map((tag) => typeof tag === 'string' ? tag.trim().toLowerCase() : tag)).size !== mood.tags.length)) errors.push('Mood tags must be nonblank and unique.')
      if ('loadoutIds' in mood && (!Array.isArray(mood.loadoutIds) || mood.loadoutIds.some((id) => !loadoutIds.has(id)) ||
        new Set(mood.loadoutIds).size !== mood.loadoutIds.length)) errors.push('Mood loadouts must reference existing loadouts at most once.')
      if ('type' in mood && mood.type !== 'atmosphere' && mood.type !== 'base' && mood.type !== 'effect') errors.push('Mood type must be atmosphere, base or effect.')
      if (mood.type === 'effect') {
        if (checkShape(mood.effect, 'Effect settings', ['pattern', 'activation', 'durationBeats', 'overrideColour'])) {
          const fx = mood.effect!
          if (!['swell', 'accent', 'solo', 'pulse'].includes(fx.pattern)) errors.push('Effect pattern must be swell, accent, solo or pulse.')
          if (!['timed', 'hold', 'toggle'].includes(fx.activation)) errors.push('Effect activation must be timed, hold or toggle.')
          if (!isFiniteIn(fx.durationBeats, 0.25, 128)) errors.push('Effect duration must be 0.25-128 beats.')
          if (typeof fx.overrideColour !== 'boolean') errors.push('Effect colour override must be true or false.')
        }
        if ((mood.hueVariance ?? 0) !== 0 || !Array.isArray(mood.groups) || mood.groups.length === 0) errors.push('Effects need at least one group and no hue variance.')
      } else if ('effect' in mood) errors.push('Only effect moods may have effect settings.')
      if ('hueVariance' in mood && !isFiniteIn(mood.hueVariance, 0, maxHueVariance)) errors.push('Hue variance must be 0-15%.')
      if (mood.type === 'base' && (mood.hueVariance ?? 0) !== 0) errors.push('Base moods cannot use hue variance.')
      if (!isText(mood.name)) errors.push('Every mood needs a name.')
      if (!isFiniteIn(mood.beatsPerChange, 0.25, 128)) errors.push('Beats per change must be 0.25-128.')
      if (!isFiniteIn(mood.smoothness, 0.05, 1)) errors.push('Smoothness must be 0.05-1.')
      if (!isFiniteIn(mood.crossfadeSeconds, 0, 30)) errors.push('Crossfade must be 0-30 seconds.')
      if (!Array.isArray(mood.groups)) { errors.push('Mood groups must be an array.'); continue }
      const assigned = new Set<string>()
      for (const rawGroup of mood.groups) {
        if (!checkShape(rawGroup, 'Mood group', ['groupId', 'colorMode', 'palette', 'intensityMin', 'intensityMax', 'uv'], ['movement', 'wheels'])) continue
        const group = rawGroup as MoodGroup
        if (!groupIds.has(group.groupId) || assigned.has(group.groupId)) errors.push('Mood must reference each existing group at most once.')
        assigned.add(group.groupId)
        if (!['static', 'palette'].includes(group.colorMode)) errors.push('Mood colour mode must be static or palette.')
        if (!Array.isArray(group.palette) || group.palette.length < 1 || group.palette.length > 32 ||
          group.palette.some((color) => typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color))) {
          errors.push('Palette must contain 1-32 #RRGGBB colours.')
        }
        if (!isFiniteIn(group.intensityMin, 0, 1) || !isFiniteIn(group.intensityMax, 0, 1) || group.intensityMin > group.intensityMax) {
          errors.push('Intensity must be an ordered range from 0 to 1.')
        }
        if (!isFiniteIn(group.uv, 0, 1)) errors.push('UV must be 0-1.')
        if (group.wheels !== undefined && checkShape(group.wheels, 'Pilot 150 wheels', ['color', 'gobo', 'rotation', 'speed'])) {
          const w = group.wheels
          if (!['white', 'red', 'yellow', 'light-green', 'pink', 'uv', 'cyan', 'green', 'blue', 'orange', 'palette'].includes(w.color)) errors.push('Pilot 150 wheel colour is unsupported.')
          if (!['open', 'swirl', 'tri-ring', 'windmill', 'multi-circle', 'stars', 'ring', 'three-prong'].includes(w.gobo)) errors.push('Pilot 150 gobo is unsupported.')
          if (!['stopped', 'direction1', 'direction2'].includes(w.rotation) || !isFiniteIn(w.speed, 0, 1)) errors.push('Pilot 150 rotation or speed is invalid.')
          if (mood.type === 'effect' && !mood.effect?.overrideColour) errors.push('Intensity-only effects cannot override wheels.')
        }
        if (group.movement !== undefined) {
          if (mood.type === 'base' || mood.type === 'effect') errors.push('Only atmosphere moods may define movement.')
          if (checkShape(group.movement, 'Group movement', ['pattern', 'panCenter', 'tiltCenter', 'panRange', 'tiltRange', 'periodBeats'])) {
            const movement = group.movement
            if (!['circle', 'sweep', 'random', 'horizontal-scan', 'vertical-scan', 'horizontal-figure-eight', 'horizontal-triple-eight', 'vertical-triple-eight', 'square'].includes(movement.pattern)) errors.push('Movement pattern is unsupported.')
            if (!isFiniteIn(movement.panCenter, 0, 1) || !isFiniteIn(movement.tiltCenter, 0, 1) ||
              !isFiniteIn(movement.panRange, 0, 1) || !isFiniteIn(movement.tiltRange, 0, 1) ||
              !isFiniteIn(movement.periodBeats, 1, 128)) {
              errors.push('Movement centers and ranges must be 0-1 and periodBeats 1-128.')
            }
          }
        }
        if (mood.type === 'base' && (group.colorMode !== 'static' || !Array.isArray(group.palette) || group.palette.length !== 1 || group.intensityMin !== group.intensityMax)) {
          errors.push('Base moods need one static colour and fixed intensity per group.')
        }
        if (mood.type === 'effect' && (group.colorMode !== 'static' || !Array.isArray(group.palette) || group.palette.length !== 1 || group.intensityMin !== group.intensityMax)) {
          errors.push('Effects need one static target colour and intensity per group.')
        }
      }
    }
  }
  const showIds = new Set<string>()
  const validateShow = (rawShow: unknown, saved: boolean) => {
    if (!checkShape(rawShow, 'Show layout', saved ? ['id', 'name', 'slots', 'pauseMoodId'] : ['slots', 'pauseMoodId'], ['id', 'name', 'loadoutId', 'slotIcons'])) return
    const show = rawShow as ShowLayout
    if (saved || show.id !== undefined || show.name !== undefined) {
      if (!isText(show.id) || !isText(show.name) || showIds.has(show.id)) errors.push('Shows need unique IDs and names.')
      else showIds.add(show.id)
    }
    if (show.loadoutId !== undefined && (typeof show.loadoutId !== 'string' || (show.loadoutId !== '' && !loadoutIds.has(show.loadoutId)))) errors.push('Show loadout must reference an existing loadout or be blank.')
    const moodIds = new Set(Array.isArray(config.moods) ? config.moods.filter(isRecord).map((mood) => mood.id) : [])
    if (!Array.isArray(show.slots) || show.slots.length < 8 || show.slots.length > maxShowSlots ||
      show.slots.some((id) => typeof id !== 'string' || (id !== '' && !moodIds.has(id)))) {
      errors.push('Show needs 8-24 slots, each an existing mood ID or blank.')
    }
    if ('slotIcons' in show && (!Array.isArray(show.slotIcons) || (show.slotIcons.length !== 0 && show.slotIcons.length !== show.slots?.length) ||
      show.slotIcons.some((id) => typeof id !== 'string' || (id !== '' && !/^[a-z0-9-]{1,48}$/.test(id))))) {
      errors.push('Show images must match the button count and use valid icon IDs.')
    }
    if (typeof show.pauseMoodId !== 'string' || (show.pauseMoodId !== '' && !moodIds.has(show.pauseMoodId))) {
      errors.push('Pause must reference an existing mood or be blank.')
    }
    if (Array.isArray(config.moods) && config.moods.some((mood) => isRecord(mood) && mood.id === show.pauseMoodId && (mood.type === 'base' || mood.type === 'effect'))) errors.push('Pause must use an atmosphere mood.')
  }
  if ('show' in input) validateShow(config.show, false)
  if ('savedShows' in input) {
    if (!Array.isArray(config.savedShows)) errors.push('Saved shows must be an array.')
    else config.savedShows.forEach((show) => validateShow(show, true))
  }
  return [...new Set(errors)]
}
