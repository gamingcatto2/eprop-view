'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import dynamic from 'next/dynamic'
import { useProfile } from '@/app/lib/queries'
import { SHORTCUTS_EVENT, shortcutsEnabled } from '@/app/lib/search/shortcut-preference'
import { useSearchShortcuts } from './use-search-shortcuts'

/**
 * Always-mounted part of the global search: open state, the shortcut
 * listener and the lazy dialog. The dialog code loads on first open (or when
 * the browser is idle), keeping the dashboard bundle small.
 */
const loadGlobalSearch = () => import('./global-search')
const GlobalSearch = dynamic(() => loadGlobalSearch().then((mod) => mod.GlobalSearch), { ssr: false })

interface SearchContextValue {
  open: boolean
  openSearch: () => void
}

const SearchContext = createContext<SearchContextValue>({ open: false, openSearch: () => {} })

export const useGlobalSearchControl = () => useContext(SearchContext)

export function SearchProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const openerRef = useRef<HTMLElement | null>(null)
  const { data: profile } = useProfile()
  const userId = profile?.id ?? null
  const [shortcutsOn, setShortcutsOn] = useState(true)

  useEffect(() => {
    const sync = () => setShortcutsOn(shortcutsEnabled(userId))
    sync()
    window.addEventListener(SHORTCUTS_EVENT, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(SHORTCUTS_EVENT, sync)
      window.removeEventListener('storage', sync)
    }
  }, [userId])

  // Warm the dialog chunk once the page is idle so the first open is instant.
  useEffect(() => {
    const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 2000))
    const cancel = window.cancelIdleCallback ?? window.clearTimeout
    const handle = idle(() => void loadGlobalSearch())
    return () => cancel(handle)
  }, [])

  const openSearch = useCallback(() => {
    if (document.documentElement.classList.contains('ar-immersive')) return
    const active = document.activeElement
    openerRef.current = active instanceof HTMLElement && active !== document.body ? active : null
    setMounted(true)
    setOpen(true)
  }, [])

  const toggleSearch = useCallback(() => {
    if (open) setOpen(false)
    else openSearch()
  }, [open, openSearch])

  useSearchShortcuts({ enabled: shortcutsOn && !!profile, open, onToggle: toggleSearch, onOpen: openSearch })

  const value = useMemo(() => ({ open, openSearch }), [open, openSearch])

  return (
    <SearchContext.Provider value={value}>
      {children}
      {mounted && profile && (
        <GlobalSearch open={open} onOpenChange={setOpen} openerRef={openerRef} profile={profile} />
      )}
    </SearchContext.Provider>
  )
}
