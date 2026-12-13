'use client'

import { useEffect, useState } from 'react'
import { Search } from 'lucide-react'
import { useGlobalSearchControl } from './search-provider'
import { isMacPlatform } from './use-search-shortcuts'

/** Top-bar entry point: a field-like button from 1024px, a 44px icon button below. */
export function SearchTrigger() {
  const { open, openSearch } = useGlobalSearchControl()
  const [mac, setMac] = useState(false)
  useEffect(() => setMac(isMacPlatform()), [])

  return (
    <>
      <button
        type="button"
        onClick={openSearch}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-keyshortcuts={mac ? 'Meta+K' : 'Control+K'}
        className="hidden lg:inline-flex w-60 min-h-10 items-center gap-2 rounded-md border border-input bg-white px-3 text-sm text-slate-600 transition-colors hover:border-slate-700 print:hidden"
      >
        <Search className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
        <span>Search</span>
        <kbd className="ml-auto rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-sans text-xs text-slate-600">
          {mac ? '⌘K' : 'Ctrl K'}
        </kbd>
      </button>
      <button
        type="button"
        onClick={openSearch}
        aria-label="Search"
        aria-haspopup="dialog"
        aria-expanded={open}
        className="lg:hidden min-w-11 min-h-11 inline-flex items-center justify-center rounded-md text-slate-700 transition-colors hover:bg-slate-100 print:hidden"
      >
        <Search className="h-5 w-5" aria-hidden="true" />
      </button>
    </>
  )
}
