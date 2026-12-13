import type { Role } from '@/app/types'
import type { EntityType, SearchItem } from './types'
import { projectHref } from './static-index'

/**
 * Record types each role may find: the records behind the pages it can open.
 * Mirrors the gate inside public.search_workspace (migration 027); the route
 * handler applies it too, as defence in depth.
 */
export const ROLE_ENTITY_TYPES: Record<Role, readonly EntityType[]> = {
  admin: ['project', 'report', 'inspection', 'building', 'floor', 'element', 'maintenance', 'hotspot', 'hazard-layer', 'user'],
  engineer: ['project', 'report', 'inspection', 'building', 'floor', 'element', 'maintenance', 'hotspot'],
  inspector: ['project', 'inspection', 'building', 'floor', 'element'],
  viewer: ['report'],
}

export const ADMIN_ONLY_TYPES: readonly EntityType[] = ['hazard-layer', 'user']

/** One row of public.search_workspace. */
export interface SearchRow {
  entity_type: string
  entity_id: string
  title: string
  code: string | null
  breadcrumb: string[] | null
  status: string | null
  keywords: string[] | null
  project_id: string | null
  building_id: string | null
  floor_id: string | null
  updated_at: string | null
  rank: number | null
}

const query = (params: Record<string, string | null | undefined>) => {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) if (value) search.set(key, value)
  const text = search.toString()
  return text ? `?${text}` : ''
}

/** Maps an RPC row to a result row with its destination for this role, or null if the role may not see it. */
export function rowToItem(row: SearchRow, role: Role): SearchItem | null {
  const type = row.entity_type as EntityType
  if (!ROLE_ENTITY_TYPES[role].includes(type)) return null
  const base = {
    key: `${type}:${row.entity_id}`,
    type,
    id: row.entity_id,
    title: row.title,
    code: row.code ?? undefined,
    breadcrumb: (row.breadcrumb ?? []).filter(Boolean),
    keywords: (row.keywords ?? []).filter(Boolean),
    status: row.status ?? undefined,
    projectId: row.project_id ?? undefined,
    updatedAt: row.updated_at ?? undefined,
  }
  const project = row.project_id
  switch (type) {
    case 'project':
      return { ...base, href: projectHref(role, row.entity_id), icon: 'FolderKanban' }
    case 'report':
      return { ...base, href: `/reports/${row.entity_id}`, icon: 'ClipboardList' }
    case 'inspection':
      return { ...base, href: `/document${query({ project, inspection: row.entity_id })}`, icon: 'FileText' }
    case 'building':
      return { ...base, href: `/document${query({ project, building: row.entity_id })}`, icon: 'Building2' }
    case 'floor':
      return { ...base, href: `/document${query({ project, building: row.building_id, floor: row.entity_id })}`, icon: 'Building2' }
    case 'element':
      return {
        ...base,
        href: `/document${query({ project, building: row.building_id, floor: row.floor_id, element: row.entity_id })}`,
        icon: 'Building2',
      }
    case 'maintenance':
      return { ...base, href: `/dashboard${query({ project, focus: `maintenance-${row.entity_id},maintenance-panel` })}`, icon: 'Wrench' }
    case 'hotspot':
      return { ...base, href: `/dashboard${query({ project, focus: `hotspot-${row.entity_id},hotspot-panel` })}`, icon: 'LayoutDashboard' }
    case 'hazard-layer':
      return { ...base, href: '/settings?tab=geohazard', icon: 'Layers' }
    case 'user':
      return { ...base, href: '/settings?tab=users', icon: 'UserCircle' }
    default:
      return null
  }
}
