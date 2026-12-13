import type { SupabaseClient } from '@supabase/supabase-js'
import type { SearchRow } from './entity-access'
import { normalize } from './parse'
import type { EntityType } from './types'

/**
 * Record search for a database that does not have public.search_workspace
 * (migration 027). Plain table reads through the caller's cookie-session
 * client, so RLS still applies to every row; the route has already limited
 * `types` to what the role may find. Matching mirrors the RPC: every term must
 * appear in the row's own names or its project's name or location.
 *
 * It reads up to SCAN_LIMIT rows per table and filters here, which suits demo
 * datasets. Floors and structural elements are not covered: apply 027 for
 * those, and for trigram typo matching on the server.
 */

const SCAN_LIMIT = 500

type Text = string | null | undefined

interface ProjectRow { id: string; name: string; location: Text; status: Text; archived_at: Text; updated_at: Text }
interface ReportRow { id: string; title: string; report_id: Text; location: Text; status: Text; risk_score: number | null; project_id: string; updated_at: Text }
interface InspectionRow {
  id: string; location: Text; structural_element: Text; floor: Text; status: Text; risk_level: Text; inspection_date: Text
  project_id: string; building_id: string | null; floor_id: string | null; updated_at: Text
}
interface BuildingRow { id: string; name: string; code: Text; project_id: string; updated_at: Text }
interface MaintenanceRow { id: string; title: string; location: Text; status: Text; risk_score: number | null; project_id: string; updated_at: Text }
interface HotspotRow { id: string; title: string; severity: Text; project_id: string; created_at: Text }
interface ZoneRow { id: string; name: string; zone_type: Text; risk_level: Text; is_active: boolean | null; project_id: string | null; created_at: Text }
interface ProfileRow { id: string; full_name: Text; role: Text; department: Text; is_active: boolean | null; created_at: Text }

export interface FallbackInput {
  terms: string[]
  types: EntityType[]
  states: string[]
  limit: number
}

const riskBand = (score: number | null) =>
  score == null ? null : score >= 8 ? 'critical' : score >= 6 ? 'high' : score >= 4 ? 'moderate' : 'low'

const present = (values: Text[]): string[] => values.filter((value): value is string => !!value)

const titleCase = (text: string) => text.replace(/_/g, ' ').replace(/\b\p{L}/gu, (letter) => letter.toUpperCase())

export async function searchWithoutRpc(supabase: SupabaseClient, input: FallbackInput): Promise<SearchRow[]> {
  const { types, states, limit } = input
  const needles = input.terms.map(normalize).filter(Boolean)
  const wants = (type: EntityType) => types.includes(type)

  const matches = (...fields: Text[]) => {
    const haystack = normalize(present(fields).join(' '))
    return needles.every((needle) => haystack.includes(needle))
  }
  const stateOk = (...values: Text[]) => states.length === 0 || values.some((value) => !!value && states.includes(value))

  const read = async <T,>(table: string, columns: string): Promise<T[]> => {
    const { data, error } = await supabase.from(table).select(columns).limit(SCAN_LIMIT)
    if (error) throw new Error(`${table}: ${error.message}`)
    return (data ?? []) as T[]
  }
  const none = <T,>(): Promise<T[]> => Promise.resolve([])

  const needsProjects = types.some((type) => type !== 'user')
  const needsBuildings = wants('building') || wants('inspection')
  const [projects, buildings, reports, inspections, maintenance, hotspots, zones, profiles] = await Promise.all([
    needsProjects ? read<ProjectRow>('projects', 'id, name, location, status, archived_at, updated_at') : none<ProjectRow>(),
    needsBuildings ? read<BuildingRow>('buildings', 'id, name, code, project_id, updated_at') : none<BuildingRow>(),
    wants('report') ? read<ReportRow>('reports', 'id, title, report_id, location, status, risk_score, project_id, updated_at') : none<ReportRow>(),
    wants('inspection')
      ? read<InspectionRow>('inspections', 'id, location, structural_element, floor, status, risk_level, inspection_date, project_id, building_id, floor_id, updated_at')
      : none<InspectionRow>(),
    wants('maintenance') ? read<MaintenanceRow>('maintenance_priorities', 'id, title, location, status, risk_score, project_id, updated_at') : none<MaintenanceRow>(),
    wants('hotspot') ? read<HotspotRow>('risk_hotspots', 'id, title, severity, project_id, created_at') : none<HotspotRow>(),
    wants('hazard-layer') ? read<ZoneRow>('geospatial_zones', 'id, name, zone_type, risk_level, is_active, project_id, created_at') : none<ZoneRow>(),
    wants('user') ? read<ProfileRow>('profiles', 'id, full_name, role, department, is_active, created_at') : none<ProfileRow>(),
  ])

  const projectById = new Map(projects.map((project) => [project.id, project]))
  const buildingById = new Map(buildings.map((building) => [building.id, building]))

  const out: SearchRow[] = []
  const take = (rows: SearchRow[]) => out.push(...rows.slice(0, limit))
  const row = (fields: Omit<SearchRow, 'code' | 'building_id' | 'floor_id' | 'rank'> & Partial<SearchRow>): SearchRow => ({
    code: null, building_id: null, floor_id: null, rank: null, ...fields,
  })

  if (wants('project')) {
    take(projects.flatMap((p) => {
      const status = p.archived_at ? 'archived' : p.status ?? null
      if (!matches(p.name, p.location) || !stateOk(status)) return []
      return [row({
        entity_type: 'project', entity_id: p.id, title: p.name, breadcrumb: present([p.location]), status,
        keywords: present([status, p.location]), project_id: p.id, updated_at: p.updated_at ?? null,
      })]
    }))
  }

  if (wants('report')) {
    take(reports.flatMap((r) => {
      const project = projectById.get(r.project_id)
      const band = riskBand(r.risk_score)
      if (!matches(r.title, r.report_id, r.location, project?.name, project?.location) || !stateOk(r.status, band)) return []
      return [row({
        entity_type: 'report', entity_id: r.id, title: r.title, code: r.report_id ?? null, breadcrumb: present([project?.name]),
        status: r.status ?? null, keywords: present([r.status, band, project?.location]), project_id: r.project_id,
        updated_at: r.updated_at ?? null,
      })]
    }))
  }

  if (wants('inspection')) {
    take(inspections.flatMap((i) => {
      const project = projectById.get(i.project_id)
      const building = i.building_id ? buildingById.get(i.building_id) : undefined
      if (!matches(i.location, i.structural_element, i.floor, building?.name, project?.name, project?.location, i.status?.replace(/_/g, ' '), i.risk_level, i.inspection_date)
        || !stateOk(i.status, i.risk_level)) return []
      return [row({
        entity_type: 'inspection', entity_id: i.id,
        title: `${titleCase(i.structural_element || 'general')} inspection · ${i.inspection_date ?? ''}`.trim(),
        breadcrumb: present([project?.name, building?.name, i.floor]), status: i.status ?? null,
        keywords: present([i.status, i.risk_level, i.structural_element, i.location, project?.location]),
        project_id: i.project_id, building_id: i.building_id, floor_id: i.floor_id, updated_at: i.updated_at ?? null,
      })]
    }))
  }

  if (wants('building') && states.length === 0) {
    take(buildings.flatMap((b) => {
      const project = projectById.get(b.project_id)
      if (!matches(b.name, b.code, project?.name, project?.location)) return []
      return [row({
        entity_type: 'building', entity_id: b.id, title: b.name, code: b.code ?? null, breadcrumb: present([project?.name]),
        status: null, keywords: present([b.code, project?.location]), project_id: b.project_id, building_id: b.id,
        updated_at: b.updated_at ?? null,
      })]
    }))
  }

  if (wants('maintenance')) {
    take(maintenance.flatMap((m) => {
      const project = projectById.get(m.project_id)
      const band = riskBand(m.risk_score)
      if (!matches(m.title, m.location, project?.name, project?.location) || !stateOk(m.status, band)) return []
      return [row({
        entity_type: 'maintenance', entity_id: m.id, title: m.title, breadcrumb: present([project?.name, m.location]),
        status: m.status ?? null, keywords: present([m.status, band, project?.location]), project_id: m.project_id,
        updated_at: m.updated_at ?? null,
      })]
    }))
  }

  if (wants('hotspot')) {
    take(hotspots.flatMap((h) => {
      const project = projectById.get(h.project_id)
      if (!matches(h.title, project?.name, project?.location) || !stateOk(h.severity)) return []
      return [row({
        entity_type: 'hotspot', entity_id: h.id, title: h.title, breadcrumb: present([project?.name]), status: h.severity ?? null,
        keywords: present([h.severity, project?.location]), project_id: h.project_id, updated_at: h.created_at ?? null,
      })]
    }))
  }

  if (wants('hazard-layer') && states.length === 0) {
    take(zones.flatMap((z) => {
      const project = z.project_id ? projectById.get(z.project_id) : undefined
      if (!matches(z.name, z.zone_type?.replace(/_/g, ' '), project?.name)) return []
      return [row({
        entity_type: 'hazard-layer', entity_id: z.id, title: z.name, breadcrumb: [project?.name ?? 'Regional layer'],
        status: z.zone_type ?? null, keywords: present([z.zone_type, z.risk_level, z.is_active === false ? 'inactive' : null]),
        project_id: z.project_id, updated_at: z.created_at ?? null,
      })]
    }))
  }

  if (wants('user') && states.length === 0) {
    take(profiles.flatMap((u) => {
      if (!matches(u.full_name, u.role, u.department)) return []
      return [row({
        entity_type: 'user', entity_id: u.id, title: u.full_name || 'Unnamed user', breadcrumb: present([u.department]),
        status: u.role ?? null, keywords: present([u.role, u.is_active === false ? 'deactivated' : null]), project_id: null,
        updated_at: u.created_at ?? null,
      })]
    }))
  }

  return out
}
