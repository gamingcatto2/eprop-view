import type { AccountKey } from '../accounts'

/**
 * Reports across every status, with the review trail the app expects:
 * revisions, limitations, recommendations (draft, signed, superseded), cost
 * estimates (one divergent, one overridden) and public share links (active,
 * expired, revoked). Completed reports are the only ones viewers can read.
 */

export interface CostPlan {
  /** Index into the inspection's detections that this estimate prices, or null for a report-level estimate. */
  detection: number | null
  damage: 'crack' | 'corrosion' | 'spalling' | 'deformation' | 'leakage'
  severity: 'low' | 'medium' | 'high' | 'critical'
  element: 'beam' | 'column' | 'slab' | 'wall' | 'foundation' | 'facade' | 'roof' | 'general' | 'other'
  provenance: 'table' | 'gemini' | 'engineer' | 'synthetic'
  /** AI likely value as a multiple of the table estimate (null: no AI range). */
  aiFactor: number | null
  basis: string
  confirmed: boolean
  override?: { php: number; reason: string }
}

export interface RecommendationPlan {
  status: 'draft' | 'signed' | 'superseded'
  provenance: 'gemini' | 'heuristic' | 'engineer' | 'synthetic'
  draft: string
  final?: string
  signer?: AccountKey
  /** Days before the report's last edit that this was signed (negative = after). */
  signedOffset?: number
}

export interface ReportPlan {
  number: number
  inspection: string
  title: string
  status: 'open' | 'in_review' | 'critical' | 'completed'
  author: AccountKey
  reviewer?: AccountKey
  /** Days after the inspection that the report was created, and last edited. */
  createdAfter: number
  editedAfter: number
  risk: number
  provenance: 'gemini' | 'heuristic' | 'engineer'
  findings: string
  /** Earlier wordings, oldest first, kept as revisions. */
  drafts: string[]
  limitations?: { free: string; elements?: Record<string, string> }
  recommendations: RecommendationPlan[]
  costs: CostPlan[]
  share?: 'active' | 'expired' | 'revoked'
}

export const ACTIVE_SHARE_TOKEN = 'sample-share-northgate-baseline1'

export const REPORTS: ReportPlan[] = [
  {
    number: 1, inspection: 'N1', title: 'Riverside Block A — Post-flood baseline condition survey', status: 'completed',
    author: 'sarah', reviewer: 'david', createdAfter: 4, editedAfter: 12, risk: 4.2, provenance: 'engineer', share: 'active',
    findings:
      'Cracking at column A1 is limited to hairline map cracking consistent with shrinkage and carbonation. Floodwater removed cover locally at the river-facing plinth, exposing no reinforcement. No evidence of structural distress was found. Baseline settlement readings were taken at four corners.',
    drafts: [
      'Initial notes: flood line at 1.1 m, cracking at A1, plinth damage.',
      'Cracking at A1 appears superficial. Plinth spalling noted; reinforcement not exposed.',
    ],
    limitations: { free: 'Survey limited to the ground floor and the river elevation. Units above were not entered.', elements: { 'C-A1-GF': 'Cover depth not measured.' } },
    recommendations: [
      { status: 'signed', provenance: 'engineer', draft: 'Patch the plinth and re-survey after the next monsoon season.', final: 'Patch-repair the plinth spall with a polymer-modified mortar and repeat the settlement survey after the next monsoon season.', signer: 'sarah', signedOffset: -1 },
    ],
    costs: [
      { detection: 0, damage: 'spalling', severity: 'medium', element: 'foundation', provenance: 'table', aiFactor: null, basis: 'Cost table 2026.1, foundation multiplier.', confirmed: true },
    ],
  },
  {
    number: 2, inspection: 'N2', title: 'Riverside Block A — Unit 2B slab crack assessment', status: 'completed',
    author: 'sarah', reviewer: 'david', createdAfter: 3, editedAfter: 20, risk: 6.1, provenance: 'gemini', share: 'expired',
    findings:
      'A diagonal crack up to 1.8 mm wide crosses the unit 2B slab soffit and widens toward the north-east support. Its path follows the tension direction implied by differential settlement of the column A1 footing, not slab overloading. Tilt has risen from 0.8 to 1.9 mm/m since the baseline.',
    drafts: [
      'Diagonal crack in unit 2B, about 1.6 mm.',
      'Crack pattern suggests support movement; awaiting the second set of level readings.',
      'Crack widens toward the north-east support. Settlement at A1 is the likely cause.',
    ],
    limitations: { free: 'The A1 footing was not exposed. The movement assessment relies on surface levels only.', elements: { 'S-1-2F': 'Soffit only; top surface under floor finishes.' } },
    recommendations: [
      { status: 'superseded', provenance: 'gemini', draft: 'Inject the crack with epoxy and monitor.', final: 'Inject the crack with low-viscosity epoxy and monitor quarterly.', signer: 'sarah', signedOffset: 10 },
      { status: 'signed', provenance: 'engineer', draft: 'Defer injection; investigate the footing first.', final: 'Do not inject while movement continues. Install a tell-tale, survey levels every 30 days, and commission a geotechnical review of the A1 footing.', signer: 'sarah', signedOffset: -1 },
    ],
    costs: [
      { detection: 0, damage: 'crack', severity: 'high', element: 'slab', provenance: 'gemini', aiFactor: 1.15, basis: 'Crack injection plus local soffit repair; excludes foundation work.', confirmed: true },
    ],
  },
  {
    number: 3, inspection: 'N5', title: 'Riverside Block A — Column A1 footing investigation', status: 'in_review',
    author: 'sarah', reviewer: 'david', createdAfter: 5, editedAfter: 9, risk: 7.2, provenance: 'engineer',
    findings:
      'The trial pit shows softened silty sand around the A1 footing with groundwater at 2.1 m. Corrosion staining at the column base suggests chloride ingress from repeated flooding. Tilt is 2.8 mm/m, above the 1/500 monitoring threshold. Underpinning should be considered.',
    drafts: ['Trial pit dug at A1. Wet ground, corrosion at the base.', 'Tilt above the monitoring threshold. Considering underpinning options.'],
    limitations: { free: 'Only one side of the footing was exposed; the pit flooded within an hour.' },
    recommendations: [
      { status: 'draft', provenance: 'gemini', draft: 'Underpin the A1 footing with micropiles and treat the column base for chloride-induced corrosion before patch repair.' },
    ],
    costs: [
      { detection: null, damage: 'deformation', severity: 'critical', element: 'foundation', provenance: 'gemini', aiFactor: 2.6, basis: 'Micropile underpinning, four piles, plus column-base corrosion treatment.', confirmed: false },
      { detection: 0, damage: 'corrosion', severity: 'medium', element: 'column', provenance: 'table', aiFactor: null, basis: 'Cost table 2026.1.', confirmed: false },
    ],
  },
  {
    number: 4, inspection: 'N7', title: 'Riverside Block A — Unit 2B crack widening (urgent)', status: 'critical',
    author: 'sarah', createdAfter: 1, editedAfter: 2, risk: 8.1, provenance: 'heuristic',
    findings:
      'The unit 2B crack has widened from 1.8 mm to 2.4 mm in 280 days and the tell-tale has moved 0.6 mm. A new hairline branch has appeared near grid D. Movement is ongoing.',
    drafts: ['Crack has widened; tell-tale moved.'],
    limitations: { free: 'Rapid visit; no level survey this time.' },
    recommendations: [
      { status: 'draft', provenance: 'engineer', draft: 'Restrict storage loading in unit 2B and prop the slab at mid-span until the footing is underpinned.' },
    ],
    costs: [
      { detection: 0, damage: 'crack', severity: 'critical', element: 'slab', provenance: 'engineer', aiFactor: null, basis: 'Temporary propping, two bays, 12 weeks hire.', confirmed: false },
    ],
  },
  {
    number: 5, inspection: 'B3', title: 'Bayview Tower — Core wall cracking after regional earthquake', status: 'open',
    author: 'paolo', createdAfter: 6, editedAfter: 8, risk: 3.8, provenance: 'gemini',
    findings: 'Fine parallel diagonal cracks (0.20–0.25 mm) on the level-5 core wall are consistent with in-plane shear demand. No spalling or offset across the cracks.',
    drafts: ['Fine cracks on the core wall at level 5.'],
    limitations: { free: 'Only level 5 was inspected; other levels pending.' },
    recommendations: [
      { status: 'draft', provenance: 'heuristic', draft: 'Map cracking on all core levels and compare with the design drift limits before deciding on repair.' },
    ],
    costs: [
      { detection: 1, damage: 'crack', severity: 'medium', element: 'wall', provenance: 'gemini', aiFactor: 0.9, basis: 'Surface sealing of fine cracks, levels 4–6.', confirmed: false },
    ],
  },
  {
    number: 6, inspection: 'B4', title: 'Bayview Tower — Periodic condition survey, levels 9–12', status: 'in_review',
    author: 'david', reviewer: 'sarah', createdAfter: 7, editedAfter: 15, risk: 5.0, provenance: 'gemini',
    findings: 'A medium-width (0.35 mm) diagonal crack at the top of column E5 on level 9 is likely caused by increased office loading. Slabs on level 9 are free of defects.',
    drafts: ['Crack at E5 level 9. Slab clear.', 'E5 crack 0.35 mm; checking loading history with building admin.'],
    limitations: { free: 'Ceiling boards were lifted at three locations only.' },
    recommendations: [
      { status: 'draft', provenance: 'gemini', draft: 'Verify column E5 capacity against the current tenant loading and seal the crack once loading is confirmed acceptable.' },
    ],
    costs: [
      { detection: 0, damage: 'crack', severity: 'medium', element: 'column', provenance: 'gemini', aiFactor: 1.3, basis: 'Epoxy injection and a carbon-fibre wrap allowance.', confirmed: true, override: { php: 52000, reason: 'Contractor quotation received for injection only; wrap not needed if capacity check passes.' } },
    ],
  },
  {
    number: 7, inspection: 'B6', title: 'Bayview Tower — Level 12 beam deflection', status: 'open',
    author: 'sarah', createdAfter: 2, editedAfter: 3, risk: 6.7, provenance: 'engineer',
    findings: 'Visible sag in the grid-1 beam under the new archive room, with flexural cracks at the mid-span soffit. Compactus shelving has been installed on a bay designed for 2.4 kPa office loading.',
    drafts: ['Beam sag observed under the archive room.'],
    recommendations: [],
    costs: [],
  },
  {
    number: 8, inspection: 'B2', title: 'Bayview Tower — West façade precast fin spalling', status: 'completed',
    author: 'david', reviewer: 'sarah', createdAfter: 2, editedAfter: 18, risk: 5.2, provenance: 'gemini', share: 'revoked',
    findings: 'Several precast fins on the west façade have spalled, exposing corroded reinforcement with minor section loss. One fragment fell onto the sidewalk. The bay below was barricaded on the day of inspection.',
    drafts: ['Spalled fins on the west façade, fragment on the sidewalk.', 'Fins spalled at three locations; bar corrosion minor.'],
    limitations: { free: 'Inspection from a boom lift on the west elevation only.', elements: { 'CW-W': 'Curtain-wall glazing not assessed.' } },
    recommendations: [
      { status: 'signed', provenance: 'gemini', draft: 'Remove loose concrete and repair fins.', final: 'Remove all loose concrete from the west fins immediately, then repair with a cathodic-protection patch system. Keep the sidewalk barricade until repairs are complete.', signer: 'sarah', signedOffset: -1 },
    ],
    costs: [
      { detection: 0, damage: 'spalling', severity: 'high', element: 'facade', provenance: 'gemini', aiFactor: 1.1, basis: 'Boom lift, breakout and patch repair, 6 fins.', confirmed: true },
      { detection: 1, damage: 'corrosion', severity: 'medium', element: 'facade', provenance: 'table', aiFactor: null, basis: 'Cost table 2026.1.', confirmed: true },
    ],
  },
  {
    number: 9, inspection: 'S2', title: 'Sta. Mesa ES — Stair landing spalling and shoring', status: 'in_review',
    author: 'sarah', reviewer: 'david', createdAfter: 1, editedAfter: 30, risk: 8.4, provenance: 'gemini',
    findings: 'Large spall under the main stair landing exposes bottom bars with an estimated 20–30% section loss. The stair was closed and shored the same day. Chloride and carbonation testing is recommended before repair design.',
    drafts: ['Spall under the stair landing; stair closed.', 'Bars exposed; section loss 20–30%. Shoring installed.', 'Shoring in place; awaiting test results.'],
    limitations: { free: 'Chloride and carbonation tests were not yet available when this report was drafted.' },
    recommendations: [
      { status: 'draft', provenance: 'gemini', draft: 'Break out to sound concrete, add supplementary bars where section loss exceeds 25%, and recast the landing soffit. Keep shoring until the repair reaches design strength.' },
    ],
    costs: [
      { detection: 0, damage: 'spalling', severity: 'critical', element: 'slab', provenance: 'gemini', aiFactor: 0.4, basis: 'Patch repair only, no bar replacement.', confirmed: false },
    ],
  },
  {
    number: 10, inspection: 'H2', title: 'QC Heritage Library — East wing stepped cracking', status: 'critical',
    author: 'paolo', createdAfter: 3, editedAfter: 6, risk: 7.8, provenance: 'engineer',
    findings: 'The stepped crack in the east wing has widened from 1.2 mm to 2.6 mm in 170 days. Differential settlement at the east footing is 19 mm. Loose plaster mouldings above window E3 are a fall hazard over the entrance.',
    drafts: ['Stepped crack widened to 2.6 mm.', 'Settlement at the east footing 19 mm. Mouldings loose.'],
    limitations: { free: 'Heritage fabric: no intrusive investigation permitted without the heritage commission’s consent.' },
    recommendations: [
      { status: 'signed', provenance: 'engineer', draft: 'Close the east entrance and net the mouldings.', final: 'Close the east entrance to the public, net the loose mouldings, and begin weekly crack and level monitoring until the drain beneath the east wing is repaired.', signer: 'sarah', signedOffset: 0 },
    ],
    costs: [
      { detection: 1, damage: 'spalling', severity: 'medium', element: 'facade', provenance: 'engineer', aiFactor: null, basis: 'Netting and temporary works by heritage contractor.', confirmed: true },
    ],
  },
  {
    number: 11, inspection: 'H3', title: 'QC Heritage Library — East footing and storm drain', status: 'in_review',
    author: 'paolo', reviewer: 'sarah', createdAfter: 5, editedAfter: 12, risk: 7.0, provenance: 'gemini',
    findings: 'A cracked clay storm drain beneath the east wing is saturating and softening the soil under the strip footing. This is the most likely driver of the ongoing differential settlement.',
    drafts: ['Water in the trial pit from a broken drain.'],
    limitations: { free: 'Drain traced by CCTV for 6 m only.' },
    recommendations: [
      { status: 'draft', provenance: 'gemini', draft: 'Re-line the storm drain, then monitor settlement for three months before deciding whether the footing needs grouting.' },
    ],
    costs: [
      { detection: 1, damage: 'leakage', severity: 'high', element: 'foundation', provenance: 'gemini', aiFactor: 0.95, basis: 'CIPP drain relining, 18 m.', confirmed: false },
    ],
  },
  {
    number: 12, inspection: 'L2', title: 'Lakeside Warehouse — Roof sheeting corrosion', status: 'open',
    author: 'david', createdAfter: 10, editedAfter: 11, risk: 6.3, provenance: 'heuristic',
    findings: 'The roof sheeting is corroded through at the eave laps, and water is damaging stored goods. The portal rafters show surface rust only.',
    drafts: ['Roof sheeting perforated at the eaves.'],
    limitations: { free: 'Roof inspected from the gutter line; sheeting not walked.' },
    recommendations: [
      { status: 'draft', provenance: 'heuristic', draft: 'Replace the roof sheeting and treat the rafters for surface rust.' },
    ],
    costs: [
      { detection: 0, damage: 'corrosion', severity: 'high', element: 'roof', provenance: 'table', aiFactor: null, basis: 'Cost table 2026.1; full replacement quoted separately.', confirmed: false },
    ],
  },
  {
    number: 13, inspection: 'P4', title: 'Parkside Deck — Post-repair close-out', status: 'completed',
    author: 'david', reviewer: 'sarah', createdAfter: 5, editedAfter: 25, risk: 1.8, provenance: 'engineer',
    findings: 'Patch repairs on level 2 and the new deck membrane are in good condition. No new cracking, spalling or rust staining was found. The corrosion repair programme is closed.',
    drafts: ['Repairs look sound.', 'Membrane intact; no defects in the repaired soffit.'],
    limitations: { free: 'Half-cell potential survey not repeated after repair.' },
    recommendations: [
      { status: 'signed', provenance: 'engineer', draft: 'Close out the programme; inspect again in two years.', final: 'Close the repair programme. Re-inspect the deck membrane in 24 months and wash the decks after each wet season.', signer: 'david', signedOffset: -2 },
    ],
    costs: [
      { detection: null, damage: 'corrosion', severity: 'low', element: 'slab', provenance: 'engineer', aiFactor: null, basis: 'Maintenance allowance for the next two years.', confirmed: true },
    ],
  },
  {
    number: 14, inspection: 'J1', title: 'San Juan Annex — Feasibility condition note', status: 'open',
    author: 'sarah', createdAfter: 8, editedAfter: 8, risk: 2.4, provenance: 'heuristic',
    findings: 'The existing car park frame is in fair condition, with hairline shrinkage cracks only. The report was not finalised because the project was cancelled.',
    drafts: [],
    recommendations: [],
    costs: [],
  },
]

export const STANDARD_EXCLUSIONS = [
  'Visual assessment only; no destructive or laboratory testing performed',
  'No foundation exposure or excavation undertaken',
  'Inaccessible or concealed areas were not inspected',
  'No load testing was performed',
  'Findings reflect conditions observed on the inspection date only',
]
