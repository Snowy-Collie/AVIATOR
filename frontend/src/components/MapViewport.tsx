import React, { Component, ErrorInfo, ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { MapboxOverlay } from '@deck.gl/mapbox';
import { PolygonLayer, PathLayer, ScatterplotLayer, LineLayer, TextLayer } from '@deck.gl/layers';
import {
  Globe,
  PlaneTakeoff,
  PlaneLanding,
  Layers,
  Compass,
  CloudLightning,
  RefreshCw,
} from 'lucide-react';
import {
  BenchmarkNH990Response,
  CameraViewState,
  ParsedNotam,
} from '../types/aviation';
import {
  AVIATION_GRATICULE_GEOJSON,
  JAPAN_LAND_GEOJSON,
  OFFLINE_DARK_AVIATION_STYLE,
} from '../data/offlineJapanBasemap';

interface MapViewportProps {
  benchmarkData: BenchmarkNH990Response;
  showFilteredNoise: boolean;
  is3DView: boolean;
  onToggle3DView: () => void;
  selectedNotam: ParsedNotam | null;
  onSelectNotam: (notam: ParsedNotam) => void;
  viewState: CameraViewState;
  onChangeViewState: (vs: CameraViewState) => void;
}

const DARK_BASEMAP_STYLE = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';
const ALT_EXAGGERATION_REGIONAL = 3.2;

function detectWebGLSupport(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false }) ||
      canvas.getContext('webgl', { failIfMajorPerformanceCaveat: false }) ||
      canvas.getContext('experimental-webgl');
    return Boolean(gl);
  } catch {
    return false;
  }
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

class MapErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, errorMessage: error?.message || 'WebGL Viewport Error' };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('MapViewport ErrorBoundary caught error:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center w-full h-full min-h-[400px] bg-[#09090b] text-zinc-200 p-6 text-center">
          <div className="apple-glass rounded-2xl p-6 max-w-md space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-[#FF9F0A]">
              3D GIS Viewport Recovery
            </div>
            <p className="text-xs text-zinc-400">
              The WebGL map surface encountered a rendering exception ({this.state.errorMessage}).
            </p>
            <button
              onClick={() => this.setState({ hasError: false, errorMessage: '' })}
              className="apple-press inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0A84FF] text-white text-xs font-semibold"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Re-initialize 3D Viewport</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

interface HoverInfoState {
  x: number;
  y: number;
  title: string;
  subtitle: string;
  badge?: string;
}

/**
 * Built-in Interactive 2D Mercator SVG Avionics Chart Fallback.
 * Activates automatically if WebGL is unavailable or encounters a GPU/driver context failure in Electron,
 * ensuring the EFB map can never turn white or blank.
 */
const Fallback2DAvionicsChart: React.FC<{
  benchmarkData: BenchmarkNH990Response;
  showFilteredNoise: boolean;
  showWeatherHazards: boolean;
  showCorridorBuffer: boolean;
  selectedNotam: ParsedNotam | null;
  onSelectNotam: (notam: ParsedNotam) => void;
  viewState: CameraViewState;
  onChangeViewState: (vs: CameraViewState) => void;
  onHover: (info: HoverInfoState | null) => void;
  reason: string;
  onRetryWebGL: () => void;
}> = ({
  benchmarkData,
  showFilteredNoise,
  showWeatherHazards,
  showCorridorBuffer,
  selectedNotam,
  onSelectNotam,
  viewState,
  onChangeViewState,
  onHover,
  reason,
  onRetryWebGL,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ width: number; height: number }>({ width: 960, height: 600 });
  const dragRef = useRef<{ startX: number; startY: number; startLon: number; startLat: number } | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize({ width: rect.width, height: rect.height });
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const mercatorY = (lat: number) => {
    const clamped = Math.max(-85, Math.min(85, lat));
    const rad = (clamped * Math.PI) / 180;
    return Math.log(Math.tan(Math.PI / 4 + rad / 2));
  };

  const centerX = ((viewState.longitude + 180) / 360) * 512 * Math.pow(2, viewState.zoom);
  const centerY = (0.5 - mercatorY(viewState.latitude) / (2 * Math.PI)) * 512 * Math.pow(2, viewState.zoom);

  const project = (lon: number, lat: number): [number, number] => {
    const worldSize = 512 * Math.pow(2, viewState.zoom);
    const wx = ((lon + 180) / 360) * worldSize;
    const wy = (0.5 - mercatorY(lat) / (2 * Math.PI)) * worldSize;
    return [wx - centerX + size.width / 2, wy - centerY + size.height / 2];
  };

  const ringToSvgPoints = (ring: number[][]): string => {
    if (!Array.isArray(ring)) return '';
    return ring
      .filter((pt) => Array.isArray(pt) && pt.length >= 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1]))
      .map((pt) => {
        const [x, y] = project(pt[0], pt[1]);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startLon: viewState.longitude,
      startLat: viewState.latitude,
    };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    const degPerPxLon = 360 / (512 * Math.pow(2, viewState.zoom));
    const cosLat = Math.max(0.2, Math.cos((dragRef.current.startLat * Math.PI) / 180));
    onChangeViewState({
      ...viewState,
      longitude: dragRef.current.startLon - dx * degPerPxLon,
      latitude: Math.max(-80, Math.min(80, dragRef.current.startLat + dy * degPerPxLon * cosLat)),
      transitionDuration: 0,
    });
  };

  const handleMouseUp = () => {
    dragRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent) => {
    const delta = e.deltaY > 0 ? -0.45 : 0.45;
    const nextZoom = Math.max(3, Math.min(16, viewState.zoom + delta));
    onChangeViewState({
      ...viewState,
      zoom: nextZoom,
      transitionDuration: 0,
    });
  };

  const wps = Array.isArray(benchmarkData.trajectory_4d) ? benchmarkData.trajectory_4d : [];
  const rawWxFeatures = benchmarkData.weather_analysis?.hazards_geojson?.features || [];
  const corridorFeatures = benchmarkData.corridor_geojson_3d?.features || [];
  const activeNotams = useMemo(() => {
    const base = Array.isArray(benchmarkData.kept_notams) ? [...benchmarkData.kept_notams] : [];
    if (selectedNotam && !base.some((n) => n.notam_id === selectedNotam.notam_id)) {
      base.push(selectedNotam);
    }
    return base;
  }, [benchmarkData.kept_notams, selectedNotam]);

  const runwayPolys = useMemo(() => {
    const items: any[] = [];
    const airportsGis = benchmarkData.airport_runways_gis || {};
    Object.values(airportsGis).forEach((ap: any) => {
      Object.values(ap?.runways || {}).forEach((rwy: any) => {
        if (!Array.isArray(rwy?.geojson_polygon?.coordinates?.[0])) return;
        let status: 'CLOSED' | 'DOWNGRADED' | 'PLANNED_ACTIVE' | 'NORMAL' = 'NORMAL';
        if (ap.icao === 'RJBB' && rwy.runway_pair_id === '06L/24R') status = 'CLOSED';
        else if (ap.icao === 'RJBB' && rwy.runway_pair_id === '06R/24L') status = 'PLANNED_ACTIVE';
        else if (ap.icao === 'RJTT' && rwy.runway_pair_id === '16L/34R') status = 'DOWNGRADED';
        else if (ap.icao === 'RJSN' && rwy.runway_pair_id === '10/28') status = 'DOWNGRADED';
        items.push({ ...rwy, airport_icao: ap.icao, status });
      });
    });
    return items;
  }, [benchmarkData.airport_runways_gis]);

  return (
    <div
      ref={containerRef}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      onWheel={handleWheel}
      className="relative w-full h-full min-h-[400px] bg-[#09090b] cursor-grab active:cursor-grabbing overflow-hidden"
    >
      <svg width={size.width} height={size.height} className="block w-full h-full">
        <rect width={size.width} height={size.height} fill="#09090b" />

        {/* 2-Degree Aviation Graticule */}
        {AVIATION_GRATICULE_GEOJSON.features.map((f, idx) => {
          const pts = ringToSvgPoints(f.geometry.coordinates);
          return (
            <polyline
              key={`grat-${idx}`}
              points={pts}
              fill="none"
              stroke="rgba(100, 210, 255, 0.08)"
              strokeWidth={1}
            />
          );
        })}

        {/* Japan & East Asia Offline Landmasses */}
        {JAPAN_LAND_GEOJSON.features.map((f, idx) => (
          <polygon
            key={`land-${idx}`}
            points={ringToSvgPoints(f.geometry.coordinates[0])}
            fill="#161922"
            stroke="#2e374d"
            strokeWidth={1.2}
          />
        ))}

        {/* Weather SIGMET Hazards */}
        {showWeatherHazards &&
          rawWxFeatures.map((f: any, idx: number) => {
            if (f?.geometry?.type === 'Polygon' && Array.isArray(f?.geometry?.coordinates?.[0])) {
              const isTc = f.properties?.hazard_type?.includes('TROPICAL_CYCLONE');
              return (
                <polygon
                  key={`wx-poly-${idx}`}
                  points={ringToSvgPoints(f.geometry.coordinates[0])}
                  fill={isTc ? 'rgba(255,69,58,0.16)' : 'rgba(255,159,10,0.22)'}
                  stroke={isTc ? 'rgba(255,69,58,0.8)' : 'rgba(255,159,10,0.85)'}
                  strokeWidth={1.6}
                  onMouseMove={(e) =>
                    onHover({
                      x: e.clientX,
                      y: e.clientY,
                      title: f.properties?.name || 'Weather SIGMET',
                      subtitle: f.properties?.raw_text || '',
                      badge: f.properties?.hazard_type,
                    })
                  }
                  onMouseLeave={() => onHover(null)}
                />
              );
            }
            if (f?.geometry?.type === 'LineString' && Array.isArray(f?.geometry?.coordinates)) {
              return (
                <polyline
                  key={`wx-line-${idx}`}
                  points={ringToSvgPoints(f.geometry.coordinates)}
                  fill="none"
                  stroke="rgba(255,69,58,0.85)"
                  strokeWidth={2.5}
                  strokeDasharray="6 4"
                />
              );
            }
            return null;
          })}

        {/* Filtered Noise NOTAMs (when toggled) */}
        {showFilteredNoise &&
          Array.isArray(benchmarkData.filtered_notams) &&
          benchmarkData.filtered_notams.map((n) => {
            const ring = n?.geometry_3d?.geojson?.coordinates?.[0];
            if (n?.geometry_3d?.geojson?.type !== 'Polygon' || !Array.isArray(ring)) return null;
            return (
              <polygon
                key={`noise-${n.notam_id}`}
                points={ringToSvgPoints(ring)}
                fill="rgba(161,161,170,0.16)"
                stroke="rgba(191,90,242,0.55)"
                strokeWidth={1}
                className="cursor-pointer"
                onClick={() => onSelectNotam(n)}
              />
            );
          })}

        {/* ±20 NM Safety Corridor Buffer */}
        {showCorridorBuffer &&
          corridorFeatures.map((f: any, idx: number) => {
            const ring = f?.geometry?.coordinates?.[0];
            if (!Array.isArray(ring)) return null;
            return (
              <polygon
                key={`corr-${idx}`}
                points={ringToSvgPoints(ring)}
                fill="rgba(10,132,255,0.10)"
                stroke="rgba(100,210,255,0.38)"
                strokeWidth={1}
              />
            );
          })}

        {/* Active Relevant NOTAM Threat Polygons */}
        {activeNotams.map((n) => {
          const ring = n?.geometry_3d?.geojson?.coordinates?.[0];
          if (n?.geometry_3d?.geojson?.type !== 'Polygon' || !Array.isArray(ring)) return null;
          const isSel = selectedNotam?.notam_id === n.notam_id;
          const lvl = n.filter_result?.threat_level;
          const fill =
            lvl === 'CRITICAL'
              ? isSel
                ? 'rgba(255,69,58,0.68)'
                : 'rgba(255,69,58,0.36)'
              : lvl === 'WARNING'
              ? isSel
                ? 'rgba(255,159,10,0.65)'
                : 'rgba(255,159,10,0.34)'
              : 'rgba(10,132,255,0.32)';
          const stroke = isSel
            ? '#ffffff'
            : lvl === 'CRITICAL'
            ? '#ff786e'
            : lvl === 'WARNING'
            ? '#ffd60a'
            : '#64d2ff';
          return (
            <polygon
              key={`notam-${n.notam_id}`}
              points={ringToSvgPoints(ring)}
              fill={fill}
              stroke={stroke}
              strokeWidth={isSel ? 2.5 : 1.5}
              className="cursor-pointer"
              onClick={() => onSelectNotam(n)}
              onMouseMove={(e) =>
                onHover({
                  x: e.clientX,
                  y: e.clientY,
                  title: `${n.notam_id} [${n.location_icao}] — ${lvl}`,
                  subtitle: n.plain_english_translation,
                  badge: n.category,
                })
              }
              onMouseLeave={() => onHover(null)}
            />
          );
        })}

        {/* High-Detail Airport Runways */}
        {runwayPolys.map((rwy, idx) => (
          <polygon
            key={`rwy-${idx}`}
            points={ringToSvgPoints(rwy.geojson_polygon.coordinates[0])}
            fill={
              rwy.status === 'CLOSED'
                ? '#ff453a'
                : rwy.status === 'DOWNGRADED'
                ? '#ff9f0a'
                : rwy.status === 'PLANNED_ACTIVE'
                ? '#30d158'
                : '#71717a'
            }
            stroke="#ffffff"
            strokeWidth={1.2}
          />
        ))}

        {/* Flight Route Trajectory Line */}
        {wps.length > 1 && (
          <polyline
            points={wps.map((w) => project(w.lon, w.lat).map((v) => v.toFixed(1)).join(',')).join(' ')}
            fill="none"
            stroke="#64D2FF"
            strokeWidth={3}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {/* Waypoint Nodes & Labels */}
        {wps.map((w) => {
          const [x, y] = project(w.lon, w.lat);
          const isMajor = ['RJBB', 'UPMIN', 'DOPDA', 'KEC', 'TOC', 'MENUR', 'TOD', 'AKSEL', 'WALLY', 'RJTT'].includes(
            w.ident
          );
          const fill =
            w.ident === 'RJBB' || w.ident === 'RJTT'
              ? '#30D158'
              : w.ident === 'TOC' || w.ident === 'TOD'
              ? '#FF9F0A'
              : '#0A84FF';
          return (
            <g key={`wp-${w.sequence}-${w.ident}`}>
              <circle
                cx={x}
                cy={y}
                r={isMajor ? 5 : 3.5}
                fill={fill}
                stroke="#09090b"
                strokeWidth={1.5}
                onMouseMove={(e) =>
                  onHover({
                    x: e.clientX,
                    y: e.clientY,
                    title: `${w.sequence}. ${w.ident} (${w.airway_or_procedure})`,
                    subtitle: `Alt: ${w.altitude_ft.toLocaleString()} ft (FL${w.flight_level}) | ETO: ${w.eto_utc.slice(
                      11,
                      16
                    )}Z`,
                    badge: w.phase,
                  })
                }
                onMouseLeave={() => onHover(null)}
              />
              {isMajor && (
                <text
                  x={x + 7}
                  y={y - 6}
                  fill="#f4f4f5"
                  fontSize="10.5"
                  fontFamily='"SF Mono", "JetBrains Mono", monospace'
                  fontWeight={600}
                >
                  {w.ident === 'TOC' || w.ident === 'TOD' ? `${w.ident} (FL${w.flight_level})` : w.ident}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {/* Subtle 2D Fallback Mode Indicator & Retry Button */}
      <div className="absolute bottom-4 left-4 apple-pill-hud rounded-full px-3 py-1.5 text-[11px] flex items-center gap-2.5 z-10">
        <span className="w-2 h-2 rounded-full bg-[#FF9F0A]" />
        <span className="text-zinc-300" title={reason}>
          2D Avionics Chart (WebGL Fallback)
        </span>
        <button
          onClick={onRetryWebGL}
          className="apple-press inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#0A84FF]/25 hover:bg-[#0A84FF]/40 text-[#64D2FF] text-[10px] font-semibold"
        >
          <RefreshCw className="w-2.5 h-2.5" />
          <span>Retry 3D</span>
        </button>
      </div>
    </div>
  );
};

const MapViewportInner: React.FC<MapViewportProps> = ({
  benchmarkData,
  showFilteredNoise,
  is3DView,
  onToggle3DView,
  selectedNotam,
  onSelectNotam,
  viewState,
  onChangeViewState,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const deckOverlayRef = useRef<MapboxOverlay | null>(null);

  const [showWeatherHazards, setShowWeatherHazards] = useState<boolean>(true);
  const [showCorridorBuffer, setShowCorridorBuffer] = useState<boolean>(true);
  const [basemapMode, setBasemapMode] = useState<'OFFLINE_CHART' | 'CARTO_DARK'>('OFFLINE_CHART');
  const [webglFallbackReason, setWebglFallbackReason] = useState<string | null>(() =>
    detectWebGLSupport() ? null : 'WebGL context not supported by host GPU driver'
  );
  const [retryNonce, setRetryNonce] = useState<number>(0);
  const [hoverInfo, setHoverInfo] = useState<HoverInfoState | null>(null);

  useEffect(() => {
    if (webglFallbackReason || !mapContainerRef.current || mapRef.current) return;

    let isDisposed = false;
    let usingRemoteStyle = false;
    let remoteErrorCount = 0;
    const abortController = new AbortController();

    let map: maplibregl.Map | null = null;
    let overlay: MapboxOverlay | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let canvasEl: HTMLCanvasElement | null = null;

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      if (!isDisposed) {
        setWebglFallbackReason('WebGL rendering context lost on GPU driver');
      }
    };

    try {
      // 1. Always initialize immediately with our 100%-offline dark aviation basemap so the map renders
      //    in <50ms with zero external network dependencies and can never stall on a white/blank screen.
      map = new maplibregl.Map({
        container: mapContainerRef.current,
        style: OFFLINE_DARK_AVIATION_STYLE,
        center: [viewState.longitude, viewState.latitude],
        zoom: viewState.zoom,
        pitch: is3DView ? viewState.pitch : 0,
        bearing: is3DView ? viewState.bearing : 0,
        maxPitch: 75,
        antialias: true,
        failIfMajorPerformanceCaveat: false,
        attributionControl: false,
      } as any);

      canvasEl = map.getCanvas();
      canvasEl?.addEventListener('webglcontextlost', handleContextLost, false);

      // Revert seamlessly to embedded offline chart if remote CartoDB tiles fail after upgrade
      map.on('error', (e: any) => {
        if (isDisposed || !map) return;
        const msg = String(e?.error?.message || e?.message || '');
        if (msg.toLowerCase().includes('webgl')) {
          setWebglFallbackReason(msg);
          return;
        }
        if (usingRemoteStyle) {
          remoteErrorCount += 1;
          if (remoteErrorCount >= 2) {
            usingRemoteStyle = false;
            setBasemapMode('OFFLINE_CHART');
            try {
              map.setStyle(OFFLINE_DARK_AVIATION_STYLE);
            } catch {
              // ignore
            }
          }
        }
      });

      // 2. Attach Deck.gl overlay explicitly pinned to WebGL (avoids unstable WebGPU probing in Electron 33)
      overlay = new MapboxOverlay({
        interleaved: false,
        layers: [],
        deviceProps: { type: 'webgl' },
        onError: (err: Error) => {
          console.error('Deck.gl overlay error:', err);
          if (!isDisposed && err?.message?.toLowerCase().includes('webgl')) {
            setWebglFallbackReason(err.message);
          }
        },
      } as any);

      map.addControl(overlay as unknown as maplibregl.IControl);
      map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');

      mapRef.current = map;
      deckOverlayRef.current = overlay;

      // 3. Continuously keep MapLibre canvas sized to container (fixes 0x0 Electron mount/resize blank canvas)
      resizeObserver = new ResizeObserver(() => {
        try {
          map?.resize();
        } catch {
          // ignore
        }
      });
      resizeObserver.observe(mapContainerRef.current);

      const resizeTimer = setTimeout(() => {
        try {
          map?.resize();
        } catch {
          // ignore
        }
      }, 150);

      // 4. Probe remote CartoDB Dark Matter style in background with a strict 6s timeout.
      //    Only upgrade if fetched cleanly; otherwise stay on the crisp embedded offline Japan chart.
      const fetchTimeout = setTimeout(() => abortController.abort(), 6000);
      fetch(DARK_BASEMAP_STYLE, { signal: abortController.signal })
        .then((resp) => {
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          return resp.json();
        })
        .then((remoteStyleJson) => {
          clearTimeout(fetchTimeout);
          if (
            isDisposed ||
            !map ||
            !remoteStyleJson ||
            remoteStyleJson.version !== 8 ||
            !Array.isArray(remoteStyleJson.layers)
          ) {
            return;
          }
          usingRemoteStyle = true;
          remoteErrorCount = 0;
          map.setStyle(DARK_BASEMAP_STYLE);
          setBasemapMode('CARTO_DARK');
          map.once('styledata', () => {
            try {
              map?.resize();
            } catch {
              // ignore
            }
          });
        })
        .catch(() => {
          clearTimeout(fetchTimeout);
          // Stay cleanly on OFFLINE_DARK_AVIATION_STYLE without any error or blank canvas
        });

      return () => {
        isDisposed = true;
        clearTimeout(resizeTimer);
        clearTimeout(fetchTimeout);
        abortController.abort();
        resizeObserver?.disconnect();
        canvasEl?.removeEventListener('webglcontextlost', handleContextLost, false);
        try {
          map?.remove();
        } catch {
          // ignore
        }
        mapRef.current = null;
        deckOverlayRef.current = null;
      };
    } catch (err: any) {
      console.error('MapLibre / Deck.gl initialization failed, switching to 2D Avionics fallback:', err);
      setWebglFallbackReason(err?.message || 'Failed to initialize WebGL 3D map');
      return () => {
        isDisposed = true;
        abortController.abort();
      };
    }
  }, [webglFallbackReason, retryNonce]);

  useEffect(() => {
    if (!mapRef.current || webglFallbackReason) return;
    try {
      mapRef.current.flyTo({
        center: [viewState.longitude, viewState.latitude],
        zoom: viewState.zoom,
        pitch: is3DView ? viewState.pitch : 0,
        bearing: is3DView ? viewState.bearing : 0,
        duration: viewState.transitionDuration ?? 1100,
        essential: true,
      });
    } catch {
      // ignore
    }
  }, [viewState, is3DView, webglFallbackReason]);

  useEffect(() => {
    if (!deckOverlayRef.current || !benchmarkData || webglFallbackReason) return;

    const layers: any[] = [];
    const zScale = is3DView ? ALT_EXAGGERATION_REGIONAL : 0.01;

    // 1. Weather Hazards Layer (Tropical Cyclone DUJUAN & Mt. Sakurajima Volcanic Ash)
    const rawWxFeatures = benchmarkData.weather_analysis?.hazards_geojson?.features;
    if (showWeatherHazards && Array.isArray(rawWxFeatures)) {
      const wxPolys = rawWxFeatures.filter(
        (f: any) => f?.geometry?.type === 'Polygon' && Array.isArray(f?.geometry?.coordinates?.[0])
      );
      const wxLines = rawWxFeatures.filter(
        (f: any) => f?.geometry?.type === 'LineString' && Array.isArray(f?.geometry?.coordinates)
      );

      layers.push(
        new PolygonLayer({
          id: 'weather-hazard-polygons',
          data: wxPolys,
          pickable: true,
          stroked: true,
          filled: true,
          extruded: is3DView,
          wireframe: is3DView,
          getPolygon: (d: any) => d.geometry.coordinates[0] || [],
          getElevation: (d: any) => (d.properties?.upper_ft_amsl || 25000) * 0.3048 * (is3DView ? 1.5 : 0),
          getFillColor: (d: any) =>
            d.properties?.hazard_type?.includes('TROPICAL_CYCLONE')
              ? [255, 69, 58, 36]
              : [255, 159, 10, 50],
          getLineColor: (d: any) =>
            d.properties?.hazard_type?.includes('TROPICAL_CYCLONE')
              ? [255, 69, 58, 190]
              : [255, 159, 10, 210],
          getLineWidth: 2,
          lineWidthMinPixels: 1.8,
          onHover: (info: any) => {
            if (info.object) {
              setHoverInfo({
                x: info.x,
                y: info.y,
                title: info.object.properties?.name || 'Weather SIGMET',
                subtitle: info.object.properties?.raw_text || '',
                badge: info.object.properties?.hazard_type,
              });
            } else {
              setHoverInfo(null);
            }
          },
        }),
        new PathLayer({
          id: 'weather-tc-track',
          data: wxLines,
          getPath: (d: any) => d.geometry.coordinates || [],
          getColor: [255, 69, 58, 220],
          getWidth: 4,
          widthMinPixels: 3,
        })
      );
    }

    // 2. 430 Filtered-Out Noise NOTAMs Layer
    if (showFilteredNoise && Array.isArray(benchmarkData.filtered_notams)) {
      const noisePolys = benchmarkData.filtered_notams.filter(
        (n) =>
          n?.geometry_3d?.geojson?.type === 'Polygon' &&
          Array.isArray(n?.geometry_3d?.geojson?.coordinates?.[0])
      );
      layers.push(
        new PolygonLayer({
          id: 'filtered-noise-notams-layer',
          data: noisePolys,
          pickable: true,
          stroked: true,
          filled: true,
          extruded: is3DView,
          getPolygon: (d: ParsedNotam) => d.geometry_3d?.geojson?.coordinates?.[0] || [],
          getElevation: (d: ParsedNotam) =>
            Math.min(d.geometry_3d?.upper_ft_amsl || 3000, 25000) * 0.3048 * (is3DView ? 0.8 : 0),
          getFillColor: [161, 161, 170, 42],
          getLineColor: [191, 90, 242, 155],
          getLineWidth: 1,
          lineWidthMinPixels: 1.3,
          onClick: (info: any) => {
            if (info.object) onSelectNotam(info.object);
          },
          onHover: (info: any) => {
            if (info.object) {
              const n: ParsedNotam = info.object;
              setHoverInfo({
                x: info.x,
                y: info.y,
                title: `${n.notam_id} (${n.location_icao}) — FILTERED NOISE`,
                subtitle: n.filter_result?.filter_decision_summary || '',
                badge: n.filter_result?.filter_reason,
              });
            } else {
              setHoverInfo(null);
            }
          },
        })
      );
    }

    // 3. 3D Flight Route Safety Corridor Buffer
    const corridorFeatures = benchmarkData.corridor_geojson_3d?.features;
    if (showCorridorBuffer && Array.isArray(corridorFeatures)) {
      layers.push(
        new PolygonLayer({
          id: 'route-corridor-segments-3d',
          data: corridorFeatures.filter((f: any) => Array.isArray(f?.geometry?.coordinates?.[0])),
          pickable: false,
          stroked: true,
          filled: true,
          extruded: false,
          getPolygon: (d: any) => d.geometry.coordinates[0] || [],
          getFillColor: [10, 132, 255, 22],
          getLineColor: [100, 210, 255, 90],
          getLineWidth: 1,
          lineWidthMinPixels: 1,
        })
      );
    }

    // 4. Active Relevant NOTAMs (37 Kept Threats)
    const activeVisualNotams = Array.isArray(benchmarkData.kept_notams)
      ? [...benchmarkData.kept_notams]
      : [];
    if (
      selectedNotam &&
      !activeVisualNotams.some((n) => n.notam_id === selectedNotam.notam_id)
    ) {
      activeVisualNotams.push(selectedNotam);
    }

    const relevantPolys = activeVisualNotams.filter(
      (n) =>
        n?.geometry_3d?.geojson?.type === 'Polygon' &&
        Array.isArray(n?.geometry_3d?.geojson?.coordinates?.[0])
    );

    layers.push(
      new PolygonLayer({
        id: 'active-threat-notams-layer',
        data: relevantPolys,
        pickable: true,
        stroked: true,
        filled: true,
        extruded: is3DView,
        wireframe: is3DView,
        getPolygon: (d: ParsedNotam) => d.geometry_3d?.geojson?.coordinates?.[0] || [],
        getElevation: (d: ParsedNotam) => {
          const up = Math.min(d.geometry_3d?.upper_ft_amsl || 2000, 38000);
          return Math.max(up, 600) * 0.3048 * zScale;
        },
        getFillColor: (d: ParsedNotam) => {
          const isSel = selectedNotam?.notam_id === d.notam_id;
          const alpha = isSel ? 185 : 105;
          if (d.filter_result?.threat_level === 'CRITICAL') return [255, 69, 58, alpha];
          if (d.filter_result?.threat_level === 'WARNING') return [255, 159, 10, alpha];
          if (d.filter_result?.threat_level === 'INFO') return [10, 132, 255, alpha];
          return [191, 90, 242, alpha];
        },
        getLineColor: (d: ParsedNotam) => {
          if (selectedNotam?.notam_id === d.notam_id) return [255, 255, 255, 255];
          if (d.filter_result?.threat_level === 'CRITICAL') return [255, 120, 110, 255];
          if (d.filter_result?.threat_level === 'WARNING') return [255, 214, 10, 240];
          return [100, 210, 255, 220];
        },
        getLineWidth: (d: ParsedNotam) => (selectedNotam?.notam_id === d.notam_id ? 4 : 2),
        lineWidthMinPixels: 2,
        onClick: (info: any) => {
          if (info.object) onSelectNotam(info.object);
        },
        onHover: (info: any) => {
          if (info.object) {
            const n: ParsedNotam = info.object;
            setHoverInfo({
              x: info.x,
              y: info.y,
              title: `${n.notam_id} [${n.location_icao}] — ${n.filter_result?.threat_level}`,
              subtitle: n.plain_english_translation,
              badge: n.category,
            });
          } else {
            setHoverInfo(null);
          }
        },
      })
    );

    // 5. High-Detail Airport Runways GIS Layer (RJBB, RJTT, RJSN)
    const runwayPolys: any[] = [];
    const airportsGis = benchmarkData.airport_runways_gis || {};
    Object.values(airportsGis).forEach((ap: any) => {
      Object.values(ap?.runways || {}).forEach((rwy: any) => {
        if (!Array.isArray(rwy?.geojson_polygon?.coordinates?.[0])) return;
        let status: 'CLOSED' | 'DOWNGRADED' | 'PLANNED_ACTIVE' | 'NORMAL' = 'NORMAL';
        let label = `${ap.icao} RWY ${rwy.runway_pair_id}`;

        if (ap.icao === 'RJBB' && rwy.runway_pair_id === '06L/24R') {
          status = 'CLOSED';
          label = 'RJBB RWY 06L/24R [CLSD - B2478/26]';
        } else if (ap.icao === 'RJBB' && rwy.runway_pair_id === '06R/24L') {
          status = 'PLANNED_ACTIVE';
          label = 'RJBB RWY 24L [PLANNED DEPARTURE - OPEN]';
        } else if (ap.icao === 'RJTT' && rwy.runway_pair_id === '16L/34R') {
          status = 'DOWNGRADED';
          label = 'RJTT RWY 34R [PLANNED ARRIVAL - CAT-1 DOWNGRADE & RCLL U/S]';
        } else if (ap.icao === 'RJSN' && rwy.runway_pair_id === '10/28') {
          status = 'DOWNGRADED';
          label = 'RJSN RWY 10/28 [ALTERNATE - RCLL/RTZL U/S]';
        }

        runwayPolys.push({
          ...rwy,
          airport_icao: ap.icao,
          status,
          label,
        });
      });
    });

    layers.push(
      new PolygonLayer({
        id: 'airport-runways-gis-layer',
        data: runwayPolys,
        pickable: true,
        stroked: true,
        filled: true,
        extruded: is3DView,
        getPolygon: (d: any) => d.geojson_polygon.coordinates[0] || [],
        getElevation: (d: any) => (d.status === 'CLOSED' ? 35 : 18),
        getFillColor: (d: any) => {
          if (d.status === 'CLOSED') return [255, 69, 58, 235];
          if (d.status === 'DOWNGRADED') return [255, 159, 10, 235];
          if (d.status === 'PLANNED_ACTIVE') return [48, 209, 88, 235];
          return [113, 113, 122, 180];
        },
        getLineColor: (d: any) => {
          if (d.status === 'CLOSED') return [255, 200, 195, 255];
          if (d.status === 'DOWNGRADED') return [255, 230, 150, 255];
          if (d.status === 'PLANNED_ACTIVE') return [160, 245, 185, 255];
          return [212, 212, 216, 200];
        },
        lineWidthMinPixels: 2,
        onHover: (info: any) => {
          if (info.object) {
            setHoverInfo({
              x: info.x,
              y: info.y,
              title: info.object.label,
              subtitle: `Length: ${(info.object.length_ft || 0).toLocaleString()} ft | Width: ${info.object.width_m} m`,
              badge: info.object.status,
            });
          } else {
            setHoverInfo(null);
          }
        },
      })
    );

    // 6. 3D Elevated Flight Route Trajectory & Waypoint Pillars (`NH 990`)
    const wps = Array.isArray(benchmarkData.trajectory_4d) ? benchmarkData.trajectory_4d : [];
    const pathCoords3D = wps.map((w) => [
      w.lon,
      w.lat,
      is3DView ? w.altitude_ft * 0.3048 * zScale : 10,
    ]);

    layers.push(
      new LineLayer({
        id: 'waypoint-vertical-pillars',
        data: is3DView ? wps : [],
        getSourcePosition: (w: any) => [w.lon, w.lat, 0],
        getTargetPosition: (w: any) => [w.lon, w.lat, w.altitude_ft * 0.3048 * zScale],
        getColor: [100, 210, 255, 95],
        getWidth: 1.5,
      }),
      new PathLayer({
        id: 'nh990-3d-flight-path',
        data: [{ path: pathCoords3D }],
        getPath: (d: any) => d.path,
        getColor: [100, 210, 255, 255],
        getWidth: 5,
        widthMinPixels: 3.5,
        capRounded: true,
        jointRounded: true,
      }),
      new ScatterplotLayer({
        id: 'nh990-waypoint-nodes',
        data: wps,
        pickable: true,
        getPosition: (w: any) => [
          w.lon,
          w.lat,
          is3DView ? w.altitude_ft * 0.3048 * zScale : 15,
        ],
        getRadius: (w: any) =>
          w.ident === 'RJBB' || w.ident === 'RJTT' || w.ident === 'TOC' || w.ident === 'TOD'
            ? 3500
            : 2200,
        radiusMinPixels: 4,
        radiusMaxPixels: 9,
        getFillColor: (w: any) =>
          w.ident === 'RJBB' || w.ident === 'RJTT'
            ? [48, 209, 88, 255]
            : w.ident === 'TOC' || w.ident === 'TOD'
            ? [255, 159, 10, 255]
            : [10, 132, 255, 255],
        getLineColor: [9, 9, 11, 255],
        lineWidthMinPixels: 1.5,
        stroked: true,
        onHover: (info: any) => {
          if (info.object) {
            const w = info.object;
            setHoverInfo({
              x: info.x,
              y: info.y,
              title: `${w.sequence}. ${w.ident} (${w.airway_or_procedure})`,
              subtitle: `Alt: ${w.altitude_ft.toLocaleString()} ft (FL${w.flight_level}) | ETO: ${w.eto_utc.slice(11, 16)}Z | GS: ${w.ground_speed_kt} kt`,
              badge: w.phase,
            });
          } else {
            setHoverInfo(null);
          }
        },
      }),
      new TextLayer({
        id: 'nh990-waypoint-labels',
        data: wps.filter((w) =>
          ['RJBB', 'UPMIN', 'DOPDA', 'KEC', 'TOC', 'MENUR', 'TOD', 'AKSEL', 'WALLY', 'RJTT'].includes(
            w.ident
          )
        ),
        getPosition: (w: any) => [
          w.lon,
          w.lat,
          is3DView ? w.altitude_ft * 0.3048 * zScale + 1800 : 20,
        ],
        getText: (w: any) =>
          w.ident === 'TOC' || w.ident === 'TOD' ? `${w.ident} (FL${w.flight_level})` : w.ident,
        getSize: 11.5,
        getColor: [244, 244, 245, 245],
        getBackgroundColor: [24, 24, 27, 210],
        background: true,
        backgroundPadding: [5, 2],
        fontFamily: '"SF Mono", "JetBrains Mono", monospace',
        fontWeight: 600,
      })
    );

    try {
      deckOverlayRef.current.setProps({ layers });
    } catch (err: any) {
      console.error('Deck.gl setProps error:', err);
    }
  }, [
    benchmarkData,
    showFilteredNoise,
    is3DView,
    selectedNotam,
    showWeatherHazards,
    showCorridorBuffer,
    webglFallbackReason,
    retryNonce,
  ]);

  const flyToFullRoute = () => {
    onChangeViewState({
      longitude: 137.55,
      latitude: 34.45,
      zoom: 6.4,
      pitch: is3DView ? 52 : 0,
      bearing: -15,
      transitionDuration: 1200,
    });
  };

  const flyToRJBBDeparture = () => {
    onChangeViewState({
      longitude: 135.236,
      latitude: 34.435,
      zoom: 12.8,
      pitch: is3DView ? 58 : 0,
      bearing: 238,
      transitionDuration: 1200,
    });
  };

  const flyToRJTTArrival = () => {
    onChangeViewState({
      longitude: 139.788,
      latitude: 35.554,
      zoom: 12.6,
      pitch: is3DView ? 60 : 0,
      bearing: -23,
      transitionDuration: 1200,
    });
  };

  return (
    <div className="relative w-full h-full min-h-[400px] bg-[#09090b] overflow-hidden select-none">
      {/* MapLibre + Deck.gl 3D WebGL Canvas OR Built-in 2D Avionics Chart Fallback */}
      {webglFallbackReason ? (
        <Fallback2DAvionicsChart
          benchmarkData={benchmarkData}
          showFilteredNoise={showFilteredNoise}
          showWeatherHazards={showWeatherHazards}
          showCorridorBuffer={showCorridorBuffer}
          selectedNotam={selectedNotam}
          onSelectNotam={onSelectNotam}
          viewState={viewState}
          onChangeViewState={onChangeViewState}
          onHover={setHoverInfo}
          reason={webglFallbackReason}
          onRetryWebGL={() => {
            setWebglFallbackReason(null);
            setRetryNonce((n) => n + 1);
          }}
        />
      ) : (
        <>
          <div
            ref={mapContainerRef}
            className="w-full h-full min-h-[400px]"
            style={{ backgroundColor: '#09090b' }}
          />
          {/* Subtle Basemap Mode Pill (Bottom Left) */}
          <div className="absolute bottom-4 left-4 apple-pill-hud rounded-full px-3 py-1 text-[10.5px] flex items-center gap-1.5 pointer-events-none z-10 text-zinc-400">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                basemapMode === 'CARTO_DARK' ? 'bg-[#30D158]' : 'bg-[#64D2FF]'
              }`}
            />
            <span>
              {basemapMode === 'CARTO_DARK' ? 'CartoDB Dark Matter' : 'Offline Avionics Chart'}
            </span>
          </div>
        </>
      )}

      {/* Top iPadOS Floating Frosted Glass Camera Pills (Pure Operational EFB Presets Only) */}
      <div className="absolute top-3.5 left-3.5 right-3.5 flex flex-wrap items-center justify-between gap-2.5 pointer-events-none z-10">
        {/* Left Camera Preset Pill Bar */}
        <div className="flex flex-wrap items-center gap-1 apple-pill-hud rounded-full p-1 pointer-events-auto">
          <button
            onClick={flyToFullRoute}
            className={`apple-press flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium ${
              viewState.zoom < 9
                ? 'bg-white/15 text-white shadow-sm'
                : 'text-zinc-300 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <Globe className="w-3.5 h-3.5 text-[#64D2FF]" />
            <span>Full Route (KIX ➔ HND)</span>
          </button>

          <button
            onClick={flyToRJBBDeparture}
            className={`apple-press flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium ${
              viewState.zoom >= 9 && viewState.longitude < 137
                ? 'bg-white/15 text-white shadow-sm'
                : 'text-zinc-300 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <PlaneTakeoff className="w-3.5 h-3.5 text-[#30D158]" />
            <span>RJBB Dep (RWY 06L/24R CLSD)</span>
          </button>

          <button
            onClick={flyToRJTTArrival}
            className={`apple-press flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium ${
              viewState.zoom >= 9 && viewState.longitude >= 137
                ? 'bg-white/15 text-white shadow-sm'
                : 'text-zinc-300 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <PlaneLanding className="w-3.5 h-3.5 text-[#FF9F0A]" />
            <span>RJTT Arr (RWY 34R CAT-1)</span>
          </button>
        </div>

        {/* Right Layer & 2D/3D Pill Bar */}
        <div className="flex items-center gap-1 apple-pill-hud rounded-full p-1 pointer-events-auto">
          <button
            onClick={onToggle3DView}
            className={`apple-press flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold tabular-nums ${
              is3DView
                ? 'bg-[#0A84FF] text-white shadow-sm'
                : 'bg-white/10 text-zinc-200 hover:bg-white/15'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            <span>{is3DView ? '3D Airspace (55°)' : '2D Chart (0°)'}</span>
          </button>

          <button
            onClick={() => setShowCorridorBuffer((v) => !v)}
            className={`apple-press flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium tabular-nums ${
              showCorridorBuffer
                ? 'bg-white/15 text-white'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Layers className="w-3.5 h-3.5 text-[#64D2FF]" />
            <span>±20 NM Tube</span>
          </button>

          <button
            onClick={() => setShowWeatherHazards((v) => !v)}
            className={`apple-press flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium ${
              showWeatherHazards
                ? 'bg-white/15 text-[#FF9F0A]'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <CloudLightning className="w-3.5 h-3.5" />
            <span>SIGMETs</span>
          </button>
        </div>
      </div>

      {/* Apple Minimalist Legend Pill (Bottom Right) */}
      <div className="absolute bottom-4 right-12 apple-pill-hud rounded-full px-3.5 py-1.5 text-[11px] flex flex-wrap items-center gap-3.5 pointer-events-none z-10">
        <div className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[#64D2FF] inline-block" />
          <span className="text-zinc-300 font-medium">4D Trajectory</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[#FF453A] inline-block" />
          <span className="text-zinc-300 font-medium">Critical / Closed RWY</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[#FF9F0A] inline-block" />
          <span className="text-zinc-300 font-medium">Warning / Downgrade</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[#30D158] inline-block" />
          <span className="text-zinc-300 font-medium">Planned Active RWY</span>
        </div>
        {showFilteredNoise && (
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#BF5AF2] inline-block" />
            <span className="text-[#BF5AF2] font-medium tabular-nums">Filtered Clutter (430)</span>
          </div>
        )}
      </div>

      {/* Interactive Hover Tooltip */}
      {hoverInfo && (
        <div
          className="fixed pointer-events-none z-50 max-w-xs apple-glass rounded-xl p-3 text-xs"
          style={{ left: hoverInfo.x + 14, top: hoverInfo.y + 14 }}
        >
          {hoverInfo.badge && (
            <span className="inline-block px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider bg-[#0A84FF]/20 text-[#64D2FF] rounded-full mb-1">
              {hoverInfo.badge}
            </span>
          )}
          <div className="font-semibold text-white mb-0.5 tabular-nums">{hoverInfo.title}</div>
          <div className="text-zinc-300 text-[11px] leading-snug line-clamp-3 tabular-nums">
            {hoverInfo.subtitle}
          </div>
        </div>
      )}
    </div>
  );
};

export const MapViewport: React.FC<MapViewportProps> = (props) => (
  <MapErrorBoundary>
    <MapViewportInner {...props} />
  </MapErrorBoundary>
);
