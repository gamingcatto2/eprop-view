'use server'

import sharp from 'sharp'
import { resolveEvidenceLocation } from '@/app/lib/storage-location'
import { z } from 'zod'
import { createClient } from '@/app/lib/supabase/server'
import { requireRole } from '@/app/lib/dal'
import { enforceRateLimit } from '@/app/lib/rate-limit'
import { computeFinalDamageScore, scoreToRiskLevel, severityToScore } from '@/app/lib/damage-score'
import { referencePoseSchema } from '@/app/lib/ar/printed-reference'
import { sessionTrackingSchema } from '@/app/lib/ar/markerless'
import { buildCaptureRow, orientedDimensions } from '@/app/lib/capture/geometry'
import { captureLocationSchema, toExifGpsIfd, toLocationColumns, type CaptureLocationInput } from '@/app/lib/capture/location'
import type { ARSession, ARAnchor, ARPose, Vector3, DamageType, SeverityLevel, ScaleSource, AiRecommendation, CaptureLocationSource } from '@/app/types'

const BUCKET = 'inspection-images'
const MAX_SNAPSHOT_BYTES = 8 * 1024 * 1024

interface LinkedImageRow {
  source_anchor_id: string
  ai_recommendation: AiRecommendation | null
  capture_latitude: number | null
  capture_longitude: number | null
  capture_accuracy_m: number | null
  capture_location_source: CaptureLocationSource | null
}

/**
 * Get the active AR session for an inspection, if any.
 * Accessible to inspector, engineer, and admin.
 */
export async function getActiveARSession(inspectionId: string): Promise<ARSession | null> {
  const { userId } = await requireRole(['inspector', 'engineer', 'admin'])
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('ar_sessions')
    .select('*')
    .eq('inspection_id', inspectionId)
    .eq('started_by', userId)
    .eq('status', 'active')
    .order('started_at', { ascending: false })
    .limit(1)
    .single()

  if (error && error.code !== 'PGRST116') throw error
  return data as ARSession | null
}

/**
 * Get all anchors for an inspection.
 * Accessible to inspector, engineer, and admin.
 */
export async function getARAnchorsForInspection(inspectionId: string): Promise<ARAnchor[]> {
  await requireRole(['inspector', 'engineer', 'admin'])
  if (!z.string().uuid().safeParse(inspectionId).success) {
    throw new Error('Invalid inspection id')
  }
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('ar_anchors')
    .select('*')
    .eq('inspection_id', inspectionId)
    .order('created_at', { ascending: false })

  if (error) throw error

  // Snapshots live in a private bucket. Return short-lived URLs rather than
  // storing (or exposing) object paths as if they were image sources.
  const rawAnchors = (data || []) as ARAnchor[]

  // The photo recommendation lives on the linked inspection image.
  const linked = new Map<string, LinkedImageRow>()
  const withSnapshots = rawAnchors.filter((anchor) => anchor.snapshot_path).map((anchor) => anchor.id)
  if (withSnapshots.length) {
    const { data: images, error: imageError } = await supabase
      .from('inspection_images')
      .select('source_anchor_id, ai_recommendation, capture_latitude, capture_longitude, capture_accuracy_m, capture_location_source')
      .in('source_anchor_id', withSnapshots)
    if (imageError) console.error('Linked scan photo lookup failed:', imageError.message)
    for (const row of (images ?? []) as LinkedImageRow[]) linked.set(row.source_anchor_id, row)
  }
  const anchors = rawAnchors.map((anchor) => {
    const image = linked.get(anchor.id)
    if (!image) return anchor
    const hasOwnLocation = anchor.capture_latitude != null && anchor.capture_longitude != null
    return {
      ...anchor,
      ai_recommendation: image.ai_recommendation ?? null,
      ...(hasOwnLocation || image.capture_latitude == null ? {} : {
        capture_latitude: image.capture_latitude,
        capture_longitude: image.capture_longitude,
        capture_accuracy_m: image.capture_accuracy_m,
        capture_location_source: image.capture_location_source,
      }),
    }
  })
  const signed = await Promise.all(
    anchors.map(async (anchor) => {
      if (!anchor.snapshot_path) return anchor
      const location = resolveEvidenceLocation(anchor)
      const { data: signedData } = await supabase.storage
        .from(location.bucket)
        .createSignedUrl(location.path, 60 * 60)
      return { ...anchor, image_url: signedData?.signedUrl ?? undefined }
    })
  )

  return signed
}

/**
 * Start a new AR session for an inspection.
 * Role-gated to Inspector and Admin.
 * Inspectors can only start sessions on their own inspections.
 */
export async function startARSession(
  inspectionId: string,
  deviceInfo?: Record<string, unknown>
): Promise<ARSession> {
  const { userId, role } = await requireRole(['inspector', 'admin'])
  const supabase = await createClient()

  // Verify inspection exists and belongs to inspector if inspector
  const { data: inspection, error: inspError } = await supabase
    .from('inspections')
    .select('id, lead_inspector_id')
    .eq('id', inspectionId)
    .single()

  if (inspError || !inspection) {
    throw new Error('Inspection record not found')
  }

  if (role === 'inspector' && inspection.lead_inspector_id && inspection.lead_inspector_id !== userId) {
    throw new Error('Access denied: inspectors may only start live scanning sessions for their assigned inspections')
  }

  const { data, error } = await supabase
    .from('ar_sessions')
    .insert({
      inspection_id: inspectionId,
      started_by: userId,
      status: 'active',
      device_info: deviceInfo ?? {},
    })
    .select()
    .single()

  if (error || !data) throw error ?? new Error('Failed to start the live scanning session')
  return data as ARSession
}

/**
 * Mark an AR session as completed.
 */
export async function endARSession(sessionId: string): Promise<ARSession> {
  const { userId, role } = await requireRole(['inspector', 'admin'])
  const supabase = await createClient()

  if (role === 'inspector') {
    const { data: sessionData } = await supabase
      .from('ar_sessions')
      .select('started_by')
      .eq('id', sessionId)
      .single()

    if (sessionData?.started_by && sessionData.started_by !== userId) {
      throw new Error('Access denied: inspectors may only end their own live scanning sessions')
    }
  }

  const { data, error } = await supabase
    .from('ar_sessions')
    .update({
      status: 'completed',
      ended_at: new Date().toISOString(),
    })
    .eq('id', sessionId)
    .select()
    .single()

  if (error || !data) throw error ?? new Error('Failed to end the live scanning session')
  return data as ARSession
}

interface CreateARAnchorInput {
  sessionId: string
  inspectionId: string
  label: string
  pose: ARPose
  worldPosition?: Vector3
  damageType?: DamageType
  severity?: SeverityLevel
  detectionId?: string
  notes?: string
  snapshotDataUrl?: string
  gsdMmPerPx?: number
  scaleSource?: ScaleSource
  /** Device position at capture. Optional: capture never waits for location. */
  location?: { latitude: number; longitude: number; accuracyM: number | null; capturedAt: string }
}

const createAnchorSchema = z
  .object({
    sessionId: z.string().uuid(),
    inspectionId: z.string().uuid(),
    label: z.string().trim().min(1).max(200),
    pose: z
      .object({
        position: z.object({ x: z.number(), y: z.number(), z: z.number() }),
        quaternion: z.object({ x: z.number(), y: z.number(), z: z.number(), w: z.number() }).optional(),
        reference: referencePoseSchema.optional(),
        sessionTracking: sessionTrackingSchema.optional(),
      })
      .passthrough(),
    worldPosition: z.object({ x: z.number(), y: z.number(), z: z.number() }).optional(),
    damageType: z.enum(['crack', 'corrosion', 'spalling', 'deformation', 'leakage', 'none']).optional(),
    severity: z.enum(['low', 'medium', 'high', 'critical']).optional(),
    detectionId: z.string().uuid().optional(),
    notes: z.string().max(2000).optional(),
    snapshotDataUrl: z.string().max(12_000_000).optional(),
    gsdMmPerPx: z.number().positive().max(100).optional(),
    scaleSource: z.enum(['printed_reference', 'manual_gsd', 'unknown']).optional(),
    // Validated against the current time below.
    location: z.unknown().optional(),
  })
  .strict()
  .refine((input) => !input.pose.reference || input.pose.reference.target.inspectionId === input.inspectionId, {
    message: 'The printed reference belongs to another inspection', path: ['pose', 'reference'],
  })
  .refine((input) => !(input.pose.reference && input.pose.sessionTracking), { message: 'A marker must use one coordinate frame' })
  .refine((input) => input.pose.sessionTracking?.kind !== 'camera-frame-v1' || !!input.snapshotDataUrl,
    { message: 'Camera annotations require a real photo' })

async function storeSnapshot(
  supabase: Awaited<ReturnType<typeof createClient>>,
  dataUrl: string,
  inspectionId: string,
  userId: string,
  location: CaptureLocationInput | null
): Promise<{
  storagePath: string
  sourceWidth: number
  sourceHeight: number
  width: number
  height: number
}> {
  const match = /^data:image\/[a-z+.-]+;base64,/i.exec(dataUrl)
  if (!match) throw new Error('Invalid snapshot payload')

  const buffer = Buffer.from(dataUrl.slice(match[0].length), 'base64')
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_SNAPSHOT_BYTES) {
    throw new Error('Snapshot is empty or exceeds 8 MB')
  }

  const metadata = await sharp(buffer).metadata()
  if (!metadata.width || !metadata.height) {
    throw new Error('Snapshot is not a readable image')
  }

  let pipeline = sharp(buffer)
    .rotate()
    .resize({ width: 1920, height: 1920, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 85, mozjpeg: true })
  // Canvas JPEGs carry no EXIF. Embed the device position so the file keeps it
  // outside the database too (round trip covered by capture-location.test.ts).
  if (location) pipeline = pipeline.withExifMerge({ IFD3: toExifGpsIfd(location) })
  const normalized = await pipeline.toBuffer()

  const storagePath = `${inspectionId}/${userId}/ar-${crypto.randomUUID()}.jpg`
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(storagePath, normalized, { contentType: 'image/jpeg', upsert: false })

  if (error) throw new Error(`Snapshot upload failed: ${error.message}`)

  const stored = await sharp(normalized).metadata()
  const source = orientedDimensions(metadata)
  return {
    storagePath,
    sourceWidth: source.width,
    sourceHeight: source.height,
    width: stored.width ?? source.width,
    height: stored.height ?? source.height,
  }
}

/**
 * Persist a new AR anchor and update parent inspection damage telemetry.
 * Role-gated to Inspector and Admin.
 */
export async function createARAnchor(input: CreateARAnchorInput): Promise<ARAnchor> {
  const { userId, role } = await requireRole(['inspector', 'admin'])
  await enforceRateLimit(`ar-anchor:${userId}`, 60, 60)

  const parsed = createAnchorSchema.safeParse(input)
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? 'Invalid marker payload')
  }
  const anchorInput = parsed.data
  let location: CaptureLocationInput | null = null
  if (anchorInput.location !== undefined && anchorInput.location !== null) {
    const parsedLocation = captureLocationSchema().safeParse(anchorInput.location)
    if (!parsedLocation.success) throw new Error('The device location is not valid. Capture again without location.')
    location = parsedLocation.data
  }
  const locationColumns = location
    ? { ...toLocationColumns(location, 'device_gps'), captured_at: location.capturedAt }
    : {}
  // The server derives reference-local coordinates instead of trusting a second,
  // potentially contradictory position supplied by the client.
  if (anchorInput.pose.reference) {
    const { point, target } = anchorInput.pose.reference
    const unit = target.sizeMm / 1000
    anchorInput.pose.position = { x: point.x * unit, y: -point.y * unit, z: 0 }
    anchorInput.pose.quaternion = { x: 0, y: 0, z: 0, w: 1 }
  }

  const supabase = await createClient()

  const { data: anchorSession, error: anchorSessionError } = await supabase
    .from('ar_sessions')
    .select('inspection_id, started_by, status, device_info')
    .eq('id', anchorInput.sessionId)
    .maybeSingle()
  if (anchorSessionError) throw anchorSessionError
  if (!anchorSession || anchorSession.inspection_id !== anchorInput.inspectionId || anchorSession.status !== 'active') {
    throw new Error('An active live scanning session for this inspection is required')
  }
  if (role === 'inspector' && anchorSession.started_by !== userId) {
    throw new Error('Access denied: inspectors may only add markers to their own sessions')
  }
  if (anchorInput.pose.sessionTracking && anchorSession.device_info?.trackingSessionKey !== anchorInput.pose.sessionTracking.sessionKey) {
    throw new Error('The marker belongs to another tracking session')
  }

  // Verify inspection ownership if inspector
  if (role === 'inspector') {
    const { data: inspection, error: inspError } = await supabase
      .from('inspections')
      .select('id, lead_inspector_id')
      .eq('id', anchorInput.inspectionId)
      .single()

    if (inspError || !inspection) {
      throw new Error('Inspection record not found')
    }

    if (inspection.lead_inspector_id && inspection.lead_inspector_id !== userId) {
      throw new Error('Access denied: inspectors may only place scan markers on their own inspections')
    }
  }

  const validSeverities: SeverityLevel[] = ['low', 'medium', 'high', 'critical']
  const severity =
    anchorInput.severity && validSeverities.includes(anchorInput.severity) ? anchorInput.severity : null

  const snapshot = anchorInput.snapshotDataUrl
    ? await storeSnapshot(supabase, anchorInput.snapshotDataUrl, anchorInput.inspectionId, userId, location)
    : null
  const snapshotPath = snapshot?.storagePath ?? null

  const { data, error } = await supabase
    .from('ar_anchors')
    .insert({
      session_id: anchorInput.sessionId,
      inspection_id: anchorInput.inspectionId,
      detection_id: anchorInput.detectionId ?? null,
      label: anchorInput.label,
      damage_type: anchorInput.damageType ?? null,
      severity,
      pose: anchorInput.pose,
      world_position: anchorInput.worldPosition ?? null,
      notes: anchorInput.notes ?? '',
      snapshot_path: snapshotPath,
      ...locationColumns,
    })
    .select()
    .single()

  if (error || !data) {
    if (snapshotPath) {
      const { error: cleanupError } = await supabase.storage.from(BUCKET).remove([snapshotPath])
      if (cleanupError) console.error('AR snapshot cleanup failed after marker insert:', cleanupError.message)
    }
    throw error ?? new Error('Failed to create the scan marker')
  }

  // An AR snapshot is evidence, and the only imagery in the system with a
  // printed-reference scale. Register it so it can be annotated and exported.
  if (snapshot && snapshotPath) {
    const { data: existingImage } = await supabase
      .from('inspection_images')
      .select('id')
      .eq('source_anchor_id', data.id)
      .maybeSingle()

    if (!existingImage) {
      const captureRow = buildCaptureRow({
        // The reference span was measured on the source frame, so GSD must be
        // rescaled against the snapshot's stored pixels, not assumed equal.
        metadata: { width: snapshot.sourceWidth, height: snapshot.sourceHeight, orientation: 1 },
        storedWidth: snapshot.width,
        storedHeight: snapshot.height,
        capture: {
          lighting: 'unknown',
          surfaceState: 'unknown',
          elementType: 'other',
          gsdMmPerPx: anchorInput.gsdMmPerPx ?? null,
          scaleSource:
            anchorInput.scaleSource ?? (anchorInput.pose.reference ? 'printed_reference' : 'unknown'),
        },
      })

      const { error: imageError } = await supabase.from('inspection_images').insert({
        inspection_id: anchorInput.inspectionId,
        storage_path: snapshotPath,
        caption: anchorInput.label,
        uploader_id: userId,
        source_anchor_id: data.id,
        capture_method: anchorInput.pose.reference ? 'ar_printed_reference' : 'ar_markerless',
        ...captureRow,
        ...locationColumns,
      })
      if (imageError) {
        // The anchor is already saved; a missing image row must not fail the
        // capture, but it must be visible in logs.
        console.error('AR anchor image row creation failed:', imageError.message)
      }
    }
  }

  if (severity) {
    try {      const score = computeFinalDamageScore(severityToScore(severity), 1.2, 1.0, 1.0)
      const riskLevel = scoreToRiskLevel(score)
      await supabase
        .from('inspections')
        .update({
          risk_score: score,
          risk_level: riskLevel,
          updated_at: new Date().toISOString(),
        })
        .eq('id', anchorInput.inspectionId)
    } catch (e) {
      console.error('AR anchor inspection risk update failed:', e)
    }
  }

  return data as ARAnchor
}

/** Delete a saved marker, including one from a completed session. RLS remains enforced. */
export async function deleteARAnchor(anchorId: string): Promise<Pick<ARAnchor, 'id' | 'inspection_id'>> {
  const { userId, role } = await requireRole(['inspector', 'admin'])
  const parsedId = z.string().uuid().safeParse(anchorId)
  if (!parsedId.success) throw new Error('Invalid marker id')

  const supabase = await createClient()
  const { data: anchor, error: anchorError } = await supabase
    .from('ar_anchors')
    .select('id, session_id, inspection_id')
    .eq('id', parsedId.data)
    .maybeSingle()

  if (anchorError) throw anchorError
  if (!anchor) throw new Error('Marker not found')

  if (role === 'inspector') {
    const { data: session, error: sessionError } = await supabase
      .from('ar_sessions')
      .select('started_by')
      .eq('id', anchor.session_id)
      .maybeSingle()

    if (sessionError) throw sessionError
    if (!session || session.started_by !== userId) {
      throw new Error('Access denied: inspectors may only delete markers from their own sessions')
    }
  }

  const { data: deleted, error } = await supabase
    .from('ar_anchors')
    .delete()
    .eq('id', parsedId.data)
    .eq('inspection_id', anchor.inspection_id)
    .select('id, inspection_id')
    .maybeSingle()

  if (error) throw error
  if (!deleted) throw new Error('Marker was not deleted. It may no longer exist or you may not have permission.')
  return deleted
}

/**
 * Get all anchors (optionally filtered by project).
 * Accessible to inspector, engineer, and admin.
 */
export async function getAllARAnchors(projectId?: string, filters?: import('@/app/lib/workspace-filters').WorkspaceFilters): Promise<ARAnchor[]> {
  await requireRole(['inspector', 'engineer', 'admin'])
  const supabase = await createClient()
  const attachProjectId = (row: Record<string, unknown>, fallback?: string): ARAnchor => {
    const joinedInspection = row.inspections as { project_id?: string } | null | undefined
    const resolvedProjectId =
      (typeof row.project_id === 'string' ? row.project_id : undefined) ??
      joinedInspection?.project_id ??
      fallback
    const rest = { ...row }
    delete rest.inspections
    return {
      ...(rest as unknown as ARAnchor),
      ...(resolvedProjectId ? { project_id: resolvedProjectId } : {}),
    }
  }

  if(filters){
    const {getFilteredRecordIds}=await import('./filters')
    const ids=await getFilteredRecordIds('inspections',filters)
    if(!ids.length)return []
    let query=supabase.from('ar_anchors').select('*,inspections!inner(project_id)').in('inspection_id',ids)
    if(projectId)query=query.eq('inspections.project_id',projectId)
    const {data,error}=await query.order('created_at',{ascending:false}).limit(500)
    if(error)throw error
    return (data??[]).map((row) => attachProjectId(row as Record<string, unknown>, projectId))
  }


  if (projectId) {
    const { data: inspections } = await supabase
      .from('inspections')
      .select('id')
      .eq('project_id', projectId)

    if (!inspections || inspections.length === 0) return []
    const inspectionIds = inspections.map((i) => i.id)

    const { data, error } = await supabase
      .from('ar_anchors')
      .select('*')
      .in('inspection_id', inspectionIds)
      .order('created_at', { ascending: false })

    if (error) throw error
    return (data || []).map((row) => attachProjectId(row as Record<string, unknown>, projectId))
  }

  const { data, error } = await supabase
    .from('ar_anchors')
    .select('*, inspections(project_id)')
    .order('created_at', { ascending: false })
    .limit(100)

  if (error) throw error
  return (data || []).map((row) => attachProjectId(row as Record<string, unknown>))
}
