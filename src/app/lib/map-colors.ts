/**
 * Map symbology. Mapbox paint properties need literal colours, so these mirror
 * the severity tokens in globals.css (and DESIGN SYSTEM COLLECTION.html).
 * Change them together.
 */
export const MAP_COLORS = {
  projectPin: '#346BDA', // --primary
  movementAction: '#B91C1C', // --severity-critical
  movementMonitor: '#B45309',
  faultLine: '#7F1D1D',
  zoneHigh: '#DC2626',
  zoneModerate: '#F97316',
  zoneLow: '#FACC15',
  zoneUnknown: '#94A3B8',
  hotspotCritical: '#B91C1C',
  hotspotModerate: '#B45309',
  hotspotLow: '#047857', // --severity-low
} as const

/** Heatmap ramp, low → critical density (yellow → orange → red → dark red). */
export const HEATMAP_RAMP: [number, string][] = [
  [0, 'rgba(250,204,21,0)'],
  [0.25, 'rgba(250,204,21,0.55)'],
  [0.5, 'rgba(249,115,22,0.7)'],
  [0.75, 'rgba(220,38,38,0.8)'],
  [1, 'rgba(127,29,29,0.9)'],
]

export const HEATMAP_CSS_GRADIENT = `linear-gradient(to right, ${HEATMAP_RAMP.slice(1)
  .map(([, color]) => color)
  .join(', ')})`
