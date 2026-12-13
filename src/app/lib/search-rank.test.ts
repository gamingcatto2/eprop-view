import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { parseQuery } from './search/parse'
import { groupResults, match, rankItems, score, withinOneEdit, M } from './search/rank'
import { pageItems, projectPageItems } from './search/static-index'
import { projectItems } from './search/entity-access'
import type { SearchContext, SearchItem } from './search/types'

const ctx = (overrides: Partial<SearchContext> = {}): SearchContext => ({
  role: 'engineer',
  projectId: null,
  isRecent: () => false,
  ...overrides,
})

const PROJECT = { id: 'p1', name: 'Northgate Riverside Complex', location: 'Marikina City, Metro Manila' }

const project: SearchItem = {
  key: 'project:p1', type: 'project', id: 'p1', title: PROJECT.name, breadcrumb: [PROJECT.location],
  keywords: ['active', PROJECT.location], status: 'active', projectId: 'p1', icon: 'FolderKanban',
}
const ownReport: SearchItem = {
  key: 'report:r1', type: 'report', id: 'r1', title: 'Baseline condition survey', code: 'RPT-2026-DEMO-01',
  breadcrumb: [PROJECT.name, 'Riverside Block A'], keywords: ['in_review', PROJECT.location], status: 'in_review',
  projectId: 'p1', updatedAt: '2026-11-01', icon: 'ClipboardList',
}
const otherReport: SearchItem = {
  key: 'report:r2', type: 'report', id: 'r2', title: 'Roof leak review', code: 'RPT-014',
  breadcrumb: ['Harbour Point', 'Tower 1'], keywords: ['open', 'Pasig City'], status: 'open',
  projectId: 'p2', updatedAt: '2026-11-05', icon: 'ClipboardList',
}
const criticalInspection: SearchItem = {
  key: 'inspection:i1', type: 'inspection', id: 'i1', title: 'Column inspection · 2026-11-12',
  breadcrumb: [PROJECT.name, 'Riverside Block A', 'Ground Floor'], keywords: ['critical', 'column'],
  status: 'in_progress', projectId: 'p1', icon: 'FileText',
}
const lowInspection: SearchItem = { ...criticalInspection, key: 'inspection:i2', id: 'i2', keywords: ['low', 'slab'] }

describe('search rank: matching', () => {
  test('exact, word prefix, substring and one-edit fuzzy matches', () => {
    assert.equal(match('reports', 'Reports'), M.exact)
    assert.equal(match('river', 'Northgate Riverside Complex'), M.wordPrefix)
    assert.equal(match('side', 'Riverside'), M.substring)
    assert.equal(match('markina', 'Marikina City'), M.fuzzy)
    assert.equal(match('marikna', 'Marikina City'), M.fuzzy)
    assert.equal(match('mrkn', 'Marikina'), 0)
    assert.equal(match('abc', 'xyz'), 0)
  })

  test('withinOneEdit covers insert, delete, substitute and swap', () => {
    assert.ok(withinOneEdit('marikna', 'marikina'))
    assert.ok(withinOneEdit('marikinaa', 'marikina'))
    assert.ok(withinOneEdit('marikona', 'marikina'))
    assert.ok(withinOneEdit('mariikna', 'marikina'.replace('ki', 'ik')))
    assert.ok(!withinOneEdit('mrkna', 'marikina'))
  })
})

describe('search rank: scoring', () => {
  test('the all-tokens bonus beats a single strong match ("marikina reports")', () => {
    const q = parseQuery('marikina reports')
    const pages = pageItems('engineer')
    const reportsPage = pages.find((item) => item.pageId === 'reports')!
    const reportsForProject = projectPageItems('engineer', PROJECT).find((item) => item.pageId === 'reports')!
    const ranked = rankItems([reportsPage, otherReport, ownReport, reportsForProject, project], q, ctx())
    const order = ranked.map((entry) => entry.item.key)
    assert.ok(order.indexOf(reportsForProject.key) < order.indexOf(otherReport.key))
    assert.ok(order.indexOf(reportsForProject.key) < order.indexOf(reportsPage.key))
    assert.ok(order.indexOf(ownReport.key) < order.indexOf(otherReport.key))
    assert.ok(order.indexOf(ownReport.key) < order.indexOf(reportsPage.key))
  })

  test('a type facet demotes other types', () => {
    const q = parseQuery('northgate reports')
    assert.ok(score(project, q, ctx()) < score(ownReport, q, ctx()))
  })

  test('state facets match status or risk ("critical inspections")', () => {
    const q = parseQuery('critical inspections')
    const ranked = rankItems([lowInspection, criticalInspection, ownReport], q, ctx())
    assert.equal(ranked[0].item.key, criticalInspection.key)
    assert.ok(score(criticalInspection, q, ctx()) > score(lowInspection, q, ctx()))
  })

  test('recent and current-project boosts', () => {
    const q = parseQuery('review')
    const base = score(otherReport, q, ctx())
    assert.equal(score(otherReport, q, ctx({ isRecent: (key) => key === otherReport.key })), base + 3)
    assert.equal(score(otherReport, q, ctx({ projectId: 'p2' })), base + 2)
  })

  test('archived and cancelled items are penalised', () => {
    const q = parseQuery('northgate')
    const archived = { ...project, status: 'archived' }
    const cancelled = { ...project, status: 'cancelled' }
    assert.equal(score(archived, q, ctx()), score(project, q, ctx()) - 2)
    assert.equal(score(cancelled, q, ctx()), score(project, q, ctx()) - 2)
  })

  test('the scope filter excludes other types', () => {
    const q = parseQuery('northgate', ['report'], 'Reports')
    assert.equal(score(project, q, ctx()), 0)
    assert.ok(score(ownReport, q, ctx()) > 0)
  })

  test('items with no matching word are dropped', () => {
    assert.equal(score(otherReport, parseQuery('northgate'), ctx()), 0)
  })

  test('a full report ID or its trailing digits puts that report first', () => {
    for (const query of ['RPT-2026-DEMO-01', 'demo-01', 'rpt-014', '014']) {
      const ranked = rankItems([project, otherReport, ownReport, criticalInspection], parseQuery(query), ctx())
      const expected = query.includes('014') ? otherReport.key : ownReport.key
      assert.equal(ranked[0].item.key, expected, query)
    }
  })

  test('one typo in a 5+ letter name still finds it', () => {
    const ranked = rankItems([project, otherReport], parseQuery('northgtae'), ctx())
    assert.equal(ranked[0]?.item.key, project.key)
  })

  test('ties break by type order, then newest, then title', () => {
    const a: SearchItem = { ...otherReport, key: 'report:a', title: 'B survey', updatedAt: '2026-01-01' }
    const b: SearchItem = { ...otherReport, key: 'report:b', title: 'A survey', updatedAt: '2026-01-01' }
    const c: SearchItem = { ...otherReport, key: 'report:c', title: 'C survey', updatedAt: '2026-06-01' }
    const keys = rankItems([a, b, c], parseQuery('survey'), ctx()).map((entry) => entry.item.key)
    assert.deepEqual(keys, ['report:c', 'report:b', 'report:a'])
    const twice = rankItems([c, a, b], parseQuery('survey'), ctx()).map((entry) => entry.item.key)
    assert.deepEqual(twice, keys)
  })
})

describe('search rank: performance budget', () => {
  test('ranks ~150 items in under 5 ms per keystroke', () => {
    const items: SearchItem[] = Array.from({ length: 150 }, (_, i) => ({
      ...otherReport, key: `report:p${i}`, id: `p${i}`, title: `Structural survey ${i} block ${i % 7}`,
      breadcrumb: [`Project ${i % 11}`, `Building ${i % 5}`], aliases: ['alpha beta', 'gamma'],
    }))
    const queries = ['s', 'st', 'str', 'stru', 'struc', 'struct', 'survey bl', 'survey block 3']
    rankItems(items, parseQuery('warm up'), ctx())
    const started = performance.now()
    for (let round = 0; round < 10; round++) for (const query of queries) rankItems(items, parseQuery(query), ctx())
    const perKeystroke = (performance.now() - started) / (10 * queries.length)
    assert.ok(perKeystroke < 5, `${perKeystroke.toFixed(2)} ms per keystroke`)
  })
})

describe('search rank: grouping', () => {
  test('groups follow the fixed order, cap at 5 and promote a clear winner', () => {
    const many: SearchItem[] = Array.from({ length: 7 }, (_, i) => ({
      ...otherReport, key: `report:x${i}`, id: `x${i}`, title: `Report ${i}`, breadcrumb: ['Survey area'],
    }))
    const winner: SearchItem = { ...project, title: 'Survey' }
    const ranked = rankItems([...many, winner], parseQuery('survey'), ctx())
    const groups = groupResults(ranked)
    assert.equal(groups[0].id, 'best')
    assert.equal(groups[0].items[0].key, winner.key)
    const reports = groups.find((group) => group.id === 'reports')!
    assert.equal(reports.items.length, 5)
    assert.equal(reports.total, 7)
  })

  test('no best match when the leader does not clearly win', () => {
    const ranked = rankItems([ownReport, { ...ownReport, key: 'report:twin' }], parseQuery('baseline'), ctx())
    assert.notEqual(groupResults(ranked)[0].id, 'best')
  })
})

describe('search rank: a site name and a page word', () => {
  const ANTIPOLO = { id: 'p9', name: 'Antipolo Hillside Residences', location: 'Sumulong Highway, Antipolo, Rizal', status: 'active' }
  const others = [
    { id: 'p8', name: 'West Valley Complex — Phase II', location: 'Brgy. Tandang Sora, Quezon City', status: 'active' },
    { id: 'p7', name: 'Lakeside Logistics Warehouse', location: 'C-6 Road, Taguig City', status: 'on_hold' },
  ]
  const local = projectItems('admin', [ANTIPOLO, ...others])
  const antipolo = local[0]

  // What the palette does: rank projects, add pages for the top ones, rank everything.
  const search = (text: string) => {
    const q = parseQuery(text)
    const top = rankItems(local, q, ctx({ role: 'admin' })).slice(0, 2)
      .map(({ item }) => ({ id: item.id, name: item.title, location: item.breadcrumb[0] ?? null }))
    const pages = top.flatMap((project) => projectPageItems('admin', project))
    return rankItems([...local, ...pages, ...pageItems('admin')], q, ctx({ role: 'admin' })).map((entry) => entry.item)
  }

  test('"antipolo", a prefix or one typo puts the project first', () => {
    for (const text of ['antipolo', 'Antipolo', 'antip', 'antipolp']) {
      assert.equal(search(text)[0]?.key, antipolo.key, text)
    }
  })

  test('"antipolo map" puts that project\'s pages above the generic pages', () => {
    const items = search('antipolo map')
    const dashboard = items.findIndex((item) => item.key === `project-page:dashboard:${ANTIPOLO.id}`)
    const environmental = items.findIndex((item) => item.key === `project-page:environmental:${ANTIPOLO.id}`)
    const genericDashboard = items.findIndex((item) => item.key === 'page:dashboard')
    assert.ok(dashboard >= 0 && environmental >= 0)
    assert.ok(dashboard < genericDashboard)
    assert.ok(environmental < genericDashboard)
    assert.equal(items[0].projectId, ANTIPOLO.id)
  })
})
