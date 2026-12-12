'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowUpRight, MapPin, Search } from 'lucide-react'
import { useProjects, useReports } from '@/app/lib/queries'
import { StatusBadge } from '@/components/shared/status-badge'

/**
 * Keyboard-usable list of every site shown on the dashboard map.
 *
 * Choosing a site scopes the whole dashboard to it (the same as the project
 * selector), and "Open" goes to the project record. It is also the accessible
 * alternative to the map pins, which a keyboard or screen reader cannot reach.
 */
export function SiteList({
  selectedId,
  onSelect,
}: {
  selectedId?: string
  onSelect: (projectId: string) => void
}) {
  const { data: projects, isLoading, isError } = useProjects()
  const { data: reports } = useReports()
  const [query, setQuery] = useState('')

  const criticalByProject = useMemo(() => {
    const map = new Map<string, number>()
    for (const report of reports ?? []) {
      if (report.status === 'critical') map.set(report.project_id, (map.get(report.project_id) ?? 0) + 1)
    }
    return map
  }, [reports])

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const list = projects ?? []
    if (!needle) return list
    return list.filter(
      (project) =>
        project.name.toLowerCase().includes(needle) || (project.location ?? '').toLowerCase().includes(needle)
    )
  }, [projects, query])

  return (
    <section aria-labelledby="site-list-title" className="flex h-full min-h-0 flex-col rounded-lg border border-slate-200 bg-white">
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
        <div>
          <h2 id="site-list-title" className="text-sm font-semibold text-slate-900">
            Sites <span className="font-normal text-slate-600 tabular-nums">({projects?.length ?? 0})</span>
          </h2>
          <p className="text-xs text-slate-600">Choose a site to focus the dashboard on it.</p>
        </div>
        {selectedId && (
          <button
            type="button"
            onClick={() => onSelect('all')}
            className="min-h-9 rounded-md border border-slate-300 px-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            Show all
          </button>
        )}
      </div>

      {(projects?.length ?? 0) > 5 && (
        <div className="relative border-b border-slate-200 px-4 py-2">
          <Search className="pointer-events-none absolute left-6 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter sites…"
            aria-label="Filter sites"
            className="w-full rounded-md border border-input bg-white py-1.5 pl-8 pr-2 text-sm min-h-9"
          />
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">
        {isLoading ? (
          <p className="p-4 text-sm text-slate-600" aria-busy="true">Loading sites…</p>
        ) : isError ? (
          <p className="p-4 text-sm text-severity-critical" role="alert">Sites could not be loaded.</p>
        ) : visible.length === 0 ? (
          <p className="p-4 text-sm text-slate-600">{query ? 'No site matches this filter.' : 'No projects yet.'}</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {visible.map((project) => {
              const selected = project.id === selectedId
              const critical = criticalByProject.get(project.id) ?? 0
              const pinned = project.latitude != null && project.longitude != null
              return (
                <li key={project.id} className={`flex items-stretch ${selected ? 'bg-slate-100' : 'hover:bg-slate-50'}`}>
                  <button
                    type="button"
                    onClick={() => onSelect(project.id)}
                    aria-pressed={selected}
                    className="min-w-0 flex-1 px-4 py-2.5 text-left focus-visible:outline-offset-[-2px]"
                  >
                    <span className="flex items-center gap-2">
                      <span className={`truncate text-sm ${selected ? 'font-semibold text-slate-900' : 'font-medium text-slate-900'}`}>
                        {project.name}
                      </span>
                      <StatusBadge status={project.status} className="shrink-0" />
                    </span>
                    <span className="mt-0.5 flex items-center gap-1 text-xs text-slate-600">
                      <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{project.location || 'No location recorded'}</span>
                      {!pinned && <span className="shrink-0">· not on map</span>}
                    </span>
                    {critical > 0 && (
                      <span className="mt-0.5 block text-xs font-semibold text-severity-critical tabular-nums">
                        {critical} critical {critical === 1 ? 'report' : 'reports'}
                      </span>
                    )}
                  </button>
                  <Link
                    href={`/projects?project=${encodeURIComponent(project.id)}`}
                    aria-label={`Open project ${project.name}`}
                    className="flex min-w-11 items-center justify-center text-slate-600 hover:text-primary-strong focus-visible:outline-offset-[-2px]"
                  >
                    <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </section>
  )
}
