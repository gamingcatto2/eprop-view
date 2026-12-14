'use client'

import { MapPin } from 'lucide-react'
import { captureLocationHint, captureLocationLabel, type CaptureLocationStatus } from './use-capture-location'

/** Camera overlay chip. Informational only: capture never waits for location. */
export function CaptureLocationChip({ status, accuracyM }: { status: CaptureLocationStatus; accuracyM: number | null }) {
  const hint = captureLocationHint(status)
  return (
    <div role="status" aria-live="polite" className="max-w-[16rem] rounded-lg bg-black/80 p-2 text-xs text-white">
      <p className="flex items-center gap-1 font-semibold">
        <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
        {captureLocationLabel(status, accuracyM)}
      </p>
      {hint && <p className="mt-1 font-medium">{hint}</p>}
    </div>
  )
}
