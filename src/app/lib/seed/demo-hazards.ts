import type { SupabaseClient } from '@supabase/supabase-js'
import type { ZoneRiskLevel, ZoneType } from '@/app/types'

/**
 * Synthetic geohazard layers for the demo project (Marikina River).
 *
 * The shapes are generated, not surveyed: each hazard is a smooth score field
 * (distance to the real river centreline, a rough terrain trend and seeded
 * noise) classified into Low / Medium / High on a grid, traced into polygons
 * with holes and corner-smoothed. Bands of one hazard never overlap, so the
 * map reads like a NOAH-style hazard map instead of stacked boxes.
 *
 * River centreline: OpenStreetMap waterway "Marikina River", simplified to
 * ~60 m spacing. © OpenStreetMap contributors, ODbL.
 *
 * Pure and deterministic apart from seedDemoHazardZones, which writes.
 */

type Position = [number, number]

export interface DemoHazardZone {
  name: string
  zone_type: ZoneType
  risk_level: ZoneRiskLevel
  description: string
  geometry:
    | { type: 'MultiPolygon'; coordinates: Position[][][] }
    | { type: 'LineString'; coordinates: Position[] }
}

export const DEMO_HAZARD_SITE: Position = [121.0945, 14.6507]

export const MARIKINA_RIVER: Position[] = [
  [121.11153, 14.69303], [121.11124, 14.69124], [121.11117, 14.68978], [121.11124, 14.68922], [121.11163, 14.688],
  [121.11219, 14.6853], [121.11212, 14.68465], [121.11167, 14.6834], [121.11017, 14.6809], [121.10888, 14.67879],
  [121.10858, 14.67829], [121.10796, 14.67728], [121.10662, 14.67579], [121.10588, 14.67525], [121.10502, 14.67449],
  [121.10369, 14.67276], [121.10325, 14.67232], [121.10024, 14.67006], [121.09932, 14.66921], [121.09892, 14.66828],
  [121.09867, 14.66735], [121.09887, 14.66683], [121.09874, 14.66611], [121.0984, 14.66515], [121.09805, 14.66429],
  [121.09779, 14.66378], [121.09744, 14.66319], [121.09689, 14.66262], [121.09644, 14.66206], [121.09621, 14.6615],
  [121.09601, 14.66095], [121.09593, 14.66041], [121.09599, 14.65987], [121.09616, 14.65865], [121.09624, 14.65777],
  [121.0963, 14.65715], [121.09634, 14.65634], [121.09623, 14.65571], [121.09606, 14.65515], [121.0956, 14.65435],
  [121.09501, 14.65376], [121.09423, 14.65333], [121.09342, 14.65301], [121.09259, 14.65274], [121.09126, 14.65235],
  [121.09012, 14.65155], [121.08946, 14.65086], [121.0892, 14.65003], [121.08918, 14.6489], [121.08941, 14.64768],
  [121.08959, 14.64686], [121.08977, 14.64592], [121.08995, 14.64527], [121.09027, 14.64453], [121.09111, 14.64287],
  [121.0915, 14.64176], [121.09172, 14.6406], [121.09222, 14.63905], [121.0926, 14.63789], [121.09315, 14.63555],
  [121.09342, 14.63422], [121.09364, 14.63298], [121.09372, 14.63196], [121.09395, 14.63048], [121.09404, 14.62991],
  [121.09415, 14.62905], [121.09411, 14.62821], [121.09403, 14.6271], [121.0937, 14.62597], [121.09342, 14.62529],
  [121.09304, 14.62467], [121.09241, 14.62428], [121.09121, 14.62422], [121.09038, 14.6245], [121.08884, 14.62574],
  [121.08772, 14.62694], [121.08722, 14.62757], [121.08625, 14.62886], [121.08565, 14.62957], [121.08504, 14.62998],
  [121.08437, 14.63025], [121.0838, 14.63019], [121.0834, 14.6298], [121.08314, 14.62927], [121.08288, 14.62849],
  [121.08266, 14.62787], [121.08234, 14.62648], [121.08205, 14.62546], [121.08182, 14.62442], [121.08187, 14.62328],
  [121.0818, 14.62247], [121.08151, 14.62108], [121.08132, 14.62051], [121.08124, 14.62033],
]

/** Synthetic fault trace ~2 km east of the site. Not a mapped PHIVOLCS trace. */
const DEMO_FAULT: Position[] = [
  [121.1118, 14.618], [121.1129, 14.6301], [121.1134, 14.6412], [121.1149, 14.6524],
  [121.1158, 14.6633], [121.1171, 14.6748], [121.1183, 14.6869],
]

// ── Grid ────────────────────────────────────────────────────────────────────
const BOUNDS = { west: 121.062, east: 121.13, south: 14.618, north: 14.692 }
const CELL_M = 50
const M_PER_DEG_LAT = 110_600
const M_PER_DEG_LNG = 111_320 * Math.cos((14.65 * Math.PI) / 180)
const COLS = Math.round(((BOUNDS.east - BOUNDS.west) * M_PER_DEG_LNG) / CELL_M)
const ROWS = Math.round(((BOUNDS.north - BOUNDS.south) * M_PER_DEG_LAT) / CELL_M)

/** Grid vertex (gx, gy) → [lng, lat]. Cell (i, j) spans vertices i..i+1, j..j+1. */
function toLngLat(gx: number, gy: number): Position {
  const lng = BOUNDS.west + (gx * CELL_M) / M_PER_DEG_LNG
  const lat = BOUNDS.south + (gy * CELL_M) / M_PER_DEG_LAT
  return [Number(lng.toFixed(6)), Number(lat.toFixed(6))]
}

/** Metres east/north of the site for the centre of cell (i, j). */
function cellMetres(i: number, j: number): { x: number; y: number } {
  const lng = BOUNDS.west + ((i + 0.5) * CELL_M) / M_PER_DEG_LNG
  const lat = BOUNDS.south + ((j + 0.5) * CELL_M) / M_PER_DEG_LAT
  return { x: (lng - DEMO_HAZARD_SITE[0]) * M_PER_DEG_LNG, y: (lat - DEMO_HAZARD_SITE[1]) * M_PER_DEG_LAT }
}

const RIVER_M = MARIKINA_RIVER.map(([lng, lat]) => ({
  x: (lng - DEMO_HAZARD_SITE[0]) * M_PER_DEG_LNG,
  y: (lat - DEMO_HAZARD_SITE[1]) * M_PER_DEG_LAT,
}))

function distanceToRiver(x: number, y: number): number {
  let best = Infinity
  for (let k = 0; k < RIVER_M.length - 1; k++) {
    const a = RIVER_M[k]
    const b = RIVER_M[k + 1]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)))
    best = Math.min(best, Math.hypot(x - (a.x + t * dx), y - (a.y + t * dy)))
  }
  return best
}

// ── Seeded value noise ──────────────────────────────────────────────────────
function hash(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return (h >>> 0) / 4294967295
}

function valueNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = x - ix
  const fy = y - iy
  const sx = fx * fx * (3 - 2 * fx)
  const sy = fy * fy * (3 - 2 * fy)
  const top = hash(ix, iy, seed) + (hash(ix + 1, iy, seed) - hash(ix, iy, seed)) * sx
  const bottom = hash(ix, iy + 1, seed) + (hash(ix + 1, iy + 1, seed) - hash(ix, iy + 1, seed)) * sx
  return top + (bottom - top) * sy
}

/** Fractal noise in roughly [-1, 1]; `scaleM` is the largest feature size in metres. */
function fbm(x: number, y: number, seed: number, scaleM: number): number {
  let total = 0
  let amplitude = 1
  let norm = 0
  for (let octave = 0; octave < 4; octave++) {
    const scale = scaleM / 2 ** octave
    total += amplitude * (valueNoise(x / scale, y / scale, seed + octave * 31) * 2 - 1)
    norm += amplitude
    amplitude *= 0.5
  }
  return total / norm
}

// ── Hazard fields → level grid (0 none, 1 low, 2 medium, 3 high) ────────────
type Field = (cell: { x: number; y: number; river: number }) => number

function classify(field: Field, thresholds: [number, number, number], rivers: Float64Array): Uint8Array {
  const levels = new Uint8Array(COLS * ROWS)
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < COLS; i++) {
      const { x, y } = cellMetres(i, j)
      const value = field({ x, y, river: rivers[j * COLS + i] }) - edgeFade(x, y, i, j)
      levels[j * COLS + i] = value >= thresholds[2] ? 3 : value >= thresholds[1] ? 2 : value >= thresholds[0] ? 1 : 0
    }
  }
  return levels
}

const at = (grid: Uint8Array, i: number, j: number) => (i < 0 || j < 0 || i >= COLS || j >= ROWS ? 0 : grid[j * COLS + i])

/** 3×3 majority filter: drops single-cell specks and ragged teeth. */
function majority(grid: Uint8Array): Uint8Array {
  const out = new Uint8Array(grid)
  const counts = [0, 0, 0, 0]
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < COLS; i++) {
      counts.fill(0)
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) counts[at(grid, i + di, j + dj)]++
      let best = grid[j * COLS + i]
      for (let level = 0; level < 4; level++) if (counts[level] > counts[best]) best = level
      out[j * COLS + i] = best
    }
  }
  return out
}

/**
 * Remove "saddles": 2×2 blocks where one level touches itself only diagonally.
 * Without them every boundary vertex has one way out, so traced rings never
 * touch themselves or each other and the polygons stay valid (ST_IsValid).
 */
function removeSaddles(grid: Uint8Array): void {
  for (let pass = 0; pass < 50; pass++) {
    let changed = false
    for (let j = 0; j < ROWS - 1; j++) {
      for (let i = 0; i < COLS - 1; i++) {
        const a = grid[j * COLS + i]
        const b = grid[j * COLS + i + 1]
        const c = grid[(j + 1) * COLS + i]
        const d = grid[(j + 1) * COLS + i + 1]
        if (a === d && b !== a && c !== a) {
          grid[j * COLS + i + 1] = a
          changed = true
        } else if (b === c && a !== b && d !== b) {
          grid[j * COLS + i] = b
          changed = true
        }
      }
    }
    if (!changed) return
  }
}

// ── Tracing ─────────────────────────────────────────────────────────────────
type Ring = Position[] // grid coordinates, closed implicitly

function signedArea(ring: Ring): number {
  let area = 0
  for (let k = 0; k < ring.length; k++) {
    const [x1, y1] = ring[k]
    const [x2, y2] = ring[(k + 1) % ring.length]
    area += x1 * y2 - x2 * y1
  }
  return area / 2
}

function containsPoint(ring: Ring, [px, py]: Position): boolean {
  let inside = false
  for (let k = 0, l = ring.length - 1; k < ring.length; l = k++) {
    const [xi, yi] = ring[k]
    const [xj, yj] = ring[l]
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** Boundary rings of the cells at `level`, interior on the left (outer CCW, holes CW). */
function traceRings(grid: Uint8Array, level: number): Ring[] {
  const next = new Map<number, number>()
  const key = (x: number, y: number) => y * (COLS + 1) + x
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < COLS; i++) {
      if (grid[j * COLS + i] !== level) continue
      if (at(grid, i, j - 1) !== level) next.set(key(i, j), key(i + 1, j))
      if (at(grid, i + 1, j) !== level) next.set(key(i + 1, j), key(i + 1, j + 1))
      if (at(grid, i, j + 1) !== level) next.set(key(i + 1, j + 1), key(i, j + 1))
      if (at(grid, i - 1, j) !== level) next.set(key(i, j + 1), key(i, j))
    }
  }
  const rings: Ring[] = []
  for (const start of [...next.keys()]) {
    if (!next.has(start)) continue
    const ring: Ring = []
    let current = start
    while (next.has(current)) {
      ring.push([current % (COLS + 1), Math.floor(current / (COLS + 1))])
      const following = next.get(current)!
      next.delete(current)
      current = following
    }
    rings.push(ring)
  }
  return rings
}

function dropCollinear(ring: Ring): Ring {
  return ring.filter((point, k) => {
    const prev = ring[(k - 1 + ring.length) % ring.length]
    const nextPoint = ring[(k + 1) % ring.length]
    return (point[0] - prev[0]) * (nextPoint[1] - point[1]) !== (point[1] - prev[1]) * (nextPoint[0] - point[0])
  })
}

/** Chaikin corner cutting on a closed ring. */
function chaikin(ring: Ring, iterations: number): Ring {
  let current = ring
  for (let n = 0; n < iterations; n++) {
    const out: Ring = []
    for (let k = 0; k < current.length; k++) {
      const [x1, y1] = current[k]
      const [x2, y2] = current[(k + 1) % current.length]
      out.push([0.75 * x1 + 0.25 * x2, 0.75 * y1 + 0.25 * y2], [0.25 * x1 + 0.75 * x2, 0.25 * y1 + 0.75 * y2])
    }
    current = out
  }
  return current
}

/** Douglas–Peucker on an open polyline, keeping both ends. Tolerance in cells. */
function simplifyLine(points: Ring, tolerance: number): Ring {
  if (points.length < 3) return points
  const [ax, ay] = points[0]
  const [bx, by] = points[points.length - 1]
  const length = Math.hypot(bx - ax, by - ay) || 1
  let farthest = 0
  let index = 0
  for (let k = 1; k < points.length - 1; k++) {
    const distance = Math.abs((bx - ax) * (ay - points[k][1]) - (ax - points[k][0]) * (by - ay)) / length
    if (distance > farthest) {
      farthest = distance
      index = k
    }
  }
  if (farthest <= tolerance) return [points[0], points[points.length - 1]]
  return [...simplifyLine(points.slice(0, index + 1), tolerance).slice(0, -1), ...simplifyLine(points.slice(index), tolerance)]
}

/** Simplify a closed ring by splitting it at the vertex farthest from its start. */
function simplifyRing(ring: Ring, tolerance: number): Ring {
  let split = 0
  let farthest = 0
  ring.forEach(([x, y], k) => {
    const distance = Math.hypot(x - ring[0][0], y - ring[0][1])
    if (distance > farthest) {
      farthest = distance
      split = k
    }
  })
  const first = simplifyLine(ring.slice(0, split + 1), tolerance)
  const second = simplifyLine([...ring.slice(split), ring[0]], tolerance)
  const simplified = [...first.slice(0, -1), ...second.slice(0, -1)]
  return simplified.length >= 4 ? simplified : ring
}

function closeAndProject(ring: Ring): Position[] {
  const projected = ring.map(([x, y]) => toLngLat(x, y))
  return [...projected, projected[0]]
}

/** Polygons (outer + holes) for one level, in lng/lat, smoothed. */
function levelPolygons(grid: Uint8Array, level: number): Position[][][] {
  const rings = traceRings(grid, level).map(dropCollinear).filter((ring) => ring.length >= 4)
  const outers = rings.filter((ring) => signedArea(ring) > 0).map((ring) => ({ ring, area: signedArea(ring), holes: [] as Ring[] }))
  rings
    .filter((ring) => signedArea(ring) < 0)
    .forEach((hole) => {
      // Hole vertices sit on grid points no outer ring passes through, so a
      // quarter-cell nudge tests containment without landing on an edge.
      const probe: Position = [hole[0][0] + 0.25, hole[0][1] + 0.25]
      const owner = outers.filter((outer) => containsPoint(outer.ring, probe)).sort((a, b) => a.area - b.area)[0]
      owner?.holes.push(hole)
    })
  return outers
    .sort((a, b) => b.area - a.area)
    .map((outer) => [outer.ring, ...outer.holes].map((ring) => closeAndProject(simplifyRing(chaikin(ring, 2), 0.06))))
}

// ── Hazard definitions ──────────────────────────────────────────────────────
const LEVEL_TIER: Record<1 | 2 | 3, { tier: ZoneRiskLevel; label: string }> = {
  1: { tier: 'zone_c', label: 'Low' },
  2: { tier: 'zone_b', label: 'Medium' },
  3: { tier: 'zone_a', label: 'High' },
}

const clamp01 = (value: number) => Math.max(0, Math.min(1, value))

/** Fades every field out before the grid edge, along a ragged margin, so no layer ends on a straight line. */
function edgeFade(x: number, y: number, i: number, j: number): number {
  const edgeM = Math.min(i, j, COLS - 1 - i, ROWS - 1 - j) * CELL_M
  return 1.3 * clamp01((600 - edgeM + 250 * fbm(x, y, 7, 600)) / 600)
}

const HAZARDS: { type: ZoneType; label: string; field: Field; thresholds: [number, number, number] }[] = [
  {
    type: 'flood',
    label: 'Flood',
    // Floodplain falls off with distance from the channel, faster on the rising
    // east bank, broken up by low-lying pockets and slightly higher ground.
    field: ({ x, y, river }) =>
      1 - river / (x > 0 ? 1500 : 1900) + 0.45 * fbm(x, y, 11, 900) + 0.22 * fbm(x, y, 13, 280) +
      0.5 * clamp01(fbm(x, y, 12, 650) - 0.15),
    thresholds: [0.38, 0.62, 0.88],
  },
  {
    type: 'liquefaction',
    label: 'Liquefaction',
    // Loose alluvium across the valley floor, thinning onto the east slopes.
    field: ({ x, y, river }) =>
      1 - river / 2500 - 0.3 * clamp01((x - 1600) / 1500) + 0.4 * fbm(x, y, 21, 1400) + 0.15 * fbm(x, y, 22, 320),
    thresholds: [0.4, 0.66, 0.92],
  },
  {
    type: 'landslide',
    label: 'Landslide',
    // Steeper ground on the eastern foothills and the western terrace edge.
    field: ({ x, y }) =>
      Math.max((x - 1900) / 1400, (-x - 2000) / 1200) + 0.6 * fbm(x, y, 31, 800) + 0.22 * fbm(x, y, 32, 240),
    thresholds: [0.05, 0.35, 0.65],
  },
  {
    type: 'erosion',
    label: 'Erosion',
    // Scour along the river banks plus sheet erosion on the slopes.
    field: ({ x, y, river }) =>
      Math.max(Math.exp(-river / 320), 0.75 * clamp01((x - 1900) / 1500)) + 0.38 * fbm(x, y, 41, 550) +
      0.15 * fbm(x, y, 42, 200),
    thresholds: [0.32, 0.58, 0.85],
  },
]

const SOURCE_NOTE =
  'Synthetic demo layer generated around the Marikina River for the preview environment. Not survey data. River centreline © OpenStreetMap contributors.'

let cached: DemoHazardZone[] | null = null

/** Every demo hazard zone: one MultiPolygon per hazard and level, plus the fault trace. */
export function buildDemoHazardZones(): DemoHazardZone[] {
  if (cached) return cached
  const rivers = new Float64Array(COLS * ROWS)
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < COLS; i++) {
      const { x, y } = cellMetres(i, j)
      rivers[j * COLS + i] = distanceToRiver(x, y)
    }
  }

  const zones: DemoHazardZone[] = []
  for (const hazard of HAZARDS) {
    const grid = majority(majority(classify(hazard.field, hazard.thresholds, rivers)))
    removeSaddles(grid)
    for (const level of [1, 2, 3] as const) {
      const polygons = levelPolygons(grid, level)
      if (polygons.length === 0) continue
      zones.push({
        name: `Demo ${hazard.label.toLowerCase()} hazard — ${LEVEL_TIER[level].label}`,
        zone_type: hazard.type,
        risk_level: LEVEL_TIER[level].tier,
        description: `${LEVEL_TIER[level].label} ${hazard.label.toLowerCase()} susceptibility. ${SOURCE_NOTE}`,
        geometry: { type: 'MultiPolygon', coordinates: polygons },
      })
    }
  }

  zones.push({
    name: 'Demo fault trace',
    zone_type: 'fault_line',
    risk_level: 'zone_a',
    description: `Synthetic active-fault trace for the demo, about 2 km east of the site. ${SOURCE_NOTE}`,
    geometry: { type: 'LineString', coordinates: DEMO_FAULT },
  })

  cached = zones
  return zones
}

/** The demo layers as one GeoJSON FeatureCollection, ready for the layer importer. */
export function demoHazardFeatureCollection() {
  return {
    type: 'FeatureCollection' as const,
    features: buildDemoHazardZones().map((zone) => ({
      type: 'Feature' as const,
      properties: { name: zone.name, zone_type: zone.zone_type, risk_level: zone.risk_level, description: zone.description },
      geometry: zone.geometry,
    })),
  }
}

/**
 * Upsert the demo layers onto a project. Idempotent: the RPC conflicts on
 * (project, name, zone_type), so re-running refreshes the same rows.
 * Returns how many zones were written.
 */
export async function seedDemoHazardZones(supabase: SupabaseClient, projectId: string): Promise<number> {
  let written = 0
  for (const zone of buildDemoHazardZones()) {
    const { error } = await supabase.rpc('upsert_geospatial_zone', {
      p_project_id: projectId,
      p_name: zone.name,
      p_zone_type: zone.zone_type,
      p_risk_level: zone.risk_level,
      p_geojson: JSON.stringify(zone.geometry),
      p_description: zone.description,
      p_source_file: 'demo-hazards-marikina.geojson',
      p_source_format: 'manual',
    })
    if (error) throw new Error(`Could not write "${zone.name}": ${error.message}`)
    written += 1
  }
  return written
}
