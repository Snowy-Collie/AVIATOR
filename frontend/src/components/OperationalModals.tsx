import React, { useEffect, useState } from 'react';
import {
  CloudRainWind,
  Upload,
  Sparkles,
  X,
  CheckCircle2,
  ShieldAlert,
  Plane,
} from 'lucide-react';
import {
  CompoundRiskAlert,
  ParsedNotam,
  TurnaroundAnalysis,
} from '../types/aviation';
import {
  analyzeCustomNotamTextOffline,
  parseSimBriefPdfFileOffline,
} from '../utils/simbriefPdfParser';

interface OperationalModalsProps {
  activeModal: 'NONE' | 'WEATHER_TURNAROUND' | 'SANDBOX_UPLOAD';
  onClose: () => void;
  weatherSummary: Record<string, any>;
  compoundAlerts: CompoundRiskAlert[];
  turnaroundAnalysis: TurnaroundAnalysis;
  onInjectCustomNotams: (notams: ParsedNotam[]) => void;
  onUploadPdfSuccess: (data: any) => void;
}

export const OperationalModals: React.FC<OperationalModalsProps> = ({
  activeModal,
  onClose,
  weatherSummary,
  compoundAlerts,
  turnaroundAnalysis,
  onInjectCustomNotams,
  onUploadPdfSuccess,
}) => {
  const [schedTurnaroundMin, setSchedTurnaroundMin] = useState<number>(
    turnaroundAnalysis.scheduled_turnaround_minutes || 55
  );
  const [extraInboundDelayMin, setExtraInboundDelayMin] = useState<number>(0);

  useEffect(() => {
    setSchedTurnaroundMin(turnaroundAnalysis.scheduled_turnaround_minutes || 55);
    setExtraInboundDelayMin(0);
  }, [turnaroundAnalysis.tail_registration, turnaroundAnalysis.scheduled_turnaround_minutes]);

  const [customRawText, setCustomRawText] = useState<string>(
    'B2478/26\n20-21 24 26-28 1400/2330\nRWY 06L/24R CLSD DUE TO MAINT\n\nJ1827/26\nREDL FOR RWY 16L/34R PARTLY U/S\nLIGHTING SYSTEM CAT-2,3 FOR RWY 34R DOWNGRADED TO CAT-1'
  );
  const [customLocationIcao, setCustomLocationIcao] = useState<string>('RJTT');
  const [customRefTime, setCustomRefTime] = useState<string>('2026-09-21T00:07:00Z');
  const [sandboxResults, setSandboxResults] = useState<ParsedNotam[]>([]);
  const [isAnalyzingText, setIsAnalyzingText] = useState<boolean>(false);
  const [pdfUploadStatus, setPdfUploadStatus] = useState<string>('');
  const [pdfUploadError, setPdfUploadError] = useState<string>('');

  if (activeModal === 'NONE') return null;

  const baseDelay = turnaroundAnalysis.total_expected_inbound_delay_minutes + extraInboundDelayMin;
  const minReqTurnaround = turnaroundAnalysis.minimum_required_turnaround_minutes || 45;
  const availGroundMin = schedTurnaroundMin - baseDelay;
  const netMarginMin = availGroundMin - minReqTurnaround;
  const projectedDepartureDelay = Math.max(0, -netMarginMin);

  const handleAnalyzeCustomText = async () => {
    setIsAnalyzingText(true);
    try {
      const resp = await fetch('/api/analyze/notam-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          raw_notam_text: customRawText,
          location_icao: customLocationIcao,
          reference_time_utc: customRefTime,
          tail_registration: turnaroundAnalysis.tail_registration || 'N321SB',
          scheduled_turnaround_minutes: schedTurnaroundMin,
        }),
      });
      if (resp.ok) {
        const data = await resp.json();
        setSandboxResults(data.parsed_notams || []);
        onInjectCustomNotams(data.parsed_notams || []);
        return;
      }
    } catch {
      // Fallback to built-in offline parser
    } finally {
      setIsAnalyzingText(false);
    }

    const offlineParsed = analyzeCustomNotamTextOffline(
      customRawText,
      customLocationIcao,
      customRefTime
    );
    setSandboxResults(offlineParsed);
    onInjectCustomNotams(offlineParsed);
  };

  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPdfUploadError('');
    setPdfUploadStatus(`Parsing ${file.name} via Offline 4D SimBrief PDF Engine...`);
    try {
      const parsed = await parseSimBriefPdfFileOffline(file);
      onUploadPdfSuccess(parsed);
      const dep = parsed.flight_metadata?.departure?.icao || 'ORIG';
      const dst = parsed.flight_metadata?.destination?.icao || 'DEST';
      setPdfUploadStatus(
        `Loaded ${parsed.flight_metadata?.flight_number_iata || ''} (${dep} ➔ ${dst}) — ${
          parsed.upload_info?.parsed_pages || 0
        } pages, ${parsed.trajectory_4d.length} waypoints, ${
          parsed.filtering_statistics.total_raw_notams
        } NOTAMs ➔ ${parsed.filtering_statistics.kept_relevant_notams} relevant (${
          parsed.filtering_statistics.noise_reduction_percentage
        }% noise reduced).`
      );
    } catch (err: any) {
      console.error('PDF parse error:', err);
      setPdfUploadStatus('');
      setPdfUploadError(
        err?.message || 'Failed to parse PDF. Please upload a SimBrief LIDO OFP briefing PDF.'
      );
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-md p-4 select-none">
      <div className="apple-glass rounded-3xl max-w-4xl w-full max-h-[88vh] flex flex-col overflow-hidden animate-apple-sheet tabular-nums">
        {/* Modal Sheet Header */}
        <div className="flex items-center justify-between px-6 py-4 bg-white/[0.03] border-b border-white/[0.08]">
          <div className="flex items-center gap-2.5">
            {activeModal === 'WEATHER_TURNAROUND' ? (
              <>
                <CloudRainWind className="w-5 h-5 text-[#FF9F0A]" />
                <h2 className="text-sm font-semibold tracking-tight text-white">
                  Compound Weather × NOTAM Risk &amp; Tail {turnaroundAnalysis.tail_registration} Turnaround Simulator
                </h2>
              </>
            ) : (
              <>
                <Sparkles className="w-5 h-5 text-[#64D2FF]" />
                <h2 className="text-sm font-semibold tracking-tight text-white">
                  Live SimBrief OFP PDF Ingestion & Custom NOTAM Translator Sandbox
                </h2>
              </>
            )}
          </div>
          <button
            onClick={onClose}
            className="apple-press p-1.5 rounded-full bg-white/[0.07] text-zinc-400 hover:text-white hover:bg-white/[0.14]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-6 text-xs">
          {activeModal === 'WEATHER_TURNAROUND' && (
            <>
              {/* Section 1: Compound Operational Risk Alerts */}
              <div>
                <h3 className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#FF453A] mb-3 flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4" />
                  <span>Compound Weather × NOTAM Operational Hazards</span>
                </h3>
                <div className="space-y-3">
                  {compoundAlerts.map((alert) => (
                    <div
                      key={alert.alert_id}
                      className={`p-4 rounded-2xl border ${
                        alert.severity === 'CRITICAL'
                          ? 'bg-[#FF453A]/[0.07] border-[#FF453A]/35'
                          : 'bg-[#FF9F0A]/[0.06] border-[#FF9F0A]/30'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1.5">
                        <span
                          className={`px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.04em] rounded-full ${
                            alert.severity === 'CRITICAL'
                              ? 'bg-[#FF453A] text-white'
                              : 'bg-[#FF9F0A] text-zinc-950 font-bold'
                          }`}
                        >
                          {alert.severity} • {alert.airport_icao}
                        </span>
                      </div>
                      <h4 className="text-sm font-semibold text-white tracking-tight mb-2.5">
                        {alert.title}
                      </h4>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
                        <div className="bg-black/45 p-3 rounded-xl border border-white/[0.07]">
                          <div className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[#64D2FF] mb-1">
                            Weather Triggers (METAR / TAF / SIGMET)
                          </div>
                          <ul className="list-disc list-inside space-y-1 text-zinc-300 text-[11px]">
                            {alert.weather_triggers.map((wt, i) => (
                              <li key={i}>{wt}</li>
                            ))}
                          </ul>
                        </div>
                        <div className="bg-black/45 p-3 rounded-xl border border-white/[0.07]">
                          <div className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[#FF9F0A] mb-1">
                            Intersecting Active NOTAMs
                          </div>
                          <ul className="list-disc list-inside space-y-1 text-zinc-300 text-[11px]">
                            {alert.notam_triggers.map((nt, i) => (
                              <li key={i}>{nt}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                      <div className="text-[11.5px] text-[#30D158] bg-[#30D158]/10 border border-[#30D158]/25 rounded-xl p-2.5">
                        <strong className="font-semibold">PIC / Dispatch Action:</strong>{' '}
                        {alert.operational_recommendation}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Section 2: Interactive Tail N321SB Turnaround Buffer Simulator */}
              <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-4">
                <div className="flex items-center justify-between mb-3.5">
                  <div className="flex items-center gap-2">
                    <Plane className="w-4 h-4 text-[#64D2FF]" />
                    <h3 className="text-xs font-semibold uppercase tracking-[0.04em] text-white">
                      Tail {turnaroundAnalysis.tail_registration} ({turnaroundAnalysis.aircraft_type}) Turnaround Buffer Simulator
                    </h3>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-[0.04em] ${
                      projectedDepartureDelay >= 15
                        ? 'bg-[#FF453A]/20 text-[#FF453A] border border-[#FF453A]/35'
                        : projectedDepartureDelay > 0
                        ? 'bg-[#FF9F0A]/20 text-[#FF9F0A] border border-[#FF9F0A]/35'
                        : 'bg-[#30D158]/20 text-[#30D158] border border-[#30D158]/35'
                    }`}
                  >
                    {projectedDepartureDelay >= 15
                      ? 'HIGH DELAY PROPAGATION RISK'
                      : projectedDepartureDelay > 0
                      ? 'MODERATE BUFFER EROSION'
                      : 'ADEQUATE TURNAROUND BUFFER'}
                  </span>
                </div>

                {/* Sliders */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                  <div className="bg-black/45 p-3.5 rounded-xl border border-white/[0.07]">
                    <div className="flex justify-between text-xs mb-1.5">
                      <span className="text-zinc-300">Scheduled Ground Turnaround Window:</span>
                      <span className="font-mono font-semibold text-[#64D2FF]">{schedTurnaroundMin} min</span>
                    </div>
                    <input
                      type="range"
                      min={35}
                      max={110}
                      value={schedTurnaroundMin}
                      onChange={(e) => setSchedTurnaroundMin(Number(e.target.value))}
                      className="w-full accent-[#0A84FF]"
                    />
                    <div className="flex justify-between text-[10px] text-zinc-500 mt-1">
                      <span>35m (Tight)</span>
                      <span>Min Required: {minReqTurnaround}m</span>
                      <span>110m (Relaxed)</span>
                    </div>
                  </div>

                  <div className="bg-black/45 p-3.5 rounded-xl border border-white/[0.07]">
                    <div className="flex justify-between text-xs mb-1.5">
                      <span className="text-zinc-300">Additional Preceding Leg Inbound Delay:</span>
                      <span className="font-mono font-semibold text-[#FF9F0A]">+{extraInboundDelayMin} min</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={60}
                      value={extraInboundDelayMin}
                      onChange={(e) => setExtraInboundDelayMin(Number(e.target.value))}
                      className="w-full accent-[#FF9F0A]"
                    />
                    <div className="flex justify-between text-[10px] text-zinc-500 mt-1">
                      <span>+0m (OFP Baseline: +36m)</span>
                      <span>+30m</span>
                      <span>+60m</span>
                    </div>
                  </div>
                </div>

                {/* KPI Metrics Row */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-3.5">
                  <div className="p-3 rounded-xl bg-black/45 border border-white/[0.07]">
                    <div className="text-[10px] text-zinc-400">Cumulative Inbound Delay</div>
                    <div className="text-base font-mono font-semibold text-[#FF9F0A] mt-0.5">
                      +{baseDelay} min
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-black/45 border border-white/[0.07]">
                    <div className="text-[10px] text-zinc-400">Min A321 Turnaround Time</div>
                    <div className="text-base font-mono font-semibold text-zinc-100 mt-0.5">
                      {minReqTurnaround} min
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-black/45 border border-white/[0.07]">
                    <div className="text-[10px] text-zinc-400">Effective Ground Available</div>
                    <div className="text-base font-mono font-semibold text-[#64D2FF] mt-0.5">
                      {availGroundMin} min
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-black/45 border border-white/[0.07]">
                    <div className="text-[10px] text-zinc-400">Projected Next-Leg Delay</div>
                    <div
                      className={`text-base font-mono font-semibold mt-0.5 ${
                        projectedDepartureDelay > 0 ? 'text-[#FF453A]' : 'text-[#30D158]'
                      }`}
                    >
                      +{projectedDepartureDelay} min
                    </div>
                  </div>
                </div>

                {/* Delay Contributors Breakdown */}
                <div className="space-y-1.5">
                  {turnaroundAnalysis.delay_contributors.map((dc, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between text-[11px] bg-black/35 px-3 py-2 rounded-xl border border-white/[0.05]"
                    >
                      <span className="text-zinc-300">{dc.factor}</span>
                      <span className="font-mono font-semibold text-[#FF9F0A]">
                        +{dc.delay_minutes} min
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Section 3: Raw Airport METAR & TAF Briefing */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {Object.values(weatherSummary).map((ap: any) => (
                  <div
                    key={ap.icao}
                    className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.08] space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-semibold text-[#64D2FF]">
                        {ap.icao} ({ap.iata})
                      </span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/[0.07] text-zinc-300">
                        {ap.role}
                      </span>
                    </div>
                    <div className="font-mono text-[10.5px] text-[#30D158] bg-black/50 p-2.5 rounded-xl border border-white/[0.05]">
                      {ap.metar}
                    </div>
                    <div className="font-mono text-[10px] text-zinc-400 bg-black/50 p-2.5 rounded-xl border border-white/[0.05]">
                      {ap.taf}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {activeModal === 'SANDBOX_UPLOAD' && (
            <>
              {/* Live SimBrief OFP PDF Upload Box */}
              <div className="p-5 rounded-2xl bg-white/[0.03] border border-white/[0.08]">
                <h3 className="text-xs font-semibold uppercase tracking-[0.04em] text-[#64D2FF] mb-1 flex items-center gap-1.5">
                  <Upload className="w-4 h-4" />
                  <span>1. Live SimBrief LIDO OFP PDF Upload (/api/analyze/pdf)</span>
                </h3>
                <p className="text-[11px] text-zinc-400 mb-3.5">
                  Upload any SimBrief LIDO Operational Flight Plan PDF (e.g.,{' '}
                  <code className="text-[#64D2FF] font-mono">RJBBRJTT_PDF_1789941272.99891715.pdf</code>) to parse
                  4D waypoints, weather, and NOTAMs offline via PyMuPDF.
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="apple-press cursor-pointer inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#0A84FF] hover:bg-[#0A84FF]/90 text-white font-semibold text-xs shadow-sm">
                    <Upload className="w-4 h-4" />
                    <span>Select SimBrief OFP PDF...</span>
                    <input
                      type="file"
                      accept=".pdf,application/pdf"
                      onChange={handlePdfUpload}
                      className="hidden"
                    />
                  </label>
                  {pdfUploadStatus && (
                    <span className="text-xs text-[#30D158] flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>{pdfUploadStatus}</span>
                    </span>
                  )}
                  {pdfUploadError && (
                    <span className="text-xs text-[#FF453A] flex items-center gap-1.5">
                      <ShieldAlert className="w-4 h-4 shrink-0" />
                      <span>{pdfUploadError}</span>
                    </span>
                  )}
                </div>
              </div>

              {/* Custom Raw NOTAM Parser & Translator Sandbox */}
              <div className="p-5 rounded-2xl bg-white/[0.03] border border-white/[0.08] space-y-3.5">
                <h3 className="text-xs font-semibold uppercase tracking-[0.04em] text-[#FF9F0A] flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4" />
                  <span>2. Custom Raw NOTAM Parser, Schedule Evaluator & ICAO Translator (/api/analyze/notam-text)</span>
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] uppercase tracking-[0.04em] text-zinc-400 mb-1">
                      Airport / FIR Location ICAO
                    </label>
                    <input
                      type="text"
                      value={customLocationIcao}
                      onChange={(e) => setCustomLocationIcao(e.target.value.toUpperCase())}
                      className="w-full bg-black/50 border border-white/[0.10] rounded-xl px-3 py-1.5 text-xs font-mono text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase tracking-[0.04em] text-zinc-400 mb-1">
                      Reference Evaluation Time (UTC ISO-8601)
                    </label>
                    <input
                      type="text"
                      value={customRefTime}
                      onChange={(e) => setCustomRefTime(e.target.value)}
                      className="w-full bg-black/50 border border-white/[0.10] rounded-xl px-3 py-1.5 text-xs font-mono text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] uppercase tracking-[0.04em] text-zinc-400 mb-1">
                    Raw Telegraphic NOTAM Text (Supports Coordinates, Polygons, Circles, Runway/Taxiway/ILS)
                  </label>
                  <textarea
                    rows={5}
                    value={customRawText}
                    onChange={(e) => setCustomRawText(e.target.value)}
                    className="w-full bg-black/50 border border-white/[0.10] rounded-xl p-3 font-mono text-xs text-[#FF9F0A] focus:outline-none focus:border-[#0A84FF]"
                  />
                </div>

                <button
                  onClick={handleAnalyzeCustomText}
                  disabled={isAnalyzingText}
                  className="apple-press px-4 py-2 rounded-full bg-[#FF9F0A] hover:bg-[#FF9F0A]/90 text-zinc-950 font-semibold text-xs shadow-sm"
                >
                  {isAnalyzingText
                    ? 'Parsing & Translating...'
                    : 'Run 4D Parser & Plain-English Translator'}
                </button>

                {sandboxResults.length > 0 && (
                  <div className="space-y-2.5 pt-2">
                    <div className="text-[11px] font-semibold text-[#30D158]">
                      Parsed {sandboxResults.length} NOTAM(s):
                    </div>
                    {sandboxResults.map((sr, i) => (
                      <div
                        key={i}
                        className="p-3.5 rounded-xl bg-black/50 border border-white/[0.08] space-y-1.5 select-text"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-semibold text-white">
                            {sr.notam_id} ({sr.location_icao}) — {sr.category}
                          </span>
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-[#0A84FF]/20 text-[#64D2FF]">
                            {sr.filter_result?.threat_level} | Geom: {sr.geometry_3d.type}
                          </span>
                        </div>
                        <div className="text-xs text-[#30D158] font-medium">
                          {sr.plain_english_translation}
                        </div>
                        <div className="text-[11px] text-zinc-400">
                          {sr.filter_result?.temporal_reason}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
