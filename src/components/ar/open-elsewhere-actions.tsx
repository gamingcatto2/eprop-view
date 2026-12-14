'use client'

import { useState } from 'react'
import { chromeIntentUrl } from '@/app/lib/ar/xr-environment'

const baseClass = 'inline-flex min-h-[44px] items-center justify-center rounded-lg border px-4 text-sm font-semibold'
const primaryClass = `${baseClass} border-primary bg-primary text-white hover:bg-primary/90`
const buttonClass = `${baseClass} border-slate-300 bg-white text-slate-800 hover:bg-slate-50`

/** "Open in Chrome" (Android intent) and "Copy link" for in-app browsers. */
export function OpenElsewhereActions({ offerChrome, offerCopyLink }: { offerChrome: boolean; offerCopyLink: boolean }) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopyState('copied')
    } catch {
      setCopyState('failed')
    }
  }

  if (!offerChrome && !offerCopyLink) return null
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {offerChrome && (
          <a href={chromeIntentUrl(window.location)} className={primaryClass}>
            Open in Chrome
          </a>
        )}
        {offerCopyLink && (
          <button type="button" onClick={() => void copyLink()} className={buttonClass}>
            Copy link
          </button>
        )}
      </div>
      {copyState !== 'idle' && (
        <p role="status" className="text-xs font-medium text-slate-700">
          {copyState === 'copied'
            ? 'Link copied. Paste it into Chrome.'
            : 'The link could not be copied. Use the menu of this app and choose Open in Chrome or Open in browser.'}
        </p>
      )}
    </div>
  )
}
