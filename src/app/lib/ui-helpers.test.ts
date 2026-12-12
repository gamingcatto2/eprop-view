import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildDashboardKpiLinks,
  buildMaintenanceDraftFromHotspot,
  resolveDocumentImageScope,
  resolveHeaderTitle,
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
