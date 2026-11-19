import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  CloudRainWind,
  Upload,
  Eye,
  CheckCircle2,
  ArrowLeft,
} from 'lucide-react';
import {
  BenchmarkNH990Response,
  CameraViewState,
  ParsedNotam,
} from './types/aviation';
import { MapViewport } from './components/MapViewport';
import { AlarmsSidebar } from './components/AlarmsSidebar';
import { VerticalProfile } from './components/VerticalProfile';
import { OperationalModals } from './components/OperationalModals';
import { AviatorLogo } from './components/AviatorLogo';
import { LandingShowcase } from './components/LandingShowcase';

export const App: React.FC = () => {
  const [benchmarkData, setBenchmarkData] = useState<BenchmarkNH990Response | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [dataSourceMode, setDataSourceMode] = useState<'FASTAPI_LIVE' | 'STATIC_FALLBACK'>('FASTAPI_LIVE');

  // Distinct Hash Routing: '#/overview' (Standalone Official Project Website) vs '#/efb' (Pure 3D EFB Cockpit)
  const getInitialRoute = (): 'EFB_APP' | 'PROJECT_OVERVIEW' => {
    const h = window.location.hash;
    if (h === '#/overview') return 'PROJECT_OVERVIEW';
    return 'EFB_APP';
  };

  const [appMode, setAppMode] = useState<'EFB_APP' | 'PROJECT_OVERVIEW'>(getInitialRoute);

  useEffect(() => {
    const onHashChange = () => {
      if (window.location.hash === '#/overview') {
        setAppMode('PROJECT_OVERVIEW');
      } else if (window.location.hash === '#/efb') {
        setAppMode('EFB_APP');
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigateToMode = (mode: 'EFB_APP' | 'PROJECT_OVERVIEW') => {
    window.location.hash = mode === 'PROJECT_OVERVIEW' ? '#/overview' : '#/efb';
    setAppMode(mode);
  };

  // Interactive EFB View States
  const [showFilteredNoise, setShowFilteredNoise] = useState<boolean>(false);
  const [is3DView, setIs3DView] = useState<boolean>(true);
  const [selectedNotam, setSelectedNotam] = useState<ParsedNotam | null>(null);
  const [activeModal, setActiveModal] = useState<'NONE' | 'WEATHER_TURNAROUND' | 'SANDBOX_UPLOAD'>('NONE');

  const [viewState, setViewState] = useState<CameraViewState>({
    longitude: 137.55,
    latitude: 34.45,
    zoom: 6.4,
    pitch: 52,
    bearing: -15,
    transitionDuration: 1100,
  });

  useEffect(() => {
    const loadAllData = async () => {
      setLoading(true);
      try {
        const nhResp = await fetch('/api/benchmark/nh990');
        if (nhResp.ok) {
          const nhJson = await nhResp.json();
          setBenchmarkData(nhJson);
          setDataSourceMode('FASTAPI_LIVE');
          setLoading(false);
          return;
        }
      } catch {
        // Fallback to static pre-bundled JSON
      }

      try {
        const nhFallback = await fetch('./fallback_data/nh990.json');
        const nhJson = await nhFallback.json();
        setBenchmarkData(nhJson);
        setDataSourceMode('STATIC_FALLBACK');
      } catch (err) {
        console.error('Failed to load fallback benchmark data:', err);
      } finally {
        setLoading(false);
      }
    };
    loadAllData();
  }, []);

  const handleSelectNotam = (notam: ParsedNotam) => {
    setSelectedNotam(notam);
    if (appMode !== 'EFB_APP') {
      navigateToMode('EFB_APP');
    }

    const g = notam.geometry_3d;
    let targetLon = 137.55;
    let targetLat = 34.45;
    let targetZoom = 11.8;

    if (g.coordinates) {
      targetLon = g.coordinates.lon;
      targetLat = g.coordinates.lat;
      targetZoom = g.type === 'AIRPORT_FACILITY' ? 12.8 : 11.5;
    } else if (g.center) {
      targetLon = g.center.lon;
      targetLat = g.center.lat;
      targetZoom = 12.2;
    } else if (g.vertices && g.vertices.length > 0) {
      targetLon = g.vertices[0].lon;
      targetLat = g.vertices[0].lat;
      targetZoom = 9.2;
    } else if (g.centerline_coordinates && g.centerline_coordinates.length > 0) {
      targetLon = g.centerline_coordinates[0].lon;
      targetLat = g.centerline_coordinates[0].lat;
      targetZoom = 12.5;
    } else if (notam.location_icao === 'RJBB') {
      targetLon = 135.236;
      targetLat = 34.435;
      targetZoom = 12.8;
    } else if (notam.location_icao === 'RJTT') {
      targetLon = 139.788;
      targetLat = 35.554;
      targetZoom = 12.6;
    } else if (notam.location_icao === 'RJSN') {
      targetLon = 139.111;
      targetLat = 37.955;
      targetZoom = 12.4;
    }

    setViewState({
      longitude: targetLon,
      latitude: targetLat,
      zoom: targetZoom,
      pitch: is3DView ? 58 : 0,
      bearing: notam.location_icao === 'RJBB' ? 238 : -15,
      transitionDuration: 1200,
    });
  };

  if (loading || !benchmarkData) {
    return (
      <div className="flex flex-col items-center justify-center h-screen w-screen bg-zinc-950 text-zinc-100">
        <AviatorLogo size={48} className="animate-pulse mb-4" />
        <div className="text-sm font-semibold tracking-tight text-white">
          Initializing AVIATOR 4D Spatial NOTAM Intelligence...
        </div>
        <div className="text-xs text-zinc-400 mt-1 tabular-nums">
          Loading SimBrief OFP NH 990 (RJBB ➔ RJTT) &amp; 467 3D NOTAM Geometries
        </div>
      </div>
    );
  }

  // Standalone Official Project Overview Website (`#/overview`)
  if (appMode === 'PROJECT_OVERVIEW') {
    return (
      <LandingShowcase
        benchmarkData={benchmarkData}
        onLaunchEfb={() => navigateToMode('EFB_APP')}
      />
    );
  }

  const stats = benchmarkData.filtering_statistics;
  const meta = benchmarkData.flight_metadata;

  // Pure Operational 3D EFB Cockpit Workspace (`#/efb`)
  return (
    <div className="flex flex-col h-screen w-screen bg-zinc-950 text-zinc-100 overflow-hidden select-none tabular-nums">
      {/* Apple HIG Translucent EFB Top Navigation Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-2 bg-zinc-900/75 backdrop-blur-2xl border-b border-white/[0.08] shrink-0 z-20">
        {/* Left: Subtle Back to Website Link + Brand Identity + Flight Telemetry */}
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigateToMode('PROJECT_OVERVIEW')}
            className="apple-press flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.10] border border-white/[0.08] text-[11px] font-medium text-zinc-300 hover:text-white"
            title="View Official Project Overview Website"
          >
            <ArrowLeft className="w-3 h-3 text-[#64D2FF]" />
            <span>Project Website</span>
          </button>

          <div className="flex items-center gap-2.5">
            <AviatorLogo size={30} />
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold tracking-tight text-white">AVIATOR EFB</span>
                <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-white/[0.08] text-[#64D2FF]">
                  {meta.flight_number_iata}
                </span>
                <span className="hidden sm:inline-block text-[10px] font-mono text-zinc-400">
                  {meta.aircraft.model} • {meta.aircraft.tail_registration}
                </span>
              </div>
              <div className="text-[10.5px] font-mono text-zinc-400 tabular-nums">
                {meta.departure.icao}/{meta.departure.planned_runway} ({meta.departure.std_out_hhmm}) ➔{' '}
                {meta.destination.icao}/{meta.destination.planned_runway} ({meta.destination.on_hhmm}) • ALTN{' '}
                {meta.alternate.icao} • FL{meta.aircraft.cruise_fl}
              </div>
            </div>
          </div>
        </div>

        {/* Center Hero Control: Tactile iPadOS Segmented Control for 92.08% Noise Reduction */}
        <div className="flex items-center p-1 rounded-full bg-black/55 border border-white/[0.08] shadow-inner">
          <button
            onClick={() => setShowFilteredNoise(false)}
            className={`apple-press flex items-center gap-2 px-3.5 py-1 rounded-full text-xs font-semibold ${
              !showFilteredNoise
                ? 'bg-zinc-800 text-white shadow-sm border border-white/10'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 text-[#30D158]" />
            <span>Smart 4D Filter ({stats.kept_relevant_notams})</span>
            <span className="px-2 py-0.2 rounded-full text-[10px] font-mono bg-[#30D158]/20 text-[#30D158]">
              {stats.noise_reduction_percentage}% Reduced
            </span>
          </button>

          <button
            onClick={() => setShowFilteredNoise(true)}
            className={`apple-press flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-semibold ${
              showFilteredNoise
                ? 'bg-[#BF5AF2] text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Raw Briefing ({stats.total_raw_notams})</span>
          </button>
        </div>

        {/* Right: Operational Sheets & Engine Status */}
        <div className="flex items-center gap-2">
          <span className="hidden 2xl:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-medium bg-white/[0.04] text-zinc-400 border border-white/[0.07]">
            <CheckCircle2 className="w-3 h-3 text-[#30D158]" />
            <span>{dataSourceMode === 'FASTAPI_LIVE' ? 'FastAPI 4D Engine' : 'Offline Static Bundle'}</span>
          </span>

          <button
            onClick={() => setActiveModal('WEATHER_TURNAROUND')}
            className="apple-press flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium bg-white/[0.06] hover:bg-white/[0.11] text-zinc-100 border border-white/[0.10]"
          >
            <CloudRainWind className="w-3.5 h-3.5 text-[#FF9F0A]" />
            <span>WX &amp; Turnaround ({meta.aircraft.tail_registration})</span>
          </button>

          <button
            onClick={() => setActiveModal('SANDBOX_UPLOAD')}
            className="apple-press flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium bg-[#0A84FF] hover:bg-[#0A84FF]/90 text-white shadow-sm"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>PDF Upload &amp; Sandbox</span>
          </button>
        </div>
      </header>

      {/* Pure 3D EFB Cockpit Workspace */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        <AlarmsSidebar
          keptNotams={benchmarkData.kept_notams}
          filteredNotams={benchmarkData.filtered_notams}
          selectedNotam={selectedNotam}
          onSelectNotam={handleSelectNotam}
        />

        <div className="flex flex-col flex-1 min-w-0 h-full overflow-hidden">
          <div className="flex-1 min-h-0 relative">
            <MapViewport
              benchmarkData={benchmarkData}
              showFilteredNoise={showFilteredNoise}
              is3DView={is3DView}
              onToggle3DView={() => setIs3DView((v) => !v)}
              selectedNotam={selectedNotam}
              onSelectNotam={handleSelectNotam}
              viewState={viewState}
              onChangeViewState={setViewState}
            />
          </div>

          <VerticalProfile
            waypoints={benchmarkData.trajectory_4d}
            keptNotams={benchmarkData.kept_notams}
            filteredNotams={benchmarkData.filtered_notams}
            selectedNotam={selectedNotam}
            onSelectNotam={handleSelectNotam}
            showFilteredNoise={showFilteredNoise}
          />
        </div>
      </div>

      {/* Weather + Turnaround & Live PDF/Sandbox Modals */}
      <OperationalModals
        activeModal={activeModal}
        onClose={() => setActiveModal('NONE')}
        weatherSummary={benchmarkData.weather_analysis.airport_weather_summary}
        compoundAlerts={benchmarkData.weather_analysis.compound_risk_alerts}
        turnaroundAnalysis={benchmarkData.turnaround_analysis}
        onInjectCustomNotams={(customList) => {
          if (customList.length > 0) {
            handleSelectNotam(customList[0]);
          }
        }}
        onUploadPdfSuccess={(newData) => {
          setBenchmarkData(newData);
        }}
      />
    </div>
  );
};

export default App;
