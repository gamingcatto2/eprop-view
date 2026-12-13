import type { Role } from '@/app/types'
import { hasCapability } from '@/app/lib/role-utils'
import { openablePagesForRole } from '@/app/lib/navigation'
import { PAGE_ALIASES, SETTINGS_SECTIONS } from '@/app/lib/search-aliases'
import type { SearchItem } from './types'

export interface ProjectRef {
  id: string
  name: string
  location?: string | null
}

const withProject = (href: string, projectId?: string | null) =>
  projectId ? `${href}${href.includes('?') ? '&' : '?'}project=${encodeURIComponent(projectId)}` : href

export function pageItems(role: Role): SearchItem[] {
  return openablePagesForRole(role).map((page) => ({
    key: `page:${page.id}`,
    type: 'page',
    id: page.id,
    title: page.label,
    breadcrumb: ['Workspace'],
    aliases: PAGE_ALIASES[page.id],
    href: page.href,
    pageId: page.id,
    icon: page.icon,
  }))
}

/** Admin settings sections. Other roles get none (the proxy redirects them away from /settings). */
export function settingsItems(role: Role): SearchItem[] {
  if (role !== 'admin') return []
  return SETTINGS_SECTIONS.map((section) => ({
    key: `setting:${section.id}`,
    type: 'setting',
    id: section.id,
    title: section.label,
    breadcrumb: [section.id === 'storage' ? 'Documents' : section.id === 'backup' ? 'Reports' : 'Settings'],
    aliases: section.aliases,
    href: section.href,
    icon: 'Settings',
  }))
}

/**
 * Actions are results too. Each one navigates, copies, or signs out through
 * the existing client flow; none performs a server mutation (brief §4.4).
 */
export function actionItems(role: Role, project?: ProjectRef | null): SearchItem[] {
  const actions: SearchItem[] = []
  const canOpen = (pageId: string) => openablePagesForRole(role).some((page) => page.id === pageId)

  // Same gate as the New project button on /projects today.
  if (role === 'admin') {
    actions.push({
      key: 'action:new-project', type: 'action', id: 'new-project', title: 'New project',
      breadcrumb: ['Projects'], aliases: ['create project', 'add project', 'add site'],
      href: '/projects?create=1', icon: 'Plus',
    })
  }
  if (hasCapability(role, 'inspection:create') && canOpen('document')) {
    actions.push({
      key: 'action:new-inspection', type: 'action', id: 'new-inspection', title: 'New inspection',
      breadcrumb: ['Documents'], aliases: ['create inspection', 'add inspection', 'start inspection'],
      href: withProject('/document?focus=new-inspection', project?.id), icon: 'Plus',
    })
  }
  if (project && canOpen('environmental')) {
    actions.push({
      key: `action:hazard-map:${project.id}`, type: 'action', id: `hazard-map:${project.id}`,
      title: `Open hazard map for ${project.name}`, breadcrumb: ['Environmental View'],
      aliases: ['hazard map', 'geohazard'], href: withProject('/environmental', project.id),
      projectId: project.id, icon: 'Globe2',
    })
  }
  if (hasCapability(role, 'report:export') && canOpen('reports')) {
    actions.push(
      {
        key: 'action:export-reports', type: 'action', id: 'export-reports', title: 'Export reports CSV',
        breadcrumb: ['Reports'], aliases: ['download reports', 'csv'],
        href: withProject('/reports?focus=export-reports', project?.id), icon: 'FileSpreadsheet',
      },
      {
        key: 'action:export-detections', type: 'action', id: 'export-detections', title: 'Export detections CSV',
        breadcrumb: ['Reports'], aliases: ['download detections', 'csv', 'ai findings'],
        href: withProject('/reports?focus=export-detections', project?.id), icon: 'FileSpreadsheet',
      },
    )
  }
  if (hasCapability(role, 'report:export') && canOpen('dashboard')) {
    actions.push({
      key: 'action:export-maintenance', type: 'action', id: 'export-maintenance', title: 'Export maintenance CSV',
      breadcrumb: ['Dashboard'], aliases: ['download maintenance', 'csv', 'tasks'],
      href: withProject('/dashboard?focus=export-maintenance', project?.id), icon: 'FileSpreadsheet',
    })
  }
  actions.push(
    {
      key: 'action:copy-link', type: 'action', id: 'copy-link', title: 'Copy link to this page',
      breadcrumb: ['Current page'], aliases: ['share', 'url', 'clipboard'], actionId: 'copy-link', icon: 'Copy',
    },
    {
      key: 'action:sign-out', type: 'action', id: 'sign-out', title: 'Sign out',
      breadcrumb: ['Account'], aliases: ['log out', 'logout', 'sign off'], actionId: 'sign-out', icon: 'LogOut',
    },
  )
  return actions
}

/**
 * "Pages for <project>": the project-scoped pages the role can open, each
 * with `?project=` set. Inspectors only get Documents.
 */
export function projectPageItems(role: Role, project: ProjectRef): SearchItem[] {
  return openablePagesForRole(role)
    .filter((page) => page.projectScoped)
    .map((page) => ({
      key: `project-page:${page.id}:${project.id}`,
      type: 'project-page' as const,
      id: `${page.id}:${project.id}`,
      title: `${page.label} — ${project.name}`,
      breadcrumb: project.location ? [project.location] : [],
      aliases: [...(project.location ? [project.location] : []), ...PAGE_ALIASES[page.id]],
      href: withProject(page.href, project.id),
      pageId: page.id,
      projectId: project.id,
      icon: page.icon,
    }))
}

/** Where a project row opens: its dashboard for admins and engineers, the directory row for others. */
export function projectHref(role: Role, projectId: string): string {
  return openablePagesForRole(role).some((page) => page.id === 'dashboard')
    ? withProject('/dashboard', projectId)
    : withProject('/projects', projectId)
}

/** Everything searchable without a server call, for one role. */
export function buildStaticIndex(role: Role, project?: ProjectRef | null): SearchItem[] {
  return [...pageItems(role), ...settingsItems(role), ...actionItems(role, project)]
}

