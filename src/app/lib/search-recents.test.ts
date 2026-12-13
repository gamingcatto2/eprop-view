import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { clearAllRecents, MAX_RECENTS, pushRecent, readRecents, removeRecents, RECENTS_PREFIX, toRecent, type KeyValueStore, type RecentItem } from './search/recents'

function memoryStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
    get length() { return data.size },
    key: (index) => [...data.keys()][index] ?? null,
  }
}

const recent = (n: number): RecentItem => ({
  key: `report:${n}`, type: 'report', title: `Report ${n}`, breadcrumb: [], href: `/reports/${n}`, icon: 'ClipboardList', ts: n,
})

describe('search recents', () => {
  test('caps at 8, newest first', () => {
    const store = memoryStore()
    for (let i = 1; i <= 12; i++) pushRecent(store, 'u1', recent(i))
    const items = readRecents(store, 'u1')
    assert.equal(items.length, MAX_RECENTS)
    assert.equal(items[0].key, 'report:12')
    assert.equal(items.at(-1)?.key, 'report:5')
  })

  test('de-duplicates by key and moves a re-opened item to the front', () => {
    const store = memoryStore()
    pushRecent(store, 'u1', recent(1))
    pushRecent(store, 'u1', recent(2))
    pushRecent(store, 'u1', { ...recent(1), ts: 99 })
    assert.deepEqual(readRecents(store, 'u1').map((item) => [item.key, item.ts]), [['report:1', 99], ['report:2', 2]])
  })

  test('is kept per user', () => {
    const store = memoryStore()
    pushRecent(store, 'u1', recent(1))
    assert.deepEqual(readRecents(store, 'u2'), [])
  })

  test('removes entries that can no longer be opened', () => {
    const store = memoryStore()
    pushRecent(store, 'u1', recent(1))
    pushRecent(store, 'u1', recent(2))
    removeRecents(store, 'u1', ['report:1'])
    assert.deepEqual(readRecents(store, 'u1').map((item) => item.key), ['report:2'])
  })

  test('clear on logout removes every user’s recents and nothing else', () => {
    const store = memoryStore()
    pushRecent(store, 'u1', recent(1))
    pushRecent(store, 'u2', recent(2))
    store.setItem('eprop:filters:presets', '[]')
    clearAllRecents(store)
    assert.ok(![...store.data.keys()].some((key) => key.startsWith(RECENTS_PREFIX)))
    assert.equal(store.getItem('eprop:filters:presets'), '[]')
  })

  test('ignores corrupt or unsafe stored entries', () => {
    const store = memoryStore()
    store.setItem(`${RECENTS_PREFIX}u1`, 'not json')
    assert.deepEqual(readRecents(store, 'u1'), [])
    store.setItem(`${RECENTS_PREFIX}u1`, JSON.stringify([{ ...recent(1), href: '//evil.example' }, recent(2)]))
    assert.deepEqual(readRecents(store, 'u1').map((item) => item.key), ['report:2'])
  })

  test('stores the selected item, not the query text', () => {
    const item = toRecent({ key: 'page:reports', type: 'page', id: 'reports', title: 'Reports', breadcrumb: ['Workspace'], href: '/reports', icon: 'ClipboardList' }, 5)
    assert.deepEqual(Object.keys(item ?? {}).sort(), ['breadcrumb', 'code', 'href', 'icon', 'key', 'projectId', 'status', 'title', 'ts', 'type'])
    assert.equal(toRecent({ key: 'action:copy-link', type: 'action', id: 'copy-link', title: 'Copy', breadcrumb: [], actionId: 'copy-link', icon: 'Copy' }), null)
  })
})
