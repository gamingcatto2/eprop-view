import { createRng } from './core'
import type { DefectGeometry, Pt } from './catalog/defects'
import type { SceneSpec } from './dataset'

/**
 * Generated inspection photographs.
 *
 * Each image is an SVG scene rasterised by sharp: a procedural surface
 * (concrete, brick, hollow block or painted steel), lighting and moisture, and
 * the defects drawn from the very geometry stored for the detections and
 * annotations, so the app's boxes and outlines land on the visible damage.
 * A corner badge marks every image as sample data.
 */

const BASE: Record<SceneSpec['material'], [number, number, number]> = {
  concrete: [176, 174, 168],
  masonry: [156, 92, 70],
  block: [190, 186, 176],
  steel: [112, 124, 118],
}

function rgb([r, g, b]: [number, number, number], delta = 0): string {
  const clampByte = (value: number) => Math.max(0, Math.min(255, Math.round(value + delta)))
  return `rgb(${clampByte(r)},${clampByte(g)},${clampByte(b)})`
}

const pathD = (points: Pt[], width: number, height: number, close = false) =>
  points.map((point, index) => `${index === 0 ? 'M' : 'L'}${(point.x * width).toFixed(1)} ${(point.y * height).toFixed(1)}`).join(' ') + (close ? ' Z' : '')

function surfacePattern(scene: SceneSpec, width: number, height: number): string {
  const rng = createRng(`surface:${scene.seed}`)
  const parts: string[] = []
  if (scene.material === 'masonry') {
    const course = 34
    const brick = 112
    for (let row = 0; row * course < height; row++) {
      const offset = row % 2 === 0 ? 0 : brick / 2
      for (let x = -offset; x < width; x += brick) {
        const tone = rng.range(-18, 14)
        parts.push(`<rect x="${x + 3}" y="${row * course + 3}" width="${brick - 6}" height="${course - 6}" fill="${rgb(BASE.masonry, tone)}" opacity="0.92"/>`)
      }
    }
  } else if (scene.material === 'block') {
    const rowHeight = 96
    const blockWidth = 196
    for (let row = 0; row * rowHeight < height; row++) {
      const offset = row % 2 === 0 ? 0 : blockWidth / 2
      for (let x = -offset; x < width; x += blockWidth) {
        parts.push(`<rect x="${x + 4}" y="${row * rowHeight + 4}" width="${blockWidth - 8}" height="${rowHeight - 8}" fill="${rgb(BASE.block, rng.range(-10, 8))}" opacity="0.6"/>`)
      }
    }
  } else if (scene.material === 'concrete') {
    // Formwork panel joints and tie holes.
    for (let y = 240; y < height; y += 240 + rng.int(-20, 20)) {
      parts.push(`<line x1="0" y1="${y}" x2="${width}" y2="${y + rng.range(-3, 3)}" stroke="rgba(60,58,54,0.18)" stroke-width="2"/>`)
    }
    for (let index = 0; index < 6; index++) {
      parts.push(`<circle cx="${rng.range(60, width - 60)}" cy="${rng.range(60, height - 60)}" r="${rng.range(5, 9)}" fill="rgba(70,68,64,0.35)"/>`)
    }
  } else {
    // Painted steel: plate edges and bolt heads.
    parts.push(`<rect x="0" y="${height * 0.38}" width="${width}" height="${height * 0.24}" fill="${rgb(BASE.steel, -14)}"/>`)
    for (let x = 80; x < width; x += 160) {
      parts.push(`<circle cx="${x}" cy="${height * 0.42}" r="9" fill="${rgb(BASE.steel, -30)}"/><circle cx="${x}" cy="${height * 0.58}" r="9" fill="${rgb(BASE.steel, -30)}"/>`)
    }
  }
  return parts.join('')
}

function lightingOverlay(scene: SceneSpec, width: number, height: number): string {
  switch (scene.lighting) {
    case 'flash':
      return `<rect width="${width}" height="${height}" fill="url(#flash)"/>`
    case 'direct_sun':
      return `<rect width="${width}" height="${height}" fill="url(#sun)"/><polygon points="0,${height * 0.7} ${width * 0.45},${height} 0,${height}" fill="rgba(20,20,30,0.22)"/>`
    case 'low_light':
      return `<rect width="${width}" height="${height}" fill="rgba(10,12,20,0.38)"/>`
    default:
      return `<rect width="${width}" height="${height}" fill="url(#diffuse)"/>`
  }
}

function moistureOverlay(scene: SceneSpec, width: number, height: number): string {
  const rng = createRng(`moisture:${scene.seed}`)
  if (scene.surface === 'wet') {
    return `<rect width="${width}" height="${height}" fill="rgba(30,34,40,0.18)"/>` +
      Array.from({ length: 5 }, () => `<ellipse cx="${rng.range(0, width)}" cy="${rng.range(height * 0.5, height)}" rx="${rng.range(80, 220)}" ry="${rng.range(30, 90)}" fill="rgba(25,28,32,0.2)" filter="url(#soft)"/>`).join('')
  }
  if (scene.surface === 'efflorescence') {
    return Array.from({ length: 4 }, () => `<ellipse cx="${rng.range(0, width)}" cy="${rng.range(height * 0.55, height)}" rx="${rng.range(60, 160)}" ry="${rng.range(20, 60)}" fill="rgba(250,250,244,0.35)" filter="url(#soft)"/>`).join('')
  }
  if (scene.surface === 'debris') {
    return Array.from({ length: 40 }, () => `<circle cx="${rng.range(0, width)}" cy="${rng.range(height * 0.78, height)}" r="${rng.range(2, 7)}" fill="rgba(90,84,76,0.6)"/>`).join('')
  }
  return ''
}

/** Subdivide a path and jitter it sideways by a few pixels, so cracks look torn rather than drawn. */
function roughen(path: Pt[], width: number, height: number, stroke: number, rng: ReturnType<typeof createRng>): [number, number][] {
  const out: [number, number][] = []
  const amplitude = Math.min(5, 1.2 + stroke * 0.5)
  for (let index = 0; index < path.length - 1; index++) {
    const ax = path[index].x * width
    const ay = path[index].y * height
    const bx = path[index + 1].x * width
    const by = path[index + 1].y * height
    const length = Math.hypot(bx - ax, by - ay) || 1
    const nx = -(by - ay) / length
    const ny = (bx - ax) / length
    const steps = Math.max(2, Math.round(length / 9))
    for (let step = 0; step < steps; step++) {
      const t = step / steps
      const offset = index === 0 && step === 0 ? 0 : rng.range(-amplitude, amplitude)
      out.push([ax + (bx - ax) * t + nx * offset, ay + (by - ay) * t + ny * offset])
    }
  }
  const last = path[path.length - 1]
  out.push([last.x * width, last.y * height])
  return out
}

function drawDefect(defect: DefectGeometry, width: number, height: number, seed: string): string {
  const rng = createRng(`draw:${seed}`)
  switch (defect.kind) {
    case 'crack':
    case 'stepped_crack': {
      const stroke = defect.strokePx ?? 2
      const points = roughen(defect.path!, width, height, stroke, rng)
      const halo = `<path d="${points.map((point, index) => `${index ? 'L' : 'M'}${point[0].toFixed(1)} ${point[1].toFixed(1)}`).join(' ')}" stroke="rgba(235,232,224,0.3)" stroke-width="${stroke + 4}" fill="none" stroke-linejoin="round" filter="url(#soft)"/>`
      // Taper: thin at the tips, widest in the middle, with jitter along the way.
      const segments = points.slice(1).map((point, index) => {
        const t = index / (points.length - 1)
        const widthAt = Math.max(0.8, stroke * (0.35 + 0.75 * Math.sin(Math.PI * t)) * rng.range(0.8, 1.15))
        const previous = points[index]
        return `<line x1="${previous[0].toFixed(1)}" y1="${previous[1].toFixed(1)}" x2="${point[0].toFixed(1)}" y2="${point[1].toFixed(1)}" stroke="rgba(20,18,16,0.9)" stroke-width="${widthAt.toFixed(2)}" stroke-linecap="round"/>`
      })
      const branches = Array.from({ length: 3 }, () => {
        const from = points[rng.int(Math.floor(points.length * 0.2), Math.floor(points.length * 0.8))]
        const angle = rng.range(0, Math.PI * 2)
        const length = rng.range(18, 60)
        const mid: [number, number] = [from[0] + Math.cos(angle) * length * 0.5 + rng.range(-4, 4), from[1] + Math.sin(angle) * length * 0.5 + rng.range(-4, 4)]
        const end: [number, number] = [from[0] + Math.cos(angle) * length, from[1] + Math.sin(angle) * length]
        return `<path d="M${from[0].toFixed(1)} ${from[1].toFixed(1)} L${mid[0].toFixed(1)} ${mid[1].toFixed(1)} L${end[0].toFixed(1)} ${end[1].toFixed(1)}" stroke="rgba(25,23,21,0.6)" stroke-width="${Math.max(0.7, stroke * 0.25).toFixed(2)}" fill="none" stroke-linecap="round"/>`
      })
      return halo + segments.join('') + branches.join('')
    }
    case 'map_cracking':
      return defect.branches!
        .map((branch) => {
          const points = roughen(branch, width, height, defect.strokePx ?? 1.5, rng)
          return `<path d="${points.map((point, index) => `${index ? 'L' : 'M'}${point[0].toFixed(1)} ${point[1].toFixed(1)}`).join(' ')}" stroke="rgba(28,26,24,0.72)" stroke-width="${defect.strokePx ?? 1.5}" fill="none" stroke-linejoin="round"/>`
        })
        .join('')
    case 'spalling': {
      const outline = pathD(defect.outline, width, height, true)
      const { x, y, width: w, height: h } = defect.bbox
      const cy = (y + h / 2) * height
      const aggregate = Array.from({ length: 34 }, () => {
        const px = (x + rng.range(0.15, 0.85) * w) * width
        const py = (y + rng.range(0.15, 0.85) * h) * height
        const grey = rng.int(96, 150)
        return `<ellipse cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" rx="${rng.range(3, 9).toFixed(1)}" ry="${rng.range(2, 6).toFixed(1)}" transform="rotate(${rng.int(0, 180)} ${px.toFixed(1)} ${py.toFixed(1)})" fill="rgb(${grey},${grey - 4},${grey - 10})" stroke="rgba(30,28,26,0.35)" stroke-width="1"/>`
      }).join('')
      const bars = w * width > 180
        ? `<line x1="${(x + w * 0.1) * width}" y1="${cy - 14}" x2="${(x + w * 0.9) * width}" y2="${cy - 10}" stroke="rgb(120,62,28)" stroke-width="9" stroke-linecap="round"/>` +
          `<line x1="${(x + w * 0.12) * width}" y1="${cy + 22}" x2="${(x + w * 0.88) * width}" y2="${cy + 26}" stroke="rgb(110,58,26)" stroke-width="9" stroke-linecap="round"/>`
        : ''
      return `<path d="${outline}" fill="rgba(20,18,16,0.35)" transform="translate(4 6)" filter="url(#soft)"/>` +
        `<path d="${outline}" fill="rgb(122,117,108)" stroke="rgba(40,36,32,0.85)" stroke-width="3" stroke-linejoin="bevel"/>` +
        `<path d="${outline}" fill="rgba(0,0,0,0.4)" filter="url(#grain)"/>` + aggregate + bars
    }
    case 'corrosion': {
      const outline = pathD(defect.outline, width, height, true)
      const { x, y, width: w, height: h } = defect.bbox
      const streaks = Array.from({ length: 6 }, () => {
        const sx = (x + rng.range(0.2, 0.8) * w) * width
        const sy = (y + h * 0.8) * height
        return `<line x1="${sx.toFixed(1)}" y1="${sy.toFixed(1)}" x2="${(sx + rng.range(-6, 6)).toFixed(1)}" y2="${(sy + rng.range(40, 140)).toFixed(1)}" stroke="rgba(140,70,25,0.45)" stroke-width="${rng.range(3, 8).toFixed(1)}" filter="url(#soft)"/>`
      }).join('')
      return `<path d="${outline}" fill="rgba(150,78,30,0.72)" filter="url(#stain)"/>` +
        `<path d="${outline}" fill="rgba(95,45,18,0.35)" filter="url(#grain)"/>` + streaks
    }
    case 'efflorescence':
      return `<path d="${pathD(defect.outline, width, height, true)}" fill="rgba(252,252,246,0.82)" filter="url(#stain)"/>`
    case 'leakage': {
      const { x, y, width: w, height: h } = defect.bbox
      const drips = Array.from({ length: 5 }, () => {
        const sx = (x + rng.range(0.15, 0.85) * w) * width
        return `<line x1="${sx.toFixed(1)}" y1="${(y * height).toFixed(1)}" x2="${(sx + rng.range(-4, 4)).toFixed(1)}" y2="${((y + h) * height + rng.range(10, 60)).toFixed(1)}" stroke="rgba(40,38,36,0.4)" stroke-width="${rng.range(6, 14).toFixed(1)}" filter="url(#soft)"/>`
      }).join('')
      return `<path d="${pathD(defect.outline, width, height, true)}" fill="rgba(50,48,44,0.48)" filter="url(#stain)"/>` + drips
    }
    case 'deformation': {
      const path = defect.path!
      const beam = [...path.map((point) => ({ x: point.x, y: point.y - 0.12 })).reverse(), ...path]
      return `<path d="${pathD(beam, width, height, true)}" fill="rgba(150,148,142,0.85)"/>` +
        `<path d="${pathD(path, width, height)}" stroke="rgba(30,28,26,0.75)" stroke-width="4" fill="none"/>`
    }
    default:
      return ''
  }
}

function referenceTarget(width: number, height: number, seed: string): string {
  const rng = createRng(`target:${seed}`)
  const size = Math.round(width * 0.17)
  const x = Math.round(width * 0.06)
  const y = Math.round(height * 0.62)
  const modules = 21
  const cell = (size - 24) / modules
  const cells: string[] = []
  for (let row = 0; row < modules; row++) {
    for (let col = 0; col < modules; col++) {
      const finder = (row < 7 && col < 7) || (row < 7 && col >= modules - 7) || (row >= modules - 7 && col < 7)
      const on = finder ? row % 6 === 0 || col % 6 === 0 || (row % 7 >= 2 && row % 7 <= 4 && col % 7 >= 2 && col % 7 <= 4) || col === modules - 1 || col === modules - 7 || row === modules - 1 || row === modules - 7 : rng.chance(0.45)
      if (on) cells.push(`<rect x="${(x + 12 + col * cell).toFixed(1)}" y="${(y + 12 + row * cell).toFixed(1)}" width="${cell.toFixed(1)}" height="${cell.toFixed(1)}" fill="#111"/>`)
    }
  }
  return `<g transform="rotate(-4 ${x + size / 2} ${y + size / 2})"><rect x="${x}" y="${y}" width="${size}" height="${size + 26}" fill="#fafafa" stroke="#222" stroke-width="2"/>${cells.join('')}` +
    `<text x="${x + size / 2}" y="${y + size + 18}" font-family="DejaVu Sans, Arial, sans-serif" font-size="15" text-anchor="middle" fill="#222">150 mm</text></g>`
}

/** Air voids (bugholes) typical of cast concrete. */
function pores(scene: SceneSpec, width: number, height: number): string {
  const rng = createRng(`pores:${scene.seed}`)
  return Array.from({ length: 140 }, () => {
    const x = rng.range(0, width)
    const y = rng.range(0, height)
    const r = rng.range(0.8, 3.2)
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}" fill="rgba(55,52,48,${rng.range(0.25, 0.6).toFixed(2)})"/>`
  }).join('')
}

export function sceneSvg(scene: SceneSpec): string {
  const { width, height } = scene
  const tone = createRng(`tone:${scene.seed}`).range(-10, 10)
  const base = BASE[scene.material]
  const decoy = scene.decoy
    ? `<line x1="${scene.decoy.x * width}" y1="${(scene.decoy.y + scene.decoy.height / 2) * height}" x2="${(scene.decoy.x + scene.decoy.width) * width}" y2="${(scene.decoy.y + scene.decoy.height / 2) * height + 2}" stroke="rgba(40,38,34,0.55)" stroke-width="3"/>`
    : ''

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <filter id="grain" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="${Math.abs(Math.round(tone * 7)) + 3}" result="noise"/>
      <feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.55 0"/>
      <feComposite in2="SourceGraphic" operator="in"/>
    </filter>
    <filter id="mottle" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.006" numOctaves="3" seed="${Math.abs(Math.round(tone * 13)) + 5}"/>
      <feColorMatrix type="matrix" values="0 0 0 0 0.1  0 0 0 0 0.1  0 0 0 0 0.1  0 0 0 0.45 0"/>
    </filter>
    <filter id="speckle" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="turbulence" baseFrequency="0.45" numOctaves="1" seed="${Math.abs(Math.round(tone * 3)) + 11}"/>
      <feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 -2.2 1.1"/>
      <feComposite in2="SourceGraphic" operator="in"/>
    </filter>
    <filter id="soft"><feGaussianBlur stdDeviation="3"/></filter>
    <filter id="stain"><feGaussianBlur stdDeviation="9"/></filter>
    <radialGradient id="flash" cx="50%" cy="48%" r="65%">
      <stop offset="0%" stop-color="rgb(255,255,250)" stop-opacity="0.28"/>
      <stop offset="70%" stop-color="rgb(0,0,0)" stop-opacity="0.05"/>
      <stop offset="100%" stop-color="rgb(0,0,0)" stop-opacity="0.45"/>
    </radialGradient>
    <linearGradient id="sun" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="rgb(255,248,225)" stop-opacity="0.3"/>
      <stop offset="100%" stop-color="rgb(255,248,225)" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="diffuse" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="rgb(255,255,255)" stop-opacity="0.08"/>
      <stop offset="100%" stop-color="rgb(0,0,0)" stop-opacity="0.12"/>
    </linearGradient>
  </defs>
  <rect width="${width}" height="${height}" fill="${rgb(scene.material === 'masonry' ? [196, 190, 178] : base, tone)}"/>
  ${surfacePattern(scene, width, height)}
  <rect width="${width}" height="${height}" fill="#000" filter="url(#mottle)"/>
  <rect width="${width}" height="${height}" fill="${rgb(base, tone)}" opacity="0.55" filter="url(#grain)"/>
  <rect width="${width}" height="${height}" fill="#fff" opacity="0.35" filter="url(#speckle)"/>
  ${scene.material === 'concrete' || scene.material === 'block' ? pores(scene, width, height) : ''}
  ${moistureOverlay(scene, width, height)}
  ${decoy}
  ${scene.defects.map((defect, index) => drawDefect(defect, width, height, `${scene.seed}:${index}`)).join('\n  ')}
  ${scene.reference ? referenceTarget(width, height, scene.seed) : ''}
  ${lightingOverlay(scene, width, height)}
  <g>
    <rect x="${width - 196}" y="${height - 44}" width="180" height="30" rx="4" fill="rgba(15,23,42,0.72)"/>
    <text x="${width - 106}" y="${height - 23}" font-family="DejaVu Sans, Arial, sans-serif" font-size="15" font-weight="600" text-anchor="middle" fill="#f8fafc">SAMPLE · ePropView</text>
  </g>
</svg>`
}

export async function renderScene(scene: SceneSpec): Promise<Buffer> {
  const { default: sharp } = await import('sharp')
  return sharp(Buffer.from(sceneSvg(scene))).jpeg({ quality: 80 }).toBuffer()
}
