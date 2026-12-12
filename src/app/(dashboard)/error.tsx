'use client'
import { AlertTriangle } from 'lucide-react'

import { useEffect } from 'react'
import { Button } from '@/components/ui/button'

export default function DashboardErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error('Dashboard runtime error:', error)
  }, [error])

  const handleReturnToLogin = () => {
    window.location.replace('/')
  }

  return (
    <div className="min-h-[70dvh] flex items-center justify-center p-4 sm:p-6 bg-brand-gray">
      <div className="w-full max-w-md bg-white p-6 sm:p-8 rounded-lg sm:rounded-lg border border-slate-200 text-center space-y-6">
        <div className="w-14 h-14 rounded-lg bg-red-50 text-red-500 border border-red-100 flex items-center justify-center mx-auto">
          <AlertTriangle className="h-6 w-6" aria-hidden="true" />
        </div>

        <div className="space-y-2">
          <h2 className="text-xl font-sans font-bold tracking-tight text-slate-900">Dashboard error</h2>
          <p className="text-xs sm:text-sm text-slate-600 font-medium leading-relaxed">
            An unexpected error occurred while synchronizing real-time dashboard data.
          </p>
          {error.message && (
            <p className="text-xs font-mono text-slate-600 bg-slate-50 p-3 rounded-md border border-slate-200 break-words">
              {error.message}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full pt-2">
          <Button
            onClick={() => reset()}
            className="w-full text-xs font-semibold min-h-[44px]"
          >
            Reload Component
          </Button>
          <Button
            variant="outline"
            onClick={handleReturnToLogin}
            className="w-full text-xs font-semibold min-h-[44px]"
          >
            Re-Authenticate
          </Button>
        </div>
      </div>
    </div>
  )
}
