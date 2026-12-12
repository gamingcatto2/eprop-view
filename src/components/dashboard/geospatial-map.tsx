"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import mapboxgl from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import { Flame } from "lucide-react";
import { useGeospatialZones, useProjects, useRiskHotspots, useSettlementOverview } from "@/app/lib/queries";
import { HEATMAP_CSS_GRADIENT, HEATMAP_RAMP, MAP_COLORS } from "@/app/lib/map-colors";

const riskColors: Record<string, string> = {
    zone_a: MAP_COLORS.zoneHigh,
    zone_b: MAP_COLORS.zoneModerate,
    zone_c: MAP_COLORS.zoneLow,
};

// Frame-by-frame jumpTo gives the same visual smoothness as flyTo/easeTo
// but completely avoids the Mapbox v3.x tile-loading blank-out bug that
// strikes when animated zoom completes at the destination.
function animateJumpTo(
    m: mapboxgl.Map,
    target: [number, number],
    targetZoom: number,
    durationMs: number,
) {
    const startCenter = m.getCenter();
    const startZoom = m.getZoom();
    const startTime = performance.now();

    const frame = (now: number) => {
        const elapsed = now - startTime;
        const t = Math.min(elapsed / durationMs, 1);
        // easeOutCubic for a natural deceleration feel
        const eased = 1 - Math.pow(1 - t, 3);

        const lng = startCenter.lng + (target[0] - startCenter.lng) * eased;
        const lat = startCenter.lat + (target[1] - startCenter.lat) * eased;
        const zoom = startZoom + (targetZoom - startZoom) * eased;

        m.jumpTo({ center: [lng, lat], zoom });

        if (t < 1) {
            requestAnimationFrame(frame);
        } else {
            // Final resize forces Mapbox to confirm tile coverage at the new
            // zoom — this was the proven stabiliser in the non-animated version.
            m.resize();
        }
    };

    requestAnimationFrame(frame);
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

export interface GeospatialMapProps {
    projectId?: string;
}

export function GeospatialMap({ projectId }: GeospatialMapProps = {}) {
    const mapContainer = useRef<HTMLDivElement>(null);
    const map = useRef<mapboxgl.Map | null>(null);
    const markersRef = useRef<mapboxgl.Marker[]>([]);
    const [isStyleLoaded, setIsStyleLoaded] = useState(false);
    const lastFocusedKeyRef = useRef<string | null>(null);

    const { data: zones } = useGeospatialZones(projectId);
    const { data: projects } = useProjects();
    const { data: hotspots } = useRiskHotspots(projectId);
    const { data: movements } = useSettlementOverview(projectId);
    // Heatmap is on by default: the density of recorded problems is the first
    // thing the dashboard map should say. The toggle remains for a clean view.
    const [showHeatmap, setShowHeatmap] = useState(true);

    // 1. Initialize Map (Strictly Once)
    useEffect(() => {
        if (map.current || !mapContainer.current) return;

        const token = process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN;
        if (!token) return;

        mapboxgl.accessToken = token;

        map.current = new mapboxgl.Map({
            container: mapContainer.current,
            style: "mapbox://styles/mapbox/light-v11",
            center: [121.0484, 14.6507],
            zoom: 11,
            antialias: true,
            trackResize: true,
            preserveDrawingBuffer: true,
            failIfMajorPerformanceCaveat: false,
        });

        map.current.on("style.load", () => {
            const m = map.current;
            if (!m) return;

            // Single persistent GeoJSON source — data updates via setData only,
            // never recreating layers. This is the architecture that stayed stable.
            m.addSource("risk-zones", {
                type: "geojson",
                data: { type: "FeatureCollection", features: [] },
            });

            // Insert the translucent fill BEFORE road layers so streets and labels
            // render crisply on top of the zones instead of being fogged underneath.
            const style = m.getStyle();
            const firstOverlayLayer = style?.layers?.find(
                (l) =>
                    l.id.startsWith("road-") ||
                    l.id.startsWith("bridge-") ||
                    l.id.startsWith("tunnel-") ||
                    l.id.startsWith("poi-"),
            );
            const beforeId = firstOverlayLayer?.id;

            m.addLayer(
                {
                    id: "risk-zones-fill",
                    type: "fill",
                    source: "risk-zones",
                    filter: ["==", ["geometry-type"], "Polygon"],
                    paint: {
                        "fill-color": ["get", "color"],
                        "fill-opacity": 0.35,
                    },
                },
                beforeId,
            );

            m.addLayer(
                {
                    id: "risk-zones-line",
                    type: "line",
                    source: "risk-zones",
                    filter: ["==", ["geometry-type"], "LineString"],
                    paint: {
                        "line-color": ["get", "color"],
                        "line-width": 3.5,
                        "line-opacity": 0.85,
                    },
                },
                beforeId,
            );

            for (const zoneLayerId of ["risk-zones-fill", "risk-zones-line"]) {
                m.on("click", zoneLayerId, (e) => {
                    const props = e.features?.[0]?.properties;
                    if (!props) return;
                    new mapboxgl.Popup({ offset: 12 })
                        .setLngLat(e.lngLat)
                        .setHTML(`
                            <div style="font-family:system-ui,sans-serif;padding:4px 2px;">
                                <div style="font-size:12px;font-weight:500;color:#475569;">${escapeHtml(String(props.zone_type ?? "Hazard zone"))}</div>
                                <div style="font-size:14px;font-weight:600;color:#0f172a;margin-top:2px;">${escapeHtml(String(props.name ?? "Mapped hazard zone"))}</div>
                                ${props.risk_level ? `<div style="font-size:12px;color:#475569;margin-top:2px;">Risk tier: ${escapeHtml(String(props.risk_level))}</div>` : ""}
                            </div>
                        `)
                        .addTo(m);
                });
                m.on("mouseenter", zoneLayerId, () => {
                    m.getCanvas().style.cursor = "pointer";
                });
                m.on("mouseleave", zoneLayerId, () => {
                    m.getCanvas().style.cursor = "";
                });
            }

            // Risk density heatmap. Fed from hotspots only, so it measures where
            // problems have actually been recorded rather than where polygons exist.
            m.addSource("risk-heat", {
                type: "geojson",
                data: { type: "FeatureCollection", features: [] },
            });

            m.addLayer(
                {
                    id: "risk-heatmap",
                    type: "heatmap",
                    source: "risk-heat",
                    layout: { visibility: "visible" },
                    paint: {
                        "heatmap-weight": ["get", "weight"],
                        "heatmap-intensity": 0.9,
                        "heatmap-radius": 48,
                        "heatmap-opacity": 0.6,
                        "heatmap-color": [
                            "interpolate", ["linear"], ["heatmap-density"],
                            ...HEATMAP_RAMP.flat(),
                        ] as never,
                    },
                },
                beforeId,
            );

            setIsStyleLoaded(true);
        });

        const resizeObserver = new ResizeObserver(() => {
            map.current?.resize();
        });
        resizeObserver.observe(mapContainer.current);

        return () => {
            resizeObserver.disconnect();
            map.current?.remove();
            map.current = null;
        };
    }, []);

    // 2. Sync Markers
    useEffect(() => {
        const m = map.current;
        if (!m || !isStyleLoaded || !projects) return;

        markersRef.current.forEach((marker) => marker.remove());
        markersRef.current = [];

        const visibleProjects = projectId
            ? projects.filter((p) => p.id === projectId)
            : projects;

        visibleProjects.forEach((p) => {
            if (p.latitude && p.longitude) {
                const statusLabel = escapeHtml((p.status ?? 'active').replace('_', ' '));
                const locationLine = p.location
                    ? `<div style="font-size:12px;color:#475569;margin-top:2px;">${escapeHtml(p.location)}</div>`
                    : '';
                const marker = new mapboxgl.Marker({ color: MAP_COLORS.projectPin })
                    .setLngLat([p.longitude, p.latitude])
                    .setPopup(
                        new mapboxgl.Popup({ offset: 25, maxWidth: "260px" }).setHTML(`
            <div style="padding:4px 2px;font-family:system-ui,sans-serif;">
              <div style="font-size:12px;font-weight:500;color:#475569;">${statusLabel} project</div>
              <div style="font-size:14px;font-weight:600;color:#0f172a;margin-top:2px;">${escapeHtml(p.name)}</div>
              ${locationLine}
              <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:10px;padding-top:8px;border-top:1px solid #e2e8f0;">
                <a href="/environmental?project=${encodeURIComponent(p.id)}" style="font-size:12px;font-weight:600;color:#ffffff;background:#346BDA;padding:6px 10px;border-radius:6px;text-decoration:none;">Hazard map</a>
                <a href="/reports?project=${encodeURIComponent(p.id)}" style="font-size:12px;font-weight:600;color:#1e293b;border:1px solid #cbd5e1;padding:5px 10px;border-radius:6px;text-decoration:none;">Reports</a>
                <a href="/projects?project=${encodeURIComponent(p.id)}" style="font-size:12px;font-weight:600;color:#2555B8;padding:6px 4px;text-decoration:underline;">Project details</a>
              </div>
            </div>
          `),
                    )
                    .addTo(m);
                markersRef.current.push(marker);
            }
        });
    }, [isStyleLoaded, projects, projectId]);

    useEffect(()=>{
        if(!map.current||!isStyleLoaded)return;
        const markers=(movements??[]).filter(row=>row.classification!=='none'&&row.latitude!=null&&row.longitude!=null).map(row=>
            new mapboxgl.Marker({color:row.classification==='action_required'?MAP_COLORS.movementAction:MAP_COLORS.movementMonitor})
            .setLngLat([row.longitude!,row.latitude!])
            .setPopup(new mapboxgl.Popup({offset:20}).setText(`${row.building_name}: ${row.classification.replaceAll('_',' ')}. Tilt ${row.tilt_mm_per_m??'not measured'} mm/m; settlement ${row.differential_settlement_mm??'not measured'} mm. Recorded ${new Date(row.observed_at).toLocaleDateString()}.`))
            .addTo(map.current!));
        return()=>markers.forEach(marker=>marker.remove());
    },[isStyleLoaded,movements]);

    // 3. Sync Zone Data
    useEffect(() => {
        const m = map.current;
        if (!m || !isStyleLoaded) return;

        const source = m.getSource("risk-zones") as mapboxgl.GeoJSONSource;
        if (!source) return;

        const features = (zones || [])
            .filter(
                (z) =>
                    z.is_active !== false &&
                    z.geom &&
                    (z.geom.type === "Polygon" ||
                        z.geom.type === "MultiPolygon" ||
                        z.geom.type === "LineString" ||
                        z.geom.type === "MultiLineString"),
            )
            .map((z) => ({
                type: "Feature" as const,
                geometry: z.geom!,
                properties: {
                    color: z.zone_type === 'fault_line' ? MAP_COLORS.faultLine : (riskColors[z.risk_level] || MAP_COLORS.zoneUnknown),
                    name: z.name || z.zone_type.replaceAll('_', ' '),
                    zone_type: z.zone_type.replaceAll('_', ' '),
                    risk_level: (z.risk_level ?? '').replaceAll('_', ' '),
                },
            }));

        source.setData({
            type: "FeatureCollection",
            features: features as never,
        });
    }, [isStyleLoaded, zones]);

    // 4. Sync heatmap data from recorded hotspots.
    useEffect(() => {
        const m = map.current;
        if (!m || !isStyleLoaded) return;

        const source = m.getSource("risk-heat") as mapboxgl.GeoJSONSource | undefined;
        if (!source) return;

        const features = (hotspots ?? [])
            .filter(
                (hotspot) =>
                    typeof hotspot.latitude === "number" && typeof hotspot.longitude === "number",
            )
            .map((hotspot) => ({
                type: "Feature" as const,
                geometry: {
                    type: "Point" as const,
                    coordinates: [hotspot.longitude as number, hotspot.latitude as number],
                },
                properties: {
                    weight:
                        hotspot.severity === "critical"
                            ? 1
                            : hotspot.severity === "moderate"
                              ? 0.6
                              : 0.3,
                },
            }));

        source.setData({ type: "FeatureCollection", features } as never);
    }, [isStyleLoaded, hotspots]);

    // 5. Heatmap visibility toggle.
    useEffect(() => {
        const m = map.current;
        if (!m || !isStyleLoaded) return;
        if (m.getLayer("risk-heatmap")) {
            m.setLayoutProperty("risk-heatmap", "visibility", showHeatmap ? "visible" : "none");
        }
    }, [isStyleLoaded, showHeatmap]);

    // 6. Camera Focus — smoothly pan/zoom when initial data loads or selected project changes
    useEffect(() => {
        const m = map.current;
        if (!m || !isStyleLoaded) return;
        if (!projects || projects.length === 0) return;
        if (zones === undefined) return;

        const focusKey = projectId ?? "all";
        if (lastFocusedKeyRef.current === focusKey) return;

        const located = projects.filter(
            (item) => typeof item.latitude === "number" && typeof item.longitude === "number",
        );
        const targets = projectId
            ? located.filter((item) => item.id === projectId)
            : located;
        if (targets.length === 0) return;

        let center: [number, number] = [targets[0].longitude as number, targets[0].latitude as number];
        let targetZoom = projectId ? 14.2 : 13.6;

        // "All projects" with several sites: frame every located project.
        // cameraForBounds + animateJumpTo instead of fitBounds keeps the camera
        // off Mapbox's animated-zoom path (see animateJumpTo).
        if (!projectId && targets.length > 1) {
            const bounds = new mapboxgl.LngLatBounds();
            for (const item of targets) bounds.extend([item.longitude as number, item.latitude as number]);
            const camera = m.cameraForBounds(bounds, { padding: 48, maxZoom: 14 });
            if (camera?.center && camera.zoom != null) {
                const c = mapboxgl.LngLat.convert(camera.center);
                center = [c.lng, c.lat];
                targetZoom = camera.zoom;
            }
        }

        const timer = setTimeout(() => {
            // Mark focused only once the move runs, so a cancelled timer
            // (deps changed within 250 ms) retries on the next pass.
            lastFocusedKeyRef.current = focusKey;
            animateJumpTo(m, center, targetZoom, 800);
        }, 250);

        return () => clearTimeout(timer);
    }, [isStyleLoaded, projects, zones, projectId]);

    if (!process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN) {
        return (
            <div className="flex h-full w-full items-center justify-center bg-slate-50 text-xs font-semibold text-slate-500 border border-dashed border-slate-200 rounded-lg">
                Mapbox Access Token Required
            </div>
        );
    }

    const hasCoordinates = (projects ?? []).some(
        (p) => typeof p.latitude === 'number' && typeof p.longitude === 'number'
    )


    const zoneLevels = new Set((zones ?? []).filter((z) => z.is_active !== false && z.zone_type !== 'fault_line').map((z) => z.risk_level));
    const hasFaults = (zones ?? []).some((z) => z.is_active !== false && z.zone_type === 'fault_line');
    const hasMovement = (movements ?? []).some((row) => row.classification !== 'none' && row.latitude != null);
    const hasHotspots = (hotspots ?? []).some((h) => typeof h.latitude === 'number');
    const legendRows: { key: string; swatch: ReactNode; label: string }[] = [
        { key: 'pin', swatch: <span className="h-3 w-3 rounded-full" style={{ backgroundColor: MAP_COLORS.projectPin }} />, label: 'Project site' },
        ...(hasMovement ? [
            { key: 'mv-a', swatch: <span className="h-3 w-3 rounded-full" style={{ backgroundColor: MAP_COLORS.movementAction }} />, label: 'Movement: action required' },
            { key: 'mv-m', swatch: <span className="h-3 w-3 rounded-full" style={{ backgroundColor: MAP_COLORS.movementMonitor }} />, label: 'Movement: monitor' },
        ] : []),
        ...(hasFaults ? [{ key: 'fault', swatch: <span className="h-[3px] w-4" style={{ backgroundColor: MAP_COLORS.faultLine }} />, label: 'Fault line' }] : []),
        ...(zoneLevels.has('zone_a') ? [{ key: 'za', swatch: <span className="h-3 w-4 border" style={{ backgroundColor: `${MAP_COLORS.zoneHigh}59`, borderColor: MAP_COLORS.zoneHigh }} />, label: 'High-risk zone' }] : []),
        ...(zoneLevels.has('zone_b') ? [{ key: 'zb', swatch: <span className="h-3 w-4 border" style={{ backgroundColor: `${MAP_COLORS.zoneModerate}59`, borderColor: MAP_COLORS.zoneModerate }} />, label: 'Moderate-risk zone' }] : []),
        ...(zoneLevels.has('zone_c') ? [{ key: 'zc', swatch: <span className="h-3 w-4 border" style={{ backgroundColor: `${MAP_COLORS.zoneLow}59`, borderColor: '#A16207' }} />, label: 'Low-risk zone' }] : []),
        ...(showHeatmap && hasHotspots ? [{ key: 'heat', swatch: <span className="h-2 w-8" style={{ backgroundImage: HEATMAP_CSS_GRADIENT }} />, label: 'Hotspot density, low to high' }] : []),
    ];

    return (
        <div className="relative h-full w-full min-h-[300px]" role="region" aria-label="Map of project sites and mapped hazards. The site list beside it offers the same shortcuts.">
            <div ref={mapContainer} className="h-full w-full" />
            <button
                type="button"
                onClick={() => setShowHeatmap((current) => !current)}
                aria-pressed={showHeatmap}
                className={`absolute top-3 left-3 z-10 inline-flex items-center gap-2 rounded-md border px-3 text-sm font-semibold transition-colors min-h-10 ${
                    showHeatmap
                        ? "bg-slate-900 text-white border-slate-900 hover:bg-slate-800"
                        : "bg-white text-slate-900 border-slate-400 hover:bg-slate-50"
                }`}
            >
                <Flame className="w-4 h-4" aria-hidden="true" />
                <span>Hotspot heatmap</span>
                <span className={`rounded-sm px-1.5 text-xs ${showHeatmap ? "bg-white text-slate-900" : "bg-slate-200 text-slate-800"}`}>
                    {showHeatmap ? "On" : "Off"}
                </span>
            </button>
            {showHeatmap && !hasHotspots && hotspots !== undefined && (
                <p className="pointer-events-none absolute top-16 left-3 z-10 max-w-[240px] rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-700">
                    No hotspots with map coordinates yet, so the heatmap is empty.
                </p>
            )}
            {projects !== undefined && !hasCoordinates && (
                <p className="pointer-events-none absolute bottom-3 left-3 right-3 sm:right-auto rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-700">
                    No project coordinates yet, so this is the default regional view.
                </p>
            )}

            <div className="absolute bottom-8 right-2.5 z-10 max-w-[220px] rounded-md border border-slate-300 bg-white p-2.5 text-xs text-slate-800">
                <p className="font-semibold text-slate-900">Legend</p>
                <ul className="mt-1.5 space-y-1">
                    {legendRows.map((row) => (
                        <li key={row.key} className="flex items-center gap-2">
                            <span className="flex w-8 shrink-0 items-center justify-center" aria-hidden="true">{row.swatch}</span>
                            {row.label}
                        </li>
                    ))}
                </ul>
            </div>
        </div>
    );
}
