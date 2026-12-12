'use client'

import { Suspense, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Download, FolderPlus, FileText, Camera, Map } from 'lucide-react'
import {
  useDashboardStats,
  useProfile,
  useProjects,
  useReports,
  useSettlementOverview,
} from '@/app/lib/queries'
import { hasCapability } from '@/app/lib/role-utils'
import { AccessDenied } from '@/components/shared/require-role'
import { StatCard } from '@/components/dashboard/stats-cards'
import { DamageTrendChart } from '@/components/dashboard/damage-trend-chart-lazy'
import { GeospatialMap } from '@/components/dashboard/geospatial-map-lazy'
import { MaintenanceTable } from '@/components/dashboard/maintenance-table'
import { RiskHotspots } from '@/components/dashboard/risk-hotspots'
import { exportMaintenanceCsv } from '@/app/actions/export'
import { downloadCsv } from '@/components/shared/report-filters'
import { buildDashboardKpiLinks } from '@/app/lib/ui-helpers'
import type { ProjectStatus } from '@/app/types'

type KpiValue = number | '—'

interface KpiValues {
  activeProjects: KpiValue
  critical: KpiValue
  inReview: KpiValue
  completed: KpiValue
}

const LOADING_KPIS: KpiValues = { activeProjects: '—', critical: '—', inReview: '—', completed: '—' }

function KpiRow({ values, projectId }: { values: KpiValues; projectId?: string }) {
  const kpiLinks = buildDashboardKpiLinks(projectId)
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      <StatCard
        label="Active projects"
        value={values.activeProjects}
        href={kpiLinks.activeProjects}
        hint="Manage monitored sites"
      />
      <StatCard
        label="Critical risk"
        value={values.critical}
        variant="critical"
        href={kpiLinks.criticalRisk}
        hint="Reports flagged critical"
      />
      <StatCard
        label="In review"
        value={values.inReview}
        variant="info"
        href={kpiLinks.inReview}
        hint="Pending engineer review"
      />
      <StatCard
        label="Completed"
        value={values.completed}
        variant="success"
        href={kpiLinks.completed}
        hint="Verified & closed"
      />
    </div>
  )
}

/** Portfolio-wide KPIs from the unscoped `get_dashboard_stats` RPC. */
function AllProjectsKpis() {
  const { data: stats, isLoading } = useDashboardStats()
  if (isLoading) return <KpiRow values={LOADING_KPIS} />
  return (
    <KpiRow
      values={{
        activeProjects: stats?.active_projects ?? 0,
        critical: stats?.critical_risk_reports ?? 0,
        inReview: stats?.reports_in_review ?? 0,
        // The card links to completed *reports*; `completed_repairs` counts
        // maintenance tasks, which disagreed with the link and the project view.
        completed: stats?.total_completed_reports ?? 0,
      }}
    />
  )
}

/**
 * KPIs for one project, counted client-side from that project's reports.
 * Mounted only while a project is selected, so "All projects" never fetches
 * every report just to count them.
 */
function ProjectKpis({ projectId, projectStatus }: { projectId: string; projectStatus?: ProjectStatus }) {
  const { data: reports, isLoading } = useReports(projectId)
  const values = useMemo<KpiValues>(() => {
    if (isLoading || !projectStatus) return LOADING_KPIS
    const counts = { critical: 0, in_review: 0, completed: 0, open: 0 }
    for (const report of reports ?? []) {
      if (report.status in counts) counts[report.status] += 1
    }
    return {
      activeProjects: projectStatus === 'active' ? 1 : 0,
      critical: counts.critical,
      inReview: counts.in_review,
      completed: counts.completed,
    }
  }, [isLoading, reports, projectStatus])
  return <KpiRow values={values} projectId={projectId} />
}

function DashboardPageContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  // The URL is the single source of truth for the selected project; no local
  // mirror, so changing project never renders the previous scope for a frame.
  const projectId = searchParams.get('project') ?? 'all'

  const { data: profile, isLoading: profileLoading } = useProfile()
  const { data: projects } = useProjects()

  const effectiveProjectId = useMemo(() => {
    if (!projectId || projectId === 'all') return undefined
    if (projects && !projects.some((p) => p.id === projectId)) return undefined
    return projectId
  }, [projectId, projects])

  const selectedProject = useMemo(
    () => (effectiveProjectId ? projects?.find((p) => p.id === effectiveProjectId) : undefined),
    [effectiveProjectId, projects]
  )

  const handleProjectChange = (nextId: string) => {
    const params = new URLSearchParams(searchParams.toString())
    if (!nextId || nextId === 'all') {
      params.delete('project')
    } else {
      params.set('project', nextId)
    }
    const qs = params.toString()
    router.replace(qs ? `/dashboard?${qs}` : '/dashboard', { scroll: false })
  }

  const { data: movement, isError: movementError } = useSettlementOverview(effectiveProjectId)
  const [exportingMaintenance, setExportingMaintenance] = useState(false)
  const [exportError, setExportError] = useState('')

  const canViewDashboard = hasCapability(profile?.role, 'dashboard:view')
  const canExport = hasCapability(profile?.role, 'report:export')
  const isAdmin = profile?.role === 'admin'

  const handleExportMaintenance = async () => {
    setExportingMaintenance(true)
    setExportError('')
    try {
      const payload = await exportMaintenanceCsv(effectiveProjectId ?? null)
      downloadCsv(payload.filename, payload.csv)
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Failed to export maintenance CSV.')
    } finally {
      setExportingMaintenance(false)
    }
  }

  if (profileLoading) {
    return (
      <div
        className="bg-white p-6 sm:p-10 rounded-lg h-80 animate-pulse border border-slate-200"
        aria-busy="true"
        aria-label="Loading dashboard"
      />
    )
  }

  if (profile && !canViewDashboard) {
    return (
      <AccessDenied
        title="Dashboard access restricted"
        message="The overview dashboard is available to structural engineers and administrators. Inspectors can submit findings in the Documents vault."
        returnHref="/document"
        returnLabel="Go to Documents"
      />
    )
  }

  const scopedEnvHref = effectiveProjectId
    ? `/environmental?project=${encodeURIComponent(effectiveProjectId)}`
    : '/environmental'
  const scopedReportsHref = effectiveProjectId
    ? `/reports?project=${encodeURIComponent(effectiveProjectId)}`
    : '/reports'
  const scopedDocsHref = effectiveProjectId
    ? `/document?project=${encodeURIComponent(effectiveProjectId)}`
    : '/document'

  return (
    <div className="space-y-6 pb-8">
      {/* Context, Unified Project Scope Filter & Quick-Action Shortcuts */}
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 2xl:flex-row 2xl:items-center 2xl:justify-between">
        <p className="text-sm text-slate-600">
          Viewing:{' '}
          <strong className="font-semibold text-slate-900">
            {selectedProject?.name ?? 'All projects'}
          </strong>{' '}
          — map, severity trend, maintenance queue, and hotspots sync to this scope.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <label
            htmlFor="dashboard-project-scope"
            className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 min-h-[40px]"
          >
            <span>Project</span>
            <select
              id="dashboard-project-scope"
              value={effectiveProjectId ?? 'all'}
              onChange={(event) => handleProjectChange(event.target.value)}
              className="h-7 max-w-[200px] truncate bg-transparent pr-6 text-xs sm:text-sm font-semibold text-slate-900 outline-none"
            >
              <option value="all">All projects ({projects?.length ?? 0})</option>
              {(projects ?? []).map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </label>

          {isAdmin && (
            <Link
              href="/projects?create=1"
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-white hover:bg-primary/90 transition-colors min-h-[40px]"
            >
              <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" />
              New project
            </Link>
          )}
          {effectiveProjectId && (
            <>
              <Link
                href={scopedEnvHref}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors min-h-[40px]"
              >
                <Map className="w-3.5 h-3.5" aria-hidden="true" />
                Environmental view
              </Link>
              <Link
                href={scopedReportsHref}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors min-h-[40px]"
              >
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                Reports
              </Link>
              <Link
                href={scopedDocsHref}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors min-h-[40px]"
              >
                <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                Documents
              </Link>
            </>
          )}
          {canExport && (
            <button
              type="button"
              onClick={handleExportMaintenance}
              disabled={exportingMaintenance}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors min-h-[40px] disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              {exportingMaintenance ? 'Exporting…' : 'Maintenance CSV'}
            </button>
          )}
        </div>
      </div>

      {exportError && (
        <p role="alert" className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
          {exportError}
        </p>
      )}

      {/* Top Row: 4 Clickable KPI Stat Cards, scoped to the selected project */}
      {effectiveProjectId ? (
        <ProjectKpis projectId={effectiveProjectId} projectStatus={selectedProject?.status} />
      ) : (
        <AllProjectsKpis />
      )}

      {/* Main Bento Grid: Map + Trend on Left, Maintenance + Hotspots on Right */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.55fr_1fr] items-start">
        {/* Left Column: Geospatial Map + Damage Severity Trend */}
        <div className="space-y-6 min-w-0">
          <section className="bg-white rounded-lg border border-slate-200 overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Site & hazard map</h2>
                <p className="text-xs text-slate-500">
                  Click any blue project pin for quick links to its hazard map and reports.
                </p>
              </div>
              <Link
                href={scopedEnvHref}
                className="text-xs font-semibold text-primary hover:underline"
              >
                Open full hazard map &rarr;
              </Link>
            </div>
            <div className="h-[440px] sm:h-[480px]">
              <GeospatialMap projectId={effectiveProjectId} />
            </div>
          </section>

          <DamageTrendChart
            projectId={effectiveProjectId}
            projectName={selectedProject?.name}
            className="h-72 sm:h-80"
          />
        </div>

        {/* Right Column: Maintenance Priority FIRST, then Sector Hotspots, then Movement */}
        <div className="space-y-6 min-w-0">
          <div className="bg-white rounded-lg border border-slate-200 p-5">
            <MaintenanceTable projectId={effectiveProjectId} />
          </div>

          <RiskHotspots projectId={effectiveProjectId} />

          <section aria-label="Building movement" className="bg-white rounded-lg border border-slate-200 p-5 space-y-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Building tilt &amp; settlement</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Latest structural inclination and foundation movement checks ({movement?.filter((row) => row.classification === 'action_required').length ?? 0} requiring engineer action).
              </p>
            </div>
            {movementError ? (
              <p role="alert" className="text-xs text-red-700">
                Movement readings unavailable.
              </p>
            ) : !movement?.length ? (
              <p className="text-xs text-slate-500">No tilt or settlement measurements recorded yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {movement.map((row) => {
                  const badgeStyle =
                    row.classification === 'action_required'
                      ? 'bg-red-50 text-red-700 border-red-200'
                      : row.classification === 'monitor'
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  return (
                    <li key={row.building_id} className="py-2 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 truncate">{row.building_name}</div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          Tilt: {row.tilt_mm_per_m != null ? `${row.tilt_mm_per_m} mm/m` : 'Not measured'} · Settlement:{' '}
                          {row.differential_settlement_mm != null ? `${row.differential_settlement_mm} mm` : 'Not measured'}
                        </div>
                      </div>
                      <span className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-semibold capitalize ${badgeStyle}`}>
                        {row.classification.replaceAll('_', ' ')}
                      </span>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <div
          className="bg-white p-6 sm:p-10 rounded-lg h-80 animate-pulse border border-slate-200"
          aria-busy="true"
          aria-label="Loading dashboard"
        />
      }
    >
      <DashboardPageContent />
    </Suspense>
  )
}
