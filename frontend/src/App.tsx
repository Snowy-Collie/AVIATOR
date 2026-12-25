import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  CloudRainWind,
  Upload,
  Eye,
  FileText,
  PanelLeftClose,
  PanelLeftOpen,
  Compass,
  ShieldAlert,
  Loader2,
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
import {
  computeSphericalRouteView,
  parseSimBriefPdfFileOffline,
} from './utils/simbriefPdfParser';

function computeRouteCamera(data: BenchmarkNH990Response, is3D: boolean): CameraViewState {
  const view = computeSphericalRouteView(data?.trajectory_4d || [], is3D);
  return {
    ...view,
    pitch: is3D ? view.pitch : 0,
    transitionDuration: 1000,
  };
}

export const App: React.FC = () => {
  const [benchmarkData, setBenchmarkData] = useState<BenchmarkNH990Response | null>(null);
  const [sampleCache, setSampleCache] = useState<BenchmarkNH990Response | null>(null);
  const [isParsingUpload, setIsParsingUpload] = useState<boolean>(false);
  const [uploadError, setUploadError] = useState<string>('');
  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);

  const getInitialRoute = (): 'EFB_APP' | 'PROJECT_OVERVIEW' => {
    return window.location.hash === '#/overview' ? 'PROJECT_OVERVIEW' : 'EFB_APP';
  };

  const [appMode, setAppMode] = useState<'EFB_APP' | 'PROJECT_OVERVIEW'>(getInitialRoute);

  useEffect(() => {
    const onHashChange = () => {
      if (window.location.hash === '#/overview') setAppMode('PROJECT_OVERVIEW');
      else if (window.location.hash === '#/efb') setAppMode('EFB_APP');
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
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [selectedNotam, setSelectedNotam] = useState<ParsedNotam | null>(null);
  const [activeModal, setActiveModal] = useState<'NONE' | 'WEATHER_TURNAROUND' | 'SANDBOX_UPLOAD'>('NONE');

  const [viewState, setViewState] = useState<CameraViewState>({
    longitude: 0,
    latitude: 35,
    zoom: 2.2,
    pitch: 45,
    bearing: 0,
    transitionDuration: 900,
  });

  const loadSampleFlight = async (openIntoWorkspace = true) => {
    if (sampleCache) {
      if (openIntoWorkspace) {
        setBenchmarkData(sampleCache);
        setSelectedNotam(null);
        setViewState(computeRouteCamera(sampleCache, is3DView));
      }
      return sampleCache;
    }

    setIsParsingUpload(true);
    setUploadError('');
    try {
      try {
        const nhResp = await fetch('/api/benchmark/nh990');
        if (nhResp.ok) {
          const nhJson = await nhResp.json();
          setSampleCache(nhJson);
          if (openIntoWorkspace) {
            setBenchmarkData(nhJson);
            setSelectedNotam(null);
            setViewState(computeRouteCamera(nhJson, is3DView));
          }
          return nhJson;
        }
      } catch {
        // Fallback to pre-bundled offline JSON
      }
      const nhFallback = await fetch('./fallback_data/nh990.json');
      const nhJson = await nhFallback.json();
      setSampleCache(nhJson);
      if (openIntoWorkspace) {
        setBenchmarkData(nhJson);
        setSelectedNotam(null);
        setViewState(computeRouteCamera(nhJson, is3DView));
      }
      return nhJson;
    } catch (err) {
      console.error('Failed to load sample flight:', err);
      setUploadError('Unable to load sample flight dataset.');
      return null;
    } finally {
      setIsParsingUpload(false);
    }
  };

  // Load sample data lazily only if user explicitly navigates to Project Overview website
  useEffect(() => {
    if (appMode === 'PROJECT_OVERVIEW' && !sampleCache && !benchmarkData) {
      loadSampleFlight(false);
    }
  }, [appMode]);

  const handleIngestPdfFile = async (file: File) => {
    if (!file) return;
    setIsParsingUpload(true);
    setUploadError('');
    try {
      const parsed = await parseSimBriefPdfFileOffline(file);
      setBenchmarkData(parsed);
      setSelectedNotam(null);
      setShowFilteredNoise(false);
      setViewState(computeRouteCamera(parsed, is3DView));
    } catch (err: any) {
      console.error('PDF parse failed:', err);
      setUploadError(
        err?.message || 'Unable to parse PDF. Please select a valid SimBrief LIDO OFP PDF.'
      );
    } finally {
      setIsParsingUpload(false);
    }
  };

  const handleSelectNotam = (notam: ParsedNotam) => {
    setSelectedNotam(notam);
    if (appMode !== 'EFB_APP') navigateToMode('EFB_APP');

    const g = notam.geometry_3d;
    let targetLon = viewState.longitude;
    let targetLat = viewState.latitude;
    let targetZoom = 10.8;

    if (g.coordinates) {
      targetLon = g.coordinates.lon;
      targetLat = g.coordinates.lat;
      targetZoom = g.type === 'AIRPORT_FACILITY' ? 11.4 : 10.6;
    } else if (g.center) {
      targetLon = g.center.lon;
      targetLat = g.center.lat;
      targetZoom = 10.6;
    } else if (g.vertices && g.vertices.length > 0) {
      targetLon = g.vertices[0].lon;
      targetLat = g.vertices[0].lat;
      targetZoom = 8.8;
    } else if (
      notam.location_icao === benchmarkData?.flight_metadata?.departure?.icao &&
      benchmarkData?.trajectory_4d?.length
    ) {
      targetLon = benchmarkData.trajectory_4d[0].lon;
      targetLat = benchmarkData.trajectory_4d[0].lat;
      targetZoom = 11.2;
    } else if (
      notam.location_icao === benchmarkData?.flight_metadata?.destination?.icao &&
      benchmarkData?.trajectory_4d?.length
    ) {
      const last = benchmarkData.trajectory_4d[benchmarkData.trajectory_4d.length - 1];
      targetLon = last.lon;
      targetLat = last.lat;
      targetZoom = 11.2;
    } else {
      return;
    }

    setViewState({
      longitude: targetLon,
      latitude: targetLat,
      zoom: targetZoom,
      pitch: is3DView ? 54 : 0,
      bearing: 0,
      transitionDuration: 1000,
    });
  };

  // Standalone Official Project Overview Website (`#/overview`)
  if (appMode === 'PROJECT_OVERVIEW') {
    const overviewData = benchmarkData || sampleCache;
    if (!overviewData) {
      return (
        <div className="flex flex-col items-center justify-center h-screen w-screen bg-zinc-950 text-zinc-200">
          <AviatorLogo size={40} className="animate-pulse mb-3" />
          <div className="text-xs text-zinc-400">Loading Project Overview...</div>
        </div>
      );
    }
    return (
      <LandingShowcase
        benchmarkData={overviewData}
        onLaunchEfb={() => navigateToMode('EFB_APP')}
      />
    );
  }

  // Upload-First Minimalist Aviation Launch Screen (when no PDF is loaded yet)
  if (!benchmarkData) {
    return (
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDraggingFile(true);
        }}
        onDragLeave={() => setIsDraggingFile(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDraggingFile(false);
          const f = e.dataTransfer.files?.[0];
          if (f) handleIngestPdfFile(f);
        }}
        className="flex flex-col items-center justify-center h-screen w-screen bg-[#09090b] text-zinc-100 px-6 select-none relative overflow-hidden"
      >
        {/* Subtle Radial Avionics Glow */}
        <div
          className="pointer-events-none absolute inset-0 opacity-40"
          style={{
            background:
              'radial-gradient(600px circle at 50% 35%, rgba(10, 132, 255, 0.14), transparent 70%)',
          }}
        />

        <div className="relative z-10 w-full max-w-lg flex flex-col items-center text-center">
          <div className="flex items-center gap-3 mb-3">
            <AviatorLogo size={42} />
            <div className="text-left">
              <h1 className="text-xl font-bold tracking-tight text-white">AVIATOR EFB</h1>
              <p className="text-xs text-zinc-400">4D Flight Route &amp; Smart NOTAM Briefing</p>
            </div>
          </div>

          {/* Primary Dropzone Card */}
          <label
            className={`mt-6 w-full cursor-pointer rounded-3xl border-2 border-dashed p-10 transition-all flex flex-col items-center justify-center gap-3 ${
              isDraggingFile
                ? 'border-[#64D2FF] bg-[#0A84FF]/10 scale-[1.01]'
                : 'border-white/[0.12] bg-white/[0.025] hover:border-white/[0.24] hover:bg-white/[0.045]'
            }`}
          >
            {isParsingUpload ? (
              <>
                <Loader2 className="w-9 h-9 text-[#64D2FF] animate-spin" />
                <div className="text-sm font-semibold text-white">
                  Parsing 4D Trajectory &amp; Filtering NOTAMs...
                </div>
                <div className="text-xs text-zinc-400">
                  100% offline extraction • Flight Log, SIGMETs, METAR/TAF, NOTAM Bulletin
                </div>
              </>
            ) : (
              <>
                <div className="w-12 h-12 rounded-2xl bg-[#0A84FF]/15 border border-[#0A84FF]/30 flex items-center justify-center">
                  <Upload className="w-5 h-5 text-[#64D2FF]" />
                </div>
                <div className="text-sm font-semibold text-white">
                  Drop SimBrief OFP PDF here, or click to browse
                </div>
                <div className="text-xs text-zinc-400 max-w-sm leading-relaxed">
                  Supports any global SimBrief LIDO Operational Flight Plan PDF — parses 4D route,
                  weather hazards, and filters irrelevant NOTAM clutter completely offline.
                </div>
                <span className="mt-2 inline-flex items-center gap-2 px-5 py-2 rounded-full bg-[#0A84FF] hover:bg-[#0A84FF]/90 text-xs font-semibold text-white shadow-sm">
                  <FileText className="w-3.5 h-3.5" />
                  <span>Select SimBrief OFP PDF</span>
                </span>
              </>
            )}
            <input
              type="file"
              accept=".pdf,application/pdf"
              disabled={isParsingUpload}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleIngestPdfFile(f);
                e.target.value = '';
              }}
              className="hidden"
            />
          </label>

          {uploadError && (
            <div className="mt-4 w-full px-4 py-2.5 rounded-xl bg-[#FF453A]/12 border border-[#FF453A]/30 text-xs text-red-200 flex items-center gap-2 text-left">
              <ShieldAlert className="w-4 h-4 text-[#FF453A] shrink-0" />
              <span>{uploadError}</span>
            </div>
          )}

          {/* Subtle Secondary Actions */}
          <div className="mt-6 flex items-center gap-4 text-xs text-zinc-500">
            <button
              onClick={() => loadSampleFlight(true)}
              disabled={isParsingUpload}
              className="hover:text-zinc-200 transition-colors inline-flex items-center gap-1.5"
            >
              <Compass className="w-3.5 h-3.5 text-[#64D2FF]" />
              <span>Load sample flight (NH 990 • KIX ➔ HND)</span>
            </button>
            <span className="text-zinc-700">•</span>
            <button
              onClick={() => navigateToMode('PROJECT_OVERVIEW')}
              className="hover:text-zinc-200 transition-colors"
            >
              Project Overview
            </button>
          </div>
        </div>
      </div>
    );
  }

  const stats = benchmarkData.filtering_statistics;
  const meta = benchmarkData.flight_metadata;
  const totalNm =
    meta.total_distance_nm ||
    benchmarkData.trajectory_4d?.[0]?.remaining_distance_nm ||
    0;

  // Clean, Minimalist Operational 3D EFB Cockpit Workspace (`#/efb`)
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={() => setIsDraggingFile(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingFile(false);
        const f = e.dataTransfer.files?.[0];
        if (f && f.name.toLowerCase().endsWith('.pdf')) {
          handleIngestPdfFile(f);
        }
      }}
      className="flex flex-col h-screen w-screen bg-[#09090b] text-zinc-100 overflow-hidden select-none tabular-nums relative"
    >
      {/* Drag-Drop Overlay when dropping a new PDF onto an active flight */}
      {isDraggingFile && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center pointer-events-none">
          <div className="rounded-3xl border-2 border-dashed border-[#64D2FF] bg-zinc-950/90 px-10 py-8 text-center">
            <Upload className="w-8 h-8 text-[#64D2FF] mx-auto mb-2" />
            <div className="text-sm font-semibold text-white">Drop SimBrief OFP PDF to load new flight</div>
          </div>
        </div>
      )}

      {/* Slim Single-Row Aviation Top Navigation Bar (48px) */}
      <header className="h-12 flex items-center justify-between gap-3 px-3.5 bg-zinc-950/90 backdrop-blur-2xl border-b border-white/[0.08] shrink-0 z-20">
        {/* Left: Sidebar Toggle + Brand + Flight Telemetry */}
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            onClick={() => setSidebarOpen((v) => !v)}
            className="apple-press p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.10] text-zinc-300"
            title={sidebarOpen ? 'Hide NOTAM Briefing Drawer' : 'Show NOTAM Briefing Drawer'}
          >
            {sidebarOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
          </button>

          <button
            onClick={() => setBenchmarkData(null)}
            className="flex items-center gap-2 hover:opacity-90 transition-opacity"
            title="Return to Flight Upload Screen"
          >
            <AviatorLogo size={24} />
            <span className="text-xs font-bold tracking-tight text-white hidden sm:inline">AVIATOR</span>
          </button>

          <div className="h-4 w-px bg-white/[0.10] hidden sm:block" />

          <div className="flex items-center gap-2 min-w-0 text-xs font-mono truncate">
            <span className="px-1.5 py-0.5 rounded bg-white/[0.08] text-[#64D2FF] font-semibold text-[11px]">
              {meta.flight_number_iata}
            </span>
            <span className="text-zinc-200 font-medium truncate">
              {meta.departure.icao}/{meta.departure.planned_runway} ➔ {meta.destination.icao}/{meta.destination.planned_runway}
            </span>
            <span className="hidden lg:inline text-zinc-500">
              • FL{meta.aircraft.cruise_fl} • {totalNm.toLocaleString()} NM • ALTN {meta.alternate.icao}
            </span>
          </div>
        </div>

        {/* Center: Clean 4D Filter Toggle */}
        <div className="flex items-center p-0.5 rounded-full bg-black/60 border border-white/[0.08]">
          <button
            onClick={() => setShowFilteredNoise(false)}
            className={`apple-press flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold ${
              !showFilteredNoise
                ? 'bg-zinc-800 text-white border border-white/10'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 text-[#30D158]" />
            <span>Relevant ({stats.kept_relevant_notams})</span>
            <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-[#30D158]/20 text-[#30D158]">
              -{stats.noise_reduction_percentage}%
            </span>
          </button>

          <button
            onClick={() => setShowFilteredNoise(true)}
            className={`apple-press flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold ${
              showFilteredNoise
                ? 'bg-[#BF5AF2] text-white'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>All ({stats.total_raw_notams})</span>
          </button>
        </div>

        {/* Right: Minimal Action Pills */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => setActiveModal('WEATHER_TURNAROUND')}
            className="apple-press flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium bg-white/[0.06] hover:bg-white/[0.11] text-zinc-200 border border-white/[0.08]"
          >
            <CloudRainWind className="w-3.5 h-3.5 text-[#FF9F0A]" />
            <span className="hidden md:inline">Weather</span>
          </button>

          <button
            onClick={() => setActiveModal('SANDBOX_UPLOAD')}
            className="apple-press flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-semibold bg-[#0A84FF] hover:bg-[#0A84FF]/90 text-white"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Upload PDF</span>
          </button>
        </div>
      </header>

      {/* Clean EFB Cockpit Workspace */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {sidebarOpen && (
          <AlarmsSidebar
            keptNotams={benchmarkData.kept_notams}
            filteredNotams={benchmarkData.filtered_notams}
            selectedNotam={selectedNotam}
            onSelectNotam={handleSelectNotam}
          />
        )}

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
          if (customList.length > 0) handleSelectNotam(customList[0]);
        }}
        onUploadPdfSuccess={(newData) => {
          setBenchmarkData(newData);
          setSelectedNotam(null);
          setShowFilteredNoise(false);
          setViewState(computeRouteCamera(newData, is3DView));
        }}
      />
    </div>
  );
};

export default App;
