import { compactCode, normalize, tokenize } from './parse'
import type { ParsedQuery, QueryFacet, RankedItem, SearchContext, SearchItem, SearchItemType } from './types'

/**
 * Deterministic client-side ranking (brief §6.2). Adapted from the reference
 * scoring sketch in the Cloudflare research; tune the weights here.
 */
export const W = { code: 14, title: 10, alias: 8, keyword: 6, typeLabel: 6, breadcrumb: 4 } as const
export const M = { exact: 1.2, wordPrefix: 1.0, substring: 0.6, fuzzy: 0.3 } as const

/** Fixed group order (brief §4.3). Hidden when empty. */
export const GROUPS = [
  { id: 'projects', label: 'Projects', types: ['project'] },
  { id: 'project-pages', label: 'Pages for project', types: ['project-page'] },
  { id: 'reports', label: 'Reports', types: ['report'] },
  { id: 'inspections', label: 'Inspections', types: ['inspection'] },
  { id: 'buildings', label: 'Buildings and elements', types: ['building', 'floor', 'element'] },
  { id: 'maintenance', label: 'Maintenance', types: ['maintenance'] },
  { id: 'hotspots', label: 'Hotspots', types: ['hotspot'] },
  { id: 'pages', label: 'Pages', types: ['page'] },
  { id: 'settings', label: 'Settings', types: ['setting'] },
  { id: 'hazard-layers', label: 'Hazard layers', types: ['hazard-layer'] },
  { id: 'users', label: 'Users', types: ['user'] },
  { id: 'actions', label: 'Actions', types: ['action'] },
] as const satisfies readonly { id: string; label: string; types: readonly SearchItemType[] }[]

export type GroupId = (typeof GROUPS)[number]['id'] | 'best'

const TYPE_ORDER: SearchItemType[] = GROUPS.flatMap((group) => [...group.types])
const typeOrder = (type: SearchItemType) => {
  const index = TYPE_ORDER.indexOf(type)
  return index === -1 ? TYPE_ORDER.length : index
}

/** True when `a` and `b` differ by at most one insertion, deletion, substitution or adjacent swap. */
export function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true
  const la = a.length
  const lb = b.length
  if (Math.abs(la - lb) > 1) return false
  let i = 0
  while (i < la && i < lb && a[i] === b[i]) i++
  if (la === lb) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true // substitution
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2) // swap
  }
  return la > lb ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1)
}

interface PreparedField {
  text: string
  words: string[]
}

const prepareCache = new Map<string, PreparedField>()
function prepare(field: string): PreparedField {
  let prepared = prepareCache.get(field)
  if (!prepared) {
    prepared = { text: normalize(field), words: tokenize(field) }
    if (prepareCache.size > 5000) prepareCache.clear()
    prepareCache.set(field, prepared)
  }
  return prepared
}

/** How well one query term matches one field: 0 or a strength from M. */
export function match(term: string, field: string | undefined | null): number {
  if (!field || !term) return 0
  const { text, words } = prepare(field)
  if (text === term) return M.exact
  if (text.startsWith(term) || words.some((word) => word.startsWith(term))) return M.wordPrefix
  if (text.includes(term)) return M.substring
  // Typo tolerance: one edit, for terms of 4+ characters (AC-8).
  if (term.length >= 4 && words.some((word) => word.length >= 4 && (withinOneEdit(term, word) || withinOneEdit(term, word.slice(0, term.length))))) {
    return M.fuzzy
  }
  return 0
}

/** Record codes compare without punctuation; a trailing match ("0142") counts as a word prefix. */
export function matchCode(term: string, code: string | undefined): number {
  if (!code || !term) return 0
  const t = compactCode(term)
  const c = compactCode(code)
  if (!t) return 0
  if (c === t) return M.exact
  if (c.endsWith(t)) return M.wordPrefix
  if (c.includes(t)) return M.substring
  return 0
}

function termScore(term: string, item: SearchItem): number {
  let best = Math.max(W.code * matchCode(term, item.code), W.title * match(term, item.title))
  for (const alias of item.aliases ?? []) best = Math.max(best, W.alias * match(term, alias))
  for (const keyword of item.keywords ?? []) best = Math.max(best, W.keyword * match(term, keyword))
  for (const crumb of item.breadcrumb) best = Math.max(best, W.breadcrumb * match(term, crumb))
  return best
}

function isTypeFacet(facet: QueryFacet): boolean {
  return facet.types.length > 0 || facet.pages.length > 0
}

/** The item is the type a type word or page word names. */
export function typeMatches(item: SearchItem, facet: QueryFacet): boolean {
  if (facet.types.includes(item.type)) return true
  return !!item.pageId && (item.type === 'page' || item.type === 'project-page') && facet.pages.includes(item.pageId)
}

/** The item's status or risk level is one a state word names. */
export function stateMatches(item: SearchItem, facet: QueryFacet): boolean {
  if (facet.states.length === 0) return false
  if (item.status && facet.states.includes(item.status)) return true
  return (item.keywords ?? []).some((keyword) => facet.states.includes(keyword))
}

function facetHitScore(item: SearchItem, facet: QueryFacet): number {
  if (typeMatches(item, facet)) return W.typeLabel
  if (stateMatches(item, facet)) return W.keyword
  return 0
}

function facetTextScore(item: SearchItem, facet: QueryFacet): number {
  return facet.word.split(' ').reduce((sum, word) => sum + termScore(word, item), 0)
}

/** A facet word lands when the item is that type or state, or when its text contains the word ("New project"). */
function facetScore(item: SearchItem, facet: QueryFacet): number {
  return Math.max(facetHitScore(item, facet), facetTextScore(item, facet))
}

export function score(item: SearchItem, q: ParsedQuery, ctx: SearchContext): number {
  if (q.scope && !q.scope.includes(item.type)) return 0

  let total = 0
  let matched = 0
  let tokens = 0

  if (q.allFacet) {
    // Each facet word counts once: as text ("reports" → the Reports page) or as a facet.
    for (const facet of q.facets) {
      const text = facetTextScore(item, facet)
      const facetHit = facetHitScore(item, facet)
      total += text + facetHit
      if (text > 0 || facetHit > 0) matched++
      tokens++
    }
  } else {
    for (const term of q.terms) {
      const best = termScore(term, item)
      total += best
      if (best > 0) matched++
      tokens++
    }
    for (const facet of q.facets) {
      const hit = facetScore(item, facet)
      total += hit
      if (hit > 0) matched++
      tokens++
    }
  }

  if (tokens > 0 && matched === 0) return 0
  if (tokens > 0 && matched === tokens) {
    total *= 1.5 // every word landed somewhere
  } else if (q.facets.some(isTypeFacet) && !q.facets.some((facet) => isTypeFacet(facet) && typeMatches(item, facet))) {
    total *= 0.5
  }

  total += 3 * Number(ctx.isRecent(item.key))
  total += 2 * Number(!!ctx.projectId && item.projectId === ctx.projectId)
  total -= 2 * Number(item.status === 'archived' || item.status === 'cancelled')
  // Items that matched stay in the list, below everything else.
  return Math.max(total, 0.1)
}

function compareRanked(a: RankedItem, b: RankedItem): number {
  return (
    b.score - a.score ||
    typeOrder(a.item.type) - typeOrder(b.item.type) ||
    (b.item.updatedAt ?? '').localeCompare(a.item.updatedAt ?? '') ||
    a.item.title.localeCompare(b.item.title)
  )
}

export function rankItems(items: readonly SearchItem[], q: ParsedQuery, ctx: SearchContext): RankedItem[] {
  const ranked: RankedItem[] = []
  const seen = new Set<string>()
  for (const item of items) {
    if (seen.has(item.key)) continue
    seen.add(item.key)
    const value = score(item, q, ctx)
    if (value > 0) ranked.push({ item, score: value })
  }
  return ranked.sort(compareRanked)
}

export interface ResultGroup {
  id: GroupId
  label: string
  items: SearchItem[]
  /** Matches in the group before the per-group cap. */
  total: number
}

export const PER_GROUP = 5
export const MAX_ROWS = 40
/** "Best match" only when the leader clearly wins. */
export const BEST_MATCH_RATIO = 1.3

export function groupResults(ranked: readonly RankedItem[], options: { projectPagesLabel?: string } = {}): ResultGroup[] {
  const groups: ResultGroup[] = []
  let rest = ranked
  if (ranked.length >= 2 && ranked[0].score >= BEST_MATCH_RATIO * ranked[1].score) {
    groups.push({ id: 'best', label: 'Best match', items: [ranked[0].item], total: 1 })
    rest = ranked.slice(1)
  }
  let rows = groups.length
  for (const group of GROUPS) {
    const types: readonly SearchItemType[] = group.types
    const members = rest.filter((entry) => types.includes(entry.item.type))
    if (members.length === 0) continue
    const room = Math.max(0, Math.min(PER_GROUP, MAX_ROWS - rows))
    if (room === 0) break
    const items = members.slice(0, room).map((entry) => entry.item)
    rows += items.length
    groups.push({
      id: group.id,
      label: group.id === 'project-pages' && options.projectPagesLabel ? options.projectPagesLabel : group.label,
      items,
      total: members.length,
    })
  }
  return groups
}
