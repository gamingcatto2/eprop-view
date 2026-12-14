'use server'

import { randomBytes } from 'node:crypto'
import { createClient } from '@/app/lib/supabase/server'
import { requireRole } from '@/app/lib/dal'
import { recordAuditEvent } from '@/app/lib/audit'
import { COST_EDITOR_ROLES, costAmount, costAmountSchema, costBasisSchema, summarizeCost } from '@/app/lib/report-costs'
import { actionOk, actionRefuse, type ActionResult } from '@/app/lib/action-result'
import { z } from 'zod'
import { formatCaptureLocation } from '@/app/lib/capture/location'
import type {
  AIDamageDetection,
  AiRecommendation,
  ARAnchor,
  AuditEvent,
  CostEstimate,
  Recommendation,
  ReportLimitation,
  ReportRevision,
  ShareToken,
} from '@/app/types'

/**
 * Report lifecycle actions introduced by the capstone v2 scope.
 *
 * Reports already had a partial update path; this file adds full editing with
 * revision snapshots, the assessment-limitation statement, engineer-entered
 * cost estimates, recommendation sign-off, sharing, and the admin audit reader.
 */

const uuid = z.string().uuid()
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected an ISO date (YYYY-MM-DD)')

// -----------------------------------------------------------------
// A4. Full report editing with revision history
// -----------------------------------------------------------------

const reportUpdateSchema = z
  .object({
    reportId: uuid,
    title: z.string().min(1).max(300).optional(),
    date: isoDate.optional(),
    location: z.string().max(500).optional(),
    status: z.enum(['open', 'in_review', 'critical', 'completed']).optional(),
    riskScore: z.number().min(0).max(10).optional(),
    keyFindings: z.string().max(20_000).optional(),
    findingsProvenance: z.enum(['gemini','deepseek','heuristic','engineer']).optional(),
    reopen: z.boolean().default(false),
    expectedUpdatedAt: z.string().datetime({ offset: true }).nullish(),
  })
  .strict()

export async function updateReportWithRevision(
  input: z.input<typeof reportUpdateSchema>
): Promise<{ report: Record<string, unknown>; revisionNumber: number }> {
  await requireRole(['engineer', 'admin'])
  const parsed = reportUpdateSchema.parse(input)
  const changes: Record<string, unknown> = {}
  if (parsed.title !== undefined) changes.title = parsed.title
  if (parsed.date !== undefined) changes.date = parsed.date
  if (parsed.location !== undefined) changes.location = parsed.location
  if (parsed.status !== undefined) changes.status = parsed.status
  if (parsed.riskScore !== undefined) changes.risk_score = parsed.riskScore
  if (parsed.keyFindings !== undefined) {
    changes.key_findings = parsed.keyFindings
    changes.findings_provenance = parsed.findingsProvenance ?? 'engineer'
  }
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('save_report_revision', {
    p_report_id: parsed.reportId,
    p_changes: changes,
    p_reopen: parsed.reopen,
    p_expected_updated_at: parsed.expectedUpdatedAt ?? null,
  })
  if (error || !data) throw error ?? new Error('Failed to save report revision')
  return data as { report: Record<string, unknown>; revisionNumber: number }
}

export async function getReportRevisions(reportId: string): Promise<ReportRevision[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('report_revisions')
    .select('*')
    .eq('report_id', uuid.parse(reportId))
    .order('revision_number', { ascending: false })

  if (error) throw error
  return (data || []) as ReportRevision[]
}

// -----------------------------------------------------------------
// A7. Assessment limitation statement
// -----------------------------------------------------------------

const limitationSchema = z
  .object({
    reportId: uuid,
    standardExclusions: z.array(z.string().max(500)).max(30),
    freeText: z.string().max(5000).nullable().optional(),
    elementNotes: z.record(z.string().max(80), z.string().max(2000)).optional(),
  })
  .strict()

export async function upsertReportLimitation(
  input: z.input<typeof limitationSchema>
): Promise<ReportLimitation> {
  const { userId } = await requireRole(['engineer', 'admin'])
  const parsed = limitationSchema.parse(input)
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('report_limitations')
    .upsert(
      {
        report_id: parsed.reportId,
        standard_exclusions: parsed.standardExclusions,
        free_text: parsed.freeText ?? null,
        element_notes: parsed.elementNotes ?? {},
        created_by: userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'report_id' }
    )
    .select()
    .single()

  if (error || !data) throw error ?? new Error('Failed to save report limitation')

  await recordAuditEvent({
    action: 'report.limitation.update',
    entityType: 'report_limitation',
    entityId: data.id,
    after: { exclusions: parsed.standardExclusions.length },
  })

  return data as ReportLimitation
}

export async function getReportLimitation(reportId: string): Promise<ReportLimitation | null> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('report_limitations')
    .select('*')
    .eq('report_id', uuid.parse(reportId))
    .maybeSingle()

  if (error) throw error
  return (data as ReportLimitation) ?? null
}

// -----------------------------------------------------------------
// A6. Cost estimates, entered by the reviewing engineer
// -----------------------------------------------------------------

const costSchema = z
  .object({
    inspectionId: uuid.nullish(),
    detectionId: uuid.nullish(),
    reportId: uuid.nullish(),
    // Kept for classification of the entry; recorded in the audit trail.
    damageType: z.enum(['crack', 'corrosion', 'spalling', 'deformation', 'leakage', 'none']),
    severity: z.enum(['low', 'medium', 'high', 'critical']),
    elementType: z
      .enum(['beam', 'column', 'slab', 'wall', 'foundation', 'facade', 'roof', 'general', 'other'])
      .default('general'),
    amountPhp: costAmountSchema,
    basis: costBasisSchema,
  })
  .strict()
  .refine((value) => Boolean(value.inspectionId || value.detectionId || value.reportId), {
    message: 'A cost estimate must be attached to an inspection, detection or report.',
  })

const costUpdateSchema = z
  .object({ costEstimateId: uuid, amountPhp: costAmountSchema, basis: costBasisSchema })
  .strict()

function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? 'Check the cost estimate and try again.'
}

/** Report-state guards (locked or signed reports) are expected refusals, not faults. */
function costGuardRefusal(error: { code?: string; message?: string } | null): string | null {
  return error?.code === '42501' && error.message ? error.message : null
}

export async function saveCostEstimate(
  input: z.input<typeof costSchema>
): Promise<ActionResult<CostEstimate>> {
  const { userId } = await requireRole([...COST_EDITOR_ROLES])
  const parsed = costSchema.safeParse(input)
  if (!parsed.success) return actionRefuse(firstIssue(parsed.error))
  const value = parsed.data
  const supabase = await createClient()
  const now = new Date().toISOString()

  const { data, error } = await supabase
    .from('cost_estimates')
    .insert({
      inspection_id: value.inspectionId ?? null,
      detection_id: value.detectionId ?? null,
      report_id: value.reportId ?? null,
      ai_low_php: null,
      ai_likely_php: null,
      ai_high_php: null,
      ai_basis: null,
      ai_confidence: null,
      table_estimate_php: null,
      divergence_flag: false,
      provenance: 'engineer',
      override_php: value.amountPhp,
      override_reason: value.basis,
      confirmed_by: userId,
      confirmed_at: now,
    })
    .select()
    .single()

  const saveRefusal = costGuardRefusal(error)
  if (saveRefusal) return actionRefuse(saveRefusal)
  if (error || !data) throw error ?? new Error('Failed to save cost estimate')

  await recordAuditEvent({
    action: 'cost_estimate.create',
    entityType: 'cost_estimate',
    entityId: data.id,
    after: {
      amountPhp: value.amountPhp,
      basis: value.basis,
      damageType: value.damageType,
      severity: value.severity,
      elementType: value.elementType,
    },
  })

  return actionOk(data as CostEstimate)
}

export async function updateCostEstimate(
  input: z.input<typeof costUpdateSchema>
): Promise<ActionResult<CostEstimate>> {
  const { userId } = await requireRole([...COST_EDITOR_ROLES])
  const parsed = costUpdateSchema.safeParse(input)
  if (!parsed.success) return actionRefuse(firstIssue(parsed.error))
  const value = parsed.data
  const supabase = await createClient()

  const { data: before, error: readError } = await supabase
    .from('cost_estimates')
    .select('id, override_php, override_reason, table_estimate_php, ai_likely_php, provenance')
    .eq('id', value.costEstimateId)
    .maybeSingle()
  if (readError) throw readError
  if (!before) return actionRefuse('This cost estimate no longer exists.')

  const { data, error } = await supabase
    .from('cost_estimates')
    .update({
      provenance: 'engineer',
      override_php: value.amountPhp,
      override_reason: value.basis,
      // The edited row is the engineer's figure; the previous values stay in the audit trail.
      table_estimate_php: null,
      ai_low_php: null,
      ai_likely_php: null,
      ai_high_php: null,
      ai_basis: null,
      ai_confidence: null,
      divergence_flag: false,
      confirmed_by: userId,
      confirmed_at: new Date().toISOString(),
    })
    .eq('id', value.costEstimateId)
    .select()
    .single()

  const updateRefusal = costGuardRefusal(error)
  if (updateRefusal) return actionRefuse(updateRefusal)
  if (error || !data) throw error ?? new Error('Failed to update cost estimate')

  await recordAuditEvent({
    action: 'cost_estimate.update',
    entityType: 'cost_estimate',
    entityId: data.id,
    before: {
      amountPhp: costAmount(before as CostEstimate),
      basis: before.override_reason ?? null,
      provenance: before.provenance,
      aiLikelyPhp: before.ai_likely_php ?? null,
    },
    after: { amountPhp: value.amountPhp, basis: value.basis },
  })

  return actionOk(data as CostEstimate)
}

export async function getCostEstimates(params: {
  inspectionId?: string
  reportId?: string
}): Promise<CostEstimate[]> {
  const supabase = await createClient()
  let query = supabase.from('cost_estimates').select('*')

  if (params.reportId) query = query.eq('report_id', uuid.parse(params.reportId))
  else if (params.inspectionId) query = query.eq('inspection_id', uuid.parse(params.inspectionId))
  else throw new Error('Provide a reportId or an inspectionId.')

  const { data, error } = await query.order('created_at', { ascending: false }).limit(100)
  if (error) throw error
  return (data || []) as CostEstimate[]
}

/** Human-readable summary used by the report print view. */
export async function summarizeCostEstimate(costEstimateId: string): Promise<string> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('cost_estimates')
    .select('*')
    .eq('id', uuid.parse(costEstimateId))
    .single()

  if (error || !data) throw error ?? new Error('Cost estimate not found')
  return summarizeCost(data as CostEstimate)
}

// -----------------------------------------------------------------
// A5. Recommendations, written and signed by the engineer
// -----------------------------------------------------------------

const recommendationSchema = z
  .object({
    inspectionId: uuid.nullish(),
    reportId: uuid.nullish(),
    detectionId: uuid.nullish(),
    draftText: z.string().max(10_000).nullish(),
    provenance: z.literal('engineer').default('engineer'),
  })
  .strict()
  .refine((value) => Boolean(value.inspectionId || value.reportId), {
    message: 'A recommendation must be attached to an inspection or a report.',
  })

export async function createRecommendation(
  input: z.input<typeof recommendationSchema>
): Promise<Recommendation> {
  const { userId } = await requireRole(['inspector', 'engineer', 'admin'])
  const parsed = recommendationSchema.parse(input)
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('recommendations')
    .insert({
      inspection_id: parsed.inspectionId ?? null,
      report_id: parsed.reportId ?? null,
      detection_id: parsed.detectionId ?? null,
      draft_text: parsed.draftText ?? null,
      status: 'draft',
      provenance: parsed.provenance,
    })
    .select()
    .single()

  if (error || !data) throw error ?? new Error('Failed to create recommendation')

  await recordAuditEvent({
    action: 'recommendation.create',
    entityType: 'recommendation',
    entityId: data.id,
    after: { provenance: parsed.provenance, signedBy: userId },
  })

  return data as Recommendation
}

const signSchema = z
  .object({
    recommendationId: uuid,
    finalText: z.string().min(1).max(10_000),
  })
  .strict()

export async function signRecommendation(
  input: z.input<typeof signSchema>
): Promise<Recommendation> {
  await requireRole(['engineer', 'admin'])
  const parsed = signSchema.parse(input)
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('sign_report_recommendation', {
    p_recommendation_id: parsed.recommendationId,
    p_final_text: parsed.finalText,
  })
  if (error || !data) throw error ?? new Error('Failed to sign recommendation')
  return data as Recommendation
}

export async function getRecommendations(params: {
  reportId?: string
  inspectionId?: string
}): Promise<Recommendation[]> {
  const supabase = await createClient()
  let query = supabase.from('recommendations').select('*')

  if (params.reportId) query = query.eq('report_id', uuid.parse(params.reportId))
  else if (params.inspectionId) query = query.eq('inspection_id', uuid.parse(params.inspectionId))
  else throw new Error('Provide a reportId or an inspectionId.')

  const { data, error } = await query.order('created_at', { ascending: false }).limit(100)
  if (error) throw error
  return (data || []) as Recommendation[]
}

export interface PhotoRecommendation {
  imageId: string
  caption: string
  location: string | null
  recommendation: AiRecommendation
  model: string | null
  recordedAt: string | null
}

/**
 * DeepSeek suggestions stored on the inspection's analysed photos. Read-only
 * input for the engineer, who writes and signs the report recommendation.
 */
export async function getPhotoRecommendations(inspectionId: string): Promise<PhotoRecommendation[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('inspection_images')
    .select('id, caption, ai_recommendation, ai_recommendation_model, ai_recommendation_at, capture_latitude, capture_longitude, capture_accuracy_m, capture_location_source')
    .eq('inspection_id', uuid.parse(inspectionId))
    .not('ai_recommendation', 'is', null)
    .order('ai_recommendation_at', { ascending: false })
    .limit(50)
  if (error) throw error
  return (data ?? []).map((row) => ({
    imageId: String(row.id),
    caption: String(row.caption ?? 'Inspection photo'),
    location: formatCaptureLocation(row),
    recommendation: row.ai_recommendation as AiRecommendation,
    model: row.ai_recommendation_model ?? null,
    recordedAt: row.ai_recommendation_at ?? null,
  }))
}

// -----------------------------------------------------------------
// Sharing
// -----------------------------------------------------------------

export async function createShareToken(reportId: string, expiresInDays = 14): Promise<ShareToken> {
  await requireRole(['engineer', 'admin'])
  const days = z.number().int().min(1).max(90).parse(expiresInDays)
  const supabase = await createClient()
  const token = randomBytes(24).toString('base64url')
  const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString()
  const { data, error } = await supabase.rpc('create_report_share', {
    p_report_id: uuid.parse(reportId), p_token: token, p_expires_at: expiresAt,
  })
  if (error || !data) throw error ?? new Error('Failed to create share token')
  return data as ShareToken
}

export async function revokeShareToken(shareTokenId: string): Promise<void> {
  await requireRole(['engineer', 'admin'])
  const supabase = await createClient()

  const { error } = await supabase.rpc('revoke_report_share', { p_share_token_id: uuid.parse(shareTokenId) })

  if (error) throw error

  await recordAuditEvent({
    action: 'report.share_token.revoke',
    entityType: 'share_token',
    entityId: shareTokenId,
  })
}

/** Recent links are staff-only; their potentially large snapshots stay server-side. */
export async function getReportShareTokens(reportId: string): Promise<ShareToken[]> {
  await requireRole(['engineer', 'admin'])
  const supabase = await createClient()
  const { data, error } = await supabase.from('share_tokens')
    .select('id,report_id,token,created_by,created_at,expires_at,revoked_at')
    .eq('report_id', uuid.parse(reportId))
    .order('created_at', { ascending: false }).limit(100)
  if (error) throw error
  return (data ?? []) as ShareToken[]
}

// -----------------------------------------------------------------
// Admin audit reader
// -----------------------------------------------------------------

export async function getAuditEvents(params: {
  entityType?: string
  action?: string
  limit?: number
} = {}): Promise<AuditEvent[]> {
  await requireRole(['admin'])
  const supabase = await createClient()

  let query = supabase.from('audit_events').select('*')
  if (params.entityType) query = query.eq('entity_type', params.entityType)
  if (params.action) query = query.eq('action', params.action)

  const { data, error } = await query
    .order('created_at', { ascending: false })
    .limit(Math.min(params.limit ?? 100, 500))

  if (error) throw error
  return (data || []) as AuditEvent[]
}


/** Reviewed data used by print/export; a failed query never becomes an empty successful publication. */
export async function getReportPublication(reportId: string): Promise<{
  recommendations: Recommendation[]
  limitation: ReportLimitation | null
  costs: CostEstimate[]
  detections: AIDamageDetection[]
  anchors: ARAnchor[]
  images: { id: string; caption: string; signed_url: string | null; location: string | null }[]
}> {
  await requireRole(['engineer', 'admin'])
  const supabase = await createClient()
  const { data: report, error: reportError } = await supabase.from('reports')
    .select('id, inspection_id, content_updated_at').eq('id', uuid.parse(reportId)).single()
  if (reportError || !report) throw reportError ?? new Error('Report not found')
  const [recommendations, limitation, costs] = await Promise.all([
    getRecommendations({ reportId }), getReportLimitation(reportId), getCostEstimates({ reportId }),
  ])
  const { getDetectionsForInspection } = await import('./ai')
  const { resolveEvidenceLocation } = await import('@/app/lib/storage-location')
  const [detections, anchorResult, imageResult] = report.inspection_id ? await Promise.all([
    getDetectionsForInspection(report.inspection_id),
    supabase.from('ar_anchors').select('*').eq('inspection_id', report.inspection_id),
    supabase.from('inspection_images').select('*').eq('inspection_id', report.inspection_id),
  ]) : [[], { data: [], error: null }, { data: [], error: null }]
  if (anchorResult.error) throw anchorResult.error
  if (imageResult.error) throw imageResult.error
  const anchors = await Promise.all((anchorResult.data ?? []).map(async (row) => {
    if (!row.snapshot_path) return row as ARAnchor
    const location = resolveEvidenceLocation(row)
    const { data, error } = await supabase.storage.from(location.bucket).createSignedUrl(location.path, 3600)
    if (error) throw new Error('Could not load captured scanning evidence for this report.')
    return { ...row, image_url: data?.signedUrl } as ARAnchor
  }))
  const images = await Promise.all((imageResult.data ?? []).map(async (row) => {
    const location = resolveEvidenceLocation(row)
    const { data, error } = await supabase.storage.from(location.bucket).createSignedUrl(location.path, 3600)
    if (error) throw new Error('Could not load photographic evidence for this report.')
    return { id: String(row.id), caption: String(row.caption ?? 'Inspection evidence'), signed_url: data?.signedUrl ?? null, location: formatCaptureLocation(row) }
  }))

  return {
    recommendations: recommendations.filter((item) => item.status === 'signed' && item.signed_at != null && item.signed_at >= report.content_updated_at),
    limitation, costs, detections, anchors, images,
  }
}

export async function getReportNarrativeContext(reportId: string): Promise<{
  title: string; riskScore: number; riskLevel: import('@/app/types').RiskLevel; findings: string;
  detections: { damageType: string; severity: string; notes?: string }[];
}> {
  await requireRole(['engineer', 'admin'])
  const supabase = await createClient()
  const { data: report, error } = await supabase.from('reports')
    .select('title,risk_score,key_findings,inspection_id').eq('id', uuid.parse(reportId)).single()
  if (error || !report) throw error ?? new Error('Report not found')
  const { getDetectionsForInspection } = await import('./ai')
  const { scoreToRiskLevel } = await import('@/app/lib/damage-score')
  const detections = report.inspection_id ? await getDetectionsForInspection(report.inspection_id) : []
  const reviewed = detections.filter((item) => item.verified_by && item.provenance !== 'legacy_synthetic')
  return { title: report.title, riskScore: report.risk_score, riskLevel: scoreToRiskLevel(report.risk_score),
    findings: report.key_findings ?? '', detections: reviewed.map((item) => ({ damageType: item.damage_type, severity: item.severity, notes: item.notes ?? undefined })) }
}
