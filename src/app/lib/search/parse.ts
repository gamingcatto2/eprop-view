import type { NavPageId } from '@/app/lib/navigation'
import { PAGE_ALIAS_WORDS, PAGE_WORDS, SCOPE_PREFIXES, STATE_WORDS, TYPE_WORDS } from '@/app/lib/search-aliases'
import type { ParsedQuery, QueryFacet, SearchItemType } from './types'

/** Lower-case, Unicode NFKD, combining marks removed. */
export function normalize(text: string): string {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
}

/** Normalises and splits on whitespace and punctuation. */
export function tokenize(text: string): string[] {
  return normalize(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean)
}

/**
 * Record codes. Report IDs are generated as `RPT-` plus a zero-padded
 * sequence (`RPT-001`), the demo seed uses `RPT-2026-DEMO-01`, and restored
 * backups use `RPT-R-<uuid>`. Three or more bare digits may be the end of one.
 */
const CODE_PATTERN = /^rpt[-\s]?[a-z0-9][a-z0-9-]*$/i
const BARE_DIGITS = /^\d{3,}$/

export function detectCode(text: string): string | null {
  const value = normalize(text.trim())
  if (CODE_PATTERN.test(value)) return value.replace(/\s+/g, '-')
  if (BARE_DIGITS.test(value)) return value
  return null
}

/** Strips alphanumerics-only for code comparison: `RPT-2026-0142` → `rpt20260142`. */
export function compactCode(text: string): string {
  return normalize(text).replace(/[^\p{L}\p{N}]+/gu, '')
}

export interface ScopePrefixMatch {
  scope: SearchItemType[]
  label: string
  rest: string
}

/** Recognises a leading scope prefix such as `r:` or `>`. */
export function detectScopePrefix(input: string): ScopePrefixMatch | null {
  const trimmed = input.trimStart()
  const lower = trimmed.toLowerCase()
  for (const entry of SCOPE_PREFIXES) {
    if (lower.startsWith(entry.prefix)) {
      return { scope: entry.scope, label: entry.label, rest: trimmed.slice(entry.prefix.length).trimStart() }
    }
  }
  return null
}

interface FacetTables {
  types: Record<string, SearchItemType[]>
  states: Record<string, string[]>
  pages: Record<string, NavPageId[]>
}

const TABLES: FacetTables = { types: TYPE_WORDS, states: STATE_WORDS, pages: PAGE_WORDS }

/** Facet phrases keyed by their normalised token string ("follow-up" → "follow up"). */
const FACET_PHRASES: Map<string, Omit<QueryFacet, 'word'>> = (() => {
  const map = new Map<string, Omit<QueryFacet, 'word'>>()
  const entry = (key: string) => {
    const phrase = tokenize(key).join(' ')
    let found = map.get(phrase)
    if (!found) {
      found = { types: [], states: [], pages: [] }
      map.set(phrase, found)
    }
    return found
  }
  for (const [key, values] of Object.entries(TABLES.types)) entry(key).types.push(...values)
  for (const [key, values] of Object.entries(TABLES.states)) entry(key).states.push(...values)
  for (const [key, values] of Object.entries(TABLES.pages)) entry(key).pages.push(...values)
  return map
})()

const MAX_PHRASE_WORDS = Math.max(...[...FACET_PHRASES.keys()].map((key) => key.split(' ').length))

const unique = <T,>(values: T[]): T[] => [...new Set(values)]

/**
 * Parses a query (brief §6.1). `scope` comes from the chip; prefixes in the
 * text are detected separately by `detectScopePrefix` so the UI can turn
 * them into a chip.
 */
export function parseQuery(raw: string, scope: SearchItemType[] | null = null, scopeLabel: string | null = null): ParsedQuery {
  const code = detectCode(raw)
  const base: ParsedQuery = {
    raw,
    scope,
    scopeLabel,
    terms: [],
    allFacet: false,
    facets: [],
    typeFacets: [],
    stateFacets: [],
    pageFacets: [],
    code,
  }

  // A record code is looked up whole; splitting "RPT-001" would lose it.
  if (code && !BARE_DIGITS.test(code)) return { ...base, terms: [code] }

  const tokens = tokenize(raw)
  const terms: string[] = []
  const facets: QueryFacet[] = []
  for (let i = 0; i < tokens.length; ) {
    let consumed = 0
    // Multi-word facets ("in review", "hazard map") before single words.
    for (let size = Math.min(MAX_PHRASE_WORDS, tokens.length - i); size >= 1; size--) {
      const phrase = tokens.slice(i, i + size).join(' ')
      const facet = FACET_PHRASES.get(phrase)
      if (facet) {
        facets.push({ word: phrase, types: [...facet.types], states: [...facet.states], pages: [...facet.pages] })
        consumed = size
        break
      }
    }
    if (consumed === 0) {
      terms.push(tokens[i])
      consumed = 1
    }
    i += consumed
  }

  const allFacet = terms.length === 0 && facets.length > 0
  return {
    ...base,
    // When every word is a facet ("reports"), the words also act as name
    // terms so the Reports page itself still matches.
    terms: allFacet ? facets.flatMap((facet) => facet.word.split(' ')) : terms,
    allFacet,
    facets,
    typeFacets: unique(facets.flatMap((facet) => facet.types)),
    stateFacets: unique(facets.flatMap((facet) => facet.states)),
    pageFacets: unique(facets.flatMap((facet) => facet.pages)),
  }
}

/** Terms sent to the server: real name terms only, never facet words. */
export function serverTerms(parsed: ParsedQuery): string[] {
  return parsed.allFacet ? [] : parsed.terms
}

/**
 * Terms for a second record search when every term together matched
 * nothing: the query without its page words ("antipolo map" → "antipolo").
 * Null when there is nothing to drop or nothing would be left.
 */
export function fallbackTerms(terms: readonly string[]): string[] | null {
  if (terms.length < 2) return null
  const kept = terms.filter((term) => !PAGE_ALIAS_WORDS.has(term))
  if (kept.length === 0 || kept.length === terms.length || kept.join('').length < 2) return null
  return kept
}

/**
 * Whether the query is worth a server call: 2+ name characters, a record
 * code, or a facet-only query such as "critical inspections".
 */
export function shouldQueryServer(parsed: ParsedQuery): boolean {
  if (parsed.scope && parsed.scope.every((type) => type === 'page' || type === 'setting' || type === 'action')) return false
  if (parsed.code) return true
  const nameChars = serverTerms(parsed).join('').length
  if (nameChars >= 2) return true
  return parsed.allFacet && (parsed.typeFacets.length > 0 || parsed.stateFacets.length > 0)
}
