'use client'

import Link from 'next/link'
import { ArrowUpRight } from 'lucide-react'
import { useDashboardStats } from '@/app/lib/queries'
import { buildDashboardKpiLinks } from '@/app/lib/ui-helpers'

interface StatCardProps {
  label: string
  value: number | string
  variant?: 'default' | 'critical' | 'info' | 'success'
  className?: string
  href?: string
  hint?: string
}

export function StatCard({ label, value, variant = 'default', className = '', href, hint }: StatCardProps) {
  const bgColor = {
    default: 'bg-white',
    critical: 'bg-severity-critical-soft/70',
    info: 'bg-primary/5',
    success: 'bg-severity-low-soft/70',
  }[variant]

  const textColor = {
    default: 'text-slate-900',
    critical: 'text-severity-critical',
    info: 'text-primary',
    success: 'text-severity-low',
  }[variant]

  const content = (
    <>
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <span className="text-xs font-semibold text-slate-600 truncate" title={label}>
          {label}
        </span>
        {href && (
          <ArrowUpRight
            className="w-3.5 h-3.5 text-slate-400 group-hover:text-primary shrink-0 transition-colors"
            aria-hidden="true"
          />
        )}
      </div>
      <div className={`text-2xl sm:text-3xl font-sans font-bold leading-none tabular-nums ${textColor}`}>
        {value}
      </div>
      {hint && <p className="mt-1.5 text-[11px] text-slate-500 truncate">{hint}</p>}
    </>
  )

  const baseClass = `px-4 py-3.5 sm:px-5 sm:py-4 rounded-lg border border-slate-200 flex flex-col justify-between min-w-0 transition-all ${bgColor} ${className}`

  if (href) {
    return (
      <Link
        href={href}
        className={`group ${baseClass} hover:border-primary/50 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary`}
      >
        {content}
      </Link>
    )
  }

  return <div className={baseClass}>{content}</div>
}

export function StatsCards() {
  const { data: stats, isLoading, isError } = useDashboardStats()

  if (isLoading) {
    return (
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="bg-white p-5 rounded-lg animate-pulse h-24 border border-slate-200" />
        ))}
      </div>
    )
  }

  if (isError) {
    return (
      <div className="bg-white p-4 rounded-lg border border-red-200 text-red-700 font-semibold text-xs sm:text-sm">
        Error loading dashboard metrics.
      </div>
    )
  }

  const kpiLinks = buildDashboardKpiLinks()

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
      <StatCard label="Active projects" value={stats?.active_projects ?? 0} href={kpiLinks.activeProjects} hint="View all sites" />
      <StatCard label="Critical risk" value={stats?.critical_risk_reports ?? 0} variant="critical" href={kpiLinks.criticalRisk} hint="High-priority reports" />
      <StatCard label="In review" value={stats?.reports_in_review ?? 0} variant="info" href={kpiLinks.inReview} hint="Pending engineer review" />
      <StatCard label="Completed" value={stats?.completed_repairs ?? 0} variant="success" href={kpiLinks.completed} hint="Verified reports" />
    </div>
  )
}
