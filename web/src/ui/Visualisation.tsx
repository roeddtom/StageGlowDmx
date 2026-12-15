import { useEffect, useRef, useState } from 'react'
import { createPaletteSmoother, drawVisualisation, validProjectionState, type ProjectionState } from './projection-renderer'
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
    const smoothPalette = createPaletteSmoother()
    const abort = new AbortController()
    const poll = async () => {
      try {
        const response = await fetch('/api/visualisation', { cache: 'no-store', signal: abort.signal })
        if (!response.ok) throw new Error('Projection state unavailable')
        const state: unknown = await response.json()
        if (!validProjectionState(state)) throw new Error('Invalid projection state')
        if (active) latest.current = { state, received: performance.now() }
      } catch {
        if (active) latest.current = null
      } finally {
        if (active) timer = window.setTimeout(poll, 200)
      }
    }
    const render = (now: number) => {
      frame = requestAnimationFrame(render)
      if (now - lastFrame < 1000 / 30) return
      const elapsed = now - lastFrame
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
        smoothPalette([], elapsed)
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
      const colours = smoothPalette(current.state.colours, elapsed)
      drawVisualisation(ctx, width, height, { ...current.state, colours }, beat, picture)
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
