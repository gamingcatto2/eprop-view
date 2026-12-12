'use client'

import { useEffect, useRef } from 'react'
import mapboxgl from 'mapbox-gl'
import 'mapbox-gl/dist/mapbox-gl.css'
import { MapPin, RotateCcw } from 'lucide-react'
import type { Project } from '@/app/types'

interface ProjectLocationPickerProps {
  latitude: string
  longitude: string
  onChange: (coords: { latitude: string; longitude: string }) => void
  existingProjects?: Project[]
  editingProjectId?: string | null
}

const DEFAULT_CENTER: [number, number] = [121.0484, 14.6507] // Metro Manila

function parseCoord(value: string): number | null {
  if (!value.trim()) return null
  const num = Number(value)
  return Number.isFinite(num) ? num : null
}

export function ProjectLocationPicker({
  latitude,
  longitude,
  onChange,
  existingProjects = [],
  editingProjectId = null,
}: ProjectLocationPickerProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<mapboxgl.Map | null>(null)
  const markerRef = useRef<mapboxgl.Marker | null>(null)
  const referenceMarkersRef = useRef<mapboxgl.Marker[]>([])
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  const token = process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN

  const latNum = parseCoord(latitude)
  const lngNum = parseCoord(longitude)
  const hasValidPin =
    latNum != null &&
    lngNum != null &&
    latNum >= -90 &&
    latNum <= 90 &&
    lngNum >= -180 &&
    lngNum <= 180

  useEffect(() => {
    if (!token || !containerRef.current || mapRef.current) return

    mapboxgl.accessToken = token

    const initialCenter: [number, number] =
      hasValidPin && lngNum != null && latNum != null ? [lngNum, latNum] : DEFAULT_CENTER

    const map = new mapboxgl.Map({
      container: containerRef.current,
      style: 'mapbox://styles/mapbox/light-v11',
      center: initialCenter,
      zoom: hasValidPin ? 14 : 11,
    })
    map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-right')

    const placeMarker = (lng: number, lat: number) => {
      if (!markerRef.current) {
        const marker = new mapboxgl.Marker({ color: '#346BDA', draggable: true })
          .setLngLat([lng, lat])
          .addTo(map)
        marker.on('dragend', () => {
          const pos = marker.getLngLat()
          onChangeRef.current({
            latitude: pos.lat.toFixed(6),
            longitude: pos.lng.toFixed(6),
          })
        })
        markerRef.current = marker
      } else {
        markerRef.current.setLngLat([lng, lat])
      }
    }

    if (hasValidPin && lngNum != null && latNum != null) {
      placeMarker(lngNum, latNum)
    }

    map.on('click', (event) => {
      const { lng, lat } = event.lngLat
      placeMarker(lng, lat)
      onChangeRef.current({
        latitude: lat.toFixed(6),
        longitude: lng.toFixed(6),
      })
    })

    map.on('load', () => {
      map.resize()
    })

    mapRef.current = map

    return () => {
      referenceMarkersRef.current.forEach((m) => m.remove())
      referenceMarkersRef.current = []
      markerRef.current?.remove()
      markerRef.current = null
      map.remove()
      mapRef.current = null
    }
  }, [token])

  // Sync manual lat/lng input changes to the pin & map viewport
  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    if (hasValidPin && lngNum != null && latNum != null) {
      if (!markerRef.current) {
        const marker = new mapboxgl.Marker({ color: '#346BDA', draggable: true })
          .setLngLat([lngNum, latNum])
          .addTo(map)
        marker.on('dragend', () => {
          const pos = marker.getLngLat()
          onChangeRef.current({
            latitude: pos.lat.toFixed(6),
            longitude: pos.lng.toFixed(6),
          })
        })
        markerRef.current = marker
      } else {
        const current = markerRef.current.getLngLat()
        if (Math.abs(current.lat - latNum) > 0.000001 || Math.abs(current.lng - lngNum) > 0.000001) {
          markerRef.current.setLngLat([lngNum, latNum])
        }
      }
      map.easeTo({ center: [lngNum, latNum], zoom: Math.max(map.getZoom(), 13), duration: 300 })
    } else if (!latitude.trim() && !longitude.trim() && markerRef.current) {
      markerRef.current.remove()
      markerRef.current = null
    }
  }, [hasValidPin, latNum, lngNum, latitude, longitude])

  // Show existing active projects as subtle reference dots
  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    referenceMarkersRef.current.forEach((m) => m.remove())
    referenceMarkersRef.current = []

    existingProjects.forEach((p) => {
      if (p.id === editingProjectId || p.archived_at) return
      if (p.latitude == null || p.longitude == null) return
      const el = document.createElement('div')
      el.className = 'w-2.5 h-2.5 rounded-full bg-slate-400 border-2 border-white shadow-sm'
      el.title = p.name
      const refMarker = new mapboxgl.Marker({ element: el })
        .setLngLat([p.longitude, p.latitude])
        .addTo(map)
      referenceMarkersRef.current.push(refMarker)
    })
  }, [existingProjects, editingProjectId])

  if (!token) {
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
        Interactive map preview requires <code className="font-mono">NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN</code>. Enter latitude and longitude manually above.
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
          <MapPin className="w-3.5 h-3.5 text-primary" />
          <span>Click anywhere on the map (or drag the blue pin) to place this project</span>
        </div>
        {hasValidPin && (
          <button
            type="button"
            onClick={() => onChange({ latitude: '', longitude: '' })}
            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800 transition-colors"
          >
            <RotateCcw className="w-3 h-3" />
            Clear pin
          </button>
        )}
      </div>

      <div
        ref={containerRef}
        className="w-full h-[240px] rounded-xl overflow-hidden border border-slate-200 bg-slate-100"
      />

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <span className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-primary inline-block" />
            New / selected project
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-slate-400 inline-block" />
            Existing projects
          </span>
        </span>
        {hasValidPin ? (
          <span className="font-mono text-slate-700 font-medium">
            {latNum?.toFixed(5)}, {lngNum?.toFixed(5)}
          </span>
        ) : (
          <span>No pin placed yet</span>
        )}
      </div>
    </div>
  )
}
