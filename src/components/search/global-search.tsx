'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type RefObject } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'
import { Dialog } from '@base-ui/react/dialog'
import { Autocomplete } from '@base-ui/react/autocomplete'
import { Search, X } from 'lucide-react'
import type { Profile } from '@/app/types'
import { useProjects } from '@/app/lib/queries'
import { useGlobalSearch } from './use-global-search'
import { signOutClient } from '@/app/lib/client-sign-out'
import { openablePagesForRole } from '@/app/lib/navigation'
import { SEARCH_TIPS } from '@/app/lib/search-aliases'
import { detectScopePrefix, parseQuery, serverTerms } from '@/app/lib/search/parse'
import { groupResults, rankItems, type ResultGroup } from '@/app/lib/search/rank'
import { highlightItem } from '@/app/lib/search/highlight'
import { buildStaticIndex, projectPageItems, type ProjectRef } from '@/app/lib/search/static-index'
import { projectItems } from '@/app/lib/search/entity-access'
import { pushRecent, readRecents, recentToItem, removeRecents, toRecent, type RecentItem } from '@/app/lib/search/recents'
import type { SearchActionId, SearchItem, SearchItemType } from '@/app/lib/search/types'
import { InlineMessage } from '@/components/structural/ui'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { SearchResultRow, type ResultRowContent } from './search-result-row'
import { isMacPlatform } from './use-search-shortcuts'

type Row =
  | { kind: 'item'; key: string; label: string; item: SearchItem }
  | { kind: 'tip'; key: string; label: string; prefix: string; text: string }
  | { kind: 'link'; key: string; label: string; href: string; hint?: string }

interface RowGroup {
  value: string
  label: string
  items: Row[]
}

const STATIC_GROUP_IDS = new Set(['pages', 'settings', 'actions'])
const ERROR_TEXT = 'Search for records is unavailable right now. Pages and actions still work.'
const PARTIAL_ERROR_TEXT = 'Reports, inspections and other records can’t be searched right now. Projects and pages still work.'

interface Chip {
  scope: SearchItemType[]
  label: string
}

export function GlobalSearch({
  open,
  onOpenChange,
  openerRef,
  profile,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  openerRef: RefObject<HTMLElement | null>
  profile: Profile
}) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const queryClient = useQueryClient()
  const role = profile.role
  const inputRef = useRef<HTMLInputElement>(null)
  const highlightedRef = useRef<Row | undefined>(undefined)

  const [input, setInput] = useState('')
  const [chip, setChip] = useState<Chip | null>(null)
  const [recents, setRecents] = useState<RecentItem[]>([])
  const [notice, setNotice] = useState('')
  const [mac, setMac] = useState(false)

  const projectId = searchParams.get('project')
  const { data: projects } = useProjects()
  const currentProject: ProjectRef | null = useMemo(() => {
    const found = projectId ? projects?.find((project) => project.id === projectId) : undefined
    return found ? { id: found.id, name: found.name, location: found.location } : null
  }, [projects, projectId])

  // Fresh state each time the palette opens; drop recents the user can no longer open.
  useEffect(() => {
    if (!open) return
    setInput('')
    setChip(null)
    setNotice('')
    setMac(isMacPlatform())
    const stored = readRecents(window.localStorage, profile.id)
    setRecents(stored)
    void pruneRecents(stored, role, profile.id).then((kept) => kept && setRecents(kept))
  }, [open, profile.id, role])

  const parsed = useMemo(() => parseQuery(input, chip?.scope ?? null, chip?.label ?? null), [input, chip])
  const hasText = input.trim().length > 0
  const search = useGlobalSearch(parsed, projectId)
  const records: SearchItem[] = useMemo(() => (hasText ? search.data ?? [] : []), [hasText, search.data])

  const staticIndex = useMemo(() => buildStaticIndex(role, currentProject), [role, currentProject])
  // Projects already loaded in the browser: found as you type, with no round
  // trip, and still found when record search is down.
  const localProjects = useMemo(() => projectItems(role, projects ?? []), [role, projects])
  const recentKeys = useMemo(() => new Set(recents.map((recent) => recent.key)), [recents])
  const context = useMemo(
    () => ({ role, projectId, isRecent: (key: string) => recentKeys.has(key) }),
    [role, projectId, recentKeys],
  )

  // Ranked results, grouped in the fixed order.
  const resultGroups: ResultGroup[] = useMemo(() => {
    if (!hasText && !chip) return []
    // Server rows come first so they win the de-duplication in rankItems.
    const candidates = [...records, ...localProjects]
    const topProjects = rankItems(candidates.filter((item) => item.type === 'project'), parsed, context)
      .slice(0, 2)
      .map(({ item }) => ({ id: item.id, name: item.title, location: item.breadcrumb[0] ?? null }))
    const synthesized = topProjects.flatMap((project) => projectPageItems(role, project))
    const ranked = rankItems([...candidates, ...synthesized, ...staticIndex], parsed, context)
    return groupResults(ranked, {
      projectPagesLabel: topProjects.length === 1 ? `Pages for ${topProjects[0].name}` : undefined,
    })
  }, [hasText, chip, records, localProjects, parsed, context, role, staticIndex])

  const highlightTerms = useMemo(
    () => [...new Set([...parsed.terms, ...parsed.facets.flatMap((facet) => facet.word.split(' '))])],
    [parsed],
  )

  const nameQuery = serverTerms(parsed).join(' ') || input.trim()
  const handoff: Row = useMemo(() => {
    const toDocuments = openablePagesForRole(role).some((page) => page.id === 'document')
    const label = `Search ${toDocuments ? 'Documents' : 'Reports'} for ‘${input.trim()}’`
    const href = `${toDocuments ? '/document' : '/reports'}?q=${encodeURIComponent(input.trim().slice(0, 200))}`
    return { kind: 'link', key: 'handoff', label, href, hint: 'Open the filter bar with this text applied' }
  }, [role, input])

  const tipRows: Row[] = useMemo(
    () =>
      SEARCH_TIPS.map((tip) => ({
        kind: 'tip' as const,
        key: `tip:${tip.prefix}`,
        label: tip.prefix,
        prefix: tip.prefix,
        text: tip.text,
      })),
    [],
  )

  const loadingRecords = hasText && search.pending && records.length === 0 && !search.isError
  const noResults = hasText && !search.pending && resultGroups.length === 0

  const groups: RowGroup[] = useMemo(() => {
    const itemRow = (item: SearchItem): Row => ({ kind: 'item', key: item.key, label: item.title, item })
    if (!hasText && !chip) {
      const empty: RowGroup[] = []
      if (recents.length > 0) empty.push({ value: 'recent', label: 'Recent', items: recents.map((recent) => itemRow(recentToItem(recent))) })
      if (currentProject) {
        empty.push({
          value: 'current-project',
          label: `Current project: ${currentProject.name}`,
          items: projectPageItems(role, currentProject).map(itemRow),
        })
      }
      empty.push({ value: 'tips', label: 'Search tips', items: tipRows })
      return empty
    }
    if (noResults) {
      return [
        { value: 'handoff', label: 'Next step', items: [handoff] },
        { value: 'tips', label: 'Search tips', items: tipRows },
      ]
    }
    return resultGroups.map((group) => {
      const rows: Row[] = group.items.map(itemRow)
      const listPage = group.id === 'reports' ? '/reports' : group.id === 'inspections' ? '/document' : null
      if (listPage && group.total > group.items.length && nameQuery) {
        rows.push({
          kind: 'link',
          key: `more:${group.id}`,
          label: `See all ${group.label.toLowerCase()} for ‘${nameQuery}’`,
          href: `${listPage}?q=${encodeURIComponent(nameQuery)}`,
        })
      }
      return { value: group.id, label: group.label, items: rows }
    })
  }, [hasText, chip, recents, currentProject, role, tipRows, noResults, handoff, resultGroups, nameQuery])

  const rowCount = groups.reduce((sum, group) => sum + group.items.filter((row) => row.kind !== 'tip').length, 0)

  // Polite, debounced announcements so the count does not chatter per key.
  const [announcement, setAnnouncement] = useState('')
  useEffect(() => {
    const text = notice
      ? notice
      : !hasText
        ? ''
        : search.pending && records.length === 0
          ? 'Searching…'
          : noResults
            ? 'No results'
            : `${rowCount} ${rowCount === 1 ? 'result' : 'results'}`
    const timer = window.setTimeout(() => setAnnouncement(text), notice ? 0 : 450)
    return () => window.clearTimeout(timer)
  }, [notice, hasText, search.pending, records.length, noResults, rowCount])

  const close = useCallback(() => onOpenChange(false), [onOpenChange])

  const remember = (item: SearchItem) => {
    const recent = toRecent(item)
    if (recent) setRecents(pushRecent(window.localStorage, profile.id, recent))
  }

  const runAction = async (actionId: SearchActionId) => {
    if (actionId === 'copy-link') {
      try {
        await navigator.clipboard.writeText(window.location.href)
        setNotice('Copied')
      } catch {
        setNotice('Copy failed. Select the address bar and copy the link.')
      }
      return
    }
    if (actionId === 'sign-out') {
      close()
      await signOutClient(queryClient)
    }
  }

  const applyScope = (prefix: string) => {
    const match = detectScopePrefix(prefix)
    if (match) {
      setChip({ scope: match.scope, label: match.label })
      setInput('')
      inputRef.current?.focus()
    }
  }

  const hrefOf = (row: Row) => (row.kind === 'item' ? row.item.href : row.kind === 'link' ? row.href : undefined)

  const openInNewTab = (row: Row) => {
    const href = hrefOf(row)
    if (!href) return
    if (row.kind === 'item') remember(row.item)
    window.open(href, '_blank', 'noopener,noreferrer')
  }

  const onRowClick = (row: Row, event: MouseEvent<HTMLElement>) => {
    if (row.kind === 'tip') {
      event.preventDefault()
      applyScope(row.prefix)
      return
    }
    if (row.kind === 'item' && row.item.actionId) {
      event.preventDefault()
      void runAction(row.item.actionId)
      return
    }
    const href = hrefOf(row)
    if (!href) return
    // Ctrl/⌘/Shift-click: let the browser open the real link in a new tab or window.
    if (event.ctrlKey || event.metaKey || event.shiftKey) {
      if (row.kind === 'item') remember(row.item)
      return
    }
    event.preventDefault()
    if (row.kind === 'item') remember(row.item)
    close()
    router.push(href)
  }

  const onInputChange = (value: string) => {
    setNotice('')
    if (!chip) {
      const match = detectScopePrefix(value)
      if (match) {
        setChip({ scope: match.scope, label: match.label })
        setInput(match.rest)
        return
      }
    }
    setInput(value)
  }

  const onKeyDownCapture = (event: KeyboardEvent<HTMLDivElement>) => {
    const inInput = event.target === inputRef.current
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && highlightedRef.current) {
      event.preventDefault()
      event.stopPropagation()
      openInNewTab(highlightedRef.current)
      return
    }
    if (inInput && chip && input === '' && (event.key === 'Backspace' || event.key === 'Escape')) {
      // Esc clears the scope chip first; Backspace on an empty query removes it.
      event.preventDefault()
      event.stopPropagation()
      setChip(null)
    }
  }

  const rowContent = (row: Row): ResultRowContent => {
    if (row.kind === 'tip') return { icon: 'Search', title: row.prefix, hint: row.text }
    if (row.kind === 'link') return { icon: 'Search', title: row.label, hint: row.hint }
    const item = row.item
    const ranges = highlightItem(item.title, item.breadcrumb, hasText ? highlightTerms : [])
    return {
      icon: item.icon,
      title: item.title,
      titleRanges: ranges.title,
      breadcrumb: item.breadcrumb,
      breadcrumbRanges: ranges.breadcrumb,
      status: item.status,
      code: item.code,
    }
  }

  const firstStaticIndex = groups.findIndex((group) => STATIC_GROUP_IDS.has(group.value))
  const skeletonAt = loadingRecords ? (firstStaticIndex === -1 ? groups.length : firstStaticIndex) : -1

  return (
    <Dialog.Root open={open} onOpenChange={(next) => onOpenChange(next)}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-[70] bg-slate-900/50 transition-opacity duration-150 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0 print:hidden" />
        <Dialog.Popup
          data-global-search=""
          initialFocus={inputRef}
          finalFocus={openerRef}
          onKeyDownCapture={onKeyDownCapture}
          className="fixed left-1/2 top-[12vh] z-[70] flex max-h-[70vh] w-[min(640px,calc(100vw-2rem))] -translate-x-1/2 flex-col overflow-hidden rounded-lg border border-border bg-popover shadow-lg transition-opacity duration-150 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0 max-sm:inset-0 max-sm:max-h-none max-sm:w-full max-sm:translate-x-0 max-sm:rounded-none max-sm:border-0 print:hidden"
        >
          <Dialog.Title className="sr-only">Search</Dialog.Title>
          <Autocomplete.Root
            items={groups}
            inline
            mode="none"
            autoHighlight
            value={input}
            onValueChange={onInputChange}
            itemToStringValue={(row: Row) => row.label}
            onItemHighlighted={(row: Row | undefined) => {
              highlightedRef.current = row
            }}
          >
            {/* The row, not the input, shows focus: a 2px primary rule along its bottom edge. */}
            <div className="group flex items-center gap-2 border-b border-border px-3 transition-colors focus-within:border-ring focus-within:shadow-[inset_0_-1px_0_var(--ring)]">
              <Search className="h-4 w-4 shrink-0 text-slate-500 transition-colors group-focus-within:text-primary" aria-hidden="true" />
              {chip && (
                <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-slate-100 pl-2 text-xs font-medium text-slate-700">
                  {chip.label}
                  <button
                    type="button"
                    onClick={() => {
                      setChip(null)
                      inputRef.current?.focus()
                    }}
                    aria-label={`Remove ${chip.label} scope`}
                    className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-slate-200 hover:text-slate-900"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </span>
              )}
              <Autocomplete.Input
                ref={inputRef}
                placeholder="Search projects, reports, inspections, pages…"
                aria-label="Search"
                // The list is always shown inline, so the combobox is always expanded.
                aria-expanded
                aria-controls="global-search-results"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                data-1p-ignore=""
                data-lpignore="true"
                data-form-type="other"
                maxLength={100}
                className="min-h-12 min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-slate-500" // focus-ring: parent row (focus-within)
              />
              <Dialog.Close className="inline-flex min-h-11 shrink-0 items-center rounded-md px-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 sm:hidden">
                Close
              </Dialog.Close>
            </div>

            <div role="status" aria-live="polite" className="sr-only">
              {announcement}
            </div>

            <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 max-sm:pb-[max(0.5rem,env(safe-area-inset-bottom))]">
              {search.isError && hasText && resultGroups.length === 0 && (
                <div className="mb-2">
                  <InlineMessage tone="error">{ERROR_TEXT}</InlineMessage>
                </div>
              )}
              {search.isError && hasText && resultGroups.length > 0 && (
                <p className="px-3 pb-1 pt-2 text-xs text-slate-600">{PARTIAL_ERROR_TEXT}</p>
              )}
              {notice && (
                <div className="mb-2">
                  <InlineMessage tone={notice === 'Copied' ? 'success' : 'error'}>{notice}</InlineMessage>
                </div>
              )}
              {noResults && !search.isError && (
                <div className="px-3 pb-2 pt-3">
                  <p className="text-sm font-semibold text-foreground">No matches for ‘{input.trim()}’</p>
                  <p className="mt-1 text-sm text-slate-600">Check the spelling, or try a project name, report ID or page.</p>
                </div>
              )}

              <Autocomplete.List id="global-search-results" aria-label="Search results">
                {groups.map((group, index) => (
                  <div key={group.value}>
                    {index === skeletonAt && <RecordsSkeleton />}
                    <Autocomplete.Group items={group.items} className="pb-1">
                      <Autocomplete.GroupLabel className="px-3 pb-1 pt-3 text-xs font-medium text-slate-700">
                        {group.label}
                      </Autocomplete.GroupLabel>
                      <Autocomplete.Collection>
                        {(row: Row) => {
                          const href = hrefOf(row)
                          return (
                            <Autocomplete.Item
                              key={row.key}
                              value={row}
                              onClick={(event) => onRowClick(row, event)}
                              render={href ? <a href={href} /> : undefined}
                              className={cn(
                                'group flex min-h-11 cursor-default items-center gap-3 rounded-md px-3 py-1.5 text-left no-underline transition-colors',
                                'hover:bg-slate-100 data-[highlighted]:bg-slate-100',
                              )}
                            >
                              <SearchResultRow content={rowContent(row)} />
                            </Autocomplete.Item>
                          )
                        }}
                      </Autocomplete.Collection>
                    </Autocomplete.Group>
                  </div>
                ))}
                {skeletonAt === groups.length && <RecordsSkeleton />}
              </Autocomplete.List>
            </div>

            <div className="hidden items-center gap-4 border-t border-border px-3 py-2 text-xs text-slate-600 sm:flex">
              <span><Kbd>↑</Kbd><Kbd>↓</Kbd> Navigate</span>
              <span><Kbd>↵</Kbd> Open</span>
              <span><Kbd>{mac ? '⌘' : 'Ctrl'}</Kbd><Kbd>↵</Kbd> New tab</span>
              <span><Kbd>Esc</Kbd> Close</span>
            </div>
          </Autocomplete.Root>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="mr-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-sans text-xs text-slate-700">
      {children}
    </kbd>
  )
}

function RecordsSkeleton() {
  return (
    <div aria-hidden="true" className="pb-1">
      <p className="px-3 pb-1 pt-3 text-xs font-medium text-slate-700">Records</p>
      {[0, 1, 2].map((row) => (
        <div key={row} className="flex min-h-11 items-center gap-3 px-3">
          <Skeleton className="h-4 w-4" />
          <Skeleton className="h-3.5 flex-1" />
        </div>
      ))}
    </div>
  )
}

/**
 * Removes recents the user can no longer open: static entries that the role
 * lost, and records that were deleted or are now hidden by RLS.
 */
async function pruneRecents(stored: RecentItem[], role: Profile['role'], userId: string): Promise<RecentItem[] | null> {
  if (stored.length === 0) return null
  const staticKeys = new Set(buildStaticIndex(role).map((item) => item.key))
  const pageIds = new Set(openablePagesForRole(role).map((page) => page.id))
  const gone = new Set<string>()
  const toVerify: string[] = []
  for (const recent of stored) {
    if (recent.type === 'page' || recent.type === 'setting' || recent.type === 'action') {
      if (!staticKeys.has(recent.key)) gone.add(recent.key)
    } else if (recent.type === 'project-page') {
      const [, pageId, id] = recent.key.split(':')
      if (!pageIds.has(pageId as never)) gone.add(recent.key)
      else toVerify.push(`project:${id}`)
    } else {
      toVerify.push(recent.key)
    }
  }
  if (toVerify.length > 0) {
    try {
      const response = await fetch(`/api/search?verify=${encodeURIComponent([...new Set(toVerify)].slice(0, 8).join(','))}`, {
        credentials: 'same-origin',
        cache: 'no-store',
      })
      if (response.ok) {
        const { visible } = (await response.json()) as { visible: string[] }
        const visibleSet = new Set(visible)
        for (const recent of stored) {
          const key = recent.type === 'project-page' ? `project:${recent.key.split(':')[2]}` : recent.key
          if (toVerify.includes(key) && !visibleSet.has(key)) gone.add(recent.key)
        }
      }
    } catch {
      // Offline or rate-limited: keep recents rather than dropping good ones.
    }
  }
  if (gone.size === 0) return null
  return removeRecents(window.localStorage, userId, [...gone])
}
