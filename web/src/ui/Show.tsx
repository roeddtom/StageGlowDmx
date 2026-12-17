import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { emptyShow, makeId, makeMood, maxShowSlots, moodMatchesLoadout, selectCompatibleShow, showGridLayout, tapBPM, type Config, type RuntimeState, type ShowLayout } from '../model'
import type { SimulationCommand } from './Moods'
import { MicrophoneTempo } from './MicrophoneTempo'
import { Heading, Help, Panel } from './Panel'
import { EffectButton } from './EffectButton'
import { ShowIcon, ShowIconCredits, ShowIconPicker } from './ShowIcons'

type Props = {
  config: Config
  runtime: RuntimeState | null
  ready: boolean
  busy: boolean
  onUpdate: (config: Config) => void
}

function MasterDimmer({ value, available, busy, onCommand }: {
  value: number
  available: boolean
  busy: boolean
  onCommand: (command: SimulationCommand) => Promise<void>
}) {
  const [draft, setDraft] = useState<number>()
  const inFlight = useRef(false)
  useEffect(() => {
    if (!available) { setDraft(undefined); return }
    if (busy || inFlight.current || draft === undefined) return
    const timer = window.setTimeout(() => {
      inFlight.current = true
      void onCommand({ action: 'master', value: draft }).finally(() => {
        inFlight.current = false
        setDraft((current) => current === draft ? undefined : current)
      })
    }, 80)
    return () => window.clearTimeout(timer)
  }, [draft, available, busy, onCommand])
  const level = draft ?? value
  return <label className="show-master">Master
    <input type="range" min="0" max="1" step="0.01" aria-label="Show master brightness" aria-valuetext={`${Math.round(level * 100)}%`} value={level} disabled={!available} onChange={(event) => setDraft(Number(event.target.value))} />
    <output>{Math.round(level * 100)}%</output>
  </label>
}

export function ShowSetup({ config, ready, onUpdate, onEnter }: Pick<Props, 'config' | 'ready' | 'onUpdate'> & { onEnter: () => void }) {
  const layout = { ...emptyShow(), ...(config.show ?? {}) }
  const savedShows = config.savedShows ?? []
  const moods = config.moods ?? []
  const [name, setName] = useState(layout.name ?? '')
  const [tag, setTag] = useState('')
  useEffect(() => { setName(layout.name ?? '') }, [layout.id, layout.name])
  const tags = [...new Set(moods.flatMap((mood) => mood.tags ?? []))].sort((a, b) => a.localeCompare(b))
  const showLoadout = layout.loadoutId || config.activeLoadoutId
  const mismatch = Boolean(layout.loadoutId && layout.loadoutId !== config.activeLoadoutId)
  const chooseShow = (show: ShowLayout) => onUpdate({
    ...config, show, savedShows: [...savedShows.filter((item) => item.id !== show.id), layout],
  })
  const options = (selected: string, pause = false) => <><option value="">Unassigned</option>{moods
    .filter((mood) => (!pause || (mood.type !== 'base' && mood.type !== 'effect')) &&
      (mood.id === selected || (!tag || mood.tags?.includes(tag))))
    .map((mood) => <option key={mood.id} value={mood.id}>{mood.type === 'base' ? '[BASE] ' : mood.type === 'effect' ? '[EFFECT] ' : ''}{mood.name}{!moodMatchesLoadout(mood, showLoadout) ? ' (other loadout)' : ''}</option>)}</>
  return <div>
    <Heading page kicker="PERFORMANCE LAYOUT" title="Show" help="Choose your mood buttons, then enter a screen-filling grid. Blackout, Pause and Tap Tempo always stay in the same bottom row."
      action={<button className="button primary" disabled={!ready || mismatch} onClick={onEnter}>Enter show mode</button>} />
    <Panel id="show-library" title="Shows" summary={layout.name || 'Default show'} help="Each show has its own buttons and Pause. Shows reuse the same moods. Switching shows does not change the active loadout or lighting.">
      <div className="form-grid two">
        <label className="field">Current show<select value={layout.id} onChange={(event) => {
          const next = savedShows.find((item) => item.id === event.target.value)
          if (next) chooseShow(next)
        }}><option value={layout.id}>{layout.name}</option>{savedShows.map((show) => <option key={show.id} value={show.id}>{show.name}</option>)}</select></label>
        <label className="field">Show loadout<select value={layout.loadoutId ?? ''} onChange={(event) => onUpdate({ ...config, show: { ...layout, loadoutId: event.target.value || undefined } })}>
          <option value="">Any loadout</option>{config.loadouts.map((loadout) => <option key={loadout.id} value={loadout.id}>{loadout.name}</option>)}
        </select></label>
      </div>
      <div className="inline-form show-name-form"><label className="field">Show name<input value={name} onChange={(event) => setName(event.target.value)} /></label>
        <button className="button small" disabled={!name.trim() || name.trim() === layout.name} onClick={() => onUpdate({ ...config, show: { ...layout, name: name.trim() } })}>Rename</button></div>
      <div className="button-row">
        <button className="button small" onClick={() => chooseShow({ ...emptyShow(), id: makeId(), name: 'New show' })}>New show</button>
        <button className="button small" onClick={() => chooseShow({ ...layout, id: makeId(), name: `${layout.name} copy`, slots: [...layout.slots], ...(layout.slotIcons ? { slotIcons: [...layout.slotIcons] } : {}) })}>Duplicate show</button>
        <button className="button small danger-button" disabled={!savedShows.length} onClick={() => {
          if (!window.confirm(`Delete show "${layout.name}"? Moods will not be deleted.`)) return
          onUpdate({ ...config, show: savedShows[0], savedShows: savedShows.slice(1) })
        }}>Delete show</button>
      </div>
      {mismatch && <p className="inline-error" role="alert">This show uses {config.loadouts.find((item) => item.id === layout.loadoutId)?.name ?? 'another loadout'}. Select that loadout in Inventory before entering Show. Switching loadouts requires USB output to be disabled.</p>}
    </Panel>
    <Panel id="show-buttons" title="Show buttons" summary={`${layout.slots.filter(Boolean).length} of ${layout.slots.length} assigned`}
      help="Assignments autosave and travel with backups. Unassigned buttons stay disabled. You can repeat a mood in more than one slot.">
      <div className="form-grid two">
        <label className="field">Number of mood buttons<select value={layout.slots.length} onChange={(event) => {
          const count = Number(event.target.value)
          if (layout.slots.slice(count).some(Boolean) && !window.confirm('Remove assignments from the last show buttons? The moods themselves will not be deleted.')) return
          onUpdate({ ...config, show: { ...layout, slots: Array.from({ length: count }, (_, i) => layout.slots[i] ?? ''), ...(layout.slotIcons?.length ? { slotIcons: Array.from({ length: count }, (_, i) => layout.slotIcons?.[i] ?? '') } : {}) } })
        }}>{Array.from({ length: maxShowSlots - 7 }, (_, index) => index + 8).map((count) => <option key={count} value={count}>{count}</option>)}</select></label>
        <label className="field">Low-light Pause mood<select value={layout.pauseMoodId} onChange={(event) => onUpdate({ ...config, show: { ...layout, pauseMoodId: event.target.value } })}>{options(layout.pauseMoodId, true)}</select></label>
      </div>
      <label className="field show-tag-filter">Filter mood choices by tag<select value={tag} onChange={(event) => setTag(event.target.value)}><option value="">All tags</option>{tags.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
      <p className="subtle">Moods associated with another loadout are marked; associations help organize choices and do not block playback. Existing assignments remain visible when filtering.</p>
      <Help topic="About Pause">Pause is an Atmosphere: it keeps the selected Base for excluded groups. Exclude Front from Pause to retain Base front lighting. Included groups override the Base. Choose gentle static lighting with UV off.</Help>
      {!layout.pauseMoodId && <button className="button" disabled={!config.groups.length} onClick={() => {
        const mood = makeMood(config.groups)
        mood.name = 'Low-light pause'
        mood.groups = mood.groups.map((group) => ({ ...group, palette: ['#ffbb66'], intensityMin: 0.1, intensityMax: 0.1, uv: 0 }))
        onUpdate({ ...config, moods: [...moods, mood], show: { ...layout, pauseMoodId: mood.id } })
      }}>Create low-light Pause mood</button>}
      <div className="show-assignments form-grid two">
        {layout.slots.map((id, index) => <div className="show-assignment" key={index}>
          <label className="field">Button {index + 1}<select value={id} onChange={(event) => onUpdate({ ...config, show: { ...layout, slots: layout.slots.map((item, i) => i === index ? event.target.value : item) } })}>{options(id)}</select></label>
          <ShowIconPicker buttonNumber={index + 1} value={layout.slotIcons?.[index] ?? ''} onChange={(icon) => onUpdate({ ...config, show: { ...layout, slotIcons: layout.slots.map((_, i) => i === index ? icon : layout.slotIcons?.[i] ?? '') } })} />
        </div>)}
      </div>
      <details className="show-layout-preview"><summary>Preview show buttons</summary>
        <p className="subtle">This is the button order, not a fixture or safety check. Current selections and output state appear during Show.</p>
        <div className="show-preview-grid">{layout.slots.map((id, index) => {
          const mood = moods.find((item) => item.id === id)
          return <div className={`show-preview-${mood ? mood.type === 'base' ? 'base' : mood.type === 'effect' ? 'effect' : 'atmosphere' : 'empty'}`} key={index}>
            <ShowIcon id={layout.slotIcons?.[index]} /><strong>{mood?.name ?? 'Unassigned'}</strong>
            <span>{index + 1} / {mood ? mood.type === 'base' ? 'Base' : mood.type === 'effect' ? `Effect / ${mood.effect?.activation ?? ''}` : 'Atmosphere' : 'Empty'}</span>
          </div>
        })}</div>
        <p>Fixed controls: Blackout | Pause: {moods.find((mood) => mood.id === layout.pauseMoodId)?.name ?? 'Not assigned'} | Tap tempo | Master</p>
        <p>Loadout: {config.loadouts.find((loadout) => loadout.id === layout.loadoutId)?.name ?? 'Any loadout'}{mismatch ? ' (does not match active loadout)' : ''}</p>
      </details>
      <ShowIconCredits />
    </Panel>
    <Panel id="show-before" title="Before performing" defaultCollapsed summary="Show behaviour and safety notes">
      <p>Entering Show automatically enables the configured USB interface in blackout. Verify fixture channels and safe values first. Already-enabled output is left unchanged; failures require an explicit retry under Inventory / Output &amp; backup. Simulation-only settings remain simulation.</p>
      <p>Base buttons change static fallback lighting; Atmosphere buttons change the atmosphere selection. Both can be selected at once in any grid position. No base clears the fallback. Mood, Base and Pause buttons immediately resume lighting from blackout, without another tap or confirmation. Blackout can also be toggled off to restore the current combination.</p>
      <p>Effect buttons are temporary overlays and never release blackout. Timed effects return automatically, Hold runs while pressed (30-second safety limit), and Toggle runs until pressed again or Stop effect is used. Only one effect runs at a time. Blackout cancels effects immediately.</p>
      <p className="subtle">Show mode hides configuration and navigation. Leaving requires confirmation and does not stop output. Browser fullscreen is optional. A disconnected browser does not stop the server; output may continue.</p>
    </Panel>
  </div>
}

export function Show({ config, runtime, ready, busy, canSwitchShows, onUpdate, onCommand, onReconnect, onExit, message, onDismiss }: Props & {
  canSwitchShows: boolean
  onCommand: (command: SimulationCommand) => Promise<void>
  onReconnect: () => Promise<void>
  onExit: () => void
  message: string
  onDismiss: () => void
}) {
  const layout = { ...emptyShow(), ...(config.show ?? {}) }
  const taps = useRef<number[]>([])
  const [tapHint, setTapHint] = useState(false)
  const [fullscreenError, setFullscreenError] = useState('')
  const [tempoError, setTempoError] = useState('')
  const [manualVersion, setManualVersion] = useState(0)
  const [page, setPage] = useState(0)
  const [switchPending, setSwitchPending] = useState(false)
  const [grid, setGrid] = useState(() => showGridLayout(window.innerWidth, window.innerHeight))
  const { columns, pageSize } = grid
  const pageCount = Math.ceil(layout.slots.length / pageSize)
  useEffect(() => {
    const resize = () => setGrid(showGridLayout(window.innerWidth, window.innerHeight))
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])
  useEffect(() => { setPage(0) }, [layout.id, pageSize])
  useEffect(() => { if (canSwitchShows) setSwitchPending(false) }, [canSwitchShows])
  const pageIndex = Math.min(page, pageCount - 1)
  const visibleSlots = layout.slots.slice(pageIndex * pageSize, (pageIndex + 1) * pageSize)
  const active = config.moods.find((mood) => mood.id === runtime?.activeMoodId)
  const base = config.moods.find((mood) => mood.id === runtime?.activeBaseMoodId)
  const effect = config.moods.find((mood) => mood.id === runtime?.activeEffectId)
  const pause = config.moods.find((mood) => mood.id === layout.pauseMoodId)
  const hardware = runtime?.outputEnabled === true
  const fault = runtime?.output.state === 'fault'
  const compatible = !layout.loadoutId || layout.loadoutId === config.activeLoadoutId
  const playable = ready && !fault && compatible && !switchPending
  const canPlay = playable && !busy
  const projectionURL = new URL(window.location.href)
  projectionURL.search = '?view=visualisation'
  projectionURL.hash = ''
  const localAddress = ['localhost', '127.0.0.1', '[::1]'].includes(projectionURL.hostname)
  const audioCommand = async (path: string, body: object) => {
    try {
      const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      if (!response.ok) throw new Error('The server rejected the microphone or tempo command.')
      setTempoError('')
      return true
    } catch {
      setTempoError('Could not reach the server to change microphone or tempo. Host capture may still be running.')
      return false
    }
  }
  const tap = () => {
    if (!runtime) return
    setManualVersion((version) => version + 1)
    const result = tapBPM(taps.current, performance.now())
    taps.current = result.taps
    setTapHint(result.bpm === undefined)
    if (result.bpm !== undefined) {
      void audioCommand('/api/tempo', { bpm: result.bpm }).then((ok) => { if (ok) onUpdate({ ...config, bpm: result.bpm! }) })
    } else {
      void audioCommand('/api/audio', { enabled: false })
    }
  }
  const fullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
      setFullscreenError('')
    } catch { setFullscreenError('Browser fullscreen unavailable. The show grid still fills this window.') }
  }
  return <main className={`show-screen ${runtime?.blackout ? 'is-blacked-out' : ''}`} aria-label="Show performance controls">
    <header className="show-toolbar">
      <details className="show-sound"><summary>Sound</summary><div className="show-popover"><MicrophoneTempo source={config.audio?.source ?? 'browser'} hostStatus={runtime?.audio} bpm={runtime?.bpm ?? config.bpm} available={ready && !!runtime && !fault} manualVersion={manualVersion} onTempo={(bpm) => { void audioCommand('/api/tempo', { bpm }).then((ok) => { if (ok) onUpdate({ ...config, bpm }) }) }} /></div></details>
      <div className={`show-status ${!runtime || fault ? 'show-warning' : ''}`} role="status">
        <strong>{layout.name} | {!runtime ? 'DISCONNECTED - OUTPUT UNKNOWN' : fault ? 'USB FAULT - LIGHTS MAY STAY ON' : !compatible ? 'SHOW LOADOUT MISMATCH' : hardware ? 'USB OUTPUT' : 'SIMULATION - USB DISABLED'}</strong>
        <span title={fault ? runtime?.output.error : `Base: ${base?.name ?? 'None'} | Atmosphere: ${active?.name ?? 'None'} | Effect: ${effect?.name ?? 'None'}`}>{!runtime ? 'Connection lost. Lights may still be on. Use the physical backup and contact the technician.' : fault ? runtime.output.error : switchPending ? 'Saving the selected show. Lighting continues unchanged.' : `${runtime.blackout ? 'BLACKOUT requested; selecting a look turns lights on' : 'Playing'}: ${active?.name ?? 'None'} | Base: ${base?.name ?? 'None'}${effect ? ` | FX: ${effect.name}` : ''}`}</span>
      </div>
      <div className="show-levels">
        <button className="button show-no-base" data-command-pending={busy && playable && !!base} disabled={!canPlay || !base} onClick={() => void onCommand({ action: 'clear-base' })}>No base</button>
        {effect && <button className="button show-no-base" disabled={!ready || fault} onClick={() => void onCommand({ action: 'stop-effect' })}>Stop effect</button>}
        <details className="show-troubleshooting"><summary>Troubleshooting</summary><div className="show-popover"><p>Lights may remain on after a fault or disconnect. Use the physical backup and contact the technician.</p><button className="button show-reconnect" disabled={!ready || busy || !hardware || runtime?.output.cleanupPending} onClick={() => void onReconnect()}>Reconnect USB</button></div></details>
      </div>
      <div className="show-tools">
        <details className="show-selector"><summary>Choose show</summary><div className="show-popover">
          <p>Switching shows does not change the lighting or loadout. Select a look to change lighting.</p>
          <p>Current: <strong>{layout.name}</strong></p>
          {(config.savedShows ?? []).map((show) => {
            const mismatch = Boolean(show.loadoutId && show.loadoutId !== config.activeLoadoutId)
            const needed = config.loadouts.find((loadout) => loadout.id === show.loadoutId)?.name ?? 'another loadout'
            return <div key={show.id}><button className="button" disabled={!canSwitchShows || busy || mismatch} onClick={(event) => {
              const next = selectCompatibleShow(config, show.id ?? '')
              if (next) { setSwitchPending(true); onUpdate(next); event.currentTarget.closest('details')?.removeAttribute('open') }
            }}>{show.name}</button>{mismatch && <p>Needs {needed}. Ask a technician to change the loadout with USB disabled.</p>}</div>
          })}
          {!config.savedShows?.length && <p>No other shows have been prepared.</p>}
          {!canSwitchShows && <p>Wait for the configuration to save and reconnect before switching shows.</p>}
        </div></details>
        <details className="show-projection"><summary>Visualisation</summary><div className="show-popover">
          <button className="button" onClick={() => {
            if (!window.open(projectionURL.toString(), 'stageglow-visualisation', 'popup=yes,width=960,height=540')) {
              setFullscreenError('Visualisation window was blocked. Allow pop-ups and try again.')
            }
          }}>Open visualisation</button>
          {localAddress
            ? <p>This address is local to this computer. For another computer, use the host's network address and enable a trusted-LAN listener; see the guide.</p>
            : <><p>Open this address on the projection computer on the same trusted network:</p><input aria-label="Network visualisation address" readOnly value={projectionURL.toString()} onFocus={(event) => event.currentTarget.select()} /></>}
          <p>Network access also exposes lighting controls. Do not use an untrusted network.</p>
        </div></details>
        <button className="button" onClick={() => void fullscreen()}>Fullscreen</button>
        <button className="button" onClick={async () => {
          if (!window.confirm('Leave show mode and unlock editing? Lighting will continue unchanged.')) return
          if (config.audio?.source === 'host' && !await audioCommand('/api/audio', { enabled: false })) return
          if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
          onExit()
        }}>Exit show</button>
      </div>
    </header>
    {(message || fullscreenError || tempoError) && <div className="show-message" role="alert"><span>{message || fullscreenError || tempoError}</span><button aria-label="Dismiss show message" onClick={() => { onDismiss(); setFullscreenError(''); setTempoError('') }}>x</button></div>}
    {(!runtime || fault) && <div className="show-fault-guidance" role="alert">Lights may still be on. Use the physical backup and contact the technician. Blackout is best effort, not fixture feedback.</div>}
    <div className="show-performance">
    <div className="show-controls">
    <div className="show-grid" role="region" aria-label="Mood buttons" tabIndex={0} style={{ '--show-columns': columns, '--show-rows': Math.ceil(visibleSlots.length / columns) } as CSSProperties}>
      {visibleSlots.map((id, offset) => {
        const index = pageIndex * pageSize + offset
        const mood = config.moods.find((item) => item.id === id)
        const isBase = mood?.type === 'base'
        const selected = Boolean(mood && (isBase ? runtime?.activeBaseMoodId : runtime?.activeMoodId) === mood.id)
        if (mood?.type === 'effect') return <div key={index} className="show-mood-slot" title={mood.name}><EffectButton mood={mood} active={effect?.id === mood.id} available={playable && !runtime?.blackout} busy={busy} onCommand={onCommand}
          className={`show-mood show-effect ${effect?.id === mood.id ? 'is-selected' : ''}`}>
          <span className="show-slot-number">{index + 1} / TEMP EFFECT</span>
          <ShowIcon id={layout.slotIcons?.[index]} className="show-button-icon" />
          <strong>{mood.name}</strong>
          <span className="show-slot-state">{effect?.id === mood.id ? 'RUNNING' : mood.effect?.activation === 'hold' ? 'Hold (max 30s)' : mood.effect?.activation === 'toggle' ? 'Toggle on / off' : `${mood.effect?.durationBeats} beats / one-shot`}</span>
          <span className="show-palette" aria-hidden="true">{mood.groups.flatMap((group) => group.palette).slice(0, 8).map((color, i) => <i key={i} style={{ backgroundColor: color }} />)}</span>
        </EffectButton></div>
        return <div key={index} className="show-mood-slot" title={mood?.name}><button className={`show-mood ${isBase ? 'show-base' : mood ? 'show-atmosphere' : ''} ${selected && !runtime?.blackout ? 'is-selected' : ''}`} data-command-pending={busy && playable && !!mood} disabled={!canPlay || !mood} aria-pressed={selected && !runtime?.blackout} onClick={() => { if (mood) void onCommand({ action: 'play', moodId: mood.id }) }}>
          <span className="show-slot-number">{index + 1}{mood ? isBase ? ' / BASE' : ' / ATMOSPHERE' : ''}</span>
          <ShowIcon id={layout.slotIcons?.[index]} className="show-button-icon" />
          <strong>{mood?.name ?? 'Unassigned'}</strong>
          <span className="show-slot-state">{selected ? (runtime?.blackout ? 'Tap to resume' : 'PLAYING') : mood ? isBase ? 'Static fallback' : `${mood.beatsPerChange} beats` : 'Assign in Show setup'}</span>
          {mood && <span className="show-palette" aria-hidden="true">{mood.groups.flatMap((group) => group.palette).slice(0, 8).map((color, i) => <i key={i} style={{ backgroundColor: color }} />)}</span>}
        </button></div>
      })}
    </div>
    {pageCount > 1 && <div className="show-pages" aria-label="Show button pages">
      <button className="button" disabled={pageIndex === 0} onClick={() => setPage(pageIndex - 1)}>Previous</button>
      <span>Buttons {pageIndex * pageSize + 1}-{Math.min((pageIndex + 1) * pageSize, layout.slots.length)} / {layout.slots.length}</span>
      <button className="button" disabled={pageIndex >= pageCount - 1} onClick={() => setPage(pageIndex + 1)}>Next</button>
    </div>}
    <div className="show-fixed" aria-label="Fixed performance buttons">
      <button className={`show-action show-blackout ${runtime?.blackout ? 'is-selected' : ''}`} data-command-pending={busy && (!runtime?.blackout || (playable && !!(active || base)))} disabled={busy || Boolean(runtime?.blackout && (!canPlay || (!active && !base)))} aria-pressed={runtime?.blackout ?? false} onClick={() => void onCommand({ action: 'blackout', enabled: !runtime || !runtime.blackout })}><strong>Blackout</strong><span>{!runtime ? 'State unknown' : runtime.blackout ? active || base ? 'ON / tap to restore' : 'ON / select a mood' : 'OFF / tap to black out'}</span></button>
      <button className={`show-action show-pause ${pause && runtime?.activeMoodId === pause.id && !runtime?.blackout ? 'is-selected' : ''}`} data-command-pending={busy && playable && !!pause} disabled={!canPlay || !pause} aria-pressed={Boolean(pause && runtime?.activeMoodId === pause.id && !runtime?.blackout)} onClick={() => { if (pause) void onCommand({ action: 'play', moodId: pause.id }) }}><strong>Pause</strong><span>{pause ? runtime?.activeMoodId === pause.id ? runtime.blackout ? 'Tap to resume' : 'PLAYING' : 'Low light' : 'Not assigned'}</span></button>
      <button className="show-action show-tap" disabled={!runtime || fault} onClick={tap}><strong>Tap tempo</strong><span>{tapHint ? 'Tap again' : `${runtime?.bpm ?? config.bpm} BPM`}</span></button>
    </div>
    </div>
    <MasterDimmer value={runtime?.master ?? 1} available={ready && !!runtime && !fault} busy={busy} onCommand={onCommand} />
    </div>
  </main>
}
