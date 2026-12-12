'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { usePathname } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'
import {
  ClipboardList,
  FileText,
  FolderKanban,
  Globe2,
  LayoutDashboard,
  ScanLine,
  Settings,
  Tag,
  UserCircle,
} from 'lucide-react'
import { createClient } from '@/app/lib/supabase/client'
import { useProfile, useUnreadAssetNotifications } from '@/app/lib/queries'
import { useNav } from './nav-wrapper'
import { useMediaQuery } from './use-media-query'

export function Sidebar() {
  const pathname = usePathname()
  const queryClient = useQueryClient()
  const [isLoggingOut, setIsLoggingOut] = useState(false)
  const { data: profile } = useProfile()
  const { data: unreadCount } = useUnreadAssetNotifications()
  const { isOpen, close } = useNav()
  const isDesktop = useMediaQuery('(min-width: 1024px)')

  // Close drawer on Escape key when open on mobile
  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, close])

  const handleLogout = async () => {
    if (isLoggingOut) return
    setIsLoggingOut(true)
    try {
      queryClient.clear()
      const supabase = createClient()
      await supabase.auth.signOut()
    } catch (err) {
      console.error('Logout error:', err)
    } finally {
      window.location.replace('/')
    }
  }

  const userRole = profile?.role || 'viewer'

  const navItems = [
    { href: '/dashboard', label: 'Dashboard', Icon: LayoutDashboard, roles: ['admin', 'engineer'] },
    { href: '/projects', label: 'Projects', Icon: FolderKanban, roles: ['admin', 'engineer', 'inspector'] },
    { href: '/environmental', label: 'Environmental View', Icon: Globe2, roles: ['admin', 'engineer'] },
    { href: '/reports', label: 'Reports', Icon: ClipboardList, roles: ['admin', 'engineer'] },
    {
      href: '/document',
      label: 'Documents',
      Icon: FileText,
      badge: unreadCount && unreadCount > 0 ? unreadCount : null,
      roles: ['admin', 'engineer', 'inspector'],
    },
    { href: '/ar', label: 'Live Image Scanning', Icon: ScanLine, roles: ['inspector', 'admin'] },
    { href: '/annotate', label: 'Annotate', Icon: Tag, roles: ['inspector', 'engineer', 'admin'] },
    { href: '/profile', label: 'My Profile', Icon: UserCircle, roles: ['admin', 'engineer', 'inspector', 'viewer'] },
    { href: '/settings', label: 'Settings', Icon: Settings, roles: ['admin'] },
  ]

  const visibleNavItems = navItems.filter((item) => item.roles.includes(userRole))

  return (
    <aside
 className={`
        fixed inset-y-0 left-0 z-50 w-64 bg-white overscroll-contain
        flex flex-col p-6 border-r border-slate-200 transition-transform ease-in-out
        overflow-y-auto
        pt-[max(1.5rem,env(safe-area-inset-top))]
        pb-[max(1.5rem,env(safe-area-inset-bottom))]
        lg:relative lg:translate-x-0
 ${isOpen ? 'translate-x-0 ' : '-translate-x-full'}
      `}
      aria-label="Main navigation"
      /* Off-screen drawer must not remain in the tab order. */
      inert={!isDesktop && !isOpen}
    >
      <div className="flex items-start justify-between gap-2 mb-8 sm:mb-10 px-2">
        <div className="flex flex-col items-start gap-2 min-w-0">
          <Image
            src="/logo-blue.png"
            alt="NDB Engineering Company Logo"
            width={800}
            height={349}
            priority
            className="w-32 lg:w-44 h-auto object-contain"
          />
          <span className="text-slate-900 font-sans font-bold text-lg tracking-tight leading-none">EPROP VIEW</span>
        </div>
        
        {/* Mobile Close Button - 44x44px accessible hit target */}
        <button 
          onClick={close}
          className="lg:hidden min-w-11 min-h-11 flex items-center justify-center p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
          aria-label="Close navigation menu"
        >
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      <nav className="flex-1 flex flex-col gap-0.5" aria-label="Pages">
        {visibleNavItems.map((item) => {
          const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`)
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => {
                if (window.innerWidth < 1024) close()
              }}
              aria-current={isActive ? 'page' : undefined}
              className={`flex items-center justify-between px-3 py-2.5 rounded-md text-sm transition-colors min-h-11 focus-visible:outline-offset-[-2px] ${
                isActive
                  ? 'bg-slate-100 text-slate-900 font-semibold'
                  : 'text-slate-700 font-medium hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <div className="flex items-center gap-3">
                <item.Icon
                  className={`w-5 h-5 shrink-0 ${isActive ? 'text-primary' : 'text-slate-500'}`}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
              </div>
              {item.badge && (
                <span className="flex items-center justify-center min-w-5 h-5 px-1.5 bg-severity-critical text-white text-xs font-semibold rounded-full tabular-nums">
                  {item.badge}
                  <span className="sr-only"> unread</span>
                </span>
              )}
            </Link>
          )
        })}
      </nav>

      <div className="pt-6 border-t border-slate-200">
        <button
          type="button"
          disabled={isLoggingOut}
          onClick={handleLogout}
          className="w-full min-h-11 py-2.5 border border-slate-300 bg-white text-slate-800 font-semibold text-sm rounded-md hover:bg-slate-50 transition-colors disabled:opacity-50"
        >
          {isLoggingOut ? 'Logging out...' : 'Logout'}
        </button>
      </div>
    </aside>
  )
}
