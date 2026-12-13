import type { Role } from '@/app/types'

/**
 * Single source of truth for the workspace destinations: the sidebar renders
 * from this list and the global search builds its Pages group from it, so the
 * two cannot drift apart. Icons are named, not imported, so this module stays
 * free of React and can be used by node tests.
 */
export type NavIconName =
  | 'LayoutDashboard'
  | 'FolderKanban'
  | 'Globe2'
  | 'ClipboardList'
  | 'FileText'
  | 'ScanLine'
  | 'Tag'
  | 'UserCircle'
  | 'Settings'

export type NavPageId =
  | 'dashboard'
  | 'projects'
  | 'environmental'
  | 'reports'
  | 'document'
  | 'ar'
  | 'annotate'
  | 'profile'
  | 'settings'

export interface NavItem {
  id: NavPageId
  href: string
  label: string
  icon: NavIconName
  roles: readonly Role[]
  /** Pages whose scope bar reads `?project=`. */
  projectScoped?: boolean
}

export const NAV_ITEMS: readonly NavItem[] = [
  { id: 'dashboard', href: '/dashboard', label: 'Dashboard', icon: 'LayoutDashboard', roles: ['admin', 'engineer'], projectScoped: true },
  { id: 'projects', href: '/projects', label: 'Projects', icon: 'FolderKanban', roles: ['admin', 'engineer', 'inspector'] },
  { id: 'environmental', href: '/environmental', label: 'Environmental View', icon: 'Globe2', roles: ['admin', 'engineer'], projectScoped: true },
  { id: 'reports', href: '/reports', label: 'Reports', icon: 'ClipboardList', roles: ['admin', 'engineer'], projectScoped: true },
  { id: 'document', href: '/document', label: 'Documents', icon: 'FileText', roles: ['admin', 'engineer', 'inspector'], projectScoped: true },
  { id: 'ar', href: '/ar', label: 'Live Image Scanning', icon: 'ScanLine', roles: ['inspector', 'admin'] },
  { id: 'annotate', href: '/annotate', label: 'Annotate', icon: 'Tag', roles: ['inspector', 'engineer', 'admin'] },
  { id: 'profile', href: '/profile', label: 'My Profile', icon: 'UserCircle', roles: ['admin', 'engineer', 'inspector', 'viewer'] },
  { id: 'settings', href: '/settings', label: 'Settings', icon: 'Settings', roles: ['admin'] },
]

export function navItemsForRole(role: Role): NavItem[] {
  return NAV_ITEMS.filter((item) => item.roles.includes(role))
}

/**
 * Pages a role may open, which can be wider than the sidebar. Viewers land on
 * /reports (their home route) although the sidebar does not list it for them.
 */
export function openablePagesForRole(role: Role): NavItem[] {
  const pages = navItemsForRole(role)
  if (role === 'viewer') {
    const reports = NAV_ITEMS.find((item) => item.id === 'reports')
    if (reports) pages.unshift(reports)
  }
  return pages
}
