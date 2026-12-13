import type { Role } from '@/app/types'
import type { NavIconName, NavPageId } from '@/app/lib/navigation'

export type SearchItemType =
  | 'page'
  | 'setting'
  | 'action'
  | 'project'
  | 'project-page'
  | 'report'
  | 'inspection'
  | 'building'
  | 'floor'
  | 'element'
  | 'maintenance'
  | 'hotspot'
  | 'hazard-layer'
  | 'user'

/** Record types the server can return. */
export const ENTITY_TYPES = [
  'project',
  'report',
  'inspection',
  'building',
  'floor',
  'element',
  'maintenance',
  'hotspot',
  'hazard-layer',
  'user',
] as const satisfies readonly SearchItemType[]
export type EntityType = (typeof ENTITY_TYPES)[number]

export type SearchIconName =
  | NavIconName
  | 'Plus'
  | 'Copy'
  | 'FileSpreadsheet'
  | 'Layers'
  | 'Building2'
  | 'Wrench'
  | 'LogOut'
  | 'Search'

/** Client-only effects. Never a server mutation (brief §4.4). */
export type SearchActionId = 'copy-link' | 'sign-out'

export interface SearchItem {
  /** `${type}:${id}`, the stable React key and recents key. */
  key: string
  type: SearchItemType
  id: string
  title: string
  /** Record code such as RPT-001, rendered in Geist Mono. */
  code?: string
  breadcrumb: string[]
  /** Static items only. */
  aliases?: string[]
  /** Facet values: status, risk level, element kind, layer type, location. */
  keywords?: string[]
  status?: string
  href?: string
  actionId?: SearchActionId
  projectId?: string
  /** Page id for pages and project pages, used by page facets. */
  pageId?: NavPageId
  updatedAt?: string
  icon: SearchIconName
}

export interface QueryFacet {
  /** The query word or phrase, normalised. */
  word: string
  types: SearchItemType[]
  states: string[]
  pages: NavPageId[]
}

export interface ParsedQuery {
  raw: string
  /** From a prefix chip. */
  scope: SearchItemType[] | null
  scopeLabel: string | null
  /** Name tokens (lower-case, NFKD, punctuation split). */
  terms: string[]
  /** True when every word was a facet word; facet words then double as terms. */
  allFacet: boolean
  facets: QueryFacet[]
  typeFacets: SearchItemType[]
  stateFacets: string[]
  pageFacets: NavPageId[]
  /** A record code such as `rpt-001`, or bare digits that may end one. */
  code: string | null
}

export interface SearchContext {
  role: Role
  projectId?: string | null
  isRecent: (key: string) => boolean
}

export type HighlightRange = [start: number, end: number]

export interface RankedItem {
  item: SearchItem
  score: number
}
