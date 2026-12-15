import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import {
  channelKinds, defaultMovementLimits, hasMovement, makeId, makeTemplate, profileFromTemplate, validateConfig,
  type ChannelKind, type Config, type Fixture, type FixtureTemplate, type Group, type Loadout, type Profile, type ProfileChannel, type RuntimeState,
} from '../model'
import { Moods, type SimulationCommand } from './Moods'
import { ArtNetSettings, AudioSettings, Output } from './Output'
import { Heading, Help, Panel } from './Panel'
import { Show, ShowSetup } from './Show'
import { TemplatePicker } from './TemplatePicker'
import { TemplateReview } from './TemplateReview'
import './inventory.css'

type Page = 'output' | 'fixtures' | 'moods' | 'show'
const pageLabels: Record<'fixtures' | 'moods' | 'show', string> = { fixtures: 'Inventory', moods: 'Design', show: 'Show' }

class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(url, {
      ...init,
      headers: { ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...init?.headers },
    })
  } catch {
    throw new ApiError('Backend connection lost. Local changes are preserved.', 0)
  }
  if (!response.ok) {
    let message = `Request failed (${response.status}).`
    try {
      const body = await response.json() as { error?: string }
      if (body.error) message = body.error
    } catch { /* The server may not return JSON for transport errors. */ }
    throw new ApiError(message, response.status)
  }
  return response.json() as Promise<T>
}

const json = (body: unknown): RequestInit => ({ method: 'PUT', body: JSON.stringify(body) })
const input = (label: string, value: string | number, onChange: (value: string) => void, props: Record<string, unknown> = {}) => (
  <label className="field">{label}<input value={value} onChange={(event) => onChange(event.target.value)} {...props} /></label>
)

export function App() {
  const [config, setConfig] = useState<Config | null>(null)
  const [runtime, setRuntime] = useState<RuntimeState | null>(null)
  const [backendConnected, setBackendConnected] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [reload, setReload] = useState(0)
  const [page, setPage] = useState<Page>('fixtures')
  const [performing, setPerforming] = useState(false)
  const [notice, setNotice] = useState('')
  const [saveError, setSaveError] = useState('')
  const [remoteConflict, setRemoteConflict] = useState(false)
  const [editorEpoch, setEditorEpoch] = useState(0)
  const [moodDraftDirty, setMoodDraftDirty] = useState(false)
  const [saveState, setSaveState] = useState<'saved' | 'pending' | 'saving' | 'error'>('saved')
  const [editVersion, setEditVersion] = useState(0)
  const [commandBusy, setCommandBusy] = useState(false)
  const commandVersion = useRef(0)
  const lightingCommands = useRef(0)
  const showEnableAttempted = useRef(false)
  const configRef = useRef<Config | null>(null)
  const versionRef = useRef(0)
  const savedVersionRef = useRef(0)
  const serverBaselineRef = useRef<Config | null>(null)
  const savingRef = useRef(false)
  const timerRef = useRef<number | undefined>()

  const acceptConfig = useCallback((next: Config) => {
    configRef.current = next
    setConfig(next)
  }, [])

  useEffect(() => {
    let cancelled = false
    setLoadError('')
    setConfig(null)
    Promise.all([
      request<Config>('/api/config'),
      request<RuntimeState>('/api/state'),
      request<{ status: string }>('/api/health'),
    ]).then(([loaded, state]) => {
      if (cancelled) return
      const errors = validateConfig(loaded)
      if (errors.length) throw new Error(`The server returned an invalid configuration: ${errors[0]}`)
      configRef.current = loaded
      serverBaselineRef.current = loaded
      savedVersionRef.current = versionRef.current
      setConfig(loaded)
      setPerforming((loaded.moods ?? []).length > 0 && (!loaded.show?.loadoutId || loaded.show.loadoutId === loaded.activeLoadoutId))
      setRuntime(state)
      setBackendConnected(true)
    }).catch((error: unknown) => {
      if (!cancelled) setLoadError(error instanceof Error ? error.message : 'Could not connect to StageGlow.')
    })
    return () => { cancelled = true }
  }, [reload])

  const updateConfig = useCallback((next: Config) => {
    configRef.current = next
    setConfig(next)
    const version = versionRef.current + 1
    versionRef.current = version
    setEditVersion(version)
    setSaveState('pending')
    setSaveError('')
  }, [])

  const save = useCallback(async () => {
    if (savingRef.current || !configRef.current || versionRef.current <= savedVersionRef.current) return
    savingRef.current = true
    let failed = false
    const submittedVersion = versionRef.current
    const submittedConfig = configRef.current
    let remoteChanged = false
    setSaveState('saving')
    setSaveError('')
    try {
      const latest = await request<Config>('/api/config')
      setBackendConnected(true)
      const latestErrors = validateConfig(latest)
      if (latestErrors.length) throw new Error(`The server returned an invalid configuration: ${latestErrors[0]}`)
      if (serverBaselineRef.current && JSON.stringify(latest) !== JSON.stringify(serverBaselineRef.current)) {
        remoteChanged = true
        throw new Error('The saved configuration changed on the server. Your local edits are preserved; reload to review the newer version.')
      }
      const canonical = await request<Config>('/api/config', json(submittedConfig))
      const errors = validateConfig(canonical)
      if (errors.length) throw new Error(`Server returned invalid configuration: ${errors[0]}`)
      savedVersionRef.current = submittedVersion
      serverBaselineRef.current = canonical
      if (versionRef.current === submittedVersion) acceptConfig(canonical)
      setSaveState(versionRef.current === submittedVersion ? 'saved' : 'pending')
    } catch (error) {
      failed = true
      setRemoteConflict(remoteChanged)
      if (error instanceof ApiError && error.status === 0) setBackendConnected(false)
      setSaveError(error instanceof Error ? error.message : 'Save failed.')
      setSaveState('error')
    } finally {
      savingRef.current = false
      if (versionRef.current > savedVersionRef.current && !failed) {
        window.clearTimeout(timerRef.current)
        timerRef.current = window.setTimeout(() => { void save() }, 500)
      }
    }
  }, [acceptConfig])

  useEffect(() => {
    if (editVersion <= savedVersionRef.current) return
    window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => { void save() }, 600)
    return () => window.clearTimeout(timerRef.current)
  }, [editVersion, save])

  const applyImportedConfig = (next: Config) => {
    acceptConfig(next)
    serverBaselineRef.current = next
    setEditorEpoch((epoch) => epoch + 1)
    versionRef.current += 1
    savedVersionRef.current = versionRef.current
    setEditVersion(versionRef.current)
    setSaveState('saved')
    setSaveError('')
  }

  const reloadServerConfig = async () => {
    if (!window.confirm(`Discard local configuration edits${moodDraftDirty ? ' and the unapplied mood draft' : ''} and reload the newer server configuration?`)) return
    try {
      const latest = await request<Config>('/api/config')
      setBackendConnected(true)
      const errors = validateConfig(latest)
      if (errors.length) throw new Error(errors[0])
      serverBaselineRef.current = latest
      acceptConfig(latest)
      versionRef.current += 1
      savedVersionRef.current = versionRef.current
      setEditVersion(versionRef.current)
      setEditorEpoch((epoch) => epoch + 1)
      setMoodDraftDirty(false)
      setSaveState('saved')
      setSaveError('')
      setRemoteConflict(false)
      setNotice('Loaded the latest saved configuration.')
    } catch (error) {
      if (error instanceof ApiError && error.status === 0) setBackendConnected(false)
      setSaveError(error instanceof Error ? error.message : 'Could not reload the saved configuration.')
    }
  }

  const loaded = config !== null
  useEffect(() => {
    if (!loaded) return
    let cancelled = false
    let timer: number
    const poll = async () => {
      const version = commandVersion.current
      try {
        const state = await request<RuntimeState>('/api/state')
        if (!cancelled) {
          if (version === commandVersion.current) setRuntime(state)
          setBackendConnected(true)
        }
      } catch {
        if (!cancelled) { setBackendConnected(false); setRuntime(null) }
      }
      if (!cancelled) timer = window.setTimeout(() => { void poll() }, page === 'moods' || performing ? 150 : 1000)
    }
    void poll()
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [loaded, page, performing])

  const simulation = async (command: SimulationCommand) => {
    if (commandBusy && command.action !== 'stop-effect') return
    lightingCommands.current++
    commandVersion.current++
    setCommandBusy(true)
    try {
      const state = await request<RuntimeState>(runtime?.outputEnabled ? '/api/lighting' : '/api/simulation', { method: 'POST', body: JSON.stringify(command) })
      setRuntime(state)
      setBackendConnected(true)
    } catch (error) {
      if (error instanceof ApiError && error.status === 0) { setBackendConnected(false); setRuntime(null) }
      setNotice(error instanceof Error ? error.message : 'Lighting command failed.')
    } finally {
      commandVersion.current++
      lightingCommands.current--
      setCommandBusy(lightingCommands.current > 0)
    }
  }

  const enableOutput = async (enabled: boolean) => {
    if (commandBusy) return
    commandVersion.current++
    setCommandBusy(true)
    try {
      setRuntime(await request<RuntimeState>('/api/output', { method: 'POST', body: JSON.stringify({ enabled }) }))
      setBackendConnected(true)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Output command failed.')
      try { setRuntime(await request<RuntimeState>('/api/state')) }
      catch { setRuntime(null); setBackendConnected(false) }
    } finally {
      commandVersion.current++
      setCommandBusy(false)
    }
  }

  const reconnectOutput = async () => {
    if (commandBusy) return
    commandVersion.current++
    setCommandBusy(true)
    try {
      setRuntime(await request<RuntimeState>('/api/output/reconnect', { method: 'POST', body: '{}' }))
      setBackendConnected(true)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'USB reconnect failed.')
      try { setRuntime(await request<RuntimeState>('/api/state')) }
      catch { setRuntime(null); setBackendConnected(false) }
    } finally {
      commandVersion.current++
      setCommandBusy(false)
    }
  }

  useEffect(() => {
    if (!performing) { showEnableAttempted.current = false; return }
    if (showEnableAttempted.current) return
    showEnableAttempted.current = true
    if (!config || !runtime || !backendConnected || saveState !== 'saved' || commandBusy ||
      runtime.outputEnabled || runtime.output.cleanupPending || runtime.output.state === 'fault' ||
      !['enttec', 'eurolite-mk2'].includes(config.output?.mode) || !config.output.serialPort) return
    void enableOutput(true)
  }, [performing, config, runtime, backendConnected, saveState, commandBusy])

  if (!config) {
    return (
      <main className="connect-screen">
        <Brand />
        <section className="connect-card">
          <div className="eyebrow">LOCAL CONTROL PANEL</div>
          <h1>{loadError ? 'Cannot reach the controller' : 'Connecting to StageGlow'}</h1>
          <p>{loadError || 'Loading your saved setup. Configuration remains untouched until the server responds.'}</p>
          {loadError && <button className="button primary" onClick={() => setReload((count) => count + 1)}>Retry connection</button>}
        </section>
      </main>
    )
  }

  if (performing) return <Show config={config} runtime={runtime} ready={saveState !== 'error' && backendConnected && runtime !== null} canSwitchShows={saveState === 'saved' && backendConnected && runtime !== null} busy={commandBusy} onUpdate={updateConfig} onCommand={simulation} onReconnect={reconnectOutput} onExit={() => setPerforming(false)} message={saveError || notice} onDismiss={() => { setSaveError(''); setNotice('') }} />

  return (
    <div className="app-shell">
      <header className="topbar">
        <Brand />
        <div className="topbar-right">
          <div className={`save-indicator ${saveState}`} aria-live="polite">
            <span className="status-dot" />
            {saveState === 'saved' ? 'Saved' : saveState === 'pending' ? 'Changes pending' : saveState === 'saving' ? 'Saving' : 'Save failed'}
          </div>
          <button className="button quiet export-button" onClick={() => { window.location.href = '/api/config/export' }}>Export backup</button>
        </div>
      </header>

      <div className="safety-banner" role="status">
        <span className="safety-icon">!</span>
        <span><strong>{!runtime ? 'Output state unknown.' : runtime.outputEnabled ? 'Physical USB output enabled.' : runtime.output.state === 'fault' ? 'USB output fault - check fixtures.' : 'USB output disabled / simulation only.'}</strong> {!runtime ? 'Connection lost; lights may still be running.' : runtime.output.state === 'fault' ? 'The interface may retain its last frame. Art-Net unavailable.' : 'Art-Net unavailable. Frame writes do not confirm fixture state.'}</span>
        <span className={runtime?.blackout ? 'blackout-pill' : 'blackout-pill unconfirmed'}><i /> {runtime ? `${runtime.outputEnabled ? 'USB' : 'SIM'} ${runtime.blackout ? 'BLACKOUT REQUESTED' : 'RUNNING REQUESTED'}` : 'UNKNOWN'}</span>
        <button className="button danger-button small" disabled={commandBusy} onClick={() => void simulation({ action: 'blackout', enabled: true })}>Blackout</button>
        {(runtime?.outputEnabled || !runtime) && <button className="button small" disabled={commandBusy} onClick={() => void enableOutput(false)}>Disable USB</button>}
      </div>

      <nav className="main-nav" aria-label="Main navigation">
        {(['fixtures', 'moods', 'show'] as const).map((item) => (
          <button key={item} className={page === item || (item === 'fixtures' && page === 'output') ? 'nav-item active' : 'nav-item'} onClick={() => setPage(item)}>
            <span className={`nav-mark ${item}`} aria-hidden="true" />
            {pageLabels[item]}
          </button>
        ))}
        <div className="nav-spacer" />
        <div className={backendConnected ? 'connection-state' : 'connection-state disconnected'}><span className={backendConnected ? 'status-dot online' : 'status-dot'} /> {backendConnected ? 'Backend connected' : 'Backend disconnected'}</div>
      </nav>

      <main className="content">
        {(page === 'fixtures' || page === 'output') && <nav className="inventory-navigation" aria-label="Inventory sections">
          <button className="button" aria-current={page === 'fixtures' ? 'page' : undefined} onClick={() => setPage('fixtures')}>Profiles, groups &amp; loadouts</button>
          <button className="button" aria-current={page === 'output' ? 'page' : undefined} onClick={() => setPage('output')}>Output &amp; backup</button>
        </nav>}
        <div hidden={page !== 'output'}>
          <SectionHeading kicker="CONNECTION" title="Output" description="Choose how StageGlow reaches your fixtures. USB output stays blacked out until you release it; entering Show enables a configured USB interface automatically. Backups exclude machine-local output settings." />
          <Output config={config} runtime={runtime} ready={saveState === 'saved' && backendConnected && runtime !== null} busy={commandBusy} onUpdate={updateConfig} onEnable={enableOutput} onNotice={setNotice} />
          <AudioSettings config={config} onUpdate={updateConfig} onNotice={setNotice} />
          <ArtNetSettings key={editorEpoch} config={config} onUpdate={updateConfig} onNotice={setNotice} />
          <Backup saveState={saveState} moodDraftDirty={moodDraftDirty} onImported={(next) => { setMoodDraftDirty(false); applyImportedConfig(next) }} onNotice={setNotice} onConnection={setBackendConnected} />
        </div>
        <div hidden={page !== 'fixtures'}>
          {runtime?.outputEnabled && <p className="inline-error">Patch editing is locked while USB output is enabled. Use Disable USB in the banner or under Output &amp; backup first.</p>}
          <fieldset className="patch-controls" disabled={!runtime || runtime.outputEnabled || commandBusy}><Fixtures key={editorEpoch} config={config} onUpdate={updateConfig} onNotice={setNotice} /></fieldset>
        </div>
        <div hidden={page !== 'moods'}><Moods key={editorEpoch} visible={page === 'moods'} config={config} runtime={runtime} ready={saveState === 'saved' && backendConnected && runtime !== null} busy={commandBusy} onUpdate={updateConfig} onCommand={simulation} onNotice={setNotice} onDirtyChange={setMoodDraftDirty} /></div>
        {page === 'show' && <ShowSetup config={config} ready={saveState === 'saved' && backendConnected && runtime !== null} onUpdate={updateConfig} onEnter={() => {
          if (moodDraftDirty && !window.confirm('Enter Show and discard the unapplied mood draft?')) return
          setMoodDraftDirty(false)
          setNotice('')
          setPerforming(true)
        }} />}
      </main>

      <footer className="footer">
        <span>StageGlow local setup</span>
        <span>{runtime ? (runtime.outputEnabled ? runtime.output.mode === 'eurolite-mk2' ? 'Eurolite MK2 USB output' : 'ENTTEC USB output' : 'Mood simulation') : 'Output state unknown'} | Art-Net disabled</span>
      </footer>
      {(saveError || notice) && (
        <div className={saveError ? 'toast error' : 'toast'} role="alert">
          <span>{saveError || notice}</span>
          {saveError && <button className="text-button" onClick={() => {
            if (remoteConflict) void reloadServerConfig()
            else { setSaveError(''); setSaveState('pending'); void save() }
          }}>{remoteConflict ? 'Reload server version' : 'Retry save'}</button>}
          <button className="toast-close" aria-label="Dismiss message" onClick={() => { setSaveError(''); setNotice('') }}>x</button>
        </div>
      )}
    </div>
  )
}

function Brand() {
  return <a className="brand" href="#" aria-label="StageGlow home">
    <span className="brand-symbol"><i /><i /><i /></span>
    <span>STAGE<span className="brand-light">GLOW</span><small>LIGHTING SETUP</small></span>
  </a>
}

function SectionHeading({ kicker, title, description, action }: { kicker: string; title: string; description: string; action?: React.ReactNode }) {
  return <Heading page kicker={kicker} title={title} help={description} action={action} />
}

function Fixtures({ config, onUpdate, onNotice }: { config: Config; onUpdate: (next: Config) => void; onNotice: (message: string) => void }) {
  const [selectedLoadout, setSelectedLoadout] = useState(config.activeLoadoutId)
  const active = config.loadouts.find((loadout) => loadout.id === selectedLoadout)
  const currentLoadout = active ?? config.loadouts.find((loadout) => loadout.id === config.activeLoadoutId) ?? config.loadouts[0]
  const [groupName, setGroupName] = useState('')
  const [groupDrafts, setGroupDrafts] = useState<Record<string, string>>({})
  const [newLoadoutName, setNewLoadoutName] = useState('')
  const [fixtureDraft, setFixtureDraft] = useState<Fixture | null>(null)
  const [profileDraft, setProfileDraft] = useState<Profile | null>(null)
  const [profileMessage, setProfileMessage] = useState('')
  const [choosingTemplate, setChoosingTemplate] = useState(false)
  const [draftTemplate, setDraftTemplate] = useState<FixtureTemplate | null>(null)
  const [reviewTemplate, setReviewTemplate] = useState<FixtureTemplate | null>(null)

  const update = (patch: Partial<Config>) => onUpdate({ ...config, ...patch })
  const changeLoadout = (id: string) => {
    setSelectedLoadout(id)
    update({ activeLoadoutId: id })
  }
  const addGroup = (event: FormEvent) => {
    event.preventDefault()
    if (!groupName.trim()) return
    update({ groups: [...config.groups, { id: makeId(), name: groupName.trim() }] })
    setGroupName('')
  }
  const applyGroupName = (group: Group) => {
    const name = (groupDrafts[group.id] ?? group.name).trim()
    if (!name) { onNotice('Group name cannot be blank.'); return }
    update({ groups: config.groups.map((item) => item.id === group.id ? { ...item, name } : item) })
    setGroupDrafts({ ...groupDrafts, [group.id]: name })
  }
  const deleteGroup = (group: Group) => {
    if (config.moods.some((mood) => mood.groups.some((settings) => settings.groupId === group.id))) {
      onNotice(`"${group.name}" is used by moods. Remove it from those moods before deleting the group.`)
      return
    }
    if (config.loadouts.some((loadout) => loadout.fixtures.some((fixture) => fixture.groupId === group.id))) {
      onNotice(`"${group.name}" is assigned to fixtures. Reassign them before deleting this group.`)
      return
    }
    if (window.confirm(`Delete group "${group.name}"?`)) update({ groups: config.groups.filter((item) => item.id !== group.id) })
  }
  const addLoadout = (event: FormEvent) => {
    event.preventDefault()
    const name = newLoadoutName.trim()
    if (!name) return
    const loadout = { id: makeId(), name, fixtures: [] }
    update({ loadouts: [...config.loadouts, loadout], activeLoadoutId: loadout.id })
    setSelectedLoadout(loadout.id)
    setNewLoadoutName('')
  }
  const duplicateLoadout = () => {
    if (!currentLoadout) return
    const copy: Loadout = {
      id: makeId(), name: `${currentLoadout.name} copy`,
      fixtures: currentLoadout.fixtures.map((fixture) => ({ ...fixture, id: makeId() })),
    }
    update({ loadouts: [...config.loadouts, copy], activeLoadoutId: copy.id })
    setSelectedLoadout(copy.id)
  }
  const deleteLoadout = () => {
    if (!currentLoadout || !window.confirm(`Delete loadout "${currentLoadout.name}"? Its show and mood associations will be removed. Moods with no remaining association become available to all loadouts.`)) return
    const remaining = config.loadouts.filter((loadout) => loadout.id !== currentLoadout.id)
    const nextActive = remaining[0]?.id ?? ''
    const removeAssociation = (show: Config['show']) => show.loadoutId === currentLoadout.id ? { ...show, loadoutId: undefined } : show
    update({
      loadouts: remaining, activeLoadoutId: nextActive,
      moods: config.moods.map((mood) => ({ ...mood, ...(mood.loadoutIds ? { loadoutIds: mood.loadoutIds.filter((id) => id !== currentLoadout.id) } : {}) })),
      show: removeAssociation(config.show),
      ...(config.savedShows ? { savedShows: config.savedShows.map(removeAssociation) } : {}),
    })
    setSelectedLoadout(nextActive)
    setFixtureDraft(null)
  }
  const saveFixture = (event: FormEvent) => {
    event.preventDefault()
    if (!fixtureDraft || !currentLoadout) return
    const exists = currentLoadout.fixtures.some((fixture) => fixture.id === fixtureDraft.id)
    const profile = config.profiles.find((item) => item.id === fixtureDraft.profileId)
    const fixture = { ...fixtureDraft }
    if (hasMovement(profile)) fixture.movementLimits ??= defaultMovementLimits()
    else delete fixture.movementLimits
    const next = {
      ...config,
      loadouts: config.loadouts.map((loadout) => loadout.id === currentLoadout.id
        ? { ...loadout, fixtures: exists ? loadout.fixtures.map((item) => item.id === fixture.id ? fixture : item) : [...loadout.fixtures, fixture] }
        : loadout),
    }
    const errors = validateConfig(next)
    if (errors.length) { onNotice(errors[0]); return }
    onUpdate(next)
    setFixtureDraft(null)
  }
  const removeFixture = (fixture: Fixture) => {
    if (!currentLoadout || !window.confirm(`Remove fixture "${fixture.name}" from this loadout?`)) return
    update({ loadouts: config.loadouts.map((loadout) => loadout.id === currentLoadout.id
      ? { ...loadout, fixtures: loadout.fixtures.filter((item) => item.id !== fixture.id) } : loadout) })
    if (fixtureDraft?.id === fixture.id) setFixtureDraft(null)
  }
  const saveProfile = () => {
    if (!profileDraft) return
    const exists = config.profiles.some((profile) => profile.id === profileDraft.id)
    const profiles = exists ? config.profiles.map((profile) => profile.id === profileDraft.id ? profileDraft : profile) : [...config.profiles, profileDraft]
    const errors = validateConfig({ ...config, profiles })
    if (errors.length) { setProfileMessage(errors[0]); return }
    onUpdate({ ...config, profiles })
    setProfileMessage('')
    setProfileDraft(null)
  }
  const deleteProfile = (profile: Profile) => {
    if (config.loadouts.some((loadout) => loadout.fixtures.some((fixture) => fixture.profileId === profile.id))) {
      onNotice(`"${profile.name}" is in use. Change or remove its fixtures before deleting the profile.`)
      return
    }
    if (window.confirm(`Delete profile "${profile.name}"?`)) update({ profiles: config.profiles.filter((item) => item.id !== profile.id) })
    if (profileDraft?.id === profile.id) setProfileDraft(null)
  }
  const updateChannel = (index: number, patch: Partial<ProfileChannel>) => {
    if (!profileDraft) return
    setProfileDraft({ ...profileDraft, channels: profileDraft.channels.map((channel, i) => i === index ? { ...channel, ...patch } : channel) })
  }
  const addChannel = () => {
    if (!profileDraft || profileDraft.footprint >= 512) return
    setProfileDraft({ ...profileDraft, channels: [...profileDraft.channels, { offset: profileDraft.footprint, kind: 'fixed', value: 0 }], footprint: profileDraft.footprint + 1 })
  }
  const fixtureProfile = config.profiles.find((profile) => profile.id === fixtureDraft?.profileId)
  const fixtureLimits = fixtureDraft?.movementLimits ?? defaultMovementLimits()
  const updateFixtureLimits = (patch: Partial<NonNullable<Fixture['movementLimits']>>) => {
    if (fixtureDraft) setFixtureDraft({ ...fixtureDraft, movementLimits: { ...fixtureLimits, ...patch } })
  }

  if (reviewTemplate) return <TemplateReview template={reviewTemplate} onBack={() => setReviewTemplate(null)} onContinue={(profile) => {
    setProfileDraft(profile); setDraftTemplate(reviewTemplate); setProfileMessage(''); setReviewTemplate(null); setChoosingTemplate(false)
  }} />
  if (choosingTemplate) return <TemplatePicker onBack={() => setChoosingTemplate(false)} onReview={setReviewTemplate} onChoose={(template) => {
    setProfileDraft(profileFromTemplate(template)); setDraftTemplate(template); setProfileMessage(''); setChoosingTemplate(false)
  }} />

  return <div className="fixtures-page">
    <SectionHeading kicker="RIG CONFIGURATION" title="Fixtures" description="Define fixture channel maps, organize groups, and patch your active rig. Collapse sections you rarely change; StageGlow remembers which are open on this device." />

    <div className="inventory-overview">
      <div><strong>Active loadout: {config.loadouts.find((loadout) => loadout.id === config.activeLoadoutId)?.name ?? 'None'}</strong>
        <p>Prepare profiles and groups, then patch the active loadout. Patch editing is locked while USB output is enabled; disable USB on Output before editing.</p></div>
      <ol><li>Profiles &amp; templates</li><li>Groups</li><li>Loadouts &amp; patch</li><li>Output &amp; backup</li></ol>
    </div>
    <div className="inventory-warning"><strong>Check fixed and blackout values against the actual fixture’s DMX chart.</strong> Zero is not necessarily safe. Templates, defaults and configuration validation do not verify a physical fixture.</div>

    <div className="fixture-workspace">
    <Panel id="fixtures-profiles" className="fixture-library" kicker="01 / CHANNEL MAPS" title="Profiles & templates"
      summary={`${config.profiles.length} profile${config.profiles.length === 1 ? '' : 's'}`}
      action={<div className="button-row"><button className="button" onClick={() => setChoosingTemplate(true)}>Choose template</button><button className="button primary" onClick={() => {
        setProfileDraft(makeTemplate('Custom fixture', ['white'])); setDraftTemplate(null); setProfileMessage('')
      }}>New custom profile</button></div>}
      help={<><p>Create a custom profile without a template, or choose a fixture template such as White spot (1ch) or Equinox Fusion 50 MKIII (9ch).</p><p><strong>Templates are starting points, not proof of fixture compatibility.</strong> Confirm channel order, shutter behavior, and safe values against the fixture manual before physical output.</p></>}>
      <div className="profile-grid">
        {config.profiles.length === 0 && <div className="empty-state">No profiles saved. Create a custom profile or choose a template to begin.</div>}
        {config.profiles.map((profile) => <article className={`profile-card fixture-profile-card ${profileDraft?.id === profile.id ? 'is-editing' : ''}`} key={profile.id}>
          <div className="card-title-row"><div><h3>{profile.name}</h3><span className="subtle">{profile.footprint} channels</span></div><span className="profile-tag">{hasMovement(profile) ? (profile.channels.some((channel) => channel.kind === 'red') ? 'MOVING RGB' : 'MOVING WHITE') : profile.channels.some((channel) => channel.kind === 'red') ? 'RGB PROFILE' : 'WHITE PROFILE'}</span></div>
          {profileDraft?.id === profile.id && <p className="fixture-editing-state">EDITING</p>}
          <div className="channel-chips">{profile.channels.slice().sort((a, b) => a.offset - b.offset).map((channel) => <span className={`channel-chip ${channel.kind}`} key={channel.offset}><b>{channel.offset}</b> {channel.kind === 'fixed' ? `fixed ${channel.value}` : channel.kind}</span>)}</div>
          <div className="card-actions"><button className="text-button" onClick={() => { setProfileDraft(structuredClone(profile)); setDraftTemplate(null); setProfileMessage('') }}>Edit map</button><button className="text-button danger-text" onClick={() => deleteProfile(profile)}>Delete</button></div>
        </article>)}
      </div>
    </Panel>
      {profileDraft ? <section className="panel fixture-profile-editor" aria-label="Profile editor">
        <div className="editor-title"><div><div className="section-kicker">PROFILE EDITOR</div><h3>{config.profiles.some((item) => item.id === profileDraft.id) ? 'Edit profile' : 'New fixture profile'}</h3></div><button className="text-button" onClick={() => setProfileDraft(null)}>Cancel</button></div>
        {!config.profiles.some((item) => item.id === profileDraft.id) && <div className="template-warning">Confirm channel order, shutter behavior, and safe values against the fixture manual before use. For a one-channel spot, map its intensity channel as <strong>white</strong>.</div>}
        {draftTemplate?.name === 'Equinox Fusion 50 MKIII (9ch)' && <div className="template-warning">The Fusion 50 MKIII 9ch template maps CH1 Pan, CH2 Tilt, CH3 Dimmer, CH4-7 RGBW, CH8 speed (preset to 255), and CH9 reset (held at 0, outside the reset range). Confirm the speed setting and reset range in the manual before enabling output.</div>}
        {draftTemplate?.source && <div className="template-warning"><strong>Unverified QLC+ import:</strong> {draftTemplate.name}. Repeated colour channels are linked. Verify every channel and the exact mode against the fixture manual before using physical output.
          <div>QLC+ channels: {(draftTemplate.reviewChannels?.map((channel) => channel.name) ?? draftTemplate.channelNames)?.map((name, index) => `${profileDraft.channels[index]?.offset ?? index}: ${name}`).join('; ')}</div></div>}
        {profileDraft.channels.some((channel) => channel.kind === 'pilot150-shutter') && <div className="template-warning"><strong>PR Lighting Pilot 150 PR-2150 only:</strong> set setup option 6 OFF (8-bit) and disable standalone options. Reserve all 8 addresses: CH1–3 fixed 0 in the exact template are controlled by mood wheels, CH4 Pilot 150 shutter, CH5 pan, CH6 tilt, CH7/8 fixed 0. Edited profiles that no longer match the exact template do not gain wheel controls. No 16-bit pan/tilt. Shutter intensity is 0 for off and 22–110 for positive levels. Never map CH4 as ordinary white or dimmer: 136–247 strobes. Confirm the exact model and <a href="https://ia801809.us.archive.org/3/items/manualzilla-id-5946171/5946171.pdf" target="_blank" rel="noreferrer">manufacturer manual</a>; variants may differ. Disable output while editing, check movement limits and clearances, and commission in simulation before physical output.</div>}
        <div className="form-grid two">
          {input('Profile name', profileDraft.name, (name) => setProfileDraft({ ...profileDraft, name }))}
          {input('Footprint (channels)', profileDraft.footprint, (raw) => {
            const footprint = Number(raw)
            if (Number.isInteger(footprint) && footprint >= 1 && footprint <= 512) {
              const channels = [...profileDraft.channels]
              while (channels.length < footprint) channels.push({ offset: channels.length, kind: 'fixed', value: 0 })
              setProfileDraft({ ...profileDraft, footprint, channels: channels.slice(0, footprint).map((channel, i) => ({ ...channel, offset: channel.offset < footprint ? channel.offset : i })) })
            } else setProfileDraft({ ...profileDraft, footprint })
          }, { type: 'number', min: 1, max: 512 })}
        </div>
        <div className="inventory-warning"><strong>Before setting fixed or blackout values:</strong> check every value against the actual fixture’s DMX chart for its selected mode. Zero is not necessarily safe; use the values required by that fixture.</div>
        <div className="channel-editor">
          <div className="channel-editor-head"><span>OFFSET</span><span>FUNCTION</span><span>SAFE VALUE</span><span>BLACKOUT VALUE</span></div>
          {profileDraft.channels.map((channel, index) => <div className="channel-editor-row" key={index}>
            <label className="sr-only" htmlFor={`offset-${index}`}>Channel offset {index}</label>
            <input id={`offset-${index}`} aria-label={`Offset for channel row ${index + 1}`} type="number" min="0" max={profileDraft.footprint - 1} value={channel.offset} onChange={(event) => updateChannel(index, { offset: Number(event.target.value) })} />
            <label className="sr-only" htmlFor={`kind-${index}`}>Channel function {index}</label>
            <select id={`kind-${index}`} value={channel.kind} onChange={(event) => updateChannel(index, { kind: event.target.value as ChannelKind, value: event.target.value === 'fixed' ? channel.value ?? 0 : undefined, blackoutValue: event.target.value === 'pilot150-shutter' ? undefined : channel.blackoutValue })}>
              {channelKinds.map((kind) => <option value={kind} key={kind}>{kind}</option>)}
            </select>
            {channel.kind === 'fixed'
              ? <input aria-label={`Safe value at offset ${channel.offset}`} type="number" min="0" max="255" value={channel.value ?? 0} onChange={(event) => updateChannel(index, { value: Number(event.target.value) })} />
              : <span className="muted-cell">Mapped</span>}
            <input aria-label={`Blackout value at offset ${channel.offset} (optional)`} type="number" min="0" max="255" placeholder="None" disabled={channel.kind === 'pilot150-shutter'} value={channel.blackoutValue ?? ''} onChange={(event) => updateChannel(index, { blackoutValue: event.target.value === '' ? undefined : Number(event.target.value) })} />
          </div>)}
        </div>
        <button className="button small" onClick={addChannel} disabled={profileDraft.footprint >= 512}>Add fixed channel</button>
        <Help topic="Channel mapping tips"><p>Offsets start at 0: channel 1 is offset 0. Fixed channels are separate profile settings, not mood controls. On the SLIMPAR1210 QUAD, offsets 5, 6 and 7 are Strobe, Effect and Speed; leave all three at 0 for steady, mood-controlled lighting.</p><p>Repeated colour channels follow the same mood colour on every emitter. Use only one master dimmer; on a white-only bar, map Left and Right dimmers as white. White-only fixtures follow mood intensity and ignore colour. Keep strobe, presets, programs and speed fixed at their manual's no-effect values. BARWASH 244 uses H001 mode for this eight-channel profile, not E001.</p><p>The Fusion 50 MKIII template is for its documented 9-channel mode. Its CH9 reset function is held at 0, and its CH8 pan/tilt speed is set to 255 as a slow-speed starting assumption; the manual does not state the direction of that speed scale, so verify it on the fixture before use.</p></Help>
        <div className="form-grid two mix-row">
          {input('White contribution (0-1)', profileDraft.whiteMix, (raw) => setProfileDraft({ ...profileDraft, whiteMix: Number(raw) }), { type: 'number', min: 0, max: 1, step: 0.01 })}
          {input('Amber contribution (0-1)', profileDraft.amberMix, (raw) => setProfileDraft({ ...profileDraft, amberMix: Number(raw) }), { type: 'number', min: 0, max: 1, step: 0.01 })}
        </div>
        {profileMessage && <p className="inline-error">{profileMessage}</p>}
        <div className="editor-footer"><button className="button primary" onClick={saveProfile}>Apply profile</button><span>Changes are staged until applied and then autosaved.</span></div>
      </section> : <section className="panel fixture-profile-editor fixture-editor-empty" aria-label="Profile editor">
        <div className="section-kicker">PROFILE EDITOR</div>
        <h2>Fixture channel mapping</h2>
        <p>Choose Edit map in the profile library, create a custom profile, or start with a template.</p>
        <p>Check channel functions and safe values against the fixture’s DMX chart before physical output.</p>
      </section>}
    </div>

    <div className="inventory-sections">
      <Panel id="fixtures-groups" kicker="02 / REUSABLE IDENTITIES" title="Groups" help="Reusable groups targeted by your moods, such as Front, Back or Floor. Moods set colour and intensity per group."
        summary={config.groups.map((group) => group.name).join(', ') || 'No groups'}>
        <div className="group-list">
          {config.groups.map((group) => <div className="group-row" key={group.id}>
            <span className="group-mark" /><input aria-label={`Group name ${group.name}`} value={groupDrafts[group.id] ?? group.name} onChange={(event) => setGroupDrafts({ ...groupDrafts, [group.id]: event.target.value })} />
            <button className="text-button" onClick={() => applyGroupName(group)}>Apply</button>
            <button className="icon-button danger-text" aria-label={`Delete ${group.name}`} onClick={() => deleteGroup(group)}>x</button>
          </div>)}
          {config.groups.length === 0 && <div className="empty-state">Create a group to assign fixtures.</div>}
        </div>
        <form className="inline-form" onSubmit={addGroup}><input aria-label="New group name" placeholder="e.g. Front" value={groupName} onChange={(event) => setGroupName(event.target.value)} /><button className="button small" type="submit">Add group</button></form>
      </Panel>

      <div className="fixture-workspace">
      <Panel id="fixtures-loadout" className="fixture-library" kicker="03 / RIG PATCH" title="Loadouts & patch" help="A loadout is the fixtures patched for one venue or rig. Addresses run from 1 to 512; overlapping addresses are rejected. Duplicate a loadout to adapt it for another stage."
        summary={currentLoadout ? `${currentLoadout.name} - ${currentLoadout.fixtures.length} fixtures` : 'No loadout'}>
        <p className="inventory-guidance"><strong>Selecting another loadout changes the active patch immediately.</strong> Creating or duplicating a loadout also makes it active. Make this choice with USB disabled and check the intended rig before output.</p>
        <div className="loadout-picker">
          <label className="field">Active loadout
            <select aria-label="Active loadout" value={currentLoadout?.id ?? ''} onChange={(event) => changeLoadout(event.target.value)}>
              <option value="">Select a loadout</option>{config.loadouts.map((loadout) => <option key={loadout.id} value={loadout.id}>{loadout.name}</option>)}
            </select>
          </label>
          <div className="button-row">
            <button className="button small" disabled={!currentLoadout} onClick={duplicateLoadout}>Duplicate</button>
            <button className="button small danger-button" disabled={!currentLoadout} onClick={deleteLoadout}>Delete</button>
          </div>
        </div>
        <form className="inline-form" onSubmit={addLoadout}><input aria-label="New loadout name" placeholder="New loadout name" value={newLoadoutName} onChange={(event) => setNewLoadoutName(event.target.value)} /><button className="button small" type="submit">Create</button></form>
        {currentLoadout && <>
          <div className="loadout-name"><span>Active patch: {currentLoadout.name}</span><span>{currentLoadout.fixtures.length} fixtures</span></div>
          <div className="fixture-table-wrap"><table className="fixture-table"><thead><tr><th>FIXTURE</th><th>PROFILE</th><th>ADDRESS</th><th>GROUP</th><th /></tr></thead>
            <tbody>{currentLoadout.fixtures.map((fixture) => {
              const profile = config.profiles.find((item) => item.id === fixture.profileId)
              const group = config.groups.find((item) => item.id === fixture.groupId)
              return <tr key={fixture.id} className={fixtureDraft?.id === fixture.id ? 'fixture-row-editing' : ''}><td>{fixture.name}{fixtureDraft?.id === fixture.id && <span className="fixture-editing-state"> / EDITING</span>}</td><td>{profile?.name ?? 'Missing profile'}</td><td>{fixture.startAddress}{profile ? `-${fixture.startAddress + profile.footprint - 1}` : ''}</td><td>{group?.name ?? 'Missing group'}</td><td><button className="text-button" aria-label={`Edit fixture ${fixture.name}`} onClick={() => setFixtureDraft({ ...fixture })}>Edit</button><button className="text-button danger-text" aria-label={`Remove fixture ${fixture.name}`} onClick={() => removeFixture(fixture)}>Remove</button></td></tr>
            })}</tbody></table>
            {currentLoadout.fixtures.length === 0 && <div className="empty-state">This loadout has no fixtures.</div>}
          </div>
          <p className="inventory-guidance">To patch a fixture, first create a profile and a group. The new fixture starts with the first available profile and group and address 1; review all three before applying.</p>
          <button className="button secondary add-fixture" onClick={() => setFixtureDraft({ id: makeId(), name: '', profileId: config.profiles[0]?.id ?? '', startAddress: 1, groupId: config.groups[0]?.id ?? '' })}>+ Add fixture</button>
        </>}
        {!currentLoadout && config.loadouts.length === 0 && <div className="empty-state">Create your first loadout above.</div>}
      </Panel>
          {currentLoadout && fixtureDraft ? <form className="panel fixture-patch-editor" aria-label="Fixture patch editor" onSubmit={saveFixture}>
            <div className="editor-title"><div><div className="section-kicker">PATCH FIXTURE</div><h3>{currentLoadout.fixtures.some((item) => item.id === fixtureDraft.id) ? 'Edit fixture' : 'Add fixture'}</h3></div><button type="button" className="text-button" onClick={() => setFixtureDraft(null)}>Cancel</button></div>
            <div className="form-grid two">
              {input('Fixture name', fixtureDraft.name, (name) => setFixtureDraft({ ...fixtureDraft, name }))}
              <label className="field">Profile<select value={fixtureDraft.profileId} onChange={(event) => {
                const profileId = event.target.value
                const profile = config.profiles.find((item) => item.id === profileId)
                setFixtureDraft({
                  ...fixtureDraft, profileId,
                  movementLimits: profile && hasMovement(profile) ? fixtureDraft.movementLimits ?? defaultMovementLimits() : undefined,
                })
              }}><option value="">Choose profile</option>{config.profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name} ({profile.footprint}ch)</option>)}</select></label>
              {input('Start address', fixtureDraft.startAddress, (raw) => setFixtureDraft({ ...fixtureDraft, startAddress: Number(raw) }), { type: 'number', min: 1, max: 512 })}
              <label className="field">Group<select value={fixtureDraft.groupId} onChange={(event) => setFixtureDraft({ ...fixtureDraft, groupId: event.target.value })}><option value="">Choose group</option>{config.groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}</select></label>
            </div>
            <p className="inventory-guidance">
              Selected: {fixtureProfile?.name ?? 'no profile'} · {config.groups.find((group) => group.id === fixtureDraft.groupId)?.name ?? 'no group'} · DMX {fixtureDraft.startAddress}{fixtureProfile ? `–${fixtureDraft.startAddress + fixtureProfile.footprint - 1}` : ' (choose a profile for range)'}.
              {' '}Confirm the real fixture’s address and mode. Overlaps and ranges outside 1–512 are rejected on apply.
            </p>
            {hasMovement(fixtureProfile) && <>
              <div className="template-warning">Set a restricted pan/tilt working area for this fixture before enabling physical output. These defaults are only a starting point; verify the stage, mounting orientation, and clearances in person.</div>
              <div className="form-grid two">
                {input('Pan safe minimum (%)', Math.round(fixtureLimits.panMin * 100), (raw) => updateFixtureLimits({ panMin: Number(raw) / 100 }), { type: 'number', min: 0, max: 100 })}
                {input('Pan safe maximum (%)', Math.round(fixtureLimits.panMax * 100), (raw) => updateFixtureLimits({ panMax: Number(raw) / 100 }), { type: 'number', min: 0, max: 100 })}
                {input('Tilt safe minimum (%)', Math.round(fixtureLimits.tiltMin * 100), (raw) => updateFixtureLimits({ tiltMin: Number(raw) / 100 }), { type: 'number', min: 0, max: 100 })}
                {input('Tilt safe maximum (%)', Math.round(fixtureLimits.tiltMax * 100), (raw) => updateFixtureLimits({ tiltMax: Number(raw) / 100 }), { type: 'number', min: 0, max: 100 })}
              </div>
            </>}
            <div className="editor-footer"><button className="button primary" type="submit">Apply fixture</button><span>Address conflicts and invalid references are rejected.</span></div>
          </form> : <section className="panel fixture-patch-editor fixture-editor-empty" aria-label="Fixture patch editor">
            <div className="section-kicker">PATCH FIXTURE</div>
            <h2>Fixture setup</h2>
            <p>Create or select a loadout, then add a fixture or edit one in its patch.</p>
            <p>Review its profile, group, address and movement limits before applying.</p>
          </section>}
      </div>
    </div>
    <Panel id="fixtures-commissioning" kicker="04 / HANDOFF" title="Commissioning & backup" summary="Manual checklist">
      <p className="inventory-guidance">Manual checklist only: this does not certify the rig or test a fixture. Complete it with a technician and an independent physical stop available.</p>
      <ol className="inventory-checklist">
        <li>Compare each actual fixture’s DMX mode, channel map, fixed and blackout values with its DMX chart.</li>
        <li>Check each fixture’s physical address against the active patch; review movement limits, mounting and clearances.</li>
        <li>Configure output separately under Output &amp; backup. Follow the commissioning guide and test the actual rig with a physical stop available.</li>
        <li>Export a backup from Output after saving. Backups exclude machine-local output settings; restoring returns to simulation and the interface and port must be configured again.</li>
      </ol>
    </Panel>
  </div>
}

function Backup({ saveState, moodDraftDirty, onImported, onNotice, onConnection }: { saveState: string; moodDraftDirty: boolean; onImported: (config: Config) => void; onNotice: (message: string) => void; onConnection: (connected: boolean) => void }) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (saveState !== 'saved') { onNotice('Wait for pending changes to save before importing a backup.'); return }
    let parsed: unknown
    try { parsed = JSON.parse(await file.text()) }
    catch { onNotice('That file is not valid JSON. Your current configuration was not changed.'); return }
    const errors = validateConfig(parsed)
    if (errors.length) { onNotice(`Backup not imported: ${errors[0]}`); return }
    if (!window.confirm(`Replace the saved configuration with this backup?${moodDraftDirty ? ' The unapplied mood draft will also be lost.' : ''} This cannot be undone.`)) return
    setBusy(true)
    try {
      const canonical = await request<Config>('/api/config/import', { method: 'POST', body: JSON.stringify(parsed) })
      onConnection(true)
      const serverErrors = validateConfig(canonical)
      if (serverErrors.length) throw new Error(`Server returned invalid configuration: ${serverErrors[0]}`)
      onImported(canonical)
      onNotice('Backup imported and saved.')
    } catch (error) {
      if (error instanceof ApiError && error.status === 0) onConnection(false)
      onNotice(error instanceof Error ? error.message : 'Import failed.')
    }
    finally { setBusy(false) }
  }
  return <section className="panel backup-panel">
    <div className="backup-copy"><div className="section-kicker">BACKUP & RESTORE</div><h2>Configuration backup</h2><p>Export downloads the server's saved configuration. Import validates the complete file before replacing it.</p></div>
    <div className="backup-actions"><button className="button secondary" onClick={() => { window.location.href = '/api/config/export' }}>Download JSON</button>
      <button className="button" disabled={busy || saveState !== 'saved'} onClick={() => fileRef.current?.click()}>{busy ? 'Importing...' : 'Import backup'}</button>
      <input ref={fileRef} className="sr-only" type="file" accept="application/json,.json" onChange={(event) => void importFile(event)} />
    </div>
  </section>
}
