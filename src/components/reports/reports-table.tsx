'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowUpRight } from 'lucide-react'
import type { Report } from '@/app/types'
import { StatusBadge } from '@/components/shared/status-badge'
import { RiskScore } from '@/components/shared/risk-score'
import { useProfile } from '@/app/lib/queries'
import { hasCapability } from '@/app/lib/role-utils'
import { ReviewReadiness } from './review-readiness'

type ReportsTableProps = {
  reports?: Report[]
  isLoading: boolean
  isError: boolean
  selectedReport: Report | null
  setSelectedReport: (report: Report | null) => void
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

function formatDay(value?: string | null) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : dateFormat.format(date)
}

/**
 * Report list + read-only preview. Editing lives only on the review page
 * (`/reports/[id]`), so there is one place to change a report and its
 * revision history always records the change.
 */
export function ReportsTable({
  reports,
  isLoading,
  isError,
  selectedReport,
  setSelectedReport,
}: ReportsTableProps) {
  const { data: profile } = useProfile()
  const [mobileView, setMobileView] = useState<'list' | 'detail'>('list')
  const canViewAudit = hasCapability(profile?.role, 'audit:view')

  // Keep the preview pointed at a report that is actually in the visible list:
  // when a filter hides the selected report, fall back to the first visible one.
  useEffect(() => {
    if (!reports || reports.length === 0) {
      if (selectedReport) setSelectedReport(null)
      return
    }
    const refreshed = selectedReport ? reports.find((report) => report.id === selectedReport.id) : undefined
    if (!refreshed) {
      setSelectedReport(reports[0])
    } else if (refreshed !== selectedReport) {
      setSelectedReport(refreshed)
    }
  }, [reports, selectedReport, setSelectedReport])

  const handleSelectReport = (report: Report) => {
    setSelectedReport(report)
    setMobileView('detail')
  }

  const auditTrail = useMemo(() => {
    if (!selectedReport) return null
    const submittedBy = selectedReport.created_by_name || selectedReport.lead_inspector_name || 'System'
    return {
      submittedBy,
      submittedAt: selectedReport.created_at,
      reviewedBy: selectedReport.reviewed_by_name || (selectedReport.status === 'completed' ? 'Pending' : '—'),
      reviewedAt: selectedReport.reviewed_at,
      lastEditedBy: selectedReport.last_edited_by_name || submittedBy,
      lastEditedAt: selectedReport.last_edited_at ?? selectedReport.updated_at,
    }
  }, [selectedReport])

  if (isLoading) {
    return <div className="bg-white p-6 sm:p-10 rounded-lg h-80 animate-pulse border border-slate-200" />
  }

  if (isError) {
    return (
      <div className="bg-white p-6 sm:p-10 rounded-lg border border-red-200 text-red-700 font-semibold text-center text-sm">
        Unable to load reports. Check your connection and try again.
      </div>
    )
  }

  if (!reports || reports.length === 0) {
    return (
      <div className="bg-white p-6 sm:p-10 rounded-lg border border-slate-200 text-slate-500 font-medium text-center text-sm">
        No inspection reports match the current filters.
      </div>
    )
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.5fr_1fr] items-start">
      {/* 1. Report list */}
      <div
        className={`bg-white p-4 sm:p-6 rounded-lg border border-slate-200 flex-col min-w-0 ${
          mobileView === 'detail' ? 'hidden lg:flex' : 'flex'
        }`}
      >
        <div className="flex items-center justify-between mb-4 px-1">
          <h3 className="text-sm font-semibold text-slate-900">Inspection reports</h3>
          <span className="px-3 py-1 bg-slate-100 border border-slate-200/60 rounded-full text-xs font-semibold text-slate-600 tabular-nums">
            {reports.length} {reports.length === 1 ? 'report' : 'reports'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200">
                <th scope="col" className="text-left py-3 font-semibold text-xs text-slate-600 pl-2">Report</th>
                <th scope="col" className="text-left py-3 font-semibold text-xs text-slate-600 hidden sm:table-cell">Inspected</th>
                <th scope="col" className="text-right py-3 font-semibold text-xs text-slate-600 pr-2">Risk score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reports.map((report) => {
                const isSelected = selectedReport?.id === report.id
                return (
                  <tr key={report.id} className={isSelected ? 'bg-primary/[0.04]' : 'hover:bg-slate-50/70'}>
                    <td className="py-3.5 pl-2">
                      <button
                        type="button"
                        onClick={() => handleSelectReport(report)}
                        aria-current={isSelected ? 'true' : undefined}
                        className={`flex w-full items-start gap-3 text-left pl-3 border-l-4 ${
                          isSelected ? 'border-primary' : 'border-transparent'
                        } focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-sm`}
                      >
                        <div className="flex-1 min-w-0">
                          <div className={`font-semibold leading-tight text-sm truncate ${isSelected ? 'text-primary' : 'text-slate-900'}`}>
                            {report.title}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1">
                            <StatusBadge status={report.status} />
                            <span className="text-xs text-slate-500">{report.report_id}</span>
                            <span className="text-xs text-slate-500 truncate">
                              · {report.project_name || 'Unassigned project'}
                            </span>
                            <span className="text-xs text-slate-500 sm:hidden tabular-nums">· {formatDay(report.date)}</span>
                          </div>
                        </div>
                      </button>
                    </td>
                    <td className="py-3.5 text-xs text-slate-600 tabular-nums whitespace-nowrap hidden sm:table-cell">
                      {formatDay(report.date)}
                    </td>
                    <td className="py-3.5 text-right pr-2">
                      <RiskScore score={report.risk_score} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* 2. Read-only preview */}
      <div
        className={`bg-white p-5 sm:p-6 rounded-lg border border-slate-200 flex-col min-w-0 lg:sticky lg:top-4 ${
          mobileView === 'list' ? 'hidden lg:flex' : 'flex'
        }`}
      >
        {selectedReport ? (
          <div className="space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileView('list')}
                  className="lg:hidden min-w-11 min-h-11 flex items-center justify-center -ml-2 text-primary hover:bg-slate-100 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  aria-label="Back to report list"
                >
                  <svg className="w-5 h-5 rotate-180" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
                  </svg>
                </button>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-primary truncate">
                    {selectedReport.report_id} · {selectedReport.project_name || 'Unassigned project'}
                  </p>
                  <h4 className="mt-0.5 text-lg font-bold text-slate-900 leading-snug">{selectedReport.title}</h4>
                </div>
              </div>
              <StatusBadge status={selectedReport.status} />
            </div>

            <Link
              href={`/reports/${selectedReport.id}`}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-4 min-h-[44px] text-sm font-semibold text-white hover:bg-primary/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            >
              Open full review
              <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
            </Link>

            <dl className="grid grid-cols-2 gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
              <div>
                <dt className="text-xs text-slate-500">Inspection date</dt>
                <dd className="mt-0.5 text-sm font-semibold text-slate-900 tabular-nums">{formatDay(selectedReport.date)}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Location</dt>
                <dd className="mt-0.5 text-sm font-semibold text-slate-900 truncate">{selectedReport.location || 'Not specified'}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Lead inspector</dt>
                <dd className="mt-0.5 text-sm font-semibold text-slate-900 truncate">{selectedReport.lead_inspector_name || 'Unassigned'}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Risk score</dt>
                <dd className="mt-0.5"><RiskScore score={selectedReport.risk_score} /></dd>
              </div>
            </dl>

            <ReviewReadiness report={selectedReport} />

            <div className="space-y-1.5">
              <h5 className="text-sm font-semibold text-slate-900">Key findings</h5>
              <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line line-clamp-6">
                {selectedReport.key_findings || 'No technical findings recorded yet.'}
              </p>
            </div>

            {canViewAudit && auditTrail && (
              <div className="rounded-lg border border-slate-200 p-4 space-y-2">
                <h5 className="text-sm font-semibold text-slate-900">Audit trail</h5>
                <dl className="space-y-1.5 text-xs text-slate-600">
                  {[
                    ['Submitted', auditTrail.submittedBy, auditTrail.submittedAt],
                    ['Reviewed', auditTrail.reviewedBy, auditTrail.reviewedAt],
                    ['Last edited', auditTrail.lastEditedBy, auditTrail.lastEditedAt],
                  ].map(([label, who, when]) => (
                    <div key={label} className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <dt className="text-slate-500">{label}</dt>
                      <dd className="font-medium text-slate-800">
                        {who}
                        <span className="ml-2 font-normal text-slate-500 tabular-nums">
                          {when ? new Date(when).toLocaleString() : '—'}
                        </span>
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
          </div>
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-slate-500 text-center p-6">
            Select a report from the list to preview its summary.
          </div>
        )}
      </div>
    </div>
  )
}
