import { useState } from 'react'
import { filterTemplates, templates, type FixtureTemplate } from '../model'

export function TemplatePicker({ onBack, onChoose }: { onBack: () => void; onChoose: (template: FixtureTemplate) => void }) {
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [manufacturer, setManufacturer] = useState('')
  const [page, setPage] = useState(0)
  const categories = [...new Set(templates.map((item) => item.category))].sort()
  const manufacturers = [...new Set(templates.map((item) => item.manufacturer))].sort()
  const matches = filterTemplates(templates, search, category, manufacturer)
  const pageSize = 48
  const pages = Math.ceil(matches.length / pageSize)

  return <section className="panel template-picker">
    <div className="editor-title"><div><div className="section-kicker">FIXTURE PROFILES</div><h2>Choose a template</h2></div>
      <button className="button quiet" onClick={onBack}>Back to fixtures</button></div>
    <div className="template-warning"><strong>Templates are starting points, not proof of compatibility.</strong> Check the fixture manual, channel order, shutter behavior and safe values before physical output.</div>
    <div className="form-grid three">
      <label className="field">Search<input type="search" placeholder="Name, manufacturer or channels" value={search} onChange={(event) => { setSearch(event.target.value); setPage(0) }} /></label>
      <label className="field">Category<select value={category} onChange={(event) => { setCategory(event.target.value); setPage(0) }}>
        <option value="">All categories</option>{categories.map((item) => <option key={item}>{item}</option>)}
      </select></label>
      <label className="field">Manufacturer<select value={manufacturer} onChange={(event) => { setManufacturer(event.target.value); setPage(0) }}>
        <option value="">All manufacturers</option>{manufacturers.map((item) => <option key={item}>{item}</option>)}
      </select></label>
    </div>
    <p className="subtle template-count" aria-live="polite">{matches.length} template{matches.length === 1 ? '' : 's'} found</p>
    <div className="template-list">
      {matches.slice(page * pageSize, (page + 1) * pageSize).map((template, index) => <button className="template-choice" key={`${template.manufacturer}-${template.name}-${index}`} onClick={() => onChoose(template)}>
        <strong>{template.name}</strong><span>{template.manufacturer} · {template.category} · {template.kinds.length} channels</span>
      </button>)}
    </div>
    {matches.length === 0 && <div className="empty-state">No matching templates. Try another search or filter.</div>}
    {pages > 1 && <div className="template-pagination">
      <button className="button small" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
      <span>Page {page + 1} of {pages}</span>
      <button className="button small" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</button>
    </div>}
  </section>
}
