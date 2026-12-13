import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import type { Role } from '@/app/types'
import { openablePagesForRole } from './navigation'
import { ADMIN_ONLY_TYPES, ROLE_ENTITY_TYPES, projectItems, rowToItem, type SearchRow } from './search/entity-access'
import { ENTITY_TYPES } from './search/types'

const ROLES: Role[] = ['admin', 'engineer', 'inspector', 'viewer']
const ID = '11111111-1111-4111-8111-111111111111'
const PROJECT = '22222222-2222-4222-8222-222222222222'

const row = (entity_type: string, extra: Partial<SearchRow> = {}): SearchRow => ({
  entity_type,
  entity_id: ID,
  title: 'Riverside Block A',
  code: null,
  breadcrumb: ['Northgate Riverside Complex'],
  status: null,
  keywords: null,
  project_id: PROJECT,
  building_id: null,
  floor_id: null,
  updated_at: null,
  rank: 1,
  ...extra,
})

const pageOf = (href: string) => href.split(/[/?]/)[1]

describe('search entity access', () => {
  test('admin-only types are admin-only', () => {
    for (const role of ROLES.filter((r) => r !== 'admin')) {
      for (const type of ADMIN_ONLY_TYPES) assert.ok(!ROLE_ENTITY_TYPES[role].includes(type), `${role} must not get ${type}`)
    }
  })

  test('every record a role may find opens on a page that role can open', () => {
    for (const role of ROLES) {
      const pages = new Set<string>(openablePagesForRole(role).map((page) => page.id))
      for (const type of ROLE_ENTITY_TYPES[role]) {
        const item = rowToItem(row(type), role)
        assert.ok(item?.href, `${role} ${type} has a link`)
        assert.ok(pages.has(pageOf(item.href)), `${role} ${type} → ${item.href}`)
      }
    }
  })

  test('rows of a type the role may not see are dropped', () => {
    for (const role of ROLES) {
      for (const type of ENTITY_TYPES.filter((t) => !ROLE_ENTITY_TYPES[role].includes(t))) {
        assert.equal(rowToItem(row(type), role), null, `${role} ${type}`)
      }
    }
    assert.equal(rowToItem(row('share_token'), 'admin'), null)
  })

  test('links carry the record and its context', () => {
    assert.equal(rowToItem(row('report'), 'viewer')?.href, `/reports/${ID}`)
    assert.equal(rowToItem(row('inspection'), 'inspector')?.href, `/document?project=${PROJECT}&inspection=${ID}`)
    const element = rowToItem(row('element', { building_id: 'b1', floor_id: 'f1' }), 'engineer')
    assert.equal(element?.href, `/document?project=${PROJECT}&building=b1&floor=f1&element=${ID}`)
    assert.match(rowToItem(row('maintenance'), 'engineer')?.href ?? '', /focus=maintenance-.*%2Cmaintenance-panel/)
  })

  test('only display fields reach the client', () => {
    const item = rowToItem(row('user', { breadcrumb: ['engineer', 'Structural'] }), 'admin')
    assert.deepEqual(Object.keys(item ?? {}).sort(), [
      'breadcrumb', 'code', 'href', 'icon', 'id', 'key', 'keywords', 'projectId', 'status', 'title', 'type', 'updatedAt',
    ])
  })
})

describe('search entity access: projects loaded in the browser', () => {
  const local = { id: PROJECT, name: 'Antipolo Hillside Residences', location: 'Sumulong Highway, Antipolo, Rizal', status: 'active', updated_at: '2026-11-01T00:00:00Z' }

  test('match the server row for the same project, for every role that may find projects', () => {
    for (const role of ROLES) {
      const [item] = projectItems(role, [local])
      const server = rowToItem(
        row('project', {
          entity_id: PROJECT, title: local.name, breadcrumb: [local.location], status: 'active',
          keywords: ['active', local.location], updated_at: local.updated_at,
        }),
        role,
      )
      if (!ROLE_ENTITY_TYPES[role].includes('project')) {
        assert.equal(item, undefined, role)
        continue
      }
      assert.deepEqual(item, server, role)
    }
  })

  test('archived projects carry the archived status', () => {
    const [item] = projectItems('admin', [{ ...local, archived_at: '2026-12-01T00:00:00Z' }])
    assert.equal(item.status, 'archived')
  })
})
