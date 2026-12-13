import { actor, type AccountKey } from '../accounts'

/**
 * Sites: projects, buildings, floors and structural elements.
 *
 * Eight Metro Manila sites chosen to cover every project status and a spread
 * of risk: a flood-plain complex, a high-rise near the valley fault, a public
 * school, a 1930s masonry library, a lakeside warehouse on hold, a hillside
 * development with no inspections yet, a completed and archived car park, and
 * a cancelled annex. Names and addresses are fictional.
 */

export type SiteKey =
  | 'northgate'
  | 'bayview'
  | 'stamesa'
  | 'heritage'
  | 'lakeside'
  | 'antipolo'
  | 'parkside'
  | 'sanjuan'

export type ElementType = 'beam' | 'column' | 'slab' | 'wall' | 'foundation' | 'facade' | 'roof' | 'general' | 'other'

export interface SiteSpec {
  key: SiteKey
  name: string
  location: string
  description: string
  status: 'active' | 'completed' | 'on_hold' | 'cancelled'
  lng: number
  lat: number
  createdBy: AccountKey
  createdDaysAgo: number
  archivedDaysAgo?: number
  environmental: {
    fault_line_proximity: 'none' | 'low' | 'moderate' | 'high' | 'very_high'
    soil_liquefaction_risk: 'zone_a' | 'zone_b' | 'zone_c' | 'none'
    erosion_potential: 'severe' | 'moderate' | 'low' | 'negligible'
    overall_risk_score: number
    additional_analysis: string
    assessedDaysAgo: number
  }
}

export interface FloorSpec {
  key: string
  name: string
  level: number
  /** Element identifiers on this floor, as `type:identifier:description`. */
  elements: [ElementType, string, string][]
}

export interface BuildingSpec {
  key: string
  site: SiteKey
  name: string
  code: string
  description: string
  lng: number
  lat: number
  floors: FloorSpec[]
}

export const SITES: SiteSpec[] = [
  {
    key: 'northgate',
    name: 'Northgate Riverside Complex',
    location: 'J.P. Rizal St., Marikina City',
    description:
      'Mixed-use low-rise complex on the Marikina River flood plain: two residential blocks over a podium car park. Monitored since the 2026 floods for settlement at the river-facing columns.',
    status: 'active',
    lng: 121.0945,
    lat: 14.6507,
    createdBy: 'admin',
    createdDaysAgo: 520,
    environmental: {
      fault_line_proximity: 'moderate',
      soil_liquefaction_risk: 'zone_a',
      erosion_potential: 'moderate',
      overall_risk_score: 7.4,
      additional_analysis:
        'Shallow groundwater (2.1–2.4 m) and loose sandy silt near the river bank raise liquefaction susceptibility. The synthetic valley-fault trace lies about 2 km east. Riverbank scour is active along the north drainage line.',
      assessedDaysAgo: 120,
    },
  },
  {
    key: 'bayview',
    name: 'Bayview Office Tower',
    location: 'San Miguel Ave., Ortigas Center, Pasig City',
    description:
      'Twelve-storey reinforced concrete office tower with a two-level basement, completed 2009. Periodic condition survey plus façade and basement water-ingress follow-ups.',
    status: 'active',
    lng: 121.0614,
    lat: 14.5869,
    createdBy: 'admin',
    createdDaysAgo: 480,
    environmental: {
      fault_line_proximity: 'high',
      soil_liquefaction_risk: 'zone_c',
      erosion_potential: 'negligible',
      overall_risk_score: 5.8,
      additional_analysis:
        'Stiff Guadalupe tuff at shallow depth; liquefaction is unlikely. Proximity to the valley fault system governs: lateral drift and non-structural façade damage are the main concerns.',
      assessedDaysAgo: 200,
    },
  },
  {
    key: 'stamesa',
    name: 'Sta. Mesa Elementary School',
    location: 'Old Sta. Mesa St., Manila',
    description:
      'Public school campus: a three-storey classroom building (1987) and a single-storey gymnasium. Pre-typhoon-season inspections for the division office.',
    status: 'active',
    lng: 121.011,
    lat: 14.6005,
    createdBy: 'opsAdmin',
    createdDaysAgo: 410,
    environmental: {
      fault_line_proximity: 'low',
      soil_liquefaction_risk: 'zone_b',
      erosion_potential: 'low',
      overall_risk_score: 4.6,
      additional_analysis:
        'Reclaimed ground near the San Juan River; moderate liquefaction susceptibility. Recurrent street flooding reaches the ground-floor slab edge during heavy monsoon rain.',
      assessedDaysAgo: 160,
    },
  },
  {
    key: 'heritage',
    name: 'QC Heritage Library',
    location: 'Quezon Memorial Circle, Quezon City',
    description:
      'Two-storey 1939 load-bearing masonry library with a timber-and-steel roof. Stepped cracking and ongoing differential settlement at the east wing; access partly restricted.',
    status: 'active',
    lng: 121.0437,
    lat: 14.6537,
    createdBy: 'admin',
    createdDaysAgo: 450,
    environmental: {
      fault_line_proximity: 'moderate',
      soil_liquefaction_risk: 'zone_c',
      erosion_potential: 'low',
      overall_risk_score: 6.9,
      additional_analysis:
        'Unreinforced masonry is highly sensitive to the ground motion expected from the valley fault system. Soil is firm, but a leaking storm drain beneath the east wing has softened the footing zone.',
      assessedDaysAgo: 90,
    },
  },
  {
    key: 'lakeside',
    name: 'Lakeside Logistics Warehouse',
    location: 'C-6 Road, Taguig City',
    description:
      'Single-span steel portal-frame warehouse on a slab-on-grade near Laguna de Bay. Work on hold pending the owner’s decision on a roof replacement.',
    status: 'on_hold',
    lng: 121.079,
    lat: 14.5045,
    createdBy: 'opsAdmin',
    createdDaysAgo: 360,
    environmental: {
      fault_line_proximity: 'moderate',
      soil_liquefaction_risk: 'zone_a',
      erosion_potential: 'moderate',
      overall_risk_score: 6.2,
      additional_analysis:
        'Soft lacustrine clay with very shallow groundwater. Slab-on-grade movement and lakeshore flooding drive the risk; the steel frame itself is in fair condition apart from roof corrosion.',
      assessedDaysAgo: 210,
    },
  },
  {
    key: 'antipolo',
    name: 'Antipolo Hillside Residences',
    location: 'Sumulong Highway, Antipolo, Rizal',
    description:
      'New townhouse cluster on a terraced slope. Registered for baseline inspections; none performed yet.',
    status: 'active',
    lng: 121.175,
    lat: 14.586,
    createdBy: 'admin',
    createdDaysAgo: 12,
    environmental: {
      fault_line_proximity: 'low',
      soil_liquefaction_risk: 'none',
      erosion_potential: 'severe',
      overall_risk_score: 6.5,
      additional_analysis:
        'Cut slopes in weathered volcanic tuff above the townhouses. Rain-induced landslide and sheet erosion are the controlling hazards; no field data yet.',
      assessedDaysAgo: 10,
    },
  },
  {
    key: 'parkside',
    name: 'Parkside Parking Structure',
    location: 'Legazpi Village, Makati City',
    description:
      'Five-level post-tensioned parking deck. Corrosion repair programme completed and signed off; project archived.',
    status: 'completed',
    lng: 121.0244,
    lat: 14.5547,
    createdBy: 'admin',
    createdDaysAgo: 545,
    archivedDaysAgo: 60,
    environmental: {
      fault_line_proximity: 'moderate',
      soil_liquefaction_risk: 'zone_c',
      erosion_potential: 'negligible',
      overall_risk_score: 3.2,
      additional_analysis:
        'Chloride-induced corrosion from vehicle-borne water was the governing deterioration mechanism. Repairs and a deck membrane were completed; residual risk is low.',
      assessedDaysAgo: 300,
    },
  },
  {
    key: 'sanjuan',
    name: 'San Juan Mixed-Use Annex',
    location: 'N. Domingo St., San Juan City',
    description:
      'Proposed two-storey annex over an existing car park. Feasibility inspection done; the owner cancelled the project.',
    status: 'cancelled',
    lng: 121.0355,
    lat: 14.6019,
    createdBy: 'opsAdmin',
    createdDaysAgo: 500,
    environmental: {
      fault_line_proximity: 'low',
      soil_liquefaction_risk: 'zone_c',
      erosion_potential: 'negligible',
      overall_risk_score: 2.8,
      additional_analysis: 'Desk study only. No field investigation was carried out before cancellation.',
      assessedDaysAgo: 470,
    },
  },
]

/** Standard element set for a typical framed floor. */
function frame(suffix: string, columns: string[], extras: [ElementType, string, string][] = []): [ElementType, string, string][] {
  return [
    ...columns.map((grid): [ElementType, string, string] => ['column', `C-${grid}-${suffix}`, `Column at grid ${grid}`]),
    ['beam', `B-1-${suffix}`, 'Primary beam along grid line 1'],
    ['beam', `B-A-${suffix}`, 'Primary beam along grid line A'],
    ['slab', `S-1-${suffix}`, 'Suspended two-way slab, bay 1'],
    ['wall', `W-N-${suffix}`, 'Infill wall, north elevation'],
    ...extras,
  ]
}

export const BUILDINGS: BuildingSpec[] = [
  {
    key: 'rba',
    site: 'northgate',
    name: 'Riverside Block A',
    code: 'RBA',
    description: 'Four-storey reinforced concrete frame, built 1998. River-facing columns on isolated footings.',
    lng: 121.0947,
    lat: 14.6509,
    floors: [
      { key: 'gf', name: 'Ground Floor', level: 1, elements: frame('GF', ['A1', 'A4', 'D1'], [
        ['foundation', 'F-A1', 'Isolated footing under column A1 (river side)'],
        ['facade', 'FC-N', 'North façade facing the river'],
      ]) },
      { key: '2f', name: 'Second Floor', level: 2, elements: frame('2F', ['A1', 'D1']) },
      { key: '3f', name: 'Third Floor', level: 3, elements: frame('3F', ['A1']) },
      { key: '4f', name: 'Fourth Floor', level: 4, elements: frame('4F', ['A1']) },
      { key: 'rf', name: 'Roof Deck', level: 5, elements: [['roof', 'R-1', 'Waterproofed roof slab'], ['general', 'TK-1', 'Elevated water tank support']] },
    ],
  },
  {
    key: 'rbb',
    site: 'northgate',
    name: 'Riverside Block B',
    code: 'RBB',
    description: 'Three-storey reinforced concrete frame, built 2004, on a mat foundation.',
    lng: 121.0941,
    lat: 14.6504,
    floors: [
      { key: 'gf', name: 'Ground Floor', level: 1, elements: frame('GF', ['B2', 'C3'], [['foundation', 'MAT-1', 'Mat foundation, east half']]) },
      { key: '2f', name: 'Second Floor', level: 2, elements: frame('2F', ['B2']) },
      { key: '3f', name: 'Third Floor', level: 3, elements: frame('3F', ['B2'], [['roof', 'R-1', 'Roof slab with parapet']]) },
    ],
  },
  {
    key: 'pcp',
    site: 'northgate',
    name: 'Podium Car Park',
    code: 'PCP',
    description: 'Semi-basement car park under the podium; ramps exposed to river flooding.',
    lng: 121.0944,
    lat: 14.6506,
    floors: [
      { key: 'b1', name: 'Basement 1', level: -1, elements: [
        ['column', 'C-P3-B1', 'Car park column P3'],
        ['wall', 'RW-E-B1', 'Retaining wall, east side'],
        ['slab', 'SOG-B1', 'Slab on grade'],
        ['other', 'RAMP-1', 'Vehicle ramp to street level'],
      ] },
      { key: 'gf', name: 'Podium Level', level: 1, elements: [
        ['slab', 'PT-1-GF', 'Transfer slab under the residential blocks'],
        ['beam', 'TB-2-GF', 'Transfer beam, grid 2'],
      ] },
    ],
  },
  {
    key: 'bot',
    site: 'bayview',
    name: 'Bayview Tower',
    code: 'BOT',
    description: 'Twelve-storey office tower over two basements, shear-wall core with perimeter frame.',
    lng: 121.0616,
    lat: 14.587,
    floors: [
      { key: 'b2', name: 'Basement 2', level: -2, elements: [
        ['wall', 'RW-S-B2', 'Perimeter retaining wall, south'],
        ['slab', 'SOG-B2', 'Basement slab on grade'],
        ['foundation', 'PC-CORE', 'Pile cap under the core'],
      ] },
      { key: 'b1', name: 'Basement 1', level: -1, elements: [['column', 'C-E5-B1', 'Basement column E5'], ['beam', 'B-5-B1', 'Basement beam, grid 5']] },
      { key: 'gf', name: 'Ground Floor', level: 1, elements: frame('GF', ['A1', 'E5'], [['facade', 'CW-W', 'West curtain-wall façade']]) },
      { key: '5f', name: 'Fifth Floor', level: 5, elements: frame('5F', ['E5'], [['wall', 'SW-CORE-5F', 'Core shear wall']]) },
      { key: '9f', name: 'Ninth Floor', level: 9, elements: frame('9F', ['E5']) },
      { key: '12f', name: 'Twelfth Floor', level: 12, elements: frame('12F', ['A1']) },
      { key: 'rf', name: 'Roof', level: 13, elements: [['roof', 'R-1', 'Roof slab and plant deck'], ['facade', 'PP-1', 'Precast parapet panels']] },
    ],
  },
  {
    key: 'bax',
    site: 'bayview',
    name: 'Bayview Annex',
    code: 'BAX',
    description: 'Three-storey annex with retail at ground level, linked by a bridge at level 2.',
    lng: 121.0611,
    lat: 14.5867,
    floors: [
      { key: 'gf', name: 'Ground Floor', level: 1, elements: frame('GF', ['A2']) },
      { key: '2f', name: 'Second Floor', level: 2, elements: frame('2F', ['A2'], [['other', 'BR-1', 'Steel link bridge bearing']]) },
    ],
  },
  {
    key: 'sm1',
    site: 'stamesa',
    name: 'Building 1 — Classrooms',
    code: 'SM1',
    description: 'Three-storey classroom block, 1987, reinforced concrete frame with hollow-block infill.',
    lng: 121.0111,
    lat: 14.6006,
    floors: [
      { key: 'gf', name: 'Ground Floor', level: 1, elements: frame('GF', ['A1', 'A6'], [['foundation', 'WF-N', 'Wall footing, north corridor']]) },
      { key: '2f', name: 'Second Floor', level: 2, elements: frame('2F', ['A6'], [['other', 'STR-1', 'Main stair landing']]) },
      { key: '3f', name: 'Third Floor', level: 3, elements: frame('3F', ['A6'], [['roof', 'R-1', 'Roof slab over classrooms 3A–3F']]) },
    ],
  },
  {
    key: 'sm2',
    site: 'stamesa',
    name: 'Building 2 — Gymnasium',
    code: 'SM2',
    description: 'Single-storey covered court with steel roof trusses on concrete columns.',
    lng: 121.0108,
    lat: 14.6003,
    floors: [
      { key: 'gf', name: 'Court Level', level: 1, elements: [
        ['column', 'C-1-GF', 'Truss support column, line 1'],
        ['column', 'C-8-GF', 'Truss support column, line 8'],
        ['slab', 'SOG-1', 'Court slab on grade'],
        ['roof', 'RT-4', 'Steel roof truss 4'],
        ['wall', 'W-S-GF', 'South masonry wall'],
      ] },
    ],
  },
  {
    key: 'hl1',
    site: 'heritage',
    name: 'Main Reading Hall',
    code: 'HL1',
    description: 'Two-storey load-bearing brick masonry, 1939, timber floors and a riveted steel roof.',
    lng: 121.0438,
    lat: 14.6538,
    floors: [
      { key: 'gf', name: 'Ground Floor', level: 1, elements: [
        ['wall', 'MW-E-GF', 'East wing masonry wall'],
        ['wall', 'MW-N-GF', 'North masonry wall, main entrance'],
        ['foundation', 'SF-E', 'Strip footing under the east wing'],
        ['facade', 'FC-S', 'South façade with plaster mouldings'],
        ['column', 'P-2-GF', 'Masonry pier, reading room'],
      ] },
      { key: '2f', name: 'Mezzanine', level: 2, elements: [
        ['wall', 'MW-E-2F', 'East wing masonry wall, upper'],
        ['slab', 'TF-2F', 'Timber floor on steel joists'],
        ['beam', 'SB-3-2F', 'Steel beam over the reading room'],
      ] },
      { key: 'rf', name: 'Roof', level: 3, elements: [['roof', 'RT-1', 'Riveted steel roof truss'], ['general', 'GT-E', 'East box gutter']] },
    ],
  },
  {
    key: 'lw1',
    site: 'lakeside',
    name: 'Warehouse W1',
    code: 'LW1',
    description: 'Steel portal-frame warehouse, 48 m clear span, slab-on-grade with a mezzanine office.',
    lng: 121.0791,
    lat: 14.5046,
    floors: [
      { key: 'gf', name: 'Warehouse Floor', level: 1, elements: [
        ['slab', 'SOG-1', 'Slab on grade, bays 1–6'],
        ['column', 'PF-3', 'Portal frame 3 column base'],
        ['foundation', 'PF-3-F', 'Portal frame 3 pad footing'],
        ['wall', 'DW-1', 'Dado wall, loading side'],
      ] },
      { key: 'mz', name: 'Mezzanine', level: 2, elements: [['slab', 'MZ-1', 'Composite mezzanine slab'], ['beam', 'MB-2', 'Mezzanine beam, grid 2']] },
      { key: 'rf', name: 'Roof', level: 3, elements: [['roof', 'RS-1', 'Long-span roof sheeting'], ['beam', 'PR-3', 'Portal rafter 3']] },
    ],
  },
  {
    key: 'aha',
    site: 'antipolo',
    name: 'Villa Cluster A',
    code: 'AHA',
    description: 'Row of six two-storey townhouses on a cut terrace, retaining wall at the rear.',
    lng: 121.1751,
    lat: 14.5861,
    floors: [
      { key: 'gf', name: 'Ground Floor', level: 1, elements: [
        ['wall', 'RW-R', 'Rear retaining wall'],
        ['foundation', 'WF-1', 'Wall footing, unit 1'],
        ['slab', 'SOG-1', 'Ground slab'],
      ] },
      { key: '2f', name: 'Second Floor', level: 2, elements: [['slab', 'S-1-2F', 'Suspended slab'], ['roof', 'R-1', 'Roof framing']] },
    ],
  },
  {
    key: 'ppd',
    site: 'parkside',
    name: 'Parkside Deck',
    code: 'PPD',
    description: 'Five-level post-tensioned parking deck, 1996, repaired and membrane-coated in 2026.',
    lng: 121.0245,
    lat: 14.5548,
    floors: [
      { key: 'b1', name: 'Basement 1', level: -1, elements: [['slab', 'SOG-B1', 'Slab on grade'], ['wall', 'RW-B1', 'Retaining wall, north']] },
      { key: 'gf', name: 'Ground Deck', level: 1, elements: [['column', 'C-C4-GF', 'Deck column C4'], ['slab', 'PT-GF', 'PT deck slab, ground']] },
      { key: '2f', name: 'Deck 2', level: 2, elements: [['slab', 'PT-2F', 'PT deck slab, level 2'], ['beam', 'PB-4-2F', 'PT band beam, grid 4']] },
      { key: '3f', name: 'Deck 3', level: 3, elements: [['slab', 'PT-3F', 'PT deck slab, level 3'], ['column', 'C-C4-3F', 'Deck column C4, level 3']] },
      { key: 'rf', name: 'Roof Deck', level: 4, elements: [['roof', 'RD-1', 'Exposed roof deck'], ['other', 'EXP-J1', 'Expansion joint, grid 6']] },
    ],
  },
  {
    key: 'sja',
    site: 'sanjuan',
    name: 'Existing Car Park (annex base)',
    code: 'SJA',
    description: 'Existing two-level car park proposed as the base for the cancelled annex.',
    lng: 121.0356,
    lat: 14.602,
    floors: [
      { key: 'gf', name: 'Ground Level', level: 1, elements: [['column', 'C-B2-GF', 'Column B2'], ['slab', 'S-GF', 'Ground slab']] },
      { key: '2f', name: 'Upper Level', level: 2, elements: [['slab', 'S-2F', 'Upper deck slab'], ['beam', 'B-3-2F', 'Beam, grid 3']] },
    ],
  },
]

export const siteKeyId = (site: SiteKey) => `project:${site}`
export const buildingKeyId = (building: string) => `building:${building}`
export const floorKeyId = (building: string, floor: string) => `floor:${building}:${floor}`
export const elementKeyId = (identifier: string, building: string) => `element:${building}:${identifier}`

export const siteCreator = (site: SiteSpec) => actor(site.createdBy)
