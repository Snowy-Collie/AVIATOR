import React, { Component, ErrorInfo, ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import {
  Globe,
  Map as MapIcon,
  PlaneTakeoff,
  PlaneLanding,
  Layers,
  Compass,
  CloudLightning,
  RefreshCw,
  Grid3X3,
} from 'lucide-react';
import {
  BenchmarkNH990Response,
  CameraViewState,
  ParsedNotam,
} from '../types/aviation';
import {
  AVIATION_GRATICULE_GEOJSON,
  GLOBAL_GRATICULE_GEOJSON,
  JAPAN_LAND_GEOJSON,
  OFFLINE_DARK_AVIATION_STYLE,
} from '../data/offlineJapanBasemap';
import {
  buildAntimeridianSafePath,
  buildUnifiedCorridorPolygons,
  computeSphericalRouteView,
} from '../utils/simbriefPdfParser';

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

function normalizeLon(lon: number): number {
  let x = ((lon + 180) % 360 + 360) % 360 - 180;
  if (x === -180 && lon > 0) x = 180;
  return x;
}

function formatDms(deg: number, isLat: boolean): string {
  const hemi = isLat ? (deg >= 0 ? 'N' : 'S') : deg >= 0 ? 'E' : 'W';
  const abs = Math.abs(deg);
  const d = Math.floor(abs);
  const m = Math.floor((abs - d) * 60);
  return `${String(d).padStart(isLat ? 2 : 3, '0')}°${String(m).padStart(2, '0')}'${hemi}`;
}

function formatShortDeg(deg: number, isLat: boolean): string {
  const hemi = isLat ? (deg >= 0 ? 'N' : 'S') : deg >= 0 ? 'E' : 'W';
  const abs = Math.abs(deg);
  if (!isLat && Math.abs(abs - 180) < 0.8) return '180°';
  if (abs < 0.3) return '0°';
  return abs >= 10 ? `${Math.round(abs)}°${hemi}` : `${abs.toFixed(1)}°${hemi}`;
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

interface RulerTick {
  posPct: number;
  label: string;
}

/**
 * Built-in Interactive 2D Mercator SVG Avionics Chart Fallback (activates only if host WebGL is unavailable).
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
      if (rect.width > 0 && rect.height > 0) setSize({ width: rect.width, height: rect.height });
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

  const worldSize = 512 * Math.pow(2, viewState.zoom);
  const centerX = ((viewState.longitude + 180) / 360) * worldSize;
  const centerY = (0.5 - mercatorY(viewState.latitude) / (2 * Math.PI)) * worldSize;

  const project = (lon: number, lat: number): [number, number] => {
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

  const wps = Array.isArray(benchmarkData.trajectory_4d) ? benchmarkData.trajectory_4d : [];
  const pathSegments = useMemo(() => buildAntimeridianSafePath(wps, 140), [wps]);
  const corridorPolys = useMemo(() => buildUnifiedCorridorPolygons(wps, 20), [wps]);
  const rawWxFeatures = benchmarkData.weather_analysis?.hazards_geojson?.features || [];
  const activeNotams = Array.isArray(benchmarkData.kept_notams) ? benchmarkData.kept_notams : [];

  return (
    <div
      ref={containerRef}
      onMouseDown={(e) => {
        dragRef.current = {
          startX: e.clientX,
          startY: e.clientY,
          startLon: viewState.longitude,
          startLat: viewState.latitude,
        };
      }}
      onMouseMove={(e) => {
        if (!dragRef.current) return;
        const dx = e.clientX - dragRef.current.startX;
        const dy = e.clientY - dragRef.current.startY;
        const degPerPx = 360 / worldSize;
        const cosLat = Math.max(0.2, Math.cos((dragRef.current.startLat * Math.PI) / 180));
        onChangeViewState({
          ...viewState,
          longitude: normalizeLon(dragRef.current.startLon - dx * degPerPx),
          latitude: Math.max(-80, Math.min(80, dragRef.current.startLat + dy * degPerPx * cosLat)),
          transitionDuration: 0,
        });
      }}
      onMouseUp={() => {
        dragRef.current = null;
      }}
      onMouseLeave={() => {
        dragRef.current = null;
      }}
      onWheel={(e) => {
        const delta = e.deltaY > 0 ? -0.45 : 0.45;
        onChangeViewState({
          ...viewState,
          zoom: Math.max(1.2, Math.min(16, viewState.zoom + delta)),
          transitionDuration: 0,
        });
      }}
      className="relative w-full h-full min-h-[400px] bg-[#09090b] cursor-grab active:cursor-grabbing overflow-hidden"
    >
      <svg width={size.width} height={size.height} className="block w-full h-full">
        <rect width={size.width} height={size.height} fill="#09090b" />
        {AVIATION_GRATICULE_GEOJSON.features.map((f, idx) => (
          <polyline
            key={`g-${idx}`}
            points={ringToSvgPoints(f.geometry.coordinates)}
            fill="none"
            stroke="rgba(100,210,255,0.08)"
            strokeWidth={1}
          />
        ))}
        {JAPAN_LAND_GEOJSON.features.map((f, idx) => (
          <polygon
            key={`l-${idx}`}
            points={ringToSvgPoints(f.geometry.coordinates[0])}
            fill="#161922"
            stroke="#2e374d"
            strokeWidth={1.1}
          />
        ))}
        {showWeatherHazards &&
          rawWxFeatures.map((f: any, idx: number) =>
            f?.geometry?.type === 'Polygon' && Array.isArray(f?.geometry?.coordinates?.[0]) ? (
              <polygon
                key={`wx-${idx}`}
                points={ringToSvgPoints(f.geometry.coordinates[0])}
                fill="rgba(255,159,10,0.20)"
                stroke="rgba(255,159,10,0.8)"
                strokeWidth={1.4}
              />
            ) : null
          )}
        {showCorridorBuffer &&
          corridorPolys.map((ring, idx) => (
            <polygon
              key={`corr-${idx}`}
              points={ringToSvgPoints(ring)}
              fill="rgba(10,132,255,0.10)"
              stroke="rgba(100,210,255,0.45)"
              strokeWidth={1.2}
            />
          ))}
        {activeNotams
          .filter(
            (n) =>
              n.geometry_3d?.type !== 'AIRPORT_FACILITY' &&
              Array.isArray(n.geometry_3d?.geojson?.coordinates?.[0]) &&
              (n.filter_result.threat_level === 'CRITICAL' ||
                n.filter_result.threat_level === 'WARNING' ||
                selectedNotam?.notam_id === n.notam_id)
          )
          .map((n) => (
            <polygon
              key={`n-${n.notam_id}`}
              points={ringToSvgPoints(n.geometry_3d.geojson!.coordinates[0])}
              fill={n.filter_result.threat_level === 'CRITICAL' ? 'rgba(255,69,58,0.4)' : 'rgba(255,159,10,0.35)'}
              stroke={selectedNotam?.notam_id === n.notam_id ? '#ffffff' : '#ff9f0a'}
              strokeWidth={1.5}
              className="cursor-pointer"
              onClick={() => onSelectNotam(n)}
              onMouseMove={(e) =>
                onHover({
                  x: e.clientX,
                  y: e.clientY,
                  title: `${n.notam_id} [${n.location_icao}]`,
                  subtitle: n.plain_english_translation,
                  badge: n.category,
                })
              }
              onMouseLeave={() => onHover(null)}
            />
          ))}
        {pathSegments.map((seg, idx) => (
          <polyline
            key={`seg-${idx}`}
            points={ringToSvgPoints(seg)}
            fill="none"
            stroke="#64D2FF"
            strokeWidth={2.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
      </svg>

      <div className="absolute bottom-4 left-4 apple-pill-hud rounded-full px-3 py-1.5 text-[11px] flex items-center gap-2.5 z-10">
        <span className="w-2 h-2 rounded-full bg-[#FF9F0A]" />
        <span className="text-zinc-300" title={reason}>
          2D Avionics Fallback
        </span>
        <button
          onClick={onRetryWebGL}
          className="apple-press inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#0A84FF]/25 text-[#64D2FF] text-[10px] font-semibold"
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

  const [isGlobe, setIsGlobe] = useState<boolean>(true);
  const [showWeatherHazards, setShowWeatherHazards] = useState<boolean>(true);
  const [showCorridorBuffer, setShowCorridorBuffer] = useState<boolean>(true);
  const [showGraticuleAndRuler, setShowGraticuleAndRuler] = useState<boolean>(true);
  const [basemapMode, setBasemapMode] = useState<'OFFLINE_CHART' | 'CARTO_DARK'>('OFFLINE_CHART');
  const [webglFallbackReason, setWebglFallbackReason] = useState<string | null>(() =>
    detectWebGLSupport() ? null : 'WebGL context not supported by host GPU driver'
  );
  const [retryNonce, setRetryNonce] = useState<number>(0);
  const [hoverInfo, setHoverInfo] = useState<HoverInfoState | null>(null);
  const [cursorCoord, setCursorCoord] = useState<{ lat: number; lon: number } | null>(null);
  const [lonTicks, setLonTicks] = useState<RulerTick[]>([]);
  const [latTicks, setLatTicks] = useState<RulerTick[]>([]);

  // Latest state refs for MapLibre event handlers & style.load re-hydration
  const isGlobeRef = useRef(isGlobe);
  isGlobeRef.current = isGlobe;
  const styleReadyRef = useRef<boolean>(false);
  const syncLayersRef = useRef<(map: maplibregl.Map) => void>(() => {});
  const notamLookupRef = useRef<Map<string, ParsedNotam>>(new Map());
  const onSelectNotamRef = useRef(onSelectNotam);
  onSelectNotamRef.current = onSelectNotam;

  // Build all GeoJSON FeatureCollections cleanly whenever data or toggles change
  const aviationGeoJson = useMemo(() => {
    const wps = Array.isArray(benchmarkData.trajectory_4d) ? benchmarkData.trajectory_4d : [];
    const lookup = new Map<string, ParsedNotam>();
    for (const n of benchmarkData.kept_notams || []) lookup.set(n.notam_id, n);
    for (const n of benchmarkData.filtered_notams || []) lookup.set(n.notam_id, n);
    if (selectedNotam) lookup.set(selectedNotam.notam_id, selectedNotam);
    notamLookupRef.current = lookup;

    // 1. Antimeridian-safe great-circle route MultiLineString
    const routeLines = buildAntimeridianSafePath(wps, 110);
    const routeGeoJson: any = {
      type: 'FeatureCollection',
      features:
        routeLines.length > 0
          ? [
              {
                type: 'Feature',
                properties: {
                  flight: benchmarkData.flight_metadata?.flight_number_iata || 'ROUTE',
                },
                geometry: {
                  type: 'MultiLineString',
                  coordinates: routeLines,
                },
              },
            ]
          : [],
    };

    // 2. Antimeridian-safe Unified Seamless ±20 NM Safety Corridor Polygons
    const corridorRings = showCorridorBuffer ? buildUnifiedCorridorPolygons(wps, 20) : [];
    const corridorGeoJson: any = {
      type: 'FeatureCollection',
      features: corridorRings.map((ring, idx) => ({
        type: 'Feature',
        properties: { idx },
        geometry: { type: 'Polygon', coordinates: [ring] },
      })),
    };

    // 3. Weather SIGMET Polygons & Lines
    const rawWx = showWeatherHazards
      ? benchmarkData.weather_analysis?.hazards_geojson?.features || []
      : [];
    const weatherPolyGeoJson: any = {
      type: 'FeatureCollection',
      features: rawWx
        .filter((f: any) => f?.geometry?.type === 'Polygon' && Array.isArray(f?.geometry?.coordinates?.[0]))
        .map((f: any) => ({
          type: 'Feature',
          properties: {
            name: f.properties?.name || 'Weather SIGMET',
            raw_text: f.properties?.raw_text || '',
            hazard_type: f.properties?.hazard_type || 'SIGMET',
            is_tc: String(f.properties?.hazard_type || '').includes('TROPICAL_CYCLONE') ? 1 : 0,
            height_m: Math.min((f.properties?.upper_ft_amsl || 25000) * 0.3048, 12000),
          },
          geometry: f.geometry,
        })),
    };
    const weatherLineGeoJson: any = {
      type: 'FeatureCollection',
      features: rawWx.filter((f: any) => f?.geometry?.type === 'LineString'),
    };

    // 4. Active Relevant Spatial NOTAMs (CRITICAL/WARNING or currently selected — zero airport stack clutter!)
    const activeCandidates = Array.isArray(benchmarkData.kept_notams) ? [...benchmarkData.kept_notams] : [];
    if (selectedNotam && !activeCandidates.some((n) => n.notam_id === selectedNotam.notam_id)) {
      activeCandidates.push(selectedNotam);
    }
    const activeNotamFeatures = activeCandidates
      .filter(
        (n) =>
          n?.geometry_3d?.type !== 'AIRPORT_FACILITY' &&
          n?.geometry_3d?.geojson?.type === 'Polygon' &&
          Array.isArray(n?.geometry_3d?.geojson?.coordinates?.[0]) &&
          (n.filter_result?.threat_level === 'CRITICAL' ||
            n.filter_result?.threat_level === 'WARNING' ||
            selectedNotam?.notam_id === n.notam_id)
      )
      .map((n) => {
        const lvl = n.filter_result?.threat_level || 'INFO';
        const isSel = selectedNotam?.notam_id === n.notam_id;
        return {
          type: 'Feature',
          properties: {
            notam_id: n.notam_id,
            location_icao: n.location_icao,
            threat_level: lvl,
            category: n.category,
            translation: n.plain_english_translation,
            selected: isSel ? 1 : 0,
            height_m: Math.min(Math.max(n.geometry_3d?.upper_ft_amsl || 1800, 600), 38000) * 0.3048 * 1.6,
          },
          geometry: n.geometry_3d.geojson,
        };
      });
    const activeNotamsGeoJson: any = { type: 'FeatureCollection', features: activeNotamFeatures };

    // 5. Filtered Noise NOTAMs (only when All/Noise toggle enabled)
    const noiseNotamsGeoJson: any = {
      type: 'FeatureCollection',
      features: showFilteredNoise
        ? (benchmarkData.filtered_notams || [])
            .filter(
              (n) =>
                n?.geometry_3d?.type !== 'AIRPORT_FACILITY' &&
                n?.geometry_3d?.geojson?.type === 'Polygon' &&
                Array.isArray(n?.geometry_3d?.geojson?.coordinates?.[0])
            )
            .map((n) => ({
              type: 'Feature',
              properties: {
                notam_id: n.notam_id,
                location_icao: n.location_icao,
                reason: n.filter_result?.filter_reason || 'FILTERED',
                summary: n.filter_result?.filter_decision_summary || '',
              },
              geometry: n.geometry_3d.geojson,
            }))
        : [],
    };

    // 6. High-Detail Airport Runways GIS Layer
    const runwayFeatures: any[] = [];
    const airportsGis = benchmarkData.airport_runways_gis || {};
    Object.values(airportsGis).forEach((ap: any) => {
      Object.values(ap?.runways || {}).forEach((rwy: any) => {
        if (!Array.isArray(rwy?.geojson_polygon?.coordinates?.[0])) return;
        let status = 'NORMAL';
        let label = `${ap.icao} RWY ${rwy.runway_pair_id}`;
        if (ap.icao === 'RJBB' && rwy.runway_pair_id === '06L/24R') {
          status = 'CLOSED';
          label = 'RJBB RWY 06L/24R [CLSD - B2478/26]';
        } else if (ap.icao === 'RJBB' && rwy.runway_pair_id === '06R/24L') {
          status = 'PLANNED_ACTIVE';
          label = 'RJBB RWY 24L [PLANNED DEP - OPEN]';
        } else if (ap.icao === 'RJTT' && rwy.runway_pair_id === '16L/34R') {
          status = 'DOWNGRADED';
          label = 'RJTT RWY 34R [CAT-1 DOWNGRADE]';
        } else if (ap.icao === 'RJSN' && rwy.runway_pair_id === '10/28') {
          status = 'DOWNGRADED';
          label = 'RJSN RWY 10/28 [ALTERNATE]';
        }
        runwayFeatures.push({
          type: 'Feature',
          properties: {
            label,
            status,
            length_ft: rwy.length_ft || 0,
            width_m: rwy.width_m || 45,
            height_m: status === 'CLOSED' ? 35 : 18,
          },
          geometry: rwy.geojson_polygon,
        });
      });
    });
    const runwaysGeoJson: any = { type: 'FeatureCollection', features: runwayFeatures };

    // 7. Waypoints (with clean non-colliding label selection)
    const routeTotalDist =
      benchmarkData.flight_metadata?.total_distance_nm || wps[0]?.remaining_distance_nm || 389;
    const minLabelGapNm = Math.max(45, routeTotalDist * 0.13);
    let lastLabeledDist = -9999;

    const waypointFeatures = wps.map((w, idx) => {
      const cumDist = routeTotalDist - (w.remaining_distance_nm || 0);
      const isEndpoint = idx === 0 || idx === wps.length - 1;
      const isTocTod = w.ident === 'TOC' || w.ident === 'TOD';
      let showLabel = false;
      if (isEndpoint) {
        showLabel = true;
        lastLabeledDist = cumDist;
      } else if (
        (isTocTod &&
          Math.abs(cumDist - lastLabeledDist) >= minLabelGapNm * 0.45 &&
          Math.abs(routeTotalDist - cumDist) >= minLabelGapNm * 0.45) ||
        (Math.abs(cumDist - lastLabeledDist) >= minLabelGapNm &&
          Math.abs(routeTotalDist - cumDist) >= minLabelGapNm * 0.75)
      ) {
        showLabel = true;
        lastLabeledDist = cumDist;
      }
      const role = isEndpoint ? 'AIRPORT' : isTocTod ? 'TOCTOD' : 'ENROUTE';
      return {
        type: 'Feature',
        properties: {
          sequence: w.sequence,
          ident: w.ident,
          label: showLabel
            ? isTocTod
              ? `${w.ident} (FL${w.flight_level})`
              : w.ident
            : '',
          role,
          airway: w.airway_or_procedure,
          alt_ft: w.altitude_ft,
          fl: w.flight_level,
          eto: w.eto_utc.slice(11, 16),
          gs: w.ground_speed_kt,
          phase: w.phase,
        },
        geometry: {
          type: 'Point',
          coordinates: [w.lon, w.lat],
        },
      };
    });
    const waypointsGeoJson: any = { type: 'FeatureCollection', features: waypointFeatures };

    return {
      routeGeoJson,
      corridorGeoJson,
      weatherPolyGeoJson,
      weatherLineGeoJson,
      activeNotamsGeoJson,
      noiseNotamsGeoJson,
      runwaysGeoJson,
      waypointsGeoJson,
    };
  }, [benchmarkData, showFilteredNoise, showWeatherHazards, showCorridorBuffer, selectedNotam]);

  // Function to upsert all native MapLibre GL v5 sources & layers (draped perfectly on both 3D Globe & Flat Mercator!)
  syncLayersRef.current = (map: maplibregl.Map) => {
    if (!map || !styleReadyRef.current) return;

    const upsertSource = (id: string, data: any) => {
      try {
        const existing = map.getSource(id) as maplibregl.GeoJSONSource | undefined;
        if (existing) {
          existing.setData(data);
        } else {
          map.addSource(id, { type: 'geojson', data });
        }
      } catch (err) {
        console.error(`[AVIATOR] Failed to upsert source ${id}:`, err);
      }
    };

    const ensureLayer = (spec: any) => {
      try {
        if (!map.getLayer(spec.id)) {
          map.addLayer(spec);
        }
      } catch (err) {
        console.error(`[AVIATOR] Failed to add layer ${spec.id}:`, err);
      }
    };

    const setVis = (id: string, visible: boolean) => {
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
      }
    };

    // 1. Global Lat/Lon Graticule Lines (every 15°, highlighting Equator & 180° International Date Line)
    upsertSource('av-graticule', GLOBAL_GRATICULE_GEOJSON);
    ensureLayer({
      id: 'av-graticule-lines',
      type: 'line',
      source: 'av-graticule',
      paint: {
        'line-color': [
          'match',
          ['get', 'kind'],
          'equator',
          'rgba(100, 210, 255, 0.28)',
          'antimeridian',
          'rgba(255, 159, 10, 0.36)',
          'prime',
          'rgba(255, 255, 255, 0.16)',
          'rgba(255, 255, 255, 0.08)',
        ],
        'line-width': [
          'match',
          ['get', 'kind'],
          'equator',
          1.3,
          'antimeridian',
          1.5,
          0.8,
        ],
        'line-dasharray': [2, 2],
      },
    });
    setVis('av-graticule-lines', showGraticuleAndRuler);

    // 2. Unified Seamless ±20 NM Corridor Ribbon
    upsertSource('av-corridor', aviationGeoJson.corridorGeoJson);
    ensureLayer({
      id: 'av-corridor-fill',
      type: 'fill',
      source: 'av-corridor',
      paint: {
        'fill-color': '#0A84FF',
        'fill-opacity': 0.11,
      },
    });
    ensureLayer({
      id: 'av-corridor-outline',
      type: 'line',
      source: 'av-corridor',
      paint: {
        'line-color': '#64D2FF',
        'line-opacity': 0.45,
        'line-width': 1.2,
      },
    });

    // 3. Weather SIGMET Polygons & Track Lines
    upsertSource('av-weather-poly', aviationGeoJson.weatherPolyGeoJson);
    upsertSource('av-weather-line', aviationGeoJson.weatherLineGeoJson);
    ensureLayer({
      id: 'av-weather-fill',
      type: 'fill',
      source: 'av-weather-poly',
      paint: {
        'fill-color': ['case', ['==', ['get', 'is_tc'], 1], '#FF453A', '#FF9F0A'],
        'fill-opacity': 0.18,
      },
    });
    ensureLayer({
      id: 'av-weather-outline',
      type: 'line',
      source: 'av-weather-poly',
      paint: {
        'line-color': ['case', ['==', ['get', 'is_tc'], 1], '#FF453A', '#FF9F0A'],
        'line-opacity': 0.8,
        'line-width': 1.6,
      },
    });
    ensureLayer({
      id: 'av-weather-track',
      type: 'line',
      source: 'av-weather-line',
      paint: {
        'line-color': '#FF453A',
        'line-width': 2.5,
        'line-dasharray': [3, 2],
      },
    });

    // 4. Filtered Noise NOTAMs (when All toggle active)
    upsertSource('av-notams-noise', aviationGeoJson.noiseNotamsGeoJson);
    ensureLayer({
      id: 'av-notams-noise-fill',
      type: 'fill',
      source: 'av-notams-noise',
      paint: {
        'fill-color': '#BF5AF2',
        'fill-opacity': 0.16,
      },
    });
    ensureLayer({
      id: 'av-notams-noise-outline',
      type: 'line',
      source: 'av-notams-noise',
      paint: {
        'line-color': '#BF5AF2',
        'line-opacity': 0.55,
        'line-width': 1.1,
      },
    });

    // 5. Active Spatial Threat NOTAMs (2D fill + 3D fill-extrusion when pitched)
    upsertSource('av-notams-active', aviationGeoJson.activeNotamsGeoJson);
    ensureLayer({
      id: 'av-notams-active-fill',
      type: 'fill',
      source: 'av-notams-active',
      paint: {
        'fill-color': [
          'match',
          ['get', 'threat_level'],
          'CRITICAL',
          '#FF453A',
          'WARNING',
          '#FF9F0A',
          'INFO',
          '#0A84FF',
          '#BF5AF2',
        ],
        'fill-opacity': ['case', ['==', ['get', 'selected'], 1], 0.55, 0.3],
      },
    });
    ensureLayer({
      id: 'av-notams-active-3d',
      type: 'fill-extrusion',
      source: 'av-notams-active',
      paint: {
        'fill-extrusion-color': [
          'match',
          ['get', 'threat_level'],
          'CRITICAL',
          '#FF453A',
          'WARNING',
          '#FF9F0A',
          '#0A84FF',
        ],
        'fill-extrusion-height': is3DView ? ['get', 'height_m'] : 0,
        'fill-extrusion-base': 0,
        'fill-extrusion-opacity': 0.42,
      },
    });
    ensureLayer({
      id: 'av-notams-active-outline',
      type: 'line',
      source: 'av-notams-active',
      paint: {
        'line-color': [
          'case',
          ['==', ['get', 'selected'], 1],
          '#FFFFFF',
          [
            'match',
            ['get', 'threat_level'],
            'CRITICAL',
            '#FF6961',
            'WARNING',
            '#FFD60A',
            '#64D2FF',
          ],
        ],
        'line-width': ['case', ['==', ['get', 'selected'], 1], 3, 1.8],
      },
    });
    setVis('av-notams-active-3d', is3DView && !isGlobe);

    // 6. High-Detail Airport Runways
    upsertSource('av-runways', aviationGeoJson.runwaysGeoJson);
    ensureLayer({
      id: 'av-runways-3d',
      type: 'fill-extrusion',
      source: 'av-runways',
      paint: {
        'fill-extrusion-color': [
          'match',
          ['get', 'status'],
          'CLOSED',
          '#FF453A',
          'DOWNGRADED',
          '#FF9F0A',
          'PLANNED_ACTIVE',
          '#30D158',
          '#71717A',
        ],
        'fill-extrusion-height': ['get', 'height_m'],
        'fill-extrusion-base': 0,
        'fill-extrusion-opacity': 0.92,
      },
    });

    // 7. Antimeridian-Safe Great-Circle 4D Flight Route (Outer Glow + Crisp Core Line)
    upsertSource('av-route', aviationGeoJson.routeGeoJson);
    ensureLayer({
      id: 'av-route-glow',
      type: 'line',
      source: 'av-route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#0A84FF',
        'line-width': 7,
        'line-opacity': 0.28,
        'line-blur': 3,
      },
    });
    ensureLayer({
      id: 'av-route-core',
      type: 'line',
      source: 'av-route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#64D2FF',
        'line-width': 2.8,
        'line-opacity': 0.98,
      },
    });

    // 8. Waypoint Nodes & Labels (Labels added automatically when style supports glyphs)
    upsertSource('av-waypoints', aviationGeoJson.waypointsGeoJson);
    ensureLayer({
      id: 'av-waypoints-circle',
      type: 'circle',
      source: 'av-waypoints',
      paint: {
        'circle-radius': [
          'match',
          ['get', 'role'],
          'AIRPORT',
          6,
          'TOCTOD',
          5,
          3.2,
        ],
        'circle-color': [
          'match',
          ['get', 'role'],
          'AIRPORT',
          '#30D158',
          'TOCTOD',
          '#FF9F0A',
          '#0A84FF',
        ],
        'circle-stroke-color': '#09090b',
        'circle-stroke-width': 1.5,
      },
    });

    const hasGlyphs = Boolean(map.getStyle()?.glyphs);
    if (hasGlyphs) {
      ensureLayer({
        id: 'av-waypoints-label',
        type: 'symbol',
        source: 'av-waypoints',
        filter: ['!=', ['get', 'label'], ''],
        layout: {
          'text-field': ['get', 'label'],
          'text-font': ['Open Sans Bold', 'Noto Sans Regular'],
          'text-size': 11,
          'text-offset': [0, -1.25],
          'text-anchor': 'bottom',
          'text-allow-overlap': false,
        },
        paint: {
          'text-color': '#f4f4f5',
          'text-halo-color': '#09090b',
          'text-halo-width': 1.8,
        },
      });
    }
  };

  // Update dynamic screen-edge Lat/Lon coordinate ruler ticks via map.unproject()
  const updateRulerTicks = (map: maplibregl.Map) => {
    try {
      const container = map.getContainer();
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w < 120 || h < 120) return;

      const nextLonTicks: RulerTick[] = [];
      for (const pct of [14, 28, 42, 56, 70, 84]) {
        const px = (w * pct) / 100;
        const ll = map.unproject([px, h * 0.5]);
        if (ll && Number.isFinite(ll.lng) && Number.isFinite(ll.lat) && Math.abs(ll.lat) <= 85) {
          nextLonTicks.push({ posPct: pct, label: formatShortDeg(normalizeLon(ll.lng), false) });
        }
      }

      const nextLatTicks: RulerTick[] = [];
      for (const pct of [18, 34, 50, 66, 82]) {
        const py = (h * pct) / 100;
        const ll = map.unproject([w * 0.5, py]);
        if (ll && Number.isFinite(ll.lat) && Math.abs(ll.lat) <= 85) {
          nextLatTicks.push({ posPct: pct, label: formatShortDeg(ll.lat, true) });
        }
      }

      setLonTicks(nextLonTicks);
      setLatTicks(nextLatTicks);
    } catch {
      // ignore unproject edge cases off-globe
    }
  };

  // Initialize MapLibre GL v5 instance once
  useEffect(() => {
    if (webglFallbackReason || !mapContainerRef.current || mapRef.current) return;

    let isDisposed = false;
    let usingRemoteStyle = false;
    let remoteErrorCount = 0;
    const abortController = new AbortController();

    let map: maplibregl.Map | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let canvasEl: HTMLCanvasElement | null = null;

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      if (!isDisposed) {
        setWebglFallbackReason('WebGL rendering context lost on GPU driver');
      }
    };

    try {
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

      map.on('style.load', () => {
        if (isDisposed || !map) return;
        styleReadyRef.current = true;
        try {
          map.setProjection({ type: isGlobeRef.current ? 'globe' : 'mercator' });
        } catch {
          // ignore if projection unsupported
        }
        try {
          (map as any).setSky?.({
            'sky-color': '#09090b',
            'horizon-color': '#111827',
            'fog-color': '#09090b',
            'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.55, 5, 0.2, 7, 0],
          });
        } catch {
          // ignore
        }
        syncLayersRef.current(map);
        updateRulerTicks(map);
      });

      map.on('move', () => {
        if (!isDisposed && map) updateRulerTicks(map);
      });

      map.on('mousemove', (e) => {
        if (isDisposed || !map) return;
        if (e.lngLat && Number.isFinite(e.lngLat.lat) && Number.isFinite(e.lngLat.lng)) {
          setCursorCoord({ lat: e.lngLat.lat, lon: normalizeLon(e.lngLat.lng) });
        }

        const interactiveLayers = [
          'av-waypoints-circle',
          'av-notams-active-fill',
          'av-notams-active-3d',
          'av-runways-3d',
          'av-weather-fill',
          'av-notams-noise-fill',
        ].filter((id) => Boolean(map?.getLayer(id)));

        if (interactiveLayers.length === 0) return;
        const hits = map.queryRenderedFeatures(e.point, { layers: interactiveLayers });
        if (!hits.length) {
          map.getCanvas().style.cursor = '';
          setHoverInfo(null);
          return;
        }

        const f = hits[0];
        const p: any = f.properties || {};
        map.getCanvas().style.cursor = 'pointer';
        const pt = { x: e.originalEvent.clientX, y: e.originalEvent.clientY };

        if (f.layer.id === 'av-waypoints-circle') {
          setHoverInfo({
            ...pt,
            title: `${p.sequence}. ${p.ident} (${p.airway})`,
            subtitle: `Alt: ${Number(p.alt_ft || 0).toLocaleString()} ft (FL${p.fl}) | ETO: ${p.eto}Z | GS: ${p.gs} kt`,
            badge: p.phase,
          });
        } else if (f.layer.id.startsWith('av-notams-active')) {
          setHoverInfo({
            ...pt,
            title: `${p.notam_id} [${p.location_icao}] — ${p.threat_level}`,
            subtitle: p.translation || '',
            badge: p.category,
          });
        } else if (f.layer.id === 'av-runways-3d') {
          setHoverInfo({
            ...pt,
            title: p.label || 'Airport Runway',
            subtitle: `Length: ${Number(p.length_ft || 0).toLocaleString()} ft | Width: ${p.width_m} m`,
            badge: p.status,
          });
        } else if (f.layer.id === 'av-weather-fill') {
          setHoverInfo({
            ...pt,
            title: p.name || 'Weather SIGMET',
            subtitle: p.raw_text || '',
            badge: p.hazard_type,
          });
        } else if (f.layer.id === 'av-notams-noise-fill') {
          setHoverInfo({
            ...pt,
            title: `${p.notam_id} (${p.location_icao}) — FILTERED`,
            subtitle: p.summary || '',
            badge: p.reason,
          });
        }
      });

      map.on('mouseout', () => {
        setHoverInfo(null);
      });

      map.on('click', (e) => {
        if (isDisposed || !map) return;
        const clickLayers = ['av-notams-active-fill', 'av-notams-active-3d', 'av-notams-noise-fill'].filter((id) =>
          Boolean(map?.getLayer(id))
        );
        if (!clickLayers.length) return;
        const hits = map.queryRenderedFeatures(e.point, { layers: clickLayers });
        const nid = hits[0]?.properties?.notam_id;
        if (nid) {
          const found = notamLookupRef.current.get(String(nid));
          if (found) onSelectNotamRef.current(found);
        }
      });

      map.on('error', (e: any) => {
        if (isDisposed || !map) return;
        const msg = String(e?.error?.message || e?.message || '');
        if (msg.toLowerCase().includes('webgl')) {
          setWebglFallbackReason(msg);
          return;
        }
        if (usingRemoteStyle) {
          remoteErrorCount += 1;
          if (remoteErrorCount >= 3) {
            usingRemoteStyle = false;
            styleReadyRef.current = false;
            setBasemapMode('OFFLINE_CHART');
            try {
              map.setStyle(OFFLINE_DARK_AVIATION_STYLE);
            } catch {
              // ignore
            }
          }
        }
      });

      map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
      map.addControl(new maplibregl.ScaleControl({ maxWidth: 110, unit: 'nautical' }), 'bottom-left');
      mapRef.current = map;

      resizeObserver = new ResizeObserver(() => {
        try {
          map?.resize();
          if (map) updateRulerTicks(map);
        } catch {
          // ignore
        }
      });
      resizeObserver.observe(mapContainerRef.current);

      const resizeTimer = setTimeout(() => {
        try {
          map?.resize();
          if (map) updateRulerTicks(map);
        } catch {
          // ignore
        }
      }, 150);

      // Background probe for CartoDB Dark Matter style (6s timeout)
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
          styleReadyRef.current = false;
          map.setStyle(DARK_BASEMAP_STYLE);
          setBasemapMode('CARTO_DARK');
        })
        .catch(() => {
          clearTimeout(fetchTimeout);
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
      };
    } catch (err: any) {
      console.error('MapLibre initialization failed:', err);
      setWebglFallbackReason(err?.message || 'Failed to initialize WebGL 3D map');
      return () => {
        isDisposed = true;
        abortController.abort();
      };
    }
  }, [webglFallbackReason, retryNonce]);

  // Switch between 3D Globe & Flat Mercator instantaneously
  useEffect(() => {
    const map = mapRef.current;
    if (!map || webglFallbackReason || !styleReadyRef.current) return;
    try {
      map.setProjection({ type: isGlobe ? 'globe' : 'mercator' });
      syncLayersRef.current(map);
      updateRulerTicks(map);
    } catch {
      // ignore
    }
  }, [isGlobe, webglFallbackReason]);

  // Re-sync GeoJSON layers whenever route / NOTAMs / toggles change
  useEffect(() => {
    const map = mapRef.current;
    if (!map || webglFallbackReason || !styleReadyRef.current) return;
    syncLayersRef.current(map);
  }, [aviationGeoJson, showGraticuleAndRuler, is3DView, isGlobe, webglFallbackReason]);

  // Smooth camera transitions
  useEffect(() => {
    const map = mapRef.current;
    if (!map || webglFallbackReason) return;
    try {
      map.flyTo({
        center: [viewState.longitude, viewState.latitude],
        zoom: viewState.zoom,
        pitch: is3DView ? viewState.pitch : 0,
        bearing: is3DView ? viewState.bearing : 0,
        duration: viewState.transitionDuration ?? 1000,
        essential: true,
      });
    } catch {
      // ignore
    }
  }, [viewState, is3DView, webglFallbackReason]);

  const depMeta = benchmarkData.flight_metadata?.departure;
  const destMeta = benchmarkData.flight_metadata?.destination;
  const depIcao = depMeta?.icao || 'RJBB';
  const destIcao = destMeta?.icao || 'RJTT';
  const depIata = depMeta?.iata || depIcao;
  const destIata = destMeta?.iata || destIcao;
  const depRwy = depMeta?.planned_runway || '24L';
  const destRwy = destMeta?.planned_runway || '34R';
  const trajWps = Array.isArray(benchmarkData.trajectory_4d) ? benchmarkData.trajectory_4d : [];
  const firstWp = trajWps[0];
  const lastWp = trajWps[trajWps.length - 1];

  const flyToFullRoute = () => {
    const view = computeSphericalRouteView(trajWps, isGlobe);
    onChangeViewState({
      ...view,
      pitch: is3DView ? view.pitch : 0,
      transitionDuration: 1100,
    });
  };

  const flyToDeparture = () => {
    onChangeViewState({
      longitude: firstWp ? firstWp.lon : 135.236,
      latitude: firstWp ? firstWp.lat : 34.435,
      zoom: depIcao === 'RJBB' ? 12.6 : 11.2,
      pitch: is3DView ? 52 : 0,
      bearing: depIcao === 'RJBB' ? 238 : 0,
      transitionDuration: 1100,
    });
  };

  const flyToArrival = () => {
    onChangeViewState({
      longitude: lastWp ? lastWp.lon : 139.788,
      latitude: lastWp ? lastWp.lat : 35.554,
      zoom: destIcao === 'RJTT' ? 12.4 : 11.2,
      pitch: is3DView ? 54 : 0,
      bearing: destIcao === 'RJTT' ? -23 : 0,
      transitionDuration: 1100,
    });
  };

  return (
    <div className="relative w-full h-full min-h-[400px] bg-[#09090b] overflow-hidden select-none">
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

          {/* Top Aviation Longitude Coordinate Ruler */}
          {showGraticuleAndRuler && lonTicks.length > 0 && (
            <div className="absolute top-0 left-9 right-0 h-5 bg-zinc-950/75 backdrop-blur-md border-b border-white/[0.08] pointer-events-none z-10">
              {lonTicks.map((t, i) => (
                <div
                  key={`lon-${i}`}
                  className="absolute top-0 bottom-0 -translate-x-1/2 flex flex-col items-center justify-between"
                  style={{ left: `${t.posPct}%` }}
                >
                  <span className="text-[9.5px] font-mono text-zinc-400 leading-none pt-0.5 tabular-nums">
                    {t.label}
                  </span>
                  <span className="w-px h-1.5 bg-[#64D2FF]/50" />
                </div>
              ))}
            </div>
          )}

          {/* Left Aviation Latitude Coordinate Ruler */}
          {showGraticuleAndRuler && latTicks.length > 0 && (
            <div className="absolute top-5 bottom-0 left-0 w-9 bg-zinc-950/75 backdrop-blur-md border-r border-white/[0.08] pointer-events-none z-10">
              {latTicks.map((t, i) => (
                <div
                  key={`lat-${i}`}
                  className="absolute left-0 right-0 -translate-y-1/2 flex items-center justify-end gap-0.5 pr-0.5"
                  style={{ top: `${t.posPct}%` }}
                >
                  <span className="text-[9px] font-mono text-zinc-400 leading-none tabular-nums">
                    {t.label}
                  </span>
                  <span className="h-px w-1.5 bg-[#64D2FF]/50" />
                </div>
              ))}
            </div>
          )}

          {/* Bottom-Left Live Cursor DMS/Decimal Coordinate & Basemap Readout */}
          <div className="absolute bottom-9 left-11 apple-pill-hud rounded-full px-3 py-1 text-[10.5px] font-mono flex items-center gap-2 pointer-events-none z-10 text-zinc-300 tabular-nums">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                basemapMode === 'CARTO_DARK' ? 'bg-[#30D158]' : 'bg-[#64D2FF]'
              }`}
            />
            {cursorCoord ? (
              <span>
                {formatDms(cursorCoord.lat, true)} {formatDms(cursorCoord.lon, false)}
                <span className="text-zinc-500 ml-1.5">
                  ({cursorCoord.lat.toFixed(2)}, {cursorCoord.lon.toFixed(2)})
                </span>
              </span>
            ) : (
              <span className="text-zinc-400">
                {isGlobe ? '3D Globe' : 'Flat Mercator'} •{' '}
                {basemapMode === 'CARTO_DARK' ? 'CartoDB Dark' : 'Offline Chart'}
              </span>
            )}
          </div>
        </>
      )}

      {/* Top Floating Camera & Projection Toolbar (offset below top ruler) */}
      <div
        className={`absolute ${
          showGraticuleAndRuler && !webglFallbackReason ? 'top-7 left-12' : 'top-3.5 left-3.5'
        } right-3.5 flex flex-wrap items-center justify-between gap-2 pointer-events-none z-10`}
      >
        {/* Left Camera Preset Pill Bar */}
        <div className="flex flex-wrap items-center gap-1 apple-pill-hud rounded-full p-1 pointer-events-auto">
          <button
            onClick={flyToFullRoute}
            className={`apple-press flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium ${
              viewState.zoom < 9
                ? 'bg-white/15 text-white shadow-sm'
                : 'text-zinc-300 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <Globe className="w-3.5 h-3.5 text-[#64D2FF]" />
            <span>
              Full Route ({depIata} ➔ {destIata})
            </span>
          </button>

          <button
            onClick={flyToDeparture}
            className={`apple-press flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium ${
              viewState.zoom >= 9 &&
              firstWp &&
              Math.abs(viewState.longitude - firstWp.lon) < 1.5
                ? 'bg-white/15 text-white shadow-sm'
                : 'text-zinc-300 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <PlaneTakeoff className="w-3.5 h-3.5 text-[#30D158]" />
            <span>
              {depIcao} ({depIcao === 'RJBB' && destIcao === 'RJTT' ? 'RWY 06L CLSD' : `RWY ${depRwy}`})
            </span>
          </button>

          <button
            onClick={flyToArrival}
            className={`apple-press flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium ${
              viewState.zoom >= 9 &&
              lastWp &&
              Math.abs(viewState.longitude - lastWp.lon) < 1.5
                ? 'bg-white/15 text-white shadow-sm'
                : 'text-zinc-300 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <PlaneLanding className="w-3.5 h-3.5 text-[#FF9F0A]" />
            <span>
              {destIcao} ({depIcao === 'RJBB' && destIcao === 'RJTT' ? 'RWY 34R CAT-1' : `RWY ${destRwy}`})
            </span>
          </button>
        </div>

        {/* Right Projection, Tilt, Grid/Ruler & Layer Toggles */}
        <div className="flex items-center gap-1 apple-pill-hud rounded-full p-1 pointer-events-auto">
          <button
            onClick={() => setIsGlobe((v) => !v)}
            className={`apple-press flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold ${
              isGlobe
                ? 'bg-[#0A84FF] text-white shadow-sm'
                : 'bg-white/10 text-zinc-200 hover:bg-white/15'
            }`}
            title="Switch between 3D Spherical Earth Globe and Flat Mercator Map"
          >
            {isGlobe ? <Globe className="w-3.5 h-3.5" /> : <MapIcon className="w-3.5 h-3.5" />}
            <span>{isGlobe ? '3D Globe' : 'Flat Map'}</span>
          </button>

          <button
            onClick={onToggle3DView}
            className={`apple-press flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium ${
              is3DView ? 'bg-white/15 text-white' : 'text-zinc-400 hover:text-zinc-200'
            }`}
            title="Toggle 3D Camera Pitch"
          >
            <Compass className="w-3.5 h-3.5 text-[#64D2FF]" />
            <span>{is3DView ? 'Pitch 3D' : 'Top 2D'}</span>
          </button>

          <button
            onClick={() => setShowGraticuleAndRuler((v) => !v)}
            className={`apple-press flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium ${
              showGraticuleAndRuler ? 'bg-white/15 text-white' : 'text-zinc-400 hover:text-zinc-200'
            }`}
            title="Toggle Lat/Lon Coordinate Grid & Edge Rulers"
          >
            <Grid3X3 className="w-3.5 h-3.5 text-[#64D2FF]" />
            <span>Lat/Lon</span>
          </button>

          <button
            onClick={() => setShowCorridorBuffer((v) => !v)}
            className={`apple-press flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium tabular-nums ${
              showCorridorBuffer ? 'bg-white/15 text-white' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Layers className="w-3.5 h-3.5 text-[#64D2FF]" />
            <span>±20 NM</span>
          </button>

          <button
            onClick={() => setShowWeatherHazards((v) => !v)}
            className={`apple-press flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium ${
              showWeatherHazards ? 'bg-white/15 text-[#FF9F0A]' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <CloudLightning className="w-3.5 h-3.5" />
            <span>SIGMETs</span>
          </button>
        </div>
      </div>

      {/* Compact Legend Pill (Bottom Right) */}
      <div className="absolute bottom-3.5 right-12 apple-pill-hud rounded-full px-3 py-1 text-[10.5px] flex flex-wrap items-center gap-3 pointer-events-none z-10">
        <div className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[#64D2FF] inline-block" />
          <span className="text-zinc-300">Great-Circle Route</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[#FF453A] inline-block" />
          <span className="text-zinc-300">Critical</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[#FF9F0A] inline-block" />
          <span className="text-zinc-300">Warning / SIGMET</span>
        </div>
        {showFilteredNoise && (
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#BF5AF2] inline-block" />
            <span className="text-[#BF5AF2] tabular-nums">
              Filtered ({benchmarkData.filtering_statistics?.filtered_noise_notams ?? 0})
            </span>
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
