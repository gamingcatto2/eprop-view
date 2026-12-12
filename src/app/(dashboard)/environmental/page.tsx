'use client'

import { Suspense, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { useQueryClient } from '@tanstack/react-query'
import { MapPin, RefreshCw, FileText, Layers } from 'lucide-react'
import { useProjects, useRiskHotspots, useProfile } from '@/app/lib/queries'
import { hasCapability } from '@/app/lib/role-utils'
import { AccessDenied } from '@/components/shared/require-role'
import { EnvMap } from '@/components/environmental/env-map-lazy'
import { AnalysisPanel } from '@/components/environmental/analysis-panel'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import type { RiskHotspot } from '@/app/types'

// ── Last viewed project, remembered in localStorage ─────────────────────────
const LAST_PROJECT_KEY = 'eprop:lastEnvProject'
const lastProjectListeners = new Set<() => void>()

function subscribeLastProject(onChange: () => void) {
  lastProjectListeners.add(onChange)
  const onStorage = (event: StorageEvent) => {
    if (event.key === LAST_PROJECT_KEY) onChange()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    lastProjectListeners.delete(onChange)
    window.removeEventListener('storage', onStorage)
  }
}

function readLastProject(): string | null {
  try {
    return window.localStorage.getItem(LAST_PROJECT_KEY)
  } catch {
    return null
  }
}

function saveLastProject(projectId: string) {
  try {
    window.localStorage.setItem(LAST_PROJECT_KEY, projectId)
  } catch {
    // Storage unavailable (private mode / quota); the URL still carries the project.
  }
  lastProjectListeners.forEach((listener) => listener())
}

// ── Hotspot grouping: identical title + description become one card ─────────
type HotspotGroup = { key: string; hotspot: RiskHotspot; count: number }

const SEVERITY_RANK: Record<RiskHotspot['severity'], number> = { low: 0, moderate: 1, critical: 2 }

function groupHotspots(hotspots: RiskHotspot[]): HotspotGroup[] {
  const groups = new Map<string, HotspotGroup>()
  hotspots.forEach((hotspot) => {
    const key = `${hotspot.title.trim().toLowerCase()}|${(hotspot.description ?? '').trim().toLowerCase()}`
    const existing = groups.get(key)
    if (!existing) {
      groups.set(key, { key, hotspot, count: 1 })
      return
    }
    existing.count += 1
    // Represent the group by its most severe record, preferring one with map coordinates.
    const current = existing.hotspot
    const hasCoords = (h: RiskHotspot) => h.latitude != null && h.longitude != null
    const better =
      SEVERITY_RANK[hotspot.severity] > SEVERITY_RANK[current.severity] ||
      (SEVERITY_RANK[hotspot.severity] === SEVERITY_RANK[current.severity] && hasCoords(hotspot) && !hasCoords(current))
    if (better) existing.hotspot = hotspot
  })
  return [...groups.values()]
}

function EnvironmentalPageContent() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const queryClient = useQueryClient()

  const { data: profile, isLoading: profileLoading } = useProfile()
  const { data: projects, isLoading, isError } = useProjects()

  const urlProjectId = searchParams.get('project') ?? ''
  const lastProjectId = useSyncExternalStore(subscribeLastProject, readLastProject, () => null)
  const [focusedHotspot, setFocusedHotspot] = useState<RiskHotspot | null>(null)
  const [expandedGroupKey, setExpandedGroupKey] = useState<string | null>(null)
  const [isRefreshing, setIsRefreshing] = useState(false)

  // ?project= first, then the remembered project (if it still exists), else none → picker.
  const effectiveProjectId = useMemo(() => {
    if (!projects) return ''
    if (urlProjectId && projects.some((p) => p.id === urlProjectId)) return urlProjectId
    if (lastProjectId && projects.some((p) => p.id === lastProjectId)) return lastProjectId
    return ''
  }, [urlProjectId, lastProjectId, projects])

  const urlProjectMissing = Boolean(projects && urlProjectId && !projects.some((p) => p.id === urlProjectId))

  useEffect(() => {
    if (effectiveProjectId && effectiveProjectId !== readLastProject()) saveLastProject(effectiveProjectId)
  }, [effectiveProjectId])

  const { data: hotspots } = useRiskHotspots(effectiveProjectId || undefined, {
    enabled: Boolean(effectiveProjectId),
  })

  const canViewEnv = hasCapability(profile?.role, 'dashboard:view') || hasCapability(profile?.role, 'envrisk:assess')

  const handleProjectChange = (nextId: string) => {
    setFocusedHotspot(null)
    setExpandedGroupKey(null)
    saveLastProject(nextId)
    router.replace(`/environmental?project=${encodeURIComponent(nextId)}`, { scroll: false })
  }

  const selectedProject = useMemo(
    () => projects?.find((project) => project.id === effectiveProjectId),
    [projects, effectiveProjectId]
  )

  const hotspotGroups = useMemo(() => groupHotspots(hotspots ?? []), [hotspots])
  const totalRecords = hotspots?.length ?? 0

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

  // No project chosen yet: show a picker and load no hazard data.
  if (!effectiveProjectId) {
    return (
      <div className="space-y-5 pb-8">
        <div className="border-b border-slate-200 pb-4 space-y-1">
          <h2 className="text-sm font-semibold text-slate-900">Choose a project</h2>
          <p className="text-sm text-slate-600">
            Pick a project to see its mapped hazards, nearest fault and site risk score.
          </p>
          {urlProjectMissing && (
            <p role="status" className="text-xs font-semibold text-amber-700">
              The project in the link was not found or is archived.
            </p>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {projects.map((project) => (
            <div
              key={project.id}
              className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4"
            >
              <div className="space-y-1 min-w-0">
                <h3 className="text-sm font-semibold text-slate-900 truncate">{project.name}</h3>
                <p className="flex items-center gap-1 text-xs text-slate-500">
                  <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">{project.location || 'No location recorded'}</span>
                </p>
              </div>
              <Button
                type="button"
                onClick={() => handleProjectChange(project.id)}
                className="mt-auto font-semibold text-xs min-h-[38px]"
              >
                <Layers className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                View hazards
              </Button>
            </div>
          ))}
        </div>
      </div>
    )
  }

  const handleRefresh = async () => {
    setIsRefreshing(true)
    try {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['projects'] }),
        queryClient.invalidateQueries({ queryKey: ['risk-hotspots', effectiveProjectId] }),
        queryClient.invalidateQueries({ queryKey: ['environmental-risk', effectiveProjectId] }),
        queryClient.invalidateQueries({ queryKey: ['geospatial-zones', effectiveProjectId] }),
      ])
    } finally {
      setTimeout(() => setIsRefreshing(false), 350)
    }
  }

  const site: [number, number] | undefined =
    selectedProject?.longitude != null && selectedProject?.latitude != null
      ? [selectedProject.longitude, selectedProject.latitude]
      : undefined

  return (
    <div className="space-y-6 pb-8">
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 lg:flex-row lg:items-center lg:justify-between">
        <p className="text-sm text-slate-600">
          Inspect mapped geohazards, fault proximity, and site suitability scores for the selected project.
        </p>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="flex items-center gap-2 bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-700">
            <span>Project</span>
            <select
              value={effectiveProjectId}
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

          <Link
            href={`/reports?project=${encodeURIComponent(effectiveProjectId)}`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[40px]"
          >
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            Project reports
          </Link>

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

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.65fr_1fr] items-start">
        <EnvMap projectId={effectiveProjectId} focusedHotspot={focusedHotspot} center={site} />
        <AnalysisPanel projectId={effectiveProjectId} site={site} />
      </div>

      <section className="bg-white p-5 sm:p-6 rounded-lg border border-slate-200 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Sector Risk Hotspots ({hotspotGroups.length}
              {totalRecords !== hotspotGroups.length ? ` · ${totalRecords} records` : ''})
            </h2>
            <p className="text-xs text-slate-500">
              Click any hotspot card to expand full notes and focus it on the hazard map above. Records with the same
              title and notes are grouped.
            </p>
          </div>
        </div>

        {hotspotGroups.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {hotspotGroups.map(({ key, hotspot, count }) => {
              const isExpanded = expandedGroupKey === key
              const hasCoords = hotspot.latitude != null && hotspot.longitude != null
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setExpandedGroupKey(isExpanded ? null : key)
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
                    <span className="flex shrink-0 items-center gap-1.5">
                      {count > 1 && (
                        <span
                          className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700 tabular-nums"
                          title={`${count} records share this title and notes`}
                        >
                          ×{count} records
                        </span>
                      )}
                      <StatusBadge status={hotspot.severity} />
                    </span>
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
