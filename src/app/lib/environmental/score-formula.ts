/**
 * Pure environmental risk formula — no Supabase, no I/O. Shared by the server
 * GIS screening (scoring.ts) and the live analysis panel so both always agree.
 *
 * Project-defined decision-support formula, not an engineering safety standard.
 */

export type FaultLevel = 'none' | 'low' | 'moderate' | 'high' | 'very_high'
export type LiquefactionLevel = 'none' | 'zone_c' | 'zone_b' | 'zone_a'
export type ErosionLevel = 'negligible' | 'low' | 'moderate' | 'severe'

export interface RiskInputs {
  fault: FaultLevel
  liquefaction: LiquefactionLevel
  erosion: ErosionLevel
  /** Site lies inside a mapped flood zone. */
  flood: boolean
}

export const FAULT_POINTS: Record<FaultLevel, number> = { none: 1, low: 2.5, moderate: 5, high: 7.5, very_high: 9.5 }
export const LIQUEFACTION_POINTS: Record<LiquefactionLevel, number> = { none: 1, zone_c: 3.5, zone_b: 6, zone_a: 9 }
export const EROSION_POINTS: Record<ErosionLevel, number> = { negligible: 1, low: 3, moderate: 6, severe: 9 }
export const FLOOD_POINTS = { no: 1.5, yes: 8.5 } as const

export const WEIGHTS = { fault: 0.4, liquefaction: 0.3, erosion: 0.15, flood: 0.15 } as const

export function clampRound(score: number): number {
  return Number(Math.min(10, Math.max(0, score)).toFixed(1))
}

export interface BreakdownRow {
  factor: 'fault' | 'liquefaction' | 'erosion' | 'flood'
  label: string
  level: string
  points: number
  weight: number
  contribution: number
}

export function scoreBreakdown(inputs: RiskInputs): BreakdownRow[] {
  const floodKey = inputs.flood ? 'yes' : 'no'
  return [
    { factor: 'fault', label: 'Fault proximity', level: inputs.fault, points: FAULT_POINTS[inputs.fault], weight: WEIGHTS.fault },
    { factor: 'liquefaction', label: 'Liquefaction', level: inputs.liquefaction, points: LIQUEFACTION_POINTS[inputs.liquefaction], weight: WEIGHTS.liquefaction },
    { factor: 'erosion', label: 'Erosion', level: inputs.erosion, points: EROSION_POINTS[inputs.erosion], weight: WEIGHTS.erosion },
    { factor: 'flood', label: 'Flood', level: floodKey, points: FLOOD_POINTS[floodKey], weight: WEIGHTS.flood },
  ].map((row) => ({ ...row, contribution: row.points * row.weight }) as BreakdownRow)
}

/** Weighted 0–10 score, clamped and rounded to one decimal. */
export function computeRiskScore(inputs: RiskInputs): number {
  return clampRound(scoreBreakdown(inputs).reduce((sum, row) => sum + row.contribution, 0))
}

/** Lowest score the formula can produce (every factor at its safest level) ≈ 1.1. */
export const MIN_RISK_SCORE = computeRiskScore({ fault: 'none', liquefaction: 'none', erosion: 'negligible', flood: false })
/** Highest score the formula can produce ≈ 9.1. */
export const MAX_RISK_SCORE = computeRiskScore({ fault: 'very_high', liquefaction: 'zone_a', erosion: 'severe', flood: true })

export type RiskBand = 'Low' | 'Moderate' | 'High' | 'Critical'

/** Same thresholds as components/shared/risk-score.tsx. */
export const RISK_BANDS: { band: RiskBand; range: string }[] = [
  { band: 'Low', range: '< 4' },
  { band: 'Moderate', range: '4 – 6' },
  { band: 'High', range: '6 – 8' },
  { band: 'Critical', range: '≥ 8' },
]

export function riskBand(score: number): RiskBand {
  if (score >= 8) return 'Critical'
  if (score >= 6) return 'High'
  if (score >= 4) return 'Moderate'
  return 'Low'
}
