import type { AccountKey } from '../accounts'
import type { SiteKey } from './sites'

/**
 * Field tests, ground data, forensic reasoning and operations.
 */

// ── Settlement monitoring: [daysAgo, tilt mm/m, differential mm, method, inspection key?] ──
export type SettlementReading = [number, number, number, 'manual' | 'level' | 'plumb' | 'instrument', string?]

export const SETTLEMENT: Record<string, { recordedBy: AccountKey; readings: SettlementReading[] }> = {
  rba: {
    recordedBy: 'paolo',
    readings: [
      [480, 0.8, 5, 'level', 'N1'], [420, 1.0, 7, 'level'], [360, 1.3, 9, 'level'], [300, 1.9, 11, 'level', 'N2'],
      [240, 2.1, 12, 'instrument'], [180, 2.3, 14, 'instrument'], [120, 2.5, 15, 'instrument'], [75, 2.8, 17, 'level', 'N5'],
      [21, 3.1, 19, 'level', 'N7'],
    ],
  },
  hl1: {
    recordedBy: 'paolo',
    readings: [
      [500, 1.5, 9, 'plumb', 'H1'], [420, 2.0, 12, 'plumb'], [330, 2.7, 19, 'level', 'H2'], [270, 3.1, 22, 'level'],
      [210, 3.6, 25, 'level', 'H3'], [140, 4.0, 27, 'instrument'], [60, 4.3, 29, 'instrument'], [7, 4.6, 31, 'instrument', 'H6'],
    ],
  },
  bot: {
    recordedBy: 'paolo',
    readings: [[420, 0.6, 3, 'instrument', 'B1'], [330, 0.7, 3, 'instrument'], [260, 0.7, 4, 'instrument', 'B3'], [180, 0.8, 4, 'instrument', 'B4'], [90, 0.8, 5, 'instrument'], [20, 0.9, 5, 'instrument']],
  },
  sm1: {
    recordedBy: 'alex',
    readings: [[400, 0.5, 2, 'manual', 'S1'], [300, 0.6, 3, 'manual'], [200, 0.6, 3, 'level', 'S2'], [100, 0.7, 4, 'level'], [14, 0.7, 4, 'level', 'S5']],
  },
  lw1: {
    recordedBy: 'juan',
    readings: [[300, 0.4, 6, 'level', 'L1'], [260, 0.5, 9, 'level'], [230, 0.6, 12, 'level', 'L2'], [150, 0.7, 14, 'level']],
  },
  ppd: {
    recordedBy: 'paolo',
    readings: [[540, 1.1, 6, 'instrument', 'P1'], [430, 1.1, 6, 'instrument', 'P3'], [300, 1.2, 7, 'instrument'], [200, 1.2, 7, 'instrument'], [110, 1.2, 7, 'instrument', 'P4']],
  },
}

// ── Rebound hammer: inspection, element, target mean, spread, outlier?, direction ──
export interface ReboundPlan {
  inspection: string
  element: string
  mean: number
  spread: number
  outlier?: number
  direction: 'horizontal' | 'upward' | 'downward'
  serial: string
  note: string
}

export const REBOUND: ReboundPlan[] = [
  { inspection: 'N2', element: 'S-1-2F', mean: 39, spread: 2, outlier: 58, direction: 'upward', serial: 'SCH-N-0412', note: 'Soffit tested upward; one reading discarded at a near-surface aggregate.' },
  { inspection: 'N5', element: 'C-A1-GF', mean: 34, spread: 3, direction: 'horizontal', serial: 'SCH-N-0412', note: 'Lower readings near the corroded base.' },
  { inspection: 'B4', element: 'C-E5-9F', mean: 44, spread: 2, direction: 'horizontal', serial: 'SCH-B-1180', note: 'Consistent with a 32 MPa specification.' },
  { inspection: 'B5', element: 'C-E5-B1', mean: 41, spread: 2.5, outlier: 22, direction: 'horizontal', serial: 'SCH-B-1180', note: 'One reading on the spalled edge discarded.' },
  { inspection: 'S2', element: 'STR-1', mean: 29, spread: 3, direction: 'upward', serial: 'SCH-S-0098', note: 'Low readings; carbonated surface likely.' },
  { inspection: 'P2', element: 'C-C4-3F', mean: 37, spread: 2, direction: 'horizontal', serial: 'SCH-P-0777', note: 'Taken away from the corroded corner.' },
  { inspection: 'P4', element: 'PT-2F', mean: 46, spread: 1.5, direction: 'upward', serial: 'SCH-P-0777', note: 'Repair mortar zone excluded.' },
  { inspection: 'J1', element: 'C-B2-GF', mean: 40, spread: 2, outlier: 55, direction: 'horizontal', serial: 'SCH-J-0021', note: 'Feasibility check of the existing frame.' },
]

// ── Soil investigations ─────────────────────────────────────────────────────
export interface SoilPlan {
  site: SiteKey
  building?: string
  borehole: string
  depth: number | null
  classification: string
  spt: number | null
  groundwater: number | null
  liquefaction: 'none' | 'low' | 'moderate' | 'high' | 'unknown'
  daysAgo: number
  source: 'field' | 'laboratory' | 'third_party' | 'desk_study'
  by: AccountKey
  notes: string
}

export const SOIL: SoilPlan[] = [
  { site: 'northgate', building: 'rba', borehole: 'BH-01', depth: 6, classification: 'Silty clay (CL)', spt: 12, groundwater: 2.4, liquefaction: 'moderate', daysAgo: 470, source: 'field', by: 'paolo', notes: 'Groundwater shallow; susceptibility cross-checked against the hazard layer.' },
  { site: 'northgate', building: 'rba', borehole: 'BH-02', depth: 8, classification: 'Loose sandy silt (ML)', spt: 7, groundwater: 2.1, liquefaction: 'high', daysAgo: 468, source: 'laboratory', by: 'paolo', notes: 'Lowest SPT counts beside the river bank, under column A1.' },
  { site: 'northgate', building: 'rbb', borehole: 'BH-03', depth: 10, classification: 'Medium dense sand (SP)', spt: 18, groundwater: 2.8, liquefaction: 'moderate', daysAgo: 465, source: 'field', by: 'paolo', notes: 'Block B mat sits on denser sand than Block A.' },
  { site: 'bayview', building: 'bot', borehole: 'BH-01', depth: 20, classification: 'Guadalupe tuff (weathered)', spt: 50, groundwater: 9.5, liquefaction: 'none', daysAgo: 600, source: 'third_party', by: 'paolo', notes: 'From the original 2007 geotechnical report.' },
  { site: 'stamesa', building: 'sm1', borehole: 'BH-01', depth: 6, classification: 'Fill over soft clay (CH)', spt: 5, groundwater: 1.6, liquefaction: 'moderate', daysAgo: 395, source: 'field', by: 'alex', notes: 'Reclaimed fill to 1.8 m.' },
  { site: 'heritage', building: 'hl1', borehole: 'BH-E1', depth: 4, classification: 'Stiff silty clay (CL)', spt: 15, groundwater: 3.2, liquefaction: 'low', daysAgo: 205, source: 'field', by: 'paolo', notes: 'Away from the drain: firm.' },
  { site: 'heritage', building: 'hl1', borehole: 'BH-E2', depth: 4, classification: 'Softened silty clay (CL), wet', spt: 6, groundwater: 1.1, liquefaction: 'low', daysAgo: 205, source: 'laboratory', by: 'paolo', notes: 'Beside the broken drain: moisture content 38%.' },
  { site: 'lakeside', building: 'lw1', borehole: 'BH-01', depth: 12, classification: 'Very soft lacustrine clay (CH)', spt: 2, groundwater: 0.8, liquefaction: 'high', daysAgo: 295, source: 'field', by: 'paolo', notes: 'Compressible clay to 9 m.' },
  { site: 'lakeside', building: 'lw1', borehole: 'BH-02', depth: 6, classification: 'Soft clay with shells (CH)', spt: 3, groundwater: 0.7, liquefaction: 'high', daysAgo: 290, source: 'field', by: 'juan', notes: 'Logged by the inspector under the engineer’s supervision.' },
  { site: 'antipolo', borehole: 'DS-01', depth: null, classification: 'Weathered volcanic tuff (desk study)', spt: null, groundwater: null, liquefaction: 'unknown', daysAgo: 10, source: 'desk_study', by: 'paolo', notes: 'From published geological maps; field investigation pending.' },
]

// ── Forensic assessments ────────────────────────────────────────────────────
export interface ForensicPlan {
  inspection: string
  report: number | null
  hypothesis: 'material' | 'design' | 'construction' | 'overload' | 'settlement' | 'deterioration' | 'other' | 'unknown'
  author: AccountKey
  narrative: string
  conclusion: string
  next: string
  /** Evidence: image keys, optionally with a detection index. */
  evidence: [string, number | null, string][]
}

export const FORENSIC: ForensicPlan[] = [
  {
    inspection: 'N5', report: 3, hypothesis: 'settlement', author: 'sarah',
    narrative: 'The unit 2B crack widens toward the A1 support, tilt at A1 has grown steadily since the baseline, and the trial pit found softened loose sandy silt with groundwater at 2.1 m. Together these point to consolidation and scour of the A1 footing subgrade after repeated flooding.',
    conclusion: 'Differential settlement of the A1 footing is the most probable mechanism. Movement is ongoing.',
    next: 'Micropile underpinning design; continue 30-day level surveys meanwhile.',
    evidence: [['N5-1', 0, 'Corrosion at the column base: chlorides from floodwater.'], ['N2-1', 0, 'Crack geometry consistent with support movement.']],
  },
  {
    inspection: 'H3', report: 11, hypothesis: 'settlement', author: 'paolo',
    narrative: 'Soil beside the broken drain is much weaker (SPT 6 vs 15) and wetter than soil away from it. Settlement is concentrated at the east wing, directly above the drain alignment.',
    conclusion: 'Localised softening from drain leakage is driving east-wing settlement.',
    next: 'Re-line the drain, then reassess settlement over three months.',
    evidence: [['H3-1', 0, 'Continuous inflow from the cracked drain.'], ['H2-1', 0, 'Stepped crack over the softened zone.']],
  },
  {
    inspection: 'B6', report: 7, hypothesis: 'overload', author: 'sarah',
    narrative: 'Compactus shelving imposes roughly 7 kPa on a bay designed for 2.4 kPa office loading. Mid-span flexural cracks and visible sag match the overloaded span.',
    conclusion: 'Overloading by tenant storage; not a construction defect.',
    next: 'Remove the shelving load, then survey deflection and check the beam design.',
    evidence: [['B6-1', 0, 'Mid-span sag.'], ['B6-1', 1, 'Flexural cracks at the soffit.']],
  },
  {
    inspection: 'P1', report: 13, hypothesis: 'deterioration', author: 'david',
    narrative: 'Chloride-laden water carried in by vehicles ponded on the decks for two decades. Spalling follows the bar lines, and half-cell readings (not stored here) showed active corrosion.',
    conclusion: 'Chloride-induced reinforcement corrosion. Repaired and closed out.',
    next: 'None; monitor the membrane in the routine programme.',
    evidence: [['P1-1', 0, 'Soffit spalling over the strand duct.'], ['P1-1', 1, 'Rust staining along a bar line.']],
  },
  {
    inspection: 'S2', report: 9, hypothesis: 'construction', author: 'sarah',
    narrative: 'Measured cover under the landing is 10–15 mm against a 20 mm specification. Low rebound numbers point to carbonated, porous concrete. Corrosion began at the thinnest cover.',
    conclusion: 'Inadequate cover at construction, followed by carbonation-induced corrosion.',
    next: 'Carbonation depth tests to set the breakout extent.',
    evidence: [['S2-1', 0, 'Exposed bottom bars.'], ['S2-1', 1, 'Section loss on two bars.'], ['S2-2', null, 'Secondary spall along the landing edge.']],
  },
]

// ── Checklists: inspection → answers (yes/no/na). Auto items are marked prefilled. ──
export const CHECKLISTS: Record<string, { flood?: Record<string, 'yes' | 'no' | 'na'>; geo?: Record<string, 'yes' | 'no' | 'na'> }> = {
  N1: { flood: { in_flood_zone: 'yes', flood_depth_known: 'yes', drainage_adequate: 'no', historical_flooding: 'yes', finished_floor_level: 'no', flood_mitigation: 'no' }, geo: { near_fault_line: 'yes', liquefaction_zone: 'yes', erosion_zone: 'yes', landslide_zone: 'no', ground_movement_evidence: 'no', setback_respected: 'yes' } },
  N2: { geo: { near_fault_line: 'yes', liquefaction_zone: 'yes', erosion_zone: 'yes', landslide_zone: 'no', ground_movement_evidence: 'yes', setback_respected: 'yes' } },
  N5: { flood: { in_flood_zone: 'yes', flood_depth_known: 'yes', drainage_adequate: 'no', historical_flooding: 'yes', finished_floor_level: 'no', flood_mitigation: 'no' }, geo: { near_fault_line: 'yes', liquefaction_zone: 'yes', erosion_zone: 'yes', landslide_zone: 'no', ground_movement_evidence: 'yes', setback_respected: 'no' } },
  N7: { geo: { near_fault_line: 'yes', liquefaction_zone: 'yes', erosion_zone: 'yes', landslide_zone: 'no', ground_movement_evidence: 'yes', setback_respected: 'no' } },
  B1: { flood: { in_flood_zone: 'no', flood_depth_known: 'na', drainage_adequate: 'no', historical_flooding: 'no', finished_floor_level: 'yes', flood_mitigation: 'yes' } },
  B4: { geo: { near_fault_line: 'yes', liquefaction_zone: 'no', erosion_zone: 'no', landslide_zone: 'no', ground_movement_evidence: 'no', setback_respected: 'yes' } },
  B6: { geo: { near_fault_line: 'yes', liquefaction_zone: 'no', erosion_zone: 'no', landslide_zone: 'no', ground_movement_evidence: 'no', setback_respected: 'yes' } },
  S1: { flood: { in_flood_zone: 'yes', flood_depth_known: 'no', drainage_adequate: 'no', historical_flooding: 'yes', finished_floor_level: 'yes', flood_mitigation: 'no' }, geo: { near_fault_line: 'no', liquefaction_zone: 'yes', erosion_zone: 'no', landslide_zone: 'no', ground_movement_evidence: 'no', setback_respected: 'yes' } },
  S2: { flood: { in_flood_zone: 'yes', flood_depth_known: 'yes', drainage_adequate: 'no', historical_flooding: 'yes', finished_floor_level: 'yes', flood_mitigation: 'no' } },
  S5: { flood: { in_flood_zone: 'yes', flood_depth_known: 'yes', drainage_adequate: 'yes', historical_flooding: 'yes', finished_floor_level: 'yes', flood_mitigation: 'yes' } },
  H2: { geo: { near_fault_line: 'yes', liquefaction_zone: 'no', erosion_zone: 'yes', landslide_zone: 'no', ground_movement_evidence: 'yes', setback_respected: 'na' } },
  H3: { geo: { near_fault_line: 'yes', liquefaction_zone: 'no', erosion_zone: 'yes', landslide_zone: 'no', ground_movement_evidence: 'yes', setback_respected: 'na' } },
  H6: { geo: { near_fault_line: 'yes', liquefaction_zone: 'no', erosion_zone: 'yes', landslide_zone: 'no', ground_movement_evidence: 'yes', setback_respected: 'na' } },
  L1: { flood: { in_flood_zone: 'yes', flood_depth_known: 'yes', drainage_adequate: 'no', historical_flooding: 'yes', finished_floor_level: 'no', flood_mitigation: 'no' }, geo: { near_fault_line: 'no', liquefaction_zone: 'yes', erosion_zone: 'yes', landslide_zone: 'no', ground_movement_evidence: 'yes', setback_respected: 'yes' } },
  L2: { flood: { in_flood_zone: 'yes', flood_depth_known: 'yes', drainage_adequate: 'no', historical_flooding: 'yes', finished_floor_level: 'no', flood_mitigation: 'no' } },
}

// ── Maintenance ─────────────────────────────────────────────────────────────
export interface MaintenancePlan {
  key: string
  site: SiteKey
  title: string
  location: string
  risk: number
  status: 'pending' | 'in_progress' | 'completed' | 'deferred'
  assignee: AccountKey | null
  createdDaysAgo: number
  /** Positive = due in the future, negative = overdue. */
  dueIn: number | null
  notes: string
  /** Detection that opened this task: image key and defect index. */
  source?: [string, number]
}

export const MAINTENANCE: MaintenancePlan[] = [
  { key: 'M01', site: 'northgate', title: 'Underpinning design — column A1 footing', location: 'Riverside Block A, ground floor', risk: 8.6, status: 'in_progress', assignee: 'sarah', createdDaysAgo: 70, dueIn: 10, notes: 'From the footing investigation (RPT-SMP-003).' },
  { key: 'M02', site: 'northgate', title: 'Prop unit 2B slab at mid-span', location: 'Riverside Block A, unit 2B', risk: 9.0, status: 'pending', assignee: 'sarah', createdDaysAgo: 19, dueIn: -3, notes: 'Urgent. Overdue: contractor not yet mobilised.', source: ['N7-1', 0] },
  { key: 'M03', site: 'northgate', title: 'Repair the north drainage gully', location: 'River elevation, north face', risk: 5.4, status: 'pending', assignee: null, createdDaysAgo: 74, dueIn: 30, notes: 'Erosion is undermining the plinth at the north-east corner.' },
  { key: 'M04', site: 'northgate', title: 'Crack injection — unit 2B slab', location: 'Riverside Block A, second floor', risk: 6.2, status: 'deferred', assignee: 'sarah', createdDaysAgo: 290, dueIn: 120, notes: 'On hold until the footing is underpinned and movement stops.' },
  { key: 'M05', site: 'northgate', title: 'Seal retaining wall joint, car park', location: 'Podium car park, east wall', risk: 4.6, status: 'completed', assignee: 'david', createdDaysAgo: 230, dueIn: -150, notes: 'Crystalline injection completed; dry after two storms.' },
  { key: 'M06', site: 'northgate', title: 'Plinth patch repair', location: 'Riverside Block A, river elevation', risk: 4.1, status: 'completed', assignee: 'sarah', createdDaysAgo: 460, dueIn: -400, notes: 'Done as recommended in RPT-SMP-001.' },
  { key: 'M07', site: 'bayview', title: 'Make safe west façade fins', location: 'Bayview Tower, west elevation', risk: 8.2, status: 'completed', assignee: 'david', createdDaysAgo: 358, dueIn: -350, notes: 'Loose concrete removed; barricade lifted after repair.', source: ['B2-1', 0] },
  { key: 'M08', site: 'bayview', title: 'Remove compactus load from level 12 bay', location: 'Bayview Tower, level 12 grid 1', risk: 7.8, status: 'in_progress', assignee: 'sarah', createdDaysAgo: 58, dueIn: -14, notes: 'Overdue: tenant negotiating an alternative storage location.' },
  { key: 'M09', site: 'bayview', title: 'Capacity check — column E5', location: 'Bayview Tower, level 9', risk: 5.5, status: 'in_progress', assignee: 'david', createdDaysAgo: 170, dueIn: 6, notes: 'Linked to RPT-SMP-006.', source: ['B4-1', 0] },
  { key: 'M10', site: 'bayview', title: 'Basement 2 waterproofing', location: 'Bayview Tower, south retaining wall', risk: 4.4, status: 'deferred', assignee: null, createdDaysAgo: 410, dueIn: 200, notes: 'Building admin deferred to the next fiscal year.' },
  { key: 'M11', site: 'bayview', title: 'Replace link bridge bearing', location: 'Bayview Annex, level 2', risk: 5.2, status: 'pending', assignee: 'david', createdDaysAgo: 28, dueIn: 45, notes: 'Clear the drain above it first.', source: ['B7-1', 0] },
  { key: 'M12', site: 'bayview', title: 'Roof membrane repair over the archive room', location: 'Bayview Tower, roof', risk: 4.8, status: 'pending', assignee: null, createdDaysAgo: 8, dueIn: 21, notes: 'Waiting for the inspection results.' },
  { key: 'M13', site: 'stamesa', title: 'Stair landing repair and recast', location: 'Classroom block, main stair', risk: 9.2, status: 'completed', assignee: 'sarah', createdDaysAgo: 198, dueIn: -60, notes: 'Shoring removed after the repair reached strength.', source: ['S2-1', 0] },
  { key: 'M14', site: 'stamesa', title: 'Gymnasium truss 4 corrosion treatment', location: 'Gymnasium, truss 4 bearing', risk: 4.9, status: 'pending', assignee: 'david', createdDaysAgo: 95, dueIn: -7, notes: 'Overdue: needs a scaffold booking during school break.', source: ['S3-1', 0] },
  { key: 'M15', site: 'stamesa', title: 'Clear roof gutters before typhoon season', location: 'Classroom block, roof', risk: 3.5, status: 'pending', assignee: null, createdDaysAgo: 5, dueIn: 4, notes: 'Linked to the unassigned roof inspection.' },
  { key: 'M16', site: 'heritage', title: 'Net loose mouldings, east entrance', location: 'Main Reading Hall, window E3', risk: 8.0, status: 'completed', assignee: 'paolo', createdDaysAgo: 325, dueIn: -320, notes: 'Netting installed by the heritage contractor.', source: ['H2-2', 0] },
  { key: 'M17', site: 'heritage', title: 'Re-line the east storm drain', location: 'Under the east wing', risk: 8.4, status: 'in_progress', assignee: 'paolo', createdDaysAgo: 200, dueIn: -21, notes: 'Overdue: waiting for heritage commission consent.' },
  { key: 'M18', site: 'heritage', title: 'Weekly crack and level monitoring', location: 'Main Reading Hall, east wing', risk: 7.6, status: 'in_progress', assignee: 'paolo', createdDaysAgo: 160, dueIn: 7, notes: 'Recurring; next reading due this week.' },
  { key: 'M19', site: 'heritage', title: 'Box gutter repair', location: 'Roof, east box gutter', risk: 4.2, status: 'pending', assignee: 'david', createdDaysAgo: 40, dueIn: 60, notes: 'Stops the efflorescence on the south façade.' },
  { key: 'M20', site: 'lakeside', title: 'Roof sheeting replacement', location: 'Warehouse W1, roof', risk: 6.6, status: 'deferred', assignee: 'david', createdDaysAgo: 225, dueIn: 90, notes: 'Project on hold pending the owner’s decision.', source: ['L2-1', 0] },
  { key: 'M21', site: 'lakeside', title: 'Slab joint resealing, bays 3–4', location: 'Warehouse W1, floor', risk: 3.2, status: 'deferred', assignee: null, createdDaysAgo: 295, dueIn: null, notes: 'No due date while on hold.' },
  { key: 'M22', site: 'parkside', title: 'Deck patch repairs, levels 2–3', location: 'Parkside Deck', risk: 7.4, status: 'completed', assignee: 'david', createdDaysAgo: 530, dueIn: -200, notes: 'Completed under the repair programme.', source: ['P1-1', 0] },
  { key: 'M23', site: 'parkside', title: 'Replace roof expansion joint', location: 'Parkside Deck, roof grid 6', risk: 5.0, status: 'completed', assignee: 'david', createdDaysAgo: 425, dueIn: -180, notes: 'New compression seal installed.' },
  { key: 'M24', site: 'parkside', title: 'Deck membrane inspection', location: 'Parkside Deck, all levels', risk: 2.0, status: 'pending', assignee: null, createdDaysAgo: 100, dueIn: 620, notes: 'Routine, per RPT-SMP-013.' },
  { key: 'M25', site: 'antipolo', title: 'Baseline inspection and slope survey', location: 'Villa Cluster A', risk: 6.0, status: 'pending', assignee: 'paolo', createdDaysAgo: 10, dueIn: 20, notes: 'New project: no field data yet.' },
]

// ── Risk hotspots (position_x/y are 0–100 on the site plan) ─────────────────
export const HOTSPOTS: { site: SiteKey; title: string; severity: 'critical' | 'moderate' | 'low'; description: string; x: number; y: number }[] = [
  { site: 'northgate', title: 'Column A1 footing movement', severity: 'critical', description: 'Tilt rising since the baseline; crack widens toward this support.', x: 62, y: 38 },
  { site: 'northgate', title: 'Unit 2B slab crack', severity: 'critical', description: 'Severe-band crack, still widening.', x: 55, y: 47 },
  { site: 'northgate', title: 'North drainage gully', severity: 'moderate', description: 'Erosion removing cover at the river plinth.', x: 41, y: 55 },
  { site: 'northgate', title: 'Car park east wall seepage', severity: 'low', description: 'Sealed; monitored after storms.', x: 70, y: 70 },
  { site: 'bayview', title: 'Level 12 overloaded bay', severity: 'critical', description: 'Archive shelving on an office-rated bay.', x: 30, y: 20 },
  { site: 'bayview', title: 'West façade fins', severity: 'moderate', description: 'Repaired; recheck after the wet season.', x: 12, y: 50 },
  { site: 'bayview', title: 'Basement 2 water ingress', severity: 'moderate', description: 'Sump runs continuously in rain.', x: 50, y: 85 },
  { site: 'bayview', title: 'Link bridge bearing', severity: 'low', description: 'Corroded bearing plate.', x: 80, y: 45 },
  { site: 'stamesa', title: 'Gymnasium truss 4', severity: 'moderate', description: 'Corrosion at the bearing under the gutter.', x: 72, y: 30 },
  { site: 'stamesa', title: 'North corridor wall cracks', severity: 'low', description: 'Re-entrant corner cracks; cosmetic.', x: 25, y: 40 },
  { site: 'heritage', title: 'East wing settlement', severity: 'critical', description: '31 mm differential settlement; wing closed.', x: 78, y: 45 },
  { site: 'heritage', title: 'Broken storm drain', severity: 'critical', description: 'Saturating the soil under the east footing.', x: 82, y: 60 },
  { site: 'heritage', title: 'South façade efflorescence', severity: 'low', description: 'From the overflowing box gutter.', x: 50, y: 88 },
  { site: 'lakeside', title: 'Roof eaves corrosion', severity: 'moderate', description: 'Through-corrosion at the eave laps.', x: 50, y: 10 },
  { site: 'lakeside', title: 'Slab-on-grade movement', severity: 'moderate', description: 'Soft clay; joints curling.', x: 45, y: 60 },
  { site: 'parkside', title: 'Level 2 deck (repaired)', severity: 'low', description: 'Patch repairs sound at close-out.', x: 40, y: 50 },
  { site: 'parkside', title: 'Roof expansion joint (replaced)', severity: 'low', description: 'New seal; no leakage.', x: 85, y: 20 },
  { site: 'antipolo', title: 'Rear cut slope', severity: 'moderate', description: 'Mapped high landslide susceptibility; no survey yet.', x: 50, y: 15 },
  { site: 'sanjuan', title: 'Column B2', severity: 'low', description: 'Hairline crack only.', x: 35, y: 50 },
]

/** Damage trend narrative per site: monthly values for 18 months, oldest first, per severity. */
export const TRENDS: Partial<Record<SiteKey, { critical: number[]; high: number[]; moderate: number[]; low: number[] }>> = {
  northgate: {
    critical: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2],
    high: [0, 1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 4, 4, 4],
    moderate: [2, 2, 3, 3, 3, 3, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6, 6, 7],
    low: [3, 3, 3, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 6, 6, 6, 6],
  },
  bayview: {
    critical: [0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1],
    high: [0, 0, 1, 1, 1, 1, 2, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2],
    moderate: [1, 1, 2, 2, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 5, 5, 5, 5],
    low: [2, 2, 2, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 5, 5, 5],
  },
  stamesa: {
    critical: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0],
    high: [0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 1, 1, 1, 1, 0],
    moderate: [0, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
    low: [1, 1, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3, 3],
  },
  heritage: {
    critical: [0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3],
    high: [1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4],
    moderate: [2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 5],
    low: [1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3],
  },
  lakeside: {
    critical: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    high: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    moderate: [0, 0, 0, 0, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
    low: [0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  },
  parkside: {
    critical: [1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    high: [3, 3, 3, 3, 2, 2, 2, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0],
    moderate: [4, 4, 4, 4, 4, 3, 3, 3, 2, 2, 2, 1, 1, 1, 1, 1, 0, 0],
    low: [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1],
  },
}
