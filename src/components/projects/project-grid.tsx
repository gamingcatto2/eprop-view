'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useSearchParams, useRouter } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'
import {
  Archive,
  ArchiveRestore,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  List,
  MapPin,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { useInspections, useProfile, useProjects, useReports, useStaffProfiles } from '@/app/lib/queries'
import { createProject, deleteProject, setProjectArchived, updateProject } from '@/app/actions/projects'
import { paginateItems, resolveFocusedItemPage, resolveProjectPersonnel } from '@/app/lib/ui-helpers'
import { StatusBadge } from '@/components/shared/status-badge'
import { ProjectLocationPicker } from '@/components/projects/project-location-picker'
import { LocationAutocomplete } from '@/components/projects/location-autocomplete'

const MAPBOX_TOKEN = process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN

function pinProximity(latitude: string, longitude: string): [number, number] | null {
  const lat = Number(latitude)
  const lng = Number(longitude)
  if (!latitude.trim() || !longitude.trim() || !Number.isFinite(lat) || !Number.isFinite(lng)) return null
  return [lng, lat]
}
import type { Project } from '@/app/types'

type FilterKey = 'all' | 'active' | 'completed' | 'on_hold' | 'cancelled' | 'archived'
type ViewMode = 'cards' | 'table'

const CARDS_PER_PAGE = 9
const ROWS_PER_PAGE = 15

function filterProjects(list: Project[], statusFilter: FilterKey, searchQuery: string): Project[] {
  const byStatus =
    statusFilter === 'archived'
      ? list.filter((p) => Boolean(p.archived_at))
      : statusFilter === 'all'
        ? list.filter((p) => !p.archived_at)
        : list.filter((p) => !p.archived_at && p.status === statusFilter)

  const q = searchQuery.trim().toLowerCase()
  if (!q) return byStatus
  return byStatus.filter(
    (p) =>
      p.name.toLowerCase().includes(q) ||
      (p.location ?? '').toLowerCase().includes(q) ||
      (p.description ?? '').toLowerCase().includes(q)
  )
}

export function ProjectGrid() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const queryClient = useQueryClient()

  const { data: profile } = useProfile()
  const { data: allProjects, isLoading, isError } = useProjects({ includeArchived: true })
  const { data: inspections } = useInspections()
  const { data: reports } = useReports()
  const { data: staffProfiles } = useStaffProfiles()

  const isAdmin = profile?.role === 'admin'
  const focusedProjectId = searchParams.get('project') ?? ''

  const [statusFilter, setStatusFilter] = useState<FilterKey>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [viewMode, setViewMode] = useState<ViewMode>('cards')
  const [page, setPage] = useState(1)
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Project | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null)

  // Form state
  const [name, setName] = useState('')
  const [location, setLocation] = useState('')
  const [description, setDescription] = useState('')
  const [status, setStatus] = useState<'active' | 'completed' | 'on_hold' | 'cancelled'>('active')
  const [latitude, setLatitude] = useState('')
  const [longitude, setLongitude] = useState('')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [bannerMessage, setBannerMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)
  const [actionId, setActionId] = useState<string | null>(null)

  // Map deep-link focus runs once per ?project=<id>; these refs keep it from overriding later clicks
  const focusHandledRef = useRef<string | null>(null)
  const pendingScrollRef = useRef<string | null>(null)

  // Open create modal automatically when navigated via /projects?create=1
  useEffect(() => {
    if (searchParams.get('create') === '1' && isAdmin) {
      openCreateModal()
      router.replace('/projects', { scroll: false })
    }
  }, [searchParams, isAdmin, router])

  const openCreateModal = () => {
    setEditing(null)
    setName('')
    setLocation('')
    setDescription('')
    setStatus('active')
    setLatitude('')
    setLongitude('')
    setFormError(null)
    setModalOpen(true)
  }

  const openEditModal = (project: Project) => {
    setEditing(project)
    setName(project.name)
    setLocation(project.location ?? '')
    setDescription(project.description ?? '')
    setStatus(project.status)
    setLatitude(project.latitude != null ? String(project.latitude) : '')
    setLongitude(project.longitude != null ? String(project.longitude) : '')
    setFormError(null)
    setModalOpen(true)
  }

  const closeModal = () => {
    if (saving) return
    setModalOpen(false)
    setEditing(null)
    setFormError(null)
  }

  const invalidateProjectCaches = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['projects'] }),
      queryClient.invalidateQueries({ queryKey: ['stats'] }),
      // A renamed or archived project must not linger in search results.
      queryClient.invalidateQueries({ queryKey: ['global-search'] }),
    ])
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setFormError(null)
    setBannerMessage(null)

    const latVal = latitude.trim() ? Number(latitude) : null
    const lngVal = longitude.trim() ? Number(longitude) : null

    if ((latVal !== null && Number.isNaN(latVal)) || (lngVal !== null && Number.isNaN(lngVal))) {
      setFormError('Latitude and longitude must be valid numbers.')
      return
    }
    if ((latVal == null) !== (lngVal == null)) {
      setFormError('Please provide both latitude and longitude, or click the map to drop a pin.')
      return
    }

    setSaving(true)
    const result = editing
      ? await updateProject({
          projectId: editing.id,
          name: name.trim(),
          location: location.trim(),
          description: description.trim(),
          status,
          latitude: latVal,
          longitude: lngVal,
        })
      : await createProject({
          name: name.trim(),
          location: location.trim(),
          description: description.trim(),
          status,
          latitude: latVal,
          longitude: lngVal,
        })
    setSaving(false)

    if (!result.ok) {
      setFormError(result.error)
      return
    }

    await invalidateProjectCaches()
    setModalOpen(false)
    setEditing(null)
    setBannerMessage({
      tone: 'success',
      text: editing
        ? `Updated "${result.project.name}".`
        : `Created "${result.project.name}"${result.project.latitude != null ? ' and pinned it to the map.' : '.'}`,
    })
  }

  const handleArchiveToggle = async (project: Project) => {
    setActionId(project.id)
    setBannerMessage(null)
    const archived = !project.archived_at
    const result = await setProjectArchived(project.id, archived)
    setActionId(null)

    if (!result.ok) {
      setBannerMessage({ tone: 'error', text: result.error })
      return
    }

    await invalidateProjectCaches()
    setBannerMessage({
      tone: 'success',
      text: archived ? `Archived "${project.name}".` : `Restored "${project.name}".`,
    })
  }

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return
    setActionId(deleteTarget.id)
    setBannerMessage(null)
    const result = await deleteProject(deleteTarget.id)
    setActionId(null)

    if (!result.ok) {
      setBannerMessage({ tone: 'error', text: result.error })
      setDeleteTarget(null)
      return
    }

    await invalidateProjectCaches()
    setBannerMessage({ tone: 'success', text: `Permanently deleted "${deleteTarget.name}".` })
    setDeleteTarget(null)
  }

  const counts = useMemo(() => {
    const list = allProjects ?? []
    const nonArchived = list.filter((p) => !p.archived_at)
    return {
      all: nonArchived.length,
      active: nonArchived.filter((p) => p.status === 'active').length,
      completed: nonArchived.filter((p) => p.status === 'completed').length,
      on_hold: nonArchived.filter((p) => p.status === 'on_hold').length,
      cancelled: nonArchived.filter((p) => p.status === 'cancelled').length,
      archived: list.filter((p) => Boolean(p.archived_at)).length,
    }
  }, [allProjects])

  const filteredProjects = useMemo(
    () => filterProjects(allProjects ?? [], statusFilter, searchQuery),
    [allProjects, statusFilter, searchQuery]
  )

  const pageSize = viewMode === 'cards' ? CARDS_PER_PAGE : ROWS_PER_PAGE

  const pagination = useMemo(
    () => paginateItems(filteredProjects, page, pageSize),
    [filteredProjects, page, pageSize]
  )

  // A project deep-linked from the Dashboard map (?project=<id>) is brought into view once per id:
  // pick a filter that shows it, jump to its page, then scroll to it. Later filter and pagination
  // clicks are left alone; clearing the highlight resets the guard.
  useEffect(() => {
    if (!focusedProjectId) {
      focusHandledRef.current = null
      pendingScrollRef.current = null
      return
    }
    if (focusHandledRef.current === focusedProjectId || !allProjects?.length) return
    const target = allProjects.find((p) => p.id === focusedProjectId)
    if (!target) return
    focusHandledRef.current = focusedProjectId

    let nextFilter: FilterKey = statusFilter
    if (target.archived_at) {
      nextFilter = 'archived'
    } else if (statusFilter !== 'all' && statusFilter !== target.status) {
      nextFilter = 'all'
    }

    let nextQuery = searchQuery
    let visible = filterProjects(allProjects, nextFilter, nextQuery)
    if (!visible.some((p) => p.id === target.id)) {
      nextQuery = ''
      visible = filterProjects(allProjects, nextFilter, nextQuery)
    }

    if (nextFilter !== statusFilter) setStatusFilter(nextFilter)
    if (nextQuery !== searchQuery) setSearchQuery(nextQuery)
    setPage(resolveFocusedItemPage(visible, target.id, pageSize) ?? 1)
    pendingScrollRef.current = target.id
  }, [focusedProjectId, allProjects, statusFilter, searchQuery, pageSize])

  // Scroll the focused project into view once its card/row is rendered
  useEffect(() => {
    const targetId = pendingScrollRef.current
    if (!targetId) return
    const timer = setTimeout(() => {
      const element = document.getElementById(`project-card-${targetId}`)
      if (!element) return
      pendingScrollRef.current = null
      element.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 80)
    return () => clearTimeout(timer)
  }, [focusedProjectId, pagination.items, viewMode])

  const personnelByProject = useMemo(() => {
    const map = new Map<string, { engineers: string[]; inspectors: string[] }>()
    for (const project of allProjects ?? []) {
      map.set(
        project.id,
        resolveProjectPersonnel(project.id, inspections ?? [], reports ?? [], staffProfiles ?? [])
      )
    }
    return map
  }, [allProjects, inspections, reports, staffProfiles])

  const inspectionCounts = useMemo(() => {
    const map = new Map<string, number>()
    inspections?.forEach((inspection) => {
      map.set(inspection.project_id, (map.get(inspection.project_id) ?? 0) + 1)
    })
    return map
  }, [inspections])

  const reportCounts = useMemo(() => {
    const map = new Map<string, number>()
    reports?.forEach((report) => {
      map.set(report.project_id, (map.get(report.project_id) ?? 0) + 1)
    })
    return map
  }, [reports])

  const criticalReportCounts = useMemo(() => {
    const map = new Map<string, number>()
    reports?.forEach((report) => {
      if (report.status === 'critical') {
        map.set(report.project_id, (map.get(report.project_id) ?? 0) + 1)
      }
    })
    return map
  }, [reports])

  const latestInspectionDate = useMemo(() => {
    const map = new Map<string, string>()
    inspections?.forEach((inspection) => {
      const existing = map.get(inspection.project_id)
      if (!existing || new Date(inspection.inspection_date) > new Date(existing)) {
        map.set(inspection.project_id, inspection.inspection_date)
      }
    })
    return map
  }, [inspections])

  const filterTabs: { key: FilterKey; label: string }[] = [
    { key: 'all', label: 'All sites' },
    { key: 'active', label: 'Active' },
    { key: 'completed', label: 'Completed' },
    { key: 'on_hold', label: 'On hold' },
    { key: 'cancelled', label: 'Cancelled' },
    { key: 'archived', label: 'Archived' },
  ]

  return (
    <div className="space-y-6 pb-8">
      {/* Context & Primary Action */}
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-slate-600">
          Create, edit, archive, and monitor project sites. Click any metric to jump directly to its records.
        </p>

        {isAdmin && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-white hover:bg-primary/90 transition-colors min-h-[44px] self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Create project
          </button>
        )}
      </div>

      {bannerMessage && (
        <div
          role="status"
          className={`rounded-lg border px-4 py-3 text-sm font-medium flex items-center justify-between gap-3 ${
            bannerMessage.tone === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <span>{bannerMessage.text}</span>
          <button
            type="button"
            onClick={() => setBannerMessage(null)}
            aria-label="Dismiss message"
            className="text-xs font-semibold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Clean Status Filter Bar + Instant Search + Cards/Table View Switcher */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter projects by status">
          {filterTabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                setStatusFilter(tab.key)
                setPage(1)
              }}
              aria-pressed={statusFilter === tab.key}
              className={`min-h-[38px] rounded-lg px-3.5 py-1.5 text-xs font-semibold tabular-nums transition-colors ${
                statusFilter === tab.key
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {tab.label} ({counts[tab.key]})
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {focusedProjectId && (
            <button
              type="button"
              onClick={() => {
                focusHandledRef.current = null
                pendingScrollRef.current = null
                router.replace('/projects', { scroll: false })
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-primary/40 bg-primary/10 px-3 text-sm font-semibold text-primary-strong hover:bg-primary/15 min-h-10"
            >
              <span>Clear map highlight</span>
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
          <div className="relative flex-1 sm:w-64 sm:flex-initial">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value)
                setPage(1)
              }}
              placeholder="Search project or location…"
              aria-label="Search projects"
              className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-1.5 text-xs font-medium text-slate-900 placeholder:text-slate-500 focus:border-primary min-h-[38px]"
            />
          </div>

          <div
            className="inline-flex items-center rounded-lg border border-slate-300 bg-white p-0.5"
            role="group"
            aria-label="Project layout view"
          >
            <button
              type="button"
              onClick={() => {
                setViewMode('cards')
                setPage(1)
              }}
              aria-pressed={viewMode === 'cards'}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors min-h-[32px] ${
                viewMode === 'cards'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Cards</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('table')
                setPage(1)
              }}
              aria-pressed={viewMode === 'table'}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors min-h-[32px] ${
                viewMode === 'table'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <List className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Table</span>
            </button>
          </div>
        </div>
      </div>

      {isLoading && (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="bg-white p-6 rounded-lg h-64 animate-pulse border border-slate-200" />
          ))}
        </div>
      )}

      {isError && (
        <div className="bg-white p-6 rounded-lg border border-red-200 text-red-700 font-semibold text-sm text-center">
          Unable to load projects. Check your connection and try again.
        </div>
      )}

      {!isLoading && !isError && filteredProjects.length === 0 && (
        <div className="bg-white p-8 rounded-lg border border-slate-200 text-center space-y-3">
          <p className="text-sm font-semibold text-slate-800">
            {statusFilter === 'archived' ? 'No archived projects' : 'No projects match this filter'}
          </p>
          <p className="text-xs text-slate-500">
            {statusFilter === 'all' && isAdmin
              ? 'Create your first project to pin it on the map and begin tracking inspections.'
              : 'Switch filters above to view other projects.'}
          </p>
          {statusFilter === 'all' && isAdmin && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-primary/90 min-h-[40px]"
            >
              <Plus className="w-4 h-4" />
              Create project
            </button>
          )}
        </div>
      )}

      {!isLoading && !isError && filteredProjects.length > 0 && viewMode === 'cards' && (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {pagination.items.map((project) => {
            const inspectionsCount = inspectionCounts.get(project.id) ?? 0
            const reportsCount = reportCounts.get(project.id) ?? 0
            const criticalCount = criticalReportCounts.get(project.id) ?? 0
            const lastInspection = latestInspectionDate.get(project.id)
            const hasPin = project.latitude != null && project.longitude != null
            const isBusy = actionId === project.id
            const isFocused = focusedProjectId === project.id
            const personnel = personnelByProject.get(project.id) ?? { engineers: [], inspectors: [] }

            return (
              <article
                id={`project-card-${project.id}`}
                key={project.id}
                className={`bg-white p-5 sm:p-6 rounded-lg border flex flex-col justify-between gap-5 min-w-0 transition-colors ${
                  isFocused
                    ? 'border-primary ring-1 ring-primary'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                {/* Card Header */}
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <h2 className="text-base sm:text-lg font-bold text-slate-900 leading-snug truncate">
                        {project.name}
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500 flex items-center gap-1 truncate">
                        <MapPin className="w-3.5 h-3.5 shrink-0 text-slate-500" aria-hidden="true" />
                        <span className="truncate">{project.location || 'Location not specified'}</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {project.archived_at ? (
                        <span className="rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-600">
                          Archived
                        </span>
                      ) : (
                        <StatusBadge status={project.status} />
                      )}
                    </div>
                  </div>

                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed line-clamp-2">
                    {project.description || 'No project description recorded.'}
                  </p>
                </div>

                {/* Clickable Metric Shortcuts */}
                <div className="grid grid-cols-3 gap-2 border-y border-slate-100 py-4">
                  <Link
                    href={`/document?project=${encodeURIComponent(project.id)}`}
                    className="group rounded-lg p-2 -m-2 hover:bg-slate-50 transition-colors"
                    title="View project inspections & photos"
                  >
                    <div className="text-xs font-semibold text-slate-500 flex items-center gap-1">
                      Inspections
                      <ArrowUpRight className="w-3 h-3 text-slate-500" />
                    </div>
                    <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums group-hover:text-primary-strong transition-colors">
                      {inspectionsCount}
                    </div>
                  </Link>

                  <Link
                    href={`/reports?project=${encodeURIComponent(project.id)}`}
                    className="group rounded-lg p-2 -m-2 hover:bg-slate-50 transition-colors"
                    title="View project reports"
                  >
                    <div className="text-xs font-semibold text-slate-500 flex items-center gap-1">
                      Reports
                      <ArrowUpRight className="w-3 h-3 text-slate-500" />
                    </div>
                    <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums group-hover:text-primary-strong transition-colors">
                      {reportsCount}
                    </div>
                  </Link>

                  <Link
                    href={`/reports?project=${encodeURIComponent(project.id)}&status=critical`}
                    className="group rounded-lg p-2 -m-2 hover:bg-red-50/60 transition-colors"
                    title="View critical reports for this project"
                  >
                    <div className="text-xs font-semibold text-severity-critical flex items-center gap-1">
                      Critical
                      <ArrowUpRight className="w-3 h-3 text-severity-critical" />
                    </div>
                    <div className="mt-1 text-xl font-bold text-severity-critical tabular-nums">
                      {criticalCount}
                    </div>
                  </Link>
                </div>

                {/* Formal Role-Labeled Personnel Accountability */}
                <dl className="rounded-lg bg-slate-50/80 border border-slate-200/70 px-3.5 py-2.5 space-y-1.5 text-xs">
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="font-semibold text-slate-500 shrink-0">Engineering</dt>
                    <dd className="font-medium text-slate-800 text-right truncate">
                      {personnel.engineers.length > 0 ? personnel.engineers.join(', ') : 'Unassigned'}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="font-semibold text-slate-500 shrink-0">Field inspection</dt>
                    <dd className="font-medium text-slate-800 text-right truncate">
                      {personnel.inspectors.length > 0 ? personnel.inspectors.join(', ') : 'Unassigned'}
                    </dd>
                  </div>
                </dl>

                {/* Metadata + Shortcuts + Admin Actions */}
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                    <span>
                      Last inspection:{' '}
                      <strong className="font-semibold text-slate-700">
                        {lastInspection
                          ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(lastInspection))
                          : 'None yet'}
                      </strong>
                    </span>
                    <span className={hasPin ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                      {hasPin ? 'Pinned on map' : 'No map pin'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/environmental?project=${encodeURIComponent(project.id)}`}
                        className="inline-flex items-center gap-1 rounded-md bg-primary/10 px-2.5 py-1.5 text-xs font-semibold text-primary-strong hover:bg-primary/15 transition-colors"
                      >
                        Hazard map
                      </Link>
                      <Link
                        href={`/reports?project=${encodeURIComponent(project.id)}`}
                        className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200 transition-colors"
                      >
                        Reports
                      </Link>
                    </div>

                    {isAdmin && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(project)}
                          disabled={isBusy}
                          aria-label={`Edit ${project.name}`}
                          title="Edit project"
                          className="inline-flex items-center justify-center rounded-md min-w-10 min-h-10 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleArchiveToggle(project)}
                          disabled={isBusy}
                          aria-label={project.archived_at ? `Restore ${project.name}` : `Archive ${project.name}`}
                          title={project.archived_at ? 'Restore project' : 'Archive project'}
                          className="inline-flex items-center justify-center rounded-md min-w-10 min-h-10 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors"
                        >
                          {project.archived_at ? (
                            <ArchiveRestore className="w-4 h-4" />
                          ) : (
                            <Archive className="w-4 h-4" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(project)}
                          disabled={isBusy}
                          aria-label={`Delete ${project.name}`}
                          title="Delete permanently"
                          className="inline-flex items-center justify-center rounded-md min-w-10 min-h-10 text-slate-600 hover:bg-red-50 hover:text-severity-critical transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}

      {/* Compact Engineering Registry Table View for Multi-Project Scale */}
      {!isLoading && !isError && filteredProjects.length > 0 && viewMode === 'table' && (
        <div className="bg-white rounded-lg border border-slate-200 overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm responsive-table">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
                <th scope="col" className="px-4 py-3">Project &amp; location</th>
                <th scope="col" className="px-3 py-3">Status</th>
                <th scope="col" className="px-3 py-3 text-right">Inspections</th>
                <th scope="col" className="px-3 py-3 text-right">Reports</th>
                <th scope="col" className="px-3 py-3 text-right">Critical</th>
                <th scope="col" className="px-4 py-3">Engineering / Inspection</th>
                <th scope="col" className="px-3 py-3">Last inspection</th>
                <th scope="col" className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pagination.items.map((project) => {
                const inspectionsCount = inspectionCounts.get(project.id) ?? 0
                const reportsCount = reportCounts.get(project.id) ?? 0
                const criticalCount = criticalReportCounts.get(project.id) ?? 0
                const lastInspection = latestInspectionDate.get(project.id)
                const isBusy = actionId === project.id
                const isFocused = focusedProjectId === project.id
                const personnel = personnelByProject.get(project.id) ?? { engineers: [], inspectors: [] }

                return (
                  <tr
                    id={`project-card-${project.id}`}
                    key={project.id}
                    className={`transition-colors ${
                      isFocused ? 'bg-primary/[0.05] ring-1 ring-inset ring-primary/40' : 'hover:bg-slate-50/70'
                    }`}
                  >
                    <td className="px-4 py-3.5 max-w-[240px]">
                      <div className="font-semibold text-slate-900 truncate">{project.name}</div>
                      <div className="text-xs text-slate-500 truncate">
                        {project.location || 'Location not specified'}
                      </div>
                    </td>
                    <td className="px-3 py-3.5 whitespace-nowrap">
                      {project.archived_at ? (
                        <span className="rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-600">
                          Archived
                        </span>
                      ) : (
                        <StatusBadge status={project.status} />
                      )}
                    </td>
                    <td className="px-3 py-3.5 text-right tabular-nums">
                      <Link
                        href={`/document?project=${encodeURIComponent(project.id)}`}
                        className="font-semibold text-slate-800 hover:text-primary hover:underline"
                      >
                        {inspectionsCount}
                      </Link>
                    </td>
                    <td className="px-3 py-3.5 text-right tabular-nums">
                      <Link
                        href={`/reports?project=${encodeURIComponent(project.id)}`}
                        className="font-semibold text-slate-800 hover:text-primary hover:underline"
                      >
                        {reportsCount}
                      </Link>
                    </td>
                    <td className="px-3 py-3.5 text-right tabular-nums">
                      <Link
                        href={`/reports?project=${encodeURIComponent(project.id)}&status=critical`}
                        className={`font-semibold hover:underline ${
                          criticalCount > 0 ? 'text-severity-critical' : 'text-slate-500'
                        }`}
                      >
                        {criticalCount}
                      </Link>
                    </td>
                    <td className="px-4 py-3.5 text-xs max-w-[220px]">
                      <div className="truncate text-slate-800">
                        <span className="font-semibold text-slate-500">Eng:</span>{' '}
                        {personnel.engineers.length > 0 ? personnel.engineers.join(', ') : 'Unassigned'}
                      </div>
                      <div className="truncate text-slate-600">
                        <span className="font-semibold text-slate-500">Insp:</span>{' '}
                        {personnel.inspectors.length > 0 ? personnel.inspectors.join(', ') : 'Unassigned'}
                      </div>
                    </td>
                    <td className="px-3 py-3.5 text-xs text-slate-600 whitespace-nowrap tabular-nums">
                      {lastInspection
                        ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(lastInspection))
                        : 'None yet'}
                    </td>
                    <td className="px-4 py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <Link
                          href={`/environmental?project=${encodeURIComponent(project.id)}`}
                          className="rounded-md bg-primary/10 px-2 py-1 text-xs font-semibold text-primary-strong hover:bg-primary/15"
                        >
                          Map
                        </Link>
                        {isAdmin && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(project)}
                              disabled={isBusy}
                              aria-label={`Edit ${project.name}`}
                              title="Edit project"
                              className="inline-flex items-center justify-center rounded-md min-w-9 min-h-9 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleArchiveToggle(project)}
                              disabled={isBusy}
                              aria-label={project.archived_at ? `Restore ${project.name}` : `Archive ${project.name}`}
                              title={project.archived_at ? 'Restore project' : 'Archive project'}
                              className="inline-flex items-center justify-center rounded-md min-w-9 min-h-9 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                            >
                              {project.archived_at ? (
                                <ArchiveRestore className="w-3.5 h-3.5" />
                              ) : (
                                <Archive className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(project)}
                              disabled={isBusy}
                              aria-label={`Delete ${project.name}`}
                              title="Delete permanently"
                              className="inline-flex items-center justify-center rounded-md min-w-9 min-h-9 text-slate-600 hover:bg-red-50 hover:text-severity-critical"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination Summary & Controls */}
      {!isLoading && !isError && pagination.totalItems > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
          <span className="tabular-nums">
            Showing <strong className="font-semibold text-slate-900">{pagination.startIndex}</strong>–
            <strong className="font-semibold text-slate-900">{pagination.endIndex}</strong> of{' '}
            <strong className="font-semibold text-slate-900">{pagination.totalItems}</strong>{' '}
            {pagination.totalItems === 1 ? 'project' : 'projects'}
          </span>

          {pagination.totalPages > 1 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={pagination.currentPage <= 1}
                onClick={() => setPage(pagination.currentPage - 1)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 min-h-[34px]"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                Previous
              </button>
              <span className="font-semibold text-slate-800 tabular-nums px-1">
                Page {pagination.currentPage} of {pagination.totalPages}
              </span>
              <button
                type="button"
                disabled={pagination.currentPage >= pagination.totalPages}
                onClick={() => setPage(pagination.currentPage + 1)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 min-h-[34px]"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Create / Edit Project Modal with Interactive Map Picker */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="project-modal-title"
        >
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-2xl rounded-md bg-white border border-slate-200 p-5 sm:p-6 space-y-5 max-h-[92dvh] overflow-y-auto overscroll-contain shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <div>
                <h2 id="project-modal-title" className="text-lg font-bold text-slate-900">
                  {editing ? 'Edit project' : 'Create project'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pin the site on the map so it appears immediately on the Dashboard and Environmental View.
                </p>
              </div>
              <button
                type="button"
                onClick={closeModal}
                aria-label="Close modal"
                className="w-10 h-10 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="proj-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Project name *
                </label>
                <input
                  id="proj-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Ortigas Tower B"
                  required
                  className="w-full rounded-lg border border-input px-3.5 py-2.5 text-sm focus:border-primary"
                />
              </div>

              <div>
                <label htmlFor="proj-status" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Status
                </label>
                <select
                  id="proj-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as typeof status)}
                  className="w-full rounded-lg border border-input px-3.5 py-2.5 text-sm bg-white focus:border-primary"
                >
                  <option value="active">Active</option>
                  <option value="completed">Completed</option>
                  <option value="on_hold">On hold</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="proj-location" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Location address / area
                </label>
                {MAPBOX_TOKEN ? (
                  <LocationAutocomplete
                    id="proj-location"
                    value={location}
                    onChange={setLocation}
                    onSelect={(place) => {
                      setLocation(place.label)
                      setLatitude(place.latitude)
                      setLongitude(place.longitude)
                    }}
                    proximity={pinProximity(latitude, longitude)}
                    accessToken={MAPBOX_TOKEN}
                    placeholder="e.g. Pasig City, Metro Manila"
                  />
                ) : (
                  <input
                    id="proj-location"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="e.g. Pasig City, Metro Manila"
                    className="w-full rounded-lg border border-input px-3.5 py-2.5 text-sm focus:border-primary"
                  />
                )}
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="proj-desc" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Description
                </label>
                <textarea
                  id="proj-desc"
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Brief overview of the structure or inspection scope"
                  className="w-full rounded-lg border border-input px-3.5 py-2 text-sm focus:border-primary"
                />
              </div>

              {/* Interactive Map Location Picker */}
              <div className="sm:col-span-2 pt-1">
                <ProjectLocationPicker
                  latitude={latitude}
                  longitude={longitude}
                  onChange={({ latitude: nextLat, longitude: nextLng }) => {
                    setLatitude(nextLat)
                    setLongitude(nextLng)
                  }}
                  existingProjects={allProjects ?? []}
                  editingProjectId={editing?.id ?? null}
                />
              </div>

              <div>
                <label htmlFor="proj-lat" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Latitude
                </label>
                <input
                  id="proj-lat"
                  type="number"
                  step="any"
                  value={latitude}
                  onChange={(e) => setLatitude(e.target.value)}
                  placeholder="e.g. 14.586900"
                  className="w-full rounded-lg border border-input px-3.5 py-2 text-sm font-mono focus:border-primary"
                />
              </div>

              <div>
                <label htmlFor="proj-lng" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Longitude
                </label>
                <input
                  id="proj-lng"
                  type="number"
                  step="any"
                  value={longitude}
                  onChange={(e) => setLongitude(e.target.value)}
                  placeholder="e.g. 121.061400"
                  className="w-full rounded-lg border border-input px-3.5 py-2 text-sm font-mono focus:border-primary"
                />
              </div>
            </div>

            {formError && (
              <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
                {formError}
              </p>
            )}

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={closeModal}
                disabled={saving}
                className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || !name.trim()}
                className="inline-flex items-center justify-center rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-white hover:bg-primary/90 disabled:opacity-50 min-h-[44px]"
              >
                {saving ? 'Saving…' : editing ? 'Save changes' : 'Create project'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Permanent Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-project-title"
        >
          <div className="w-full max-w-md rounded-md bg-white border border-slate-200 p-6 space-y-4 shadow-xl">
            <h2 id="delete-project-title" className="text-base font-semibold text-slate-900">
              Delete &ldquo;{deleteTarget.name}&rdquo; permanently?
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              This will permanently remove the project and its linked inspections, reports, and risk records. If you want to keep its history, choose <strong>Archive</strong> instead.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 min-h-[40px]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={actionId === deleteTarget.id}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50 min-h-[40px]"
              >
                {actionId === deleteTarget.id ? 'Deleting…' : 'Delete permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
