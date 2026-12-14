'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

export interface CaptureLocationPayload {
  latitude: number
  longitude: number
  accuracyM: number | null
  capturedAt: string
}

export type CaptureLocationStatus = 'off' | 'locating' | 'ready' | 'denied' | 'unavailable'

/**
 * Device position for live captures. The watch starts on a start-button tap
 * (a user gesture, so the permission prompt is expected) and stops with the
 * session. Capture never waits for a fix: no position simply means no location.
 */
export function useCaptureLocation() {
  const watchRef = useRef<number | null>(null)
  const fixRef = useRef<{ latitude: number; longitude: number; accuracyM: number | null } | null>(null)
  const [status, setStatus] = useState<CaptureLocationStatus>('off')
  const [accuracyM, setAccuracyM] = useState<number | null>(null)

  const clearWatch = useCallback(() => {
    if (watchRef.current != null && typeof navigator !== 'undefined') navigator.geolocation?.clearWatch(watchRef.current)
    watchRef.current = null
  }, [])

  const stop = useCallback(() => {
    clearWatch()
    fixRef.current = null
    setStatus('off')
    setAccuracyM(null)
  }, [clearWatch])

  const start = useCallback(() => {
    if (watchRef.current != null) return
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setStatus('unavailable')
      return
    }
    setStatus('locating')
    watchRef.current = navigator.geolocation.watchPosition(
      (position) => {
        const accuracy = Number.isFinite(position.coords.accuracy) ? Math.min(position.coords.accuracy, 10_000) : null
        fixRef.current = { latitude: position.coords.latitude, longitude: position.coords.longitude, accuracyM: accuracy }
        setAccuracyM(accuracy)
        setStatus('ready')
      },
      (error) => {
        if (error.code === error.PERMISSION_DENIED) {
          clearWatch()
          fixRef.current = null
          setStatus('denied')
        } else if (!fixRef.current) {
          // Timeouts and lost signal: keep watching, report no fix yet.
          setStatus('unavailable')
        }
      },
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 20_000 }
    )
  }, [clearWatch])

  useEffect(() => clearWatch, [clearWatch])

  /** The latest fix stamped with the capture time, or undefined when there is none. */
  const current = useCallback((): CaptureLocationPayload | undefined => {
    const fix = fixRef.current
    if (!fix) return undefined
    return { ...fix, capturedAt: new Date().toISOString() }
  }, [])

  return { status, accuracyM, start, stop, current }
}

export function captureLocationLabel(status: CaptureLocationStatus, accuracyM: number | null): string {
  if (status === 'ready') return accuracyM != null ? `Location ±${Math.round(accuracyM)} m` : 'Location on'
  if (status === 'locating') return 'Locating...'
  return 'Location off'
}

export function captureLocationHint(status: CaptureLocationStatus): string | null {
  if (status === 'denied') return 'Allow location for this site in the browser settings to record where photos are taken.'
  if (status === 'unavailable') return 'No position from this device yet. Photos are saved without a location.'
  return null
}
