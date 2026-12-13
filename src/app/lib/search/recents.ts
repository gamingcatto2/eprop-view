import type { SearchIconName, SearchItem, SearchItemType } from './types'

/**
 * Recently opened search results, per user, in localStorage. Stores selected
 * items, never raw query text. Cleared on sign-out because inspectors share
 * tablets in the field and project names can identify clients.
 */
export const RECENTS_PREFIX = 'eprop:search:recents:'
export const MAX_RECENTS = 8

export interface RecentItem {
  key: string
  type: SearchItemType
  title: string
  code?: string
  breadcrumb: string[]
  href: string
  icon: SearchIconName
  status?: string
  projectId?: string
  ts: number
}

/** The subset of the Storage API used here, so tests can pass a fake. */
export interface KeyValueStore {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
  readonly length: number
  key(index: number): string | null
}

const storageKey = (userId: string) => `${RECENTS_PREFIX}${userId}`

function isRecentItem(value: unknown): value is RecentItem {
  if (!value || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  return (
    typeof item.key === 'string' &&
    typeof item.type === 'string' &&
    typeof item.title === 'string' &&
    typeof item.href === 'string' &&
    // Only same-origin paths: a tampered entry must not become an open redirect.
    item.href.startsWith('/') &&
    !item.href.startsWith('//') &&
    Array.isArray(item.breadcrumb) &&
    typeof item.ts === 'number'
  )
}

export function readRecents(store: KeyValueStore, userId: string): RecentItem[] {
  try {
    const raw = store.getItem(storageKey(userId))
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter(isRecentItem).slice(0, MAX_RECENTS) : []
  } catch {
    return []
  }
}

function write(store: KeyValueStore, userId: string, items: RecentItem[]): void {
  try {
    store.setItem(storageKey(userId), JSON.stringify(items.slice(0, MAX_RECENTS)))
  } catch {
    // Storage full or blocked: recents are a convenience, never an error.
  }
}

export function toRecent(item: SearchItem, now = Date.now()): RecentItem | null {
  if (!item.href) return null
  return {
    key: item.key,
    type: item.type,
    title: item.title,
    code: item.code,
    breadcrumb: item.breadcrumb,
    href: item.href,
    icon: item.icon,
    status: item.status,
    projectId: item.projectId,
    ts: now,
  }
}

/** Moves the item to the front, removing any older copy, capped at 8. */
export function pushRecent(store: KeyValueStore, userId: string, item: RecentItem): RecentItem[] {
  const next = [item, ...readRecents(store, userId).filter((existing) => existing.key !== item.key)].slice(0, MAX_RECENTS)
  write(store, userId, next)
  return next
}

export function removeRecents(store: KeyValueStore, userId: string, keys: readonly string[]): RecentItem[] {
  const next = readRecents(store, userId).filter((existing) => !keys.includes(existing.key))
  write(store, userId, next)
  return next
}

/** Removes every user's recents from this device. Called on sign-out. */
export function clearAllRecents(store: KeyValueStore): void {
  const keys: string[] = []
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i)
    if (key?.startsWith(RECENTS_PREFIX)) keys.push(key)
  }
  for (const key of keys) store.removeItem(key)
}

export function recentToItem(recent: RecentItem): SearchItem {
  return {
    key: recent.key,
    type: recent.type,
    id: recent.key.slice(recent.key.indexOf(':') + 1),
    title: recent.title,
    code: recent.code,
    breadcrumb: recent.breadcrumb,
    href: recent.href,
    icon: recent.icon,
    status: recent.status,
    projectId: recent.projectId,
  }
}
