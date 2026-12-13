'use client'

import { useEffect, useState } from 'react'
import { SHORTCUTS_EVENT, setShortcutsEnabled, shortcutsEnabled } from '@/app/lib/search/shortcut-preference'
import { isMacPlatform } from './use-search-shortcuts'

/**
 * Lets keyboard and switch-access users who hit single-character shortcuts by
 * accident turn the search shortcuts off (WCAG 2.1.4). Stored per user on
 * this device only.
 */
export function ShortcutSetting({ userId }: { userId: string }) {
  const [enabled, setEnabled] = useState(true)
  const [mac, setMac] = useState(false)

  useEffect(() => {
    const sync = () => {
      setEnabled(shortcutsEnabled(userId))
      setMac(isMacPlatform())
    }
    sync()
    window.addEventListener(SHORTCUTS_EVENT, sync)
    return () => window.removeEventListener(SHORTCUTS_EVENT, sync)
  }, [userId])

  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3">
      <input
        type="checkbox"
        role="switch"
        checked={enabled}
        onChange={(event) => setShortcutsEnabled(userId, event.target.checked)}
        className="mt-0.5 h-5 w-5 shrink-0 accent-primary"
      />
      <span>
        <span className="block text-sm font-semibold text-slate-900">Search keyboard shortcuts</span>
        <span className="block text-xs text-slate-600 sm:text-sm">
          {mac ? '⌘K' : 'Ctrl K'} or / opens search from any page. Turn this off if you press them by accident; the
          Search button in the top bar still works.
        </span>
      </span>
    </label>
  )
}
