import { it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { showGridLayout } from './model.ts'

const css = readFileSync(new URL('./ui/styles.css', import.meta.url), 'utf8')
const show = readFileSync(new URL('./ui/Show.tsx', import.meta.url), 'utf8')

it('preserves the touch grid and expands only when both viewport dimensions allow it', () => {
  for (const [width, height] of [[1200, 800], [1920, 800], [1200, 1080], [1366, 768]]) {
    assert.deepEqual(showGridLayout(width, height), { columns: 4, pageSize: 8 })
  }
  assert.deepEqual(showGridLayout(800, 1200), { columns: 2, pageSize: 8 })
  assert.deepEqual(showGridLayout(1440, 900), { columns: 4, pageSize: 16 })
  assert.deepEqual(showGridLayout(1600, 899), { columns: 4, pageSize: 16 })
  for (const [width, height] of [[1600, 900], [1920, 1080], [3840, 2160]]) {
    assert.deepEqual(showGridLayout(width, height), { columns: 6, pageSize: 24 })
  }
})

function rule(selector) {
  const body = css.split(`${selector} {`)[1]?.split('}')[0]
  assert.ok(body, `Missing ${selector}`)
  return Object.fromEntries(body.split(';').filter(part => part.includes(':')).map(part => part.trim().split(/:\s*/)))
}

function luminance(hex) {
  const rgb = hex.slice(1).match(/../g).map(value => {
    const channel = parseInt(value, 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722
}

function contrast(a, b) {
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (values[0] + 0.05) / (values[1] + 0.05)
}

it('keeps Show mood types distinct and readable both idle and selected', () => {
  const idleFills = new Set()
  const selectedFills = new Set()
  for (const type of ['atmosphere', 'base', 'effect']) {
    const idle = rule(`.show-mood.show-${type}`)
    const selected = { ...idle, ...rule(`.show-mood.show-${type}.is-selected`) }
    idleFills.add(idle.background)
    selectedFills.add(selected.background)
    assert.notEqual(idle.background, selected.background)
    assert.ok(selected['box-shadow'], `${type} needs a non-colour selected indicator`)
    for (const state of [idle, selected]) {
      assert.ok(contrast(state.color, state.background) >= 4.5, `${type} text must meet WCAG AA`)
      assert.ok(contrast(state['border-color'], state.background) >= 3, `${type} boundary must remain visible`)
    }
  }
  assert.equal(idleFills.size, 3)
  assert.equal(selectedFills.size, 3)
  assert.ok(!idleFills.has(rule('.show-mood').background), 'Unassigned slots stay neutral')
  assert.ok(!idleFills.has(rule('.show-pause').background), 'Pause stays separate from mood types')
  assert.equal(rule('.show-mood.show-base')['border-style'], 'dashed')
  assert.equal(rule('.show-slot-number').color, 'inherit')
})

it('allows long mood names to wrap in the scrollable show grid', () => {
  const name = rule('.show-mood strong')
  assert.equal(name['overflow-wrap'], 'anywhere')
  assert.equal(name['-webkit-line-clamp'], undefined)
  assert.equal(rule('.show-grid')['overflow-y'], 'auto')
  assert.ok(show.includes('role="region" aria-label="Mood buttons" tabIndex={0}'))
})

it('labels Show types without colouring legacy atmospheres or unassigned slots as Base', () => {
  assert.ok(show.includes("isBase ? 'show-base' : mood ? 'show-atmosphere' : ''"))
  assert.ok(show.includes("' / ATMOSPHERE'"))
  assert.ok(show.includes('/ TEMP EFFECT'))
  assert.ok(show.includes('selected && !runtime?.blackout'))
  assert.ok(show.includes('data-command-pending={busy && playable && !!mood}'))
})

it('keeps the master vertical and reconnect restricted to live USB', () => {
  const slider = rule('.show-master input[type="range"]')
  assert.equal(slider['writing-mode'], 'vertical-lr')
  assert.equal(slider.direction, 'rtl')
  assert.ok(Number.parseInt(slider.width) >= 44)
  assert.ok(show.includes('disabled={!ready || busy || !hardware || runtime?.output.cleanupPending}'))
  assert.ok(show.includes('fault ? runtime.output.error'))
})

it('keeps the microphone first and status between it and the other toolbar controls', () => {
  const toolbar = show.split('<header className="show-toolbar">')[1].split('</header>')[0]
  const microphone = toolbar.indexOf('<MicrophoneTempo ')
  const status = toolbar.indexOf('className={`show-status ')
  const levels = toolbar.indexOf('className="show-levels"')
  const tools = toolbar.indexOf('className="show-tools"')
  assert.ok(microphone >= 0 && microphone < status && status < levels && levels < tools)
  assert.equal(rule('.show-toolbar').display, 'flex')
  assert.equal(rule('.show-toolbar')['flex-wrap'], 'wrap')
  assert.equal(rule('.show-status').display, 'flex')
  assert.equal(rule('.show-status')['flex-wrap'], 'wrap')
  assert.ok(Number.parseInt(rule('.show-microphone .button, .show-microphone select')['min-height']) >= 44)
})

it('keeps show image ids valid, unique and backward compatible', () => {
  const source = readFileSync(new URL('./ui/ShowIcons.tsx', import.meta.url), 'utf8')
  const ids = [...source.matchAll(/\{ id: '([^']+)'/g)].map(match => match[1])
  assert.equal(new Set(ids).size, ids.length, 'duplicate image id')
  for (const id of ids) assert.match(id, /^[a-z0-9-]{1,48}$/)
  for (const id of ['cross', 'church', 'book', 'heart', 'flame', 'presentation', 'microphone', 'people', 'handshake', 'calendar', 'graduation', 'coffee', 'party', 'sparkles', 'star', 'rainbow', 'music', 'music-notes', 'guitar', 'headphones', 'megaphone', 'play', 'sun', 'moon', 'light', 'camera', 'video', 'film']) {
    assert.ok(ids.includes(id), `saved image id ${id} was removed`)
  }
  for (const id of ['solo-spot', 'fast', 'slow', 'sad', 'exciting', 'high-energy', 'fast-changes', 'ballad', 'fade']) assert.ok(ids.includes(id), `missing ${id}`)
})
