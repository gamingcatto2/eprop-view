import type { MaintenanceStatus } from '@/app/types'

export interface DashboardKpiLinks {
  activeProjects: string
  criticalRisk: string
  inReview: string
  completed: string
}

export function buildDashboardKpiLinks(): DashboardKpiLinks {
  return {
    activeProjects: '/projects',
    criticalRisk: '/reports?status=critical',
    inReview: '/reports?status=in_review',
    completed: '/reports?status=completed',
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
