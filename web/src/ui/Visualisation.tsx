import { useEffect, useRef, useState } from 'react'
import { createPaletteInterpolator, drawVisualisation, validProjectionState, type ProjectionState } from './projection-renderer'
import './visualisation.css'

export function Visualisation() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const latest = useRef<{ state: ProjectionState; received: number } | null>(null)
  const [fullscreenError, setFullscreenError] = useState('')

  useEffect(() => {
    let active = true
    let timer = 0
    let frame = 0
    let lastFrame = 0
    let imageID = ''
    let picture: HTMLImageElement | undefined
    const palette = createPaletteInterpolator()
    const softened = document.createElement('canvas')
    const abort = new AbortController()
    const poll = async () => {
      try {
        const response = await fetch('/api/visualisation', { cache: 'no-store', signal: abort.signal })
        if (!response.ok) throw new Error('Projection state unavailable')
        const state: unknown = await response.json()
        if (!validProjectionState(state)) throw new Error('Invalid projection state')
        if (active) {
          const received = performance.now()
          palette.update(state.colours, received)
          latest.current = { state, received }
        }
      } catch {
        if (active) latest.current = null
      } finally {
        if (active) timer = window.setTimeout(poll, 200)
      }
    }
    const render = (now: number) => {
      frame = requestAnimationFrame(render)
      if (now - lastFrame < 1000 / 30) return
      lastFrame = now
      const element = canvas.current
      const ctx = element?.getContext('2d')
      if (!element || !ctx) return
      const scale = Math.min(1, 1280 / window.innerWidth, 720 / window.innerHeight)
      const width = Math.max(1, Math.round(window.innerWidth * scale))
      const height = Math.max(1, Math.round(window.innerHeight * scale))
      if (element.width !== width || element.height !== height) {
        element.width = width; element.height = height
      }
      const current = latest.current
      if (!current || now - current.received > 2000) {
        palette.update([], now)
        ctx.fillStyle = '#000'; ctx.fillRect(0, 0, width, height)
        return
      }
      const nextID = current.state.look === 'image' ? current.state.image ?? '' : ''
      if (nextID !== imageID) {
        imageID = nextID
        picture = undefined
        if (imageID) {
          picture = new Image()
          picture.src = `/api/visualisation/images/${imageID}`
        }
      }
      const beat = current.state.beatPosition + (now - current.received) * current.state.bpm / 60000
      const colours = palette.colours(now)
      const state = { ...current.state, colours }
      if (state.blackout || state.look === 'blank' || state.look === 'image' || !colours.length) {
        drawVisualisation(ctx, width, height, state, beat, picture)
        return
      }
      const softWidth = Math.max(1, Math.round(width / 2))
      const softHeight = Math.max(1, Math.round(height / 2))
      if (softened.width !== softWidth || softened.height !== softHeight) {
        softened.width = softWidth; softened.height = softHeight
      }
      const softContext = softened.getContext('2d')
      if (!softContext) {
        drawVisualisation(ctx, width, height, state, beat)
        return
      }
      drawVisualisation(softContext, softWidth, softHeight, state, beat)
      ctx.save()
      const blur = Math.max(1, Math.min(width, height) * (state.look === 'flow' ? 0.02 : 0.005))
      ctx.filter = `blur(${blur}px)`
      const margin = blur * 4
      ctx.drawImage(softened, -margin, -margin, width + 2 * margin, height + 2 * margin)
      ctx.restore()
    }
    void poll()
    frame = requestAnimationFrame(render)
    return () => { active = false; abort.abort(); window.clearTimeout(timer); cancelAnimationFrame(frame) }
  }, [])

  const fullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
      setFullscreenError('')
    } catch { setFullscreenError('Fullscreen unavailable. Use your browser fullscreen control.') }
  }
  return <main className="projection-screen">
    <canvas ref={canvas} aria-label="Abstract show visualisation" />
    <div className="projection-controls">
      <button type="button" onClick={() => void fullscreen()}>Fullscreen</button>
      {fullscreenError && <span role="alert">{fullscreenError}</span>}
    </div>
  </main>
}
