import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildDashboardKpiLinks,
  buildMaintenanceDraftFromHotspot,
  hasExistingMaintenanceTaskForHotspot,
  paginateItems,
  parseReportReviewTab,
  parseReportStatusFilter,
  resolveDocumentImageScope,
  resolveFocusedItemPage,
  resolveHeaderTitle,
  resolveProjectPersonnel,
  summarizeReportReview,
} from './ui-helpers'

describe('Dashboard KPI shortcut links', () => {
  test('links Critical, In review, and Completed KPI cards to pre-filtered report status URLs', () => {
    const links = buildDashboardKpiLinks()
    assert.equal(links.activeProjects, '/projects')
    assert.equal(links.criticalRisk, '/reports?status=critical')
    assert.equal(links.inReview, '/reports?status=in_review')
    assert.equal(links.completed, '/reports?status=completed')
  })

  test('appends project scope parameter to all KPI shortcuts when a project is selected', () => {
    const links = buildDashboardKpiLinks('proj-99')
    assert.equal(links.activeProjects, '/projects?project=proj-99')
    assert.equal(links.criticalRisk, '/reports?project=proj-99&status=critical')
    assert.equal(links.inReview, '/reports?project=proj-99&status=in_review')
    assert.equal(links.completed, '/reports?project=proj-99&status=completed')
  })
})

describe('Hotspot-to-maintenance task draft builder', () => {
  test('maps critical hotspot into a high-risk pending maintenance draft', () => {
    const draft = buildMaintenanceDraftFromHotspot(
      {
        title: 'North Wall Shear Crack',
        description: 'Diagonal cracking observed near column grid B2.',
        severity: 'critical',
        projectId: 'proj-1',
      },
      'fallback-proj'
    )

    assert.equal(draft.project_id, 'proj-1')
    assert.equal(draft.title, 'Inspect & repair: North Wall Shear Crack')
    assert.equal(draft.risk_score, 9.0)
    assert.equal(draft.status, 'pending')
    assert.match(draft.notes, /Diagonal cracking/)
  })

  test('falls back to default project id when AR or AI item has no projectId', () => {
    const draft = buildMaintenanceDraftFromHotspot(
      {
        title: 'Spalling detection',
        description: 'AI severity score 62/100.',
        severity: 'moderate',
      },
      'fallback-proj'
    )

    assert.equal(draft.project_id, 'fallback-proj')
    assert.equal(draft.risk_score, 5.5)
  })
})

describe('Documents photo scope resolution', () => {
  test('returns global all mode when viewing all inspections with no project filter', () => {
    const scope = resolveDocumentImageScope('all', '', ['insp-1', 'insp-2'])
    assert.deepEqual(scope, { mode: 'all' })
  })

  test('scopes all inspections to the filtered project inspection ids when project filter is active', () => {
    const scope = resolveDocumentImageScope('all', 'proj-42', ['insp-a', 'insp-b'])
    assert.deepEqual(scope, { mode: 'inspections', inspectionIds: ['insp-a', 'insp-b'] })
  })

  test('returns empty inspections list when project filter has zero inspections', () => {
    const scope = resolveDocumentImageScope('all', 'proj-empty', [])
    assert.deepEqual(scope, { mode: 'inspections', inspectionIds: [] })
  })

  test('returns single inspection scope when a specific inspection is selected', () => {
    const scope = resolveDocumentImageScope('insp-9', 'proj-42', ['insp-9', 'insp-10'])
    assert.deepEqual(scope, { mode: 'single', inspectionId: 'insp-9' })
  })
})

describe('Live report review summary for preview pane', () => {
  test('counts current signed recommendations, drafts, limitations, and confirmed PHP totals accurately', () => {
    const summary = summarizeReportReview({
      contentUpdatedAt: '2026-12-10T10:00:00Z',
      recommendations: [
        { status: 'signed', signed_at: '2026-12-10T12:00:00Z' },
        { status: 'signed', signed_at: '2026-12-09T09:00:00Z' }, // stale signature predates edit
        { status: 'draft', signed_at: null },
      ],
      limitations: {
        standard_exclusions: ['Visual assessment only', 'No load testing'],
        free_text: 'Roof slab obstructed by HVAC units.',
      },
      costEstimates: [
        { confirmed_at: '2026-12-10T13:00:00Z', override_php: 150000, table_estimate_php: 120000 },
        { confirmed_at: '2026-12-10T14:00:00Z', override_php: null, table_estimate_php: 45000 },
        { confirmed_at: null, override_php: null, table_estimate_php: 90000 },
      ],
    })

    assert.equal(summary.signedRecommendations, 1)
    assert.equal(summary.draftRecommendations, 1)
    assert.equal(summary.limitationsCount, 3)
    assert.equal(summary.confirmedCosts, 2)
    assert.equal(summary.unconfirmedCosts, 1)
    assert.equal(summary.totalConfirmedPhp, 195000)
  })

  test('handles missing review records cleanly with zeros', () => {
    const summary = summarizeReportReview({
      contentUpdatedAt: null,
      recommendations: [],
      limitations: null,
      costEstimates: [],
    })

    assert.equal(summary.signedRecommendations, 0)
    assert.equal(summary.draftRecommendations, 0)
    assert.equal(summary.limitationsCount, 0)
    assert.equal(summary.confirmedCosts, 0)
    assert.equal(summary.unconfirmedCosts, 0)
    assert.equal(summary.totalConfirmedPhp, 0)
  })
})

describe('Top header title resolution', () => {
  test('maps every main route including Annotate and My Profile without falling back to Dashboard', () => {
    assert.equal(resolveHeaderTitle('/dashboard'), 'Dashboard')
    assert.equal(resolveHeaderTitle('/projects'), 'Projects')
    assert.equal(resolveHeaderTitle('/environmental'), 'Environmental View')
    assert.equal(resolveHeaderTitle('/reports'), 'Reports')
    assert.equal(resolveHeaderTitle('/document'), 'Documents')
    assert.equal(resolveHeaderTitle('/ar'), 'Live Image Scanning')
    assert.equal(resolveHeaderTitle('/annotate'), 'Annotate')
    assert.equal(resolveHeaderTitle('/profile'), 'My Profile')
    assert.equal(resolveHeaderTitle('/settings'), 'Settings')
  })

  test('maps nested dynamic routes and trailing slashes accurately', () => {
    assert.equal(resolveHeaderTitle('/annotate/img-123'), 'Annotate')
    assert.equal(resolveHeaderTitle('/reports/rpt-456'), 'Report Review')
    assert.equal(resolveHeaderTitle('/profile/'), 'My Profile')
  })
})

describe('Duplicate hotspot maintenance task guard', () => {
  test('detects existing Inspect & repair task for matching project case-insensitively', () => {
    const tasks = [
      { title: 'Inspect & repair: Column C1 footing movement', project_id: 'proj-1' },
    ]
    assert.equal(
      hasExistingMaintenanceTaskForHotspot('column c1 footing movement', 'proj-1', tasks),
      true
    )
    assert.equal(
      hasExistingMaintenanceTaskForHotspot('column c1 footing movement', 'proj-2', tasks),
      false
    )
  })
})

describe('Formal project personnel roster derivation', () => {
  test('separates reviewing/authoring engineers from field inspectors without duplicates', () => {
    const roster = resolveProjectPersonnel(
      'proj-1',
      [
        { project_id: 'proj-1', lead_inspector_id: 'user-insp' },
        { project_id: 'proj-2', lead_inspector_id: 'user-other' },
      ],
      [
        {
          project_id: 'proj-1',
          created_by: 'user-eng',
          reviewed_by: 'user-rev',
          lead_inspector_id: 'user-insp',
        },
      ],
      [
        { id: 'user-eng', full_name: 'Engr. Sarah Jenkins, PE', role: 'engineer' },
        { id: 'user-rev', full_name: 'Engr. David Chen, SE', role: 'engineer' },
        { id: 'user-insp', full_name: 'Alex Rivera', role: 'inspector' },
        { id: 'user-other', full_name: 'Other Site Inspector', role: 'inspector' },
      ]
    )

    assert.deepEqual(roster.engineers, ['Engr. David Chen, SE', 'Engr. Sarah Jenkins, PE'])
    assert.deepEqual(roster.inspectors, ['Alex Rivera'])
  })
})

describe('Report review ?tab= query parser', () => {
  test('accepts valid review tabs and falls back to overview on invalid or missing input', () => {
    assert.equal(parseReportReviewTab('recommendations'), 'recommendations')
    assert.equal(parseReportReviewTab('COSTS'), 'costs')
    assert.equal(parseReportReviewTab('edit'), 'edit')
    assert.equal(parseReportReviewTab('detections'), 'detections')
    assert.equal(parseReportReviewTab('history'), 'history')
    assert.equal(parseReportReviewTab('unknown-tab'), 'overview')
    assert.equal(parseReportReviewTab(null), 'overview')
  })
})

describe('Reports ?status= quick filter parser', () => {
  test('accepts known report statuses and falls back to all', () => {
    assert.equal(parseReportStatusFilter('critical'), 'critical')
    assert.equal(parseReportStatusFilter('IN_REVIEW'), 'in_review')
    assert.equal(parseReportStatusFilter('archived'), 'all')
    assert.equal(parseReportStatusFilter(null), 'all')
  })
})

describe('Multi-project pagination and deep-focus page lookup', () => {
  const sample = Array.from({ length: 23 }, (_, i) => ({ id: `p-${i + 1}` }))

  test('slices requested page and clamps out-of-range page numbers safely', () => {
    const p1 = paginateItems(sample, 1, 9)
    assert.equal(p1.items.length, 9)
    assert.equal(p1.currentPage, 1)
    assert.equal(p1.totalPages, 3)
    assert.equal(p1.startIndex, 1)
    assert.equal(p1.endIndex, 9)

    const pLast = paginateItems(sample, 99, 9)
    assert.equal(pLast.currentPage, 3)
    assert.equal(pLast.items.length, 5)
    assert.equal(pLast.startIndex, 19)
    assert.equal(pLast.endIndex, 23)

    const empty = paginateItems([], 2, 9)
    assert.equal(empty.totalItems, 0)
    assert.equal(empty.currentPage, 1)
  })

  test('resolves 1-based page number containing a focused project id', () => {
    assert.equal(resolveFocusedItemPage(sample, 'p-1', 9), 1)
    assert.equal(resolveFocusedItemPage(sample, 'p-10', 9), 2)
    assert.equal(resolveFocusedItemPage(sample, 'p-23', 9), 3)
    assert.equal(resolveFocusedItemPage(sample, 'missing', 9), null)
  })
})
