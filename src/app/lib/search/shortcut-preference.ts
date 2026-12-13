/**
 * Per-user on/off switch for the search keyboard shortcuts (WCAG 2.1.4,
 * following Cloudflare's opt-out for screen-reader and non-QWERTY users).
 * Stored on this device only; no migration.
 */
export const SHORTCUTS_PREFIX = 'eprop:search:shortcuts:'
export const SHORTCUTS_EVENT = 'eprop:search-shortcuts-change'

const key = (userId: string) => `${SHORTCUTS_PREFIX}${userId}`

export function shortcutsEnabled(userId: string | null | undefined): boolean {
  if (!userId || typeof window === 'undefined') return true
  try {
    return window.localStorage.getItem(key(userId)) !== 'off'
  } catch {
    return true
  }
}

export function setShortcutsEnabled(userId: string, enabled: boolean): void {
  try {
    if (enabled) window.localStorage.removeItem(key(userId))
    else window.localStorage.setItem(key(userId), 'off')
  } catch {
    // Blocked storage: the switch simply does not persist.
  }
  window.dispatchEvent(new Event(SHORTCUTS_EVENT))
}
