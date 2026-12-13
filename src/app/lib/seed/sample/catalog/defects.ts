import { clamp, createRng, round } from '../core'

/**
 * Defect geometry shared by the photo renderer, the AI detections and the
 * annotations. Everything is in normalised image coordinates (0..1), the same
 * convention as `src/app/lib/annotation/geometry.ts`, so the boxes and
 * polygons drawn in the app sit exactly on the defects in the pictures.
 */

export interface Pt {
  x: number
  y: number
}

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

export type DefectKind =
  | 'crack'
  | 'map_cracking'
  | 'stepped_crack'
  | 'spalling'
  | 'corrosion'
  | 'efflorescence'
  | 'leakage'
  | 'deformation'

export interface DefectGeometry {
  kind: DefectKind
  /** Centre line for linear defects (cracks, deformation). */
  path?: Pt[]
  /** Extra short paths for crack networks. */
  branches?: Pt[][]
  /** Outline for area defects, and the band around linear ones. */
  outline: Pt[]
  bbox: Box
  /** Drawn stroke width in pixels at 1280 px wide, for cracks. */
  strokePx?: number
}

export interface DefectPreset {
  kind: DefectKind
  /** Rough centre (0..1). */
  at: [number, number]
  /** Size relative to the frame (0..1). */
  size: number
  /** Direction in degrees for linear defects (0 = right, 90 = down). */
  angle?: number
  /** Crack width in mm, which also sets the stroke. */
  widthMm?: number
  seed: string
}

const r4 = (value: number) => round(clamp(value, 0, 1), 4)

function boundsOf(points: Pt[], pad = 0.012): Box {
  const xs = points.map((point) => point.x)
  const ys = points.map((point) => point.y)
  const x = clamp(Math.min(...xs) - pad, 0, 1)
  const y = clamp(Math.min(...ys) - pad, 0, 1)
  const right = clamp(Math.max(...xs) + pad, 0, 1)
  const bottom = clamp(Math.max(...ys) + pad, 0, 1)
  return { x: r4(x), y: r4(y), width: r4(right - x), height: r4(bottom - y) }
}

/** A wandering polyline: the shape of a real crack, not a ruler line. */
function crackPath(preset: DefectPreset, stepJitter = 0.35): Pt[] {
  const rng = createRng(preset.seed)
  const steps = 14
  const angle = ((preset.angle ?? 60) * Math.PI) / 180
  const length = preset.size
  const start = { x: preset.at[0] - (Math.cos(angle) * length) / 2, y: preset.at[1] - (Math.sin(angle) * length) / 2 }
  const points: Pt[] = [start]
  let heading = angle
  for (let step = 1; step <= steps; step++) {
    heading = angle + clamp(heading - angle + rng.range(-stepJitter, stepJitter), -0.55, 0.55)
    const previous = points[points.length - 1]
    points.push({
      x: r4(previous.x + (Math.cos(heading) * length) / steps),
      y: r4(previous.y + (Math.sin(heading) * length) / steps),
    })
  }
  return points
}

/** Monotone staircase for masonry: alternating bed and head joints. */
function steppedPath(preset: DefectPreset): Pt[] {
  const rng = createRng(preset.seed)
  const points: Pt[] = []
  let x = preset.at[0] - preset.size / 2
  let y = preset.at[1] - preset.size / 2
  points.push({ x: r4(x), y: r4(y) })
  const steps = 7
  for (let step = 0; step < steps; step++) {
    x += (preset.size / steps) * rng.range(0.7, 1.2)
    points.push({ x: r4(x), y: r4(y) })
    y += (preset.size / steps) * rng.range(0.7, 1.2)
    points.push({ x: r4(x), y: r4(y) })
  }
  return points
}

/**
 * A closed band around a polyline, offset by half a width on each side. The
 * paths above are x- or y-monotone with bounded turning, so the band is simple.
 */
function bandAround(path: Pt[], half: number): Pt[] {
  const left: Pt[] = []
  const right: Pt[] = []
  path.forEach((point, index) => {
    const prev = path[Math.max(0, index - 1)]
    const next = path[Math.min(path.length - 1, index + 1)]
    const dx = next.x - prev.x
    const dy = next.y - prev.y
    const length = Math.hypot(dx, dy) || 1
    const nx = (-dy / length) * half
    const ny = (dx / length) * half
    left.push({ x: r4(point.x + nx), y: r4(point.y + ny) })
    right.push({ x: r4(point.x - nx), y: r4(point.y - ny) })
  })
  return [...left, ...right.reverse()]
}

/** Irregular blob outline (spalls, stains). */
function blob(preset: DefectPreset, vertices = 12, roughness = 0.28, stretchY = 1): Pt[] {
  const rng = createRng(preset.seed)
  const points: Pt[] = []
  for (let index = 0; index < vertices; index++) {
    const theta = (index / vertices) * Math.PI * 2
    const radius = (preset.size / 2) * (1 - roughness / 2 + rng.next() * roughness)
    points.push({
      x: r4(preset.at[0] + Math.cos(theta) * radius * 0.75),
      y: r4(preset.at[1] + Math.sin(theta) * radius * stretchY),
    })
  }
  return points
}

const WIDTH_TO_PX = 4.2 // drawn pixels per mm at the 1280 px sample resolution

export function buildDefect(preset: DefectPreset): DefectGeometry {
  switch (preset.kind) {
    case 'crack': {
      const path = crackPath(preset)
      const strokePx = clamp((preset.widthMm ?? 0.4) * WIDTH_TO_PX, 1.4, 12)
      return { kind: 'crack', path, outline: bandAround(path, 0.008), bbox: boundsOf(path), strokePx }
    }
    case 'stepped_crack': {
      const path = steppedPath(preset)
      const strokePx = clamp((preset.widthMm ?? 1) * WIDTH_TO_PX, 1.4, 12)
      return { kind: 'stepped_crack', path, outline: bandAround(path, 0.009), bbox: boundsOf(path), strokePx }
    }
    case 'map_cracking': {
      const rng = createRng(preset.seed)
      const branches: Pt[][] = []
      for (let index = 0; index < 9; index++) {
        branches.push(
          crackPath(
            {
              ...preset,
              seed: `${preset.seed}:${index}`,
              size: preset.size * rng.range(0.25, 0.45),
              angle: rng.range(0, 180),
              at: [preset.at[0] + rng.range(-0.3, 0.3) * preset.size, preset.at[1] + rng.range(-0.3, 0.3) * preset.size],
            },
            0.5
          )
        )
      }
      const all = branches.flat()
      const bbox = boundsOf(all)
      const outline = [
        { x: bbox.x, y: bbox.y },
        { x: r4(bbox.x + bbox.width), y: bbox.y },
        { x: r4(bbox.x + bbox.width), y: r4(bbox.y + bbox.height) },
        { x: bbox.x, y: r4(bbox.y + bbox.height) },
      ]
      const strokePx = clamp((preset.widthMm ?? 0.2) * WIDTH_TO_PX, 1.2, 4)
      return { kind: 'map_cracking', branches, outline, bbox, strokePx }
    }
    case 'deformation': {
      // A sagging soffit line across most of the frame.
      const rng = createRng(preset.seed)
      const path: Pt[] = []
      for (let index = 0; index <= 12; index++) {
        const t = index / 12
        path.push({
          x: r4(preset.at[0] - preset.size / 2 + t * preset.size),
          y: r4(preset.at[1] + Math.sin(t * Math.PI) * preset.size * 0.08 + rng.range(-0.002, 0.002)),
        })
      }
      return { kind: 'deformation', path, outline: bandAround(path, 0.02), bbox: boundsOf(path, 0.03), strokePx: 10 }
    }
    case 'leakage': {
      const outline = blob(preset, 14, 0.4, 1.7)
      return { kind: 'leakage', outline, bbox: boundsOf(outline, 0.005) }
    }
    case 'corrosion': {
      const outline = blob(preset, 12, 0.45, 1.3)
      return { kind: 'corrosion', outline, bbox: boundsOf(outline, 0.005) }
    }
    case 'efflorescence': {
      const outline = blob(preset, 14, 0.5, 0.9)
      return { kind: 'efflorescence', outline, bbox: boundsOf(outline, 0.005) }
    }
    case 'spalling':
    default: {
      const outline = blob(preset, 11, 0.35, 1)
      return { kind: 'spalling', outline, bbox: boundsOf(outline, 0.005) }
    }
  }
}

/** The database damage type a defect kind is classified as. */
export function damageTypeOf(kind: DefectKind): 'crack' | 'corrosion' | 'spalling' | 'deformation' | 'leakage' {
  switch (kind) {
    case 'crack':
    case 'map_cracking':
    case 'stepped_crack':
      return 'crack'
    case 'corrosion':
      return 'corrosion'
    case 'deformation':
      return 'deformation'
    case 'leakage':
    case 'efflorescence':
      return 'leakage'
    default:
      return 'spalling'
  }
}

/** Annotations store cracks as polygons and area defects as boxes (the app's convention). */
export function annotationGeometryOf(defect: DefectGeometry): { geometry_kind: 'polygon' | 'box'; polygon: Pt[] | null; bbox: Box | null } {
  const linear = defect.kind === 'crack' || defect.kind === 'stepped_crack'
  return linear
    ? { geometry_kind: 'polygon', polygon: defect.outline, bbox: null }
    : { geometry_kind: 'box', polygon: null, bbox: defect.bbox }
}
