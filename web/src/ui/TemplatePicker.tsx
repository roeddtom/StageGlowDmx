import { useEffect, useState } from 'react'
import { filterTemplates, templates, type FixtureTemplate } from '../model'

export function TemplatePicker({ onBack, onChoose, onReview }: { onBack: () => void; onChoose: (template: FixtureTemplate) => void; onReview: (template: FixtureTemplate) => void }) {
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [manufacturer, setManufacturer] = useState('')
  const [availableOnly, setAvailableOnly] = useState(false)
  const [page, setPage] = useState(0)
  const [imported, setImported] = useState<FixtureTemplate[]>([])
  const [catalogueStatus, setCatalogueStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  useEffect(() => {
    let active = true
    import('../qlc-fixtures.json').then((module) => {
      if (active) { setImported(module.default as FixtureTemplate[]); setCatalogueStatus('ready') }
    }).catch(() => { if (active) setCatalogueStatus('error') })
    return () => { active = false }
  }, [])
  const allTemplates = [...templates, ...imported]
  const categories = [...new Set(allTemplates.map((item) => item.category))].sort()
  const manufacturers = [...new Set(allTemplates.map((item) => item.manufacturer))].sort()
  const matches = filterTemplates(allTemplates, search, category, manufacturer).filter((item) => !availableOnly || !item.unavailableReason || item.reviewChannels)
  const pageSize = 48
  const pages = Math.ceil(matches.length / pageSize)

  return <section className="panel template-picker">
    <div className="editor-title"><div><div className="section-kicker">FIXTURE PROFILES</div><h2>Choose a template</h2></div>
      <button className="button quiet" onClick={onBack}>Back to fixtures</button></div>
    <div className="template-warning"><strong>Templates are starting points, not proof of compatibility.</strong> QLC+ imports are unverified and repeated colour channels are linked. Check the exact mode, channel order, shutter behavior and safe values against the fixture manual before physical output.</div>
    <div className="form-grid three">
      <label className="field">Search<input type="search" placeholder="Name, manufacturer or channels" value={search} onChange={(event) => { setSearch(event.target.value); setPage(0) }} /></label>
      <label className="field">Category<select value={category} onChange={(event) => { setCategory(event.target.value); setPage(0) }}>
        <option value="">All categories</option>{categories.map((item) => <option key={item}>{item}</option>)}
      </select></label>
      <label className="field">Manufacturer<select value={manufacturer} onChange={(event) => { setManufacturer(event.target.value); setPage(0) }}>
        <option value="">All manufacturers</option>{manufacturers.map((item) => <option key={item}>{item}</option>)}
      </select></label>
    </div>
    <label className="template-available"><input type="checkbox" checked={availableOnly} onChange={(event) => { setAvailableOnly(event.target.checked); setPage(0) }} /> Only show available or reviewable modes</label>
    {catalogueStatus === 'loading' && <p className="subtle">Loading QLC+ catalogue...</p>}
    {catalogueStatus === 'error' && <p className="inline-error">Could not load the QLC+ catalogue. Built-in templates are still available.</p>}
    <p className="subtle template-count" aria-live="polite">{matches.length} template{matches.length === 1 ? '' : 's'} found</p>
    <div className="template-list">
      {matches.slice(page * pageSize, (page + 1) * pageSize).map((template, index) => <article className="template-card" key={`${template.manufacturer}-${template.name}-${template.source ?? ''}-${index}`}>
        <strong>{template.name}</strong>
        <span>{template.manufacturer} · {template.category} · {template.reviewChannels?.length ?? template.channelNames?.length ?? template.kinds.length} channels{template.source ? ` · ${template.source}` : ''}</span>
        {template.unavailableReason && <p className="template-unavailable">{template.unavailableReason}</p>}
        {(template.channelNames || template.author) && <details><summary>Definition details</summary>
          {template.author && <p>Author: {template.author}</p>}
          {Boolean(template.channelNames?.length) && <p>Channels: {template.channelNames?.join(', ')}</p>}
        </details>}
        {!template.unavailableReason && <button className="button small" onClick={() => onChoose(template)}>Use template</button>}
        {template.reviewChannels && <button className="button small" onClick={() => onReview(template)}>Review and map channels</button>}
      </article>)}
    </div>
    {matches.length === 0 && <div className="empty-state">No matching templates. Try another search or filter.</div>}
    {pages > 1 && <div className="template-pagination">
      <button className="button small" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
      <span>Page {page + 1} of {pages}</span>
      <button className="button small" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</button>
    </div>}
  </section>
}
