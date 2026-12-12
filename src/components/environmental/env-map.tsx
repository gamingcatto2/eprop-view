'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import mapboxgl, { type FilterSpecification } from 'mapbox-gl'
import 'mapbox-gl/dist/mapbox-gl.css'
import { LocateFixed } from 'lucide-react'
import { useGeospatialZones, useRiskHotspots } from '@/app/lib/queries'
import { geometryCoversPoint } from '@/app/lib/geo/point-in-geometry'
import type { GeospatialZone, RiskHotspot, ZoneRiskLevel } from '@/app/types'
import { MAP_COLORS } from '@/app/lib/map-colors'

export type EnvMapProps = {
  projectId: string
  center?: [number, number]
  focusedHotspot?: RiskHotspot | null
}

type Position = [number, number]

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case '&': return '&amp;'
      case '<': return '&lt;'
      case '>': return '&gt;'
      case '"': return '&quot;'
      default: return '&#39;'
    }
  })
}

// ── Hazards and levels ──────────────────────────────────────────────────────
// Like NOAH / HazardHunter: one hazard shown at a time, coloured by level on a
// single yellow → orange → red scale. Faults are lines, toggled separately.

type AreaHazard = 'flood' | 'landslide' | 'liquefaction' | 'erosion' | 'general'
type ZoneKind = AreaHazard | 'fault_line'

const AREA_HAZARDS: { key: AreaHazard; label: string }[] = [
  { key: 'flood', label: 'Flood' },
  { key: 'landslide', label: 'Landslide' },
  { key: 'liquefaction', label: 'Liquefaction' },
  { key: 'erosion', label: 'Erosion' },
  { key: 'general', label: 'Other' },
]
const HAZARD_LABEL = Object.fromEntries(AREA_HAZARDS.map((h) => [h.key, h.label])) as Record<AreaHazard, string>

const LEVELS: { tier: ZoneRiskLevel; label: string; color: string; chip: string }[] = [
  { tier: 'zone_c', label: 'Low', color: MAP_COLORS.zoneLow, chip: 'bg-yellow-50 text-yellow-800 border-yellow-300' },
  { tier: 'zone_b', label: 'Medium', color: MAP_COLORS.zoneModerate, chip: 'bg-orange-50 text-orange-800 border-orange-300' },
  { tier: 'zone_a', label: 'High', color: MAP_COLORS.zoneHigh, chip: 'bg-red-50 text-red-700 border-red-300' },
]
const LEVEL = Object.fromEntries(LEVELS.map((l, rank) => [l.tier, { ...l, rank: rank + 1 }])) as Record<
  ZoneRiskLevel,
  (typeof LEVELS)[number] & { rank: number }
>

const FAULT_COLOR = MAP_COLORS.faultLine
const FILL_OPACITY = 0.6

const SOURCE_ID = 'env-zones'
const FILL_LAYER = 'env-hazard-fill'
const FAULT_BUFFER_LAYER = 'env-fault-buffer'
const LINE_CASING_LAYER = 'env-line-casing'
const LINE_LAYER = 'env-line'
const INTERACTIVE_LAYERS = [LINE_LAYER, FILL_LAYER]

const NEVER: FilterSpecification = ['==', 1, 0]
const IS_POLYGON: FilterSpecification = ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false]
const IS_LINE: FilterSpecification = ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false]
const IS_FAULT: FilterSpecification = ['==', ['get', 'type'], 'fault_line']

function layerFilters(active: AreaHazard, showFaults: boolean): Record<string, FilterSpecification> {
  const isActive: FilterSpecification = ['==', ['get', 'type'], active]
  const faultsShown = showFaults ? IS_FAULT : NEVER
  return {
    [FILL_LAYER]: ['all', IS_POLYGON, isActive],
    [FAULT_BUFFER_LAYER]: ['all', IS_POLYGON, faultsShown],
    [LINE_CASING_LAYER]: ['all', IS_LINE, faultsShown],
    [LINE_LAYER]: ['all', IS_LINE, ['any', isActive, faultsShown]],
  }
}

function zoneKind(zoneType: string): ZoneKind {
  return zoneType === 'fault_line' || zoneType in HAZARD_LABEL ? (zoneType as ZoneKind) : 'general'
}

function zoneTier(zone: GeospatialZone): ZoneRiskLevel {
  return zone.risk_level in LEVEL ? zone.risk_level : 'zone_c'
}

const DRAWABLE_GEOMETRY = new Set(['Polygon', 'MultiPolygon', 'LineString', 'MultiLineString'])

function isDrawable(zone: GeospatialZone): boolean {
  return zone.is_active !== false && !!zone.geom && DRAWABLE_GEOMETRY.has(zone.geom.type)
}

function isArea(zone: GeospatialZone): boolean {
  return zone.geom!.type === 'Polygon' || zone.geom!.type === 'MultiPolygon'
}

/** Visit every [lng, lat] position in a GeoJSON coordinates array of any depth. */
function forEachPosition(coords: unknown, visit: (position: Position) => void) {
  if (!Array.isArray(coords)) return
  if (typeof coords[0] === 'number' && typeof coords[1] === 'number') {
    visit([coords[0], coords[1]])
    return
  }
  coords.forEach((child) => forEachPosition(child, visit))
}

function haversineKm([lng1, lat1]: Position, [lng2, lat2]: Position): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

function formatKm(km: number): string {
  return km < 1 ? km.toFixed(2) : km.toFixed(1)
}

function hotspotColor(severity: RiskHotspot['severity']) {
  if (severity === 'critical') return MAP_COLORS.hotspotCritical
  if (severity === 'moderate') return MAP_COLORS.hotspotModerate
  return MAP_COLORS.hotspotLow
}

export function EnvMap({ projectId, center, focusedHotspot }: EnvMapProps) {
  const mapContainer = useRef<HTMLDivElement>(null)
  const map = useRef<mapboxgl.Map | null>(null)
  const markersRef = useRef<Map<string, mapboxgl.Marker>>(new Map())
  const fittedKeyRef = useRef<string | null>(null)
  const [isStyleLoaded, setIsStyleLoaded] = useState(false)
  const [tokenMissing, setTokenMissing] = useState(false)
  const [picked, setPicked] = useState<{ projectId: string; hazard: AreaHazard } | null>(null)
  const [showFaults, setShowFaults] = useState(true)

  const initialCenterRef = useRef<Position>(center || [121.0437, 14.676])

  const { data: zones, isError: zonesError } = useGeospatialZones(projectId)
  const { data: hotspots, isError: hotspotsError } = useRiskHotspots(projectId)

  const centerLng = center?.[0]
  const centerLat = center?.[1]

  const drawableZones = useMemo(() => (zones ?? []).filter(isDrawable), [zones])

  const hazardCounts = useMemo(() => {
    const counts = Object.fromEntries(AREA_HAZARDS.map((h) => [h.key, 0])) as Record<AreaHazard, number>
    drawableZones.forEach((zone) => {
      const kind = zoneKind(zone.zone_type)
      if (kind !== 'fault_line') counts[kind] += 1
    })
    return counts
  }, [drawableZones])

  const faultCount = useMemo(
    () => drawableZones.filter((zone) => zone.zone_type === 'fault_line').length,
    [drawableZones]
  )

  // Highest level of each hazard that covers the project site.
  const siteLevels = useMemo(() => {
    const levels: Partial<Record<AreaHazard, ZoneRiskLevel>> = {}
    if (centerLng == null || centerLat == null) return levels
    drawableZones.forEach((zone) => {
      const kind = zoneKind(zone.zone_type)
      if (kind === 'fault_line' || !isArea(zone)) return
      if (!geometryCoversPoint(zone.geom, [centerLng, centerLat])) return
      const tier = zoneTier(zone)
      const current = levels[kind]
      if (!current || LEVEL[tier].rank > LEVEL[current].rank) levels[kind] = tier
    })
    return levels
  }, [drawableZones, centerLng, centerLat])

  // Open on the hazard that matters most at the site, else the best-mapped one.
  const defaultHazard = useMemo<AreaHazard>(() => {
    const atSite = AREA_HAZARDS.map((h) => h.key)
      .filter((key) => siteLevels[key])
      .sort((a, b) => LEVEL[siteLevels[b]!].rank - LEVEL[siteLevels[a]!].rank)[0]
    if (atSite) return atSite
    const mapped = [...AREA_HAZARDS].sort((a, b) => hazardCounts[b.key] - hazardCounts[a.key])[0]
    return mapped && hazardCounts[mapped.key] > 0 ? mapped.key : 'flood'
  }, [siteLevels, hazardCounts])

  const activeHazard = picked?.projectId === projectId ? picked.hazard : defaultHazard
  const visibleHazards = AREA_HAZARDS.filter((h) => h.key !== 'general' || hazardCounts.general > 0)

  // Real geometry straight from PostGIS (zone.geom).
  const featureCollection = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: drawableZones.map((zone) => {
        const kind = zoneKind(zone.zone_type)
        const tier = zoneTier(zone)
        const isFault = kind === 'fault_line'
        return {
          type: 'Feature' as const,
          geometry: zone.geom!,
          properties: {
            type: kind,
            color: isFault ? FAULT_COLOR : LEVEL[tier].color,
            rank: LEVEL[tier].rank,
            level: LEVEL[tier].label,
            name: zone.name || (isFault ? 'Fault' : HAZARD_LABEL[kind]),
            kind: isFault ? (isArea(zone) ? 'Fault zone (buffer)' : 'Fault line') : `${HAZARD_LABEL[kind]} hazard`,
          },
        }
      }),
    }),
    [drawableZones]
  )

  // Nearest mapped fault: haversine to the nearest vertex. Prefer fault traces;
  // fall back to buffer polygons when only those are mapped.
  const nearestFault = useMemo(() => {
    if (centerLng == null || centerLat == null) return null
    const faults = drawableZones.filter((zone) => zone.zone_type === 'fault_line')
    const traces = faults.filter((zone) => !isArea(zone))
    const candidates = traces.length > 0 ? traces : faults
    let best: { km: number; point: Position } | null = null
    candidates.forEach((zone) =>
      forEachPosition(zone.geom!.coordinates, (position) => {
        const km = haversineKm([centerLng, centerLat], position)
        if (!best || km < best.km) best = { km, point: position }
      })
    )
    return best as { km: number; point: Position } | null
  }, [drawableZones, centerLng, centerLat])

  // 1. Initialize map, the single hazard source, its layers and handlers — once.
  useEffect(() => {
    if (map.current || !mapContainer.current) return

    const token = process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN
    if (!token) {
      setTokenMissing(true)
      return
    }
    mapboxgl.accessToken = token

    const m = new mapboxgl.Map({
      container: mapContainer.current,
      style: 'mapbox://styles/mapbox/streets-v12',
      center: initialCenterRef.current,
      zoom: 13,
      antialias: true,
      trackResize: true,
    })
    m.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-right')
    m.addControl(new mapboxgl.ScaleControl({ unit: 'metric' }), 'bottom-left')
    map.current = m

    m.on('style.load', () => {
      if (!m.getSource(SOURCE_ID)) {
        m.addSource(SOURCE_ID, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
        const filters = layerFilters('flood', true)
        // Hazard colour sits under every label, so street and place names stay readable.
        const labelsId = m.getStyle()?.layers?.find((layer) => layer.type === 'symbol')?.id

        m.addLayer(
          {
            id: FILL_LAYER,
            type: 'fill',
            source: SOURCE_ID,
            filter: filters[FILL_LAYER],
            layout: { 'fill-sort-key': ['get', 'rank'] },
            paint: { 'fill-color': ['get', 'color'], 'fill-opacity': FILL_OPACITY },
          },
          labelsId
        )
        m.addLayer(
          {
            id: FAULT_BUFFER_LAYER,
            type: 'line',
            source: SOURCE_ID,
            filter: filters[FAULT_BUFFER_LAYER],
            paint: { 'line-color': FAULT_COLOR, 'line-width': 1.5, 'line-dasharray': [2, 2], 'line-opacity': 0.8 },
          },
          labelsId
        )
        m.addLayer(
          {
            id: LINE_CASING_LAYER,
            type: 'line',
            source: SOURCE_ID,
            filter: filters[LINE_CASING_LAYER],
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: { 'line-color': '#ffffff', 'line-width': 6, 'line-opacity': 0.85 },
          },
          labelsId
        )
        m.addLayer(
          {
            id: LINE_LAYER,
            type: 'line',
            source: SOURCE_ID,
            filter: filters[LINE_LAYER],
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: { 'line-color': ['get', 'color'], 'line-width': ['case', IS_FAULT, 3, 2.5] },
          },
          labelsId
        )

        // One map-level handler: a click over overlapping layers yields one popup.
        m.on('click', (e) => {
          const layers = INTERACTIVE_LAYERS.filter((id) => m.getLayer(id))
          const feature = m.queryRenderedFeatures(e.point, { layers })[0]
          const props = feature?.properties
          if (!props) return
          const isFault = props.type === 'fault_line'
          const badge = isFault
            ? ''
            : `<span style="display:inline-block;margin-top:4px;padding:1px 8px;border-radius:999px;font-size:11px;font-weight:700;color:#0f172a;background:${escapeHtml(String(props.color))};">${escapeHtml(String(props.level))} hazard</span>`
          new mapboxgl.Popup({ offset: 12 })
            .setLngLat(e.lngLat)
            .setHTML(`
              <div style="font-family:system-ui,sans-serif;padding:4px 2px;">
                <div style="font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;">${escapeHtml(String(props.kind ?? 'Hazard'))}</div>
                <div style="font-size:13px;font-weight:700;color:#0f172a;margin-top:2px;">${escapeHtml(String(props.name ?? 'Mapped hazard zone'))}</div>
                ${badge}
              </div>
            `)
            .addTo(m)
        })
        m.on('mousemove', (e) => {
          const layers = INTERACTIVE_LAYERS.filter((id) => m.getLayer(id))
          const hit = layers.length > 0 && m.queryRenderedFeatures(e.point, { layers }).length > 0
          m.getCanvas().style.cursor = hit ? 'pointer' : ''
        })
      }
      setIsStyleLoaded(true)
    })

    const resizeObserver = new ResizeObserver(() => {
      map.current?.resize()
    })
    resizeObserver.observe(mapContainer.current)
    const markers = markersRef.current

    return () => {
      resizeObserver.disconnect()
      markers.forEach((marker) => marker.remove())
      markers.clear()
      m.remove()
      map.current = null
      setIsStyleLoaded(false)
    }
  }, [])

  // 2. Push zone data into the single source.
  useEffect(() => {
    const m = map.current
    if (!m || !isStyleLoaded) return
    const source = m.getSource(SOURCE_ID) as mapboxgl.GeoJSONSource | undefined
    source?.setData(featureCollection as never)
  }, [featureCollection, isStyleLoaded])

  // 3. Hazard choice and the fault toggle only change filters.
  useEffect(() => {
    const m = map.current
    if (!m || !isStyleLoaded) return
    Object.entries(layerFilters(activeHazard, showFaults)).forEach(([layerId, filter]) => {
      if (m.getLayer(layerId)) m.setFilter(layerId, filter)
    })
  }, [activeHazard, showFaults, isStyleLoaded])

  // 4. On load (once per project/site): frame the site together with the nearest fault.
  useEffect(() => {
    const m = map.current
    if (!m || !isStyleLoaded || zones === undefined) return
    const key = `${projectId}|${centerLng}|${centerLat}`
    if (fittedKeyRef.current === key) return
    fittedKeyRef.current = key

    if (centerLng == null || centerLat == null) return
    if (nearestFault) {
      const bounds = new mapboxgl.LngLatBounds([centerLng, centerLat], [centerLng, centerLat])
      bounds.extend(nearestFault.point)
      m.fitBounds(bounds, { padding: 72, maxZoom: 15, duration: 600 })
    } else {
      m.flyTo({ center: [centerLng, centerLat], zoom: 13, essential: true })
    }
  }, [isStyleLoaded, zones, projectId, centerLng, centerLat, nearestFault])

  // Fit to the site plus the hazard on screen (and faults when shown).
  const handleFitToHazards = () => {
    const m = map.current
    if (!m) return
    const bounds = new mapboxgl.LngLatBounds()
    let hasPoint = false
    if (centerLng != null && centerLat != null) {
      bounds.extend([centerLng, centerLat])
      hasPoint = true
    }
    drawableZones.forEach((zone) => {
      const kind = zoneKind(zone.zone_type)
      if (kind !== activeHazard && !(kind === 'fault_line' && showFaults)) return
      forEachPosition(zone.geom!.coordinates, (position) => {
        bounds.extend(position)
        hasPoint = true
      })
    })
    if (hasPoint) m.fitBounds(bounds, { padding: 48, maxZoom: 15, duration: 500 })
  }

  // 5. Hotspot and project-site markers.
  useEffect(() => {
    const m = map.current
    if (!m || !isStyleLoaded) return
    const markers = markersRef.current
    markers.forEach((marker) => marker.remove())
    markers.clear()

    hotspots?.forEach((hotspot) => {
      if (hotspot.latitude == null || hotspot.longitude == null) return
      const popupContent = `
        <div style="font-family:system-ui,sans-serif;padding:4px 2px;">
          <div style="font-size:12px;font-weight:700;color:#0f172a;margin-bottom:2px;">${escapeHtml(hotspot.title)}</div>
          <div style="font-size:11px;color:#475569;line-height:1.4;">${escapeHtml(hotspot.description || 'Sector Risk Hotspot')}</div>
          <div style="margin-top:4px;font-size:10px;font-weight:700;text-transform:uppercase;color:${hotspotColor(hotspot.severity)};">
            Severity: ${escapeHtml(String(hotspot.severity))}
          </div>
        </div>
      `
      const marker = new mapboxgl.Marker({ color: hotspotColor(hotspot.severity), scale: 0.8 })
        .setLngLat([hotspot.longitude, hotspot.latitude])
        .setPopup(new mapboxgl.Popup({ offset: 24 }).setHTML(popupContent))
        .addTo(m)
      markers.set(hotspot.id, marker)
    })

    if (centerLng != null && centerLat != null) {
      const sitePopup = `
        <div style="font-family:system-ui,sans-serif;padding:4px 2px;">
          <div style="font-size:12px;font-weight:700;color:#2563eb;">Project site location</div>
          <div style="font-size:11px;color:#475569;">Selected project center coordinates</div>
        </div>
      `
      const siteMarker = new mapboxgl.Marker({ color: MAP_COLORS.projectPin })
        .setLngLat([centerLng, centerLat])
        .setPopup(new mapboxgl.Popup({ offset: 24 }).setHTML(sitePopup))
        .addTo(m)
      markers.set('__site__', siteMarker)
    }
  }, [hotspots, centerLng, centerLat, isStyleLoaded])

  // 6. Focused hotspot: fly to it and open its marker popup (runs after markers exist).
  useEffect(() => {
    const m = map.current
    if (!m || !isStyleLoaded || !focusedHotspot) return
    if (focusedHotspot.longitude == null || focusedHotspot.latitude == null) return
    m.flyTo({ center: [focusedHotspot.longitude, focusedHotspot.latitude], zoom: 15, essential: true })
    markersRef.current.forEach((marker, id) => {
      const popup = marker.getPopup()
      if (!popup) return
      const shouldOpen = id === focusedHotspot.id
      if (popup.isOpen() !== shouldOpen) marker.togglePopup()
    })
  }, [focusedHotspot, hotspots, isStyleLoaded])

  if (tokenMissing) {
    return (
      <div className="bg-white p-6 rounded-lg border border-amber-200 text-amber-800 text-sm">
        Mapbox token is missing. Add <code className="font-mono">NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN</code> to enable the hazard map.
      </div>
    )
  }

  if (zonesError || hotspotsError) {
    return (
      <div className="bg-white p-6 rounded-lg border border-red-200 text-red-700 text-sm">
        Failed to load environmental map data.
      </div>
    )
  }

  const hasSite = centerLng != null && centerLat != null
  // Faults mapped as polygons draw as a dashed outline; the legend must name it.
  const hasFaultZone = drawableZones.some((zone) => zone.zone_type === 'fault_line' && isArea(zone))
  const hasFaultTrace = drawableZones.some((zone) => zone.zone_type === 'fault_line' && !isArea(zone))
  const activeLabel = HAZARD_LABEL[activeHazard]
  const siteTier = siteLevels[activeHazard]
  const faultSummary = !hasSite
    ? null
    : zones === undefined
      ? 'Checking for mapped faults…'
      : nearestFault
        ? `Nearest fault ${formatKm(nearestFault.km)} km`
        : 'No fault mapped'

  return (
    <div className="bg-white rounded-lg border border-slate-200 flex flex-col overflow-hidden h-[560px] lg:min-h-[640px]">
      <div className="p-4 sm:p-5 border-b border-slate-200 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-1.5">
            <h2 className="text-sm font-semibold text-slate-900">Geohazard Map</h2>
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {!hasSite ? (
                <span className="text-slate-500">Site coordinates missing</span>
              ) : zones === undefined ? (
                <span className="text-slate-500">Loading hazard layers…</span>
              ) : siteTier ? (
                <span className={`inline-flex items-center rounded-full border px-2 py-0.5 font-semibold ${LEVEL[siteTier].chip}`}>
                  Site: {LEVEL[siteTier].label} {activeLabel.toLowerCase()} hazard
                </span>
              ) : (
                <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 font-semibold text-slate-600">
                  Site: outside mapped {activeLabel.toLowerCase()} zones
                </span>
              )}
              {faultSummary && <span className="text-slate-500">· {faultSummary}</span>}
            </div>
          </div>
          <button
            type="button"
            onClick={handleFitToHazards}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors min-h-[36px]"
          >
            <LocateFixed className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
            Fit to hazards
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className="inline-flex flex-wrap rounded-md border border-slate-300 bg-white p-0.5"
            role="radiogroup"
            aria-label="Hazard shown on the map"
          >
            {visibleHazards.map((hazard) => {
              const active = hazard.key === activeHazard
              const count = hazardCounts[hazard.key]
              return (
                <button
                  key={hazard.key}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setPicked({ projectId, hazard: hazard.key })}
                  className={`inline-flex items-center gap-1 rounded-sm px-3 text-sm transition-colors min-h-9 ${
                    active ? 'bg-slate-900 text-white font-semibold' : 'text-slate-700 font-medium hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  {hazard.label}
                  {count === 0 && <span className={`text-xs ${active ? 'text-slate-200' : 'text-slate-600'}`}>(none)</span>}
                </button>
              )
            })}
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showFaults}
              onChange={(event) => setShowFaults(event.target.checked)}
              className="h-4 w-4 rounded border-slate-300 accent-red-900"
            />
            Fault lines
            <span className="font-normal text-slate-600">({faultCount})</span>
          </label>
        </div>
      </div>

      <div className="relative flex-1 min-h-[320px] w-full">
        {/* mapbox-gl.css sets position:relative on the map element, so it fills an absolute wrapper. */}
        <div className="absolute inset-0" role="region" aria-label="Geohazard map for the selected project. The legend and the hotspot list below describe what it shows.">
          <div ref={mapContainer} className="h-full w-full" />
        </div>

        {zones !== undefined && hazardCounts[activeHazard] === 0 && (
          <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-center px-3">
            <p className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700">
              No {activeLabel.toLowerCase()} hazard layer for this project. Import one in Settings → Geohazard layers.
            </p>
          </div>
        )}

        <div className="pointer-events-none absolute bottom-8 right-2.5 w-48 rounded-md border border-slate-300 bg-white p-2.5 text-xs text-slate-800">
          <p className="font-semibold text-slate-900">{activeLabel} hazard level</p>
          <ul className="mt-1.5 space-y-1">
            {[...LEVELS].reverse().map((level) => (
              <li key={level.tier} className="flex items-center gap-2">
                <span
                  className="h-3 w-5 rounded-xs"
                  style={{ backgroundColor: level.color, opacity: FILL_OPACITY + 0.15 }}
                  aria-hidden="true"
                />
                {level.label}
              </li>
            ))}
          </ul>
          <ul className="mt-2 space-y-1 border-t border-slate-200 pt-2">
            {showFaults && hasFaultTrace && (
              <li className="flex items-center gap-2">
                <span className="h-[3px] w-5 rounded-full" style={{ backgroundColor: FAULT_COLOR }} aria-hidden="true" />
                Fault line
              </li>
            )}
            {showFaults && hasFaultZone && (
              <li className="flex items-center gap-2">
                <span className="h-3 w-5 border border-dashed" style={{ borderColor: FAULT_COLOR }} aria-hidden="true" />
                Fault zone (mapped area)
              </li>
            )}
            <li className="flex items-center gap-2">
              <span className="mx-1 h-2.5 w-2.5 rounded-full" style={{ backgroundColor: MAP_COLORS.projectPin }} aria-hidden="true" />
              Project site
            </li>
            {(hotspots?.length ?? 0) > 0 && (
              <li className="flex items-center gap-2">
                <span className="mx-1 h-2.5 w-2.5 rounded-full" style={{ backgroundColor: MAP_COLORS.hotspotModerate }} aria-hidden="true" />
                Risk hotspot (colour = severity)
              </li>
            )}
          </ul>
        </div>
      </div>
    </div>
  )
}
