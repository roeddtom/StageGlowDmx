import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createPaletteInterpolator, drawVisualisation, validProjectionState } from './projection-renderer.ts'

function canvas() {
  const calls = []
  const gradient = (...args) => {
    calls.push(['gradient', ...args])
    return { addColorStop: (...stops) => calls.push(['stop', ...stops]) }
  }
  return {
    calls,
    createLinearGradient: gradient, createRadialGradient: gradient,
    fillRect: (...args) => calls.push(['rect', ...args]),
    beginPath() {}, closePath() {}, fill() {}, stroke() {}, save() {}, restore() {},
    moveTo: (...args) => calls.push(['move', ...args]),
    lineTo() {}, arc: (...args) => calls.push(['arc', ...args]), ellipse: (...args) => calls.push(['ellipse', ...args]),
    translate: (...args) => calls.push(['translate', ...args]), rotate: (...args) => calls.push(['rotate', ...args]), quadraticCurveTo() {},
    drawImage: (...args) => calls.push(['image', ...args]),
  }
}

const state = { look: 'flow', colours: ['#ff4000', '#0080ff'], bpm: 120, beatPosition: 0, blackout: false }

describe('projection renderer', () => {
  it('fills the frame with mood colours and slowly animates liquid oil', () => {
    const first = canvas(), later = canvas()
    drawVisualisation(first, 800, 600, state, 0)
    drawVisualisation(later, 800, 600, state, 12)
    assert.ok(first.calls.some(call => call[0] === 'stop' && call[2] === '#ff4000'))
    assert.ok(first.calls.some(call => call[0] === 'stop' && call[2] === '#0080ff'))
    assert.ok(first.calls.filter(call => call[0] === 'rect').length >= 2)
    assert.equal(first.calls.filter(call => call[0] === 'move').length, 9)
    assert.notDeepEqual(first.calls.find(call => call[0] === 'move'), later.calls.find(call => call[0] === 'move'))
  })

  it('uses a coloured background for every animated look', () => {
    for (const look of ['flow', 'aurora', 'constellation', 'ripples', 'kaleidoscope', 'waves', 'background']) {
      const ctx = canvas()
      drawVisualisation(ctx, 800, 600, { ...state, look }, 2)
      assert.ok(ctx.calls.some(call => call[0] === 'stop'), look)
      assert.ok(ctx.calls.filter(call => call[0] === 'rect').length >= 2, look)
    }
  })

  it('moves each look continuously and draws the background-only look without shapes', () => {
    for (const look of ['flow', 'aurora', 'constellation', 'ripples', 'kaleidoscope', 'waves', 'background']) {
      const first = canvas(), later = canvas()
      drawVisualisation(first, 800, 600, { ...state, look }, 2)
      drawVisualisation(later, 800, 600, { ...state, look }, 4)
      const foreground = look === 'flow' || look === 'aurora' || look === 'waves' ? 'move'
        : look === 'constellation' ? 'arc' : look === 'ripples' ? 'ellipse'
          : look === 'kaleidoscope' ? 'rotate' : 'gradient'
      assert.notDeepEqual(first.calls.filter(call => call[0] === foreground),
        later.calls.filter(call => call[0] === foreground), `${look} is static`)
      if (look === 'background') {
        assert.ok(!first.calls.some(call => ['move', 'arc', 'ellipse', 'rotate'].includes(call[0])))
      }
    }
  })

  it('interpolates between live samples without adding a slow fade', () => {
    const palette = createPaletteInterpolator()
    palette.update(['#ff0000'], 0)
    assert.deepEqual(palette.colours(0), ['#ff0000'])
    palette.update(['#0000ff'], 200)
    assert.deepEqual(palette.colours(300), ['#800080'])
    assert.deepEqual(palette.colours(400), ['#0000ff'])
    palette.update([], 400)
    assert.deepEqual(palette.colours(400), [])
    palette.update(['#00ff00'], 500)
    assert.deepEqual(palette.colours(500), ['#00ff00'])
  })

  it('keeps blackout, blank and unavailable pictures black', () => {
    for (const next of [{ ...state, blackout: true }, { ...state, look: 'blank' }, { ...state, look: 'image', image: 'a'.repeat(64) }]) {
      const ctx = canvas()
      drawVisualisation(ctx, 800, 600, next, 0)
      assert.deepEqual(ctx.calls, [['rect', 0, 0, 800, 600]])
    }
    assert.equal(validProjectionState({ ...state, look: 'image', image: '../invalid' }), false)
    assert.equal(validProjectionState({ ...state, look: 'video', video: '../invalid' }), false)
    const ctx = canvas()
    drawVisualisation(ctx, 800, 600, { ...state, look: 'video', video: 'a'.repeat(64) }, 0)
    assert.deepEqual(ctx.calls, [['rect', 0, 0, 800, 600]])
    const clip = { readyState: 2, videoWidth: 160, videoHeight: 90 }
    drawVisualisation(ctx, 800, 600, { ...state, look: 'video', video: 'a'.repeat(64) }, 0, clip)
    assert.ok(ctx.calls.some(call => call[0] === 'image' && call[1] === clip))
  })
})
