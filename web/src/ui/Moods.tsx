import { useEffect, useRef, useState } from 'react'
import { defaultPilotWheels, hasMovement, hasPilotWheels, makeEffect, makeId, makeMood, makeMoodGroup, makeMovement, maxHueVariance, moodMatchesLoadout, randomBrightColor, removeMood, tapBPM, validateConfig, type Config, type Mood, type MoodGroup, type PilotWheels, type RuntimeState } from '../model'
import { MoodSlider } from './MoodSlider'
import { Heading, Help, Panel } from './Panel'
import { EffectButton } from './EffectButton'
import { EffectPreview } from './EffectPreview'
import './mood-design.css'

export type SimulationCommand =
  | { action: 'select'; moodId: string }
  | { action: 'play'; moodId: string }
  | { action: 'clear-base' }
  | { action: 'effect'; moodId: string }
  | { action: 'stop-effect'; moodId?: string }
  | { action: 'blackout'; enabled: boolean }
  | { action: 'master'; value: number }

type Props = {
  visible: boolean
  config: Config
  runtime: RuntimeState | null
  ready: boolean
  busy: boolean
  onUpdate: (config: Config) => void
  onCommand: (command: SimulationCommand) => Promise<void>
  onNotice: (message: string) => void
  onDirtyChange: (dirty: boolean) => void
}

export function Moods({ config, runtime, ready, busy, onUpdate, onCommand, onNotice, onDirtyChange, visible }: Props) {
  const [draft, setDraft] = useState<Mood | null>(null)
  const [error, setError] = useState('')
  const [tempoInput, setTempoInput] = useState(String(config.bpm))
  const [tempoDirty, setTempoDirty] = useState(false)
  const [tagsInput, setTagsInput] = useState('')
  const [search, setSearch] = useState('')
  const [tagFilter, setTagFilter] = useState('')
  const [loadoutFilter, setLoadoutFilter] = useState('')
  const [pictures, setPictures] = useState<string[]>([])
  const [pictureError, setPictureError] = useState('')
  const [uploading, setUploading] = useState(false)
  const [videos, setVideos] = useState<string[]>([])
  const [videoError, setVideoError] = useState('')
  const [uploadingVideo, setUploadingVideo] = useState(false)
  const taps = useRef<number[]>([])
  const draftBaseline = useRef<{ mood: string; tags: string } | null>(null)
  const moods = config.moods ?? []
  const tags = [...new Set(moods.flatMap((mood) => mood.tags ?? []))].sort((a, b) => a.localeCompare(b))
  const filteredMoods = moods.filter((mood) => {
    const query = search.trim().toLowerCase()
    return (!query || `${mood.name} ${(mood.tags ?? []).join(' ')}`.toLowerCase().includes(query)) &&
      (!tagFilter || mood.tags?.includes(tagFilter)) && (!loadoutFilter || moodMatchesLoadout(mood, loadoutFilter))
  })
  const active = moods.find((mood) => mood.id === runtime?.activeMoodId)
  const activeBase = moods.find((mood) => mood.id === runtime?.activeBaseMoodId)
  const baseDraft = draft?.type === 'base'
  const effectDraft = draft?.type === 'effect'
  const fixedDraft = baseDraft || effectDraft
  const activeEffect = moods.find((mood) => mood.id === runtime?.activeEffectId)
  const hardware = runtime?.outputEnabled === true
  const outputWarning = !runtime || runtime.output.state === 'fault'
  const loadout = config.loadouts.find((item) => item.id === config.activeLoadoutId)
  const movingGroups = new Set(loadout?.fixtures.filter((fixture) => hasMovement(config.profiles.find((profile) => profile.id === fixture.profileId))).map((fixture) => fixture.groupId) ?? [])
  const wheelGroups = new Set(loadout?.fixtures.filter((fixture) => hasPilotWheels(config.profiles.find((profile) => profile.id === fixture.profileId))).map((fixture) => fixture.groupId) ?? [])
  const unpatchedGroups = active?.groups.filter((group) => !loadout?.fixtures.some((fixture) => fixture.groupId === group.groupId))
  const dirty = !!draft && (!draftBaseline.current || JSON.stringify(draft) !== draftBaseline.current.mood || tagsInput !== draftBaseline.current.tags)
  useEffect(() => { onDirtyChange(dirty) }, [dirty, onDirtyChange])
  useEffect(() => {
    if (!visible || draft?.visualisation !== 'image') return
    const abort = new AbortController()
    fetch('/api/visualisation/images', { signal: abort.signal }).then(async (response) => {
      if (!response.ok) throw new Error('Could not load pictures.')
      const result = await response.json() as { images: string[] }
      setPictures(result.images)
      setPictureError('')
    }).catch(() => { if (!abort.signal.aborted) setPictureError('Could not load pictures.') })
    return () => abort.abort()
  }, [visible, draft?.visualisation])
  useEffect(() => {
    if (!visible || draft?.visualisation !== 'video') return
    const abort = new AbortController()
    fetch('/api/visualisation/videos', { signal: abort.signal }).then(async (response) => {
      if (!response.ok) throw new Error('Could not load videos.')
      const result = await response.json() as { videos: string[] }
      setVideos(result.videos)
      setVideoError('')
    }).catch(() => { if (!abort.signal.aborted) setVideoError('Could not load videos.') })
    return () => abort.abort()
  }, [visible, draft?.visualisation])
  useEffect(() => {
    if (!tempoDirty) setTempoInput(String(config.bpm))
  }, [config.bpm, tempoDirty])
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  const discardDraft = () => !dirty || window.confirm('Discard the unapplied mood draft? Your changes will be lost.')
  const openDraft = (mood: Mood, existing = false) => {
    if (!discardDraft()) return
    const tags = (mood.tags ?? []).join(', ')
    draftBaseline.current = existing ? { mood: JSON.stringify(mood), tags } : null
    setTagsInput(tags)
    setDraft(mood)
    setError('')
  }
  const cancelDraft = () => {
    if (!discardDraft()) return
    setDraft(null)
    setError('')
  }
  const apply = () => {
    if (!draft) return
    const tags = tagsInput.split(',').map((tag) => tag.trim()).filter(Boolean)
    const edited = { ...draft, tags }
    const next = {
      ...config,
      moods: moods.some((mood) => mood.id === edited.id)
        ? moods.map((mood) => mood.id === edited.id ? edited : mood) : [...moods, edited],
    }
    if ((edited.type === 'base' || edited.type === 'effect') &&
      (next.show?.pauseMoodId === edited.id || next.savedShows?.some((show) => show.pauseMoodId === edited.id))) {
      if (!window.confirm('This mood is assigned to Pause in one or more shows. Changing its type will clear those Pause assignments. Continue?')) return
      if (next.show?.pauseMoodId === edited.id) next.show = { ...next.show, pauseMoodId: '' }
      if (next.savedShows) next.savedShows = next.savedShows.map((show) => show.pauseMoodId === edited.id ? { ...show, pauseMoodId: '' } : show)
    }
    const errors = validateConfig(next)
    if (errors.length) { setError(errors[0]); return }
    onUpdate(next)
    setDraft(null)
    setError('')
  }
  const editGroup = (groupId: string, patch: Partial<MoodGroup>) => {
    if (draft) setDraft({ ...draft, groups: draft.groups.map((group) => group.groupId === groupId ? { ...group, ...patch } : group) })
  }
  const tap = () => {
    const result = tapBPM(taps.current, performance.now())
    taps.current = result.taps
    if (result.bpm !== undefined) {
      setTempoInput(String(result.bpm))
      setTempoDirty(false)
      onUpdate({ ...config, bpm: result.bpm })
    }
    else onNotice('Tap again to set the global tempo.')
  }
  const uploadPicture = async (file: File, moodID: string) => {
    setUploading(true)
    setPictureError('')
    try {
      const response = await fetch('/api/visualisation/images', { method: 'POST', body: file })
      const result = await response.json() as { id?: string; error?: string }
      if (!response.ok || !result.id) throw new Error(result.error ?? 'Could not upload picture.')
      const id = result.id
      setPictures((current) => [...new Set([...current, id])])
      setDraft((current) => current?.id === moodID ? { ...current, visualisationImage: id } : current)
    } catch (error) {
      setPictureError(error instanceof Error ? error.message : 'Could not upload picture.')
    } finally { setUploading(false) }
  }
  const uploadVideo = async (file: File, moodID: string) => {
    setUploadingVideo(true)
    setVideoError('')
    try {
      const response = await fetch('/api/visualisation/videos', { method: 'POST', body: file })
      const result = await response.json() as { id?: string; error?: string }
      if (!response.ok || !result.id) throw new Error(result.error ?? 'Could not upload video.')
      const id = result.id
      setVideos((current) => [...new Set([...current, id])])
      setDraft((current) => current?.id === moodID ? { ...current, visualisationVideo: id } : current)
    } catch (error) {
      setVideoError(error instanceof Error ? error.message : 'Could not upload video.')
    } finally { setUploadingVideo(false) }
  }

  return <div className="moods-page moods-page-editing">
    <Heading page kicker="DESIGN WORKSPACE" title="Mood library & design" help={<p>Keep front lights steady while other groups glide through a palette. {!runtime ? 'Output state is unknown; real fixtures may still be lit.' : hardware ? 'Controls now affect real fixtures through USB.' : 'USB is disabled; mood controls affect software only.'}</p>}
      action={<div className="button-row">
        <button className="button" onClick={() => openDraft(makeMood(config.groups, true))}>Starter mood</button>
        <button className="button primary" onClick={() => openDraft(makeMood(config.groups))}>New mood</button>
        <button className="button" onClick={() => openDraft(makeEffect(config.groups))}>New effect</button>
      </div>} />

    <Panel id="moods-list" className="mood-library" kicker="LIBRARY" title="Your moods" summary={`${moods.length} mood${moods.length === 1 ? '' : 's'}`}
      help="Choose one static Base and one Atmosphere. One temporary Effect can override selected groups, then return to the still-running moods underneath. Effects never release blackout. Held effects stop after 30 seconds if a release is lost.">
      <p className={`mood-output-notice ${outputWarning ? 'is-warning' : ''}`} role="status">{!runtime ? 'Output state unknown. Lights may still be on; library controls are not an isolated preview.' : runtime.output.state === 'fault' ? 'Output fault. Lights may still be on; use the physical backup and contact the technician. Library controls are not an isolated preview.' : hardware ? 'Live USB control: selecting a mood or running an effect can affect real lights. Selecting a mood here does not release blackout.' : 'Simulation control: USB output is disabled. Selecting a mood changes the running simulation, not an isolated draft preview.'}</p>
      <div className="form-grid three mood-filters">
        <label className="field">Search moods<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name or tag" /></label>
        <label className="field">Tag<select value={tagFilter} onChange={(event) => setTagFilter(event.target.value)}><option value="">All tags</option>{tags.map((tag) => <option key={tag} value={tag}>{tag}</option>)}</select></label>
        <label className="field">Loadout<select value={loadoutFilter} onChange={(event) => setLoadoutFilter(event.target.value)}><option value="">All loadouts</option>{config.loadouts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      </div>
      <div className="profile-grid mood-library-list">
        {moods.length === 0 && <p className="empty-state">No moods yet. Create a starter mood after defining fixture groups.</p>}
        {moods.length > 0 && filteredMoods.length === 0 && <p className="empty-state">No moods match these filters.</p>}
        {filteredMoods.map((mood) => <article className={`profile-card mood-library-card ${draft?.id === mood.id ? 'is-editing' : ''}`} key={mood.id}>
          <div className="card-title-row"><h3>{mood.name}</h3><span className="profile-tag">{mood.type === 'base' ? 'BASE' : mood.type === 'effect' ? 'EFFECT' : 'ATMOSPHERE'}</span></div>
          {(active?.id === mood.id || activeBase?.id === mood.id || activeEffect?.id === mood.id || draft?.id === mood.id) && <p className="mood-card-state">{draft?.id === mood.id ? 'EDITING' : ''}{draft?.id === mood.id && (active?.id === mood.id || activeBase?.id === mood.id || activeEffect?.id === mood.id) ? ' / ' : ''}{active?.id === mood.id || activeBase?.id === mood.id || activeEffect?.id === mood.id ? 'SELECTED FOR OUTPUT' : ''}</p>}
          <p className="subtle">{mood.type === 'effect' ? `${mood.effect?.pattern} / ${mood.effect?.activation}` : mood.type === 'base' ? 'Static lighting' : `Every ${mood.beatsPerChange} beats`} | {mood.crossfadeSeconds}s {mood.type === 'effect' ? 'release' : 'crossfade'} | {mood.groups.length} groups</p>
          {(mood.tags?.length || mood.loadoutIds?.length) ? <p className="subtle">{mood.tags?.join(', ')}{mood.tags?.length && mood.loadoutIds?.length ? ' | ' : ''}{mood.loadoutIds?.map((id) => config.loadouts.find((item) => item.id === id)?.name).filter(Boolean).join(', ')}</p> : null}
          <div className="palette-swatches" aria-label={`${mood.name} palette`}>{mood.groups.flatMap((group) => group.palette.map((color, i) => <span key={`${group.groupId}-${i}`} style={{ backgroundColor: color }} title={color} />))}</div>
          <div className="button-row">
            {mood.type === 'effect'
              ? <EffectButton mood={mood} active={activeEffect?.id === mood.id} available={ready && !!runtime && !runtime.blackout && runtime.output.state !== 'fault'} busy={busy} onCommand={onCommand} className="button small secondary" />
              : <button className="button small secondary" disabled={!ready || busy} onClick={() => void onCommand({ action: 'select', moodId: mood.id })}>Select {mood.name}</button>}
            <button className="text-button" onClick={() => openDraft(structuredClone(mood), true)} aria-label={`Edit ${mood.name}`}>Edit</button>
            {mood.type === 'effect' && <button className="text-button" onClick={() => openDraft(structuredClone(mood), true)} aria-label={`Preview ${mood.name}`}>Isolated preview</button>}
            <button className="text-button" onClick={() => openDraft({ ...structuredClone(mood), id: makeId(), name: `${mood.name} copy` })} aria-label={`Duplicate ${mood.name}`}>Duplicate</button>
            <button className="text-button danger-text" onClick={() => {
              if (!window.confirm(`Delete mood "${mood.name}"? This clears its assignments in all shows. Deleting a selected Base or Atmosphere blacks out the generated output.`)) return
              if (draft?.id === mood.id && !discardDraft()) return
              onUpdate(removeMood(config, mood.id))
              if (draft?.id === mood.id) setDraft(null)
            }} aria-label={`Delete mood ${mood.name}`}>Delete</button>
          </div>
        </article>)}
      </div>
    </Panel>

    {draft ? <section className="panel mood-editor" aria-label="Mood editor">
      <div className="editor-title"><div><div className="section-kicker">MOOD EDITOR / UNAPPLIED DRAFT</div><h2>{draft.name || 'Untitled mood'}</h2></div><button className="text-button" onClick={cancelDraft}>Cancel mood edits</button></div>
      <p className="subtle" role="status">{dirty ? 'Unapplied changes' : 'No unapplied changes'} · Editing does not change the running output.</p>
      <details className="mood-organization">
        <summary>Tags &amp; loadout associations</summary>
        <label className="field">Tags (comma separated)<input value={tagsInput} onChange={(event) => setTagsInput(event.target.value)} placeholder="e.g. Sunday, youth, concert" /></label>
        <fieldset><legend>Relevant loadouts</legend><p className="subtle">Select any number. None means this mood is available for all loadouts; associations are organizational, not playback restrictions.</p>
          {config.loadouts.map((item) => <label className="check-label" key={item.id}><input type="checkbox" checked={(draft.loadoutIds ?? []).includes(item.id)} onChange={(event) => setDraft({
            ...draft, loadoutIds: event.target.checked ? [...(draft.loadoutIds ?? []), item.id] : (draft.loadoutIds ?? []).filter((id) => id !== item.id),
          })} /> {item.name}</label>)}
          {config.loadouts.length === 0 && <p className="subtle">Create loadouts in Inventory to associate them here.</p>}
        </fieldset>
      </details>
      <div className="form-grid two">
        <label className="field">Mood name<input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
        <label className="field">Visualisation<select value={draft.visualisation ?? ''} onChange={(event) => {
          const value = event.target.value as Mood['visualisation'] | ''
          const { visualisation: _previous, ...rest } = draft
          setDraft(value ? { ...rest, visualisation: value } : rest)
        }}>
          <option value="">{effectDraft ? 'Inherit from mood' : 'Default: liquid oil'}</option>
          <option value="flow">Liquid oil</option><option value="aurora">Aurora ribbons</option><option value="constellation">Constellation</option>
          <option value="ripples">Tempo ripples</option><option value="kaleidoscope">Kaleidoscope</option><option value="waves">Waves</option><option value="background">Soft colours</option><option value="blank">Blank</option><option value="image">Picture</option><option value="video">Video loop</option>
        </select></label>
        {draft.visualisation === 'image' && <div className="field">
          <label>Upload picture<input type="file" accept="image/png,image/jpeg" disabled={uploading} onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void uploadPicture(file, draft.id)
            event.target.value = ''
          }} /></label>
          <span className="subtle">PNG or JPEG, up to 8 MB and 8 megapixels. Pictures are stored separately from configuration backups.</span>
          {pictureError && <span role="alert">{pictureError}</span>}
          {draft.visualisationImage && !pictures.includes(draft.visualisationImage) && <span role="alert">Selected picture is unavailable on this host.</span>}
          <div className="projection-picture-list" aria-label="Uploaded pictures">
            {pictures.map((id) => <button type="button" className={`projection-picture ${draft.visualisationImage === id ? 'is-selected' : ''}`} key={id}
              onClick={() => setDraft({ ...draft, visualisationImage: id })} aria-label={`Select picture ${id.slice(0, 8)}`} aria-pressed={draft.visualisationImage === id}>
              <img src={`/api/visualisation/images/${id}`} alt="" /><span>{id.slice(0, 8)}</span>
            </button>)}
          </div>
        </div>}
        {draft.visualisation === 'video' && <div className="field">
          <label>Upload video<input type="file" accept="video/mp4,.mp4" disabled={uploadingVideo} onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void uploadVideo(file, draft.id)
            event.target.value = ''
          }} /></label>
          <span className="subtle">MP4 with H.264 video, up to 100 MiB. Playback loops without sound. Videos are stored separately from configuration backups.</span>
          {videoError && <span role="alert">{videoError}</span>}
          {draft.visualisationVideo && !videos.includes(draft.visualisationVideo) && <span role="alert">Selected video is unavailable on this host.</span>}
          <div className="projection-picture-list" aria-label="Uploaded videos">
            {videos.map((id) => <button type="button" className={`projection-picture ${draft.visualisationVideo === id ? 'is-selected' : ''}`} key={id}
              onClick={() => setDraft({ ...draft, visualisationVideo: id })} aria-label={`Select video ${id.slice(0, 8)}`} aria-pressed={draft.visualisationVideo === id}>
              <video src={`/api/visualisation/videos/${id}`} muted playsInline preload="metadata" /><span>{id.slice(0, 8)}</span>
            </button>)}
          </div>
        </div>}
        <label className="field">Mood type<select value={draft.type ?? 'atmosphere'} onChange={(event) => {
          const type = event.target.value as Mood['type']
          const fixed = type === 'base' || type === 'effect'
          if (fixed && draft.groups.some((group) => group.colorMode !== 'static' || group.palette.length !== 1 || group.intensityMin !== group.intensityMax || group.movement) &&
            !window.confirm('Use static group targets and remove any movement? Each group will keep its first colour and minimum intensity as a fixed level.')) return
          const { effect, ...rest } = draft
          const nextEffect = type === 'effect' ? effect ?? makeEffect([]).effect : undefined
          if (type === 'effect' && !nextEffect?.overrideColour && draft.groups.some((group) => group.wheels) &&
            !window.confirm('An intensity-only Effect cannot override wheels. Remove these wheel settings?')) return
          setDraft({ ...rest, type, ...(type === 'effect' ? { effect: effect ?? makeEffect([]).effect } : {}), hueVariance: fixed ? 0 : draft.hueVariance, groups: fixed ? draft.groups.map((group) => {
            const { movement: _movement, ...restGroup } = group
            const { wheels, ...withoutWheels } = restGroup
            return { ...withoutWheels, ...(type !== 'effect' || nextEffect?.overrideColour ? { wheels } : {}), colorMode: 'static', palette: group.palette.slice(0, 1), intensityMax: group.intensityMin }
          }) : draft.groups })
        }}><option value="atmosphere">Atmosphere</option><option value="base">Base (static fallback)</option><option value="effect">Effect (temporary overlay)</option></select></label>
        {effectDraft && draft.effect && <>
          <label className="field">Effect pattern<select value={draft.effect.pattern} onChange={(event) => setDraft({ ...draft, effect: { ...draft.effect!, pattern: event.target.value as NonNullable<Mood['effect']>['pattern'] } })}><option value="swell">Swell</option><option value="accent">Accent</option><option value="solo">Solo highlight</option><option value="pulse">Gentle pulse</option></select></label>
          <label className="field">Activation<select value={draft.effect.activation} onChange={(event) => setDraft({ ...draft, effect: { ...draft.effect!, activation: event.target.value as NonNullable<Mood['effect']>['activation'] } })}><option value="timed">Timed one-shot</option><option value="hold">Hold (30s safety limit)</option><option value="toggle">Toggle on/off</option></select></label>
          <label className="field">{draft.effect.activation === 'timed' ? 'Duration (beats)' : 'Envelope length (beats)'}<input type="number" min="0.25" max="128" step="0.25" value={draft.effect.durationBeats} onChange={(event) => setDraft({ ...draft, effect: { ...draft.effect!, durationBeats: Number(event.target.value) } })} /></label>
          {draft.effect.pattern === 'pulse' && <label className="field">Pulse cycle (beats)<input type="number" min="0.25" max="128" step="0.25" value={draft.beatsPerChange} onChange={(event) => setDraft({ ...draft, beatsPerChange: Number(event.target.value) })} /></label>}
          <label className="check-label"><input type="checkbox" checked={draft.effect.overrideColour} onChange={(event) => {
            const checked = event.target.checked
            if (!checked && draft.groups.some((group) => group.wheels) && !window.confirm('Remove this Effect’s wheel overrides?')) return
            setDraft({ ...draft, effect: { ...draft.effect!, overrideColour: checked }, groups: checked ? draft.groups : draft.groups.map(({ wheels: _wheels, ...group }) => group) })
          }} /> Override colour and UV (otherwise intensity only)</label>
        </>}
        {!fixedDraft && <label className="field">Change every (beats)<input type="number" min="0.25" max="128" step="0.25" value={draft.beatsPerChange} onChange={(event) => setDraft({ ...draft, beatsPerChange: Number(event.target.value) })} /></label>}
        {!fixedDraft && <MoodSlider label="Smoothness" value={draft.smoothness} min={0.05} max={1} step={0.05} endpoints={['Glide then hold', 'Continuous glide']} help="Controls how much of each change interval is spent gliding to the next colour and intensity target. At 1, the glide lasts the whole interval. Lower values reach the target sooner, then hold. This does not change the interval's tempo." onChange={(smoothness) => setDraft({ ...draft, smoothness })} />}
        {!fixedDraft && <MoodSlider label="Hue variance" value={draft.hueVariance ?? 0} min={0} max={maxHueVariance * 100} step={1} scale={100} unit="%" endpoints={['Exact colours', 'Wider shades']} help="Adds variety to groups using palette drift. Each new colour target shifts its hue randomly by up to this share of the colour wheel in either direction (15% is about 54 degrees). Saturation and brightness stay the same. Static groups are unaffected. 0% uses the palette colours exactly." onChange={(hueVariance) => setDraft({ ...draft, hueVariance: Math.min(maxHueVariance, Math.max(0, hueVariance)) })} />}
        <MoodSlider label={effectDraft ? 'Stop release' : 'Crossfade'} value={draft.crossfadeSeconds} min={0} max={30} step={0.5} unit="s" help={effectDraft ? 'Fade back to the running Base and Atmosphere when stopped manually. Timed effects have their own shaped ending; blackout cancels immediately.' : 'How many seconds it takes to transition into this mood, including when restoring it from blackout. Zero switches immediately. Blackout itself is always immediate.'} onChange={(crossfadeSeconds) => setDraft({ ...draft, crossfadeSeconds })} />
      </div>
      <Help topic={effectDraft ? 'About Effects' : baseDraft ? 'About Base lighting' : 'About this mood'}>{effectDraft ? 'Effects blend toward each included group target, then reveal the still-running Base and Atmosphere. Intensity-only preserves current colour and UV proportions; it cannot add colour to a dark RGB light. Enable colour override to light an otherwise dark group. Swell rises and falls; Accent attacks quickly and fades; Solo sustains a highlight; Pulse smoothly repeats. Held Swell rises and sustains until release. Only one effect runs at once; a new one replaces it. Timed durations follow BPM. Holds stop after 30 seconds even if the browser disconnects.' : baseDraft ? 'Base lighting is static. Include only the groups you want as fallback; an Atmosphere explicitly including a group overrides it, even at 0% intensity.' : 'Smoothness 1 glides for the whole interval. Equal intensity bounds keep brightness fixed. Exclude groups such as Front to preserve their Base lighting.'} UV defaults to off.</Help>
      {movingGroups.size > 0 && !fixedDraft && <Help topic="About pan/tilt movement">Movement is an Atmosphere property, separate from colour and intensity. The fixture's safe window is configured in Inventory; center and width/height stay inside that window. Random waypoints ease between targets over the selected beat interval. Switching to a group/mood without movement holds its last position, and blackout freezes the head.</Help>}
      <h3>Group settings</h3>
      <p className="subtle">Include the groups this mood should control, then configure each included group.</p>
      {config.groups.length === 0 && <p className="empty-state">Define groups in Inventory first.</p>}
      {config.groups.map((group) => {
        const settings = draft.groups.find((item) => item.groupId === group.id)
        return <fieldset className="mood-group" key={group.id}>
          <legend>{group.name}</legend>
          <label className="check-label"><input type="checkbox" checked={Boolean(settings)} onChange={(event) => setDraft({
            ...draft, groups: event.target.checked ? [...draft.groups, { ...makeMoodGroup(group), ...(fixedDraft ? { intensityMax: 0.8 } : {}) }] : draft.groups.filter((item) => item.groupId !== group.id),
          })} /> Include {group.name}</label>
          {!settings && <p className="subtle">{effectDraft ? 'This effect leaves the group unchanged.' : baseDraft ? 'No Base lighting for this group.' : 'This group uses the selected Base, or stays dark if the Base does not include it.'}</p>}
          {settings && <>
            {settings.wheels && !wheelGroups.has(group.id) && <p className="subtle">Saved Pilot 150 wheel settings are inactive: no compatible fixture is patched in this group in the active loadout.</p>}
            {wheelGroups.has(group.id) && (!effectDraft || draft.effect?.overrideColour) && <details className="movement-editor mood-advanced">
              <summary>Wheels — Pilot 150{settings.wheels ? ' (configured)' : ''}</summary>
              <p className="subtle">Only exact Pilot 150 8-bit template fixtures use these settings. Other fixtures are unchanged. Palette matching is approximate and never selects UV automatically. Changes switch immediately, not by crossfade. Direction 1/2 depends on installation; verify on the fixture. Blackout stops rotation. Effects with colour override replace wheels until the effect ends; intensity-only Effects leave them unchanged.</p>
              <div className="form-grid two">
                <label className="field">Wheel colour<select value={settings.wheels?.color ?? 'white'} onChange={(event) => editGroup(group.id, { wheels: { ...(settings.wheels ?? defaultPilotWheels()), color: event.target.value as PilotWheels['color'] } })}>
                  <option value="white">Open white</option><option value="palette">Follow palette (approximate)</option><option value="red">Red</option><option value="yellow">Yellow</option><option value="light-green">Light green</option><option value="pink">Pink</option><option value="uv">UV</option><option value="cyan">Cyan</option><option value="green">Green</option><option value="blue">Blue</option><option value="orange">Orange</option>
                </select></label>
                <label className="field">Gobo<select value={settings.wheels?.gobo ?? 'open'} onChange={(event) => editGroup(group.id, { wheels: { ...(settings.wheels ?? defaultPilotWheels()), gobo: event.target.value as PilotWheels['gobo'] } })}>
                  <option value="open">Open</option><option value="swirl">Swirl</option><option value="tri-ring">Tri-ring</option><option value="windmill">Windmill</option><option value="multi-circle">Multi-circle</option><option value="stars">Stars</option><option value="ring">Ring</option><option value="three-prong">Three-prong</option>
                </select></label>
                <label className="field">Gobo rotation<select value={settings.wheels?.rotation ?? 'stopped'} onChange={(event) => editGroup(group.id, { wheels: { ...(settings.wheels ?? defaultPilotWheels()), rotation: event.target.value as PilotWheels['rotation'] } })}>
                  <option value="stopped">Stopped</option><option value="direction1">Direction 1</option><option value="direction2">Direction 2</option>
                </select></label>
                <MoodSlider label={`Gobo rotation speed - ${group.name}`} value={settings.wheels?.speed ?? 0} min={0} max={100} step={1} scale={100} unit="%" help="Sets slow to fast within the selected direction. Stopped ignores speed." onChange={(speed) => editGroup(group.id, { wheels: { ...(settings.wheels ?? defaultPilotWheels()), speed } })} />
              </div>
            </details>}
            <div className="form-grid two">
              {!fixedDraft && <label className="field">Colour mode - {group.name}<select value={settings.colorMode} onChange={(event) => editGroup(group.id, { colorMode: event.target.value as MoodGroup['colorMode'] })}><option value="static">Static (first colour)</option><option value="palette">Independent palette drift</option></select></label>}
              {(!effectDraft || draft.effect?.overrideColour) && <label className="field">UV - {group.name} (0-1)<input type="number" min="0" max="1" step="0.01" value={settings.uv} onChange={(event) => editGroup(group.id, { uv: Number(event.target.value) })} /></label>}
              <MoodSlider label={`${effectDraft ? 'Target intensity' : baseDraft ? 'Intensity' : 'Minimum intensity'} - ${group.name}`} value={settings.intensityMin} min={0} max={100} step={1} scale={100} unit="%" help={effectDraft ? 'The effect blends toward this brightness. It can brighten or dim the group, before the master fader.' : baseDraft ? 'Fixed brightness for this group before master brightness. It remains steady unless an Atmosphere overrides this group.' : 'The dimmest target for this group, before master brightness. Each fixture gently varies between minimum and maximum. Set both to the same percentage for steady brightness. Minimum must not exceed maximum.'} onChange={(intensityMin) => editGroup(group.id, fixedDraft ? { intensityMin, intensityMax: intensityMin } : { intensityMin })} />
              {!fixedDraft && <MoodSlider label={`Maximum intensity - ${group.name}`} value={settings.intensityMax} min={0} max={100} step={1} scale={100} unit="%" help="The brightest target for this group, before master brightness. Keep this at or above minimum. Equal minimum and maximum values hold brightness steady; 0% is dark and 100% is full intensity." onChange={(intensityMax) => editGroup(group.id, { intensityMax })} />}
            </div>
            {!fixedDraft && movingGroups.has(group.id) && <details className="movement-editor mood-advanced">
              <summary>Pan/tilt movement{settings.movement ? ' (enabled)' : ' (disabled)'}</summary>
              <label className="check-label"><input type="checkbox" checked={Boolean(settings.movement)} onChange={(event) => editGroup(group.id, { movement: event.target.checked ? makeMovement() : undefined })} /> Enable pan/tilt movement for {group.name}</label>
              {settings.movement && <div className="form-grid two">
              <label className="field">Movement pattern<select value={settings.movement.pattern} onChange={(event) => editGroup(group.id, { movement: { ...settings.movement!, pattern: event.target.value as NonNullable<MoodGroup['movement']>['pattern'] } })}>
                <option value="circle">Circle</option>
                <option value="sweep">Smooth pan sweep</option>
                <option value="horizontal-scan">Horizontal Scan</option>
                <option value="vertical-scan">Vertical Scan</option>
                <option value="horizontal-figure-eight">Horizontal Figure 8</option>
                <option value="horizontal-triple-eight">Horizontal Triple 8</option>
                <option value="vertical-triple-eight">Vertical Triple 8</option>
                <option value="square">Square</option>
                <option value="random">Smooth random waypoints</option>
              </select></label>
              <label className="field">Cycle / waypoint interval (beats)<input type="number" min="1" max="128" step="1" value={settings.movement.periodBeats} onChange={(event) => editGroup(group.id, { movement: { ...settings.movement!, periodBeats: Number(event.target.value) } })} /></label>
              <MoodSlider label={`Pan center - ${group.name}`} value={settings.movement.panCenter} min={0} max={100} step={1} scale={100} unit="%" help="Position within this fixture's configured safe pan window. The movement pattern and amplitude stay inside that window." onChange={(panCenter) => editGroup(group.id, { movement: { ...settings.movement!, panCenter } })} />
              <MoodSlider label={`Tilt center - ${group.name}`} value={settings.movement.tiltCenter} min={0} max={100} step={1} scale={100} unit="%" help="Position within this fixture's configured safe tilt window. The movement pattern and amplitude stay inside that window." onChange={(tiltCenter) => editGroup(group.id, { movement: { ...settings.movement!, tiltCenter } })} />
              <MoodSlider label={`Pan width - ${group.name}`} value={settings.movement.panRange} min={0} max={100} step={5} scale={100} unit="%" help="How much of the fixture's allowed pan window the pattern uses. 0% holds the center; 100% reaches the configured limits." onChange={(panRange) => editGroup(group.id, { movement: { ...settings.movement!, panRange } })} />
              <MoodSlider label={`Tilt height - ${group.name}`} value={settings.movement.tiltRange} min={0} max={100} step={5} scale={100} unit="%" help="How much of the fixture's allowed tilt window the pattern uses. 0% holds the center; 100% reaches the configured limits." onChange={(tiltRange) => editGroup(group.id, { movement: { ...settings.movement!, tiltRange } })} />
              </div>}
            </details>}
            {(!effectDraft || draft.effect?.overrideColour) && <div className="palette-editor">
              {settings.palette.map((color, index) => <div className="palette-stop" key={index}>
                <label className="field">Colour {index + 1} - {group.name}<input type="color" value={color} onChange={(event) => editGroup(group.id, { palette: settings.palette.map((item, i) => i === index ? event.target.value : item) })} /></label>
                <button className="text-button danger-text" disabled={settings.palette.length <= 1} aria-label={`Remove colour ${index + 1} from ${group.name}`} onClick={() => editGroup(group.id, { palette: settings.palette.filter((_, i) => i !== index) })}>Remove</button>
              </div>)}
              {!fixedDraft && <button className="button small" disabled={settings.palette.length >= 32} onClick={() => editGroup(group.id, { palette: [...settings.palette, randomBrightColor()] })} aria-label={`Add colour to ${group.name}`}>Add colour</button>}
            </div>}
          </>}
        </fieldset>
      })}
      {error && <p className="inline-error" role="alert">{error}</p>}
      {effectDraft && visible && <><h3>Isolated effect preview</h3><p className="subtle">This preview does not change live lighting. Other mood controls operate the running output.</p><EffectPreview key={draft.id} config={config} mood={draft} runtime={runtime} /></>}
      <div className="editor-footer"><button className="button primary" onClick={apply}>Apply mood</button><span>Applying stages changes for autosave. Check the global save indicator for saving, saved or failed status.</span></div>
    </section> : <section className="panel mood-editor mood-editor-empty" aria-label="Mood editor">
      <div className="section-kicker">MOOD EDITOR</div>
      <h2>Design a mood</h2>
      <p>Choose Edit in the mood library or create a new mood. Editing does not change the running output.</p>
    </section>}

    <Panel id="moods-simulation" className="simulation-panel" kicker={!runtime ? 'OUTPUT STATE UNKNOWN' : hardware ? 'PHYSICAL USB OUTPUT / NO ART-NET' : 'RUNNING SIMULATION / NO ART-NET'} title={!runtime ? 'Mood output control' : hardware ? 'Live USB mood control' : 'Mood simulation control'}
      help="The server clock keeps advancing between browser visits. Selecting a mood while running crossfades smoothly. Values shown are generated output, not fixture feedback. Movement stays within each fixture's configured pan/tilt limits; blackout holds head position."
      action={<span className="disabled-chip">{!runtime ? 'OUTPUT UNKNOWN' : hardware ? 'USB ENABLED' : 'USB DISABLED'}</span>}
      summary={`${active?.name ?? 'No atmosphere'} / ${activeBase?.name ?? 'No base'}${runtime?.blackout ? ' / blackout' : ''}`}>
      <p className={`mood-output-notice ${outputWarning ? 'is-warning' : ''}`}>{!runtime ? 'Connection or output state unknown. Lights may still be on; use the physical backup and contact the technician.' : runtime.output.state === 'fault' ? 'Output fault. Lights may still be on; use the physical backup and contact the technician.' : hardware ? 'These controls affect physical output; this is not an isolated preview.' : 'These controls change the running software simulation; they do not preview an unapplied draft.'}</p>
      <p>Atmosphere: <strong>{active?.name ?? 'None'}</strong> | Base: <strong>{activeBase?.name ?? 'None'}</strong> | {runtime ? (runtime.blackout ? 'Generated blackout latched' : 'Mood running') : 'Output state unknown; lights may still be running'}</p>
      {activeEffect && <p role="status">Effect: <strong>{activeEffect.name}</strong> <button className="button small" onClick={() => void onCommand({ action: 'stop-effect' })}>Stop effect</button></p>}
      <div className="simulation-controls">
        <button className="button danger-button" disabled={busy} onClick={() => void onCommand({ action: 'blackout', enabled: true })}>{!runtime ? 'Blackout (output unknown)' : hardware ? 'Blackout USB output' : 'Blackout simulation'}</button>
        <button className="button" disabled={!ready || busy || !activeBase} onClick={() => void onCommand({ action: 'clear-base' })}>No base</button>
        <button className="button primary" disabled={!ready || busy || (!active && !activeBase) || !runtime?.blackout} onClick={() => {
          if (hardware && !window.confirm('Release physical USB blackout? This can move heads and light real fixtures. Check master brightness, mover limits, and clear the stage first.')) return
          void onCommand({ action: 'blackout', enabled: false })
        }}>{!runtime ? 'Release blackout' : hardware ? 'Release USB blackout (real lights)' : 'Start / restore simulation'}</button>
        <label className="field">Master brightness<select value={runtime?.master ?? 1} disabled={busy || !ready} onChange={(event) => void onCommand({ action: 'master', value: Number(event.target.value) })}>{[0, 0.1, 0.25, 0.5, 0.75, 1].map((value) => <option key={value} value={value}>{Math.round(value * 100)}%</option>)}</select></label>
        <form className="tempo-form" onSubmit={(event) => {
          event.preventDefault()
          const bpm = Number(tempoInput)
          if (!Number.isFinite(bpm) || bpm < 20 || bpm > 300) { onNotice('BPM must be between 20 and 300.'); return }
          onUpdate({ ...config, bpm })
          setTempoDirty(false)
        }}>
          <label className="field">Global BPM<input type="number" min="20" max="300" step="any" value={tempoInput} onChange={(event) => { setTempoInput(event.target.value); setTempoDirty(true) }} /></label>
          <button className="button" type="submit">Apply tempo</button>
        </form>
        <button className="button" onClick={tap}>Tap tempo</button>
      </div>
      <p className="subtle">{active ? `${active.beatsPerChange} beats at ${config.bpm} BPM = ${(active.beatsPerChange * 60 / config.bpm).toFixed(2)} seconds per change.` : 'Select a saved mood, then explicitly release blackout.'} {!ready && ' Save pending or backend unavailable; previews are not current.'} {hardware && 'Values below are generated output, not fixture feedback.'}</p>
      {!config.activeLoadoutId && <p className="empty-state">Choose an active loadout in Inventory to see generated fixture output.</p>}
      {unpatchedGroups && unpatchedGroups.length > 0 && <p className="subtle">No fixtures in the active loadout for: {unpatchedGroups.map((group) => config.groups.find((item) => item.id === group.groupId)?.name).join(', ')}.</p>}
      <div className="profile-grid">
        {runtime?.fixtures.map((fixture) => <article className="profile-card fixture-preview" key={fixture.id}>
          <div className="preview-light" style={{ backgroundColor: fixture.color }} aria-label={`${fixture.name} simulated colour ${fixture.color}`} />
          <div><h3>{fixture.name}</h3><p className="subtle">{config.groups.find((group) => group.id === fixture.groupId)?.name} | Intensity {(fixture.intensity * 100).toFixed(0)}% | UV {(fixture.uv * 100).toFixed(0)}%</p>
            {fixture.hasMovement && <p className="subtle">Pan {(fixture.pan * 100).toFixed(0)}% | Tilt {(fixture.tilt * 100).toFixed(0)}%</p>}
            <p className="dmx-values">DMX {fixture.startAddress}-{fixture.startAddress + fixture.channels.length - 1}: {fixture.channels.join(', ')}</p>
            {fixture.unsupportedUV && <p className="inline-error">This profile has no UV channel; UV is ignored.</p>}
          </div>
        </article>)}
      </div>
      {runtime && <details className="dmx-details"><summary>Generated universe (512 channels)</summary><pre>{runtime.dmx.map((value, i) => `${i + 1}:${value}`).join(' ')}</pre></details>}
    </Panel>
  </div>
}
