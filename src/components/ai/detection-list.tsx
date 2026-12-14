'use client'

import { useState } from 'react'
import type { AIDamageDetection, DamageType, SeverityLevel } from '@/app/types'
import { SeverityBadge } from './severity-badge'
import { useVerifyDetection, useUpdateAIDetection } from '@/app/lib/mutations'
import { useProfile } from '@/app/lib/queries'
import { hasCapability } from '@/app/lib/role-utils'
import { Button } from '@/components/ui/button'

interface DetectionListProps {
  detections: AIDamageDetection[]
}

const damageTypeOptions: DamageType[] = ['crack', 'corrosion', 'spalling', 'deformation', 'leakage', 'none']
const severityOptions: SeverityLevel[] = ['low', 'medium', 'high', 'critical']

/** Per-finding attribution: which method produced this box. */
function methodLabel(provenance: AIDamageDetection['provenance']): string {
  switch (provenance) {
    case 'model':
      return 'Trained detector'
    case 'heuristic':
      return 'Heuristic (non-ML)'
    case 'deepseek':
      return 'DeepSeek'
    case 'gemini':
      return 'Gemini (legacy)'
    case 'synthetic':
    case 'legacy_synthetic':
      return 'Synthetic preview data'
    default:
      return 'unrecorded'
  }
}

export function DetectionList({ detections }: DetectionListProps) {
  const { data: profile } = useProfile()
  const verify = useVerifyDetection()
  const updateDetection = useUpdateAIDetection()

  const canReview = hasCapability(profile?.role, 'ai:review')

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editDamageType, setEditDamageType] = useState<DamageType>('crack')
  const [editSeverity, setEditSeverity] = useState<SeverityLevel>('medium')
  const [editScore, setEditScore] = useState<number>(50)
  const [editNotes, setEditNotes] = useState<string>('')

  const startEdit = (detection: AIDamageDetection) => {
    if (!canReview) return
    setEditingId(detection.id)
    setEditDamageType(detection.damage_type)
    setEditSeverity(detection.severity)
    setEditScore(detection.severity_score)
    setEditNotes(detection.notes || '')
  }

  const cancelEdit = () => {
    setEditingId(null)
  }

  const saveEdit = async (detectionId: string) => {
    updateDetection.mutate({
      detectionId,
      params: {
        damage_type: editDamageType,
        severity: editSeverity,
        severity_score: editScore,
        notes: editNotes,
      },
    }, { onSuccess: () => setEditingId(null) })
  }

  if (detections.length === 0) {
    return (
      <p className="text-xs text-slate-500 font-medium">
        No AI detections recorded.
      </p>
    )
  }

  return (
    <div className="space-y-3">
      {(updateDetection.isError || verify.isError) && (
        <p role="alert" className="text-xs text-red-700">The review could not be saved. Retry the action.</p>
      )}
      {detections.map((detection) => {
        const isVerified = Boolean(detection.verified_by)
        const isRejected = detection.is_rejected
        const isEditing = editingId === detection.id

        if (isEditing) {
          return (
            <div
              key={detection.id}
              className="border border-primary/30 rounded-lg p-4 sm:p-5 bg-primary/5 space-y-4 animate-in fade-in"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-primary">
                  Validate & Adjust Detection
                </span>
                <button
                  onClick={cancelEdit}
                  className="min-w-9 min-h-9 flex items-center justify-center text-xs font-semibold text-slate-500 hover:text-slate-700 rounded-lg hover:bg-white"
                  aria-label="Cancel editing"
                >
                  ×
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Damage Type
                  </label>
                  <select
                    value={editDamageType}
                    onChange={(e) => setEditDamageType(e.target.value as DamageType)}
                    className="w-full text-base sm:text-sm font-semibold bg-white border border-input rounded-md px-3 py-2"
                  >
                    {damageTypeOptions.map((t) => (
                      <option key={t} value={t}>{t.toUpperCase()}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Severity
                  </label>
                  <select
                    value={editSeverity}
                    onChange={(e) => {
                      const sev = e.target.value as SeverityLevel
                      setEditSeverity(sev)
                      if (sev === 'critical') setEditScore(90)
                      else if (sev === 'high') setEditScore(75)
                      else if (sev === 'medium') setEditScore(50)
                      else setEditScore(25)
                    }}
                    className="w-full text-base sm:text-sm font-semibold bg-white border border-input rounded-md px-3 py-2"
                  >
                    {severityOptions.map((s) => (
                      <option key={s} value={s}>{s.toUpperCase()}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Score (0-100)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={editScore}
                    onChange={(e) => setEditScore(Number(e.target.value))}
                    className="w-full text-base sm:text-sm font-semibold bg-white border border-input rounded-md px-3 py-2 tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Validator / Engineering Notes
                </label>
                <input
                  type="text"
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="e.g. Adjusted crack width and severity rating per on-site verification."
                  className="w-full text-base sm:text-sm bg-white border border-input rounded-md px-3.5 py-2"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={cancelEdit}
                  className="text-xs font-semibold py-2 px-4 min-h-[38px]"
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  disabled={updateDetection.isPending}
                  onClick={() => saveEdit(detection.id)}
                  className="text-xs font-semibold py-2 px-4 bg-primary text-white min-h-[38px]"
                >
                  {updateDetection.isPending ? 'Saving...' : 'Apply Adjustments'}
                </Button>
              </div>
            </div>
          )
        }

        return (
          <div
            key={detection.id}
 className={`border rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
              isVerified
                ? 'bg-emerald-50/40 border-emerald-200/80'
                : isRejected
                ? 'bg-slate-100/70 border-slate-200 opacity-75'
                : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-semibold text-slate-900">
                  {detection.damage_type}
                </span>
                <SeverityBadge severity={detection.severity} />
                {isVerified && (
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-xs font-semibold border border-emerald-200">
                    Verified
                  </span>
                )}
                {isRejected && (
                  <span className="px-2.5 py-0.5 rounded-full bg-slate-200 text-slate-700 text-xs font-semibold border border-slate-300">
                    False positive
                  </span>
                )}
              </div>
              <div className="text-xs text-slate-500 font-medium flex items-center gap-2 flex-wrap">
                <span>Method: {methodLabel(detection.provenance)}</span>
                <span className="tabular-nums" title="This value is not a calibrated measure of accuracy.">
                  {detection.provenance === 'deepseek' || detection.provenance === 'gemini'
                    ? 'Model confidence'
                    : detection.provenance === 'model'
                      ? 'Detection score'
                      : 'Response strength'}{' '}
                  {(detection.confidence * 100).toFixed(1)}% (uncalibrated)
                </span>
                <span>·</span>
                <span className="tabular-nums">Score {detection.severity_score}/100</span>
                {detection.notes && (
                  <>
                    <span>·</span>
                    <span className="text-slate-600 normal-case italic font-normal">{detection.notes}</span>
                  </>
                )}
              </div>
            </div>

            {canReview && (
              <div className="flex items-center gap-2 self-end sm:self-auto flex-wrap">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => startEdit(detection)}
                  className="text-xs font-semibold min-h-[36px] py-1.5 px-3 bg-white hover:bg-slate-100 text-slate-700 transition-colors"
                >
                  Adjust
                </Button>

                {!isVerified && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={verify.isPending}
                    onClick={() =>
                      verify.mutate({
                        detectionId: detection.id,
                        approved: true,
                      })
                    }
                    className="text-xs font-semibold min-h-[36px] py-1.5 px-3 bg-white hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-200 transition-colors"
                  >
                    {isRejected ? 'Re-Verify' : 'Verify'}
                  </Button>
                )}

                {isVerified && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={verify.isPending}
                    onClick={() =>
                      verify.mutate({
                        detectionId: detection.id,
                        approved: false,
                      })
                    }
                    className="text-xs font-semibold min-h-[36px] py-1.5 px-3 bg-white hover:bg-red-50 hover:text-red-700 hover:border-red-200 transition-colors"
                  >
                    Reject
                  </Button>
                )}

                {!isVerified && !isRejected && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={verify.isPending}
                    onClick={() =>
                      verify.mutate({
                        detectionId: detection.id,
                        approved: false,
                      })
                    }
                    className="text-xs font-semibold min-h-[36px] py-1.5 px-3 bg-white hover:bg-slate-200 text-slate-600 transition-colors"
                  >
                    Reject
                  </Button>
                )}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
