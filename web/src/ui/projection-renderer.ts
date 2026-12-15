import { visualisationLooks, type VisualisationLook } from '../model'

export type ProjectionState = {
  look: VisualisationLook
  colours: string[]
  bpm: number
  beatPosition: number
  blackout: boolean
  image?: string
}

export function validProjectionState(value: unknown): value is ProjectionState {
  if (!value || typeof value !== 'object') return false
  const state = value as ProjectionState
  return visualisationLooks.includes(state.look) && Array.isArray(state.colours) &&
    state.colours.length <= 8 && state.colours.every(c => typeof c === 'string' && /^#[\da-f]{6}$/i.test(c)) &&
    Number.isFinite(state.bpm) && state.bpm >= 20 && state.bpm <= 300 &&
    Number.isFinite(state.beatPosition) && typeof state.blackout === 'boolean' &&
    (state.look !== 'image' || (typeof state.image === 'string' && /^[a-f0-9]{64}$/.test(state.image)))
}

export function drawVisualisation(ctx: CanvasRenderingContext2D, width: number, height: number, state: ProjectionState, beat: number, image?: HTMLImageElement) {
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, width, height)
  if (state.blackout) return
  if (state.look === 'image') {
    if (image?.complete && image.naturalWidth && image.naturalHeight) {
      const scale = Math.min(width / image.naturalWidth, height / image.naturalHeight)
      const w = image.naturalWidth * scale, h = image.naturalHeight * scale
      ctx.drawImage(image, (width - w) / 2, (height - h) / 2, w, h)
    }
    return
  }
  if (state.look === 'blank' || state.colours.length === 0) return
  const colours = state.colours
  const color = (index: number) => colours[index % colours.length]
  const unit = Math.min(width, height)
  const t = beat * Math.PI * 2
  ctx.save()
  ctx.globalCompositeOperation = 'screen'
  if (state.look === 'flow') {
    for (let i = 0; i < 6; i++) {
      const x = width * (0.5 + 0.32 * Math.sin(t / (18 + i * 2) + i * 2.2))
      const y = height * (0.5 + 0.29 * Math.cos(t / (23 + i * 3) + i * 1.7))
      const r = unit * (0.32 + 0.05 * Math.sin(t / 16 + i))
      const g = ctx.createRadialGradient(x, y, 0, x, y, r)
      g.addColorStop(0, color(i)); g.addColorStop(1, '#000000')
      ctx.globalAlpha = 0.5
      ctx.fillStyle = g
      ctx.fillRect(x - r, y - r, 2 * r, 2 * r)
    }
  } else if (state.look === 'aurora' || state.look === 'waves') {
    const aurora = state.look === 'aurora'
    for (let i = 0; i < 7; i++) {
      ctx.beginPath()
      for (let x = 0; x <= width + 10; x += 10) {
        const y = height * (0.25 + i * 0.085) + unit * (aurora ? 0.11 : 0.06) *
          Math.sin(x / width * Math.PI * (aurora ? 2 : 4) + t / (aurora ? 12 : 4) + i * 0.5)
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y)
      }
      ctx.strokeStyle = color(i)
      ctx.lineWidth = unit * (aurora ? 0.035 : 0.007)
      ctx.globalAlpha = aurora ? 0.23 : 0.65
      ctx.stroke()
    }
  } else if (state.look === 'constellation') {
    const points = Array.from({ length: 28 }, (_, i) => ({
      x: width * (0.08 + 0.84 * ((i * 0.61803398875 + 0.03 * Math.sin(t / 25 + i)) % 1)),
      y: height * (0.08 + 0.84 * ((i * 0.41421356237 + 0.03 * Math.cos(t / 30 + i) + 1) % 1)),
    }))
    points.forEach((point, i) => {
      ctx.fillStyle = color(i); ctx.globalAlpha = 0.8
      ctx.beginPath(); ctx.arc(point.x, point.y, unit * 0.004, 0, Math.PI * 2); ctx.fill()
      for (let j = i + 1; j < points.length; j++) {
        const other = points[j], distance = Math.hypot(point.x - other.x, point.y - other.y)
        if (distance > unit * 0.18) continue
        ctx.globalAlpha = 0.23 * (1 - distance / (unit * 0.18))
        ctx.strokeStyle = color(i); ctx.lineWidth = 1
        ctx.beginPath(); ctx.moveTo(point.x, point.y); ctx.lineTo(other.x, other.y); ctx.stroke()
      }
    })
  } else if (state.look === 'ripples') {
    for (let i = 0; i < 6; i++) {
      const phase = ((beat / 4 + i / 6) % 1 + 1) % 1
      ctx.globalAlpha = 0.55 * (1 - phase)
      ctx.strokeStyle = color(i); ctx.lineWidth = unit * 0.006
      ctx.beginPath(); ctx.ellipse(width / 2, height / 2, unit * phase * 0.9, unit * phase * 0.55, 0, 0, Math.PI * 2); ctx.stroke()
    }
  } else {
    ctx.translate(width / 2, height / 2)
    for (let i = 0; i < 12; i++) {
      const angle = i * Math.PI / 6 + t / 24
      ctx.rotate(angle - (i ? (i - 1) * Math.PI / 6 + t / 24 : 0))
      ctx.strokeStyle = color(i); ctx.globalAlpha = 0.48; ctx.lineWidth = unit * 0.01
      ctx.beginPath()
      ctx.moveTo(unit * 0.08, 0)
      ctx.quadraticCurveTo(unit * 0.35, unit * (0.08 + 0.04 * Math.sin(t / 8)), unit * 0.55, 0)
      ctx.quadraticCurveTo(unit * 0.35, -unit * (0.08 + 0.04 * Math.sin(t / 8)), unit * 0.08, 0)
      ctx.stroke()
    }
  }
  ctx.restore()
}
