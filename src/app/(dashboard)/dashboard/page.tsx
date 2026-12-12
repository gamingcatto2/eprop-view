'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Download, FolderPlus, FileText, Camera, Map } from 'lucide-react'
import { useDashboardStats, useProfile, useSettlementOverview } from '@/app/lib/queries'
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

function ConnectionStatus({
  isLoading,
  isError,
}: {
  isLoading: boolean
  isError: boolean
}) {
  const state = isError
    ? { label: 'Data unavailable', dot: 'bg-red-500', text: 'text-red-700' }
    : isLoading
      ? { label: 'Loading data', dot: 'bg-slate-400', text: 'text-slate-600' }
      : { label: 'Live database connected', dot: 'bg-emerald-500', text: 'text-emerald-700' }

  return (
    <div className="flex items-center justify-between gap-3 bg-white rounded-lg border border-slate-200 px-4 py-3">
      <span className="text-xs font-semibold text-slate-500">System status</span>
      <span className="flex items-center gap-2">
        <span className={`h-2 w-2 rounded-full ${state.dot}`} aria-hidden="true" />
        <span className={`text-xs font-semibold ${state.text}`} role="status">
          {state.label}
        </span>
      </span>
    </div>
  )
}

export default function DashboardPage() {
  const { data: profile, isLoading: profileLoading } = useProfile()
  const { data: movement, isError: movementError } = useSettlementOverview()
  const { data: stats, isLoading: statsLoading, isError: statsError } = useDashboardStats()
  const [exportingMaintenance, setExportingMaintenance] = useState(false)
  const [exportError, setExportError] = useState('')

  const canViewDashboard = hasCapability(profile?.role, 'dashboard:view')
  const canExport = hasCapability(profile?.role, 'report:export')
  const isAdmin = profile?.role === 'admin'

  const handleExportMaintenance = async () => {
    setExportingMaintenance(true)
    setExportError('')
    try {
      const payload = await exportMaintenanceCsv(null)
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

  const value = (
    key: 'active_projects' | 'critical_risk_reports' | 'reports_in_review' | 'completed_repairs'
  ) => (statsLoading ? '—' : (stats?.[key] ?? 0))

  const kpiLinks = buildDashboardKpiLinks()

  return (
    <div className="space-y-6 pb-8">
      {/* Header + Quick-Action Shortcuts */}
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            Operations Dashboard
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Site risk overview, mapped projects, maintenance priorities, and inspection trends.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <Link
              href="/projects?create=1"
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-white hover:bg-primary/90 transition-colors min-h-[40px]"
            >
              <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" />
              New project
            </Link>
          )}
          <Link
            href="/environmental"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors min-h-[40px]"
          >
            <Map className="w-3.5 h-3.5" aria-hidden="true" />
            Environmental view
          </Link>
          <Link
            href="/reports"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors min-h-[40px]"
          >
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            Reports
          </Link>
          <Link
            href="/document"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors min-h-[40px]"
          >
            <Camera className="w-3.5 h-3.5" aria-hidden="true" />
            Documents
          </Link>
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

      {/* Top Row: 4 Clickable KPI Stat Cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard
          label="Active projects"
          value={value('active_projects')}
          href={kpiLinks.activeProjects}
          hint="Manage monitored sites"
        />
        <StatCard
          label="Critical risk"
          value={value('critical_risk_reports')}
          variant="critical"
          href={kpiLinks.criticalRisk}
          hint="Reports flagged critical"
        />
        <StatCard
          label="In review"
          value={value('reports_in_review')}
          variant="info"
          href={kpiLinks.inReview}
          hint="Pending engineer review"
        />
        <StatCard
          label="Completed"
          value={value('completed_repairs')}
          variant="success"
          href={kpiLinks.completed}
          hint="Verified & closed"
        />
      </div>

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
                href="/environmental"
                className="text-xs font-semibold text-primary hover:underline"
              >
                Open full hazard map &rarr;
              </Link>
            </div>
            <div className="h-[440px] sm:h-[480px]">
              <GeospatialMap />
            </div>
          </section>

          <DamageTrendChart className="h-72 sm:h-80" />
        </div>

        {/* Right Column: Maintenance Priority FIRST, then Sector Hotspots, then Movement */}
        <div className="space-y-6 min-w-0">
          <div className="bg-white rounded-lg border border-slate-200 p-5">
            <MaintenanceTable />
          </div>

          <RiskHotspots />

          <section aria-label="Building movement" className="bg-white rounded-lg border border-slate-200 p-5 space-y-2">
            <h2 className="text-sm font-semibold text-slate-900">Tilt &amp; settlement summary</h2>
            {movementError ? (
              <p role="alert" className="text-xs text-red-700">
                Movement readings unavailable.
              </p>
            ) : (
              <>
                <p className="text-xs font-semibold text-slate-700">
                  {movement?.filter((row) => row.classification === 'action_required').length ?? 0} buildings requiring assessment
                </p>
                {!movement?.length && (
                  <p className="text-xs text-slate-500">No tilt or settlement measurements recorded yet.</p>
                )}
                {movement?.map((row) => (
                  <p key={row.building_id} className="text-xs text-slate-600">
                    <span className="font-semibold text-slate-800">{row.building_name}</span>:{' '}
                    {row.classification.replaceAll('_', ' ')} · tilt {row.tilt_mm_per_m ?? 'n/a'} mm/m · settlement{' '}
                    {row.differential_settlement_mm ?? 'n/a'} mm
                  </p>
                ))}
              </>
            )}
          </section>

          <ConnectionStatus isLoading={statsLoading} isError={statsError} />
        </div>
      </div>
    </div>
  )
}
