'use client'

import { Fragment } from 'react'
import { CornerDownLeft } from 'lucide-react'
import { splitByRanges } from '@/app/lib/search/highlight'
import type { HighlightRange, SearchIconName } from '@/app/lib/search/types'
import { StatusBadge } from '@/components/shared/status-badge'
import { SEARCH_ICONS } from './search-icons'

function Highlighted({ text, ranges, matchClass }: { text: string; ranges: HighlightRange[]; matchClass: string }) {
  if (ranges.length === 0) return <>{text}</>
  return (
    <>
      {splitByRanges(text, ranges).map((part, index) =>
        part.match ? (
          <span key={index} className={matchClass}>
            {part.text}
          </span>
        ) : (
          <Fragment key={index}>{part.text}</Fragment>
        ),
      )}
    </>
  )
}

export interface ResultRowContent {
  icon: SearchIconName
  title: string
  titleRanges?: HighlightRange[]
  breadcrumb?: string[]
  breadcrumbRanges?: HighlightRange[][]
  status?: string
  code?: string
  /** Subtle text instead of a breadcrumb, for tips and hand-offs. */
  hint?: string
}

/**
 * One palette row: icon, title with weight-only match highlights, breadcrumb
 * with "›" separators, status badge, record code and the Enter hint on the
 * active row. The surrounding Autocomplete.Item provides the 44px target,
 * the tint and aria-selected.
 */
export function SearchResultRow({ content }: { content: ResultRowContent }) {
  const Icon = SEARCH_ICONS[content.icon]
  const crumbs = content.breadcrumb?.filter(Boolean) ?? []
  return (
    <>
      <Icon className="h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm text-foreground">
          <Highlighted text={content.title} ranges={content.titleRanges ?? []} matchClass="font-semibold" />
        </span>
        {crumbs.length > 0 && (
          <span className="block truncate text-xs text-slate-600">
            {crumbs.map((crumb, index) => (
              <Fragment key={index}>
                {index > 0 && <span aria-hidden="true"> › </span>}
                {index > 0 && <span className="sr-only">, </span>}
                <Highlighted
                  text={crumb}
                  ranges={content.breadcrumbRanges?.[index] ?? []}
                  matchClass="font-medium text-slate-800"
                />
              </Fragment>
            ))}
          </span>
        )}
        {content.hint && <span className="block truncate text-xs text-slate-600">{content.hint}</span>}
      </span>
      {content.status && <StatusBadge status={content.status} className="shrink-0" />}
      {content.code && <span className="hidden shrink-0 font-mono text-xs tabular-nums text-slate-600 sm:inline">{content.code}</span>}
      <CornerDownLeft className="hidden h-4 w-4 shrink-0 text-slate-500 group-data-[highlighted]:block" aria-hidden="true" />
    </>
  )
}
