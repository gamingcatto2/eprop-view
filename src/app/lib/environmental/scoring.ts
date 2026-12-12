import { z } from 'zod'
import { createClient } from '@/app/lib/supabase/server'
import { computeRiskScore, riskBand, type ErosionLevel, type FaultLevel, type LiquefactionLevel } from './score-formula'

const HAZARD_NAMES: Record<string, string> = {
  fault_line: 'faults',
  liquefaction: 'liquefaction',
  erosion: 'erosion',
  flood: 'flooding',
  landslide: 'landslides',
  general: 'general hazards',
}

const FAULT_PLAIN: Record<FaultLevel, string> = {
  very_high: 'very close',
  high: 'close',
  moderate: 'at a moderate distance',
  low: 'fairly far away',
  none: 'far away',
}

const LIQUEFACTION_PLAIN: Record<LiquefactionLevel, string> = {
  zone_a: 'The site is in a high-risk liquefaction area, where the ground can turn soft during a strong earthquake.',
  zone_b: 'The site is in a medium-risk liquefaction area, where the ground may turn soft during a strong earthquake.',
  zone_c: 'The site is in a low-risk liquefaction area.',
  none: 'The site is not inside a mapped liquefaction area.',
}

const EROSION_PLAIN: Record<ErosionLevel, string> = {
  severe: 'Soil erosion is severe here.',
  moderate: 'Soil erosion is moderate here.',
  low: 'Soil erosion is low here.',
  negligible: 'Little or no soil erosion is expected here.',
}

/** Short, plain sentences for non-engineers. Exported for reuse; pure. */
export function buildPlainSummary(input: {
  projectName: string
  score: number
  fault: FaultLevel
  faultDistanceKm: number | null
  liquefaction: LiquefactionLevel
  erosion: ErosionLevel
  observedErosion: string | null
  flood: boolean | undefined
  coverage: string[]
}): string {
  const sentences: string[] = [
    `${input.projectName} scores ${input.score.toFixed(1)} out of 10 (${riskBand(input.score).toLowerCase()} risk).`,
  ]
  sentences.push(
    input.faultDistanceKm == null
      ? 'No fault line is mapped near this site.'
      : `The nearest mapped fault is ${input.faultDistanceKm.toFixed(1)} km away, which is ${FAULT_PLAIN[input.fault]}.`
  )
  sentences.push(LIQUEFACTION_PLAIN[input.liquefaction])
  sentences.push(EROSION_PLAIN[input.erosion])
  if (input.observedErosion) sentences.push(`The latest field observation recorded ${input.observedErosion} erosion.`)
  sentences.push(
    input.flood === undefined
      ? 'There is no flood map for this area.'
      : input.flood
        ? 'The site is inside a mapped flood zone.'
        : 'The site is outside the mapped flood zones.'
  )
  if (input.coverage.length === 0) {
    sentences.push('No hazard maps cover this area yet. That does not mean the site is safe. It means it has not been checked.')
  } else {
    const missing = Object.keys(HAZARD_NAMES).filter((type) => type !== 'general' && !input.coverage.includes(type))
    if (missing.length > 0) {
      sentences.push(
        `We have no maps for ${missing.map((type) => HAZARD_NAMES[type]).join(', ')}. A hazard with no map has not been checked, so it may still be present.`
      )
    }
  }
  sentences.push('This is a quick screening, not a full engineering assessment.')
  return sentences.join(' ')
}

const zoneSchema = z.object({
  id: z.string(),
  name: z.string(),
  zone_type: z.string(),
  risk_level: z.enum(['zone_a', 'zone_b', 'zone_c']),
  covers_site: z.boolean(),
  distance_m: z.number().finite().nonnegative().nullable(),
  is_active: z.boolean().default(true),
})
const contextSchema = z.object({
  project_id: z.string(),
  project_name: z.string(),
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  zones: z.array(zoneSchema),
  observed_erosion: z.enum(['none', 'minor', 'moderate', 'severe']).nullable(),
})

export interface RiskComputationResult {
  overall_risk_score: number
  fault_line_proximity: 'none' | 'low' | 'moderate' | 'high' | 'very_high'
  soil_liquefaction_risk: 'zone_a' | 'zone_b' | 'zone_c' | 'none'
  erosion_potential: 'severe' | 'moderate' | 'low' | 'negligible'
  overlappingZones: z.infer<typeof zoneSchema>[]
  /** Actual geometry memberships; a missing layer is not evidence of absence. */
  memberships: Record<string, boolean>
  coverage: string[]
  nearestFaultDistanceKm: number | null
  additional_analysis: string
}

/**
 * Project-defined decision-support formula, not an engineering safety standard.
 * Geometry answers come from PostGIS: ST_Distance(geography) measures distance to
 * the entire trace; ST_Covers handles boundaries, polygon holes and multipolygons.
 * https://postgis.net/docs/ST_Distance.html · https://postgis.net/docs/ST_Covers.html
 */
export async function computeProjectEnvironmentalRisk(projectId: string): Promise<RiskComputationResult> {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('project_hazard_context', { p_project_id: projectId })
  if (error) throw new Error(`Could not assess mapped hazards: ${error.message}`)
  const parsed = contextSchema.safeParse(data)
  if (!parsed.success) {
    throw new Error('Project geometry/coordinates or hazard context are unavailable. Record the real site coordinates and verify the GIS migration before assessing hazards.')
  }
  const context = parsed.data
  const zones = context.zones.filter((zone) => zone.is_active)
  const coverage = [...new Set(zones.map((zone) => zone.zone_type))].sort()
  const memberships: Record<string, boolean> = {}
  for (const type of coverage) memberships[type] = zones.some((zone) => zone.zone_type === type && zone.covers_site)
  const overlappingZones = zones.filter((zone) => zone.covers_site).sort((a, b) => a.id.localeCompare(b.id) || a.zone_type.localeCompare(b.zone_type))
  const faultDistances = zones.filter((zone) => zone.zone_type === 'fault_line' && zone.distance_m != null).map((zone) => zone.distance_m as number)
  const faultDistance = faultDistances.length ? Math.min(...faultDistances) / 1000 : null
  const fault: RiskComputationResult['fault_line_proximity'] = faultDistance == null ? 'none'
    : faultDistance < 1 ? 'very_high' : faultDistance < 5 ? 'high'
      : faultDistance < 15 ? 'moderate' : faultDistance < 30 ? 'low' : 'none'
  const ranks = ['none', 'zone_c', 'zone_b', 'zone_a'] as const
  let liquefaction: RiskComputationResult['soil_liquefaction_risk'] = 'none'
  let erosion: RiskComputationResult['erosion_potential'] = 'negligible'
  const erosionRanks = ['negligible', 'low', 'moderate', 'severe'] as const
  for (const zone of overlappingZones) {
    if (zone.zone_type === 'liquefaction' && ranks.indexOf(zone.risk_level) > ranks.indexOf(liquefaction)) liquefaction = zone.risk_level
    if (zone.zone_type === 'erosion') {
      const candidate = zone.risk_level === 'zone_a' ? 'severe' : zone.risk_level === 'zone_b' ? 'moderate' : 'low'
      if (erosionRanks.indexOf(candidate) > erosionRanks.indexOf(erosion)) erosion = candidate
    }
  }
  const observedErosion = context.observed_erosion === 'severe' ? 'severe' : context.observed_erosion === 'moderate' ? 'moderate' : context.observed_erosion === 'minor' ? 'low' : 'negligible'
  if (erosionRanks.indexOf(observedErosion) > erosionRanks.indexOf(erosion)) erosion = observedErosion
  const score = computeRiskScore({ fault, liquefaction, erosion, flood: Boolean(memberships.flood) })
  const summary = buildPlainSummary({
    projectName: context.project_name,
    score,
    fault,
    faultDistanceKm: faultDistance,
    liquefaction,
    erosion,
    observedErosion: context.observed_erosion,
    flood: memberships.flood,
    coverage,
  })
  return {
    overall_risk_score: score,
    fault_line_proximity: fault,
    soil_liquefaction_risk: liquefaction,
    erosion_potential: erosion,
    overlappingZones,
    memberships,
    coverage,
    nearestFaultDistanceKm: faultDistance,
    additional_analysis: summary,
  }
}
