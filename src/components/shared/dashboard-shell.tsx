'use client'

import React, { Suspense } from 'react'
import { SearchProvider } from '@/components/search/search-provider'
import { FocusTarget } from '@/components/search/focus-target'
import { InitialProfileProvider } from '@/app/lib/queries'
import { WorkspaceFiltersProvider } from '@/components/shared/report-filters'
import { Header } from '@/components/shared/header'
import { RealtimeSync } from '@/components/dashboard/realtime-sync'
import { NavWrapper } from '@/components/shared/nav-wrapper'
import type { Profile } from '@/app/types'

export function DashboardShell({
  initialProfile,
  children,
}: {
  initialProfile: Profile | null
  children: React.ReactNode
}) {
  return (
    <InitialProfileProvider value={initialProfile}>
      <WorkspaceFiltersProvider>
        <SearchProvider>
          <NavWrapper>
            <Header />
            {/* The shell's <main> owns scrolling; nested overflow caused iOS
                scroll-chaining and unpredictable sticky behaviour. */}
            <div className="flex-1 flex flex-col min-h-0 relative">
              <RealtimeSync />
              <Suspense fallback={null}>
                <FocusTarget />
              </Suspense>
              <div className="print:overflow-visible print:h-auto p-4 sm:p-6 lg:p-8 space-y-6">
                {children}
              </div>
            </div>
          </NavWrapper>
        </SearchProvider>
      </WorkspaceFiltersProvider>
    </InitialProfileProvider>
  )
}
