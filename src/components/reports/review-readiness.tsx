'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import { useReportReviewSummary } from '@/app/lib/queries'
import type { ReportReviewSummary, ReportReviewTabKey } from '@/app/lib/ui-helpers'
import type { Report } from '@/app/types'

type ReadinessItem = {
  tab: ReportReviewTabKey
  label: string
  value: string
  tone: string
}

function describe(summary: ReportReviewSummary | undefined): ReadinessItem[] {
  const loading = 'Loading…'
  const pending = 'text-amber-700'
  const done = 'text-emerald-700'
  const neutral = 'text-slate-700'

  return [
    {
      tab: 'recommendations',
      label: 'Signed recommendations',
      value: summary
        ? `${summary.signedRecommendations} signed · ${summary.draftRecommendations} draft`
        : loading,
      tone: !summary
        ? neutral
        : summary.draftRecommendations > 0
          ? pending
          : summary.signedRecommendations > 0
            ? done
            : neutral,
    },
    {
      tab: 'edit',
      label: 'Assessment limitations',
      value: summary
        ? summary.limitationsCount > 0
          ? `${summary.limitationsCount} recorded`
          : 'None recorded'
        : loading,
      tone: !summary ? neutral : summary.limitationsCount > 0 ? done : pending,
    },
    {
      tab: 'costs',
      label: 'Confirmed cost estimates',
      value: summary
        ? summary.confirmedCosts > 0
          ? `PHP ${summary.totalConfirmedPhp.toLocaleString()} (${summary.confirmedCosts} confirmed)`
          : summary.unconfirmedCosts > 0
            ? `${summary.unconfirmedCosts} awaiting confirmation`
            : 'None recorded'
        : loading,
      tone: !summary
        ? neutral
        : summary.confirmedCosts > 0
          ? done
          : summary.unconfirmedCosts > 0
            ? pending
            : neutral,
    },
  ]
}

/**
 * The three things a report needs before its CSV/print output is complete:
 * signed recommendations, a limitation statement and confirmed costs. Shown in
 * the Reports list preview and on the review Overview so the status is visible
 * without opening each tab.
 */
export function ReviewReadiness({
  report,
  onSelectTab,
}: {
  report: Report
  /** When given, items switch tabs in place; otherwise they link to the review page. */
  onSelectTab?: (tab: ReportReviewTabKey) => void
}) {
  const { data: summary, isError } = useReportReviewSummary(report)
  const items = describe(summary)

  const cell = (item: ReadinessItem): ReactNode => (
    <>
      <div className="text-xs font-medium text-slate-500">{item.label} &rarr;</div>
      <div className={`mt-0.5 text-sm font-semibold tabular-nums ${item.tone}`}>{item.value}</div>
    </>
  )
  const cellClass =
    'block text-left rounded-md border border-slate-200 bg-white px-3 py-2.5 hover:border-primary/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary'

  return (
    <section aria-label="Review and export readiness" className="rounded-lg border border-slate-200 bg-slate-50/80 p-4 space-y-3">
      <div>
        <h3 className="text-sm font-semibold text-slate-900">Review &amp; export readiness</h3>
        <p className="text-xs text-slate-500">
          Amber means the item still needs action before the report is complete.
        </p>
      </div>
      {isError ? (
        <p role="alert" className="text-xs text-red-700">Review status could not be loaded.</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {items.map((item) =>
            onSelectTab ? (
              <button key={item.tab} type="button" onClick={() => onSelectTab(item.tab)} className={cellClass}>
                {cell(item)}
              </button>
            ) : (
              <Link key={item.tab} href={`/reports/${report.id}?tab=${item.tab}`} className={cellClass}>
                {cell(item)}
              </Link>
            )
          )}
        </div>
      )}
    </section>
  )
}
