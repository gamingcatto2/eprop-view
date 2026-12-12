'use client'

import { useEffect, useMemo, useState } from 'react'
import { Info } from 'lucide-react'
import { useEnvironmentalRisk, useGeospatialZones, useProfile } from '@/app/lib/queries'
import { useUpsertEnvironmentalRisk } from '@/app/lib/mutations'
import { hasCapability } from '@/app/lib/role-utils'
import { RiskScore } from '@/components/shared/risk-score'
import { Button } from '@/components/ui/button'
import {
  computeRiskScore,
  MIN_RISK_SCORE,
  RISK_BANDS,
  riskBand,
  scoreBreakdown,
} from '@/app/lib/environmental/score-formula'
import type { GeospatialZone } from '@/app/types'

type AnalysisPanelProps = {
  projectId: string
  /** Project site as [lng, lat]; used to default the flood answer from mapped flood zones. */
  site?: [number, number]
}

type Position = [number, number]

function pointInRing([x, y]: Position, ring: number[][]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

function pointInPolygon(point: Position, rings: number[][][]): boolean {
  if (!rings.length || !pointInRing(point, rings[0])) return false
  return !rings.slice(1).some((hole) => pointInRing(point, hole))
}

function siteInZone(point: Position, zone: GeospatialZone): boolean {
  const geom = zone.geom
  if (!geom) return false
  if (geom.type === 'Polygon') return pointInPolygon(point, geom.coordinates as number[][][])
  if (geom.type === 'MultiPolygon') {
    return (geom.coordinates as number[][][][]).some((polygon) => pointInPolygon(point, polygon))
  }
  return false
}

const faultLineOptions = [
  { value: 'none', label: 'None (safe distance)' },
  { value: 'low', label: 'Low proximity' },
  { value: 'moderate', label: 'Moderate proximity' },
  { value: 'high', label: 'High proximity' },
  { value: 'very_high', label: 'Very high (near active fault)' },
] as const

const liquefactionOptions = [
  { value: 'none', label: 'None' },
  { value: 'zone_a', label: 'Zone A — High susceptibility' },
  { value: 'zone_b', label: 'Zone B — Moderate susceptibility' },
  { value: 'zone_c', label: 'Zone C — Low susceptibility' },
] as const

const erosionOptions = [
  { value: 'negligible', label: 'Negligible' },
  { value: 'low', label: 'Low' },
  { value: 'moderate', label: 'Moderate' },
  { value: 'severe', label: 'Severe' },
] as const

const floodOptions = [
  { value: 'no', label: 'No — outside mapped flood zones' },
  { value: 'yes', label: 'Yes — inside a mapped flood zone' },
] as const

type FaultValue = (typeof faultLineOptions)[number]['value']
type LiquefactionValue = (typeof liquefactionOptions)[number]['value']
type ErosionValue = (typeof erosionOptions)[number]['value']

const levelLabels: Record<string, string> = {
  ...Object.fromEntries(faultLineOptions.map((o) => [`fault:${o.value}`, o.label])),
  ...Object.fromEntries(liquefactionOptions.map((o) => [`liquefaction:${o.value}`, o.label])),
  ...Object.fromEntries(erosionOptions.map((o) => [`erosion:${o.value}`, o.label])),
  'flood:yes': 'In flood zone',
  'flood:no': 'Not in flood zone',
}

type FloodAnswer = { value: boolean; source: 'saved' | 'gis' | 'manual' }

/**
 * environmental_risks has no flood column, so recover the flood answer from a
 * stored score: it is the one that reproduces the score from the other factors.
 */
function inferFloodFromScore(
  score: number | null | undefined,
  base: { fault: FaultValue; liquefaction: LiquefactionValue; erosion: ErosionValue }
): boolean | null {
  if (score == null) return null
  const saved = Number(score)
  const withFlood = computeRiskScore({ ...base, flood: true })
  const withoutFlood = computeRiskScore({ ...base, flood: false })
  if (withFlood === withoutFlood) return null
  if (saved === withFlood) return true
  if (saved === withoutFlood) return false
  return null
}

const selectClass =
  'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none disabled:opacity-60 disabled:cursor-not-allowed'

export function AnalysisPanel({ projectId, site }: AnalysisPanelProps) {
  const { data: profile } = useProfile()
  const { data: risk, isLoading, isError } = useEnvironmentalRisk(projectId)
  const { data: zones } = useGeospatialZones(projectId)
  const upsertRisk = useUpsertEnvironmentalRisk()

  const canAssess = hasCapability(profile?.role, 'envrisk:assess')

  const [faultLine, setFaultLine] = useState<FaultValue>('none')
  const [liquefaction, setLiquefaction] = useState<LiquefactionValue>('zone_c')
  const [erosion, setErosion] = useState<ErosionValue>('low')
  /** null = follow the mapped flood-zone default. */
  const [floodOverride, setFloodOverride] = useState<FloodAnswer | null>(null)
  const [analysis, setAnalysis] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [isAutoCalculating, setIsAutoCalculating] = useState(false)

  // Reset form cleanly whenever projectId or risk data changes (fixes stale state bug!)
  useEffect(() => {
    setError(null)
    setSuccess(null)
    if (!risk) {
      setFloodOverride(null)
      setFaultLine('none')
      setLiquefaction('zone_c')
      setErosion('low')
      setAnalysis('')
      return
    }
    const savedFlood = inferFloodFromScore(risk.overall_risk_score, {
      fault: risk.fault_line_proximity,
      liquefaction: risk.soil_liquefaction_risk,
      erosion: risk.erosion_potential,
    })
    setFloodOverride(savedFlood == null ? null : { value: savedFlood, source: 'saved' })
    setFaultLine(risk.fault_line_proximity)
    setLiquefaction(risk.soil_liquefaction_risk)
    setErosion(risk.erosion_potential)
    setAnalysis(risk.additional_analysis ?? '')
  }, [projectId, risk])

  const siteLng = site?.[0]
  const siteLat = site?.[1]
  const activeFloodZones = useMemo(
    () => (zones ?? []).filter((zone) => zone.zone_type === 'flood' && zone.is_active !== false),
    [zones]
  )
  // Default the flood answer from the site's membership in active mapped flood zones.
  const floodDefault = useMemo(() => {
    if (siteLng == null || siteLat == null) return false
    return activeFloodZones.some((zone) => siteInZone([siteLng, siteLat], zone))
  }, [activeFloodZones, siteLng, siteLat])
  const flood = floodOverride?.value ?? floodDefault

  const inputs = { fault: faultLine, liquefaction, erosion, flood }
  const breakdown = scoreBreakdown(inputs)
  const liveScore = computeRiskScore(inputs)
  const savedScore = risk?.overall_risk_score
  const savedDiffers = savedScore != null && Number(savedScore) !== liveScore

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!canAssess) {
      setError('Engineer or Admin permissions are required to update environmental risk assessments.')
      return
    }
    setError(null)
    setSuccess(null)

    try {
      await upsertRisk.mutateAsync({
        project_id: projectId,
        fault_line_proximity: faultLine,
        soil_liquefaction_risk: liquefaction,
        erosion_potential: erosion,
        overall_risk_score: liveScore,
        additional_analysis: analysis,
        assessed_date: new Date().toISOString(),
      })
      setSuccess('Assessment saved.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the assessment.')
    }
  }

  if (isLoading) {
    return <div className="bg-white p-6 rounded-lg border border-slate-200 h-72 animate-pulse" />
  }

  if (isError) {
    return (
      <div className="bg-white p-6 rounded-lg border border-red-200 text-red-700 text-sm">
        Failed to load environmental analysis.
      </div>
    )
  }

  const handleAutoCalculate = async () => {
    if (!canAssess) return
    setIsAutoCalculating(true)
    setError(null)
    setSuccess(null)
    try {
      const { calculateAndApplyProjectRisk } = await import('@/app/actions/environmental')
      const updated = await calculateAndApplyProjectRisk(projectId)
      setFaultLine(updated.fault_line_proximity)
      setLiquefaction(updated.soil_liquefaction_risk)
      setErosion(updated.erosion_potential)
      setAnalysis(updated.additional_analysis ?? '')
      // The server scored flood from PostGIS membership; recover that answer from its score.
      const gisFlood = inferFloodFromScore(updated.overall_risk_score, {
        fault: updated.fault_line_proximity,
        liquefaction: updated.soil_liquefaction_risk,
        erosion: updated.erosion_potential,
      })
      if (gisFlood != null) setFloodOverride({ value: gisFlood, source: 'gis' })
      setSuccess('GIS hazard layers analyzed and risk score updated.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'GIS calculation failed.')
    } finally {
      setIsAutoCalculating(false)
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-white p-5 sm:p-6 rounded-lg border border-slate-200 space-y-5 flex flex-col min-w-0"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-slate-900">Site Suitability &amp; Hazard Analysis</h2>
          <p className="text-xs text-slate-500">
            Last assessed:{' '}
            <strong className="font-semibold text-slate-700">
              {risk?.assessed_date ? new Date(risk.assessed_date).toLocaleDateString() : 'Not yet assessed'}
            </strong>
          </p>
        </div>
        <RiskScore score={liveScore} />
      </div>

      <div className="rounded-lg bg-slate-50 border border-slate-200 p-3.5 text-xs text-slate-600 space-y-1.5">
        <div className="flex items-center gap-1.5 font-semibold text-slate-800">
          <Info className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
          <span>How this score is calculated</span>
        </div>
        <p className="leading-relaxed">
          Data comes from uploaded GIS hazard layers (faults, liquefaction, erosion, flood) combined with engineer review.
          The <strong>0–10 risk score</strong> weights: <strong>Fault 40%</strong>, <strong>Liquefaction 30%</strong>,{' '}
          <strong>Erosion 15%</strong>, and <strong>Flood 15%</strong>. Higher means riskier. The score updates as you
          change the answers below.
        </p>
        {canAssess && (
          <div className="pt-1">
            <button
              type="button"
              onClick={handleAutoCalculate}
              disabled={isAutoCalculating}
              className="text-xs font-semibold bg-primary/10 text-primary hover:bg-primary hover:text-white px-3 py-1.5 rounded-lg transition-colors border border-primary/20 min-h-[34px]"
            >
              {isAutoCalculating ? 'Calculating from GIS…' : 'Auto-calculate from GIS layers'}
            </button>
          </div>
        )}
      </div>

      <div className="space-y-4">
        <div>
          <label htmlFor="env-fault" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Fault line proximity (40% weight)
          </label>
          <select
            id="env-fault"
            value={faultLine}
            disabled={!canAssess}
            onChange={(event) => setFaultLine(event.target.value as FaultValue)}
            className={selectClass}
          >
            {faultLineOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="env-liquefaction" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Soil liquefaction risk (30% weight)
          </label>
          <select
            id="env-liquefaction"
            value={liquefaction}
            disabled={!canAssess}
            onChange={(event) => setLiquefaction(event.target.value as LiquefactionValue)}
            className={selectClass}
          >
            {liquefactionOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="env-erosion" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Erosion potential (15% weight)
            </label>
            <select
              id="env-erosion"
              value={erosion}
              disabled={!canAssess}
              onChange={(event) => setErosion(event.target.value as ErosionValue)}
              className={selectClass}
            >
              {erosionOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="env-flood" className="block text-xs font-semibold text-slate-700 mb-1.5">
              In a mapped flood zone? (15% weight)
            </label>
            <select
              id="env-flood"
              value={flood ? 'yes' : 'no'}
              disabled={!canAssess}
              onChange={(event) => setFloodOverride({ value: event.target.value === 'yes', source: 'manual' })}
              className={selectClass}
            >
              {floodOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-slate-500">
              {floodOverride?.source === 'manual'
                ? 'Set manually.'
                : floodOverride?.source === 'gis'
                  ? 'From the GIS calculation.'
                  : floodOverride?.source === 'saved'
                    ? 'From the saved assessment.'
                    : activeFloodZones.length > 0
                  ? `From the flood map: the site is ${floodDefault ? 'inside' : 'outside'} a mapped flood zone.`
                  : 'No flood map for this area, so this defaults to No.'}
            </p>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 overflow-hidden">
          <div className="flex items-center justify-between gap-3 bg-slate-50 px-3 py-2 border-b border-slate-200">
            <span className="text-xs font-semibold text-slate-700">Overall risk score (calculated, read-only)</span>
            <output
              htmlFor="env-fault env-liquefaction env-erosion env-flood"
              aria-live="polite"
              className="text-sm font-bold text-slate-900 tabular-nums"
            >
              {liveScore.toFixed(1)} / 10 · {riskBand(liveScore)}
            </output>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[11px] text-slate-600">
              <thead className="text-left text-slate-500">
                <tr>
                  <th scope="col" className="px-3 py-1.5 font-semibold">Factor</th>
                  <th scope="col" className="px-3 py-1.5 font-semibold">Level</th>
                  <th scope="col" className="px-3 py-1.5 font-semibold text-right">Points</th>
                  <th scope="col" className="px-3 py-1.5 font-semibold text-right">Weight</th>
                  <th scope="col" className="px-3 py-1.5 font-semibold text-right">Contribution</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {breakdown.map((row) => (
                  <tr key={row.factor} className="border-t border-slate-100">
                    <th scope="row" className="px-3 py-1.5 text-left font-medium text-slate-700">
                      {row.label}
                    </th>
                    <td className="px-3 py-1.5">{levelLabels[`${row.factor}:${row.level}`] ?? row.level}</td>
                    <td className="px-3 py-1.5 text-right">{row.points}</td>
                    <td className="px-3 py-1.5 text-right">{Math.round(row.weight * 100)}%</td>
                    <td className="px-3 py-1.5 text-right">{row.contribution.toFixed(2)}</td>
                  </tr>
                ))}
                <tr className="border-t border-slate-200 font-semibold text-slate-800">
                  <th scope="row" colSpan={4} className="px-3 py-1.5 text-left">
                    Total (rounded to 0.1)
                  </th>
                  <td className="px-3 py-1.5 text-right">{liveScore.toFixed(1)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="border-t border-slate-200 px-3 py-2 text-[11px] text-slate-500 space-y-1">
            <p>
              Bands:{' '}
              {RISK_BANDS.map((b, index) => (
                <span key={b.band}>
                  {index > 0 && ' · '}
                  <strong className="font-semibold text-slate-700">{b.band}</strong> {b.range}
                </span>
              ))}
            </p>
            <p>
              Every factor scores at least 1 point, so the lowest possible score is about {MIN_RISK_SCORE.toFixed(1)}, not 0.
            </p>
            {savedDiffers && (
              <p className="text-amber-700">
                The saved score is {Number(savedScore).toFixed(1)}. Save to store the recalculated {liveScore.toFixed(1)}.
              </p>
            )}
          </div>
        </div>

        <div>
          <label htmlFor="env-analysis" className="block text-xs font-semibold text-slate-700 mb-1">
            Detailed analysis (plain-language summary)
          </label>
          <p className="text-[11px] text-slate-500 mb-1.5">
            Summarizes site hazards and practical engineering precautions for non-technical stakeholders.
          </p>
          <textarea
            id="env-analysis"
            rows={4}
            value={analysis}
            disabled={!canAssess}
            onChange={(event) => setAnalysis(event.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none resize-y disabled:opacity-60 disabled:cursor-not-allowed"
            placeholder="Summarize key site hazards and recommended safety or foundation precautions…"
          />
        </div>
      </div>

      {error && (
        <p role="alert" className="text-xs font-semibold text-red-700 bg-red-50 p-3 rounded-lg border border-red-200">
          {error}
        </p>
      )}
      {success && (
        <p role="status" className="text-xs font-semibold text-emerald-700 bg-emerald-50 p-3 rounded-lg border border-emerald-200">
          {success}
        </p>
      )}

      <div className="flex justify-end pt-3 border-t border-slate-200">
        {canAssess ? (
          <Button type="submit" disabled={upsertRisk.isPending} className="font-semibold text-xs px-6 min-h-[42px]">
            {upsertRisk.isPending ? 'Saving…' : 'Save assessment'}
          </Button>
        ) : (
          <span className="text-xs font-medium text-slate-500 py-2">
            Read-only view (Engineer or Admin required to edit)
          </span>
        )}
      </div>
    </form>
  )
}
