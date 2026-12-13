'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { ChevronDown, ChevronRight, ArrowUpRight, Plus, Check } from 'lucide-react'
import {
  useRiskHotspots,
  useAllARAnchors,
  useAllAIDetections,
  useMaintenancePriorities,
  useProjects,
  useProfile,
} from '@/app/lib/queries'
import { useCreateMaintenanceTask } from '@/app/lib/mutations'
import {
  buildMaintenanceDraftFromHotspot,
  hasExistingMaintenanceTaskForHotspot,
} from '@/app/lib/ui-helpers'

type HotspotTab = 'all' | 'hotspots' | 'ar' | 'ai'

interface HotspotItem {
  id: string
  type: 'hotspot' | 'ar' | 'ai'
  title: string
  subtitle: string
  description: string
  severity: string
  projectId?: string
}

const severityStyles: Record<string, { dot: string; badge: string }> = {
  critical: { dot: 'bg-severity-critical', badge: 'bg-red-50 text-red-700 border-red-200' },
  high: { dot: 'bg-severity-high', badge: 'bg-orange-50 text-orange-700 border-orange-200' },
  moderate: { dot: 'bg-severity-moderate', badge: 'bg-amber-50 text-amber-800 border-amber-200' },
  medium: { dot: 'bg-severity-moderate', badge: 'bg-amber-50 text-amber-800 border-amber-200' },
  low: { dot: 'bg-severity-low', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
}

function normalizeSeverity(severity: string): string {
  return severity === 'medium' ? 'moderate' : severity
}

export function RiskHotspots({ projectId }: { projectId?: string } = {}) {
  const { data: hotspots = [], isLoading, isError, refetch } = useRiskHotspots(projectId)
  const { data: arAnchors = [] } = useAllARAnchors(projectId)
  const { data: aiDetections = [] } = useAllAIDetections(projectId)
  const { data: maintenanceTasks = [] } = useMaintenancePriorities(projectId)
  const { data: projects = [] } = useProjects()
  const { data: profile } = useProfile()
  const createTask = useCreateMaintenanceTask()

  const [activeTab, setActiveTab] = useState<HotspotTab>('all')
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [creatingId, setCreatingId] = useState<string | null>(null)
  const [createdIds, setCreatedIds] = useState<Record<string, boolean>>({})
  const [taskError, setTaskError] = useState<string | null>(null)

  const canManageMaintenance = profile?.role === 'admin' || profile?.role === 'engineer'
  const fallbackProjectId = projectId || projects[0]?.id || ''

  const handleCreateTask = async (item: HotspotItem) => {
    const draft = buildMaintenanceDraftFromHotspot(item, fallbackProjectId)
    if (!draft.project_id) {
      setTaskError('Create a project first before assigning a maintenance task.')
      return
    }
    setTaskError(null)
    setCreatingId(item.id)
    try {
      await createTask.mutateAsync({
        ...draft,
        assigned_to: null,
        due_date: null,
      })
      setCreatedIds((prev) => ({ ...prev, [item.id]: true }))
    } catch (err) {
      setTaskError(err instanceof Error ? err.message : 'Failed to create maintenance task.')
    } finally {
      setCreatingId(null)
    }
  }

  const projectNameById = useMemo(
    () => new Map(projects.map((project) => [project.id, project.name])),
    [projects]
  )

  const items = useMemo<HotspotItem[]>(() => {
    const formatWithProject = (projectId: string | undefined, detail: string) => {
      const projectName = projectId ? projectNameById.get(projectId) : undefined
      return projectName ? `${projectName} · ${detail}` : detail
    }

    const mappedHotspots: HotspotItem[] = hotspots.map((hotspot) => ({
      id: `hotspot-${hotspot.id}`,
      type: 'hotspot',
      title: hotspot.title,
      subtitle: formatWithProject(hotspot.project_id, `Site hotspot · ${normalizeSeverity(hotspot.severity)}`),
      description: hotspot.description || 'No description recorded.',
      severity: normalizeSeverity(hotspot.severity),
      projectId: hotspot.project_id,
    }))

    const mappedAnchors: HotspotItem[] = arAnchors.map((anchor, index) => ({
      id: `ar-${anchor.id || index}`,
      type: 'ar',
      title: anchor.label || 'Live scan marker',
      subtitle: formatWithProject(
        anchor.project_id,
        `Scan marker · ${!anchor.damage_type || anchor.damage_type === 'none' ? 'no damage type' : anchor.damage_type}`
      ),
      description: anchor.notes || 'Captured during live field scan.',
      // An unrated marker must not be shown as "Moderate"; it renders with the
      // neutral badge style until an engineer rates it.
      severity: anchor.severity ? normalizeSeverity(anchor.severity) : 'unrated',
      projectId: anchor.project_id,
    }))

    const mappedDetections: HotspotItem[] = aiDetections.map((detection, index) => ({
      id: `ai-${detection.id || index}`,
      type: 'ai',
      title: `${String(detection.damage_type)} detection`,
      subtitle: formatWithProject(
        detection.project_id,
        `${normalizeSeverity(detection.severity)} · ${(detection.confidence * 100).toFixed(0)}% confidence`
      ),
      description: `AI severity score ${detection.severity_score.toFixed(0)}/100. ${detection.notes ?? ''}`.trim(),
      severity: normalizeSeverity(detection.severity),
      projectId: detection.project_id,
    }))

    return [...mappedHotspots, ...mappedAnchors, ...mappedDetections]
  }, [hotspots, arAnchors, aiDetections, projectNameById])

  const counts = useMemo(
    () => ({
      all: items.length,
      hotspots: items.filter((item) => item.type === 'hotspot').length,
      ar: items.filter((item) => item.type === 'ar').length,
      ai: items.filter((item) => item.type === 'ai').length,
    }),
    [items]
  )

  const visibleItems = items.filter((item) => activeTab === 'all' || item.type === activeTab)

  if (isLoading) {
    return (
      <div className="bg-white p-5 rounded-lg animate-pulse h-48 border border-slate-200" aria-busy="true" />
    )
  }

  if (isError) {
    return (
      <div className="bg-white p-5 rounded-lg border border-slate-200" role="alert">
        <h2 className="text-sm font-semibold text-slate-900">Hotspots and detections</h2>
        <p className="mt-1 text-xs text-red-700">Unable to load hotspot data.</p>
        <button
          type="button"
          onClick={() => void refetch()}
          className="mt-3 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 min-h-[36px]"
        >
          Retry
        </button>
      </div>
    )
  }

  const tabs: { key: HotspotTab; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'hotspots', label: 'Hotspots' },
    { key: 'ar', label: 'Scan' },
    { key: 'ai', label: 'AI' },
  ]

  return (
    <div className="bg-white rounded-lg border border-slate-200 p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Hotspots and detections <span className="font-normal text-slate-600 tabular-nums">({counts.all})</span></h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Recorded hotspots, live-scan markers and AI detections. Open one to turn it into a maintenance task.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter hotspots">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            aria-pressed={activeTab === tab.key}
            className={`min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-semibold tabular-nums transition-colors ${
              activeTab === tab.key
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {tab.label} ({counts[tab.key]})
          </button>
        ))}
      </div>

      {taskError && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
          {taskError}
        </p>
      )}

      {visibleItems.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
          No records in this filter.
        </p>
      ) : (
        <ul className="divide-y divide-slate-100 max-h-[380px] overflow-y-auto scrollbar-thin pr-1">
          {visibleItems.map((item) => {
            const isExpanded = item.id === expandedId
            const style = severityStyles[item.severity] ?? {
              dot: 'bg-slate-400',
              badge: 'bg-slate-100 text-slate-700 border-slate-200',
            }
            return (
              <li key={item.id} id={`hotspot-${item.id}`} className="py-1.5">
                <button
                  type="button"
                  onClick={() => setExpandedId(isExpanded ? null : item.id)}
                  aria-expanded={isExpanded}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left hover:bg-slate-50 transition-colors min-h-[44px]"
                >
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${style.dot}`} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-slate-900 capitalize">
                      {item.title}
                    </span>
                    <span className="block truncate text-xs text-slate-500">{item.subtitle}</span>
                  </span>
                  <span className={`shrink-0 rounded-md border px-2 py-0.5 text-xs font-semibold capitalize ${style.badge}`}>
                    {item.severity}
                  </span>
                  {isExpanded ? (
                    <ChevronDown className="w-4 h-4 text-slate-600 shrink-0" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-slate-600 shrink-0" aria-hidden="true" />
                  )}
                </button>

                {isExpanded && (
                  <div className="mt-1 ml-5 mr-2 mb-2 rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-2.5">
                    <p className="text-xs text-slate-700 leading-relaxed">{item.description}</p>
                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      {canManageMaintenance && (
                        createdIds[item.id] ||
                        hasExistingMaintenanceTaskForHotspot(item.title, item.projectId, maintenanceTasks) ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            In Maintenance Priority
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleCreateTask(item)}
                            disabled={creatingId === item.id}
                            className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-primary/90 disabled:opacity-50 transition-colors"
                          >
                            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                            {creatingId === item.id ? 'Creating…' : 'Create maintenance task'}
                          </button>
                        )
                      )}
                      <Link
                        href={
                          item.projectId
                            ? `/environmental?project=${encodeURIComponent(item.projectId)}`
                            : '/environmental'
                        }
                        className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                      >
                        View on hazard map <ArrowUpRight className="w-3.5 h-3.5" />
                      </Link>
                      <Link
                        href={
                          item.projectId
                            ? `/document?project=${encodeURIComponent(item.projectId)}`
                            : '/document'
                        }
                        className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900 hover:underline"
                      >
                        Open documents <ArrowUpRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
