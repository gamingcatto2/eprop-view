'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { ArrowLeft, ClipboardCheck, DollarSign, FileEdit, FileText, Microscope } from 'lucide-react'
import { useReport } from '@/app/lib/queries'
import { ReportWorkbench } from '@/components/reports/report-workbench'
import {
  CostPanel,
  DetectionTaxonomyPanel,
  RecommendationPanel,
} from '@/components/reports/report-review-panels'
import { StatusBadge } from '@/components/shared/status-badge'
import { RiskScore } from '@/components/shared/risk-score'
import { EmptyState, Panel } from '@/components/structural/ui'

type ReviewTab = 'overview' | 'edit' | 'recommendations' | 'costs' | 'detections'

export default function ReportDetailPage() {
  const params = useParams<{ id: string }>()
  const reportId = typeof params?.id === 'string' ? params.id : undefined
  const { data: report, isLoading, isError } = useReport(reportId)
  const [activeTab, setActiveTab] = useState<ReviewTab>('overview')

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

  const tabs: { key: ReviewTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { key: 'overview', label: 'Overview', icon: FileText },
    { key: 'edit', label: 'Edit & limitations', icon: FileEdit },
    { key: 'recommendations', label: 'Recommendations', icon: ClipboardCheck },
    { key: 'costs', label: 'Cost estimates', icon: DollarSign },
    { key: 'detections', label: 'Detections', icon: Microscope },
  ]

  return (
    <div className="space-y-6 pb-8">
      {/* Clean Top Header Bar */}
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

          {activeTab === 'overview' && (
            <button
              type="button"
              onClick={() => setActiveTab('edit')}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-primary/90 transition-colors min-h-[40px] self-start sm:self-auto"
            >
              <FileEdit className="w-3.5 h-3.5" aria-hidden="true" />
              Edit report &amp; limitations
            </button>
          )}
        </div>

        {/* Clean Tab Bar separating Read-Only Overview from Editing & Sub-Panels (2.4.6) */}
        <nav aria-label="Report review sections" className="no-scrollbar flex gap-1 overflow-x-auto border-t border-slate-200 pt-3 -mb-1">
          {tabs.map((tab) => {
            const Icon = tab.icon
            const isActive = activeTab === tab.key
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                aria-pressed={isActive}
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

      {/* Tab 1: Read-Only Executive Overview */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="bg-white rounded-lg border border-slate-200 p-5 sm:p-6 space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-5 border-b border-slate-200">
              <div>
                <div className="text-xs font-semibold text-slate-500">Inspection date</div>
                <div className="mt-1 text-sm font-semibold text-slate-900 tabular-nums">
                  {new Date(report.date).toLocaleDateString()}
                </div>
              </div>
              <div>
                <div className="text-xs font-semibold text-slate-500">Location / Sector</div>
                <div className="mt-1 text-sm font-semibold text-slate-900">
                  {report.location || 'Not specified'}
                </div>
              </div>
              <div>
                <div className="text-xs font-semibold text-slate-500">Lead inspector</div>
                <div className="mt-1 text-sm font-semibold text-slate-900">
                  {report.lead_inspector_name || report.created_by_name || 'System'}
                </div>
              </div>
              <div>
                <div className="text-xs font-semibold text-slate-500">Linked inspection</div>
                <div className="mt-1 text-sm font-semibold text-slate-900">
                  {report.inspection_id ? 'Linked' : 'None linked'}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <h2 className="text-sm font-semibold text-slate-900">Key technical findings</h2>
              <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">
                {report.key_findings || 'No technical findings recorded yet. Switch to "Edit & limitations" to add findings.'}
              </p>
            </div>
          </div>

          {/* Quick Jump Cards to Sub-Sections */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <button
              type="button"
              onClick={() => setActiveTab('recommendations')}
              className="text-left bg-white rounded-lg border border-slate-200 p-4 hover:border-primary/50 hover:-translate-y-0.5 transition-all"
            >
              <div className="text-xs font-semibold text-primary">Recommendations &rarr;</div>
              <p className="mt-1 text-xs text-slate-600">
                Review, edit, and sign engineering recommendations included in CSV exports.
              </p>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('costs')}
              className="text-left bg-white rounded-lg border border-slate-200 p-4 hover:border-primary/50 hover:-translate-y-0.5 transition-all"
            >
              <div className="text-xs font-semibold text-primary">Cost estimates &rarr;</div>
              <p className="mt-1 text-xs text-slate-600">
                Compare table vs. AI repair estimates and confirm figures for export.
              </p>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('detections')}
              className="text-left bg-white rounded-lg border border-slate-200 p-4 hover:border-primary/50 hover:-translate-y-0.5 transition-all"
            >
              <div className="text-xs font-semibold text-primary">Detections &amp; taxonomy &rarr;</div>
              <p className="mt-1 text-xs text-slate-600">
                Inspect linked defect detections and ACI crack classifications.
              </p>
            </button>
          </div>
        </div>
      )}

      {/* Tab 2: Report Editor, Revision History, Limitations & Share Links */}
      {activeTab === 'edit' && <ReportWorkbench report={report} />}

      {/* Tab 3: Recommendations */}
      {activeTab === 'recommendations' && (
        report.inspection_id ? (
          <RecommendationPanel report={report} />
        ) : (
          <Panel title="Recommendations">
            <EmptyState
              title="No inspection linked"
              message="Link this report to an inspection to manage recommendations."
            />
          </Panel>
        )
      )}

      {/* Tab 4: Cost Estimates */}
      {activeTab === 'costs' && (
        report.inspection_id ? (
          <CostPanel report={report} />
        ) : (
          <Panel title="Cost estimates">
            <EmptyState
              title="No inspection linked"
              message="Link this report to an inspection to review and confirm repair cost estimates."
            />
          </Panel>
        )
      )}

      {/* Tab 5: Detections & Taxonomy */}
      {activeTab === 'detections' && (
        report.inspection_id ? (
          <DetectionTaxonomyPanel inspectionId={report.inspection_id} />
        ) : (
          <Panel title="Detections & taxonomy">
            <EmptyState
              title="No inspection linked"
              message="Link this report to an inspection to review its detections and crack classifications."
            />
          </Panel>
        )
      )}
    </div>
  )
}
