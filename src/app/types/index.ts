export type Role = 'admin' | 'engineer' | 'inspector' | 'viewer'

export type StructuralElement =
  | 'beam'
  | 'column'
  | 'slab'
  | 'wall'
  | 'foundation'
  | 'facade'
  | 'roof'
  | 'general'
  | 'other'

export type ProjectStatus = 'active' | 'completed' | 'on_hold' | 'cancelled'
export type InspectionStatus = 'pending' | 'in_progress' | 'completed' | 'requires_followup'
export type ReportStatus = 'open' | 'in_review' | 'critical' | 'completed'
export type RiskLevel = 'low' | 'moderate' | 'high' | 'critical'
export type Severity = 'critical' | 'moderate' | 'low'
export type MaintenanceStatus = 'pending' | 'in_progress' | 'completed' | 'deferred'
export type ZoneType = 'fault_line' | 'liquefaction' | 'erosion' | 'flood' | 'landslide' | 'general'
export type ZoneRiskLevel = 'zone_a' | 'zone_b' | 'zone_c'

export interface Profile {
  id: string
  role: Role
  full_name: string
  phone: string
  department: string
  created_at: string
  email?: string
  is_active: boolean
}

export interface Project {
  id: string
  name: string
  location: string
  description: string
  status: ProjectStatus
  latitude: number | null
  longitude: number | null
  created_by: string | null
  created_at: string
  updated_at: string
  inspection_count?: number
  report_count?: number
  // Capstone v2 (migration 017)
  archived_at?: string | null
  archived_by?: string | null
}

export interface Inspection {
  id: string
  project_id: string
  lead_inspector_id: string | null
  lead_inspector_name?: string
  inspection_date: string
  status: InspectionStatus
  risk_score: number
  risk_level: RiskLevel
  location: string
  floor?: string
  structural_element?: StructuralElement | string
  building_id?: string | null
  floor_id?: string | null
  structural_element_id?: string | null
  building_name?: string
  floor_name?: string
  element_identifier?: string
  notes: string
  created_at: string
  updated_at: string
  // Capstone v2 (migration 017)
  erosion_condition?: ErosionCondition | null
  erosion_type?: ErosionType | null
  erosion_notes?: string | null
  reopened_at?: string | null
  reopened_by?: string | null
}

export interface Report {
  content_updated_at?: string
  id: string
  report_id: string
  title: string
  project_id: string
  inspection_id: string | null
  date: string
  location: string
  status: ReportStatus
  lead_inspector_id: string | null
  lead_inspector_name?: string
  project_name?: string
  risk_score: number
  key_findings: string
  created_by?: string | null
  created_by_name?: string
  reviewed_by?: string | null
  reviewed_by_name?: string
  reviewed_at?: string | null
  last_edited_by?: string | null
  last_edited_by_name?: string
  last_edited_at?: string | null
  created_at: string
  updated_at: string
}

export interface EnvironmentalRisk {
  id: string
  project_id: string
  fault_line_proximity: 'none' | 'low' | 'moderate' | 'high' | 'very_high'
  soil_liquefaction_risk: ZoneRiskLevel | 'none'
  erosion_potential: 'severe' | 'moderate' | 'low' | 'negligible'
  overall_risk_score: number
  additional_analysis: string
  assessed_date: string
  updated_at: string
}

export interface RiskHotspot {
  id: string
  project_id: string
  title: string
  severity: Severity
  description: string
  position_x: number
  position_y: number
  latitude: number | null
  longitude: number | null
  created_at: string
}

export interface MaintenancePriority {
  id: string
  project_id: string
  title: string
  location: string
  risk_score: number
  status: MaintenanceStatus
  assigned_to: string | null
  assigned_to_name?: string
  due_date: string | null
  notes: string
  created_at: string
  updated_at: string
}

export interface DamageTrend {
  id: string
  project_id: string
  date: string
  severity: Severity | 'high'
  value: number
  notes: string
}

export interface GeospatialZone {
  id: string
  project_id: string
  name: string
  zone_type: ZoneType
  risk_level: ZoneRiskLevel
  coordinates: number[][]
  geom?: {
    type: 'Polygon' | 'MultiPolygon' | 'Point' | 'LineString' | 'MultiLineString'
    coordinates: any
  }
  description: string
  source_file?: string | null
  source_format?: 'geojson' | 'shapefile' | 'kml' | 'manual' | null
  effective_date?: string | null
  expiry_date?: string | null
  is_active?: boolean
  created_at: string
}

export interface DashboardStats {
  active_projects: number
  critical_risk_reports: number
  reports_in_review: number
  completed_repairs: number
  total_open_reports: number
  total_completed_reports: number
}

export interface InspectionImage {
  id: string
  inspection_id: string
  storage_path: string
  storage_bucket?: string
  caption: string
  uploader_id: string | null
  uploader_name?: string
  uploaded_at: string
  signed_url?: string | null
  annotation_suggested_at?: string | null
  comment_count?: number
  // Capture metadata (migration 023). Null means "not recorded", never a default.
  source_width_px?: number | null
  source_height_px?: number | null
  width_px?: number | null
  height_px?: number | null
  captured_at?: string | null
  distance_mm?: number | null
  gsd_mm_per_px?: number | null
  scale_source?: ScaleSource | null
  lighting?: LightingCondition | null
  surface_state?: SurfaceState | null
  element_type?: ElementType | null
  capture_method?: CaptureMethod | null
  camera_model?: string | null
  training_eligible: boolean
  capture_notes?: string | null
  // Capture location (migration 029). Null when the device gave no position.
  capture_latitude?: number | null
  capture_longitude?: number | null
  capture_accuracy_m?: number | null
  capture_location_source?: CaptureLocationSource | null
  // Latest DeepSeek recommendation for this photo (migration 029).
  ai_recommendation?: AiRecommendation | null
  ai_recommendation_model?: string | null
  ai_recommendation_at?: string | null
}

export type CaptureLocationSource = 'device_gps' | 'exif' | 'manual'
export type RecommendationUrgency = 'routine' | 'scheduled' | 'urgent' | 'immediate'

/** Advisory next step produced by image analysis. Always needs engineer review. */
export interface AiRecommendation {
  action: string
  urgency: RecommendationUrgency
  steps: string[]
}

export interface ImageComment {
  id: string
  image_id: string
  author_id: string
  author_name?: string
  author_role?: Role
  content: string
  is_read: boolean
  created_at: string
}

// AI Module types
export type DamageType = 'crack' | 'corrosion' | 'spalling' | 'deformation' | 'leakage' | 'none'
export type SeverityLevel = 'low' | 'medium' | 'high' | 'critical'
export type AIModelTask = 'classification' | 'detection' | 'segmentation'
export type AIModelFormat = 'tfjs' | 'onnx' | 'heuristic' | 'mock'
export type AIJobStatus = 'pending' | 'running' | 'completed' | 'failed'
/** 'gemini' remains for stored legacy rows; new analyses use 'deepseek'. */
export type DetectionProvenance = 'model' | 'heuristic' | 'synthetic' | 'legacy_synthetic' | 'gemini' | 'deepseek'

export interface BoundingBox {
  x: number
  y: number
  width: number
  height: number
}

export interface AIModel {
  id: string
  name: string
  version: string
  task: AIModelTask
  format: AIModelFormat
  storage_path: string | null
  labels: string[]
  is_active: boolean
  architecture?: string
  input_width?: number
  input_height?: number
  confidence_threshold?: number
  iou_threshold?: number
  preprocessing?: Record<string, unknown>
  metadata?: Record<string, unknown>
  created_at: string
}

export interface AIDamageDetection {
  is_rejected?: boolean
  id: string
  image_id: string
  project_id?: string
  model_id: string | null
  damage_type: DamageType
  severity: SeverityLevel
  severity_score: number
  confidence: number
  bbox: BoundingBox | null
  mask_url: string | null
  provenance?: DetectionProvenance
  verified_by: string | null
  verified_at: string | null
  notes: string
  created_at: string
  // Capstone v2 (migration 017) — ACI 224R-01 / ACI 201.1R
  crack_width_mm?: number | null
  crack_width_band?: CrackWidthBand | null
  crack_orientation?: CrackOrientation | null
  crack_pattern?: CrackPattern | null
  crack_cause?: CrackCause | null
  aci_reference?: string | null
}

export interface AIAnalysisJob {
  method?: 'heuristic' | 'gemini' | 'deepseek' | 'model'
  /** Actual method, artifact digest and any fallback reason for this run. */
  method_detail?: {
    primary?: 'model' | 'heuristic'
    flag?: 'on' | 'off' | 'blocked-production'
    artifact_sha256?: string
    crack_count?: number
    other_count?: number
    fallback_reason?: string
    trained_latency_ms?: number
    heuristic_latency_ms?: number
    [key: string]: unknown
  }
  id: string
  image_id: string
  model_id: string | null
  status: AIJobStatus
  error_message: string
  started_at: string | null
  completed_at: string | null
  created_at: string
}

// AR Module types
export type ARSessionStatus = 'active' | 'paused' | 'completed'

export interface Vector3 {
  x: number
  y: number
  z: number
}

export interface Quaternion {
  x: number
  y: number
  z: number
  w: number
}

export interface ARPose {
  position: Vector3
  quaternion: Quaternion
  /** A recording's coordinate frame is valid only during its originating session. */
  sessionTracking?:
    | { kind: 'webxr-session-v1'; sessionKey: string; localId: string }
    | { kind: 'camera-frame-v1'; sessionKey: string; point: { x: number; y: number } }
  /** Coordinates on a stationary flat surface, relative to a visible printed target. */
  reference?: {
    kind: 'printed-reference-v1'
    target: {
      id: string
      inspectionId: string
      label: string
      sizeMm: number
    }
    /** Target-width units, origin at the QR code's top-left corner. */
    point: { x: number; y: number }
  }
}

export interface ARSession {
  id: string
  inspection_id: string
  started_by: string | null
  status: ARSessionStatus
  started_at: string
  ended_at: string | null
  device_info: Record<string, unknown>
}

export interface ARAnchor {
  id: string
  session_id: string
  inspection_id: string
  project_id?: string
  detection_id: string | null
  label: string
  damage_type: DamageType | null
  severity: SeverityLevel | null
  pose: ARPose
  world_position: Vector3 | null
  notes: string
  snapshot_path: string | null
  snapshot_bucket?: string
  /** Short-lived signed URL generated at read time; never persisted. */
  image_url?: string
  created_at: string
  // Capture location (migration 029)
  capture_latitude?: number | null
  capture_longitude?: number | null
  capture_accuracy_m?: number | null
  capture_location_source?: CaptureLocationSource | null
  captured_at?: string | null
  /** Read-time join from the linked inspection image; never persisted here. */
  ai_recommendation?: AiRecommendation | null
}

// Building Master Data types (Phase C)
export interface Building {
  id: string
  project_id: string
  name: string
  code: string | null
  description: string
  latitude: number | null
  longitude: number | null
  created_by: string | null
  created_at: string
  updated_at: string
  project_name?: string
  floors_count?: number
}

export interface Floor {
  id: string
  building_id: string
  name: string
  level: number | null
  sort_order: number
  created_at: string
  building_name?: string
  elements_count?: number
}

export interface StructuralElementRecord {
  id: string
  floor_id: string
  element_type: StructuralElement
  identifier: string
  description: string
  created_at: string
  floor_name?: string
}

// Storage Management types (Phase E)
export type StorageClass = 'standard' | 'cold' | 'glacier' | 'archive'

export interface StorageAuditEntry {
  id: string
  bucket_id: string
  object_path: string
  size_bytes: number
  owner_id: string | null
  project_id: string | null
  inspection_id: string | null
  uploaded_at: string
  last_accessed_at: string
  storage_class: StorageClass
  created_at: string
  is_orphan?: boolean
}

export interface StorageSummary {
  totalBytes: number
  totalObjects: number
  bucketStats: {
    bucketId: string
    sizeBytes: number
    objectCount: number
  }[]
  classStats: Record<StorageClass, { sizeBytes: number; objectCount: number }>
  orphanedCount: number
}

// =================================================================
// Capstone v2 — panelist additions (migration 017)
// =================================================================

// A2. Crack taxonomy — ACI 224R-01 width bands, ACI 201.1R cause
export type CrackWidthBand = 'hairline' | 'fine' | 'medium' | 'wide' | 'severe'
export type CrackOrientation = 'vertical' | 'horizontal' | 'diagonal' | 'stepped' | 'map_cracking' | 'none'
export type CrackPattern = 'single' | 'multiple' | 'parallel' | 'random' | 'none'
export type CrackCause = 'settlement' | 'shrinkage' | 'thermal' | 'overload' | 'corrosion_induced' | 'unknown' | 'none'
export type ConcreteExposure = 'dry_air' | 'humid' | 'deicing_chemicals' | 'seawater' | 'water_retaining'

// A1. Tilt / sinking
export type SettlementClassification = 'none' | 'monitor' | 'action_required'
export type SettlementMethod = 'manual' | 'level' | 'plumb' | 'instrument'

export interface SettlementObservation {
  id: string
  building_id: string
  inspection_id: string | null
  observed_at: string
  tilt_mm_per_m: number | null
  differential_settlement_mm: number | null
  classification: SettlementClassification
  measurement_method: SettlementMethod
  notes: string
  recorded_by: string | null
  created_at: string
}

// B1. Rebound hammer
export type ReboundImpactDirection = 'horizontal' | 'upward' | 'downward' | 'any'

export interface ReboundTest {
  id: string
  inspection_id: string
  structural_element_id: string | null
  test_date: string
  impact_direction: ReboundImpactDirection
  instrument_serial: string | null
  readings_count: number
  outlier_count: number
  mean_rebound: number | null
  corrected_rebound: number | null
  estimated_strength_mpa: number | null
  correlation_reference: string | null
  performed_by: string | null
  notes: string
  created_at: string
  readings?: ReboundReading[]
}

export interface ReboundReading {
  id: string
  test_id: string
  reading_index: number
  rebound_value: number
  is_outlier: boolean
  created_at: string
}

// B2. Soil investigation
export type LiquefactionSusceptibility = 'none' | 'low' | 'moderate' | 'high' | 'unknown'
export type SoilSource = 'field' | 'laboratory' | 'third_party' | 'desk_study'

export interface SoilInvestigation {
  id: string
  project_id: string | null
  building_id: string | null
  borehole_id: string
  depth_m: number | null
  soil_classification: string | null
  spt_n_value: number | null
  groundwater_depth_m: number | null
  liquefaction_susceptibility: LiquefactionSusceptibility
  investigation_date: string
  source: SoilSource
  notes: string
  recorded_by: string | null
  created_at: string
}

// B3. Erosion
export type ErosionCondition = 'none' | 'minor' | 'moderate' | 'severe'
export type ErosionType = 'surface' | 'gully' | 'coastal' | 'riverbank' | 'internal' | 'other'

// B4. Forensic engineering
export type ForensicHypothesis =
  | 'material'
  | 'design'
  | 'construction'
  | 'overload'
  | 'settlement'
  | 'deterioration'
  | 'other'
  | 'unknown'

export interface ForensicAssessment {
  id: string
  inspection_id: string
  report_id: string | null
  failure_hypothesis: ForensicHypothesis
  mechanism_narrative: string | null
  conclusion: string | null
  recommended_next_step: string | null
  author_id: string | null
  created_at: string
  updated_at: string
  evidence?: ForensicEvidence[]
}

export interface ForensicEvidence {
  id: string
  assessment_id: string
  image_id: string | null
  detection_id: string | null
  note: string | null
  created_at: string
}

// A8. Checklists
export interface ChecklistTemplateItem {
  key: string
  label: string
  auto?: 'flood_zone_membership' | 'fault_line_proximity' | 'liquefaction_zone_membership'
    | 'erosion_zone_membership' | 'landslide_zone_membership'
}

export interface ChecklistTemplate {
  id: string
  code: string
  version: number
  title: string
  items: ChecklistTemplateItem[]
  is_active: boolean
  created_at: string
}

export type ChecklistAnswer = 'yes' | 'no' | 'na'

export interface ChecklistResponseItem {
  key: string
  answer: ChecklistAnswer | null
  note?: string
  prefilled?: boolean
}

export interface ChecklistResponse {
  id: string
  inspection_id: string
  template_code: string
  template_version: number
  responses: ChecklistResponseItem[]
  prefilled_from: string
  completed_by: string | null
  completed_at: string | null
  created_at: string
}

// A4. Report revisions
export interface ReportRevision {
  id: string
  report_id: string
  revision_number: number
  snapshot: Record<string, unknown>
  changed_by: string | null
  changed_at: string
}

// A7. Assessment limitations
export interface ReportLimitation {
  id: string
  report_id: string
  standard_exclusions: string[]
  free_text: string | null
  element_notes: Record<string, string>
  created_by: string | null
  created_at: string
  updated_at: string
}

// A6. Cost estimates
export type CostProvenance = 'table' | 'gemini' | 'engineer' | 'synthetic'

export interface CostEstimate {
  id: string
  inspection_id: string | null
  detection_id: string | null
  report_id: string | null
  ai_low_php: number | null
  ai_likely_php: number | null
  ai_high_php: number | null
  ai_basis: string | null
  ai_confidence: number | null
  table_estimate_php: number | null
  divergence_flag: boolean
  provenance: CostProvenance
  override_php: number | null
  override_reason: string | null
  confirmed_by: string | null
  confirmed_at: string | null
  created_at: string
}

// A5. Recommendations
export type RecommendationStatus = 'draft' | 'signed' | 'superseded'

export interface Recommendation {
  id: string
  inspection_id: string | null
  report_id: string | null
  detection_id: string | null
  draft_text: string | null
  final_text: string | null
  status: RecommendationStatus
  provenance: 'gemini' | 'deepseek' | 'heuristic' | 'engineer' | 'synthetic'
  signed_by: string | null
  signed_at: string | null
  created_at: string
  updated_at: string
}

// Admin: audit trail and sharing
export interface AuditEvent {
  id: number
  actor_id: string | null
  actor_role: string | null
  action: string
  entity_type: string
  entity_id: string | null
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
  metadata: Record<string, unknown>
  created_at: string
}

export interface ShareToken {
  id: string
  report_id: string
  token: string
  created_by: string | null
  expires_at: string | null
  revoked_at: string | null
  created_at: string
}


// Capture discipline and in-app annotation (migration 023)
export interface Point { x: number; y: number }
export type GeometryKind = 'polygon' | 'box' | 'none'
export type AnnotationStatus = 'draft' | 'submitted' | 'approved' | 'rejected'
export type AnnotationSource = 'manual' | 'heuristic' | 'gemini' | 'deepseek' | 'model'
export type ScaleSource = 'printed_reference' | 'manual_gsd' | 'unknown'
export type LightingCondition = 'direct_sun' | 'diffuse' | 'flash' | 'low_light' | 'unknown'
export type SurfaceState = 'dry' | 'wet' | 'efflorescence' | 'debris' | 'unknown'
export type ElementType = 'deck' | 'wall' | 'column' | 'beam' | 'slab' | 'pavement' | 'foundation' | 'other'
export type CaptureMethod = 'upload' | 'ar_printed_reference' | 'ar_markerless'

export interface CaptureMetadataInput {
  lighting: LightingCondition
  surfaceState: SurfaceState
  elementType: ElementType
  distanceMm?: number | null
  gsdMmPerPx?: number | null
  scaleSource?: ScaleSource
  referenceTargetId?: string | null
}

export interface ImageAnnotation {
  id: string
  image_id: string
  damage_type: DamageType
  severity: SeverityLevel | null
  severity_score: number | null
  geometry_kind: GeometryKind
  polygon: Point[] | null
  bbox: BoundingBox | null
  crack_width_mm: number | null
  measured_width_px: number | null
  mask_path: string | null
  source: AnnotationSource
  source_confidence: number | null
  original_geometry: unknown
  status: AnnotationStatus
  notes: string
  created_by: string | null
  reviewed_by: string | null
  reviewed_at: string | null
  created_at: string
  updated_at: string
}
