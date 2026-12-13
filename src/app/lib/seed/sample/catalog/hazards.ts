import { buildDemoHazardZones } from '../../demo-hazards'
import { createRng } from '../core'
import type { SiteKey } from './sites'
import { SITES } from './sites'

/**
 * Geohazard layers for every sample site.
 *
 * The flagship (Northgate, Marikina) reuses the full NOAH-style generator in
 * `demo-hazards.ts`. Other sites get smaller seeded blobs, some covering the
 * site so the checklist auto-prefill and hazard context have something to find,
 * and one global (project-less) synthetic fault trace crosses Metro Manila.
 * None of this is survey data.
 */

type Position = [number, number]

export interface ZoneSpec {
  site: SiteKey | null
  name: string
  zone_type: 'fault_line' | 'liquefaction' | 'erosion' | 'flood' | 'landslide' | 'general'
  risk_level: 'zone_a' | 'zone_b' | 'zone_c'
  description: string
  geometry: { type: 'MultiPolygon'; coordinates: Position[][][] } | { type: 'LineString'; coordinates: Position[] }
  source_file: string
  source_format: 'geojson' | 'shapefile' | 'kml' | 'manual'
}

const NOTE = 'Synthetic sample layer, not survey data.'
const M_PER_DEG = 111_000

/** A closed, counter-clockwise, irregular ring around a centre. Radii in metres. */
function blobRing(center: Position, radiusM: number, seed: string, stretch = 1): Position[] {
  const rng = createRng(seed)
  const ring: Position[] = []
  const vertices = 28
  const lngScale = 1 / (M_PER_DEG * Math.cos((center[1] * Math.PI) / 180))
  for (let index = 0; index < vertices; index++) {
    const theta = (index / vertices) * Math.PI * 2
    const radius = radiusM * (0.82 + rng.next() * 0.3)
    ring.push([
      Number((center[0] + Math.cos(theta) * radius * lngScale).toFixed(6)),
      Number((center[1] + (Math.sin(theta) * radius * stretch) / M_PER_DEG).toFixed(6)),
    ])
  }
  ring.push(ring[0])
  return ring
}

const offset = (site: Position, eastM: number, northM: number): Position => [
  site[0] + eastM / (M_PER_DEG * Math.cos((site[1] * Math.PI) / 180)),
  site[1] + northM / M_PER_DEG,
]

interface BlobSpec {
  zone_type: ZoneSpec['zone_type']
  risk_level: ZoneSpec['risk_level']
  label: string
  /** Offset of the blob centre from the site, metres east and north. */
  east: number
  north: number
  radius: number
  stretch?: number
}

const SITE_BLOBS: Partial<Record<SiteKey, BlobSpec[]>> = {
  bayview: [
    { zone_type: 'general', risk_level: 'zone_b', label: 'Ground-shaking amplification — Moderate', east: 0, north: 0, radius: 900 },
  ],
  stamesa: [
    { zone_type: 'flood', risk_level: 'zone_b', label: 'Flood — Medium', east: 120, north: -80, radius: 700, stretch: 0.8 },
    { zone_type: 'liquefaction', risk_level: 'zone_b', label: 'Liquefaction — Medium', east: -200, north: 150, radius: 1100 },
  ],
  heritage: [
    { zone_type: 'erosion', risk_level: 'zone_c', label: 'Erosion — Low (drainage-related)', east: 60, north: 0, radius: 260 },
  ],
  lakeside: [
    { zone_type: 'flood', risk_level: 'zone_a', label: 'Flood — High (lakeshore)', east: 250, north: -200, radius: 1300, stretch: 0.7 },
    { zone_type: 'liquefaction', risk_level: 'zone_a', label: 'Liquefaction — High', east: 0, north: 0, radius: 1500 },
    { zone_type: 'erosion', risk_level: 'zone_b', label: 'Erosion — Medium (shoreline)', east: 600, north: -500, radius: 500 },
  ],
  antipolo: [
    { zone_type: 'landslide', risk_level: 'zone_a', label: 'Landslide — High', east: 80, north: 60, radius: 450, stretch: 1.4 },
    { zone_type: 'landslide', risk_level: 'zone_b', label: 'Landslide — Medium', east: -500, north: -300, radius: 600 },
    { zone_type: 'erosion', risk_level: 'zone_a', label: 'Erosion — High (cut slopes)', east: 0, north: 0, radius: 380 },
  ],
  parkside: [
    { zone_type: 'general', risk_level: 'zone_c', label: 'Ground-shaking amplification — Low', east: 0, north: 0, radius: 800 },
  ],
}

/** Approximate valley-fault alignment, drawn for the sample only. Not PHIVOLCS data. */
const GLOBAL_FAULT: Position[] = [
  [121.112, 14.742], [121.106, 14.705], [121.101, 14.672], [121.097, 14.641], [121.089, 14.611],
  [121.081, 14.582], [121.072, 14.551], [121.064, 14.521], [121.055, 14.488], [121.047, 14.455],
]

export const GLOBAL_ZONE_NAME = 'Sample valley fault trace (approximate)'

export function buildSampleZones(): ZoneSpec[] {
  const zones: ZoneSpec[] = []

  for (const zone of buildDemoHazardZones()) {
    zones.push({
      site: 'northgate',
      name: zone.name.replace(/^Demo /, 'Sample '),
      zone_type: zone.zone_type,
      risk_level: zone.risk_level,
      description: zone.description.replace('preview environment', 'sample dataset'),
      geometry: zone.geometry,
      source_file: 'demo-hazards-marikina.geojson',
      source_format: 'geojson',
    })
  }

  for (const site of SITES) {
    const blobs = SITE_BLOBS[site.key]
    if (!blobs) continue
    blobs.forEach((blob, index) => {
      const center = offset([site.lng, site.lat], blob.east, blob.north)
      zones.push({
        site: site.key,
        name: `Sample ${blob.label}`,
        zone_type: blob.zone_type,
        risk_level: blob.risk_level,
        description: `${blob.label} around ${site.name}. ${NOTE}`,
        geometry: { type: 'MultiPolygon', coordinates: [[blobRing(center, blob.radius, `${site.key}:${index}`, blob.stretch)]] },
        source_file: index % 2 === 0 ? `${site.key}-hazards.geojson` : `${site.key}-hazards.kml`,
        source_format: index % 2 === 0 ? 'geojson' : 'kml',
      })
    })
  }

  zones.push({
    site: null,
    name: GLOBAL_ZONE_NAME,
    zone_type: 'fault_line',
    risk_level: 'zone_a',
    description: `Approximate alignment of the valley fault system across eastern Metro Manila, drawn for testing. ${NOTE} Not PHIVOLCS data.`,
    geometry: { type: 'LineString', coordinates: GLOBAL_FAULT },
    source_file: 'regional-faults.shp',
    source_format: 'shapefile',
  })

  return zones
}
