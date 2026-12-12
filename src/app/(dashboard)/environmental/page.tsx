'use client'

import { Suspense, useEffect, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { useQueryClient } from '@tanstack/react-query'
import { MapPin, RefreshCw, FileText } from 'lucide-react'
import { useProjects, useRiskHotspots, useProfile } from '@/app/lib/queries'
import { hasCapability } from '@/app/lib/role-utils'
import { AccessDenied } from '@/components/shared/require-role'
import { EnvMap } from '@/components/environmental/env-map-lazy'
import { AnalysisPanel } from '@/components/environmental/analysis-panel'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import type { RiskHotspot } from '@/app/types'

function EnvironmentalPageContent() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const queryClient = useQueryClient()

  const { data: profile, isLoading: profileLoading } = useProfile()
  const { data: projects, isLoading, isError } = useProjects()

  const urlProjectId = searchParams.get('project') ?? ''
  const [projectId, setProjectId] = useState(urlProjectId)
  const [focusedHotspot, setFocusedHotspot] = useState<RiskHotspot | null>(null)
  const [expandedHotspotId, setExpandedHotspotId] = useState<string | null>(null)
  const [isRefreshing, setIsRefreshing] = useState(false)

  const { data: hotspots } = useRiskHotspots(projectId || undefined)

  const canViewEnv = hasCapability(profile?.role, 'dashboard:view') || hasCapability(profile?.role, 'envrisk:assess')

  // Keep projectId synced with URL param and fallback to first active project
  useEffect(() => {
    if (!projects || projects.length === 0) return
    if (urlProjectId && projects.some((p) => p.id === urlProjectId)) {
      if (projectId !== urlProjectId) setProjectId(urlProjectId)
      return
    }
    if (!projectId || !projects.some((p) => p.id === projectId)) {
      setProjectId(projects[0].id)
    }
  }, [urlProjectId, projectId, projects])

  const handleProjectChange = (nextId: string) => {
    setProjectId(nextId)
    setFocusedHotspot(null)
    setExpandedHotspotId(null)
    router.replace(`/environmental?project=${encodeURIComponent(nextId)}`, { scroll: false })
  }

  const selectedProject = useMemo(
    () => projects?.find((project) => project.id === projectId),
    [projects, projectId]
  )

  // Deduplicate sector hotspots by title + description (2.3.7)
  const uniqueHotspots = useMemo(() => {
    const seen = new Set<string>()
    return (hotspots ?? []).filter((h) => {
      const key = `${h.title.trim().toLowerCase()}|${(h.description ?? '').trim().toLowerCase()}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  }, [hotspots])

  if (profileLoading || isLoading) {
    return <div className="bg-white p-6 rounded-lg border border-slate-200 h-40 animate-pulse" />
  }

  if (profile && !canViewEnv) {
    return (
      <AccessDenied
        title="Environmental view restricted"
        message="Geohazard and environmental risk assessment is available to Structural Engineers and Administrators."
        returnHref="/document"
        returnLabel="Go to Documents"
      />
    )
  }

  if (isError) {
    return (
      <div className="bg-white p-6 rounded-lg border border-red-200 text-red-700 text-sm">
        Failed to load projects for environmental view.
      </div>
    )
  }

  if (!projects || projects.length === 0) {
    return (
      <div className="bg-white p-6 rounded-lg border border-slate-200 text-slate-600 text-sm">
        Add a project on the <Link href="/projects" className="text-primary font-semibold hover:underline">Projects</Link> page to begin environmental analysis.
      </div>
    )
  }

  const handleRefresh = async () => {
    setIsRefreshing(true)
    try {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['projects'] }),
        queryClient.invalidateQueries({ queryKey: ['risk-hotspots', projectId] }),
        queryClient.invalidateQueries({ queryKey: ['environmental-risk', projectId] }),
        queryClient.invalidateQueries({ queryKey: ['geospatial-zones', projectId] }),
      ])
    } finally {
      setTimeout(() => setIsRefreshing(false), 350)
    }
  }

  return (
    <div className="space-y-6 pb-8">
      {/* Header + Prominent Project Switcher */}
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            Environmental View
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Inspect mapped geohazards, fault proximity, and site suitability scores for the selected project.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="flex items-center gap-2 bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-700">
            <span>Project</span>
            <select
              value={projectId}
              onChange={(event) => handleProjectChange(event.target.value)}
              className="bg-transparent text-sm font-semibold text-slate-900 pr-7 py-1 outline-none max-w-[220px]"
            >
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </label>

          {projectId && (
            <Link
              href={`/reports?project=${encodeURIComponent(projectId)}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[40px]"
            >
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              Project reports
            </Link>
          )}

          <Button
            variant="outline"
            onClick={handleRefresh}
            disabled={isRefreshing}
            className="font-semibold text-xs px-3.5 h-10 border-slate-300"
          >
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            {isRefreshing ? 'Refreshing…' : 'Refresh'}
          </Button>
        </div>
      </div>

      {/* Map + Suitability Analysis */}
      {projectId && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.65fr_1fr] items-start">
          <EnvMap
            projectId={projectId}
            focusedHotspot={focusedHotspot}
            center={
              selectedProject?.longitude != null && selectedProject?.latitude != null
                ? [selectedProject.longitude, selectedProject.latitude]
                : undefined
            }
          />
          <AnalysisPanel projectId={projectId} />
        </div>
      )}

      {/* Interactive, Deduplicated Sector Risk Hotspots (2.3.7 & 2.3.8) */}
      <section className="bg-white p-5 sm:p-6 rounded-lg border border-slate-200 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Sector Risk Hotspots ({uniqueHotspots.length})
            </h2>
            <p className="text-xs text-slate-500">
              Click any hotspot card to expand full notes and focus it on the hazard map above.
            </p>
          </div>
        </div>

        {uniqueHotspots.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {uniqueHotspots.map((hotspot) => {
              const isExpanded = expandedHotspotId === hotspot.id
              const hasCoords = hotspot.latitude != null && hotspot.longitude != null
              return (
                <button
                  key={hotspot.id}
                  type="button"
                  onClick={() => {
                    setExpandedHotspotId(isExpanded ? null : hotspot.id)
                    if (hasCoords) setFocusedHotspot(hotspot)
                  }}
                  aria-expanded={isExpanded}
                  className={`text-left flex flex-col gap-2.5 rounded-lg border p-4 transition-all hover:-translate-y-0.5 ${
                    isExpanded
                      ? 'bg-primary/5 border-primary/40'
                      : 'bg-slate-50/70 border-slate-200 hover:bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex justify-between items-start gap-2 w-full">
                    <span className="text-sm font-semibold text-slate-900">{hotspot.title}</span>
                    <StatusBadge status={hotspot.severity} />
                  </div>
                  <p className={`text-xs text-slate-600 leading-relaxed ${isExpanded ? '' : 'line-clamp-2'}`}>
                    {hotspot.description || 'No detailed notes recorded for this sector.'}
                  </p>
                  <div className="mt-auto pt-1 flex items-center justify-between text-[11px] font-semibold text-primary">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3 h-3" aria-hidden="true" />
                      {hasCoords ? 'Click to focus on map' : 'No map coordinates'}
                    </span>
                    <span className="text-slate-500">{isExpanded ? 'Hide' : 'Details'}</span>
                  </div>
                </button>
              )
            })}
          </div>
        ) : (
          <p className="text-xs text-slate-500">
            No sector risk hotspots recorded for {selectedProject?.name ?? 'this project'}.
          </p>
        )}
      </section>
    </div>
  )
}

export default function EnvironmentalPage() {
  return (
    <Suspense fallback={<div className="bg-white p-6 rounded-lg border border-slate-200 h-40 animate-pulse" />}>
      <EnvironmentalPageContent />
    </Suspense>
  )
}
