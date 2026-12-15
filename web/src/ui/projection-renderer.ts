import { visualisationLooks, type VisualisationLook } from '../model.ts'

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

function tint(colour: string, target: number, amount: number): string {
  const channels = [1, 3, 5].map(i => {
    const channel = parseInt(colour.slice(i, i + 2), 16)
    return Math.round(channel + (target - channel) * amount).toString(16).padStart(2, '0')
  })
  return `#${channels.join('')}`
}

export function createPaletteSmoother() {
  let channels: number[][] = []
  return (target: string[], elapsed: number): string[] => {
    if (!target.length) { channels = []; return [] }
    const factor = 1 - Math.exp(-Math.max(0, Math.min(elapsed, 1000)) / 1200)
    const previous = channels
    channels = target.map((colour, i) => {
      const desired = [1, 3, 5].map(offset => parseInt(colour.slice(offset, offset + 2), 16))
      const start = previous[i % previous.length]
      return desired.map((value, channel) => start ? start[channel] + (value - start[channel]) * factor : value)
    })
    return channels.map(colour => `#${colour.map(channel => Math.round(channel).toString(16).padStart(2, '0')).join('')}`)
  }
}

function oilShape(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, phase: number, seed: number) {
  ctx.beginPath()
  for (let i = 0; i <= 32; i++) {
    const angle = i * Math.PI / 16
    const irregularity = 1 + 0.12 * Math.sin(3 * angle + seed + phase) +
      0.06 * Math.sin(5 * angle - phase * 0.7 + seed * 2)
    const px = x + Math.cos(angle) * rx * irregularity
    const py = y + Math.sin(angle) * ry * irregularity
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py)
  }
  ctx.closePath()
}

function oilProjection(ctx: CanvasRenderingContext2D, width: number, height: number, colours: string[], beat: number) {
  const unit = Math.min(width, height)
  const phase = beat * Math.PI * 2 / 96
  const colour = (i: number) => colours[i % colours.length]

  // Broad overlapping pools give the cellular details a continuously coloured surface.
  for (let i = 0; i < 9; i++) {
    const x = width * (0.5 + 0.52 * Math.cos(i * 2.4 + phase * (0.7 + i * 0.03)))
    const y = height * (0.5 + 0.52 * Math.sin(i * 1.7 + phase * (0.8 + i * 0.02)))
    const radius = Math.max(width, height) * (0.42 + 0.08 * Math.sin(phase + i))
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius)
    gradient.addColorStop(0, tint(colour(i), 255, 0.12))
    gradient.addColorStop(0.7, colour(i))
    gradient.addColorStop(1, tint(colour(i), 0, 0.2))
    ctx.globalAlpha = 0.42
    ctx.fillStyle = gradient
    oilShape(ctx, x, y, radius, radius * 0.8, phase * 0.6, i * 1.7)
    ctx.fill()
  }

  for (let i = 0; i < 40; i++) {
    const seed = i * 2.399963
    const x = width * (0.04 + 0.92 * ((i * 0.618034) % 1)) + unit * 0.045 * Math.sin(phase + seed)
    const y = height * (0.04 + 0.92 * ((i * 0.414214) % 1)) + unit * 0.045 * Math.cos(phase * 0.8 + seed)
    const radius = unit * (0.035 + 0.09 * ((i * 0.754878) % 1))
    const rx = radius * (1.1 + 0.15 * Math.sin(seed))
    const ry = radius * (0.85 + 0.15 * Math.cos(seed))
    const base = colour(i + 1)
    const gradient = ctx.createRadialGradient(x - rx * 0.2, y - ry * 0.25, 0, x, y, rx * 1.25)
    gradient.addColorStop(0, tint(base, 255, 0.4))
    gradient.addColorStop(0.48, tint(base, 255, 0.12))
    gradient.addColorStop(0.82, base)
    gradient.addColorStop(1, tint(base, 0, 0.45))
    ctx.globalAlpha = 0.7
    ctx.fillStyle = gradient
    oilShape(ctx, x, y, rx, ry, phase, seed)
    ctx.fill()
    ctx.globalAlpha = 0.45
    ctx.lineWidth = Math.max(1, unit * 0.0025)
    ctx.strokeStyle = tint(base, 0, 0.55)
    ctx.stroke()
    ctx.globalAlpha = 0.35
    ctx.strokeStyle = tint(base, 255, 0.6)
    ctx.lineWidth = Math.max(0.7, unit * 0.0015)
    oilShape(ctx, x, y, rx * 0.82, ry * 0.82, phase, seed)
    ctx.stroke()
  }
  ctx.globalAlpha = 1
}

function softBackground(ctx: CanvasRenderingContext2D, width: number, height: number, colours: string[], beat: number) {
  const color = (index: number) => colours[index % colours.length]
  const phase = beat * Math.PI * 2 / 128
  const base = ctx.createLinearGradient(0, 0, width, height)
  base.addColorStop(0, tint(color(0), 0, 0.35))
  base.addColorStop(0.5, tint(color(1), 0, 0.22))
  base.addColorStop(1, tint(color(2), 0, 0.35))
  ctx.fillStyle = base
  ctx.fillRect(0, 0, width, height)
  for (let i = 0; i < 4; i++) {
    const x = width * (0.5 + 0.4 * Math.sin(phase * (0.8 + i * 0.09) + i * 2.2))
    const y = height * (0.5 + 0.4 * Math.cos(phase * (0.7 + i * 0.08) + i * 1.7))
    const radius = Math.max(width, height) * 0.65
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius)
    gradient.addColorStop(0, `${tint(color(i), 255, 0.15)}99`)
    gradient.addColorStop(1, `${color(i)}00`)
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, width, height)
  }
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
  const t = beat * Math.PI * 2 * 0.4
  ctx.save()
  softBackground(ctx, width, height, colours, beat)
  if (state.look === 'background') {
    ctx.restore()
    return
  }
  if (state.look === 'flow') {
    oilProjection(ctx, width, height, colours, beat)
    ctx.restore()
    return
  }
  ctx.globalCompositeOperation = 'screen'
  if (state.look === 'aurora' || state.look === 'waves') {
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
      const phase = ((beat / 10 + i / 6) % 1 + 1) % 1
      ctx.globalAlpha = 0.55 * (1 - phase)
      ctx.strokeStyle = color(i); ctx.lineWidth = unit * 0.006
      ctx.beginPath(); ctx.ellipse(width * (0.5 + 0.06 * Math.sin(t / 40)), height * (0.5 + 0.05 * Math.cos(t / 35)), unit * phase * 0.9, unit * phase * 0.55, 0, 0, Math.PI * 2); ctx.stroke()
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
