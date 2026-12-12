'use client'

import { useState } from 'react'

export function ARUnsupportedNotice() {
  const [dismissed, setDismissed] = useState(false)
  if (dismissed) return null

  return (
    <div className="bg-primary/10/90 border border-primary/30/80 p-4 rounded-lg flex items-start justify-between gap-3">
      <div className="flex items-start gap-3">
        
        <div>
          <h4 className="text-xs font-semibold text-sky-950">
            Live image scanning active
          </h4>
          <p className="text-xs text-primary-strong font-medium mt-0.5 leading-relaxed">
            Running in live scanning mode with the device camera. Marker positions are screen-space estimates; frame capture and heuristic analysis are available.
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={() => setDismissed(true)}
        className="text-xs font-semibold text-sky-600 hover:text-primary-strong p-1 rounded-lg"
        aria-label="Dismiss notice"
      >
        ×
      </button>
    </div>
  )
}
