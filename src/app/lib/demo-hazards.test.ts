import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { buildDemoHazardZones, DEMO_HAZARD_SITE, demoHazardFeatureCollection } from './seed/demo-hazards'
import { geometryCoversPoint } from './geo/point-in-geometry'

type Position = [number, number]

const zones = buildDemoHazardZones()
const polygonZones = zones.filter((zone) => zone.geometry.type === 'MultiPolygon')

function signedArea(ring: Position[]): number {
  let area = 0
  for (let k = 0; k < ring.length - 1; k++) area += ring[k][0] * ring[k + 1][1] - ring[k + 1][0] * ring[k][1]
  return area / 2
}

function segmentsCross(a: Position, b: Position, c: Position, d: Position): boolean {
  const orient = (p: Position, q: Position, r: Position) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]))
  const o1 = orient(a, b, c)
  const o2 = orient(a, b, d)
  const o3 = orient(c, d, a)
  const o4 = orient(c, d, b)
  return o1 !== o2 && o3 !== o4 && o1 !== 0 && o2 !== 0 && o3 !== 0 && o4 !== 0
}

/** Any proper crossing between non-adjacent segments of the given rings (spatially bucketed). */
function hasCrossing(rings: Position[][]): boolean {
  const cell = 0.0008
  const buckets = new Map<string, { ring: number; index: number }[]>()
  rings.forEach((ring, r) => {
    for (let k = 0; k < ring.length - 1; k++) {
      const [a, b] = [ring[k], ring[k + 1]]
      for (let x = Math.floor(Math.min(a[0], b[0]) / cell); x <= Math.floor(Math.max(a[0], b[0]) / cell); x++) {
        for (let y = Math.floor(Math.min(a[1], b[1]) / cell); y <= Math.floor(Math.max(a[1], b[1]) / cell); y++) {
          const key = `${x}|${y}`
          const list = buckets.get(key) ?? []
          list.push({ ring: r, index: k })
          buckets.set(key, list)
        }
      }
    }
  })
  for (const list of buckets.values()) {
    for (let p = 0; p < list.length; p++) {
      for (let q = p + 1; q < list.length; q++) {
        const s = list[p]
        const t = list[q]
        if (s.ring === t.ring) {
          const n = rings[s.ring].length - 1
          const gap = Math.abs(s.index - t.index)
          if (gap <= 1 || gap === n - 1) continue
        }
        const ringS = rings[s.ring]
        const ringT = rings[t.ring]
        if (segmentsCross(ringS[s.index], ringS[s.index + 1], ringT[t.index], ringT[t.index + 1])) return true
      }
    }
  }
  return false
}

describe('demo hazard layers', () => {
  test('has Low/Medium/High bands for every polygon hazard plus a fault trace', () => {
    for (const type of ['flood', 'liquefaction', 'landslide', 'erosion']) {
      const tiers = polygonZones.filter((zone) => zone.zone_type === type).map((zone) => zone.risk_level).sort()
      assert.deepEqual(tiers, ['zone_a', 'zone_b', 'zone_c'], type)
    }
    assert.ok(zones.some((zone) => zone.zone_type === 'fault_line' && zone.geometry.type === 'LineString'))
  })

  test('is deterministic and uses unique (name, zone_type) keys for idempotent upserts', () => {
    assert.equal(JSON.stringify(buildDemoHazardZones()), JSON.stringify(zones))
    assert.equal(new Set(zones.map((zone) => `${zone.name}|${zone.zone_type}`)).size, zones.length)
  })

  test('polygons are closed, wound outer-CCW / holes-CW and never self-intersect', () => {
    for (const zone of polygonZones) {
      const polygons = zone.geometry.coordinates as Position[][][]
      polygons.forEach((polygon) => {
        polygon.forEach((ring, index) => {
          assert.ok(ring.length >= 4, `${zone.name}: ring too short`)
          assert.deepEqual(ring[0], ring[ring.length - 1], `${zone.name}: ring not closed`)
          const area = signedArea(ring)
          assert.ok(index === 0 ? area > 0 : area < 0, `${zone.name}: ring ${index} wound the wrong way`)
        })
      })
      assert.equal(hasCrossing(polygons.flat()), false, `${zone.name}: rings cross`)
    }
  })

  // Each band is smoothed on its own, so shared edges can drift by a few metres
  // near three-way junctions; anything beyond a sliver means the bands overlap.
  test('bands of one hazard do not overlap beyond smoothing slivers', () => {
    for (const type of ['flood', 'liquefaction', 'landslide', 'erosion']) {
      const bands = polygonZones.filter((zone) => zone.zone_type === type)
      let samples = 0
      let overlaps = 0
      for (let lng = 121.065; lng < 121.13; lng += 0.0013) {
        for (let lat = 14.62; lat < 14.69; lat += 0.0013) {
          samples += 1
          if (bands.filter((zone) => geometryCoversPoint(zone.geometry, [lng, lat])).length > 1) overlaps += 1
        }
      }
      assert.ok(overlaps / samples < 0.005, `${type}: ${overlaps} of ${samples} samples overlap`)
    }
  })

  test('the demo site sits in medium flood and medium (zone B) liquefaction bands, matching its seeded assessment', () => {
    const at = (type: string) =>
      polygonZones.find((zone) => zone.zone_type === type && geometryCoversPoint(zone.geometry, DEMO_HAZARD_SITE))?.risk_level
    assert.equal(at('flood'), 'zone_b')
    assert.equal(at('liquefaction'), 'zone_b')
  })

  test('exports a FeatureCollection the GeoJSON importer can read', () => {
    const collection = demoHazardFeatureCollection()
    assert.equal(collection.features.length, zones.length)
    for (const feature of collection.features) {
      assert.ok(feature.properties.zone_type && feature.properties.risk_level && feature.properties.name)
    }
  })
})
