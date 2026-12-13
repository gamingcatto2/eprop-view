import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import type { Role } from '@/app/types'
import { NAV_ITEMS, navItemsForRole } from './navigation'
import { hasCapability } from './role-utils'
import { PAGE_ALIASES, PAGE_WORDS, SETTINGS_SECTIONS } from './search-aliases'
import { parseQuery } from './search/parse'
import { rankItems } from './search/rank'
import { actionItems, buildStaticIndex, projectPageItems } from './search/static-index'

const ROLES: Role[] = ['admin', 'engineer', 'inspector', 'viewer']
const pageIds = (role: Role) => buildStaticIndex(role).filter((item) => item.type === 'page').map((item) => item.pageId)

describe('search static index: role isolation', () => {
  test('pages match the sidebar config for every role (viewers also get Reports, their home route)', () => {
    for (const role of ROLES) {
      const sidebar = navItemsForRole(role).map((item) => item.id)
      const expected = role === 'viewer' ? ['reports', ...sidebar] : sidebar
      assert.deepEqual(pageIds(role), expected, role)
    }
  })

  test('inspectors never see Dashboard, Environmental View or Settings items', () => {
    const items = buildStaticIndex('inspector', { id: 'p1', name: 'Northgate' })
    const hrefs = items.map((item) => item.href ?? '')
    assert.ok(!hrefs.some((href) => href.startsWith('/dashboard') || href.startsWith('/environmental') || href.startsWith('/settings')))
    assert.ok(!items.some((item) => item.type === 'setting'))
  })

  test('viewers see only Reports and Profile pages, and no record actions', () => {
    const items = buildStaticIndex('viewer')
    assert.deepEqual(pageIds('viewer'), ['reports', 'profile'])
    assert.deepEqual(items.filter((item) => item.type === 'action').map((item) => item.id), ['copy-link', 'sign-out'])
  })

  test('only admins get settings sections', () => {
    for (const role of ROLES) {
      const settings = buildStaticIndex(role).filter((item) => item.type === 'setting')
      assert.equal(settings.length, role === 'admin' ? SETTINGS_SECTIONS.length : 0, role)
    }
  })

  test('actions follow ROLE_CAPABILITIES', () => {
    for (const role of ROLES) {
      const ids = actionItems(role).map((item) => item.id)
      assert.equal(ids.includes('new-inspection'), hasCapability(role, 'inspection:create'), role)
      assert.equal(ids.includes('export-reports'), hasCapability(role, 'report:export') && role !== 'viewer', role)
      assert.equal(ids.includes('new-project'), role === 'admin', role)
    }
  })

  test('no action performs a server mutation: each one navigates or runs a client action', () => {
    for (const role of ROLES) {
      for (const action of actionItems(role, { id: 'p1', name: 'Northgate' })) {
        assert.ok(action.href || action.actionId, action.key)
        if (action.actionId) assert.ok(['copy-link', 'sign-out'].includes(action.actionId))
      }
    }
  })

  test('project pages are limited to pages the role can open', () => {
    const inspector = projectPageItems('inspector', { id: 'p1', name: 'Northgate' }).map((item) => item.pageId)
    assert.deepEqual(inspector, ['document'])
    const engineer = projectPageItems('engineer', { id: 'p1', name: 'Northgate' }).map((item) => item.pageId)
    assert.deepEqual(engineer, ['dashboard', 'environmental', 'reports', 'document'])
    assert.ok(projectPageItems('engineer', { id: 'p1', name: 'N' }).every((item) => item.href?.includes('project=p1')))
  })
})

describe('search static index: aliases', () => {
  test('every alias and page word points at an existing page', () => {
    const ids = new Set(NAV_ITEMS.map((item) => item.id))
    for (const id of Object.keys(PAGE_ALIASES)) assert.ok(ids.has(id as never), id)
    for (const pages of Object.values(PAGE_WORDS)) for (const id of pages) assert.ok(ids.has(id), id)
    for (const section of SETTINGS_SECTIONS) assert.ok(section.href.startsWith('/'), section.id)
  })

  const top = (role: Role, query: string) => rankItems(buildStaticIndex(role), parseQuery(query), { role, isRecent: () => false })[0]?.item

  test('vocabulary lands on the right page (AC-7)', () => {
    assert.equal(top('inspector', 'AR')?.pageId, 'ar')
    assert.equal(top('admin', 'live scan')?.pageId, 'ar')
    assert.equal(top('inspector', 'camera')?.pageId, 'ar')
    assert.equal(top('admin', 'hazard map')?.pageId, 'environmental')
    assert.equal(top('engineer', 'hazard map')?.pageId, 'environmental')
    assert.equal(top('engineer', 'evidence')?.pageId, 'document')
    assert.equal(top('inspector', 'inspections')?.pageId, 'document')
    assert.equal(top('admin', 'verify gemini')?.key, 'setting:health')
    assert.equal(top('admin', 'new project')?.key, 'action:new-project')
    assert.equal(top('viewer', 'reports')?.pageId, 'reports')
  })

  test('roles that cannot open a page do not find it by alias', () => {
    assert.notEqual(top('engineer', 'AR')?.pageId, 'ar')
    assert.notEqual(top('inspector', 'hazard map')?.pageId, 'environmental')
    assert.equal(top('engineer', 'verify gemini')?.type === 'setting', false)
  })
})
