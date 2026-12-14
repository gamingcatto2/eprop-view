'use client'
import { DeepAnalysisButton } from './deep-analysis-button'
import { ClipboardCheck } from 'lucide-react'

import { useState } from 'react'
import { useAIModels, useAIDetections, useAIAnalysisJobs, useProfile, useTrainedDetectorStatus } from '@/app/lib/queries'
import { useRunAIAnalysis } from '@/app/lib/mutations'
import { hasCapability } from '@/app/lib/role-utils'
import { Button } from '@/components/ui/button'
import { DetectionList } from './detection-list'
import { SeverityBadge } from './severity-badge'
import { computeFinalDamageScore, scoreToRiskLevel } from '@/app/lib/damage-score'

interface AIAnalysisPanelProps {
  imageId: string
}

export function AIAnalysisPanel({ imageId }: AIAnalysisPanelProps) {
  const { data: profile } = useProfile()
  const { data: models, isLoading: modelsLoading, isError: modelsError } = useAIModels()
  const { data: detections, isLoading: detectionsLoading, isError: detectionsError } = useAIDetections(imageId)
  const { data: jobs, isLoading: jobsLoading, isError: jobsError } = useAIAnalysisJobs(imageId)
  const { data: trainedStatus } = useTrainedDetectorStatus()
  const runAnalysis = useRunAIAnalysis()

  const [selectedModelId, setSelectedModelId] = useState<string>('')

  const canTriggerAI = hasCapability(profile?.role, 'ai:trigger')

  const activeModel = selectedModelId
    ? models?.find((m) => m.id === selectedModelId)
    : models?.find((model) => model.is_active) ?? models?.[0]

  const latestJob = jobs?.[0]
  // The status query can lag or fail; a completed job that names the trained
  // method is direct evidence of what actually ran.
  const trainedActive = Boolean(trainedStatus?.enabled) || latestJob?.method === 'model'
  const isRunning = runAnalysis.isPending
  const unfinished = latestJob?.status === 'running' || latestJob?.status === 'pending'

  const handleRun = () => {
    if (!activeModel) return
    // With the trained detector enabled the method is chosen server-side; an
    // explicit model id would pin the run to the heuristic instead.
    runAnalysis.mutate({ imageId, modelId: trainedActive ? undefined : activeModel.id })
  }

  // Calculate aggregate damage score if detections exist
  const screened = detections?.filter(d => !d.is_rejected && d.damage_type !== 'none' && d.provenance !== 'synthetic' && d.provenance !== 'legacy_synthetic')
  const damageScore = screened && screened.length > 0
    ? computeFinalDamageScore(Math.max(...screened.map((d) => d.severity_score)), 1.2, 1.0, 1.0)
    : null

  const riskLevel = damageScore !== null ? scoreToRiskLevel(damageScore) : null

  if (modelsLoading || detectionsLoading || jobsLoading) {
    return (
      <div className="bg-white p-8 rounded-lg border border-slate-200 animate-pulse h-48">
        <div className="h-4 bg-slate-100 rounded w-1/3 mb-4"></div>
        <div className="h-8 bg-slate-100 rounded w-1/2"></div>
      </div>
    )
  }

  if (modelsError || detectionsError || jobsError) {
    return <p role="alert" className="p-4 text-xs text-red-700">Could not load the image analysis. Refresh to try again.</p>
  }

  return (
    <div className="bg-white p-5 sm:p-6 lg:p-8 rounded-lg sm:rounded-lg border border-slate-200 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <h3 className="text-xs font-semibold text-slate-700">Visual Damage Review</h3>
            {trainedActive ? (
              <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 border border-slate-300">
                Trained detector (ONNX)
              </span>
            ) : activeModel ? (
              <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-primary/10 text-primary-strong border border-primary/30">
                {activeModel.format === 'heuristic' || activeModel.format === 'mock'
                  ? 'Heuristic (non-ML)'
                  : activeModel.format}
              </span>
            ) : null}
            <span className="text-xs font-mono text-slate-500 bg-slate-100 px-2 py-0.5 rounded border border-slate-200 tabular-nums">
              {trainedActive ? 320 : activeModel?.input_width || 640}×
              {trainedActive ? 320 : activeModel?.input_height || 640}
            </span>
          </div>
          <p className="text-xs text-slate-500 font-medium mt-0.5">
            {trainedActive
              ? `Crack boxes: ${trainedStatus?.model ? `${trainedStatus.model.name} v${trainedStatus.model.version}` : 'project-trained detector'}. Corrosion and spalling: heuristic (non-ML).`
              : activeModel
                ? `Active method: ${activeModel.name} (v${activeModel.version})`
                : 'No active AI models registered'}
          </p>
        </div>
        {isRunning ? (
          <div className="flex items-center gap-2 bg-primary/10 px-3 py-1.5 rounded-full border border-primary/30">
            <span className="w-2 h-2 rounded-full bg-blue-600 animate-ping" />
            <span className="text-xs font-semibold text-primary-strong">Inference Active</span>
          </div>
        ) : latestJob?.status === 'completed' && latestJob.completed_at ? (
          <div className="text-right">
            <span className="text-xs font-mono text-slate-500 font-medium">
              Completed {new Date(latestJob.completed_at).toLocaleTimeString()}
            </span>
          </div>
        ) : null}
      </div>

      {unfinished && !isRunning && (
        <p role="status" className="text-xs text-slate-600">The previous run has no recorded result. You can retry the analysis.</p>
      )}
      {isRunning && (
        <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
          <span className="w-3.5 h-3.5 rounded-full border-2 border-slate-300 border-t-primary animate-spin" aria-hidden="true" />
          <span>Running image analysis…</span>
        </div>
      )}

      {(canTriggerAI || profile?.role === 'engineer') && <DeepAnalysisButton imageId={imageId} />}

      {/* Model Selection and Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 flex-wrap">
        {canTriggerAI ? (
          <>
            {models && models.length > 1 && !trainedActive && (
              <div className="flex items-center gap-2">
                <label className="text-xs font-semibold text-slate-700">Model</label>
                <select
                  value={activeModel?.id ?? ''}
                  onChange={(e) => setSelectedModelId(e.target.value)}
                  className="text-base sm:text-sm font-semibold bg-slate-50 border border-slate-200 rounded-md px-3 py-2"
                >
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.format.toUpperCase()})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex items-center gap-3">
              <Button
                onClick={handleRun}
                disabled={!activeModel?.is_active || isRunning}
                className="text-xs font-semibold px-5 py-2.5 min-h-[44px]"
              >
                {isRunning ? 'Analyzing Image…' : detections && detections.length > 0 ? 'Re-Run Analysis' : 'Run AI Analysis'}
              </Button>
            </div>
          </>
        ) : (
          <div className="flex items-center gap-2 bg-slate-50 px-3.5 py-2 rounded-md border border-slate-200">
            <ClipboardCheck className="h-4 w-4 text-slate-600" aria-hidden="true" />
            <span className="text-xs font-semibold text-slate-700">
              Review & Validation Mode
            </span>
          </div>
        )}

        {damageScore !== null && (
          <div className="flex flex-col gap-1">
            <div className="bg-slate-50 px-3.5 py-2 rounded-md border border-slate-200 flex items-center gap-2 flex-wrap">
              <span className="text-xs font-semibold text-slate-500">Impact Score:</span>
              <span className="text-sm font-semibold text-slate-900 tabular-nums">{damageScore.toFixed(1)}/10</span>
              {riskLevel && (
 <span className={`text-xs font-semibold px-2 py-0.5 rounded-md ${
                  riskLevel === 'critical' ? 'bg-severity-critical-soft text-severity-critical' :
                  riskLevel === 'high' ? 'bg-severity-high-soft text-severity-high' :
                  riskLevel === 'moderate' ? 'bg-severity-moderate-soft text-severity-moderate' : 'bg-severity-low-soft text-severity-low'
                }`}>
                  {riskLevel}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 font-medium italic">
              Score uses default structural (1.2×), exposure (1.0×), and location factors.
            </p>
          </div>
        )}
      </div>

      {latestJob?.status === 'completed' && (
        <p className="text-xs text-slate-600 font-medium">
          {latestJob.method === 'model'
            ? `Trained detector: ${latestJob.method_detail?.crack_count ?? 0} crack box(es)`
            : latestJob.method === 'deepseek'
              ? 'DeepSeek image analysis'
              : latestJob.method === 'gemini'
                ? 'Gemini (legacy) image analysis'
              : `Heuristic: ${latestJob.method_detail?.other_count ?? detections?.length ?? 0} box(es)`}
          {latestJob.method === 'model' && (latestJob.method_detail?.other_count ?? 0) > 0
            ? ` · heuristic: ${latestJob.method_detail?.other_count} corrosion/spalling box(es)`
            : ''}
          {typeof latestJob.method_detail?.artifact_sha256 === 'string'
            ? ` · artifact ${latestJob.method_detail.artifact_sha256.slice(0, 12)}…`
            : ''}
        </p>
      )}
      {latestJob?.status === 'completed' && latestJob.method_detail?.fallback_reason && (
        <p className="text-xs font-semibold text-amber-700 bg-amber-50 p-3 rounded-md border border-amber-100">
          Trained detector not used — {latestJob.method_detail.primary === 'heuristic' ? 'the full heuristic ran instead. ' : ''}
          {latestJob.method_detail.fallback_reason}
        </p>
      )}

      {latestJob?.status === 'failed' && (
        <p className="text-xs font-semibold text-red-600 bg-red-50 p-3 rounded-md border border-red-100">
          {latestJob.error_message || 'AI analysis inference failed'}
        </p>
      )}

      {runAnalysis.isError && (
        <p className="text-xs font-semibold text-red-600 bg-red-50 p-3 rounded-md border border-red-100">
          {runAnalysis.error instanceof Error ? runAnalysis.error.message : 'Analysis request failed'}
        </p>
      )}

      {detections && detections.length > 0 ? (
        <div className="space-y-4 pt-2">
          <div className="flex items-center justify-between border-t border-slate-200 pt-4">
            <span className="text-xs font-semibold text-slate-700">
              Findings for review ({detections.length})
            </span>
            <div className="flex items-center gap-1.5 flex-wrap">
              {detections.map((d) => (
                <SeverityBadge key={d.id} severity={d.severity} />
              ))}
            </div>
          </div>
          <DetectionList detections={detections} />
        </div>
      ) : (
        <div className="text-xs text-slate-500 font-medium border-t border-slate-200 pt-4">
          {latestJob?.status === 'completed'
            ? latestJob.method === 'model'
              ? `The trained crack detector found no visible crack regions${(latestJob.method_detail?.other_count ?? 0) > 0 ? '; the heuristic proposed other defect types.' : ', and the heuristic proposed no other defect types.'}`
              : latestJob.method === 'deepseek'
                ? 'DeepSeek reported no visible defect patterns.'
                : latestJob.method === 'gemini'
                  ? 'Gemini (legacy) reported no visible defect patterns.'
                : 'The heuristic reported no visible defect patterns.'
            : latestJob ? 'No findings are available for this image.' : 'Not analyzed yet. Run analysis to inspect this image.'}
        </div>
      )}
    </div>
  )
}
