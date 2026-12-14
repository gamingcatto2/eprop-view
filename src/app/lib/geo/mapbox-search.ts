/**
 * Mapbox Search Box API helpers. Pure functions so they can be unit tested
 * without a network; the component owns fetching and session tokens.
 *
 * Billing is per session: one session token covers the suggest calls typed in
 * one search and ends at the retrieve call, so the caller rotates it then.
 */

export const SEARCH_BOX_BASE = 'https://api.mapbox.com/search/searchbox/v1'
export const DEFAULT_PROXIMITY: [number, number] = [121.0484, 14.6507] // Metro Manila, [lng, lat]
export const SUGGEST_TYPES = 'poi,address,street,neighborhood,locality,place'
export const MIN_QUERY_LENGTH = 3

export interface MapboxSuggestion {
  name: string
  mapbox_id: string
  feature_type?: string
  place_formatted?: string
  full_address?: string
}

export function newSessionToken(): string {
  return crypto.randomUUID()
}

export function buildSuggestUrl(params: {
  query: string
  accessToken: string
  sessionToken: string
  proximity?: [number, number] | null
  limit?: number
}): string {
  const proximity = params.proximity && isLngLat(params.proximity) ? params.proximity : DEFAULT_PROXIMITY
  const search = new URLSearchParams({
    q: params.query.trim().slice(0, 256),
    access_token: params.accessToken,
    session_token: params.sessionToken,
    language: 'en',
    country: 'ph',
    limit: String(params.limit ?? 6),
    types: SUGGEST_TYPES,
    proximity: `${proximity[0]},${proximity[1]}`,
  })
  return `${SEARCH_BOX_BASE}/suggest?${search.toString()}`
}

export function buildRetrieveUrl(params: { mapboxId: string; accessToken: string; sessionToken: string }): string {
  const search = new URLSearchParams({ session_token: params.sessionToken, access_token: params.accessToken })
  return `${SEARCH_BOX_BASE}/retrieve/${encodeURIComponent(params.mapboxId)}?${search.toString()}`
}

function isLngLat(value: readonly number[]): boolean {
  const [lng, lat] = value
  return Number.isFinite(lng) && Number.isFinite(lat) && lng >= -180 && lng <= 180 && lat >= -90 && lat <= 90
}

/** Keeps only well-formed suggestions; the API shape is not trusted. */
export function parseSuggestions(payload: unknown): MapboxSuggestion[] {
  const list = (payload as { suggestions?: unknown })?.suggestions
  if (!Array.isArray(list)) return []
  return list.flatMap((item) => {
    const row = item as Partial<MapboxSuggestion>
    if (typeof row?.name !== 'string' || !row.name.trim() || typeof row.mapbox_id !== 'string' || !row.mapbox_id) return []
    return [{
      name: row.name.trim(),
      mapbox_id: row.mapbox_id,
      feature_type: typeof row.feature_type === 'string' ? row.feature_type : undefined,
      place_formatted: typeof row.place_formatted === 'string' && row.place_formatted.trim() ? row.place_formatted.trim() : undefined,
      full_address: typeof row.full_address === 'string' ? row.full_address : undefined,
    }]
  })
}

/** "OLFU Rise Tower, Quezon City, Metro Manila, Philippines" */
export function suggestionLabel(suggestion: Pick<MapboxSuggestion, 'name' | 'place_formatted'>): string {
  const name = suggestion.name.trim()
  const place = suggestion.place_formatted?.trim()
  if (!place || place.toLowerCase().startsWith(name.toLowerCase())) return place || name
  return `${name}, ${place}`
}

/** Reads features[0].geometry.coordinates ([lng, lat]) into 6-decimal strings for the form. */
export function retrieveToCoordinates(payload: unknown): { latitude: string; longitude: string } | null {
  const feature = (payload as { features?: { geometry?: { coordinates?: unknown } }[] })?.features?.[0]
  const coordinates = feature?.geometry?.coordinates
  if (!Array.isArray(coordinates) || coordinates.length < 2) return null
  const [lng, lat] = coordinates.map(Number)
  if (!isLngLat([lng, lat])) return null
  return { latitude: lat.toFixed(6), longitude: lng.toFixed(6) }
}
