import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createPaletteSmoother, drawVisualisation, validProjectionState } from './projection-renderer.ts'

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
    assert.ok(first.calls.filter(call => call[0] === 'move').length >= 40)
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

  it('eases live colour changes without delaying the initial palette', () => {
    const smooth = createPaletteSmoother()
    assert.deepEqual(smooth(['#ff0000'], 30), ['#ff0000'])
    const changing = smooth(['#0000ff'], 100)
    assert.notDeepEqual(changing, ['#ff0000'])
    assert.notDeepEqual(changing, ['#0000ff'])
    for (let i = 0; i < 200; i++) smooth(['#0000ff'], 100)
    assert.deepEqual(smooth(['#0000ff'], 100), ['#0000ff'])
    assert.deepEqual(smooth([], 30), [])
    assert.deepEqual(smooth(['#00ff00'], 30), ['#00ff00'])
  })

  it('keeps blackout, blank and unavailable pictures black', () => {
    for (const next of [{ ...state, blackout: true }, { ...state, look: 'blank' }, { ...state, look: 'image', image: 'a'.repeat(64) }]) {
      const ctx = canvas()
      drawVisualisation(ctx, 800, 600, next, 0)
      assert.deepEqual(ctx.calls, [['rect', 0, 0, 800, 600]])
    }
    assert.equal(validProjectionState({ ...state, look: 'image', image: '../invalid' }), false)
  })
})
