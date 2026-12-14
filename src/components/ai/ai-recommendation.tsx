import type { AiRecommendation, RecommendationUrgency } from '@/app/types'

const URGENCY: Record<RecommendationUrgency, { label: string; className: string }> = {
  routine: { label: 'Routine', className: 'border-slate-200 bg-slate-100 text-slate-700' },
  scheduled: { label: 'Scheduled', className: 'border-primary/30 bg-primary/10 text-primary-strong' },
  urgent: { label: 'Urgent', className: 'border-amber-200 bg-amber-50 text-amber-800' },
  immediate: { label: 'Immediate', className: 'border-red-200 bg-red-50 text-red-800' },
}

export const RECOMMENDATION_NEEDS_DEEPSEEK = 'Recommendation needs DeepSeek. Try again when the service is available.'

/** Advisory next step from image analysis. Never a signed recommendation. */
export function AiRecommendationCard({
  recommendation,
  model,
  compact = false,
}: {
  recommendation: AiRecommendation
  model?: string | null
  compact?: boolean
}) {
  const urgency = URGENCY[recommendation.urgency] ?? URGENCY.routine
  return (
    <div className={`space-y-2 rounded-md border border-slate-200 bg-white ${compact ? 'p-2.5' : 'p-3'}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${urgency.className}`}>
          {urgency.label}
        </span>
        <span className="text-xs font-medium text-slate-600">
          AI suggestion, engineer review required{model ? ` · ${model}` : ''}
        </span>
      </div>
      <p className="text-sm font-semibold text-slate-900">{recommendation.action}</p>
      {recommendation.steps.length > 0 && (
        <ol className="list-decimal space-y-1 pl-5 text-xs text-slate-700">
          {recommendation.steps.map((step, index) => <li key={index}>{step}</li>)}
        </ol>
      )}
    </div>
  )
}
