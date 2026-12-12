'use client'

import { useEffect, useState } from 'react'
import { Info } from 'lucide-react'
import { useEnvironmentalRisk, useProfile } from '@/app/lib/queries'
import { useUpsertEnvironmentalRisk } from '@/app/lib/mutations'
import { hasCapability } from '@/app/lib/role-utils'
import { RiskScore } from '@/components/shared/risk-score'
import { Button } from '@/components/ui/button'

type AnalysisPanelProps = {
  projectId: string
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

type FaultValue = (typeof faultLineOptions)[number]['value']
type LiquefactionValue = (typeof liquefactionOptions)[number]['value']
type ErosionValue = (typeof erosionOptions)[number]['value']

export function AnalysisPanel({ projectId }: AnalysisPanelProps) {
  const { data: profile } = useProfile()
  const { data: risk, isLoading, isError } = useEnvironmentalRisk(projectId)
  const upsertRisk = useUpsertEnvironmentalRisk()

  const canAssess = hasCapability(profile?.role, 'envrisk:assess')

  const [faultLine, setFaultLine] = useState<FaultValue>('none')
  const [liquefaction, setLiquefaction] = useState<LiquefactionValue>('zone_c')
  const [erosion, setErosion] = useState<ErosionValue>('low')
  const [overallScore, setOverallScore] = useState('0')
  const [analysis, setAnalysis] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [isAutoCalculating, setIsAutoCalculating] = useState(false)

  // Reset form cleanly whenever projectId or risk data changes (fixes stale state bug!)
  useEffect(() => {
    setError(null)
    setSuccess(null)
    if (!risk) {
      setFaultLine('none')
      setLiquefaction('zone_c')
      setErosion('low')
      setOverallScore('0')
      setAnalysis('')
      return
    }
    setFaultLine(risk.fault_line_proximity)
    setLiquefaction(risk.soil_liquefaction_risk)
    setErosion(risk.erosion_potential)
    setOverallScore(String(risk.overall_risk_score ?? 0))
    setAnalysis(risk.additional_analysis ?? '')
  }, [projectId, risk])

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
        overall_risk_score: Number(overallScore),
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
      setOverallScore(String(updated.overall_risk_score ?? 0))
      setAnalysis(updated.additional_analysis ?? '')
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
        <RiskScore score={Number(overallScore)} />
      </div>

      {/* Plain-English Data Source & Score Formula Explainer (2.3.4, 2.3.5, 2.3.6) */}
      <div className="rounded-lg bg-slate-50 border border-slate-200 p-3.5 text-xs text-slate-600 space-y-1.5">
        <div className="flex items-center gap-1.5 font-semibold text-slate-800">
          <Info className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
          <span>How this score is calculated</span>
        </div>
        <p className="leading-relaxed">
          Data comes from uploaded GIS hazard layers (faults, liquefaction, erosion, flood) combined with engineer review.
          The <strong>0–10 risk score</strong> weights: <strong>Fault 40%</strong>, <strong>Liquefaction 30%</strong>,{' '}
          <strong>Erosion 15%</strong>, and <strong>Flood 15%</strong> (0 = lowest risk, 10 = highest risk).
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
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none disabled:opacity-60 disabled:cursor-not-allowed"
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
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none disabled:opacity-60 disabled:cursor-not-allowed"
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
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {erosionOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="env-score" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Overall risk score (0–10)
            </label>
            <input
              id="env-score"
              type="number"
              min="0"
              max="10"
              step="0.1"
              disabled={!canAssess}
              value={overallScore}
              onChange={(event) => setOverallScore(event.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none disabled:opacity-60 disabled:cursor-not-allowed tabular-nums"
            />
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
