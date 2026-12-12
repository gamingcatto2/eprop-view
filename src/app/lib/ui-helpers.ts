import type { MaintenanceStatus } from '@/app/types'

export interface DashboardKpiLinks {
  activeProjects: string
  criticalRisk: string
  inReview: string
  completed: string
}

export function buildDashboardKpiLinks(projectId?: string): DashboardKpiLinks {
  const trimmed = (projectId ?? '').trim()
  if (!trimmed) {
    return {
      activeProjects: '/projects',
      criticalRisk: '/reports?status=critical',
      inReview: '/reports?status=in_review',
      completed: '/reports?status=completed',
    }
  }
  const enc = encodeURIComponent(trimmed)
  return {
    activeProjects: `/projects?project=${enc}`,
    criticalRisk: `/reports?project=${enc}&status=critical`,
    inReview: `/reports?project=${enc}&status=in_review`,
    completed: `/reports?project=${enc}&status=completed`,
  }
}

export interface HotspotTaskSource {
  title: string
  description: string
  severity: string
  projectId?: string
}

export interface MaintenanceTaskDraft {
  project_id: string
  title: string
  location: string
  risk_score: number
  status: MaintenanceStatus
  notes: string
}

const SEVERITY_RISK_SCORE: Record<string, number> = {
  critical: 9.0,
  high: 7.5,
  moderate: 5.5,
  medium: 5.5,
  low: 3.0,
}

export function buildMaintenanceDraftFromHotspot(
  hotspot: HotspotTaskSource,
  fallbackProjectId: string
): MaintenanceTaskDraft {
  const normalizedSeverity = hotspot.severity.trim().toLowerCase()
  const riskScore = SEVERITY_RISK_SCORE[normalizedSeverity] ?? 5.5
  return {
    project_id: hotspot.projectId || fallbackProjectId,
    title: `Inspect & repair: ${hotspot.title.trim()}`,
    location: hotspot.title.trim(),
    risk_score: riskScore,
    status: 'pending',
    notes: hotspot.description.trim() || 'Created from dashboard sector hotspot.',
  }
}

export type DocumentImageScope =
  | { mode: 'all' }
  | { mode: 'single'; inspectionId: string }
  | { mode: 'inspections'; inspectionIds: string[] }

export function resolveDocumentImageScope(
  inspectionId: string,
  projectId: string,
  visibleInspectionIds: string[]
): DocumentImageScope {
  if (inspectionId && inspectionId !== 'all') {
    return { mode: 'single', inspectionId }
  }
  if (projectId.trim()) {
    return { mode: 'inspections', inspectionIds: visibleInspectionIds }
  }
  return { mode: 'all' }
}

export interface ReportReviewSummaryInput {
  contentUpdatedAt?: string | null
  recommendations: { status: string; signed_at?: string | null }[]
  limitations: { standard_exclusions?: string[] | null; free_text?: string | null } | null
  costEstimates: {
    confirmed_at?: string | null
    override_php?: number | null
    table_estimate_php?: number | null
  }[]
}

export interface ReportReviewSummary {
  signedRecommendations: number
  draftRecommendations: number
  limitationsCount: number
  confirmedCosts: number
  unconfirmedCosts: number
  totalConfirmedPhp: number
}

export function summarizeReportReview(input: ReportReviewSummaryInput): ReportReviewSummary {
  const updatedMs = input.contentUpdatedAt ? Date.parse(input.contentUpdatedAt) : null

  let signedRecommendations = 0
  let draftRecommendations = 0
  for (const rec of input.recommendations) {
    if (rec.status === 'signed') {
      if (rec.signed_at && (updatedMs === null || Date.parse(rec.signed_at) >= updatedMs)) {
        signedRecommendations += 1
      }
    } else if (rec.status === 'draft') {
      draftRecommendations += 1
    }
  }

  let limitationsCount = 0
  if (input.limitations) {
    limitationsCount += (input.limitations.standard_exclusions ?? []).filter((s) => s.trim().length > 0).length
    if (input.limitations.free_text && input.limitations.free_text.trim().length > 0) {
      limitationsCount += 1
    }
  }

  let confirmedCosts = 0
  let unconfirmedCosts = 0
  let totalConfirmedPhp = 0
  for (const est of input.costEstimates) {
    if (est.confirmed_at) {
      confirmedCosts += 1
      const amount = est.override_php ?? est.table_estimate_php ?? 0
      totalConfirmedPhp += Number(amount) || 0
    } else {
      unconfirmedCosts += 1
    }
  }

  return {
    signedRecommendations,
    draftRecommendations,
    limitationsCount,
    confirmedCosts,
    unconfirmedCosts,
    totalConfirmedPhp,
  }
}

const EXACT_HEADER_TITLES: Record<string, string> = {
  '/dashboard': 'Dashboard',
  '/projects': 'Projects',
  '/environmental': 'Environmental View',
  '/reports': 'Reports',
  '/document': 'Documents',
  '/ar': 'Live Image Scanning',
  '/annotate': 'Annotate',
  '/profile': 'My Profile',
  '/settings': 'Settings',
}

export function resolveHeaderTitle(pathname: string): string {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  if (EXACT_HEADER_TITLES[normalized]) {
    return EXACT_HEADER_TITLES[normalized]
  }
  if (normalized.startsWith('/reports/')) return 'Report Review'
  if (normalized.startsWith('/annotate/')) return 'Annotate'
  if (normalized.startsWith('/projects/')) return 'Projects'
  if (normalized.startsWith('/document/')) return 'Documents'
  if (normalized.startsWith('/environmental/')) return 'Environmental View'
  if (normalized.startsWith('/settings/')) return 'Settings'
  if (normalized.startsWith('/profile/')) return 'My Profile'
  if (normalized.startsWith('/ar/')) return 'Live Image Scanning'
  return 'Dashboard'
}

export function hasExistingMaintenanceTaskForHotspot(
  hotspotTitle: string,
  projectId: string | undefined,
  tasks: { title: string; project_id: string }[]
): boolean {
  const trimmed = hotspotTitle.trim().toLowerCase()
  if (!trimmed) return false
  const expectedDraftTitle = `inspect & repair: ${trimmed}`
  return tasks.some((task) => {
    if (projectId && task.project_id !== projectId) return false
    const taskTitle = task.title.trim().toLowerCase()
    return taskTitle === expectedDraftTitle || taskTitle === trimmed
  })
}

export interface ProjectPersonnelRoster {
  engineers: string[]
  inspectors: string[]
}

export function resolveProjectPersonnel(
  projectId: string,
  inspections: { project_id: string; lead_inspector_id?: string | null }[],
  reports: {
    project_id: string
    lead_inspector_id?: string | null
    lead_inspector_name?: string
    created_by?: string | null
    created_by_name?: string
    reviewed_by?: string | null
    reviewed_by_name?: string
  }[],
  staffProfiles: { id: string; full_name: string; role: string }[]
): ProjectPersonnelRoster {
  const profileById = new Map(staffProfiles.map((p) => [p.id, p]))
  const engineers = new Set<string>()
  const inspectors = new Set<string>()

  const addById = (
    id: string | null | undefined,
    fallbackName: string | undefined,
    defaultBucket: 'engineer' | 'inspector'
  ) => {
    const profile = id ? profileById.get(id) : undefined
    const name = (profile?.full_name || fallbackName || '').trim()
    if (!name || name.toLowerCase() === 'system') return
    const role = profile?.role
    if (role === 'inspector') {
      inspectors.add(name)
    } else if (role === 'engineer' || role === 'admin') {
      engineers.add(name)
    } else if (defaultBucket === 'inspector') {
      inspectors.add(name)
    } else {
      engineers.add(name)
    }
  }

  for (const inspection of inspections) {
    if (inspection.project_id !== projectId) continue
    addById(inspection.lead_inspector_id, undefined, 'inspector')
  }

  for (const report of reports) {
    if (report.project_id !== projectId) continue
    addById(report.reviewed_by, report.reviewed_by_name, 'engineer')
    addById(report.created_by, report.created_by_name, 'engineer')
    addById(report.lead_inspector_id, report.lead_inspector_name, 'inspector')
  }

  return {
    engineers: Array.from(engineers),
    inspectors: Array.from(inspectors),
  }
}

export type ReportReviewTabKey = 'overview' | 'edit' | 'recommendations' | 'costs' | 'detections' | 'history'

const VALID_REVIEW_TABS = new Set<ReportReviewTabKey>([
  'overview',
  'edit',
  'recommendations',
  'costs',
  'detections',
  'history',
])

export function parseReportReviewTab(rawTab?: string | null): ReportReviewTabKey {
  const normalized = (rawTab ?? '').trim().toLowerCase() as ReportReviewTabKey
  return VALID_REVIEW_TABS.has(normalized) ? normalized : 'overview'
}

export type ReportStatusFilter = 'all' | 'open' | 'in_review' | 'critical' | 'completed'

const VALID_REPORT_STATUS_FILTERS = new Set<ReportStatusFilter>(['all', 'open', 'in_review', 'critical', 'completed'])

/** Reads the Reports page `?status=` quick filter; anything unknown means "all". */
export function parseReportStatusFilter(rawStatus?: string | null): ReportStatusFilter {
  const normalized = (rawStatus ?? '').trim().toLowerCase() as ReportStatusFilter
  return VALID_REPORT_STATUS_FILTERS.has(normalized) ? normalized : 'all'
}

export interface PaginatedSlice<T> {
  items: T[]
  currentPage: number
  totalPages: number
  totalItems: number
  startIndex: number
  endIndex: number
}

export function paginateItems<T>(items: T[], page: number, pageSize: number): PaginatedSlice<T> {
  const safeSize = Math.max(1, Math.floor(pageSize))
  const totalItems = items.length
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize))
  const requested = Number.isFinite(page) ? Math.floor(page) : 1
  const currentPage = Math.min(totalPages, Math.max(1, requested))
  if (totalItems === 0) {
    return { items: [], currentPage: 1, totalPages: 1, totalItems: 0, startIndex: 0, endIndex: 0 }
  }
  const offset = (currentPage - 1) * safeSize
  const slice = items.slice(offset, offset + safeSize)
  return {
    items: slice,
    currentPage,
    totalPages,
    totalItems,
    startIndex: offset + 1,
    endIndex: offset + slice.length,
  }
}

export function resolveFocusedItemPage(
  items: { id: string }[],
  targetId: string,
  pageSize: number
): number | null {
  if (!targetId) return null
  const safeSize = Math.max(1, Math.floor(pageSize))
  const index = items.findIndex((item) => item.id === targetId)
  if (index < 0) return null
  return Math.floor(index / safeSize) + 1
}
