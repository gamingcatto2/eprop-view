'use client'

import { Suspense, useEffect, useMemo, useState } from 'react'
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
import type { Report } from '@/app/types'

type StatusFilter = 'all' | 'open' | 'in_review' | 'critical' | 'completed'

function ReportsPageContent() {
  const searchParams = useSearchParams()
  const router = useRouter()

  const { data: profile, isLoading: profileLoading } = useProfile()
  const { data: projects, isLoading, isError } = useProjects()

  const urlProjectId = searchParams.get('project') ?? 'all'
  const urlStatus = (searchParams.get('status') ?? 'all') as StatusFilter

  const [projectId, setProjectId] = useState<string>(urlProjectId || 'all')
  const [statusQuickFilter, setStatusQuickFilter] = useState<StatusFilter>(
    ['open', 'in_review', 'critical', 'completed'].includes(urlStatus) ? urlStatus : 'all'
  )
  const [activeTab, setActiveTab] = useState<'reports' | 'backup'>('reports')

  const { filters, update, reset } = useReportFilters()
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

  // Sync URL query param changes
  useEffect(() => {
    const nextProject = searchParams.get('project') ?? 'all'
    if (nextProject !== projectId) {
      setProjectId(nextProject)
    }
    const nextStatus = (searchParams.get('status') ?? 'all') as StatusFilter
    if (['all', 'open', 'in_review', 'critical', 'completed'].includes(nextStatus)) {
      setStatusQuickFilter(nextStatus)
    }
  }, [searchParams, projectId])

  const handleProjectChange = (nextProjectId: string) => {
    setProjectId(nextProjectId)
    const params = new URLSearchParams(searchParams.toString())
    if (nextProjectId === 'all') {
      params.delete('project')
    } else {
      params.set('project', nextProjectId)
    }
    const qs = params.toString()
    router.replace(qs ? `/reports?${qs}` : '/reports', { scroll: false })
  }

  const baseFilteredReports = useMemo(() => filterReports(reports, filters), [reports, filters])

  const visibleReports = useMemo(() => {
    if (statusQuickFilter === 'all') return baseFilteredReports
    return baseFilteredReports.filter((r) => r.status === statusQuickFilter)
  }, [baseFilteredReports, statusQuickFilter])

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
        {/* Header + Project Switcher + Direct CSV Downloads */}
        <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 2xl:flex-row 2xl:items-end 2xl:justify-between">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              Inspection Reports
            </h1>
            <p className="mt-1 max-w-prose text-sm text-slate-600">
              Viewing: <strong className="font-semibold text-slate-800">{selectedProjectName}</strong> — review findings, filter by status, or download CSV records.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label htmlFor="report-project" className="flex items-center gap-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg px-3 py-1">
              <span>Project</span>
              <select
                id="report-project"
                value={projectId}
                onChange={(event) => handleProjectChange(event.target.value)}
                className="h-8 max-w-[200px] truncate bg-transparent pr-6 text-sm font-semibold text-slate-900 outline-none"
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
                  variant="outline"
                  disabled={exportingType !== null}
                  onClick={handleExportReportsCsv}
                  className="h-10 px-3.5 text-xs font-semibold border-slate-300"
                >
                  <Download className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                  {exportingType === 'reports' ? 'Downloading…' : 'Export Reports CSV'}
                </Button>
                <Button
                  variant="outline"
                  disabled={exportingType !== null}
                  onClick={handleExportDetectionsCsv}
                  className="h-10 px-3.5 text-xs font-semibold border-slate-300"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                  {exportingType === 'detections' ? 'Downloading…' : 'Detections CSV'}
                </Button>
              </>
            )}

            {canCreateReport && createModalProjectId && (
              <Button
                onClick={() => setIsCreateModalOpen(true)}
                className="h-10 px-4 text-xs font-semibold"
              >
                <Plus className="w-4 h-4 mr-1.5" aria-hidden="true" />
                New report
              </Button>
            )}
          </div>
        </div>

        {/* Admin Tab Switcher: Inspection Reports | Backup & Import (moved from Settings) */}
        {isAdmin && (
          <nav aria-label="Reports sections" className="flex gap-1 border-b border-slate-200">
            <button
              type="button"
              onClick={() => setActiveTab('reports')}
              className={`-mb-px inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm transition-colors ${
                activeTab === 'reports'
                  ? 'border-primary font-semibold text-primary'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileText className="w-4 h-4" />
              <span>Inspection reports ({baseFilteredReports.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('backup')}
              className={`-mb-px inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm transition-colors ${
                activeTab === 'backup'
                  ? 'border-primary font-semibold text-primary'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <Database className="w-4 h-4" />
              <span>Export / import records</span>
            </button>
          </nav>
        )}

        {exportError && (
          <p role="alert" className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-2.5">
            {exportError}
          </p>
        )}

        {activeTab === 'backup' && isAdmin ? (
          <BackupRestore />
        ) : (
          <>
            <ReportFilters
              filters={filters}
              onChange={update}
              onReset={() => {
                reset()
                setStatusQuickFilter('all')
              }}
              resultCount={visibleReports.length}
            />

            {/* Clickable Status Summary Cards (2.4.3) */}
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4" role="group" aria-label="Filter reports by status">
              {[
                { key: 'open' as const, label: 'Open logs', value: reportStats.open, tone: 'text-slate-900' },
                { key: 'in_review' as const, label: 'Pending review', value: reportStats.in_review, tone: 'text-primary' },
                { key: 'critical' as const, label: 'Critical priority', value: reportStats.critical, tone: 'text-red-700' },
                { key: 'completed' as const, label: 'Verified complete', value: reportStats.completed, tone: 'text-emerald-700' },
              ].map((tile) => {
                const isSelected = statusQuickFilter === tile.key
                return (
                  <button
                    key={tile.key}
                    type="button"
                    onClick={() => setStatusQuickFilter(isSelected ? 'all' : tile.key)}
                    aria-pressed={isSelected}
                    className={`text-left min-w-0 rounded-lg border px-4 py-3.5 transition-all hover:-translate-y-0.5 ${
                      isSelected
                        ? 'bg-primary/5 border-primary ring-1 ring-primary/30'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-slate-600">{tile.label}</span>
                      {isSelected && (
                        <span className="text-[10px] font-semibold text-primary">Filtered</span>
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
          </>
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
