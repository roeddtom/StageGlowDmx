import { useState } from 'react'
import { channelKinds, profileFromReviewedTemplate, type ChannelKind, type FixtureTemplate, type Profile, type ReviewedChannel } from '../model'

export function TemplateReview({ template, onBack, onContinue }: {
  template: FixtureTemplate
  onBack: () => void
  onContinue: (profile: Profile) => void
}) {
  const channels = template.reviewChannels ?? []
  const [rows, setRows] = useState<ReviewedChannel[]>(() => channels.map((channel, index) => ({
    offset: String(index), kind: channel.suggestedKind ?? '', value: '', blackoutValue: '', confirmed: false,
  })))
  const [error, setError] = useState('')
  const update = (index: number, patch: Partial<ReviewedChannel>) => {
    setRows((current) => current.map((row, i) => i === index ? { ...row, ...patch, confirmed: patch.confirmed ?? false } : row))
    setError('')
  }
  const proceed = () => {
    try { onContinue(profileFromReviewedTemplate(template, rows)) }
    catch (err) { setError(err instanceof Error ? err.message : 'Could not create the profile.') }
  }

  return <section className="panel">
    <div className="editor-title"><div><div className="section-kicker">CUSTOM QLC+ FIXTURE</div><h2>Review {template.name}</h2></div>
      <button className="button quiet" onClick={onBack}>Back to templates</button></div>
    <div className="template-warning"><strong>Verify every channel against the fixture manual.</strong> QLC+ data and suggested functions are not safety guarantees. Set fixed channels to verified safe and blackout values; never assume zero is safe. Blackout cannot be guaranteed without checking the actual fixture.</div>
    {template.orderUnconfirmed && <div className="template-warning"><strong>No mode or channel order was defined.</strong> The initial offsets follow the definition list only, not a confirmed DMX mode. Set the correct offsets and confirm them against the manual before continuing.</div>}
    <p className="subtle">Offsets start at 0. Repeated colour or white channels are linked, not independent. Some modes cannot be represented by StageGlow; validation will explain unsupported combinations.</p>
    <p className="subtle">For a white-only fixture, map its intensity channel as white. With a master and separate white emitter dimmers, map the master as dimmer and the emitter channels as white. Fixed colour presets do not follow mood colours.</p>
    <div className="review-channel-list">
      {channels.map((channel, index) => <section className="review-channel" key={index}>
        <h3>{channel.name || `Channel ${index + 1}`}</h3>
        <p className="subtle">{[channel.preset && `Preset: ${channel.preset}`, channel.group && `Group: ${channel.group}`].filter(Boolean).join(' · ') || 'No QLC+ preset or group'}</p>
        {channel.capabilities.length > 0 && <details><summary>QLC+ capability ranges</summary>
          <ul>{channel.capabilities.map((capability, i) => <li key={i}>{capability.min}–{capability.max}: {capability.description}</li>)}</ul>
        </details>}
        <div className="form-grid three">
          <label className="field">Offset<input type="number" min="0" max={channels.length - 1} value={rows[index].offset} onChange={(event) => update(index, { offset: event.target.value })} /></label>
          <label className="field">Function<select value={rows[index].kind} onChange={(event) => update(index, { kind: event.target.value as ChannelKind | '' })}>
            <option value="">Choose function</option>{channelKinds.filter((kind) => kind !== 'pilot150-shutter').map((kind) => <option key={kind} value={kind}>{kind}</option>)}
          </select></label>
          {rows[index].kind === 'fixed' && <div className="form-grid two">
            <label className="field">Safe value<input type="number" min="0" max="255" placeholder="Required" value={rows[index].value} onChange={(event) => update(index, { value: event.target.value })} /></label>
            <label className="field">Blackout value<input type="number" min="0" max="255" placeholder="Required" value={rows[index].blackoutValue} onChange={(event) => update(index, { blackoutValue: event.target.value })} /></label>
          </div>}
        </div>
        <label className="review-confirm"><input type="checkbox" checked={rows[index].confirmed} onChange={(event) => update(index, { confirmed: event.target.checked })} /> I verified this offset, function and any fixed values.</label>
      </section>)}
    </div>
    {error && <p className="inline-error" role="alert">{error}</p>}
    <button className="button primary" onClick={proceed}>Continue to profile editor</button>
  </section>
}
