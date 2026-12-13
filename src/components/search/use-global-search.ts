'use client'

import { useEffect, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { shouldQueryServer } from '@/app/lib/search/parse'
import type { ParsedQuery, SearchItem } from '@/app/lib/search/types'

/**
 * Lives beside the dialog, not in lib/queries.ts: queries.ts is in every
 * page's bundle, and this hook pulls in the parser and alias tables, which
 * should load only with the palette.
 */

/** The value after it has stopped changing for `delayMs`. */
export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs)
    return () => window.clearTimeout(timer)
  }, [value, delayMs])
  return debounced
}

export class SearchRequestError extends Error {
  constructor(readonly status: number) {
    super(`Search failed (${status})`)
  }
}

async function fetchSearch(parsed: ParsedQuery, projectId: string | null, signal: AbortSignal): Promise<SearchItem[]> {
  const params = new URLSearchParams({ q: parsed.raw.trim().slice(0, 100) })
  if (parsed.scope) params.set('scope', parsed.scope.join(','))
  if (projectId) params.set('project', projectId)
  const response = await fetch(`/api/search?${params}`, { signal, credentials: 'same-origin', cache: 'no-store' })
  if (!response.ok) throw new SearchRequestError(response.status)
  const body = (await response.json()) as { items?: SearchItem[] }
  return body.items ?? []
}

/**
 * Record results for the global search: 150 ms debounce, cancelled when a
 * newer query starts (AbortSignal), previous results kept while typing.
 * A slow earlier response can never replace a newer one: TanStack Query only
 * renders the result for the current key. `parsed` must be memoised.
 */
export function useGlobalSearch(parsed: ParsedQuery, projectId: string | null) {
  const debounced = useDebouncedValue(parsed, 150)
  const enabled = shouldQueryServer(debounced)
  const query = useQuery({
    queryKey: ['global-search', debounced.raw.trim().toLowerCase(), debounced.scope, projectId],
    queryFn: ({ signal }) => fetchSearch(debounced, projectId, signal),
    enabled,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    retry: false,
  })
  return { ...query, enabled, pending: enabled && (debounced !== parsed || query.isFetching) }
}
