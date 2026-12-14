'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  createRecommendation,
  getCostEstimates,
  getPhotoRecommendations,
  getRecommendations,
  saveCostEstimate,
  signRecommendation,
  updateCostEstimate,
  type PhotoRecommendation,
} from '@/app/actions/reports-v2'
import { updateDetectionCrackTaxonomy } from '@/app/actions/structural'
import { getDetectionsForInspection } from '@/app/actions/ai'
import { useProfile } from '@/app/lib/queries'
import { COST_EDITOR_NOTE, canEditCosts, costAmount, costAmountSchema, costBasisSchema, formatPhpPlain } from '@/app/lib/report-costs'
import {
  CAUSE_LABELS,
  ORIENTATION_LABELS,
  PATTERN_LABELS,
} from '@/app/lib/structural/crack-taxonomy'
import type {
  AIDamageDetection,
  CostEstimate,
  CrackCause,
  CrackOrientation,
  CrackPattern,
  DamageType,
  Recommendation,
  Report,
  SeverityLevel,
  StructuralElement,
} from '@/app/types'
import { AiRecommendationCard } from '@/components/ai/ai-recommendation'
import { Chip, EmptyState, Field, InlineMessage, Panel, formatDate, inputClass, textareaClass, useAsyncAction } from '@/components/structural/ui'

const DAMAGE_TYPES: DamageType[] = ['crack', 'corrosion', 'spalling', 'deformation', 'leakage', 'none']
const SEVERITIES: SeverityLevel[] = ['low', 'medium', 'high', 'critical']
const ELEMENTS: StructuralElement[] = ['beam', 'column', 'slab', 'wall', 'foundation', 'facade', 'roof', 'general', 'other']

const BASIS_PLACEHOLDER = 'e.g. Epoxy injection, 6 m, contractor quote dated ...'

/** Returns the first validation message, or null when the amount and basis are acceptable. */
function costInputError(amount: string, basis: string): string | null {
  const parsedAmount = costAmountSchema.safeParse(amount.trim() === '' ? undefined : Number(amount))
  if (!parsedAmount.success) return parsedAmount.error.issues[0]?.message ?? 'Check the amount.'
  const parsedBasis = costBasisSchema.safeParse(basis)
  if (!parsedBasis.success) return parsedBasis.error.issues[0]?.message ?? 'Check the basis.'
  return null
}

/**
 * Repair cost.
 *
 * The reviewing engineer enters a planning-level figure and states its basis.
 * Every other role reads the saved estimates.
 */
export function CostPanel({ report }: { report: Report }) {
  const { data: profile } = useProfile()
  const canEdit = canEditCosts(profile?.role)
  const [damageType, setDamageType] = useState<DamageType>('crack')
  const [severity, setSeverity] = useState<SeverityLevel>('medium')
  const [element, setElement] = useState<StructuralElement>('general')
  const [amount, setAmount] = useState('')
  const [basis, setBasis] = useState('')
  const [estimates, setEstimates] = useState<CostEstimate[]>([])
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editAmount, setEditAmount] = useState('')
  const [editBasis, setEditBasis] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const { pending, error, success, run } = useAsyncAction()

  const refresh = useCallback(async () => {
    if (!report.inspection_id) return
    try {
      setEstimates(await getCostEstimates({ inspectionId: report.inspection_id }))
    } catch {
      setEstimates([])
    }
  }, [report.inspection_id])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const handleSave = async () => {
    const problem = costInputError(amount, basis)
    setFormError(problem)
    if (problem) return
    const saved = await run('Cost estimate saved.', () =>
      saveCostEstimate({
        inspectionId: report.inspection_id,
        reportId: report.id,
        damageType,
        severity,
        elementType: element,
        amountPhp: Number(amount),
        basis: basis.trim(),
      })
    )
    if (saved) {
      setAmount('')
      setBasis('')
      await refresh()
    }
  }

  const startEdit = (estimate: CostEstimate) => {
    setEditingId(estimate.id)
    const current = costAmount(estimate)
    setEditAmount(current == null ? '' : String(Math.round(current)))
    setEditBasis(estimate.override_reason ?? '')
    setFormError(null)
  }

  const handleUpdate = async (id: string) => {
    const problem = costInputError(editAmount, editBasis)
    setFormError(problem)
    if (problem) return
    const updated = await run('Cost estimate updated.', () =>
      updateCostEstimate({ costEstimateId: id, amountPhp: Number(editAmount), basis: editBasis.trim() })
    )
    if (updated) {
      setEditingId(null)
      await refresh()
    }
  }

  return (
    <Panel title="Repair Cost" description="Planning-level repair cost entered by the reviewing engineer.">
      {canEdit ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Defect" htmlFor="cost-damage">
              <select id="cost-damage" value={damageType} onChange={(event) => setDamageType(event.target.value as DamageType)} className={inputClass}>
                {DAMAGE_TYPES.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </Field>
            <Field label="Severity" htmlFor="cost-severity">
              <select id="cost-severity" value={severity} onChange={(event) => setSeverity(event.target.value as SeverityLevel)} className={inputClass}>
                {SEVERITIES.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </Field>
            <Field label="Element" htmlFor="cost-element">
              <select id="cost-element" value={element} onChange={(event) => setElement(event.target.value as StructuralElement)} className={inputClass}>
                {ELEMENTS.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </Field>
          </div>

          <Field label="Estimated repair cost (PHP)" htmlFor="cost-amount">
            <input
              id="cost-amount"
              type="number"
              inputMode="numeric"
              min={1}
              max={100_000_000}
              step={1}
              required
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              className={inputClass}
            />
          </Field>

          <Field label="Basis of estimate" htmlFor="cost-basis">
            <textarea
              id="cost-basis"
              required
              minLength={10}
              maxLength={2000}
              value={basis}
              onChange={(event) => setBasis(event.target.value)}
              className={`${textareaClass} min-h-[96px]`}
              placeholder={BASIS_PLACEHOLDER}
            />
          </Field>

          {formError && <InlineMessage tone="error">{formError}</InlineMessage>}
          {error && <InlineMessage tone="error">{error}</InlineMessage>}
          {success && <InlineMessage tone="success">{success}</InlineMessage>}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleSave}
              disabled={pending}
              className="inline-flex items-center justify-center bg-primary text-white text-xs font-semibold px-5 py-2.5 rounded-md hover:bg-primary/90 transition-colors disabled:opacity-50 min-h-[44px]"
            >
              {pending ? 'Saving…' : 'Save estimate'}
            </button>
          </div>
        </>
      ) : (
        <p className="text-xs font-medium text-slate-600">{COST_EDITOR_NOTE}</p>
      )}

      <div className="border-t border-slate-200 pt-4">
        <h4 className="text-xs font-semibold text-slate-500 mb-2">Estimates on this inspection</h4>
        {estimates.length === 0 ? (
          <EmptyState title="No cost estimate yet" message="Saved estimates show the amount, its basis and who confirmed it." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {estimates.map((estimate) => {
              const value = costAmount(estimate)
              const editing = editingId === estimate.id
              return (
                <li key={estimate.id} className="py-3 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-slate-700 tabular-nums">
                      {value == null ? 'Amount not recorded' : formatPhpPlain(value)}
                    </span>
                    <Chip tone={estimate.confirmed_at ? 'good' : 'neutral'}>
                      {estimate.confirmed_at ? 'Confirmed' : 'Unconfirmed'}
                    </Chip>
                    <span className="text-xs text-slate-500 font-medium">
                      {estimate.provenance === 'engineer' ? 'Engineer' : `${estimate.provenance} (legacy)`} · {formatDate(estimate.created_at)}
                    </span>
                  </div>
                  {!editing && (
                    <p className="text-xs text-slate-600 font-medium whitespace-pre-line">
                      Basis: {estimate.override_reason?.trim() || 'not recorded'}
                    </p>
                  )}
                  {canEdit && !editing && (
                    <button
                      type="button"
                      onClick={() => startEdit(estimate)}
                      disabled={pending}
                      className="inline-flex items-center justify-center bg-white border border-slate-200 text-slate-700 text-xs font-semibold px-4 py-2.5 rounded-md hover:bg-slate-50 transition-colors disabled:opacity-50 min-h-[44px]"
                    >
                      Edit
                    </button>
                  )}
                  {canEdit && editing && (
                    <div className="space-y-2">
                      <Field label="Estimated repair cost (PHP)" htmlFor={`cost-edit-amount-${estimate.id}`}>
                        <input
                          id={`cost-edit-amount-${estimate.id}`}
                          type="number"
                          inputMode="numeric"
                          min={1}
                          max={100_000_000}
                          step={1}
                          value={editAmount}
                          onChange={(event) => setEditAmount(event.target.value)}
                          className={inputClass}
                        />
                      </Field>
                      <Field label="Basis of estimate" htmlFor={`cost-edit-basis-${estimate.id}`}>
                        <textarea
                          id={`cost-edit-basis-${estimate.id}`}
                          minLength={10}
                          maxLength={2000}
                          value={editBasis}
                          onChange={(event) => setEditBasis(event.target.value)}
                          className={`${textareaClass} min-h-[96px]`}
                          placeholder={BASIS_PLACEHOLDER}
                        />
                      </Field>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleUpdate(estimate.id)}
                          disabled={pending}
                          className="inline-flex items-center justify-center bg-primary text-white text-xs font-semibold px-4 py-2.5 rounded-md hover:bg-primary/90 transition-colors disabled:opacity-50 min-h-[44px]"
                        >
                          Save changes
                        </button>
                        <button
                          type="button"
                          onClick={() => { setEditingId(null); setFormError(null) }}
                          disabled={pending}
                          className="inline-flex items-center justify-center bg-white border border-slate-200 text-slate-700 text-xs font-semibold px-4 py-2.5 rounded-md hover:bg-slate-50 transition-colors disabled:opacity-50 min-h-[44px]"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </Panel>
  )
}

/**
 * Recommendation, written and signed by the engineer.
 *
 * The signature is the boundary. A draft is editable text with no authority; a
 * signed recommendation is what prints. Suggestions stored on analysed photos
 * are listed for reference only.
 */
export function RecommendationPanel({ report }: { report: Report }) {
  const [items, setItems] = useState<Recommendation[]>([])
  const [suggestions, setSuggestions] = useState<PhotoRecommendation[]>([])
  const [text, setText] = useState('')
  const [currentId, setCurrentId] = useState<string | null>(null)
  const { pending, error, success, run } = useAsyncAction()

  const refresh = useCallback(async () => {
    try {
      setItems(await getRecommendations({ reportId: report.id }))
    } catch {
      setItems([])
    }
  }, [report.id])

  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => {
    if (!report.inspection_id) return
    let cancelled = false
    getPhotoRecommendations(report.inspection_id)
      .then((rows) => { if (!cancelled) setSuggestions(rows) })
      .catch(() => { if (!cancelled) setSuggestions([]) })
    return () => { cancelled = true }
  }, [report.inspection_id])

  const handleSaveDraft = async () => {
    const created = await run('Draft saved.', () =>
      createRecommendation({ reportId: report.id, draftText: text, provenance: 'engineer' })
    )
    if (created) {
      setCurrentId(created.id)
      await refresh()
    }
  }

  const handleSign = async () => {
    if (!currentId || !text.trim()) return
    const signed = await run('Recommendation signed.', () =>
      signRecommendation({ recommendationId: currentId, finalText: text.trim() })
    )
    if (signed) {
      setCurrentId(null)
      setText('')
      await refresh()
    }
  }

  return (
    <Panel
      title="Recommendation"
      description="The reviewing engineer writes and signs the recommendation before publication."
    >
      <Field label="Recommendation text" htmlFor="recommendation-text">
        <textarea
          id="recommendation-text"
          value={text}
          onChange={(event) => setText(event.target.value)}
          className={`${textareaClass} min-h-[140px]`}
          placeholder="Write the recommendation you will sign."
        />
      </Field>

      {error && <InlineMessage tone="error">{error}</InlineMessage>}
      {success && <InlineMessage tone="success">{success}</InlineMessage>}

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={handleSaveDraft} disabled={pending || !text.trim()} className="inline-flex items-center justify-center bg-white border border-slate-200 text-slate-700 text-xs font-semibold px-5 py-2.5 rounded-md hover:bg-slate-50 transition-colors disabled:opacity-50 min-h-[44px]">
          Save draft
        </button>
        <button type="button" onClick={handleSign} disabled={pending || !currentId || !text.trim()} className="inline-flex items-center justify-center bg-primary text-white text-xs font-semibold px-5 py-2.5 rounded-md hover:bg-primary/90 transition-colors disabled:opacity-50 min-h-[44px]">
          Sign recommendation
        </button>
      </div>

      <div className="border-t border-slate-200 pt-4">
        <h4 className="text-xs font-semibold text-slate-500 mb-2">Suggestions from analysed photos</h4>
        {suggestions.length === 0 ? (
          <p className="text-xs font-medium text-slate-600">No analysed photo has a stored suggestion yet.</p>
        ) : (
          <ul className="space-y-3">
            {suggestions.map((item) => (
              <li key={item.imageId} className="space-y-1">
                <p className="text-xs font-semibold text-slate-700">
                  {item.caption}{item.location ? ` · ${item.location}` : ''}
                </p>
                <AiRecommendationCard recommendation={item.recommendation} model={item.model} compact />
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="border-t border-slate-200 pt-4">
        <h4 className="text-xs font-semibold text-slate-500 mb-2">On this report</h4>
        {items.length === 0 ? (
          <EmptyState title="No recommendation yet" message="Drafts and signed recommendations appear here with their state." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {items.map((item) => (
              <li key={item.id} className="py-3 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Chip tone={item.status === 'signed' ? 'good' : 'neutral'}>{item.status}</Chip>
                  <Chip tone="info">{item.provenance === 'gemini' ? 'Gemini (legacy)' : item.provenance === 'deepseek' ? 'DeepSeek' : item.provenance}</Chip>
                  <span className="text-xs text-slate-500 font-medium">
                    {formatDate(item.signed_at ?? item.created_at)}
                  </span>
                </div>
                <p className="text-xs text-slate-700 font-medium whitespace-pre-line">
                  {item.final_text ?? item.draft_text ?? 'No text'}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  )
}

/**
 * Crack taxonomy for the report's detections.
 *
 * The band is derived from the width once entered; the engineer chooses the
 * orientation, pattern and probable cause, which are judgements rather than
 * measurements.
 */
export function DetectionTaxonomyPanel({ inspectionId }: { inspectionId: string }) {
  const [detections, setDetections] = useState<AIDamageDetection[]>([])
  const [loading, setLoading] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const [width, setWidth] = useState('')
  const [orientation, setOrientation] = useState<CrackOrientation>('vertical')
  const [pattern, setPattern] = useState<CrackPattern>('single')
  const [cause, setCause] = useState<CrackCause>('unknown')
  const { pending, error, success, run } = useAsyncAction()

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      setDetections(await getDetectionsForInspection(inspectionId))
    } catch {
      setDetections([])
    } finally {
      setLoading(false)
    }
  }, [inspectionId])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const handleSave = async (detectionId: string) => {
    const saved = await run('Crack classification saved.', () =>
      updateDetectionCrackTaxonomy({
        detectionId,
        widthMm: width.trim() ? Number(width) : null,
        orientation,
        pattern,
        cause,
      })
    )
    if (saved) {
      setOpenId(null)
      setWidth('')
      await refresh()
    }
  }

  return (
    <Panel
      title="Crack Classification"
      description="Width follows ACI 224R-01. Orientation, pattern and probable cause are the engineer's judgement."
    >
      {error && <InlineMessage tone="error">{error}</InlineMessage>}
      {success && <InlineMessage tone="success">{success}</InlineMessage>}

      {loading && <p className="text-xs text-slate-500 font-medium">Loading detections…</p>}
      {!loading && detections.length === 0 && (
        <EmptyState
          title="No detections on this inspection"
          message="Run the AI analysis on an inspection image first, then classify what it found."
        />
      )}

      {!loading && detections.length > 0 && (
        <ul className="divide-y divide-slate-100">
          {detections.map((detection) => (
            <li key={detection.id} className="py-3 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-slate-800">{detection.damage_type}</span>
                <Chip tone={detection.severity === 'critical' ? 'bad' : detection.severity === 'high' ? 'warn' : 'neutral'}>
                  {detection.severity}
                </Chip>
                <Chip tone="info">{detection.provenance ?? 'heuristic'}</Chip>
                <span className="text-xs text-slate-500 font-medium">
                  {Math.round(detection.confidence * 100)}% confidence
                </span>
                {detection.crack_width_band && <Chip tone="neutral">{detection.crack_width_band}</Chip>}
                <button
                  type="button"
                  onClick={() => {
                    setOpenId(openId === detection.id ? null : detection.id)
                    setWidth(detection.crack_width_mm != null ? String(detection.crack_width_mm) : '')
                    setOrientation((detection.crack_orientation as CrackOrientation) ?? 'vertical')
                    setPattern((detection.crack_pattern as CrackPattern) ?? 'single')
                    setCause((detection.crack_cause as CrackCause) ?? 'unknown')
                  }}
                  className="ml-auto text-xs font-semibold text-primary hover:underline"
                >
                  {openId === detection.id ? 'Close' : 'Classify'}
                </button>
              </div>

              {openId === detection.id && (
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-2">
                  <Field label="Width (mm)" htmlFor={`width-${detection.id}`}>
                    <input
                      id={`width-${detection.id}`}
                      type="number"
                      min="0"
                      step="0.01"
                      value={width}
                      onChange={(event) => setWidth(event.target.value)}
                      className={inputClass}
                    />
                  </Field>
                  <Field label="Orientation" htmlFor={`orientation-${detection.id}`}>
                    <select id={`orientation-${detection.id}`} value={orientation} onChange={(event) => setOrientation(event.target.value as CrackOrientation)} className={inputClass}>
                      {Object.entries(ORIENTATION_LABELS).map(([value, label]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Pattern" htmlFor={`pattern-${detection.id}`}>
                    <select id={`pattern-${detection.id}`} value={pattern} onChange={(event) => setPattern(event.target.value as CrackPattern)} className={inputClass}>
                      {Object.entries(PATTERN_LABELS).map(([value, label]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Probable cause" htmlFor={`cause-${detection.id}`}>
                    <select id={`cause-${detection.id}`} value={cause} onChange={(event) => setCause(event.target.value as CrackCause)} className={inputClass}>
                      {Object.entries(CAUSE_LABELS).map(([value, label]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                  </Field>
                  <div className="sm:col-span-4">
                    <button
                      type="button"
                      onClick={() => handleSave(detection.id)}
                      disabled={pending}
                      className="inline-flex items-center justify-center bg-primary text-white text-xs font-semibold px-5 py-2.5 rounded-md hover:bg-primary/90 transition-colors disabled:opacity-50 min-h-[44px]"
                    >
                      {pending ? 'Saving…' : 'Save classification'}
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}
