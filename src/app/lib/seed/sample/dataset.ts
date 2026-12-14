import { classifyCrackWidth } from '../../structural/crack-taxonomy'
import { tableEstimate } from '../../structural/cost-table'
import { summarizeReadings } from '../../structural/rebound'
import { classifySettlement } from '../../structural/settlement'
import { geojsonToWKT } from '../../geo/wkt'
import { ACCOUNT_BY_KEY, SAMPLE_ACCOUNTS, actor, type AccountKey, type ActorRef } from './accounts'
import { createClock, createRng, round, sampleId, type Clock } from './core'
import { annotationGeometryOf, buildDefect, damageTypeOf, type Box, type DefectGeometry } from './catalog/defects'
import { GLOBAL_ZONE_NAME, buildSampleZones } from './catalog/hazards'
import {
  AR_SESSIONS,
  INSPECTIONS,
  type DefectPlan,
  type ImagePlan,
  type InspectionPlan,
} from './catalog/inspections'
import { CHECKLISTS, FORENSIC, HOTSPOTS, MAINTENANCE, REBOUND, SETTLEMENT, SOIL, TRENDS } from './catalog/operations'
import { ACTIVE_SHARE_TOKEN, REPORTS, STANDARD_EXCLUSIONS, type ReportPlan } from './catalog/reports'
import {
  BUILDINGS,
  SITES,
  buildingKeyId,
  elementKeyId,
  floorKeyId,
  siteKeyId,
  type ElementType,
  type SiteKey,
} from './catalog/sites'

/**
 * Turns the catalog into database rows.
 *
 * Pure: no I/O, no randomness beyond seeded generators, and every timestamp is
 * relative to the clock passed in. Actor columns hold `acct:<key>` references
 * and model columns hold `$model:<name>` references; the writer resolves both
 * to real ids. The output is what the tests check and what the writer inserts.
 */

export type Row = Record<string, unknown>

/** Insert order: every table only references tables earlier in the list. */
export const TABLE_ORDER = [
  'projects',
  'geospatial_zones',
  'buildings',
  'floors',
  'structural_elements',
  'inspections',
  'environmental_risks',
  'ar_sessions',
  'ar_anchors',
  'inspection_images',
  'ai_analysis_jobs',
  'ai_damage_detections',
  'image_annotations',
  'image_comments',
  'settlement_observations',
  'rebound_tests',
  'rebound_readings',
  'soil_investigations',
  'reports',
  'report_revisions',
  'report_limitations',
  'recommendations',
  'cost_estimates',
  'share_tokens',
  'forensic_assessments',
  'forensic_evidence',
  'checklist_responses',
  'maintenance_priorities',
  'damage_trends',
  'risk_hotspots',
  'audit_events',
] as const

export type SampleTable = (typeof TABLE_ORDER)[number]

export type Material = 'concrete' | 'masonry' | 'steel' | 'block'

export interface SceneSpec {
  seed: string
  width: number
  height: number
  material: Material
  surface: string
  lighting: string
  defects: DefectGeometry[]
  /** A formwork line or stain the detector mistook for a defect. */
  decoy?: Box
  /** Draw the printed reference target (AR printed-reference captures). */
  reference?: boolean
}

export interface StorageObjectSpec {
  bucket: 'inspection-images' | 'reports-archive'
  path: string
  scene: SceneSpec
  owner: ActorRef | null
  site: SiteKey
  inspectionId: string | null
  uploadedAt: string
  storageClass: 'standard' | 'cold' | 'glacier' | 'archive'
  orphan?: boolean
}

export interface ChecklistPlanRow {
  id: string
  inspection_id: string
  template_code: 'flood_map' | 'geohazard_map'
  answers: Record<string, 'yes' | 'no' | 'na'>
  completed_by: ActorRef | null
  completed_at: string
  created_at: string
}

export interface SampleDataset {
  tables: Record<SampleTable, Row[]>
  objects: StorageObjectSpec[]
  checklists: ChecklistPlanRow[]
  projectIds: string[]
  globalZoneNames: string[]
  /** Values used by the identity verifier. */
  expectations: {
    inspectionsByLead: Record<string, number>
    unassignedInspections: number
    totalInspections: number
    totalReports: number
    completedReports: number
  }
}

export const SAMPLE_PREFIX = 'sample'
const IMAGE_W = 1280
const IMAGE_H = 960
const AR_W = 960
const AR_H = 720
/** Approximate phone field of view: 2·tan(35°) mm of wall per mm of distance, across 1280 px. */
const GSD_PER_MM_DISTANCE = (2 * Math.tan((35 * Math.PI) / 180)) / IMAGE_W
const PRINTED_GSD = 0.24

const ENGINEER_FOR_SITE: Record<SiteKey, AccountKey> = {
  northgate: 'sarah',
  bayview: 'david',
  stamesa: 'sarah',
  heritage: 'paolo',
  lakeside: 'david',
  antipolo: 'paolo',
  parkside: 'david',
  sanjuan: 'sarah',
}

function addMinutes(iso: string, minutes: number): string {
  return new Date(new Date(iso).getTime() + minutes * 60_000).toISOString()
}

function weightedSeverity(defect: DefectPlan): 'low' | 'medium' | 'high' | 'critical' {
  // Mirrors apply_crack_category_weight (migration 020) so rows read correctly before the trigger runs.
  const band = defect.widthMm != null && damageTypeOf(defect.kind) === 'crack' ? classifyCrackWidth(defect.widthMm) : null
  const factor = band === 'fine' ? 1.05 : band === 'medium' ? 1.15 : band === 'wide' ? 1.25 : band === 'severe' ? 1.4 : 1
  const score = Math.round(Math.min(100, defect.raw * factor))
  return score >= 80 ? 'critical' : score >= 60 ? 'high' : score >= 35 ? 'medium' : 'low'
}

const MODEL_FOR_PROVENANCE: Record<DefectPlan['provenance'], string | null> = {
  model: '$model:onnx',
  heuristic: '$model:heuristic',
  deepseek: null,
  engineer: null,
  synthetic: null,
}

const ANNOTATION_SOURCE: Record<DefectPlan['provenance'], 'manual' | 'heuristic' | 'deepseek' | 'model'> = {
  model: 'model',
  heuristic: 'heuristic',
  deepseek: 'deepseek',
  engineer: 'manual',
  synthetic: 'manual',
}

function hashPick(key: string): number {
  return Math.floor(createRng(`pick:${key}`).next() * 1000)
}

const ROUTINE_QUESTIONS: Record<string, string[]> = {
  crack: [
    'Is this crack live? Please mark the ends with pencil and date them so we can see growth next visit.',
    'Can you add a crack-card reading at the widest point?',
    'Does this crack continue on the other face of the element?',
  ],
  corrosion: [
    'Any section loss you could measure on the exposed steel?',
    'Is the staining active (wet, orange) or old and dry?',
  ],
  spalling: [
    'Did you sound the surrounding area for hollow cover?',
    'Is any loose concrete at risk of falling on people below?',
  ],
  leakage: [
    'Where is the water coming from: joint, crack or services?',
    'Was it raining during the visit, or is this seepage from groundwater?',
  ],
  deformation: ['Can you take a string-line measurement of the sag at mid-span?'],
}

const ROUTINE_ANSWERS: Record<string, string[]> = {
  crack: ['Ends marked and dated in pencil.', 'Crack card reading added to the notes.', 'Checked the far face: the crack continues through.'],
  corrosion: ['Roughly 10% section loss on the worst bar, measured with calipers.', 'Active: wet and orange on the day.'],
  spalling: ['Sounded a 1 m radius; hollow over about twice the visible spall.', 'Loose pieces removed by hand; area taped off.'],
  leakage: ['Coming through the construction joint, not the crack.', 'No rain for three days, so this is groundwater seepage.'],
  deformation: ['String line shows 28 mm at mid-span.'],
}

function routineThread(imageKey: string, defect: DefectPlan, engineer: AccountKey, uploader: AccountKey | null, daysAgo: number) {
  if (!uploader) return []
  const type = damageTypeOf(defect.kind)
  const questions = ROUTINE_QUESTIONS[type] ?? ROUTINE_QUESTIONS.crack
  const answers = ROUTINE_ANSWERS[type] ?? ROUTINE_ANSWERS.crack
  const pick = hashPick(imageKey)
  const recent = daysAgo < 50
  const question = { by: engineer, text: questions[pick % questions.length], after: 1, read: !recent }
  // Recent photos: the question is still unanswered and unread by the inspector.
  return recent ? [question] : [question, { by: uploader, text: answers[pick % answers.length], after: 2, read: true }]
}

const ACI_REFERENCE ='ACI 224R-01 Table 4.1 — humid air or soil exposure, guidance width 0.30 mm'

export function buildSampleDataset(clock: Clock = createClock()): SampleDataset {
  const tables = Object.fromEntries(TABLE_ORDER.map((table) => [table, [] as Row[]])) as Record<SampleTable, Row[]>
  const objects: StorageObjectSpec[] = []
  const checklists: ChecklistPlanRow[] = []
  const audit: Row[] = []
  const rng = createRng('sample-dataset-v1')

  const event = (
    at: string,
    by: AccountKey | null,
    action: string,
    entityType: string,
    entityId: string | null,
    metadata: Row = {},
    after: Row | null = null
  ) => {
    audit.push({
      actor_id: by ? actor(by) : null,
      actor_role: by ? ACCOUNT_BY_KEY[by].role : null,
      action,
      entity_type: entityType,
      entity_id: entityId,
      before: null,
      after,
      metadata: { ...metadata, sample: true },
      created_at: at,
    })
  }

  // ── Accounts (audit trail only; the writer creates the users) ────────────
  for (const account of SAMPLE_ACCOUNTS) {
    if (account.key === 'admin') continue
    event(clock.ago(account.joinedDaysAgo, 10), 'admin', 'user.create', 'profile', actor(account.key), { email: account.email, role: account.role })
  }
  event(clock.ago(95, 16), 'admin', 'user.deactivate', 'profile', actor('ramon'), { email: ACCOUNT_BY_KEY.ramon.email, reason: 'Left the company' })
  event(clock.ago(150, 11), 'admin', 'user.role.update', 'profile', actor('paolo'), { email: ACCOUNT_BY_KEY.paolo.email, from: 'inspector', to: 'engineer' })

  // ── Projects, buildings, floors, elements ────────────────────────────────
  const siteById = new Map<SiteKey, string>()
  for (const site of SITES) {
    const id = sampleId(siteKeyId(site.key))
    siteById.set(site.key, id)
    tables.projects.push({
      id,
      name: site.name,
      location: site.location,
      description: site.description,
      status: site.status,
      geom: geojsonToWKT({ type: 'Point', coordinates: [site.lng, site.lat] }),
      created_by: actor(site.createdBy),
      created_at: clock.ago(site.createdDaysAgo, 10),
      updated_at: clock.ago(site.archivedDaysAgo ?? Math.min(site.createdDaysAgo, 30), 10),
      archived_at: site.archivedDaysAgo != null ? clock.ago(site.archivedDaysAgo, 15) : null,
      archived_by: site.archivedDaysAgo != null ? actor('admin') : null,
    })
    event(clock.ago(site.createdDaysAgo, 10), site.createdBy, 'project.create', 'project', id, { name: site.name })
    if (site.archivedDaysAgo != null) event(clock.ago(site.archivedDaysAgo, 15), 'admin', 'project.update', 'project', id, { archived: true })
    if (site.status === 'cancelled') event(clock.ago(450, 14), site.createdBy, 'project.update', 'project', id, { status: 'cancelled' })
  }

  const elementIndex = new Map<string, { id: string; type: ElementType; floorId: string; floorName: string; buildingId: string }>()
  for (const building of BUILDINGS) {
    const buildingId = sampleId(buildingKeyId(building.key))
    const site = SITES.find((candidate) => candidate.key === building.site)!
    tables.buildings.push({
      id: buildingId,
      project_id: siteById.get(building.site),
      name: building.name,
      code: building.code,
      description: building.description,
      latitude: building.lat,
      longitude: building.lng,
      created_by: actor(site.createdBy),
      created_at: clock.ago(site.createdDaysAgo - 1, 11),
      updated_at: clock.ago(site.createdDaysAgo - 1, 11),
    })
    building.floors.forEach((floor, floorIndex) => {
      const floorId = sampleId(floorKeyId(building.key, floor.key))
      tables.floors.push({
        id: floorId,
        building_id: buildingId,
        name: floor.name,
        level: floor.level,
        sort_order: floorIndex + 1,
        created_at: clock.ago(site.createdDaysAgo - 1, 11),
      })
      for (const [type, identifier, description] of floor.elements) {
        const id = sampleId(elementKeyId(identifier, building.key))
        elementIndex.set(`${building.key}:${identifier}`, { id, type, floorId, floorName: floor.name, buildingId })
        tables.structural_elements.push({
          id,
          floor_id: floorId,
          element_type: type,
          identifier,
          description,
          created_at: clock.ago(site.createdDaysAgo - 1, 11),
        })
      }
    })
  }

  // ── Hazard layers ────────────────────────────────────────────────────────
  for (const zone of buildSampleZones()) {
    tables.geospatial_zones.push({
      id: sampleId(`zone:${zone.site ?? 'global'}:${zone.name}:${zone.zone_type}`),
      project_id: zone.site ? siteById.get(zone.site) : null,
      name: zone.name,
      zone_type: zone.zone_type,
      risk_level: zone.risk_level,
      geom: geojsonToWKT(zone.geometry),
      description: zone.description,
      source_file: zone.source_file,
      source_format: zone.source_format,
      effective_date: clock.date(zone.site === 'antipolo' ? 11 : 400),
      is_active: true,
      created_at: clock.ago(zone.site === 'antipolo' ? 11 : 400, 14),
    })
  }
  event(clock.ago(400, 14), 'admin', 'geohazard.import', 'geospatial_zone', null, { layers: tables.geospatial_zones.length })

  // ── Inspections ──────────────────────────────────────────────────────────
  const inspectionById = new Map<string, { id: string; plan: InspectionPlan; date: string; at: string }>()
  for (const plan of INSPECTIONS) {
    const id = sampleId(`inspection:${plan.key}`)
    const element = elementIndex.get(`${plan.building}:${plan.element}`)
    if (!element) throw new Error(`Inspection ${plan.key}: unknown element ${plan.building}:${plan.element}`)
    const future = plan.daysAgo < 0
    const at = future ? clock.ago(3, 16) : clock.ago(plan.daysAgo, 9)
    const date = future ? clock.dateAhead(-plan.daysAgo) : clock.date(plan.daysAgo)
    inspectionById.set(plan.key, { id, plan, date, at })
    tables.inspections.push({
      id,
      project_id: siteById.get(plan.site),
      lead_inspector_id: plan.lead ? actor(plan.lead) : null,
      inspection_date: date,
      status: plan.status,
      risk_score: plan.risk,
      risk_level: plan.risk >= 8 ? 'critical' : plan.risk >= 6 ? 'high' : plan.risk >= 4 ? 'moderate' : 'low',
      location: plan.location,
      notes: plan.notes,
      structural_element: element.type,
      floor: element.floorName,
      building_id: element.buildingId,
      floor_id: element.floorId,
      structural_element_id: element.id,
      erosion_condition: plan.erosion?.[0] ?? null,
      erosion_type: plan.erosion?.[1] ?? null,
      erosion_notes: plan.erosion?.[2] ?? null,
      created_at: at,
      updated_at: future ? at : clock.ago(Math.max(0, plan.daysAgo - 2), 17),
    })
    event(at, plan.lead ?? 'opsAdmin', 'inspection.create', 'inspection', id, { site: plan.site, status: plan.status })
  }

  // ── Environmental risk (after inspections: the erosion trigger only updates existing rows) ──
  for (const site of SITES) {
    tables.environmental_risks.push({
      id: sampleId(`envrisk:${site.key}`),
      project_id: siteById.get(site.key),
      ...site.environmental,
      assessedDaysAgo: undefined,
      assessed_date: clock.ago(site.environmental.assessedDaysAgo, 14),
      updated_at: clock.ago(site.environmental.assessedDaysAgo, 14),
    })
  }
  for (const row of tables.environmental_risks) delete row.assessedDaysAgo

  // ── Photographs, detections, jobs, annotations, comments ─────────────────
  const imageIdByKey = new Map<string, string>()
  const detectionIdsByImage = new Map<string, string[]>()
  const inspectionOfImage = new Map<string, string>()

  const addEvidence = (args: {
    imageKey: string
    imageId: string
    inspection: { id: string; plan: InspectionPlan; at: string }
    plan: Pick<ImagePlan, 'defects' | 'analysis' | 'annotation' | 'falsePositive' | 'comments'>
    uploadedAt: string
    uploader: AccountKey | null
    gsd: number | null
    geometries: DefectGeometry[]
    decoy: Box | undefined
  }) => {
    const { imageKey, imageId, inspection, plan, uploadedAt, uploader, gsd, geometries, decoy } = args
    const engineer = ENGINEER_FOR_SITE[inspection.plan.site]
    const reviewer: AccountKey = engineer === 'sarah' ? 'david' : 'sarah'

    // Jobs: what ran on this photo.
    const jobAt = addMinutes(uploadedAt, 4)
    const jobRow = (key: string, method: 'model' | 'heuristic' | 'deepseek', status: 'completed' | 'failed' | 'running', detail: Row, error = '') => ({
      id: sampleId(`job:${imageKey}:${key}`),
      image_id: imageId,
      model_id: method === 'model' ? '$model:onnx' : method === 'heuristic' ? '$model:heuristic' : null,
      status,
      error_message: error,
      method,
      method_detail: detail,
      started_at: jobAt,
      completed_at: status === 'running' ? null : addMinutes(jobAt, 1),
      created_at: jobAt,
    })
    const crackCount = plan.defects.filter((defect) => damageTypeOf(defect.kind) === 'crack').length
    switch (plan.analysis) {
      case 'model':
        tables.ai_analysis_jobs.push(jobRow('1', 'model', 'completed', { primary: 'model', flag: 'on', crack_count: crackCount, other_count: plan.defects.length - crackCount + (plan.falsePositive ? 1 : 0), trained_latency_ms: 840 + rng.int(0, 400) }))
        break
      case 'heuristic':
        tables.ai_analysis_jobs.push(jobRow('1', 'heuristic', 'completed', { primary: 'heuristic', flag: 'off', heuristic_latency_ms: 120 + rng.int(0, 80) }))
        break
      case 'deepseek':
        tables.ai_analysis_jobs.push(jobRow('1', 'deepseek', 'completed', { model: 'deepseek-flash', fallback_reason: null }))
        break
      case 'failed':
        tables.ai_analysis_jobs.push(jobRow('1', 'deepseek', 'failed', { model: 'deepseek-flash' }, 'DeepSeek is temporarily unavailable (HTTP 503) after one retry. Nothing was saved; run the local detector instead.'))
        tables.ai_analysis_jobs.push({ ...jobRow('2', 'heuristic', 'completed', { primary: 'heuristic', flag: 'off', fallback_reason: 'Run manually after the DeepSeek failure' }), started_at: addMinutes(jobAt, 30), completed_at: addMinutes(jobAt, 31), created_at: addMinutes(jobAt, 30) })
        break
      case 'running':
        tables.ai_analysis_jobs.push(jobRow('1', 'model', 'running', { primary: 'model', flag: 'on' }))
        break
      case 'empty':
        tables.ai_analysis_jobs.push(jobRow('1', 'model', 'completed', { primary: 'model', flag: 'on', crack_count: 0, other_count: 0, trained_latency_ms: 790 }))
        break
      default:
        break
    }

    // Detections.
    const detectionIds: string[] = []
    const detectionAt = addMinutes(jobAt, 1)
    plan.defects.forEach((defect, index) => {
      const manual = defect.provenance === 'engineer'
      if (plan.analysis === 'running' || (plan.analysis === 'none' && !manual) || (plan.analysis === 'failed' && defect.provenance !== 'heuristic' && !manual)) return
      const id = sampleId(`det:${imageKey}:${index}`)
      detectionIds[index] = id
      const geometry = geometries[index]
      const isCrack = damageTypeOf(defect.kind) === 'crack'
      const band = isCrack && defect.widthMm != null ? classifyCrackWidth(defect.widthMm) : null
      const verifier = inspection.plan.site === 'heritage' ? 'paolo' : index % 2 === 0 ? engineer : reviewer
      tables.ai_damage_detections.push({
        id,
        image_id: imageId,
        model_id: MODEL_FOR_PROVENANCE[defect.provenance],
        damage_type: damageTypeOf(defect.kind),
        severity: weightedSeverity(defect),
        severity_score: defect.raw,
        raw_severity_score: defect.raw,
        confidence: defect.confidence,
        bbox: geometry.bbox,
        verified_by: defect.review === 'verified' ? actor(manual ? engineer : verifier) : null,
        verified_at: defect.review === 'verified' ? addMinutes(uploadedAt, 60 * 24 * 2 + index * 7) : null,
        is_rejected: defect.review === 'rejected',
        notes: defect.note,
        provenance: defect.provenance,
        crack_width_mm: isCrack && defect.widthMm != null && gsd != null ? defect.widthMm : null,
        crack_width_band: band,
        crack_orientation: isCrack ? defect.orientation ?? 'diagonal' : null,
        crack_pattern: isCrack ? defect.pattern ?? 'single' : null,
        crack_cause: isCrack ? defect.cause ?? 'unknown' : null,
        aci_reference: isCrack ? ACI_REFERENCE : null,
        created_at: manual ? addMinutes(uploadedAt, 60 * 24) : detectionAt,
      })
    })
    if (plan.falsePositive && decoy && (plan.analysis === 'model' || plan.analysis === 'heuristic')) {
      const id = sampleId(`det:${imageKey}:decoy`)
      tables.ai_damage_detections.push({
        id,
        image_id: imageId,
        model_id: plan.analysis === 'model' ? '$model:onnx' : '$model:heuristic',
        damage_type: 'crack',
        severity: 'low',
        severity_score: 28,
        raw_severity_score: 28,
        confidence: 0.47,
        bbox: decoy,
        verified_by: null,
        verified_at: null,
        is_rejected: true,
        notes: 'Rejected: formwork tie line, not a crack.',
        provenance: plan.analysis,
        crack_orientation: 'horizontal',
        crack_pattern: 'single',
        crack_cause: 'none',
        created_at: detectionAt,
      })
    }
    detectionIdsByImage.set(imageKey, detectionIds)

    // Annotations.
    const annotator = uploader
    const annotationAt = addMinutes(uploadedAt, 60 * 5)
    const reviewedAt = addMinutes(uploadedAt, 60 * 24 * 4)
    const annotationRow = (index: number, defect: DefectPlan, status: 'draft' | 'submitted' | 'approved' | 'rejected', notes = '') => {
      const geometry = geometries[index]
      const shape = annotationGeometryOf(geometry)
      const isCrack = damageTypeOf(defect.kind) === 'crack'
      const corrected = status !== 'draft'
      return {
        id: sampleId(`ann:${imageKey}:${index}`),
        image_id: imageId,
        damage_type: damageTypeOf(defect.kind),
        severity: weightedSeverity(defect),
        severity_score: defect.raw,
        ...shape,
        crack_width_mm: isCrack && gsd != null && defect.widthMm != null ? defect.widthMm : null,
        measured_width_px: isCrack && gsd != null && defect.widthMm != null ? round(defect.widthMm / gsd, 2) : null,
        mask_path: null,
        source: corrected && defect.provenance !== 'engineer' && index % 2 === 1 ? 'manual' : ANNOTATION_SOURCE[defect.provenance],
        source_confidence: defect.provenance === 'engineer' ? null : defect.confidence,
        original_geometry: shape.geometry_kind === 'polygon' ? { polygon: shape.polygon } : { bbox: shape.bbox },
        status,
        notes,
        created_by: annotator ? actor(annotator) : null,
        reviewed_by: status === 'approved' || status === 'rejected' ? actor('david') : null,
        reviewed_at: status === 'approved' || status === 'rejected' ? reviewedAt : null,
        created_at: annotationAt,
        updated_at: status === 'approved' || status === 'rejected' ? reviewedAt : annotationAt,
      }
    }
    switch (plan.annotation) {
      case 'draft':
      case 'submitted':
      case 'approved':
        plan.defects.forEach((defect, index) => tables.image_annotations.push(annotationRow(index, defect, plan.annotation as 'draft' | 'submitted' | 'approved')))
        break
      case 'mixed':
        plan.defects.forEach((defect, index) =>
          tables.image_annotations.push(
            index === 0 ? annotationRow(index, defect, 'approved') : annotationRow(index, defect, 'rejected', 'Rejected: outline drawn on the wrong crack. Redraw along the lower crack.')
          )
        )
        break
      case 'clean':
        tables.image_annotations.push({
          id: sampleId(`ann:${imageKey}:none`),
          image_id: imageId,
          damage_type: 'none',
          severity: null,
          severity_score: null,
          geometry_kind: 'none',
          polygon: null,
          bbox: null,
          source: 'manual',
          status: 'approved',
          notes: 'No findings: clean negative sample.',
          created_by: annotator ? actor(annotator) : null,
          reviewed_by: actor('david'),
          reviewed_at: reviewedAt,
          created_at: annotationAt,
          updated_at: reviewedAt,
        })
        break
      default:
        break
    }

    // Comments: the photo's own thread, or a routine review exchange on every other photo with findings.
    const thread = plan.comments ?? (plan.defects.length && hashPick(imageKey) % 2 === 0 ? routineThread(imageKey, plan.defects[0], engineer, uploader, inspection.plan.daysAgo) : [])
    thread.forEach((comment, index) => {
      tables.image_comments.push({
        id: sampleId(`comment:${imageKey}:${index}`),
        image_id: imageId,
        author_id: actor(comment.by),
        content: comment.text,
        is_read: comment.read,
        created_at: addMinutes(uploadedAt, comment.after * 1440 + 60 * (2 + index)),
      })
    })
  }

  for (const plan of INSPECTIONS) {
    const inspection = inspectionById.get(plan.key)!
    plan.images.forEach((image, index) => {
      const imageId = sampleId(`image:${image.key}`)
      imageIdByKey.set(image.key, imageId)
      inspectionOfImage.set(image.key, plan.key)
      const geometries = image.defects.map((defect, defectIndex) =>
        buildDefect({ kind: defect.kind, at: defect.at, size: defect.size, angle: defect.angle, widthMm: defect.widthMm, seed: `${image.key}:${defectIndex}` })
      )
      const decoyRng = createRng(`decoy:${image.key}`)
      const decoy: Box | undefined = image.falsePositive
        ? { x: round(decoyRng.range(0.08, 0.2), 4), y: round(decoyRng.range(0.12, 0.2), 4), width: round(decoyRng.range(0.3, 0.45), 4), height: 0.03 }
        : undefined
      const uploader = plan.lead
      const uploadedAt = addMinutes(inspection.at, 60 + index * 25)
      const gsd = image.scale === 'manual_gsd' && image.distanceMm ? round(image.distanceMm * GSD_PER_MM_DISTANCE, 4) : null
      const bucket = image.archived ? 'reports-archive' : 'inspection-images'
      const path = `${SAMPLE_PREFIX}/${inspection.id}/${imageId}.jpg`
      tables.inspection_images.push({
        id: imageId,
        inspection_id: inspection.id,
        storage_path: path,
        storage_bucket: bucket,
        caption: image.caption,
        uploaded_at: uploadedAt,
        uploader_id: uploader ? actor(uploader) : null,
        source_width_px: IMAGE_W,
        source_height_px: IMAGE_H,
        width_px: IMAGE_W,
        height_px: IMAGE_H,
        captured_at: addMinutes(uploadedAt, -20),
        distance_mm: image.distanceMm ?? null,
        gsd_mm_per_px: gsd,
        scale_source: gsd != null ? 'manual_gsd' : 'unknown',
        lighting: image.lighting ?? 'unknown',
        surface_state: image.surface ?? 'dry',
        element_type: image.elementType ?? 'other',
        capture_method: 'upload',
        camera_model: image.camera ?? null,
        training_eligible: false,
        capture_notes: image.captureNotes ?? (gsd != null ? `Distance measured with a laser meter (${image.distanceMm} mm).` : ''),
        annotation_suggested_at: image.annotation === 'none' ? null : addMinutes(uploadedAt, 5),
      })
      objects.push({
        bucket,
        path,
        owner: uploader ? actor(uploader) : null,
        site: plan.site,
        inspectionId: inspection.id,
        uploadedAt,
        storageClass: image.archived ? 'archive' : 'standard',
        scene: {
          seed: image.key,
          width: IMAGE_W,
          height: IMAGE_H,
          material: image.material ?? 'concrete',
          surface: image.surface ?? 'dry',
          lighting: image.lighting ?? 'diffuse',
          defects: geometries,
          decoy,
        },
      })
      addEvidence({ imageKey: image.key, imageId, inspection, plan: image, uploadedAt, uploader, gsd, geometries, decoy })
    })
  }

  // ── AR sessions, anchors and AR captures ─────────────────────────────────
  for (const session of AR_SESSIONS) {
    const inspection = inspectionById.get(session.inspection)!
    const sessionId = sampleId(`ar:${session.key}`)
    const startedAt = addMinutes(inspection.at, 30)
    const trackingKey = `sample-${session.key.toLowerCase()}-${sessionId.slice(0, 8)}`
    tables.ar_sessions.push({
      id: sessionId,
      inspection_id: inspection.id,
      started_by: actor(session.by),
      status: session.status,
      started_at: startedAt,
      ended_at: session.status === 'completed' ? addMinutes(startedAt, session.durationMinutes) : null,
      device_info: {
        device: session.device,
        mode: session.mode === 'printed_reference' ? 'printed-reference' : 'markerless',
        ...(session.mode === 'markerless' ? { trackingSessionKey: trackingKey } : { referenceTargetId: `sample-target-${session.inspection}` }),
        sample: true,
      },
    })
    const anchorRng = createRng(`anchors:${session.key}`)
    session.anchors.forEach((anchor) => {
      const anchorId = sampleId(`anchor:${anchor.key}`)
      const at = addMinutes(startedAt, anchor.minutesIn)
      const position = { x: round(anchorRng.range(-1.2, 1.2), 3), y: round(anchorRng.range(0.4, 1.8), 3), z: round(anchorRng.range(-2.5, -0.6), 3) }
      const pose =
        session.mode === 'printed_reference'
          ? {
              position,
              quaternion: { x: 0, y: 0, z: 0, w: 1 },
              reference: {
                kind: 'printed-reference-v1',
                target: { id: `sample-target-${session.inspection}`, inspectionId: inspection.id, label: 'Printed reference 150 mm', sizeMm: 150 },
                point: { x: round(anchorRng.range(0.4, 2.4), 3), y: round(anchorRng.range(-0.8, 1.6), 3) },
              },
            }
          : {
              position,
              quaternion: { x: 0, y: round(anchorRng.range(-0.2, 0.2), 3), z: 0, w: 0.98 },
              sessionTracking: { kind: 'webxr-session-v1', sessionKey: trackingKey, localId: anchor.key },
            }
      const capture = anchor.capture ?? []
      const geometries = capture.map((defect, index) =>
        buildDefect({ kind: defect.kind, at: defect.at, size: defect.size, angle: defect.angle, widthMm: defect.widthMm, seed: `${anchor.key}:${index}` })
      )
      const path = `${SAMPLE_PREFIX}/${inspection.id}/ar/${anchorId}.jpg`
      const captureImageId = capture.length ? sampleId(`image:${anchor.key}`) : null
      tables.ar_anchors.push({
        id: anchorId,
        session_id: sessionId,
        inspection_id: inspection.id,
        detection_id: captureImageId && capture[0].review === 'verified' ? sampleId(`det:${anchor.key}:0`) : null,
        label: anchor.label,
        damage_type: anchor.damage,
        severity: anchor.severity,
        pose,
        world_position: position,
        notes: anchor.notes,
        snapshot_path: path,
        snapshot_bucket: 'inspection-images',
        created_at: at,
      })
      objects.push({
        bucket: 'inspection-images',
        path,
        owner: actor(session.by),
        site: inspection.plan.site,
        inspectionId: inspection.id,
        uploadedAt: at,
        storageClass: 'standard',
        scene: {
          seed: anchor.key,
          width: AR_W,
          height: AR_H,
          material: inspection.plan.site === 'heritage' ? 'steel' : 'concrete',
          surface: 'dry',
          lighting: 'diffuse',
          defects: geometries,
          reference: session.mode === 'printed_reference',
        },
      })
      if (!captureImageId) return
      const printed = session.mode === 'printed_reference'
      imageIdByKey.set(anchor.key, captureImageId)
      inspectionOfImage.set(anchor.key, session.inspection)
      tables.inspection_images.push({
        id: captureImageId,
        inspection_id: inspection.id,
        storage_path: path,
        storage_bucket: 'inspection-images',
        caption: `AR capture — ${anchor.label}`,
        uploaded_at: at,
        uploader_id: actor(session.by),
        source_anchor_id: anchorId,
        source_width_px: AR_W,
        source_height_px: AR_H,
        width_px: AR_W,
        height_px: AR_H,
        captured_at: at,
        distance_mm: printed ? 600 : null,
        gsd_mm_per_px: printed ? PRINTED_GSD : null,
        scale_source: printed ? 'printed_reference' : 'unknown',
        lighting: 'diffuse',
        surface_state: 'dry',
        element_type: inspection.plan.element.startsWith('C-') ? 'column' : inspection.plan.element.startsWith('S') ? 'slab' : 'other',
        capture_method: printed ? 'ar_printed_reference' : 'ar_markerless',
        camera_model: session.device,
        training_eligible: false,
        capture_notes: printed ? 'Scale from the printed 150 mm reference target in frame.' : 'Markerless capture; no metric scale.',
        annotation_suggested_at: addMinutes(at, 5),
      })
      const analysis = capture[0].provenance === 'deepseek' ? 'deepseek' : capture[0].provenance === 'model' ? 'model' : 'heuristic'
      addEvidence({
        imageKey: anchor.key,
        imageId: captureImageId,
        inspection,
        plan: { defects: capture, analysis, annotation: printed ? 'submitted' : 'none' },
        uploadedAt: at,
        uploader: session.by,
        gsd: printed ? PRINTED_GSD : null,
        geometries,
        decoy: undefined,
      })
    })
    event(startedAt, session.by, 'ar.session.start', 'ar_session', sessionId, { mode: session.mode, anchors: session.anchors.length })
  }

  // Orphaned object: uploaded, never linked to an inspection photo.
  objects.push({
    bucket: 'inspection-images',
    path: `${SAMPLE_PREFIX}/orphans/${sampleId('orphan:1')}.jpg`,
    owner: actor('juan'),
    site: 'bayview',
    inspectionId: null,
    uploadedAt: clock.ago(250, 15),
    storageClass: 'standard',
    orphan: true,
    scene: { seed: 'orphan', width: IMAGE_W, height: IMAGE_H, material: 'concrete', surface: 'dry', lighting: 'low_light', defects: [] },
  })

  // ── Settlement ───────────────────────────────────────────────────────────
  for (const [buildingKey, series] of Object.entries(SETTLEMENT)) {
    const buildingId = sampleId(buildingKeyId(buildingKey))
    series.readings.forEach(([days, tilt, differential, method, inspectionKey], index) => {
      const inspection = inspectionKey ? inspectionById.get(inspectionKey) : undefined
      const recorder = inspection?.plan.lead ?? series.recordedBy
      tables.settlement_observations.push({
        id: sampleId(`settlement:${buildingKey}:${index}`),
        building_id: buildingId,
        inspection_id: inspection?.id ?? null,
        observed_at: clock.ago(days, 10),
        tilt_mm_per_m: tilt,
        differential_settlement_mm: differential,
        classification: classifySettlement(tilt, differential),
        measurement_method: method,
        notes: inspection ? `Reading taken during inspection ${inspectionKey}.` : 'Scheduled monitoring round.',
        recorded_by: actor(recorder),
        created_at: clock.ago(days, 12),
      })
    })
  }

  // ── Rebound hammer ───────────────────────────────────────────────────────
  for (const plan of REBOUND) {
    const inspection = inspectionById.get(plan.inspection)!
    const element = elementIndex.get(`${inspection.plan.building}:${plan.element}`)
    const readingRng = createRng(`rebound:${plan.inspection}`)
    const values = Array.from({ length: 12 }, () => Math.round(readingRng.normal(plan.mean, plan.spread)))
    if (plan.outlier != null) values[7] = plan.outlier
    const summary = summarizeReadings(values)
    const outliers = new Set(summary.outlierValues)
    const testId = sampleId(`rebound:${plan.inspection}`)
    tables.rebound_tests.push({
      id: testId,
      inspection_id: inspection.id,
      structural_element_id: element?.id ?? null,
      test_date: inspection.date,
      impact_direction: plan.direction,
      instrument_serial: plan.serial,
      readings_count: summary.readingsCount,
      outlier_count: summary.outlierCount,
      mean_rebound: summary.meanRebound,
      corrected_rebound: summary.correctedRebound,
      estimated_strength_mpa: summary.estimatedStrengthMpa,
      correlation_reference: summary.correlationReference,
      performed_by: inspection.plan.lead ? actor(inspection.plan.lead) : null,
      notes: plan.note,
      created_at: addMinutes(inspection.at, 90),
    })
    values.forEach((value, index) =>
      tables.rebound_readings.push({
        id: sampleId(`rebound:${plan.inspection}:${index}`),
        test_id: testId,
        reading_index: index + 1,
        rebound_value: value,
        is_outlier: outliers.has(value),
      })
    )
  }

  // ── Soil ─────────────────────────────────────────────────────────────────
  SOIL.forEach((plan, index) => {
    tables.soil_investigations.push({
      id: sampleId(`soil:${plan.site}:${plan.borehole}`),
      project_id: siteById.get(plan.site),
      building_id: plan.building ? sampleId(buildingKeyId(plan.building)) : null,
      borehole_id: plan.borehole,
      depth_m: plan.depth,
      soil_classification: plan.classification,
      spt_n_value: plan.spt,
      groundwater_depth_m: plan.groundwater,
      liquefaction_susceptibility: plan.liquefaction,
      investigation_date: clock.date(plan.daysAgo),
      source: plan.source,
      notes: plan.notes,
      recorded_by: actor(plan.by),
      created_at: clock.ago(plan.daysAgo - 1, 15),
    })
    if (index % 3 === 0) event(clock.ago(plan.daysAgo - 1, 15), plan.by, 'soil_investigation.create', 'soil_investigation', sampleId(`soil:${plan.site}:${plan.borehole}`), { borehole: plan.borehole })
  })

  // ── Reports ──────────────────────────────────────────────────────────────
  const reportIdByNumber = new Map<number, string>()
  for (const plan of REPORTS) {
    buildReport(plan)
  }

  function buildReport(plan: ReportPlan) {
    const inspection = inspectionById.get(plan.inspection)!
    const id = sampleId(`report:${plan.number}`)
    reportIdByNumber.set(plan.number, id)
    const daysAgo = inspection.plan.daysAgo
    const createdDays = Math.max(0, daysAgo - plan.createdAfter)
    const editedDays = Math.max(0, daysAgo - plan.editedAfter)
    const createdAt = clock.ago(createdDays, 13)
    const editedAt = clock.ago(editedDays, 16)
    const reportCode = `RPT-SMP-${String(plan.number).padStart(3, '0')}`
    const completed = plan.status === 'completed'
    const reviewedAt = completed ? clock.ago(editedDays, 17) : null
    const site = SITES.find((candidate) => candidate.key === inspection.plan.site)!

    tables.reports.push({
      id,
      report_id: reportCode,
      title: plan.title,
      project_id: siteById.get(inspection.plan.site),
      inspection_id: inspection.id,
      date: clock.date(createdDays),
      location: `${site.name} — ${inspection.plan.location.split(' — ').slice(-1)[0]}`,
      status: plan.status,
      lead_inspector_id: inspection.plan.lead ? actor(inspection.plan.lead) : null,
      risk_score: plan.risk,
      key_findings: plan.findings,
      created_by: actor(plan.author),
      reviewed_by: completed && plan.reviewer ? actor(plan.reviewer) : null,
      reviewed_at: reviewedAt,
      last_edited_by: actor(plan.author),
      last_edited_at: editedAt,
      content_updated_at: editedAt,
      findings_provenance: plan.provenance,
      created_at: createdAt,
      updated_at: reviewedAt ?? editedAt,
    })
    event(createdAt, plan.author, 'report.create', 'report', id, { report_id: reportCode })

    // Revisions: each earlier wording, then the current one.
    const wordings = [...plan.drafts, plan.findings]
    const statuses = wordings.map((_, index) => (index === wordings.length - 1 ? plan.status : index === 0 ? 'open' : plan.status === 'completed' ? 'in_review' : 'open'))
    wordings.forEach((findings, index) => {
      const fraction = wordings.length === 1 ? 1 : index / (wordings.length - 1)
      const at = new Date(new Date(createdAt).getTime() + fraction * (new Date(editedAt).getTime() - new Date(createdAt).getTime())).toISOString()
      const editor = index % 2 === 1 && plan.reviewer ? plan.reviewer : plan.author
      tables.report_revisions.push({
        id: sampleId(`revision:${plan.number}:${index + 1}`),
        report_id: id,
        revision_number: index + 1,
        snapshot: {
          title: index === wordings.length - 1 ? plan.title : `${plan.title} (draft ${index + 1})`,
          status: statuses[index],
          risk_score: round(Math.max(0, plan.risk - (wordings.length - 1 - index) * 0.6), 1),
          key_findings: findings,
        },
        changed_by: actor(editor),
        changed_at: at,
      })
      event(at, editor, 'report.revision.save', 'report', id, { report_id: reportCode, revision: index + 1, status: statuses[index] })
    })
    if (completed) event(reviewedAt!, plan.reviewer ?? plan.author, 'report.complete', 'report', id, { report_id: reportCode })

    if (plan.limitations) {
      const excavated = /trial pit/i.test(inspection.plan.notes)
      tables.report_limitations.push({
        id: sampleId(`limitation:${plan.number}`),
        report_id: id,
        standard_exclusions: excavated ? STANDARD_EXCLUSIONS.filter((_, index) => index !== 1) : STANDARD_EXCLUSIONS,
        free_text: plan.limitations.free,
        element_notes: plan.limitations.elements ?? {},
        created_by: actor(plan.author),
        created_at: addMinutes(createdAt, 20),
        updated_at: editedAt,
      })
    }

    const imageDetections = inspection.plan.images.flatMap((image) => (detectionIdsByImage.get(image.key) ?? []).filter(Boolean))
    plan.recommendations.forEach((rec, index) => {
      const recId = sampleId(`recommendation:${plan.number}:${index}`)
      const signedAt = rec.signer && rec.signedOffset != null ? clock.ago(Math.max(0, editedDays + rec.signedOffset), 16, 45) : null
      tables.recommendations.push({
        id: recId,
        report_id: id,
        inspection_id: inspection.id,
        detection_id: imageDetections[0] ?? null,
        draft_text: rec.draft,
        final_text: rec.status === 'draft' ? null : rec.final ?? rec.draft,
        status: rec.status,
        provenance: rec.provenance,
        signed_by: rec.status === 'draft' ? null : rec.signer ? actor(rec.signer) : null,
        signed_at: rec.status === 'draft' ? null : signedAt,
        created_by: actor(plan.author),
        created_at: addMinutes(createdAt, 30 + index * 10),
        updated_at: signedAt ?? addMinutes(createdAt, 30 + index * 10),
      })
      if (rec.status !== 'draft' && signedAt) event(signedAt, rec.signer!, 'recommendation.sign', 'recommendation', recId, { report_id: reportCode })
    })

    plan.costs.forEach((cost, index) => {
      const table = tableEstimate(cost.damage, cost.severity, cost.element)
      const likely = cost.aiFactor != null ? Math.round((table * cost.aiFactor) / 500) * 500 : null
      const divergence = likely != null && (table === 0 || likely < table * 0.5 || likely > table * 2)
      const confirmer = plan.reviewer ?? plan.author
      tables.cost_estimates.push({
        id: sampleId(`cost:${plan.number}:${index}`),
        inspection_id: inspection.id,
        detection_id: cost.detection != null ? imageDetections[cost.detection] ?? null : null,
        report_id: id,
        ai_low_php: likely != null ? Math.round((likely * 0.7) / 500) * 500 : null,
        ai_likely_php: likely,
        ai_high_php: likely != null ? Math.round((likely * 1.5) / 500) * 500 : null,
        ai_basis: cost.basis,
        ai_confidence: likely != null ? round(0.45 + ((plan.number * 7 + index) % 40) / 100, 3) : null,
        table_estimate_php: table,
        divergence_flag: divergence,
        provenance: cost.provenance,
        override_php: cost.override?.php ?? null,
        override_reason: cost.override?.reason ?? null,
        confirmed_by: cost.confirmed ? actor(confirmer) : null,
        confirmed_at: cost.confirmed ? addMinutes(editedAt, -60) : null,
        created_by: actor(plan.author),
        created_at: addMinutes(createdAt, 45 + index * 5),
      })
    })

    if (plan.share) {
      // Share links live at most 90 days: the active one has 60 left, the expired one ran out 5 days ago.
      const shareAt = plan.share === 'expired' ? clock.ago(95, 10) : clock.ago(Math.max(0, Math.min(editedDays - 1, 30)), 10)
      const expires = plan.share === 'expired' ? clock.ago(5, 10) : clock.ahead(60, 10)
      const shareId = sampleId(`share:${plan.number}`)
      tables.share_tokens.push({
        id: shareId,
        report_id: id,
        token: plan.share === 'active' ? ACTIVE_SHARE_TOKEN : `sample-share-${plan.share}-${String(plan.number).padStart(3, '0')}-${sampleId(`share:${plan.number}`).slice(0, 8)}`.slice(0, 32),
        created_by: actor(plan.reviewer ?? plan.author),
        created_at: shareAt,
        expires_at: expires,
        revoked_at: plan.share === 'revoked' ? clock.ago(12, 9) : null,
        snapshot: null, // filled in below, once limitations, recommendations and costs exist
      })
      event(shareAt, plan.reviewer ?? plan.author, 'report.share_token.create', 'share_token', shareId, { report_id: reportCode })
      if (plan.share === 'revoked') event(clock.ago(12, 9), plan.reviewer ?? plan.author, 'report.share_token.revoke', 'share_token', shareId, { report_id: reportCode })
    }
  }

  // Share snapshots, in the same shape create_report_share (migration 018) stores.
  for (const share of tables.share_tokens) {
    const report = tables.reports.find((row) => row.id === share.report_id)!
    const limitation = tables.report_limitations.find((row) => row.report_id === report.id)
    share.snapshot = {
      report: {
        report_id: report.report_id,
        title: report.title,
        date: report.date,
        location: report.location,
        status: report.status,
        risk_score: report.risk_score,
        key_findings: report.key_findings,
        findings_provenance: report.findings_provenance,
        reviewed_at: report.reviewed_at,
      },
      limitation: limitation
        ? { standard_exclusions: limitation.standard_exclusions, free_text: limitation.free_text, element_notes: limitation.element_notes }
        : null,
      recommendations: tables.recommendations
        .filter((row) => row.report_id === report.id && row.status === 'signed' && String(row.signed_at) >= String(report.content_updated_at))
        .map((row) => ({ id: row.id, final_text: row.final_text, signed_at: row.signed_at, provenance: row.provenance })),
      cost_estimates: tables.cost_estimates
        .filter((row) => row.report_id === report.id)
        .map((row) => ({
          table_estimate_php: row.table_estimate_php,
          ai_low_php: row.ai_low_php,
          ai_high_php: row.ai_high_php,
          ai_likely_php: row.ai_likely_php,
          provenance: row.provenance,
          divergence_flag: row.divergence_flag,
          confirmed_at: row.confirmed_at,
        })),
    }
  }

  // ── Forensic ─────────────────────────────────────────────────────────────
  for (const plan of FORENSIC) {
    const inspection = inspectionById.get(plan.inspection)!
    const assessmentId = sampleId(`forensic:${plan.inspection}`)
    const at = clock.ago(Math.max(0, inspection.plan.daysAgo - 4), 14)
    tables.forensic_assessments.push({
      id: assessmentId,
      inspection_id: inspection.id,
      report_id: plan.report != null ? reportIdByNumber.get(plan.report) : null,
      failure_hypothesis: plan.hypothesis,
      mechanism_narrative: plan.narrative,
      conclusion: plan.conclusion,
      recommended_next_step: plan.next,
      author_id: actor(plan.author),
      created_at: at,
      updated_at: at,
    })
    event(at, plan.author, 'forensic_assessment.create', 'forensic_assessment', assessmentId, { hypothesis: plan.hypothesis })
    plan.evidence.forEach(([imageKey, detectionIndex, note], index) => {
      const imageId = imageIdByKey.get(imageKey)
      const detectionId = detectionIndex != null ? detectionIdsByImage.get(imageKey)?.[detectionIndex] ?? null : null
      if (!imageId && !detectionId) return
      tables.forensic_evidence.push({
        id: sampleId(`evidence:${plan.inspection}:${index}`),
        assessment_id: assessmentId,
        image_id: imageId ?? null,
        detection_id: detectionId,
        note,
        created_at: at,
      })
    })
  }

  // ── Checklists ───────────────────────────────────────────────────────────
  for (const [inspectionKey, answers] of Object.entries(CHECKLISTS)) {
    const inspection = inspectionById.get(inspectionKey)!
    const completedAt = addMinutes(inspection.at, 150)
    for (const [code, set] of [['flood_map', answers.flood], ['geohazard_map', answers.geo]] as const) {
      if (!set) continue
      checklists.push({
        id: sampleId(`checklist:${inspectionKey}:${code}`),
        inspection_id: inspection.id,
        template_code: code,
        answers: set,
        completed_by: inspection.plan.lead ? actor(inspection.plan.lead) : null,
        completed_at: completedAt,
        created_at: completedAt,
      })
    }
    event(completedAt, inspection.plan.lead ?? 'opsAdmin', 'checklist.save', 'inspection', inspection.id, { templates: Object.keys(answers) })
  }

  // ── Maintenance ──────────────────────────────────────────────────────────
  for (const plan of MAINTENANCE) {
    const sourceId = plan.source ? detectionIdsByImage.get(plan.source[0])?.[plan.source[1]] ?? null : null
    tables.maintenance_priorities.push({
      id: sampleId(`maintenance:${plan.key}`),
      project_id: siteById.get(plan.site),
      title: plan.title,
      location: plan.location,
      risk_score: plan.risk,
      status: plan.status,
      assigned_to: plan.assignee ? actor(plan.assignee) : null,
      due_date: plan.dueIn == null ? null : plan.dueIn >= 0 ? clock.dateAhead(plan.dueIn) : clock.date(-plan.dueIn),
      notes: plan.notes,
      source_detection_id: sourceId,
      created_at: clock.ago(plan.createdDaysAgo, 11),
      updated_at: clock.ago(Math.max(0, Math.min(plan.createdDaysAgo, plan.status === 'completed' && plan.dueIn != null ? -plan.dueIn : 3)), 15),
    })
  }

  // ── Damage trends: monthly, oldest first ─────────────────────────────────
  for (const [siteKey, series] of Object.entries(TRENDS) as [SiteKey, NonNullable<(typeof TRENDS)[SiteKey]>][]) {
    for (const severity of ['critical', 'high', 'moderate', 'low'] as const) {
      series[severity].forEach((value, month) => {
        const days = (series[severity].length - 1 - month) * 30 + 1
        tables.damage_trends.push({
          id: sampleId(`trend:${siteKey}:${severity}:${month}`),
          project_id: siteById.get(siteKey),
          date: clock.date(days),
          severity,
          value,
          notes: month === series[severity].length - 1 ? 'Latest monthly count' : null,
        })
      })
    }
  }

  // ── Hotspots ─────────────────────────────────────────────────────────────
  HOTSPOTS.forEach((hotspot, index) => {
    const site = SITES.find((candidate) => candidate.key === hotspot.site)!
    tables.risk_hotspots.push({
      id: sampleId(`hotspot:${index}`),
      project_id: siteById.get(hotspot.site),
      title: hotspot.title,
      severity: hotspot.severity,
      description: hotspot.description,
      position_x: hotspot.x,
      position_y: hotspot.y,
      geom: geojsonToWKT({ type: 'Point', coordinates: [round(site.lng + (hotspot.x - 50) * 0.000012, 6), round(site.lat - (hotspot.y - 50) * 0.000012, 6)] }),
      created_at: clock.ago(Math.min(site.createdDaysAgo - 2, 200), 15),
    })
  })

  // ── Detection reviews and storage events in the audit trail ──────────────
  for (const detection of tables.ai_damage_detections) {
    if (detection.verified_at && detection.verified_by) {
      const key = String(detection.verified_by).slice(5) as AccountKey
      if (rng.chance(0.5)) event(String(detection.verified_at), key, 'detection.review', 'ai_damage_detection', String(detection.id), { approved: true })
    }
  }
  for (const object of objects.filter((candidate) => candidate.storageClass === 'archive')) {
    event(addMinutes(object.uploadedAt, 60 * 24 * 300), 'admin', 'storage.archive', 'storage_object', null, { path: object.path, bucket: object.bucket })
  }

  audit.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
  tables.audit_events = audit

  const leads = INSPECTIONS.reduce<Record<string, number>>((counts, plan) => {
    if (plan.lead) counts[plan.lead] = (counts[plan.lead] ?? 0) + 1
    return counts
  }, {})

  return {
    tables,
    objects,
    checklists,
    projectIds: SITES.map((site) => siteById.get(site.key)!),
    globalZoneNames: [GLOBAL_ZONE_NAME],
    expectations: {
      inspectionsByLead: leads,
      unassignedInspections: INSPECTIONS.filter((plan) => !plan.lead).length,
      totalInspections: INSPECTIONS.length,
      totalReports: REPORTS.length,
      completedReports: REPORTS.filter((plan) => plan.status === 'completed').length,
    },
  }
}

/** Every project id the sample owns (stable across runs). */
export const SAMPLE_PROJECT_IDS = SITES.map((site) => sampleId(siteKeyId(site.key)))
