import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getApiSession } from '@/app/lib/dal'
import { createClient } from '@/app/lib/supabase/server'
import { enforceRateLimit } from '@/app/lib/rate-limit'
import { fallbackTerms, parseQuery, serverTerms } from '@/app/lib/search/parse'
import { ADMIN_ONLY_TYPES, ROLE_ENTITY_TYPES, rowToItem, type SearchRow } from '@/app/lib/search/entity-access'
import { searchWithoutRpc } from '@/app/lib/search/fallback-search'
import { ENTITY_TYPES, type EntityType, type SearchItem, type SearchItemType } from '@/app/lib/search/types'

/**
 * GET /api/search — record candidates for the global search palette.
 *
 * A Route Handler, not a Server Action: Next dispatches Server Actions one at
 * a time per client, so keystroke-driven queries would queue behind each
 * other, and a GET can be cancelled with an AbortSignal. It is a public HTTP
 * endpoint, so it repeats every check a server action makes.
 *
 * Never uses the service client for data: the cookie-session client keeps the
 * caller's RLS on every row. Query text is never stored.
 */

const SEARCH_TYPES = [
  'page', 'setting', 'action', 'project', 'project-page', 'report', 'inspection', 'building',
  'floor', 'element', 'maintenance', 'hotspot', 'hazard-layer', 'user',
] as const satisfies readonly SearchItemType[]

const splitCsv = (value: string) => value.split(',').map((part) => part.trim()).filter(Boolean)

const searchSchema = z.object({
  q: z.string().trim().min(1).max(100),
  scope: z.string().max(200).transform(splitCsv).pipe(z.array(z.enum(SEARCH_TYPES)).min(1).max(SEARCH_TYPES.length)).optional(),
  project: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(8).default(6),
})

const verifySchema = z.object({
  verify: z.string().max(400).transform(splitCsv).pipe(z.array(z.string().regex(/^[a-z-]+:[0-9a-f-]{36}$/i)).min(1).max(8)),
})

const HEADERS = { 'Cache-Control': 'private, no-store' }
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: HEADERS })

let warnedRpcMissing = false
function warnRpcMissing() {
  if (warnedRpcMissing) return
  warnedRpcMissing = true
  console.warn('[search] public.search_workspace is missing (migration 027 not applied); using plain table reads.')
}

const isEntityType =(type: string): type is EntityType => (ENTITY_TYPES as readonly string[]).includes(type)

export async function GET(request: NextRequest) {
  const session = await getApiSession()
  if (!session.ok) {
    return json({ error: session.status === 401 ? 'Sign in to search.' : 'This account is deactivated.' }, session.status)
  }

  try {
    await enforceRateLimit(`search:${session.userId}`, 120, 60)
  } catch (error) {
    const limited = error instanceof Error && error.message === 'RATE_LIMITED'
    return json({ error: limited ? 'Too many searches. Wait a moment and try again.' : 'Search is unavailable right now.' }, limited ? 429 : 503)
  }

  const params = Object.fromEntries(request.nextUrl.searchParams)
  if ('verify' in params) return verifyRecents(params, session.role)

  const parsedParams = searchSchema.safeParse(params)
  if (!parsedParams.success) return json({ error: 'Invalid search request.' }, 400)
  const { q, scope, project, limit } = parsedParams.data

  const allowed = ROLE_ENTITY_TYPES[session.role]
  const parsed = parseQuery(q, scope ?? null)
  const terms = serverTerms(parsed).slice(0, 8)

  // Types: the scope chip, then type words in a facet-only query; always
  // within what this role may see. Admin-only types are re-checked here.
  let types: EntityType[] = scope ? scope.filter(isEntityType) : [...allowed]
  if (parsed.allFacet && parsed.typeFacets.length > 0) {
    const facetTypes = parsed.typeFacets.filter(isEntityType)
    if (facetTypes.length > 0) types = types.filter((type) => facetTypes.includes(type))
  }
  types = types.filter((type) => allowed.includes(type))
  if (session.role !== 'admin') types = types.filter((type) => !ADMIN_ONLY_TYPES.includes(type))
  const states = parsed.allFacet ? parsed.stateFacets : []

  const hasQuery = terms.join('').length >= 2 || !!parsed.code || (parsed.allFacet && (states.length > 0 || parsed.typeFacets.length > 0))
  if (types.length === 0 || !hasQuery) return json({ items: [] })

  const supabase = await createClient()
  let rpcMissing = false
  const runSearch = async (pTerms: string[]): Promise<SearchRow[]> => {
    if (!rpcMissing) {
      const { data, error } = await supabase.rpc('search_workspace', {
        p_terms: pTerms,
        p_types: types,
        p_states: states.length > 0 ? states : null,
        p_project: project ?? null,
        p_limit: limit,
      })
      if (!error) return (data ?? []) as SearchRow[]
      // PGRST202: the database has no search_workspace (migration 027 not
      // applied). Search with plain table reads instead of failing.
      if (error.code !== 'PGRST202') throw new Error(error.message)
      rpcMissing = true
      warnRpcMissing()
    }
    return searchWithoutRpc(supabase, { terms: pTerms, types, states, limit })
  }

  let rows: SearchRow[]
  try {
    rows = await runSearch(terms)
    // Every term must match a row, so "antipolo map" finds nothing: retry once
    // without the page words, which the client turns into project pages.
    const retryTerms = rows.length === 0 ? fallbackTerms(terms) : null
    if (retryTerms) rows = await runSearch(retryTerms)
  } catch (error) {
    console.error('search_workspace failed:', error instanceof Error ? error.message : error)
    return json({ error: 'Search for records is unavailable right now.' }, 500)
  }

  const items = rows
    .map((row) => rowToItem(row, session.role))
    .filter((item): item is SearchItem => item !== null)

  if (items.length === 0 && process.env.NODE_ENV === 'development') {
    // Development only, to grow the alias table. Never logged in production.
    console.info('[search] no record matches for', JSON.stringify(q))
  }

  return json({ items })
}

/**
 * Recents check: which of these record keys can the caller still open?
 * Used to drop recents silently after a role change or a deletion.
 */
async function verifyRecents(params: Record<string, string>, role: keyof typeof ROLE_ENTITY_TYPES) {
  const parsed = verifySchema.safeParse(params)
  if (!parsed.success) return json({ error: 'Invalid verify request.' }, 400)

  const allowed = ROLE_ENTITY_TYPES[role]
  const byType = new Map<EntityType, string[]>()
  for (const key of parsed.data.verify) {
    const [type, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)]
    if (!isEntityType(type) || !allowed.includes(type)) continue
    byType.set(type, [...(byType.get(type) ?? []), id])
  }

  const tables: Partial<Record<EntityType, string>> = {
    project: 'projects', report: 'reports', inspection: 'inspections', building: 'buildings', floor: 'floors',
    element: 'structural_elements', maintenance: 'maintenance_priorities', hotspot: 'risk_hotspots',
    'hazard-layer': 'geospatial_zones', user: 'profiles',
  }
  const supabase = await createClient()
  const visible: string[] = []
  await Promise.all(
    [...byType].map(async ([type, ids]) => {
      const table = tables[type]
      if (!table) return
      const { data } = await supabase.from(table).select('id').in('id', ids)
      for (const row of (data ?? []) as { id: string }[]) visible.push(`${type}:${row.id}`)
    }),
  )
  return json({ visible })
}
