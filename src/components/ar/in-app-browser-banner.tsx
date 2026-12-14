'use client'

import { useEffect, useState } from 'react'
import { readXrEnvironment, type XrEnvironment } from '@/app/lib/ar/xr-environment'
import { OpenElsewhereActions } from './open-elsewhere-actions'

/**
 * Non-blocking notice on the scanning page in in-app browsers, where camera and
 * location prompts are also unreliable. Detection runs after mount so server
 * and client markup agree.
 */
export function InAppBrowserBanner() {
  const [env, setEnv] = useState<XrEnvironment | null>(null)
  useEffect(() => {
    setEnv(readXrEnvironment())
  }, [])
  if (!env?.inAppBrowser) return null
  return (
    <div role="region" aria-label="Browser notice" className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
      <p className="font-semibold">This page is open inside {env.inAppName === 'Android WebView' ? 'an in-app browser' : env.inAppName}.</p>
      <p>
        Markerless scanning, camera and location prompts may not work here. Open this page in{' '}
        {env.platform === 'android' ? 'Chrome' : 'your browser'} for live scanning.
      </p>
      <OpenElsewhereActions offerChrome={env.platform === 'android'} offerCopyLink />
    </div>
  )
}
