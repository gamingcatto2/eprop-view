'use client'

import { Suspense, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Download, FileSpreadsheet, FileText, Plus, Database } from 'lucide-react'
import { useProjects, useReports, useProfile } from '@/app/lib/queries'
import { hasCapability } from '@/app/lib/role-utils'
import { AccessDenied } from '@/components/shared/require-role'
import { ReportForm } from '@/components/reports/report-form'
import { ReportDialog } from '@/components/reports/report-dialog'
import { ReportsTable } from '@/components/reports/reports-table'
import { BackupRestore } from '@/components/settings/backup-restore'
import { ReportFilters, downloadCsv, filterReports, useReportFilters } from '@/components/shared/report-filters'
import { exportDetectionsCsv, exportReportsCsv } from '@/app/actions/export'
import { Button } from '@/components/ui/button'
import { Tabs, tabPanelProps } from '@/components/ui/tabs'
import { toolbarSelectClass } from '@/components/ui/field'
import { parseReportStatusFilter } from '@/app/lib/ui-helpers'
import type { Report } from '@/app/types'

function ReportsPageContent() {
  const searchParams = useSearchParams()
  const router = useRouter()

  const { data: profile, isLoading: profileLoading } = useProfile()
  const { data: projects, isLoading, isError } = useProjects()

  // The URL is the single source of truth for the project scope. Mirroring it in
  // state made the selector flick back for a render on every change.
  const projectId = searchParams.get('project') || 'all'
  // `?tab=backup` deep-links to Backup & restore (used by the global search).
  const tabParam = searchParams.get('tab')
  const [activeTab, setActiveTab] = useState<'reports' | 'backup'>(tabParam === 'backup' ? 'backup' : 'reports')
  const [syncedTabParam, setSyncedTabParam] = useState(tabParam)
  if (tabParam !== syncedTabParam) {
    setSyncedTabParam(tabParam)
    if (tabParam === 'backup' || tabParam === 'reports') setActiveTab(tabParam)
  }

  // The status tiles drive the shared workspace `status` filter, which already
  // owns `?status=` in the URL and is applied server-side by the CSV export, so
  // the tiles, the filter bar, the URL and the export can never disagree.
  const { filters, update, reset } = useReportFilters()
  const statusQuickFilter = parseReportStatusFilter(filters.status)
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false)
  const [selectedReport, setSelectedReport] = useState<Report | null>(null)
  const [exportingType, setExportingType] = useState<'reports' | 'detections' | null>(null)
  const [exportError, setExportError] = useState('')

  const effectiveProjectId = projectId === 'all' ? undefined : projectId
  const { data: reports, isLoading: reportsLoading, isError: reportsError } = useReports(effectiveProjectId)

  const canViewReports = hasCapability(profile?.role, 'report:view')
  const canCreateReport = hasCapability(profile?.role, 'report:create')
  const canExportReport = hasCapability(profile?.role, 'report:export')
  const isAdmin = profile?.role === 'admin'

  const handleProjectChange = (nextProjectId: string) => {
    const params = new URLSearchParams(window.location.search)
    if (nextProjectId === 'all') {
      params.delete('project')
    } else {
      params.set('project', nextProjectId)
    }
    const qs = params.toString()
    router.replace(qs ? `/reports?${qs}` : '/reports', { scroll: false })
  }

  // Tile counts ignore the status filter itself, so every tile keeps its number
  // while one of them is selected.
  const baseFilteredReports = useMemo(
    () => filterReports(reports, { ...filters, status: 'all' }),
    [reports, filters]
  )

  const visibleReports = useMemo(() => filterReports(reports, filters), [reports, filters])

  const reportStats = useMemo(() => {
    const stats = { open: 0, in_review: 0, critical: 0, completed: 0 }
    baseFilteredReports.forEach((report) => {
      if (report.status in stats) {
        stats[report.status as keyof typeof stats] += 1
      }
    })
    return stats
  }, [baseFilteredReports])

  const selectedProjectName =
    projectId === 'all'
      ? 'All projects'
      : projects?.find((project) => project.id === projectId)?.name ?? 'Selected project'

  const handleExportReportsCsv = async () => {
    setExportingType('reports')
    setExportError('')
    try {
      const payload = await exportReportsCsv(effectiveProjectId ?? null, filters)
      downloadCsv(payload.filename, payload.csv)
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'Report CSV export failed. Please try again.')
    } finally {
      setExportingType(null)
    }
  }

  const handleExportDetectionsCsv = async () => {
    setExportingType('detections')
    setExportError('')
    try {
      const payload = await exportDetectionsCsv(effectiveProjectId ?? null)
      downloadCsv(payload.filename, payload.csv)
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'Detections CSV export failed. Please try again.')
    } finally {
      setExportingType(null)
    }
  }

  if (isLoading || profileLoading) {
    return <div className="bg-white p-6 rounded-lg border border-slate-200 h-40 animate-pulse" />
  }

  if (profile && !canViewReports) {
    return (
      <AccessDenied
        title="Inspection Reports Restricted"
        message="Engineering reports are restricted to Structural Engineers and Administrators. Field Inspectors can submit photos in the Documents vault."
        returnHref="/document"
        returnLabel="Go to Documents"
      />
    )
  }

  if (isError) {
    return (
      <div className="bg-white p-6 rounded-lg border border-red-200 text-red-700 text-sm">
        Failed to load reports.
      </div>
    )
  }

  const createModalProjectId = effectiveProjectId ?? projects?.[0]?.id ?? ''

  return (
    <>
      <div className="space-y-6 pb-8">
        {/* Context + Project Switcher + Direct CSV Downloads */}
        <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 2xl:flex-row 2xl:items-center 2xl:justify-between">
          <p className="max-w-prose text-sm text-slate-600">
            Viewing: <strong className="font-semibold text-slate-800">{selectedProjectName}</strong> — review findings, filter by status, or download CSV records.
          </p>

          <div className="flex flex-wrap items-center gap-2.5">
            <label htmlFor="report-project" className="flex items-center gap-2 text-sm font-medium text-slate-700 bg-white border border-input rounded-md pl-3 min-h-10">
              <span>Project</span>
              <select
                id="report-project"
                value={projectId}
                onChange={(event) => handleProjectChange(event.target.value)}
                className={toolbarSelectClass}
              >
                <option value="all">All projects ({projects?.length ?? 0})</option>
                {(projects ?? []).map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            </label>

            {canExportReport && (
              <>
                <Button
                  id="export-reports"
                  variant="outline"
                  disabled={exportingType !== null}
                  onClick={handleExportReportsCsv}
                  className="text-sm"
                >
                  <Download className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                  {exportingType === 'reports' ? 'Downloading…' : 'Export Reports CSV'}
                </Button>
                <Button
                  id="export-detections"
                  variant="outline"
                  disabled={exportingType !== null}
                  onClick={handleExportDetectionsCsv}
                  className="text-sm"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                  {exportingType === 'detections' ? 'Downloading…' : 'Detections CSV'}
                </Button>
              </>
            )}

            {canCreateReport && createModalProjectId && (
              <Button
                onClick={() => setIsCreateModalOpen(true)}
                className="text-sm"
              >
                <Plus className="w-4 h-4 mr-1.5" aria-hidden="true" />
                New report
              </Button>
            )}
          </div>
        </div>

        {/* Admin Tab Switcher: Inspection Reports | Backup & Import (moved from Settings) */}
        {isAdmin && (
          <Tabs
            idBase="reports-section"
            label="Reports sections"
            value={activeTab}
            onChange={setActiveTab}
            items={[
              { key: 'reports', label: 'Inspection reports', icon: FileText, count: visibleReports.length },
              { key: 'backup', label: 'Export / import records', icon: Database },
            ]}
          />
        )}

        {exportError && (
          <p role="alert" className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-2.5">
            {exportError}
          </p>
        )}

        {activeTab === 'backup' && isAdmin ? (
          <div {...tabPanelProps('reports-section', 'backup')}>
            <div id="backup-restore">
              <BackupRestore />
            </div>
          </div>
        ) : (
          <div {...(isAdmin ? tabPanelProps('reports-section', 'reports') : {})} className="space-y-6">
            <ReportFilters
              filters={filters}
              onChange={update}
              onReset={reset}
              resultCount={visibleReports.length}
            />

            {/* Clickable Status Summary Cards */}
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4" role="group" aria-label="Filter reports by status">
              {[
                { key: 'open' as const, label: 'Open logs', value: reportStats.open, tone: 'text-slate-900' },
                { key: 'in_review' as const, label: 'Pending review', value: reportStats.in_review, tone: 'text-primary-strong' },
                { key: 'critical' as const, label: 'Critical priority', value: reportStats.critical, tone: 'text-red-700' },
                { key: 'completed' as const, label: 'Verified complete', value: reportStats.completed, tone: 'text-emerald-700' },
              ].map((tile) => {
                const isSelected = statusQuickFilter === tile.key
                return (
                  <button
                    key={tile.key}
                    type="button"
                    onClick={() => update({ status: isSelected ? 'all' : tile.key })}
                    aria-pressed={isSelected}
                    className={`text-left min-w-0 rounded-lg border px-4 py-3.5 transition-colors ${
                      isSelected
                        ? 'bg-slate-100 border-slate-900'
                        : 'bg-white border-slate-200 hover:border-slate-400'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-slate-600">{tile.label}</span>
                      {isSelected && (
                        <span className="text-xs font-semibold text-slate-900">Filter on</span>
                      )}
                    </div>
                    <div className={`mt-1 text-2xl font-bold tabular-nums ${tile.tone}`}>
                      {tile.value}
                    </div>
                  </button>
                )
              })}
            </div>

            <ReportsTable
              reports={visibleReports}
              isLoading={reportsLoading}
              isError={reportsError}
              selectedReport={selectedReport}
              setSelectedReport={setSelectedReport}
            />
          </div>
        )}
      </div>

      {isCreateModalOpen && createModalProjectId && (
        <ReportDialog title="Create new report" onClose={() => setIsCreateModalOpen(false)}>
          <ReportForm
            projectId={createModalProjectId}
            onClose={() => setIsCreateModalOpen(false)}
          />
        </ReportDialog>
      )}
    </>
  )
}

export default function ReportsPage() {
  return (
    <Suspense fallback={<div className="bg-white p-6 rounded-lg border border-slate-200 h-40 animate-pulse" />}>
      <ReportsPageContent />
    </Suspense>
  )
}
