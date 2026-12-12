'use client'

import { Suspense, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { ArrowLeft, ClipboardCheck, DollarSign, FileEdit, FileText, History, Microscope, Printer } from 'lucide-react'
import { useProfile, useReport } from '@/app/lib/queries'
import { parseReportReviewTab, type ReportReviewTabKey } from '@/app/lib/ui-helpers'
import { ReportWorkbench } from '@/components/reports/report-workbench'
import {
  CostPanel,
  DetectionTaxonomyPanel,
  RecommendationPanel,
} from '@/components/reports/report-review-panels'
import { PrintReport } from '@/components/reports/print-report'
import { ReviewReadiness } from '@/components/reports/review-readiness'
import { StatusBadge } from '@/components/shared/status-badge'
import { RiskScore } from '@/components/shared/risk-score'
import { EmptyState, Panel } from '@/components/structural/ui'

const EMPTY_STATS = { open: 0, in_review: 0, critical: 0, completed: 0 }

function ReportDetailPageContent() {
  const params = useParams<{ id: string }>()
  const router = useRouter()
  const searchParams = useSearchParams()
  const reportId = typeof params?.id === 'string' ? params.id : undefined
  const { data: report, isLoading, isError } = useReport(reportId)
  const { data: profile } = useProfile()

  // The URL owns the active tab, so links like ?tab=costs land on the right panel.
  const activeTab = parseReportReviewTab(searchParams.get('tab'))

  // Print: the print layout is mounted only on request (it fetches the full
  // publication and decodes every photograph), then printed once ready.
  const [printRequested, setPrintRequested] = useState(false)
  const [printReady, setPrintReady] = useState(false)
  const [printError, setPrintError] = useState<string | null>(null)

  useEffect(() => {
    if (!printRequested || !printReady) return
    const timer = window.setTimeout(() => window.print(), 50)
    return () => window.clearTimeout(timer)
  }, [printRequested, printReady])

  useEffect(() => {
    if (!printRequested) return
    const done = () => {
      setPrintRequested(false)
      setPrintReady(false)
    }
    window.addEventListener('afterprint', done)
    return () => window.removeEventListener('afterprint', done)
  }, [printRequested])

  useEffect(() => {
    if (printError) setPrintRequested(false)
  }, [printError])

  const selectTab = (nextTab: ReportReviewTabKey) => {
    if (!reportId) return
    const nextParams = new URLSearchParams(searchParams.toString())
    if (nextTab === 'overview') {
      nextParams.delete('tab')
    } else {
      nextParams.set('tab', nextTab)
    }
    const qs = nextParams.toString()
    router.replace(qs ? `/reports/${reportId}?${qs}` : `/reports/${reportId}`, { scroll: false })
  }

  if (isLoading) {
    return <div className="h-96 rounded-lg bg-white border border-slate-200 animate-pulse" />
  }

  if (isError || !report) {
    return (
      <Panel title="Report">
        <EmptyState
          title="Report not found"
          message="This report does not exist, or your role cannot read it."
        />
      </Panel>
    )
  }

  const tabs: { key: ReportReviewTabKey; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { key: 'overview', label: 'Overview', icon: FileText },
    { key: 'edit', label: 'Edit & limitations', icon: FileEdit },
    { key: 'recommendations', label: 'Recommendations', icon: ClipboardCheck },
    { key: 'costs', label: 'Cost estimates', icon: DollarSign },
    { key: 'detections', label: 'Detections', icon: Microscope },
    { key: 'history', label: 'History & sharing', icon: History },
  ]

  const needsInspection = (title: string, message: string) => (
    <Panel title={title}>
      <EmptyState title="No inspection linked" message={message} />
    </Panel>
  )

  return (
    <>
      <div className="space-y-6 pb-8 no-print">
        {/* Header */}
        <div className="bg-white rounded-lg border border-slate-200 p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link
              href={report.project_id ? `/reports?project=${encodeURIComponent(report.project_id)}` : '/reports'}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-primary transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Back to reports
            </Link>

            <div className="flex items-center gap-2.5">
              <StatusBadge status={report.status} />
              <RiskScore score={report.risk_score} />
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-semibold text-primary">
                {report.report_id} · {report.project_name || 'Project report'}
              </p>
              <h1 className="mt-0.5 text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
                {report.title}
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => {
                  setPrintError(null)
                  setPrintReady(false)
                  setPrintRequested(true)
                }}
                disabled={printRequested}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors min-h-[40px] disabled:opacity-60"
              >
                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                {printRequested ? 'Preparing print…' : 'Print / Save as PDF'}
              </button>
              {activeTab === 'overview' && (
                <button
                  type="button"
                  onClick={() => selectTab('edit')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-primary/90 transition-colors min-h-[40px]"
                >
                  <FileEdit className="w-3.5 h-3.5" aria-hidden="true" />
                  Edit report &amp; limitations
                </button>
              )}
            </div>
          </div>

          {printError && (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
              {printError}
            </p>
          )}

          {/* Tabs keep read-only content separate from editing (2.4.6) */}
          <nav aria-label="Report review sections" className="no-scrollbar flex gap-1 overflow-x-auto border-t border-slate-200 pt-3 -mb-1">
            {tabs.map((tab) => {
              const Icon = tab.icon
              const isActive = activeTab === tab.key
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => selectTab(tab.key)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors min-h-[38px] ${
                    isActive
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              )
            })}
          </nav>
        </div>

        {/* Overview: read-only summary */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            <ReviewReadiness report={report} onSelectTab={selectTab} />

            <div className="bg-white rounded-lg border border-slate-200 p-5 sm:p-6 space-y-6">
              <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-5 border-b border-slate-200">
                <div>
                  <dt className="text-xs text-slate-500">Inspection date</dt>
                  <dd className="mt-1 text-sm font-semibold text-slate-900 tabular-nums">
                    {new Date(report.date).toLocaleDateString()}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Location / sector</dt>
                  <dd className="mt-1 text-sm font-semibold text-slate-900">{report.location || 'Not specified'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Lead inspector</dt>
                  <dd className="mt-1 text-sm font-semibold text-slate-900">
                    {report.lead_inspector_name || report.created_by_name || 'System'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Linked inspection</dt>
                  <dd className="mt-1 text-sm font-semibold text-slate-900">
                    {report.inspection_id ? 'Linked' : 'None linked'}
                  </dd>
                </div>
              </dl>

              <div className="space-y-2">
                <h2 className="text-sm font-semibold text-slate-900">Key technical findings</h2>
                <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">
                  {report.key_findings || 'No technical findings recorded yet. Switch to "Edit & limitations" to add findings.'}
                </p>
              </div>

              <button
                type="button"
                onClick={() => selectTab('detections')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
              >
                <Microscope className="w-3.5 h-3.5" aria-hidden="true" />
                View detections &amp; crack classifications &rarr;
              </button>
            </div>
          </div>
        )}

        {activeTab === 'edit' && <ReportWorkbench report={report} section="edit" />}

        {activeTab === 'history' && <ReportWorkbench report={report} section="history" />}

        {activeTab === 'recommendations' && (
          report.inspection_id
            ? <RecommendationPanel report={report} />
            : needsInspection('Recommendations', 'Link this report to an inspection to manage recommendations.')
        )}

        {activeTab === 'costs' && (
          report.inspection_id
            ? <CostPanel report={report} />
            : needsInspection('Cost estimates', 'Link this report to an inspection to review and confirm repair cost estimates.')
        )}

        {activeTab === 'detections' && (
          report.inspection_id
            ? <DetectionTaxonomyPanel inspectionId={report.inspection_id} />
            : needsInspection('Detections & taxonomy', 'Link this report to an inspection to review its detections and crack classifications.')
        )}
      </div>

      {/* Print-only layout: hidden on screen, the only thing shown when printing. */}
      {printRequested && (
        <div className="print-only">
          <PrintReport
            reports={[report]}
            selectedReport={report}
            projectName={report.project_name || 'Project report'}
            generatedBy={profile?.full_name || profile?.email || 'EPROP VIEW user'}
            stats={EMPTY_STATS}
            onReadyChange={setPrintReady}
            onError={setPrintError}
          />
        </div>
      )}
    </>
  )
}

export default function ReportDetailPage() {
  return (
    <Suspense fallback={<div className="h-96 rounded-lg bg-white border border-slate-200 animate-pulse" />}>
      <ReportDetailPageContent />
    </Suspense>
  )
}
