'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useSearchParams, useRouter } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'
import {
  Archive,
  ArchiveRestore,
  ArrowUpRight,
  MapPin,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import { useInspections, useProfile, useProjects, useReports } from '@/app/lib/queries'
import { createProject, deleteProject, setProjectArchived, updateProject } from '@/app/actions/projects'
import { StatusBadge } from '@/components/shared/status-badge'
import { ProjectLocationPicker } from '@/components/projects/project-location-picker'
import type { Project } from '@/app/types'

type FilterKey = 'all' | 'active' | 'completed' | 'on_hold' | 'archived'

export function ProjectGrid() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const queryClient = useQueryClient()

  const { data: profile } = useProfile()
  const { data: allProjects, isLoading, isError } = useProjects({ includeArchived: true })
  const { data: inspections } = useInspections()
  const { data: reports } = useReports()

  const isAdmin = profile?.role === 'admin'

  const [statusFilter, setStatusFilter] = useState<FilterKey>('all')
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
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] }),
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
      archived: list.filter((p) => Boolean(p.archived_at)).length,
    }
  }, [allProjects])

  const filteredProjects = useMemo(() => {
    const list = allProjects ?? []
    if (statusFilter === 'archived') return list.filter((p) => Boolean(p.archived_at))
    const nonArchived = list.filter((p) => !p.archived_at)
    if (statusFilter === 'all') return nonArchived
    return nonArchived.filter((p) => p.status === statusFilter)
  }, [allProjects, statusFilter])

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
    { key: 'archived', label: 'Archived' },
  ]

  return (
    <div className="space-y-6 pb-8">
      {/* Page Header */}
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">Projects</h1>
          <p className="mt-1 text-sm text-slate-600">
            Create, edit, archive, and monitor project sites. Click any metric to jump directly to its records.
          </p>
        </div>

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

      {/* Clean Status Filter Bar */}
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter projects by status">
        {filterTabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setStatusFilter(tab.key)}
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

      {!isLoading && !isError && filteredProjects.length > 0 && (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {filteredProjects.map((project) => {
            const inspectionsCount = inspectionCounts.get(project.id) ?? 0
            const reportsCount = reportCounts.get(project.id) ?? 0
            const criticalCount = criticalReportCounts.get(project.id) ?? 0
            const lastInspection = latestInspectionDate.get(project.id)
            const hasPin = project.latitude != null && project.longitude != null
            const isBusy = actionId === project.id

            return (
              <article
                key={project.id}
                className="bg-white p-5 sm:p-6 rounded-lg border border-slate-200 flex flex-col justify-between gap-5 min-w-0 hover:border-slate-300 transition-colors"
              >
                {/* Card Header */}
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <h2 className="text-base sm:text-lg font-bold text-slate-900 leading-snug truncate">
                        {project.name}
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500 flex items-center gap-1 truncate">
                        <MapPin className="w-3.5 h-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                        <span className="truncate">{project.location || 'Location not specified'}</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {project.archived_at ? (
                        <span className="rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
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

                {/* Clickable Metric Shortcuts (2.2.5) */}
                <div className="grid grid-cols-3 gap-2 border-y border-slate-100 py-4">
                  <Link
                    href={`/document?project=${encodeURIComponent(project.id)}`}
                    className="group rounded-lg p-2 -m-2 hover:bg-slate-50 transition-colors"
                    title="View project inspections & photos"
                  >
                    <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
                      Inspections
                      <ArrowUpRight className="w-3 h-3 opacity-0 group-hover:opacity-100 text-primary transition-opacity" />
                    </div>
                    <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums group-hover:text-primary transition-colors">
                      {inspectionsCount}
                    </div>
                  </Link>

                  <Link
                    href={`/reports?project=${encodeURIComponent(project.id)}`}
                    className="group rounded-lg p-2 -m-2 hover:bg-slate-50 transition-colors"
                    title="View project reports"
                  >
                    <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
                      Reports
                      <ArrowUpRight className="w-3 h-3 opacity-0 group-hover:opacity-100 text-primary transition-opacity" />
                    </div>
                    <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums group-hover:text-primary transition-colors">
                      {reportsCount}
                    </div>
                  </Link>

                  <Link
                    href={`/reports?project=${encodeURIComponent(project.id)}&status=critical`}
                    className="group rounded-lg p-2 -m-2 hover:bg-red-50/60 transition-colors"
                    title="View critical reports for this project"
                  >
                    <div className="text-[11px] font-semibold text-red-600 flex items-center gap-1">
                      Critical
                      <ArrowUpRight className="w-3 h-3 opacity-0 group-hover:opacity-100 text-red-600 transition-opacity" />
                    </div>
                    <div className="mt-1 text-xl font-bold text-red-600 tabular-nums">
                      {criticalCount}
                    </div>
                  </Link>
                </div>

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
                        className="inline-flex items-center gap-1 rounded-md bg-primary/10 px-2.5 py-1.5 text-xs font-semibold text-primary hover:bg-primary/15 transition-colors"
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
                          className="inline-flex items-center justify-center rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleArchiveToggle(project)}
                          disabled={isBusy}
                          aria-label={project.archived_at ? `Restore ${project.name}` : `Archive ${project.name}`}
                          title={project.archived_at ? 'Restore project' : 'Archive project'}
                          className="inline-flex items-center justify-center rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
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
                          className="inline-flex items-center justify-center rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-600 transition-colors"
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

      {/* Create / Edit Project Modal with Interactive Map Picker */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="project-modal-title"
        >
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-2xl rounded-xl bg-white border border-slate-200 p-5 sm:p-6 space-y-5 max-h-[92dvh] overflow-y-auto overscroll-contain shadow-xl"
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
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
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
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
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
                <input
                  id="proj-location"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="e.g. Pasig City, Metro Manila"
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                />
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
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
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
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-mono focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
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
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-mono focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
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
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-project-title"
        >
          <div className="w-full max-w-md rounded-xl bg-white border border-slate-200 p-6 space-y-4 shadow-xl">
            <h2 id="delete-project-title" className="text-base font-bold text-slate-900">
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
