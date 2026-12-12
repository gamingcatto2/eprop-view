"use client";

import { useEffect, useRef, useState } from "react";
import mapboxgl from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import { Flame } from "lucide-react";
import { useGeospatialZones, useProjects, useRiskHotspots, useSettlementOverview } from "@/app/lib/queries";

const riskColors: Record<string, string> = {
    zone_a: "#ef4444", // Red
    zone_b: "#fbbf24", // Amber
    zone_c: "#10b981", // Emerald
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
                                <div style="font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;">${escapeHtml(String(props.zone_type ?? "Hazard zone"))}</div>
                                <div style="font-size:13px;font-weight:700;color:#0f172a;margin-top:2px;">${escapeHtml(String(props.name ?? "Mapped hazard zone"))}</div>
                                ${props.risk_level ? `<div style="font-size:11px;color:#475569;margin-top:2px;">Risk tier: ${escapeHtml(String(props.risk_level))}</div>` : ""}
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
                            0, "rgba(16,185,129,0)",
                            0.25, "rgba(16,185,129,0.5)",
                            0.5, "rgba(251,191,36,0.7)",
                            0.75, "rgba(239,68,68,0.8)",
                            1, "rgba(127,29,29,0.9)",
                        ],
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
                    ? `<div style="font-size:11px;color:#475569;margin-top:2px;">${escapeHtml(p.location)}</div>`
                    : '';
                const marker = new mapboxgl.Marker({ color: "#346BDA" })
                    .setLngLat([p.longitude, p.latitude])
                    .setPopup(
                        new mapboxgl.Popup({ offset: 25, maxWidth: "260px" }).setHTML(`
            <div style="padding:4px 2px;font-family:system-ui,sans-serif;">
              <div style="font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:0.04em;">${statusLabel} project</div>
              <div style="font-size:14px;font-weight:700;color:#0f172a;margin-top:2px;">${escapeHtml(p.name)}</div>
              ${locationLine}
              <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:10px;padding-top:8px;border-top:1px solid #e2e8f0;">
                <a href="/environmental?project=${encodeURIComponent(p.id)}" style="font-size:11px;font-weight:600;color:#ffffff;background:#346BDA;padding:4px 8px;border-radius:6px;text-decoration:none;">Hazard map</a>
                <a href="/reports?project=${encodeURIComponent(p.id)}" style="font-size:11px;font-weight:600;color:#1e293b;background:#f1f5f9;padding:4px 8px;border-radius:6px;text-decoration:none;">Reports</a>
                <a href="/projects?project=${encodeURIComponent(p.id)}" style="font-size:11px;font-weight:600;color:#346BDA;padding:4px 4px;text-decoration:none;">Details &rarr;</a>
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
            new mapboxgl.Marker({color:row.classification==='action_required'?'#b91c1c':'#b45309'})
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
                    color: z.zone_type === 'fault_line' ? '#dc2626' : (riskColors[z.risk_level] || "#94a3b8"),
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

    return (
        <div className="flex flex-col h-full w-full">
            <div className="relative flex-1 min-h-[340px] w-full">
                <div ref={mapContainer} className="h-full w-full" />
                <button
                    type="button"
                    onClick={() => setShowHeatmap((current) => !current)}
                    aria-pressed={showHeatmap}
                    className={`absolute top-3 left-3 z-10 inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold shadow-sm transition-all min-h-[40px] ${
                        showHeatmap
                            ? "bg-primary text-white border-primary hover:bg-primary/90"
                            : "bg-white text-slate-800 border-slate-300 hover:bg-slate-50"
                    }`}
                >
                    <Flame className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Risk heatmap: {showHeatmap ? "ON" : "OFF"}</span>
                </button>
                {showHeatmap && (hotspots ?? []).length === 0 && (
                    <div className="pointer-events-none absolute top-14 left-3 z-10 rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-[11px] font-medium text-slate-600 max-w-[240px] shadow-sm">
                        No geolocated hotspots yet — the heatmap overlay activates as hotspots are recorded.
                    </div>
                )}
                {projects !== undefined && !hasCoordinates && (
                    <div className="pointer-events-none absolute bottom-3 left-3 right-3 sm:right-auto rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-xs font-medium text-slate-700 shadow-sm">
                        No project coordinates yet — showing the default regional view.
                    </div>
                )}
            </div>

            {/* Map Legend Bar */}
            <div className="border-t border-slate-200 bg-slate-50/80 px-4 py-2.5 flex flex-wrap items-center gap-x-5 gap-y-2 text-[11px] text-slate-600">
                <span className="font-semibold text-slate-800">Map legend:</span>
                <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#346BDA] inline-block" />
                    Project site (click pin for shortcuts)
                </span>
                <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#b91c1c] inline-block" />
                    Movement: action required
                </span>
                <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#b45309] inline-block" />
                    Movement: monitor
                </span>
                <span className="inline-flex items-center gap-1.5">
                    <span className="w-4 h-[3px] rounded-full bg-[#dc2626] inline-block" />
                    Fault line
                </span>
                <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-2.5 rounded-sm bg-red-500/40 border border-red-600 inline-block" />
                    High-risk zone
                </span>
                <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-2.5 rounded-sm bg-amber-400/40 border border-amber-500 inline-block" />
                    Moderate-risk zone
                </span>
                <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-2.5 rounded-sm bg-emerald-500/40 border border-emerald-600 inline-block" />
                    Low-risk zone
                </span>
                <span className="inline-flex items-center gap-1.5">
                    <span className="w-10 h-2 rounded-full bg-gradient-to-r from-emerald-400 via-amber-400 to-red-700 inline-block" />
                    Heatmap density (Low &rarr; Critical)
                </span>
            </div>
        </div>
    );
}
