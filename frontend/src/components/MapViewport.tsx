import React, { Component, ErrorInfo, ReactNode, useEffect, useRef, useState } from 'react';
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

// Inline offline fallback dark style so MapLibre + Deck.gl 3D volumes always render even with zero internet
const OFFLINE_DARK_FALLBACK_STYLE: any = {
  version: 8,
  name: 'AVIATOR Offline Dark Avionics Basemap',
  sources: {},
  layers: [
    {
      id: 'background',
      type: 'background',
      paint: {
        'background-color': '#09090b',
      },
    },
  ],
};

const ALT_EXAGGERATION_REGIONAL = 3.2;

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
  const [hoverInfo, setHoverInfo] = useState<{
    x: number;
    y: number;
    title: string;
    subtitle: string;
    badge?: string;
  } | null>(null);

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    let switchedToFallback = false;

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: DARK_BASEMAP_STYLE,
      center: [viewState.longitude, viewState.latitude],
      zoom: viewState.zoom,
      pitch: viewState.pitch,
      bearing: viewState.bearing,
      maxPitch: 75,
      attributionControl: false,
    });

    // If remote CartoDB dark style fails (e.g. offline mode in .exe), switch seamlessly to inline dark style
    map.on('error', (e: any) => {
      if (!switchedToFallback && e && (e.error?.status || e.error?.message?.includes('Failed to fetch') || e.error?.message?.includes('style'))) {
        switchedToFallback = true;
        try {
          map.setStyle(OFFLINE_DARK_FALLBACK_STYLE);
        } catch {
          // ignore
        }
      }
    });

    const overlay = new MapboxOverlay({
      interleaved: false,
      layers: [],
    });

    map.addControl(overlay as unknown as maplibregl.IControl);
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');

    mapRef.current = map;
    deckOverlayRef.current = overlay;

    // Trigger resize on next tick so Electron window dimensions are always locked in
    const timer = setTimeout(() => {
      map.resize();
    }, 150);

    return () => {
      clearTimeout(timer);
      map.remove();
      mapRef.current = null;
      deckOverlayRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!mapRef.current) return;
    mapRef.current.flyTo({
      center: [viewState.longitude, viewState.latitude],
      zoom: viewState.zoom,
      pitch: is3DView ? viewState.pitch : 0,
      bearing: is3DView ? viewState.bearing : 0,
      duration: viewState.transitionDuration ?? 1100,
      essential: true,
    });
  }, [viewState, is3DView]);

  useEffect(() => {
    if (!deckOverlayRef.current || !benchmarkData) return;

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
        data: wps.filter(
          (w) =>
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

    deckOverlayRef.current.setProps({ layers });
  }, [
    benchmarkData,
    showFilteredNoise,
    is3DView,
    selectedNotam,
    showWeatherHazards,
    showCorridorBuffer,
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
      {/* MapLibre + Deck.gl Canvas */}
      <div
        ref={mapContainerRef}
        className="w-full h-full min-h-[400px]"
        style={{ backgroundColor: '#09090b' }}
      />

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
