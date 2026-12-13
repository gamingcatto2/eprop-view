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
import { SiteList } from '@/components/dashboard/site-list'
import { StatusBadge } from '@/components/shared/status-badge'
import { toolbarSelectClass } from '@/components/ui/field'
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
        className="bg-white rounded-lg h-80 animate-pulse border border-slate-200"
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

  const toolbarLink =
    'inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors min-h-10'

  const actionRequired = movement?.filter((row) => row.classification === 'action_required').length ?? 0

  return (
    <div className="space-y-6 pb-8">
      {/* Scope bar: one project selector drives every panel on the page. */}
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 2xl:flex-row 2xl:items-center 2xl:justify-between">
        <p className="text-sm text-slate-700">
          Showing{' '}
          <strong className="font-semibold text-slate-900">{selectedProject?.name ?? 'all projects'}</strong>. The
          map, sites, maintenance, hotspots and trend all follow this choice.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <label
            htmlFor="dashboard-project-scope"
            className="flex items-center gap-2 rounded-md border border-input bg-white pl-3 text-sm font-medium text-slate-700 min-h-10"
          >
            <span>Project</span>
            <select
              id="dashboard-project-scope"
              value={effectiveProjectId ?? 'all'}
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

          {effectiveProjectId && (
            <>
              <Link href={scopedEnvHref} className={toolbarLink}>
                <Map className="w-4 h-4" aria-hidden="true" />
                Hazard map
              </Link>
              <Link href={scopedReportsHref} className={toolbarLink}>
                <FileText className="w-4 h-4" aria-hidden="true" />
                Reports
              </Link>
              <Link href={scopedDocsHref} className={toolbarLink}>
                <Camera className="w-4 h-4" aria-hidden="true" />
                Documents
              </Link>
            </>
          )}
          {canExport && (
            <button
              id="export-maintenance"
              type="button"
              onClick={handleExportMaintenance}
              disabled={exportingMaintenance}
              className={`${toolbarLink} disabled:opacity-60`}
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              {exportingMaintenance ? 'Exporting…' : 'Maintenance CSV'}
            </button>
          )}
          {isAdmin && (
            <Link
              href="/projects?create=1"
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3.5 text-sm font-semibold text-white hover:bg-primary/90 transition-colors min-h-10"
            >
              <FolderPlus className="w-4 h-4" aria-hidden="true" />
              New project
            </Link>
          )}
        </div>
      </div>

      {exportError && (
        <p role="alert" className="text-sm font-medium text-severity-critical bg-severity-critical-soft border border-red-300 rounded-md px-3.5 py-2.5">
          {exportError}
        </p>
      )}

      {/* Row 1: KPIs for the selected scope. */}
      {effectiveProjectId ? (
        <ProjectKpis projectId={effectiveProjectId} projectStatus={selectedProject?.status} />
      ) : (
        <AllProjectsKpis />
      )}

      {/* Row 2: map and the site list share one height, so neither column runs on. */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[2fr_1fr]">
        <section aria-labelledby="dashboard-map-title" className="flex h-[460px] min-w-0 flex-col overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
            <div>
              <h2 id="dashboard-map-title" className="text-sm font-semibold text-slate-900">Site and hazard map</h2>
              <p className="text-xs text-slate-600">Select a pin, or a site in the list, for its shortcuts.</p>
            </div>
            <Link href={scopedEnvHref} className="text-sm font-semibold text-primary-strong hover:underline">
              Open full hazard map
            </Link>
          </div>
          <div className="min-h-0 flex-1">
            <GeospatialMap projectId={effectiveProjectId} />
          </div>
        </section>

        <div className="h-[460px] min-w-0">
          <SiteList selectedId={effectiveProjectId} onSelect={handleProjectChange} />
        </div>
      </div>

      {/* Row 3: what needs doing, next to where problems were found. */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2 items-start">
        <div id="maintenance-panel" className="min-w-0 rounded-lg border border-slate-200 bg-white p-5">
          <MaintenanceTable projectId={effectiveProjectId} />
        </div>
        <div id="hotspot-panel" className="min-w-0">
          <RiskHotspots projectId={effectiveProjectId} />
        </div>
      </div>

      {/* Row 4: trends and structural movement. */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2 items-start">
        <DamageTrendChart
          projectId={effectiveProjectId}
          projectName={selectedProject?.name}
          className="h-80"
        />

        <section aria-labelledby="movement-title" className="min-w-0 space-y-3 rounded-lg border border-slate-200 bg-white p-5">
          <div>
            <h2 id="movement-title" className="text-sm font-semibold text-slate-900">Building tilt and settlement</h2>
            <p className="mt-0.5 text-xs text-slate-600">
              Latest inclination and foundation movement checks.{' '}
              <span className="tabular-nums">{actionRequired}</span> {actionRequired === 1 ? 'needs' : 'need'} engineer action.
            </p>
          </div>
          {movementError ? (
            <p role="alert" className="text-sm text-severity-critical">
              Movement readings unavailable.
            </p>
          ) : !movement?.length ? (
            <p className="text-sm text-slate-600">No tilt or settlement measurements recorded yet.</p>
          ) : (
            <ul className="max-h-60 divide-y divide-slate-100 overflow-y-auto scrollbar-thin">
              {movement.map((row) => (
                <li key={row.building_id} className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-slate-900">{row.building_name}</div>
                    <div className="text-xs text-slate-600 tabular-nums">
                      Tilt {row.tilt_mm_per_m != null ? `${row.tilt_mm_per_m} mm/m` : 'not measured'} · Settlement{' '}
                      {row.differential_settlement_mm != null ? `${row.differential_settlement_mm} mm` : 'not measured'}
                    </div>
                  </div>
                  <StatusBadge
                    status={row.classification === 'action_required' ? 'critical' : row.classification === 'monitor' ? 'moderate' : 'low'}
                    label={row.classification === 'action_required' ? 'Action required' : row.classification === 'monitor' ? 'Monitor' : 'Within limits'}
                    className="shrink-0"
                  />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <div
          className="bg-white rounded-lg h-80 animate-pulse border border-slate-200"
          aria-busy="true"
          aria-label="Loading dashboard"
        />
      }
    >
      <DashboardPageContent />
    </Suspense>
  )
}
