'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import mapboxgl from 'mapbox-gl'
import 'mapbox-gl/dist/mapbox-gl.css'
import { LocateFixed } from 'lucide-react'
import { useGeospatialZones, useRiskHotspots } from '@/app/lib/queries'
import type { RiskHotspot } from '@/app/types'

export type EnvMapProps = {
  projectId: string
  center?: [number, number]
  focusedHotspot?: RiskHotspot | null
}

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

const LAYER_META: {
  key: 'fault_line' | 'liquefaction' | 'erosion' | 'flood'
  label: string
  color: string
  swatchClass: string
}[] = [
  { key: 'fault_line', label: 'Fault line', color: '#dc2626', swatchClass: 'bg-red-600' },
  { key: 'liquefaction', label: 'Liquefaction', color: '#f97316', swatchClass: 'bg-orange-500' },
  { key: 'erosion', label: 'Erosion', color: '#eab308', swatchClass: 'bg-amber-400' },
  { key: 'flood', label: 'Flood', color: '#3b82f6', swatchClass: 'bg-blue-500' },
]

const zoneColors: Record<string, string> = {
  fault_line: '#dc2626',
  liquefaction: '#f97316',
  erosion: '#eab308',
  flood: '#3b82f6',
  general: '#0f766e',
}

function hotspotColor(severity: RiskHotspot['severity']) {
  if (severity === 'critical') return '#dc2626'
  if (severity === 'moderate') return '#f59e0b'
  return '#22c55e'
}

export function EnvMap({ projectId, center, focusedHotspot }: EnvMapProps) {
  const mapContainer = useRef<HTMLDivElement>(null)
  const map = useRef<mapboxgl.Map | null>(null)
  const markersRef = useRef<mapboxgl.Marker[]>([])
  const addedLayersRef = useRef<{ sourceId: string; layerIds: string[] }[]>([])
  const [isStyleLoaded, setIsStyleLoaded] = useState(false)
  const [tokenMissing, setTokenMissing] = useState(false)
  const [visibleLayers, setVisibleLayers] = useState<Record<string, boolean>>({
    fault_line: true,
    liquefaction: true,
    erosion: true,
    flood: true,
    general: true,
  })

  const initialCenterRef = useRef<[number, number]>(center || [121.0437, 14.676])

  const { data: zones, isError: zonesError } = useGeospatialZones(projectId)
  const { data: hotspots, isError: hotspotsError } = useRiskHotspots(projectId)

  const layerCounts = useMemo(() => {
    const counts: Record<string, number> = { fault_line: 0, liquefaction: 0, erosion: 0, flood: 0, general: 0 }
    ;(zones ?? []).forEach((z) => {
      if (z.is_active === false) return
      const key = z.zone_type in counts ? z.zone_type : 'general'
      counts[key] += 1
    })
    return counts
  }, [zones])

  const toggleLayer = (key: string) => {
    setVisibleLayers((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  // 1. Initialize Map Strictly Once on Mount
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
      style: 'mapbox://styles/mapbox/light-v11',
      center: initialCenterRef.current,
      zoom: 13,
      antialias: true,
      trackResize: true,
    })
    m.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-right')
    map.current = m

    m.on('style.load', () => {
      setIsStyleLoaded(true)
    })

    const resizeObserver = new ResizeObserver(() => {
      map.current?.resize()
    })
    if (mapContainer.current) {
      resizeObserver.observe(mapContainer.current)
    }

    return () => {
      resizeObserver.disconnect()
      markersRef.current.forEach((marker) => marker.remove())
      markersRef.current = []
      m.remove()
      map.current = null
      setIsStyleLoaded(false)
    }
  }, [])

  // 2. Smoothly reposition camera when project center changes
  const centerLng = center?.[0]
  const centerLat = center?.[1]

  useEffect(() => {
    const m = map.current
    if (!m || centerLng == null || centerLat == null) return

    const currentCenter = m.getCenter()
    if (Math.abs(currentCenter.lng - centerLng) > 0.0001 || Math.abs(currentCenter.lat - centerLat) > 0.0001) {
      m.flyTo({ center: [centerLng, centerLat], zoom: 13, essential: true })
    }
  }, [centerLng, centerLat])

  // Pan to clicked hotspot from Sector Risk Hotspots list
  useEffect(() => {
    const m = map.current
    if (!m || !focusedHotspot) return
    if (focusedHotspot.longitude != null && focusedHotspot.latitude != null) {
      m.flyTo({ center: [focusedHotspot.longitude, focusedHotspot.latitude], zoom: 15, essential: true })
    }
  }, [focusedHotspot])

  // Fit bounds to show both project site and loaded hazard layers (including fault line)
  const handleFitToHazards = () => {
    const m = map.current
    if (!m) return
    const bounds = new mapboxgl.LngLatBounds()
    let hasPoint = false

    if (centerLng != null && centerLat != null) {
      bounds.extend([centerLng, centerLat])
      hasPoint = true
    }

    ;(zones ?? []).forEach((zone) => {
      if (zone.is_active === false) return
      const key = zone.zone_type in visibleLayers ? zone.zone_type : 'general'
      if (!visibleLayers[key]) return
      ;(zone.coordinates ?? []).forEach((coord) => {
        if (Array.isArray(coord) && coord.length >= 2 && typeof coord[0] === 'number' && typeof coord[1] === 'number') {
          bounds.extend([coord[0], coord[1]])
          hasPoint = true
        }
      })
    })

    if (hasPoint) {
      m.fitBounds(bounds, { padding: 48, maxZoom: 14, duration: 500 })
    }
  }

  // 3. Synchronize Hazard Zone Layers + Click Popups (explains every shaded polygon / fault line)
  useEffect(() => {
    const m = map.current
    if (!m || !isStyleLoaded) return

    addedLayersRef.current.forEach(({ sourceId, layerIds }) => {
      layerIds.forEach((id) => {
        if (m.getLayer(id)) m.removeLayer(id)
      })
      if (m.getSource(sourceId)) m.removeSource(sourceId)
    })
    addedLayersRef.current = []

    if (!zones || zones.length === 0) return

    zones.forEach((zone) => {
      if (zone.is_active === false) return
      const layerKey = zone.zone_type in visibleLayers ? zone.zone_type : 'general'
      if (!visibleLayers[layerKey]) return

      const sourceId = `env-zone-${zone.id}`
      const layerId = `env-zone-layer-${zone.id}`
      const outlineId = `env-zone-outline-${zone.id}`

      if (zone.coordinates && zone.coordinates.length > 0 && !m.getSource(sourceId)) {
        const isLine = zone.geom?.type === 'LineString' || zone.geom?.type === 'MultiLineString' || zone.zone_type === 'fault_line'
        const geojson = {
          type: 'Feature' as const,
          geometry: isLine
            ? ({
                type: 'LineString' as const,
                coordinates: zone.coordinates,
              })
            : ({
                type: 'Polygon' as const,
                coordinates: [zone.coordinates],
              }),
          properties: {
            name: zone.name || zone.zone_type.replaceAll('_', ' '),
            zone_type: zone.zone_type.replaceAll('_', ' '),
            risk_level: (zone.risk_level ?? '').replaceAll('_', ' '),
          },
        }

        m.addSource(sourceId, { type: 'geojson', data: geojson })
        const color = zoneColors[zone.zone_type] ?? '#64748b'
        const layerIds: string[] = []

        if (isLine) {
          m.addLayer({
            id: layerId,
            type: 'line',
            source: sourceId,
            paint: {
              'line-color': color,
              'line-width': 4,
              'line-opacity': 0.9,
            },
          })
          layerIds.push(layerId)
        } else {
          m.addLayer({
            id: layerId,
            type: 'fill',
            source: sourceId,
            paint: {
              'fill-color': color,
              'fill-opacity': 0.25,
            },
          })
          m.addLayer({
            id: outlineId,
            type: 'line',
            source: sourceId,
            paint: {
              'line-color': color,
              'line-width': 2,
              'line-opacity': 0.8,
            },
          })
          layerIds.push(layerId, outlineId)
        }

        m.on('click', layerId, (e) => {
          const props = e.features?.[0]?.properties
          if (!props) return
          new mapboxgl.Popup({ offset: 12 })
            .setLngLat(e.lngLat)
            .setHTML(`
              <div style="font-family:system-ui,sans-serif;padding:4px 2px;">
                <div style="font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;">${escapeHtml(String(props.zone_type ?? 'Hazard zone'))}</div>
                <div style="font-size:13px;font-weight:700;color:#0f172a;margin-top:2px;">${escapeHtml(String(props.name ?? 'Mapped hazard zone'))}</div>
                ${props.risk_level ? `<div style="font-size:11px;color:#475569;margin-top:2px;">Risk tier: ${escapeHtml(String(props.risk_level))}</div>` : ''}
              </div>
            `)
            .addTo(m)
        })
        m.on('mouseenter', layerId, () => {
          m.getCanvas().style.cursor = 'pointer'
        })
        m.on('mouseleave', layerId, () => {
          m.getCanvas().style.cursor = ''
        })

        addedLayersRef.current.push({ sourceId, layerIds })
      }
    })
  }, [zones, isStyleLoaded, visibleLayers])

  // 4. Synchronize Geo Markers (Hotspots & Project Center)
  useEffect(() => {
    const m = map.current
    if (!m || !isStyleLoaded) return

    markersRef.current.forEach((marker) => marker.remove())
    markersRef.current = []

    hotspots?.forEach((hotspot) => {
      if (hotspot.latitude && hotspot.longitude) {
        const popupContent = `
          <div style="font-family:system-ui,sans-serif;padding:4px 2px;">
            <div style="font-size:12px;font-weight:700;color:#0f172a;margin-bottom:2px;">
              ${escapeHtml(hotspot.title)}
            </div>
            <div style="font-size:11px;color:#475569;line-height:1.4;">
              ${escapeHtml(hotspot.description || 'Sector Risk Hotspot')}
            </div>
            <div style="margin-top:4px;font-size:10px;font-weight:700;text-transform:uppercase;color:${hotspotColor(hotspot.severity)};">
              Severity: ${escapeHtml(String(hotspot.severity))}
            </div>
          </div>
        `
        const marker = new mapboxgl.Marker({ color: hotspotColor(hotspot.severity) })
          .setLngLat([hotspot.longitude, hotspot.latitude])
          .setPopup(new mapboxgl.Popup({ offset: 12 }).setHTML(popupContent))
          .addTo(m)
        markersRef.current.push(marker)
      }
    })

    if (centerLng != null && centerLat != null) {
      const sitePopup = `
        <div style="font-family:system-ui,sans-serif;padding:4px 2px;">
          <div style="font-size:12px;font-weight:700;color:#2563eb;">
            Project site location
          </div>
          <div style="font-size:11px;color:#475569;">
            Selected project center coordinates
          </div>
        </div>
      `
      const siteMarker = new mapboxgl.Marker({ color: '#2563eb' })
        .setLngLat([centerLng, centerLat])
        .setPopup(new mapboxgl.Popup({ offset: 12 }).setHTML(sitePopup))
        .addTo(m)
      markersRef.current.push(siteMarker)
    }
  }, [hotspots, centerLng, centerLat, isStyleLoaded])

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

  return (
    <div className="bg-white rounded-lg border border-slate-200 flex flex-col overflow-hidden h-[520px] lg:min-h-[600px]">
      {/* Map Header + Interactive Layer Toggles */}
      <div className="p-4 sm:p-5 border-b border-slate-200 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Geospatial Hazard Map</h2>
            <p className="text-xs text-slate-500">
              Toggle layers below or click any shaded polygon/line to inspect its hazard details.
            </p>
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

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Toggle hazard map layers">
          {LAYER_META.map((layer) => {
            const active = visibleLayers[layer.key]
            const count = layerCounts[layer.key] ?? 0
            return (
              <button
                key={layer.key}
                type="button"
                onClick={() => toggleLayer(layer.key)}
                aria-pressed={active}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors min-h-[34px] ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <span className={`w-2.5 h-2.5 rounded-full ${layer.swatchClass}`} aria-hidden="true" />
                <span>{layer.label}</span>
                <span className={active ? 'text-slate-300' : 'text-slate-400'}>({count})</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Map Canvas */}
      <div ref={mapContainer} className="flex-1 min-h-[320px] w-full" />

      {/* Explicit Pin & Shading Legend */}
      <div className="border-t border-slate-200 bg-slate-50/80 px-4 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-600">
        <span className="font-semibold text-slate-800">Legend:</span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-blue-600 inline-block" />
          Project site
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-red-600 inline-block" />
          Critical hotspot
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" />
          Moderate hotspot
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
          Low hotspot
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 h-0.5 bg-red-600 inline-block" />
          Active fault line
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-2.5 rounded-xs bg-orange-400/35 border border-orange-500 inline-block" />
          Shaded shapes = mapped hazard zones (click to identify)
        </span>
      </div>
    </div>
  )
}
