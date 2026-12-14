import type { AccountKey } from '../accounts'
import type { DefectKind } from './defects'
import type { SiteKey } from './sites'

/**
 * Inspections and the photographs taken on them.
 *
 * Ownership is the point: inspectors only see inspections they lead (plus
 * unassigned ones), so each inspector has a distinct slice. Alex and Juan both
 * work Bayview Tower; Ramon's inspections stay attributed to him after his
 * account is deactivated; two inspections are unassigned for anyone to claim.
 */

export type ReviewState = 'verified' | 'rejected' | 'pending'
export type Provenance = 'model' | 'heuristic' | 'deepseek' | 'engineer' | 'synthetic'
export type AnnotationState = 'none' | 'draft' | 'submitted' | 'approved' | 'mixed' | 'clean'
export type AnalysisPlan = 'model' | 'heuristic' | 'deepseek' | 'failed' | 'running' | 'empty' | 'none'

export interface DefectPlan {
  kind: DefectKind
  at: [number, number]
  size: number
  angle?: number
  widthMm?: number
  /** Unweighted severity 0..100. The database applies the crack-band factor. */
  raw: number
  confidence: number
  review: ReviewState
  provenance: Provenance
  orientation?: 'vertical' | 'horizontal' | 'diagonal' | 'stepped' | 'map_cracking'
  pattern?: 'single' | 'multiple' | 'parallel' | 'random'
  cause?: 'settlement' | 'shrinkage' | 'thermal' | 'overload' | 'corrosion_induced' | 'unknown'
  note: string
}

export interface CommentPlan {
  by: AccountKey
  text: string
  /** Days after the photo was uploaded. */
  after: number
  read: boolean
}

export interface ImagePlan {
  key: string
  caption: string
  defects: DefectPlan[]
  surface?: 'dry' | 'wet' | 'efflorescence' | 'debris' | 'unknown'
  lighting?: 'direct_sun' | 'diffuse' | 'flash' | 'low_light' | 'unknown'
  material?: 'concrete' | 'masonry' | 'steel' | 'block'
  elementType?: 'deck' | 'wall' | 'column' | 'beam' | 'slab' | 'pavement' | 'foundation' | 'other'
  scale?: 'manual_gsd' | 'unknown'
  distanceMm?: number
  camera?: string
  analysis: AnalysisPlan
  annotation: AnnotationState
  /** A shadow or stain that the detector flagged and an engineer rejected. */
  falsePositive?: boolean
  comments?: CommentPlan[]
  /** Archived evidence lives in the reports-archive bucket. */
  archived?: boolean
  captureNotes?: string
}

export interface InspectionPlan {
  key: string
  site: SiteKey
  building: string
  floor: string
  element: string
  lead: AccountKey | null
  /** Negative values are scheduled in the future. */
  daysAgo: number
  status: 'pending' | 'in_progress' | 'completed' | 'requires_followup'
  /** Initial score; replaced by the database once non-synthetic detections exist. */
  risk: number
  location: string
  notes: string
  erosion?: ['none' | 'minor' | 'moderate' | 'severe', 'surface' | 'gully' | 'coastal' | 'riverbank' | 'internal' | 'other', string]
  images: ImagePlan[]
}

const PHONE = 'Samsung Galaxy S25 (sample)'
const TABLET = 'iPad Air M3 (sample)'
const DSLR = 'Nikon Z6 III (sample)'

export const INSPECTIONS: InspectionPlan[] = [
  // ── Northgate Riverside Complex ──────────────────────────────────────────
  {
    key: 'N1', site: 'northgate', building: 'rba', floor: 'gf', element: 'C-A1-GF', lead: 'alex', daysAgo: 480,
    status: 'completed', risk: 4.2, location: 'Riverside Block A — ground floor, river elevation',
    notes: 'Baseline visual survey after the 2026 floods. Water line visible 1.1 m above the ground slab.',
    erosion: ['minor', 'riverbank', 'Shallow surface loss at the river-facing plinth; no exposed reinforcement.'],
    images: [
      {
        key: 'N1-1', caption: 'Plinth erosion and spalling, river elevation', material: 'concrete', elementType: 'foundation',
        surface: 'debris', lighting: 'direct_sun', camera: PHONE, analysis: 'heuristic', annotation: 'approved',
        defects: [{ kind: 'spalling', at: [0.46, 0.62], size: 0.26, raw: 41, confidence: 0.68, review: 'verified', provenance: 'heuristic', note: 'Surface spalling where floodwater removed cover locally.' }],
      },
      {
        key: 'N1-2', caption: 'Column A1, hairline map cracking', material: 'concrete', elementType: 'column',
        surface: 'dry', lighting: 'diffuse', camera: PHONE, analysis: 'model', annotation: 'approved', scale: 'manual_gsd', distanceMm: 900,
        defects: [{ kind: 'map_cracking', at: [0.5, 0.45], size: 0.42, widthMm: 0.12, raw: 30, confidence: 0.74, review: 'verified', provenance: 'model', orientation: 'map_cracking', pattern: 'random', cause: 'shrinkage', note: 'Map cracking consistent with shrinkage and carbonation.' }],
      },
    ],
  },
  {
    key: 'N2', site: 'northgate', building: 'rba', floor: '2f', element: 'S-1-2F', lead: 'alex', daysAgo: 300,
    status: 'completed', risk: 6.1, location: 'Riverside Block A — unit 2B',
    notes: 'Occupants reported a new diagonal crack across the bedroom ceiling of unit 2B.',
    images: [
      {
        key: 'N2-1', caption: 'Diagonal crack across the unit 2B slab soffit', material: 'concrete', elementType: 'slab',
        lighting: 'flash', camera: PHONE, analysis: 'model', annotation: 'approved', scale: 'manual_gsd', distanceMm: 1600,
        defects: [{ kind: 'crack', at: [0.47, 0.5], size: 0.62, angle: 52, widthMm: 1.6, raw: 58, confidence: 0.86, review: 'verified', provenance: 'model', orientation: 'diagonal', pattern: 'single', cause: 'settlement', note: 'Wider toward the north-east support; consistent with differential movement.' }],
        comments: [
          { by: 'sarah', text: 'Can you put a crack gauge across this at mid-length before the next visit?', after: 1, read: true },
          { by: 'alex', text: 'Installed a tell-tale at mid-length, reading 0.0 on install.', after: 3, read: true },
        ],
      },
      {
        key: 'N2-2', caption: 'Same crack at the north-east support, close-up', material: 'concrete', elementType: 'slab',
        lighting: 'flash', camera: PHONE, analysis: 'model', annotation: 'approved', scale: 'manual_gsd', distanceMm: 600,
        defects: [{ kind: 'crack', at: [0.52, 0.48], size: 0.48, angle: 64, widthMm: 1.8, raw: 60, confidence: 0.81, review: 'verified', provenance: 'model', orientation: 'diagonal', pattern: 'single', cause: 'settlement', note: 'Close-up near the support, 1.8 mm by crack card.' }],
      },
    ],
  },
  {
    key: 'N3', site: 'northgate', building: 'pcp', floor: 'b1', element: 'RW-E-B1', lead: 'alex', daysAgo: 240,
    status: 'completed', risk: 4.8, location: 'Podium car park — east retaining wall',
    notes: 'Water ingress through the east retaining wall after heavy rain; efflorescence along construction joints.',
    images: [
      {
        key: 'N3-2', caption: 'Ramp soffit, rust staining at the drainage outlet', material: 'concrete', elementType: 'slab',
        surface: 'wet', lighting: 'low_light', camera: PHONE, analysis: 'heuristic', annotation: 'approved',
        defects: [{ kind: 'corrosion', at: [0.36, 0.4], size: 0.2, raw: 36, confidence: 0.61, review: 'verified', provenance: 'heuristic', note: 'Staining where the outlet drips onto the soffit.' }],
      },
      {
        key: 'N3-1', caption: 'Leakage and efflorescence at the retaining wall joint', material: 'concrete', elementType: 'wall',
        surface: 'wet', lighting: 'low_light', camera: PHONE, analysis: 'deepseek', annotation: 'submitted',
        defects: [
          { kind: 'leakage', at: [0.38, 0.45], size: 0.32, raw: 46, confidence: 0.77, review: 'verified', provenance: 'deepseek', note: 'Active seepage along the horizontal construction joint.' },
          { kind: 'efflorescence', at: [0.66, 0.56], size: 0.22, raw: 22, confidence: 0.64, review: 'verified', provenance: 'deepseek', note: 'Salt deposits below the joint; long-term leaching.' },
        ],
      },
    ],
  },
  {
    key: 'N4', site: 'northgate', building: 'rba', floor: 'gf', element: 'C-A1-GF', lead: 'mika', daysAgo: 150,
    status: 'completed', risk: 5.6, location: 'Riverside Block A — column A1',
    notes: 'AR capture with the printed reference target to put a metric scale on the column cracks.',
    images: [],
  },
  {
    key: 'N5', site: 'northgate', building: 'rba', floor: 'gf', element: 'F-A1', lead: 'alex', daysAgo: 75,
    status: 'requires_followup', risk: 7.2, location: 'Riverside Block A — footing under column A1',
    notes: 'Trial pit at the A1 footing. Corrosion staining at the column base; tilt has crossed the monitoring threshold.',
    erosion: ['moderate', 'gully', 'Gully forming along the north drainage line, about 0.4 m deep.'],
    images: [
      {
        key: 'N5-1', caption: 'Corrosion staining at the base of column A1', material: 'concrete', elementType: 'column',
        surface: 'wet', lighting: 'diffuse', camera: PHONE, analysis: 'heuristic', annotation: 'draft',
        defects: [
          { kind: 'corrosion', at: [0.5, 0.7], size: 0.24, raw: 52, confidence: 0.62, review: 'pending', provenance: 'heuristic', note: 'Rust staining bleeding from the column base.' },
          { kind: 'crack', at: [0.52, 0.42], size: 0.36, angle: 92, widthMm: 0.45, raw: 40, confidence: 0.58, review: 'pending', provenance: 'heuristic', orientation: 'vertical', pattern: 'single', cause: 'corrosion_induced', note: 'Vertical crack along the bar line above the stain.' },
        ],
        falsePositive: true,
      },
      {
        key: 'N5-2', caption: 'North drainage gully undermining the plinth', material: 'concrete', elementType: 'foundation',
        surface: 'debris', lighting: 'direct_sun', camera: PHONE, analysis: 'none', annotation: 'none', defects: [
          { kind: 'spalling', at: [0.4, 0.66], size: 0.3, raw: 44, confidence: 0.6, review: 'pending', provenance: 'engineer', note: 'Plinth undercut by the gully; recorded by the engineer from the photo.' },
        ],
      },
    ],
  },
  {
    key: 'N6', site: 'northgate', building: 'rbb', floor: 'gf', element: 'MAT-1', lead: 'mika', daysAgo: 40,
    status: 'completed', risk: 3.4, location: 'Riverside Block B — ground floor slab',
    notes: 'Markerless AR walk-through of the Block B ground floor to log slab cracks for comparison with Block A.',
    images: [],
  },
  {
    key: 'N7', site: 'northgate', building: 'rba', floor: '2f', element: 'S-1-2F', lead: 'alex', daysAgo: 21,
    status: 'in_progress', risk: 8.1, location: 'Riverside Block A — unit 2B',
    notes: 'Crack in unit 2B has widened since the last report. Tell-tale moved 0.6 mm. Revisit with the engineer this week.',
    images: [
      {
        key: 'N7-1', caption: 'Unit 2B crack, now 2.4 mm at the support', material: 'concrete', elementType: 'slab',
        lighting: 'flash', camera: PHONE, analysis: 'model', annotation: 'draft', scale: 'manual_gsd', distanceMm: 1500,
        defects: [{ kind: 'crack', at: [0.48, 0.5], size: 0.66, angle: 50, widthMm: 2.4, raw: 66, confidence: 0.9, review: 'pending', provenance: 'model', orientation: 'diagonal', pattern: 'single', cause: 'settlement', note: 'Widened from 1.6 mm. Severe band.' }],
        falsePositive: true,
        comments: [
          { by: 'sarah', text: 'This is a big jump from 1.6 mm. Is the tell-tale reading consistent with this photo?', after: 0, read: false },
          { by: 'sarah', text: 'Please also photograph the slab edge at grid D so we can check for a second crack.', after: 1, read: false },
        ],
      },
      {
        key: 'N7-2', caption: 'New hairline branch near grid D', material: 'concrete', elementType: 'slab',
        lighting: 'flash', camera: PHONE, analysis: 'running', annotation: 'none',
        defects: [{ kind: 'crack', at: [0.42, 0.46], size: 0.3, angle: 20, widthMm: 0.15, raw: 24, confidence: 0.55, review: 'pending', provenance: 'model', orientation: 'horizontal', pattern: 'multiple', cause: 'settlement', note: 'Hairline branch, newly visible.' }],
      },
    ],
  },
  {
    key: 'N8', site: 'northgate', building: 'rba', floor: '3f', element: 'S-1-3F', lead: 'alex', daysAgo: -5,
    status: 'pending', risk: 0, location: 'Riverside Block A — third floor',
    notes: 'Scheduled: check whether the movement at A1 shows up as cracking on the third floor.', images: [],
  },

  // ── Bayview Office Tower (Alex and Juan both work here) ──────────────────
  {
    key: 'B1', site: 'bayview', building: 'bot', floor: 'b2', element: 'RW-S-B2', lead: 'juan', daysAgo: 420,
    status: 'completed', risk: 4.4, location: 'Bayview Tower — basement 2, south wall',
    notes: 'Water ingress at the south retaining wall; sump pump runs continuously during rain.',
    images: [
      {
        key: 'B1-1', caption: 'Seepage through the south retaining wall', material: 'concrete', elementType: 'wall',
        surface: 'wet', lighting: 'low_light', camera: PHONE, analysis: 'heuristic', annotation: 'approved',
        defects: [{ kind: 'leakage', at: [0.55, 0.42], size: 0.34, raw: 40, confidence: 0.66, review: 'verified', provenance: 'heuristic', note: 'Seepage at a tie-hole cluster.' }],
      },
      {
        key: 'B1-2', caption: 'Efflorescence at the wall-slab junction', material: 'concrete', elementType: 'wall',
        surface: 'efflorescence', lighting: 'low_light', camera: PHONE, analysis: 'heuristic', annotation: 'approved',
        defects: [{ kind: 'efflorescence', at: [0.48, 0.72], size: 0.3, raw: 20, confidence: 0.6, review: 'verified', provenance: 'heuristic', note: 'White salt deposit along the junction.' }],
      },
    ],
  },
  {
    key: 'B2', site: 'bayview', building: 'bot', floor: 'gf', element: 'CW-W', lead: 'alex', daysAgo: 360,
    status: 'completed', risk: 5.2, location: 'Bayview Tower — west façade, ground level',
    notes: 'Spalled precast fins on the west façade; one fragment found on the sidewalk.',
    images: [
      {
        key: 'B2-1', caption: 'Spalled precast fin with exposed bar', material: 'concrete', elementType: 'wall',
        lighting: 'direct_sun', camera: DSLR, analysis: 'deepseek', annotation: 'approved',
        defects: [
          { kind: 'spalling', at: [0.5, 0.5], size: 0.3, raw: 62, confidence: 0.84, review: 'verified', provenance: 'deepseek', note: 'Spall with exposed, corroded reinforcement; fall hazard.' },
          { kind: 'corrosion', at: [0.5, 0.52], size: 0.12, raw: 48, confidence: 0.71, review: 'verified', provenance: 'deepseek', note: 'Section loss on the exposed bar is minor.' },
        ],
        comments: [
          { by: 'david', text: 'Barricade the sidewalk below this bay until the fins are made safe.', after: 0, read: true },
          { by: 'alex', text: 'Building admin has put up barriers today.', after: 0, read: true },
        ],
      },
    ],
  },
  {
    key: 'B3', site: 'bayview', building: 'bot', floor: '5f', element: 'SW-CORE-5F', lead: 'juan', daysAgo: 260,
    status: 'completed', risk: 3.8, location: 'Bayview Tower — core shear wall, level 5',
    notes: 'Hairline cracking on the core wall, first seen after the moderate earthquake in the region.',
    images: [
      {
        key: 'B3-2', caption: 'Core wall opening corner, level 5', material: 'concrete', elementType: 'wall',
        lighting: 'diffuse', camera: PHONE, analysis: 'model', annotation: 'submitted', scale: 'manual_gsd', distanceMm: 1000,
        defects: [{ kind: 'crack', at: [0.58, 0.42], size: 0.26, angle: 135 - 90, widthMm: 0.3, raw: 36, confidence: 0.77, review: 'verified', provenance: 'model', orientation: 'diagonal', pattern: 'single', cause: 'overload', note: 'Re-entrant corner crack at the lift door opening.' }],
      },
      {
        key: 'B3-1', caption: 'Core wall, fine diagonal cracks', material: 'concrete', elementType: 'wall',
        lighting: 'diffuse', camera: PHONE, analysis: 'model', annotation: 'mixed', scale: 'manual_gsd', distanceMm: 1200,
        defects: [
          { kind: 'crack', at: [0.4, 0.48], size: 0.4, angle: 40, widthMm: 0.25, raw: 34, confidence: 0.79, review: 'verified', provenance: 'model', orientation: 'diagonal', pattern: 'parallel', cause: 'overload', note: 'Fine diagonal cracking, consistent with in-plane shear demand.' },
          { kind: 'crack', at: [0.66, 0.52], size: 0.34, angle: 42, widthMm: 0.2, raw: 30, confidence: 0.72, review: 'verified', provenance: 'model', orientation: 'diagonal', pattern: 'parallel', cause: 'overload', note: 'Parallel to the first crack.' },
        ],
        falsePositive: true,
      },
    ],
  },
  {
    key: 'B4', site: 'bayview', building: 'bot', floor: '9f', element: 'C-E5-9F', lead: 'alex', daysAgo: 180,
    status: 'completed', risk: 5.0, location: 'Bayview Tower — column E5, level 9',
    notes: 'Periodic survey. Diagonal crack at the column top below the beam soffit.',
    images: [
      {
        key: 'B4-1', caption: 'Column E5, diagonal crack below the beam', material: 'concrete', elementType: 'column',
        lighting: 'diffuse', camera: PHONE, analysis: 'model', annotation: 'approved', scale: 'manual_gsd', distanceMm: 800,
        defects: [{ kind: 'crack', at: [0.5, 0.32], size: 0.34, angle: 58, widthMm: 0.35, raw: 46, confidence: 0.83, review: 'verified', provenance: 'model', orientation: 'diagonal', pattern: 'single', cause: 'overload', note: 'Medium band; check the column against the current office loading.' }],
      },
      {
        key: 'B4-2', caption: 'Level 9 slab soffit, no defects', material: 'concrete', elementType: 'slab',
        lighting: 'diffuse', camera: PHONE, analysis: 'empty', annotation: 'clean', defects: [],
      },
    ],
  },
  {
    key: 'B5', site: 'bayview', building: 'bot', floor: 'b1', element: 'C-E5-B1', lead: 'mika', daysAgo: 120,
    status: 'completed', risk: 5.9, location: 'Bayview Tower — basement 1, column E5',
    notes: 'AR capture against the printed target at the basement column with corrosion and spalling.',
    images: [],
  },
  {
    key: 'B6', site: 'bayview', building: 'bot', floor: '12f', element: 'B-1-12F', lead: 'juan', daysAgo: 60,
    status: 'requires_followup', risk: 6.7, location: 'Bayview Tower — level 12, beam on grid 1',
    notes: 'Visible sag in the grid-1 beam under the new archive room. Tenant has moved compactus shelving onto this bay.',
    images: [
      {
        key: 'B6-1', caption: 'Beam on grid 1 with visible deflection', material: 'concrete', elementType: 'beam',
        lighting: 'diffuse', camera: PHONE, analysis: 'deepseek', annotation: 'submitted',
        defects: [
          { kind: 'deformation', at: [0.5, 0.36], size: 0.8, raw: 64, confidence: 0.69, review: 'pending', provenance: 'deepseek', note: 'Apparent mid-span sag; estimate span/250 or worse by eye.' },
          { kind: 'crack', at: [0.5, 0.56], size: 0.2, angle: 92, widthMm: 0.4, raw: 42, confidence: 0.66, review: 'pending', provenance: 'deepseek', orientation: 'vertical', pattern: 'multiple', cause: 'overload', note: 'Flexural cracks at mid-span soffit.' },
        ],
        comments: [{ by: 'sarah', text: 'Ask the tenant to stop loading this bay. I will check the design loads.', after: 1, read: true }],
      },
    ],
  },
  {
    key: 'B7', site: 'bayview', building: 'bax', floor: '2f', element: 'BR-1', lead: 'alex', daysAgo: 30,
    status: 'completed', risk: 4.6, location: 'Bayview Annex — link bridge bearing',
    notes: 'Corroded steel bearing plate at the link bridge; drainage blocked above it.',
    images: [
      {
        key: 'B7-1', caption: 'Bridge bearing plate corrosion', material: 'steel', elementType: 'other',
        surface: 'wet', lighting: 'diffuse', camera: PHONE, analysis: 'heuristic', annotation: 'submitted',
        defects: [{ kind: 'corrosion', at: [0.48, 0.58], size: 0.34, raw: 50, confidence: 0.73, review: 'verified', provenance: 'heuristic', note: 'Pack rust lifting the bearing plate edge.' }],
      },
    ],
  },
  {
    key: 'B8', site: 'bayview', building: 'bot', floor: 'rf', element: 'R-1', lead: 'juan', daysAgo: 9,
    status: 'in_progress', risk: 4.0, location: 'Bayview Tower — roof plant deck',
    notes: 'Roof membrane failure suspected above the level-12 archive room.',
    images: [
      {
        key: 'B8-1', caption: 'Ponding and membrane splits at the plant deck', material: 'concrete', elementType: 'deck',
        surface: 'wet', lighting: 'direct_sun', camera: PHONE, analysis: 'running', annotation: 'none',
        defects: [{ kind: 'leakage', at: [0.5, 0.55], size: 0.4, raw: 38, confidence: 0.6, review: 'pending', provenance: 'heuristic', note: 'Ponding over a split membrane lap.' }],
      },
    ],
  },
  {
    key: 'B9', site: 'bayview', building: 'bax', floor: 'gf', element: 'C-A2-GF', lead: 'mika', daysAgo: 2,
    status: 'in_progress', risk: 2.6, location: 'Bayview Annex — retail level',
    notes: 'Live markerless AR session in progress on the retail level.', images: [],
  },

  // ── Sta. Mesa Elementary School ──────────────────────────────────────────
  {
    key: 'S1', site: 'stamesa', building: 'sm1', floor: 'gf', element: 'WF-N', lead: 'alex', daysAgo: 400,
    status: 'completed', risk: 3.6, location: 'Classroom block — north corridor',
    notes: 'Baseline before the school year. Cracks at window corners along the north corridor.',
    images: [
      {
        key: 'S1-1', caption: 'Crack from a window corner, classroom 1C', material: 'block', elementType: 'wall',
        lighting: 'direct_sun', camera: TABLET, analysis: 'heuristic', annotation: 'approved',
        defects: [{ kind: 'crack', at: [0.36, 0.38], size: 0.3, angle: 225 - 180, widthMm: 0.5, raw: 36, confidence: 0.7, review: 'verified', provenance: 'heuristic', orientation: 'diagonal', pattern: 'single', cause: 'shrinkage', note: 'Re-entrant corner crack in the hollow-block infill.' }],
      },
    ],
  },
  {
    key: 'S2', site: 'stamesa', building: 'sm1', floor: '2f', element: 'STR-1', lead: 'alex', daysAgo: 200,
    status: 'completed', risk: 8.4, location: 'Classroom block — main stair landing',
    notes: 'Spalling under the stair landing with exposed, heavily corroded bars. Stair closed the same day.',
    images: [
      {
        key: 'S2-1', caption: 'Stair landing soffit, spall with exposed bars', material: 'concrete', elementType: 'slab',
        lighting: 'flash', camera: TABLET, analysis: 'deepseek', annotation: 'approved',
        defects: [
          { kind: 'spalling', at: [0.5, 0.46], size: 0.4, raw: 78, confidence: 0.91, review: 'verified', provenance: 'deepseek', note: 'Large spall; bottom bars exposed over about 600 mm.' },
          { kind: 'corrosion', at: [0.5, 0.48], size: 0.16, raw: 74, confidence: 0.86, review: 'verified', provenance: 'deepseek', note: 'Section loss estimated at 20–30% on two bars.' },
        ],
        comments: [
          { by: 'sarah', text: 'Keep the stair closed. I am issuing a shoring instruction today.', after: 0, read: true },
          { by: 'alex', text: 'Division office notified; classes rerouted to the rear stair.', after: 0, read: true },
        ],
      },
      {
        key: 'S2-2', caption: 'Stair landing edge, secondary spall', material: 'concrete', elementType: 'slab',
        lighting: 'flash', camera: TABLET, analysis: 'deepseek', annotation: 'approved',
        defects: [{ kind: 'spalling', at: [0.42, 0.6], size: 0.22, raw: 55, confidence: 0.8, review: 'verified', provenance: 'deepseek', note: 'Cover delaminated along the landing edge.' }],
      },
    ],
  },
  {
    key: 'S3', site: 'stamesa', building: 'sm2', floor: 'gf', element: 'RT-4', lead: 'alex', daysAgo: 100,
    status: 'completed', risk: 4.4, location: 'Gymnasium — roof truss 4',
    notes: 'Corrosion at the truss bearing where the gutter overflows.',
    images: [
      {
        key: 'S3-2', caption: 'Gymnasium south wall, leaking downpipe', material: 'block', elementType: 'wall',
        surface: 'wet', lighting: 'diffuse', camera: TABLET, analysis: 'deepseek', annotation: 'submitted',
        defects: [{ kind: 'leakage', at: [0.62, 0.45], size: 0.3, raw: 30, confidence: 0.72, review: 'verified', provenance: 'deepseek', note: 'Water staining from a split downpipe joint.' }],
      },
      {
        key: 'S3-1', caption: 'Truss 4 bearing, corrosion under the gutter', material: 'steel', elementType: 'beam',
        lighting: 'low_light', camera: TABLET, analysis: 'heuristic', annotation: 'submitted',
        defects: [{ kind: 'corrosion', at: [0.55, 0.4], size: 0.3, raw: 46, confidence: 0.69, review: 'verified', provenance: 'heuristic', note: 'Flaking rust on the bottom chord at the bearing.' }],
      },
    ],
  },
  {
    key: 'S4', site: 'stamesa', building: 'sm1', floor: '3f', element: 'R-1', lead: null, daysAgo: -4,
    status: 'pending', risk: 0, location: 'Classroom block — roof',
    notes: 'Unassigned. Pre-typhoon roof and gutter check requested by the principal.', images: [],
  },
  {
    key: 'S5', site: 'stamesa', building: 'sm1', floor: 'gf', element: 'C-A6-GF', lead: 'alex', daysAgo: 14,
    status: 'completed', risk: 2.2, location: 'Classroom block — column A6',
    notes: 'Follow-up after shoring removal. Repairs at the stair look sound.',
    images: [
      {
        key: 'S5-1', caption: 'Column A6, no defects', material: 'concrete', elementType: 'column',
        lighting: 'direct_sun', camera: TABLET, analysis: 'empty', annotation: 'clean', defects: [],
      },
      {
        key: 'S5-2', caption: 'Hairline shrinkage crack near the column base', material: 'concrete', elementType: 'column',
        lighting: 'direct_sun', camera: TABLET, analysis: 'heuristic', annotation: 'draft',
        defects: [{ kind: 'crack', at: [0.5, 0.7], size: 0.18, angle: 10, widthMm: 0.08, raw: 14, confidence: 0.52, review: 'pending', provenance: 'heuristic', orientation: 'horizontal', pattern: 'single', cause: 'shrinkage', note: 'Hairline; cosmetic.' }],
      },
    ],
  },

  // ── QC Heritage Library ──────────────────────────────────────────────────
  {
    key: 'H1', site: 'heritage', building: 'hl1', floor: 'gf', element: 'MW-E-GF', lead: 'ramon', daysAgo: 500,
    status: 'completed', risk: 5.4, location: 'Main Reading Hall — east wing wall',
    notes: 'Baseline survey. Stepped cracking through the mortar joints of the east wing.',
    images: [
      {
        key: 'H1-1', caption: 'East wing, stepped cracking in brickwork', material: 'masonry', elementType: 'wall',
        lighting: 'diffuse', camera: DSLR, analysis: 'heuristic', annotation: 'approved',
        defects: [{ kind: 'stepped_crack', at: [0.48, 0.48], size: 0.36, widthMm: 1.2, raw: 48, confidence: 0.71, review: 'verified', provenance: 'heuristic', orientation: 'stepped', pattern: 'single', cause: 'settlement', note: 'Stepped crack following the bed and head joints.' }],
      },
    ],
  },
  {
    key: 'H2', site: 'heritage', building: 'hl1', floor: 'gf', element: 'MW-E-GF', lead: 'juan', daysAgo: 330,
    status: 'completed', risk: 7.8, location: 'Main Reading Hall — east wing wall',
    notes: 'Stepped crack has widened to 2.6 mm. Plaster mouldings above the window are loose.',
    images: [
      {
        key: 'H2-1', caption: 'Stepped crack, now 2.6 mm', material: 'masonry', elementType: 'wall',
        lighting: 'diffuse', camera: DSLR, analysis: 'none', annotation: 'approved', scale: 'manual_gsd', distanceMm: 1400,
        defects: [{ kind: 'stepped_crack', at: [0.5, 0.48], size: 0.42, widthMm: 2.6, raw: 62, confidence: 1, review: 'verified', provenance: 'engineer', orientation: 'stepped', pattern: 'single', cause: 'settlement', note: 'Measured by the engineer with a crack card.' }],
      },
      {
        key: 'H2-2', caption: 'Loose plaster moulding above window E3', material: 'masonry', elementType: 'wall',
        lighting: 'diffuse', camera: DSLR, analysis: 'heuristic', annotation: 'approved',
        defects: [{ kind: 'spalling', at: [0.5, 0.3], size: 0.26, raw: 50, confidence: 0.63, review: 'verified', provenance: 'heuristic', note: 'Delaminated lime plaster; fall hazard over the entrance.' }],
      },
    ],
  },
  {
    key: 'H3', site: 'heritage', building: 'hl1', floor: 'gf', element: 'SF-E', lead: 'juan', daysAgo: 210,
    status: 'requires_followup', risk: 7.0, location: 'Main Reading Hall — east wing footing',
    notes: 'Trial pit beside the east strip footing. Wet, softened soil; broken storm drain below.',
    images: [
      {
        key: 'H3-2', caption: 'Strip footing face, mortar loss', material: 'masonry', elementType: 'foundation',
        surface: 'wet', lighting: 'flash', camera: PHONE, analysis: 'heuristic', annotation: 'draft',
        defects: [{ kind: 'spalling', at: [0.44, 0.55], size: 0.3, raw: 47, confidence: 0.58, review: 'pending', provenance: 'heuristic', note: 'Mortar washed out of the footing joints.' }],
      },
      {
        key: 'H3-1', caption: 'Water entering the trial pit from the storm drain', material: 'masonry', elementType: 'foundation',
        surface: 'wet', lighting: 'low_light', camera: PHONE, analysis: 'deepseek', annotation: 'submitted',
        defects: [{ kind: 'leakage', at: [0.5, 0.62], size: 0.36, raw: 58, confidence: 0.75, review: 'verified', provenance: 'deepseek', note: 'Continuous inflow from a cracked clay drain.' }],
      },
    ],
  },
  {
    key: 'H4', site: 'heritage', building: 'hl1', floor: '2f', element: 'SB-3-2F', lead: 'mika', daysAgo: 110,
    status: 'completed', risk: 4.9, location: 'Mezzanine — steel beam over the reading room',
    notes: 'Markerless AR session paused when the mezzanine was closed to visitors.', images: [],
  },
  {
    key: 'H5', site: 'heritage', building: 'hl1', floor: 'rf', element: 'GT-E', lead: 'juan', daysAgo: 45,
    status: 'completed', risk: 4.1, location: 'Roof — east box gutter',
    notes: 'Box gutter overflowing onto the south façade; efflorescence on the plaster.',
    images: [
      {
        key: 'H5-2', caption: 'East box gutter, corroded outlet', material: 'steel', elementType: 'other',
        surface: 'wet', lighting: 'direct_sun', camera: PHONE, analysis: 'heuristic', annotation: 'approved',
        defects: [{ kind: 'corrosion', at: [0.52, 0.5], size: 0.26, raw: 42, confidence: 0.69, review: 'verified', provenance: 'heuristic', note: 'Outlet rusted through; gutter overflows in heavy rain.' }],
      },
      {
        key: 'H5-1', caption: 'Efflorescence on the south façade below the gutter', material: 'masonry', elementType: 'wall',
        surface: 'efflorescence', lighting: 'direct_sun', camera: PHONE, analysis: 'deepseek', annotation: 'approved',
        defects: [{ kind: 'efflorescence', at: [0.46, 0.4], size: 0.38, raw: 26, confidence: 0.7, review: 'verified', provenance: 'deepseek', note: 'Salt bloom from repeated wetting.' }],
      },
    ],
  },
  {
    key: 'H6', site: 'heritage', building: 'hl1', floor: 'gf', element: 'MW-E-GF', lead: 'juan', daysAgo: 7,
    status: 'in_progress', risk: 8.6, location: 'Main Reading Hall — east wing wall',
    notes: 'Crack monitoring visit. Widest point now 3.4 mm; east wing closed to the public.',
    images: [
      {
        key: 'H6-1', caption: 'East wing crack at 3.4 mm', material: 'masonry', elementType: 'wall',
        lighting: 'diffuse', camera: DSLR, analysis: 'heuristic', annotation: 'none', scale: 'manual_gsd', distanceMm: 1400,
        defects: [{ kind: 'stepped_crack', at: [0.5, 0.5], size: 0.46, widthMm: 3.4, raw: 70, confidence: 0.74, review: 'pending', provenance: 'heuristic', orientation: 'stepped', pattern: 'single', cause: 'settlement', note: 'Continued widening; severe band.' }],
        comments: [{ by: 'paolo', text: 'Settlement points E1–E3 show 31 mm differential. Treat as action required.', after: 1, read: false }],
      },
    ],
  },

  // ── Lakeside Logistics Warehouse (on hold) ───────────────────────────────
  {
    key: 'L1', site: 'lakeside', building: 'lw1', floor: 'gf', element: 'SOG-1', lead: 'juan', daysAgo: 300,
    status: 'completed', risk: 3.9, location: 'Warehouse W1 — slab on grade, bays 3–4',
    notes: 'Map cracking and joint curling in the slab on grade under forklift traffic.',
    erosion: ['minor', 'coastal', 'Lakeshore wave wash at the rear fence line; no undermining of the slab yet.'],
    images: [
      {
        key: 'L1-2', caption: 'Portal frame 3 base plate', material: 'steel', elementType: 'column',
        lighting: 'diffuse', camera: PHONE, analysis: 'heuristic', annotation: 'approved',
        defects: [{ kind: 'corrosion', at: [0.5, 0.66], size: 0.22, raw: 34, confidence: 0.64, review: 'rejected', provenance: 'heuristic', note: 'Rejected by the engineer: mill scale and paint, not active corrosion.' }],
      },
      {
        key: 'L1-1', caption: 'Slab map cracking, bay 3', material: 'concrete', elementType: 'pavement',
        lighting: 'diffuse', camera: PHONE, analysis: 'model', annotation: 'approved',
        defects: [{ kind: 'map_cracking', at: [0.5, 0.55], size: 0.5, widthMm: 0.3, raw: 32, confidence: 0.66, review: 'verified', provenance: 'model', orientation: 'map_cracking', pattern: 'random', cause: 'shrinkage', note: 'Plastic shrinkage pattern; joints curled.' }],
      },
    ],
  },
  {
    key: 'L2', site: 'lakeside', building: 'lw1', floor: 'rf', element: 'RS-1', lead: 'juan', daysAgo: 230,
    status: 'requires_followup', risk: 6.3, location: 'Warehouse W1 — roof',
    notes: 'Roof sheeting corroded through at the eaves; water damage to stored goods. Replacement quoted.',
    images: [
      {
        key: 'L2-1', caption: 'Roof sheeting perforated by corrosion', material: 'steel', elementType: 'other',
        lighting: 'direct_sun', camera: PHONE, analysis: 'deepseek', annotation: 'approved',
        defects: [{ kind: 'corrosion', at: [0.5, 0.45], size: 0.42, raw: 66, confidence: 0.82, review: 'verified', provenance: 'deepseek', note: 'Through-corrosion at the eave laps.' }],
      },
      {
        key: 'L2-2', caption: 'Portal rafter 3, surface rust', material: 'steel', elementType: 'beam',
        lighting: 'low_light', camera: PHONE, analysis: 'failed', annotation: 'none',
        defects: [{ kind: 'corrosion', at: [0.46, 0.5], size: 0.2, raw: 30, confidence: 0.5, review: 'pending', provenance: 'heuristic', note: 'Surface rust only.' }],
      },
    ],
  },
  {
    key: 'L3', site: 'lakeside', building: 'lw1', floor: 'gf', element: 'PF-3-F', lead: null, daysAgo: 95,
    status: 'pending', risk: 0, location: 'Warehouse W1 — portal frame 3 footing',
    notes: 'Unassigned. Footing check deferred while the owner decides on the roof replacement.', images: [],
  },

  // ── Parkside Parking Structure (completed, archived) ─────────────────────
  {
    key: 'P1', site: 'parkside', building: 'ppd', floor: '2f', element: 'PT-2F', lead: 'ramon', daysAgo: 540,
    status: 'completed', risk: 7.6, location: 'Parkside Deck — level 2',
    notes: 'Chloride-induced corrosion and spalling across the level-2 deck soffit.',
    images: [
      {
        key: 'P1-1', caption: 'Deck soffit spalling, level 2', material: 'concrete', elementType: 'deck',
        lighting: 'low_light', camera: PHONE, analysis: 'heuristic', annotation: 'approved', archived: true,
        defects: [
          { kind: 'spalling', at: [0.4, 0.45], size: 0.3, raw: 64, confidence: 0.77, review: 'verified', provenance: 'heuristic', note: 'Spalled soffit with exposed strand duct.' },
          { kind: 'corrosion', at: [0.66, 0.52], size: 0.2, raw: 60, confidence: 0.7, review: 'verified', provenance: 'heuristic', note: 'Rust staining along a bar line.' },
        ],
      },
    ],
  },
  {
    key: 'P2', site: 'parkside', building: 'ppd', floor: '3f', element: 'C-C4-3F', lead: 'ramon', daysAgo: 470,
    status: 'completed', risk: 6.4, location: 'Parkside Deck — column C4, level 3',
    notes: 'Vertical corrosion cracks at the column corners.',
    images: [
      {
        key: 'P2-2', caption: 'Column C4 base, delaminated cover', material: 'concrete', elementType: 'column',
        lighting: 'diffuse', camera: PHONE, analysis: 'heuristic', annotation: 'approved', archived: true,
        defects: [{ kind: 'spalling', at: [0.46, 0.72], size: 0.24, raw: 54, confidence: 0.7, review: 'verified', provenance: 'heuristic', note: 'Hollow-sounding cover at the base.' }],
      },
      {
        key: 'P2-1', caption: 'Column C4, corner corrosion cracks', material: 'concrete', elementType: 'column',
        lighting: 'diffuse', camera: PHONE, analysis: 'heuristic', annotation: 'approved', archived: true,
        defects: [{ kind: 'crack', at: [0.42, 0.5], size: 0.5, angle: 88, widthMm: 0.9, raw: 50, confidence: 0.69, review: 'verified', provenance: 'heuristic', orientation: 'vertical', pattern: 'single', cause: 'corrosion_induced', note: 'Corner crack along the bar line.' }],
      },
    ],
  },
  {
    key: 'P3', site: 'parkside', building: 'ppd', floor: 'rf', element: 'EXP-J1', lead: 'ramon', daysAgo: 430,
    status: 'completed', risk: 5.1, location: 'Parkside Deck — roof expansion joint',
    notes: 'Failed expansion joint seal leaking onto level 3.',
    images: [
      {
        key: 'P3-1', caption: 'Expansion joint leakage', material: 'concrete', elementType: 'deck',
        surface: 'wet', lighting: 'direct_sun', camera: PHONE, analysis: 'heuristic', annotation: 'approved', archived: true,
        defects: [{ kind: 'leakage', at: [0.5, 0.5], size: 0.34, raw: 44, confidence: 0.65, review: 'verified', provenance: 'heuristic', note: 'Water tracking along the failed seal.' }],
      },
    ],
  },
  {
    key: 'P4', site: 'parkside', building: 'ppd', floor: '2f', element: 'PT-2F', lead: 'juan', daysAgo: 110,
    status: 'completed', risk: 1.8, location: 'Parkside Deck — level 2',
    notes: 'Post-repair verification. Patch repairs and membrane in good condition.',
    images: [
      {
        key: 'P4-1', caption: 'Repaired soffit, level 2 — no defects', material: 'concrete', elementType: 'deck',
        lighting: 'diffuse', camera: PHONE, analysis: 'empty', annotation: 'clean', defects: [],
      },
      {
        key: 'P4-2', caption: 'New deck membrane at the ramp', material: 'concrete', elementType: 'deck',
        lighting: 'direct_sun', camera: PHONE, analysis: 'empty', annotation: 'clean', defects: [],
      },
    ],
  },

  // ── San Juan Mixed-Use Annex (cancelled) ─────────────────────────────────
  {
    key: 'J1', site: 'sanjuan', building: 'sja', floor: 'gf', element: 'C-B2-GF', lead: 'ramon', daysAgo: 490,
    status: 'completed', risk: 2.4, location: 'Existing car park — column B2',
    notes: 'Feasibility inspection of the existing frame before the annex was cancelled.',
    images: [
      {
        key: 'J1-2', caption: 'Upper deck slab, no defects', material: 'concrete', elementType: 'slab',
        lighting: 'diffuse', camera: PHONE, analysis: 'empty', annotation: 'none', defects: [],
      },
      {
        key: 'J1-1', caption: 'Column B2, hairline crack', material: 'concrete', elementType: 'column',
        lighting: 'diffuse', camera: PHONE, analysis: 'heuristic', annotation: 'none',
        defects: [{ kind: 'crack', at: [0.5, 0.4], size: 0.22, angle: 85, widthMm: 0.1, raw: 18, confidence: 0.55, review: 'verified', provenance: 'heuristic', orientation: 'vertical', pattern: 'single', cause: 'shrinkage', note: 'Hairline, cosmetic.' }],
      },
    ],
  },
]

/**
 * AR sessions. Each anchor marks one defect; anchors with `capture` also
 * produced an inspection photograph (capture_method ar_*).
 */
export interface AnchorPlan {
  key: string
  label: string
  damage: 'crack' | 'corrosion' | 'spalling' | 'leakage' | 'deformation' | null
  severity: 'low' | 'medium' | 'high' | 'critical' | null
  notes: string
  capture?: DefectPlan[]
  minutesIn: number
}

export interface ARSessionPlan {
  key: string
  inspection: string
  by: AccountKey
  mode: 'printed_reference' | 'markerless'
  status: 'active' | 'paused' | 'completed'
  device: string
  durationMinutes: number
  anchors: AnchorPlan[]
}

export const AR_SESSIONS: ARSessionPlan[] = [
  {
    key: 'AR1', inspection: 'N4', by: 'mika', mode: 'printed_reference', status: 'completed', device: 'Pixel 9 Pro (ARCore, sample)', durationMinutes: 34,
    anchors: [
      { key: 'AR1-a', label: 'A1 north face crack', damage: 'crack', severity: 'medium', minutesIn: 6, notes: 'Measured against the 150 mm target.',
        capture: [{ kind: 'crack', at: [0.62, 0.46], size: 0.4, angle: 84, widthMm: 0.9, raw: 46, confidence: 0.84, review: 'verified', provenance: 'model', orientation: 'vertical', pattern: 'single', cause: 'settlement', note: '0.9 mm at the printed-reference scale.' }] },
      { key: 'AR1-b', label: 'A1 corner spall', damage: 'spalling', severity: 'medium', minutesIn: 14, notes: 'Cover loss at the corner, 40 mm deep.',
        capture: [{ kind: 'spalling', at: [0.6, 0.62], size: 0.22, raw: 44, confidence: 0.7, review: 'verified', provenance: 'heuristic', note: 'Corner spall.' }] },
      { key: 'AR1-c', label: 'Tell-tale location', damage: null, severity: null, minutesIn: 22, notes: 'Where the crack monitor is fixed.' },
    ],
  },
  {
    key: 'AR2', inspection: 'N6', by: 'mika', mode: 'markerless', status: 'completed', device: 'iPhone 17 Pro (WebXR viewer, sample)', durationMinutes: 21,
    anchors: [
      { key: 'AR2-a', label: 'Slab crack, bay 2', damage: 'crack', severity: 'low', minutesIn: 4, notes: 'Hairline, sealed.',
        capture: [{ kind: 'crack', at: [0.5, 0.5], size: 0.44, angle: 12, widthMm: 0.12, raw: 22, confidence: 0.61, review: 'verified', provenance: 'heuristic', orientation: 'horizontal', pattern: 'single', cause: 'shrinkage', note: 'Fine crack, no scale (markerless).' }] },
      { key: 'AR2-b', label: 'Mat edge, east', damage: null, severity: null, minutesIn: 11, notes: 'No defect; reference point for the next visit.' },
      { key: 'AR2-c', label: 'Column B2 base', damage: 'spalling', severity: 'low', minutesIn: 16, notes: 'Minor cover loss.' },
    ],
  },
  {
    key: 'AR3', inspection: 'B5', by: 'mika', mode: 'printed_reference', status: 'completed', device: 'Pixel 9 Pro (ARCore, sample)', durationMinutes: 28,
    anchors: [
      { key: 'AR3-a', label: 'E5 spall with exposed bar', damage: 'spalling', severity: 'high', minutesIn: 5, notes: 'Exposed bar 300 mm long.',
        capture: [
          { kind: 'spalling', at: [0.58, 0.5], size: 0.3, raw: 62, confidence: 0.86, review: 'verified', provenance: 'deepseek', note: 'Spall with exposed tie and main bar.' },
          { kind: 'corrosion', at: [0.58, 0.52], size: 0.14, raw: 58, confidence: 0.8, review: 'verified', provenance: 'deepseek', note: 'Visible section loss on the tie.' },
        ] },
      { key: 'AR3-b', label: 'E5 rust stain, upper', damage: 'corrosion', severity: 'medium', minutesIn: 12, notes: 'Staining above the spall.',
        capture: [{ kind: 'corrosion', at: [0.6, 0.35], size: 0.2, raw: 40, confidence: 0.67, review: 'pending', provenance: 'heuristic', note: 'Staining, no cracking yet.' }] },
      { key: 'AR3-c', label: 'Floor drain', damage: 'leakage', severity: 'low', minutesIn: 19, notes: 'Blocked drain beside the column.' },
    ],
  },
  {
    key: 'AR4', inspection: 'H4', by: 'mika', mode: 'markerless', status: 'paused', device: 'iPhone 17 Pro (WebXR viewer, sample)', durationMinutes: 9,
    anchors: [
      { key: 'AR4-a', label: 'Beam SB-3 flange rust', damage: 'corrosion', severity: 'medium', minutesIn: 3, notes: 'Flaking at the bearing.',
        capture: [{ kind: 'corrosion', at: [0.5, 0.42], size: 0.28, raw: 44, confidence: 0.72, review: 'verified', provenance: 'heuristic', note: 'Flaking rust on the bottom flange.' }] },
      { key: 'AR4-b', label: 'Timber joist end', damage: null, severity: null, minutesIn: 7, notes: 'Check for rot on the next visit.' },
    ],
  },
  {
    key: 'AR5', inspection: 'B9', by: 'mika', mode: 'markerless', status: 'active', device: 'Pixel 9 Pro (ARCore, sample)', durationMinutes: 6,
    anchors: [
      { key: 'AR5-a', label: 'Shopfront column A2', damage: 'crack', severity: 'low', minutesIn: 2, notes: 'Hairline at the base.' },
      { key: 'AR5-b', label: 'Ceiling stain', damage: 'leakage', severity: 'low', minutesIn: 5, notes: 'Old stain, dry.' },
    ],
  },
  {
    key: 'AR6', inspection: 'N7', by: 'alex', mode: 'markerless', status: 'completed', device: 'Samsung Galaxy S25 (WebXR, sample)', durationMinutes: 12,
    anchors: [
      { key: 'AR6-a', label: 'Unit 2B crack, mid-span', damage: 'crack', severity: 'high', minutesIn: 3, notes: 'Tell-tale reads 0.6 mm.',
        capture: [{ kind: 'crack', at: [0.5, 0.48], size: 0.5, angle: 48, widthMm: 2.2, raw: 64, confidence: 0.88, review: 'pending', provenance: 'model', orientation: 'diagonal', pattern: 'single', cause: 'settlement', note: 'Mid-span section of the unit 2B crack.' }] },
      { key: 'AR6-b', label: 'Grid D slab edge', damage: 'crack', severity: 'low', minutesIn: 8, notes: 'New hairline branch.' },
    ],
  },
]
