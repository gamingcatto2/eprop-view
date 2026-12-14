import { z } from 'zod'
import type { CaptureLocationSource } from '@/app/types'

/**
 * Capture location helpers. Pure functions, shared by the server actions and
 * the UI, so the same rules apply to live scans, uploads and display.
 */

export const MAX_ACCURACY_M = 10_000
const MAX_AGE_MS = 24 * 60 * 60 * 1000
const MAX_FUTURE_MS = 2 * 60 * 1000

/** A device position sent with a capture. Validated against `now` on the server. */
export function captureLocationSchema(now: number = Date.now()) {
  return z
    .object({
      latitude: z.number().finite().min(-90).max(90),
      longitude: z.number().finite().min(-180).max(180),
      accuracyM: z.number().finite().min(0).max(MAX_ACCURACY_M).nullish(),
      capturedAt: z
        .string()
        .datetime({ offset: true })
        .refine((value) => {
          const at = Date.parse(value)
          return at >= now - MAX_AGE_MS && at <= now + MAX_FUTURE_MS
        }, 'Capture time must be within the last 24 hours'),
    })
    .strict()
}

export type CaptureLocationInput = z.infer<ReturnType<typeof captureLocationSchema>>

export interface CaptureLocationColumns {
  capture_latitude: number
  capture_longitude: number
  capture_accuracy_m: number | null
  capture_location_source: CaptureLocationSource
}

export function toLocationColumns(
  input: { latitude: number; longitude: number; accuracyM?: number | null },
  source: CaptureLocationSource
): CaptureLocationColumns {
  return {
    capture_latitude: round(input.latitude, 7),
    capture_longitude: round(input.longitude, 7),
    capture_accuracy_m: input.accuracyM == null ? null : round(input.accuracyM, 1),
    capture_location_source: source,
  }
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

type Rational = number | [number, number] | { numerator: number; denominator: number }

function rationalToNumber(value: Rational | undefined | null): number | null {
  if (value == null) return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (Array.isArray(value)) {
    const [n, d] = value
    return Number.isFinite(n) && Number.isFinite(d) && d !== 0 ? n / d : null
  }
  if (typeof value === 'object' && 'numerator' in value) {
    return value.denominator ? value.numerator / value.denominator : null
  }
  return null
}

/**
 * Degrees, minutes and seconds plus an N/S/E/W reference to a signed decimal.
 * Accepts the shapes exif-reader produces: [deg, min, sec] numbers, or rationals.
 */
export function dmsToDecimal(
  dms: readonly Rational[] | number | null | undefined,
  ref: string | null | undefined
): number | null {
  let decimal: number | null
  if (typeof dms === 'number') {
    decimal = Number.isFinite(dms) ? dms : null
  } else if (Array.isArray(dms) && dms.length > 0) {
    const [deg, min = 0, sec = 0] = dms.map(rationalToNumber)
    if (deg == null || min == null || sec == null) return null
    decimal = deg + min / 60 + sec / 3600
  } else {
    return null
  }
  if (decimal == null) return null
  const reference = (ref ?? '').trim().toUpperCase()
  if (reference.startsWith('S') || reference.startsWith('W')) decimal = -Math.abs(decimal)
  return decimal
}

/** GPS block as returned by exif-reader (`GPSInfo`). */
export interface ExifGpsBlock {
  GPSLatitude?: readonly Rational[] | number
  GPSLatitudeRef?: string
  GPSLongitude?: readonly Rational[] | number
  GPSLongitudeRef?: string
  GPSHPositioningError?: Rational
}

export function exifGpsToDecimal(
  gps: ExifGpsBlock | null | undefined
): { latitude: number; longitude: number; accuracyM: number | null } | null {
  if (!gps) return null
  const latitude = dmsToDecimal(gps.GPSLatitude, gps.GPSLatitudeRef)
  const longitude = dmsToDecimal(gps.GPSLongitude, gps.GPSLongitudeRef)
  if (latitude == null || longitude == null) return null
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null
  // 0,0 is what many devices write when they have no fix.
  if (latitude === 0 && longitude === 0) return null
  const error = rationalToNumber(gps.GPSHPositioningError ?? null)
  return {
    latitude,
    longitude,
    accuracyM: error != null && error >= 0 && error <= MAX_ACCURACY_M ? error : null,
  }
}

/** EXIF DateTimeOriginal as a Date, or a string "YYYY:MM:DD HH:MM:SS". */
export function exifDateToIso(value: unknown): string | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString()
  if (typeof value !== 'string') return null
  const match = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(value.trim())
  if (!match) return null
  const [, y, mo, d, h, mi, s] = match
  const date = new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +s))
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

const SOURCE_LABELS: Record<CaptureLocationSource, string> = {
  device_gps: 'device GPS',
  exif: 'photo EXIF',
  manual: 'entered manually',
}

/** "14.65071, 121.04840 (±12 m, device GPS)", or null when no position is stored. */
export function formatCaptureLocation(row: {
  capture_latitude?: number | null
  capture_longitude?: number | null
  capture_accuracy_m?: number | null
  capture_location_source?: CaptureLocationSource | null
}): string | null {
  const { capture_latitude: lat, capture_longitude: lng } = row
  if (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) return null
  const details: string[] = []
  if (row.capture_accuracy_m != null && Number.isFinite(row.capture_accuracy_m)) {
    details.push(`±${Math.round(row.capture_accuracy_m)} m`)
  }
  if (row.capture_location_source) details.push(SOURCE_LABELS[row.capture_location_source] ?? row.capture_location_source)
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}${details.length ? ` (${details.join(', ')})` : ''}`
}

function toDmsRational(value: number): string {
  const absolute = Math.abs(value)
  const degrees = Math.floor(absolute)
  const minutesFloat = (absolute - degrees) * 60
  const minutes = Math.floor(minutesFloat)
  // Hundredths of a second are about 0.3 m, finer than any phone fix.
  let hundredths = Math.round((minutesFloat - minutes) * 60 * 100)
  let carryMinutes = minutes
  let carryDegrees = degrees
  if (hundredths >= 6000) { hundredths -= 6000; carryMinutes++ }
  if (carryMinutes >= 60) { carryMinutes -= 60; carryDegrees++ }
  return `${carryDegrees}/1 ${carryMinutes}/1 ${hundredths}/100`
}

/**
 * GPS IFD values in the string form sharp's withExif/withExifMerge expects
 * (IFD3). Verified by a round trip through exif-reader in the unit tests.
 */
export function toExifGpsIfd(input: { latitude: number; longitude: number }): Record<string, string> {
  return {
    GPSVersionID: '2 3 0 0',
    GPSLatitudeRef: input.latitude < 0 ? 'S' : 'N',
    GPSLatitude: toDmsRational(input.latitude),
    GPSLongitudeRef: input.longitude < 0 ? 'W' : 'E',
    GPSLongitude: toDmsRational(input.longitude),
  }
}
