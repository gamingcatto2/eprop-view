import { createHash } from 'node:crypto'

/**
 * Deterministic building blocks for the sample dataset.
 *
 * Every sample row gets a UUID derived from a readable key, so the same key is
 * the same row on every run and in every environment. That makes the dataset
 * self-describing (a reset deletes exactly these ids), lets fixtures reference
 * each other without database round trips, and keeps tests stable.
 */

const NAMESPACE = 'eprop-sample:'

/** UUID (RFC 4122 layout, version 5 bits) derived from SHA-1 of the key. */
export function sampleId(key: string): string {
  const hash = createHash('sha1').update(NAMESPACE + key).digest()
  const bytes = Buffer.from(hash.subarray(0, 16))
  bytes[6] = (bytes[6] & 0x0f) | 0x50
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = bytes.toString('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** Seeded PRNG (mulberry32). Same seed, same sequence, on every machine. */
export function createRng(seed: number | string) {
  let state =
    typeof seed === 'number'
      ? seed >>> 0
      : createHash('sha1').update(String(seed)).digest().readUInt32LE(0)

  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  return {
    next,
    range: (min: number, max: number) => min + next() * (max - min),
    int: (min: number, max: number) => Math.floor(min + next() * (max - min + 1)),
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)],
    chance: (probability: number) => next() < probability,
    /** Approximately normal, via the sum of three uniforms. */
    normal: (mean: number, spread: number) => mean + ((next() + next() + next()) / 3 - 0.5) * 2 * spread,
  }
}

export type Rng = ReturnType<typeof createRng>

/** Clock for one seed run. All sample dates are relative to it, so data always looks current. */
export function createClock(now: Date = new Date()) {
  const base = now.getTime()
  const DAY = 86_400_000

  /**
   * ISO timestamp `days` before now, at a deterministic working-hours time of
   * day. Never later than now: a same-day time that has not happened yet (the
   * seed ran in the morning) is pulled back to the seed run itself.
   */
  const ago = (days: number, hour = 9, minute = 30): string => {
    const date = new Date(base - days * DAY)
    date.setUTCHours(hour - 8, minute, 0, 0) // Manila (UTC+8) working hours
    return new Date(Math.min(date.getTime(), base)).toISOString()
  }

  return {
    now: new Date(base).toISOString(),
    ago,
    ahead: (days: number, hour = 9, minute = 30) => ago(-days, hour, minute),
    /** Calendar date (YYYY-MM-DD) `days` before now. */
    date: (days: number) => new Date(base - days * DAY).toISOString().slice(0, 10),
    dateAhead: (days: number) => new Date(base + days * DAY).toISOString().slice(0, 10),
  }
}

export type Clock = ReturnType<typeof createClock>

export const round = (value: number, digits = 2) => Number(value.toFixed(digits))
export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
