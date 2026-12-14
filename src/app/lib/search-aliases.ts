import type { NavPageId } from '@/app/lib/navigation'
import type { SearchItemType } from '@/app/lib/search/types'

/**
 * Alias and facet-word tables for the global search (brief §4.6).
 *
 * Aliases keep renamed features and everyday vocabulary searchable. Extend
 * them from real zero-result queries; never remove an old name that users
 * may still type.
 */

/** Extra words that find each workspace page. */
export const PAGE_ALIASES: Record<NavPageId, string[]> = {
  dashboard: ['overview', 'home', 'kpi', 'summary', 'map', 'hotspots', 'maintenance'],
  projects: ['sites', 'site directory', 'properties', 'project list'],
  environmental: [
    'hazard map', 'geohazard', 'environmental', 'env', 'risk map', 'fault', 'flood',
    'liquefaction', 'erosion', 'landslide', 'noah', 'hazard',
  ],
  reports: [
    'report', 'rpt', 'review', 'sign', 'recommendations', 'cost estimate', 'limitations',
    'share link', 'print', 'pdf',
  ],
  document: [
    'inspections', 'insp', 'evidence', 'photos', 'pictures', 'upload', 'asset feed', 'comments',
    'document', 'vault',
  ],
  ar: [
    'ar', 'live scan', 'scan', 'scanning', 'camera', 'markers', 'qr target', 'printed reference',
    'markerless', 'augmented reality',
  ],
  annotate: ['annotation', 'label', 'labelling', 'labeling', 'polygon', 'box', 'ruler', 'dataset', 'queue'],
  profile: ['account', 'me', 'my account', 'preferences', 'keyboard shortcuts'],
  settings: ['admin', 'configuration', 'preferences'],
}

/**
 * Single words that point at a page ("map", "photos", "scan"). The record
 * search retries without them when the full query matches nothing, so
 * "antipolo map" still finds the Antipolo project.
 */
export const PAGE_ALIAS_WORDS: ReadonlySet<string> = new Set(
  Object.values(PAGE_ALIASES)
    .flat()
    .flatMap((alias) => alias.toLowerCase().split(/[^\p{L}\p{N}]+/u))
    .filter(Boolean),
)

export type SettingsSectionId =
  | 'users'
  | 'buildings'
  | 'geohazard'
  | 'audit'
  | 'health'
  | 'config'
  | 'demo'
  | 'ai-models'
  | 'storage'
  | 'backup'

export interface SettingsSection {
  id: SettingsSectionId
  /** The label the page shows today. */
  label: string
  href: string
  aliases: string[]
}

/**
 * Admin settings sections. Labels follow the live UI; the names used in the
 * documentation set are kept as aliases. Storage lifecycle lives on
 * Documents and Backup & restore on Reports, so those entries link there.
 */
export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  { id: 'users', label: 'User directory', href: '/settings?tab=users', aliases: ['users', 'accounts', 'roles', 'team', 'deactivate', 'add user', 'invite'] },
  { id: 'buildings', label: 'Buildings', href: '/settings?tab=buildings', aliases: ['master data', 'buildings', 'floors', 'elements', 'structural elements', 'csv import'] },
  { id: 'geohazard', label: 'Geohazard layers', href: '/settings?tab=geohazard', aliases: ['shapefile', 'geojson', 'kml', 'import layer', 'hazard layers', 'layers'] },
  { id: 'audit', label: 'Audit log', href: '/settings?tab=audit', aliases: ['history', 'who did', 'activity', 'audit trail'] },
  { id: 'health', label: 'System health', href: '/settings?tab=health', aliases: ['verify deepseek', 'deepseek', 'verify gemini', 'gemini', 'status', 'health check', 'diagnostics'] },
  { id: 'config', label: 'Thresholds', href: '/settings?tab=config', aliases: ['configuration', 'thresholds', 'cost table', 'rules', 'aci', 'risk bands'] },
  { id: 'demo', label: 'Sample data', href: '/settings?tab=demo', aliases: ['seed', 'sample data', 'demo data', 'test accounts', 'reset'] },
  { id: 'ai-models', label: 'AI models', href: '/settings?tab=overview&focus=ai-models', aliases: ['registry', 'model registry', 'detector', 'onnx', 'model', 'models'] },
  { id: 'storage', label: 'Storage lifecycle', href: '/document?tab=storage', aliases: ['storage', 'orphans', 'lifecycle', 'retention'] },
  { id: 'backup', label: 'Backup & restore', href: '/reports?tab=backup&focus=backup-restore', aliases: ['backup', 'export json', 'import', 'restore'] },
]

/**
 * Type words: query words that name a result type rather than a record.
 * They rank matching types up ("marikina reports") instead of filtering.
 */
export const TYPE_WORDS: Record<string, SearchItemType[]> = {
  project: ['project'], projects: ['project'], site: ['project'], sites: ['project'],
  property: ['project'], properties: ['project'],
  building: ['building'], buildings: ['building'],
  floor: ['floor'], floors: ['floor'],
  element: ['element'], elements: ['element'],
  inspection: ['inspection'], inspections: ['inspection'], insp: ['inspection'],
  report: ['report'], reports: ['report'], rpt: ['report'],
  task: ['maintenance'], tasks: ['maintenance'], maintenance: ['maintenance'],
  hotspot: ['hotspot'], hotspots: ['hotspot'],
  layer: ['hazard-layer'], layers: ['hazard-layer'], 'hazard layer': ['hazard-layer'], 'hazard layers': ['hazard-layer'],
  user: ['user'], users: ['user'],
}

/**
 * State words: the EPROP status vocabulary (EPROP-03 §9), mapped to the values
 * stored in the database. A record matches when its status or risk level is
 * one of the values.
 */
export const STATE_WORDS: Record<string, string[]> = {
  critical: ['critical'],
  high: ['high'],
  moderate: ['moderate'],
  low: ['low'],
  open: ['open'],
  'in review': ['in_review'],
  'in progress': ['in_progress'],
  pending: ['pending'],
  completed: ['completed'],
  complete: ['completed'],
  'on hold': ['on_hold'],
  deferred: ['deferred'],
  archived: ['archived'],
  'follow up': ['requires_followup'],
  followup: ['requires_followup'],
  cancelled: ['cancelled'],
  canceled: ['cancelled'],
}

/**
 * Page words: words that point at a workspace page. Combined with a project
 * name they produce the "Pages for <project>" rows. This is a curated subset
 * of PAGE_ALIASES: generic words such as "map", "box" or "print" stay name
 * terms so they can still match record names.
 */
export const PAGE_WORDS: Record<string, NavPageId[]> = {
  dashboard: ['dashboard'], overview: ['dashboard'],
  hazard: ['environmental'], hazards: ['environmental'], 'hazard map': ['environmental'],
  geohazard: ['environmental'], environmental: ['environmental'], 'environmental view': ['environmental'],
  'risk map': ['environmental'], fault: ['environmental'], flood: ['environmental'],
  liquefaction: ['environmental'], erosion: ['environmental'], landslide: ['environmental'], noah: ['environmental'],
  reports: ['reports'], report: ['reports'],
  documents: ['document'], document: ['document'], evidence: ['document'], photos: ['document'],
  inspections: ['document'],
  projects: ['projects'],
}

/** Scope prefixes (brief §4.5). Longest prefixes first. */
export const SCOPE_PREFIXES: readonly { prefix: string; scope: SearchItemType[]; label: string }[] = [
  { prefix: 'inspection:', scope: ['inspection'], label: 'Inspections' },
  { prefix: 'building:', scope: ['building', 'floor', 'element'], label: 'Buildings' },
  { prefix: 'project:', scope: ['project'], label: 'Projects' },
  { prefix: 'report:', scope: ['report'], label: 'Reports' },
  { prefix: 'task:', scope: ['maintenance'], label: 'Maintenance' },
  { prefix: 'go:', scope: ['page', 'setting'], label: 'Pages' },
  { prefix: 'p:', scope: ['project'], label: 'Projects' },
  { prefix: 'r:', scope: ['report'], label: 'Reports' },
  { prefix: 'i:', scope: ['inspection'], label: 'Inspections' },
  { prefix: 'b:', scope: ['building', 'floor', 'element'], label: 'Buildings' },
  { prefix: 'm:', scope: ['maintenance'], label: 'Maintenance' },
  { prefix: '>', scope: ['action'], label: 'Actions' },
]

/** One line per prefix for the Search tips in the empty state. */
export const SEARCH_TIPS: readonly { prefix: string; text: string }[] = [
  { prefix: 'p:', text: 'Projects only' },
  { prefix: 'r:', text: 'Reports only, or type a report ID such as RPT-001' },
  { prefix: 'i:', text: 'Inspections only' },
  { prefix: 'b:', text: 'Buildings, floors and elements' },
  { prefix: 'm:', text: 'Maintenance tasks' },
  { prefix: 'go:', text: 'Pages and settings' },
  { prefix: '>', text: 'Actions, such as New project' },
]
