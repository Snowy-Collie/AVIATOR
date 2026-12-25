import React, { useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Activity,
  Maximize2,
  Minimize2,
  ZoomIn,
  ZoomOut,
  X,
} from 'lucide-react';
import { ParsedNotam, Waypoint3D } from '../types/aviation';

interface VerticalProfileProps {
  waypoints: Waypoint3D[];
  keptNotams: ParsedNotam[];
  filteredNotams: ParsedNotam[];
  selectedNotam: ParsedNotam | null;
  onSelectNotam: (notam: ParsedNotam) => void;
  showFilteredNoise: boolean;
}

export const VerticalProfile: React.FC<VerticalProfileProps> = ({
  waypoints,
  keptNotams,
  selectedNotam,
  onSelectNotam,
}) => {
  const [isCollapsed, setIsCollapsed] = useState<boolean>(false);
  const [isExpandedModal, setIsExpandedModal] = useState<boolean>(false);
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  if (!waypoints || waypoints.length < 2) return null;

  const depIdent = waypoints[0].ident;
  const destIdent = waypoints[waypoints.length - 1].ident;
  const totalDistNm = Math.max(
    1,
    waypoints[0].remaining_distance_nm ||
      waypoints.reduce((acc, w) => acc + (w.leg_distance_nm || 0), 0) ||
      389
  );

  const maxWpAlt = Math.max(...waypoints.map((w) => w.altitude_ft || 0), 30000);
  const maxFl = Math.round(maxWpAlt / 100);
  const maxAltFt = Math.max(44000, Math.ceil((maxWpAlt + 5000) / 5000) * 5000);

  let critMoraWp = waypoints[0];
  for (const w of waypoints) {
    if ((w.mora_ft || 0) > (critMoraWp.mora_ft || 0)) {
      critMoraWp = w;
    }
  }

  const baseW = isExpandedModal ? 1280 : 1040;
  const svgW = Math.round(baseW * zoomLevel);
  const svgH = isExpandedModal ? 380 : 148;
  const padL = 52;
  const padR = 26;
  const padT = isExpandedModal ? 34 : 20;
  const padB = isExpandedModal ? 34 : 24;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const xForDist = (dNm: number) =>
    padL + (Math.min(Math.max(dNm, 0), totalDistNm) / totalDistNm) * plotW;
  const yForAlt = (altFt: number) =>
    padT + plotH - (Math.min(Math.max(altFt, 0), maxAltFt) / maxAltFt) * plotH;

  const wpPoints = useMemo(() => {
    let runningCum = 0;
    return waypoints.map((w, idx) => {
      let cumDist: number;
      if (idx === 0) {
        cumDist = 0;
      } else if (idx === waypoints.length - 1) {
        cumDist = totalDistNm;
      } else if (
        typeof w.remaining_distance_nm === 'number' &&
        w.remaining_distance_nm > 0 &&
        w.remaining_distance_nm <= totalDistNm
      ) {
        cumDist = totalDistNm - w.remaining_distance_nm;
      } else {
        runningCum += w.leg_distance_nm || totalDistNm / waypoints.length;
        cumDist = Math.min(totalDistNm, runningCum);
      }
      return {
        ...w,
        cumDist: Math.round(cumDist),
        x: xForDist(cumDist),
        y: yForAlt(w.altitude_ft),
        yUpper: yForAlt(w.altitude_ft + 2000),
        yLower: yForAlt(Math.max(0, w.altitude_ft - 2000)),
        yMora: yForAlt(w.mora_ft || 0),
      };
    });
  }, [waypoints, totalDistNm, svgW, svgH, maxAltFt]);

  const linePointsStr = wpPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPointsStr = `${wpPoints[0].x.toFixed(1)},${yForAlt(0).toFixed(1)} ${linePointsStr} ${wpPoints[
    wpPoints.length - 1
  ].x.toFixed(1)},${yForAlt(0).toFixed(1)}`;
  const upperEnvStr = wpPoints.map((p) => `${p.x.toFixed(1)},${p.yUpper.toFixed(1)}`).join(' ');
  const lowerEnvRevStr = [...wpPoints]
    .reverse()
    .map((p) => `${p.x.toFixed(1)},${p.yLower.toFixed(1)}`)
    .join(' ');
  const bufferPolygonPoints = `${upperEnvStr} ${lowerEnvRevStr}`;
  const moraAreaStr = `${wpPoints[0].x.toFixed(1)},${yForAlt(0).toFixed(1)} ${wpPoints
    .map((p) => `${p.x.toFixed(1)},${p.yMora.toFixed(1)}`)
    .join(' ')} ${wpPoints[wpPoints.length - 1].x.toFixed(1)},${yForAlt(0).toFixed(1)}`;

  // Clean non-overlapping waypoint label selection (scales naturally as user zooms in!)
  const minLabelSpacingPx = isExpandedModal ? 72 : 84;
  const shownLabelIndices = new Set<number>([0, wpPoints.length - 1]);
  let lastLabelX = wpPoints[0].x;
  for (let i = 1; i < wpPoints.length - 1; i++) {
    const p = wpPoints[i];
    const isKey = p.ident === 'TOC' || p.ident === 'TOD';
    if (
      (isKey && p.x - lastLabelX >= 42) ||
      (p.x - lastLabelX >= minLabelSpacingPx && wpPoints[wpPoints.length - 1].x - p.x >= 56)
    ) {
      shownLabelIndices.add(i);
      lastLabelX = p.x;
    }
  }

  // Up to 2 clean endpoint hazard markers (Departure / Destination CRITICAL/WARNING) — zero clutter!
  const depThreat = keptNotams.find(
    (n) =>
      n.location_icao === depIdent &&
      (n.filter_result.threat_level === 'CRITICAL' || n.filter_result.threat_level === 'WARNING')
  );
  const destThreat = keptNotams.find(
    (n) =>
      n.location_icao === destIdent &&
      (n.filter_result.threat_level === 'CRITICAL' || n.filter_result.threat_level === 'WARNING')
  );

  const hoveredWp = hoverIdx !== null ? wpPoints[hoverIdx] : null;

  const handleSvgMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * svgW;
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < wpPoints.length; i++) {
      const d = Math.abs(wpPoints[i].x - relX);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    setHoverIdx(bestIdx);
  };

  const renderChartSvg = (expanded: boolean) => (
    <div
      ref={scrollContainerRef}
      className={`overflow-x-auto overflow-y-hidden ${expanded ? 'px-5 py-4' : 'px-3 py-1.5'}`}
    >
      <svg
        width={svgW}
        height={svgH}
        viewBox={`0 0 ${svgW} ${svgH}`}
        style={{ minWidth: expanded ? '100%' : '100%' }}
        onMouseMove={handleSvgMouseMove}
        onMouseLeave={() => setHoverIdx(null)}
        className="block bg-zinc-950/80 rounded-xl border border-white/[0.06] cursor-crosshair"
      >
        <defs>
          <linearGradient id={`fpArea-${expanded ? 'lg' : 'sm'}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0A84FF" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#0A84FF" stopOpacity="0.0" />
          </linearGradient>
          <linearGradient id={`moraArea-${expanded ? 'lg' : 'sm'}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FF9F0A" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#FF9F0A" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* Horizontal Altitude Grid Lines */}
        {[0, 10000, 20000, 30000, maxWpAlt]
          .filter((v, idx, arr) => v >= 0 && v <= maxAltFt && arr.indexOf(v) === idx)
          .sort((a, b) => a - b)
          .map((alt) => {
            const y = yForAlt(alt);
            return (
              <g key={alt}>
                <line
                  x1={padL}
                  y1={y}
                  x2={svgW - padR}
                  y2={y}
                  stroke={alt === maxWpAlt ? 'rgba(100, 210, 255, 0.22)' : 'rgba(255, 255, 255, 0.06)'}
                  strokeDasharray={alt === maxWpAlt ? '4 4' : undefined}
                  strokeWidth={1}
                />
                <text
                  x={padL - 8}
                  y={y + 3}
                  textAnchor="end"
                  className="fill-zinc-500 font-mono text-[9px]"
                >
                  {alt === 0 ? 'GND' : `FL${Math.round(alt / 100)}`}
                </text>
              </g>
            );
          })}

        {/* MORA Terrain Floor */}
        <polygon points={moraAreaStr} fill={`url(#moraArea-${expanded ? 'lg' : 'sm'})`} />

        {/* Flight Path Area Gradient */}
        <polygon points={areaPointsStr} fill={`url(#fpArea-${expanded ? 'lg' : 'sm'})`} />

        {/* ±2,000 ft Vertical Safety Envelope Band */}
        <polygon
          points={bufferPolygonPoints}
          fill="rgba(100, 210, 255, 0.10)"
          stroke="rgba(100, 210, 255, 0.28)"
          strokeWidth={1}
        />

        {/* Departure / Destination Active Threat Bars (clean, clickable, non-overlapping) */}
        {depThreat && (
          <g className="cursor-pointer" onClick={() => onSelectNotam(depThreat)}>
            <rect
              x={padL}
              y={yForAlt(5000)}
              width={Math.max(14, plotW * 0.025)}
              height={yForAlt(0) - yForAlt(5000)}
              fill={depThreat.filter_result.threat_level === 'CRITICAL' ? 'rgba(255,69,58,0.32)' : 'rgba(255,159,10,0.28)'}
              stroke={
                selectedNotam?.notam_id === depThreat.notam_id
                  ? '#ffffff'
                  : depThreat.filter_result.threat_level === 'CRITICAL'
                  ? '#FF453A'
                  : '#FF9F0A'
              }
              strokeWidth={1.2}
              rx={2}
            />
          </g>
        )}
        {destThreat && (
          <g className="cursor-pointer" onClick={() => onSelectNotam(destThreat)}>
            <rect
              x={svgW - padR - Math.max(14, plotW * 0.025)}
              y={yForAlt(5000)}
              width={Math.max(14, plotW * 0.025)}
              height={yForAlt(0) - yForAlt(5000)}
              fill={destThreat.filter_result.threat_level === 'CRITICAL' ? 'rgba(255,69,58,0.34)' : 'rgba(255,159,10,0.28)'}
              stroke={
                selectedNotam?.notam_id === destThreat.notam_id
                  ? '#ffffff'
                  : destThreat.filter_result.threat_level === 'CRITICAL'
                  ? '#FF453A'
                  : '#FF9F0A'
              }
              strokeWidth={1.2}
              rx={2}
            />
          </g>
        )}

        {/* Main 4D Altitude Trajectory */}
        <polyline fill="none" stroke="#64D2FF" strokeWidth={expanded ? 2.8 : 2.2} points={linePointsStr} />

        {/* Waypoint Nodes & Labels */}
        {wpPoints.map((p, idx) => {
          const showLabel = shownLabelIndices.has(idx);
          const isHovered = hoverIdx === idx;
          return (
            <g key={`${p.sequence}-${p.ident}`}>
              <circle
                cx={p.x}
                cy={p.y}
                r={isHovered ? 5 : p.ident === 'TOC' || p.ident === 'TOD' ? 3.5 : 2.5}
                fill={
                  idx === 0 || idx === wpPoints.length - 1
                    ? '#30D158'
                    : p.ident === 'TOC' || p.ident === 'TOD'
                    ? '#FF9F0A'
                    : '#64D2FF'
                }
                stroke="#09090b"
                strokeWidth={1.2}
              />
              {showLabel && (
                <>
                  <text
                    x={p.x}
                    y={Math.max(p.y - 8, 12)}
                    textAnchor="middle"
                    className="fill-zinc-200 font-mono text-[8.5px] font-semibold"
                  >
                    {p.ident.length > 9 ? p.ident.slice(0, 7) : p.ident}
                  </text>
                  <text
                    x={p.x}
                    y={svgH - 7}
                    textAnchor="middle"
                    className="fill-zinc-500 font-mono text-[8px]"
                  >
                    {p.cumDist}
                  </text>
                </>
              )}
            </g>
          );
        })}

        {/* Interactive Hover Crosshair */}
        {hoveredWp && (
          <g className="pointer-events-none">
            <line
              x1={hoveredWp.x}
              y1={padT}
              x2={hoveredWp.x}
              y2={svgH - padB}
              stroke="rgba(100, 210, 255, 0.55)"
              strokeWidth={1}
              strokeDasharray="3 3"
            />
            <circle cx={hoveredWp.x} cy={hoveredWp.y} r={5.5} fill="none" stroke="#ffffff" strokeWidth={1.5} />
          </g>
        )}
      </svg>
    </div>
  );

  const zoomControls = (
    <div className="flex items-center gap-1">
      <button
        onClick={() => setZoomLevel((z) => Math.max(1, Number((z / 1.5).toFixed(2))))}
        disabled={zoomLevel <= 1}
        className="apple-press p-1 rounded-md bg-white/[0.05] hover:bg-white/[0.12] disabled:opacity-30 text-zinc-300"
        title="Zoom Out Profile"
      >
        <ZoomOut className="w-3.5 h-3.5" />
      </button>
      {[1, 2, 4].map((z) => (
        <button
          key={z}
          onClick={() => setZoomLevel(z)}
          className={`apple-press px-1.5 py-0.5 rounded-md text-[10px] font-mono ${
            Math.abs(zoomLevel - z) < 0.25
              ? 'bg-[#0A84FF]/30 text-[#64D2FF] border border-[#0A84FF]/40'
              : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.06]'
          }`}
        >
          {z}×
        </button>
      ))}
      <button
        onClick={() => setZoomLevel((z) => Math.min(6, Number((z * 1.5).toFixed(2))))}
        disabled={zoomLevel >= 6}
        className="apple-press p-1 rounded-md bg-white/[0.05] hover:bg-white/[0.12] disabled:opacity-30 text-zinc-300"
        title="Zoom In Profile"
      >
        <ZoomIn className="w-3.5 h-3.5" />
      </button>
    </div>
  );

  return (
    <>
      <div className="bg-zinc-950/90 backdrop-blur-2xl border-t border-white/[0.08] select-none tabular-nums shrink-0">
        {/* Compact Aviation Header Strip */}
        <div className="flex items-center justify-between gap-2 px-3.5 py-1.5 border-b border-white/[0.05]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-tight text-zinc-200 shrink-0">
              <Activity className="w-3.5 h-3.5 text-[#64D2FF]" />
              <span>Vertical Profile</span>
            </div>
            <span className="text-[11px] font-mono text-zinc-400 truncate">
              {depIdent} ➔ {destIdent} • {totalDistNm.toLocaleString()} NM • FL{maxFl} • MORA{' '}
              {(critMoraWp.mora_ft || 0).toLocaleString()} ft ({critMoraWp.ident})
            </span>
            {hoveredWp && (
              <span className="hidden lg:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#0A84FF]/15 border border-[#0A84FF]/30 text-[10.5px] font-mono text-[#64D2FF] shrink-0">
                <span>{hoveredWp.ident}</span>
                <span>•</span>
                <span>{hoveredWp.cumDist} NM</span>
                <span>•</span>
                <span>FL{hoveredWp.flight_level}</span>
                <span>•</span>
                <span>{hoveredWp.eto_utc.slice(11, 16)}Z</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!isCollapsed && zoomControls}
            <button
              onClick={() => setIsExpandedModal(true)}
              className="apple-press flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/[0.06] hover:bg-white/[0.12] text-[10.5px] text-zinc-200"
              title="Expand Full-Size Vertical Profile"
            >
              <Maximize2 className="w-3 h-3 text-[#64D2FF]" />
              <span className="hidden sm:inline">Expand</span>
            </button>
            <button
              onClick={() => setIsCollapsed((v) => !v)}
              className="apple-press p-1 rounded-md bg-white/[0.05] hover:bg-white/[0.12] text-zinc-400 hover:text-zinc-100"
              title={isCollapsed ? 'Show Profile' : 'Hide Profile'}
            >
              {isCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {!isCollapsed && renderChartSvg(false)}
      </div>

      {/* Full-Size Interactive Vertical Profile Modal */}
      {isExpandedModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-6 select-none tabular-nums">
          <div className="apple-glass rounded-3xl w-full max-w-6xl flex flex-col overflow-hidden animate-apple-sheet border border-white/[0.12]">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/[0.08] bg-zinc-950/60">
              <div className="flex items-center gap-3">
                <Activity className="w-4 h-4 text-[#64D2FF]" />
                <div>
                  <div className="text-sm font-semibold text-white">
                    4D Vertical Profile — {depIdent} ➔ {destIdent} ({totalDistNm.toLocaleString()} NM)
                  </div>
                  <div className="text-[11px] font-mono text-zinc-400">
                    Max Cruise FL{maxFl} ({(maxFl * 100).toLocaleString()} ft) • ±2,000 ft Corridor • Critical MORA{' '}
                    {(critMoraWp.mora_ft || 0).toLocaleString()} ft at {critMoraWp.ident}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-3">
                {zoomControls}
                <button
                  onClick={() => setIsExpandedModal(false)}
                  className="apple-press flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-xs text-zinc-200"
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span>Dock</span>
                </button>
                <button
                  onClick={() => setIsExpandedModal(false)}
                  className="apple-press p-1.5 rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-zinc-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {renderChartSvg(true)}

            {/* Live Crosshair Telemetry Bar */}
            <div className="px-5 py-3 bg-zinc-950/70 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
              {hoveredWp ? (
                <div className="flex flex-wrap items-center gap-4 text-zinc-200">
                  <span>
                    <span className="text-zinc-500">WPT:</span>{' '}
                    <strong className="text-[#64D2FF]">{hoveredWp.ident}</strong> ({hoveredWp.airway_or_procedure})
                  </span>
                  <span>
                    <span className="text-zinc-500">DIST:</span> {hoveredWp.cumDist} NM
                  </span>
                  <span>
                    <span className="text-zinc-500">ALT:</span> FL{hoveredWp.flight_level} (
                    {hoveredWp.altitude_ft.toLocaleString()} ft)
                  </span>
                  <span>
                    <span className="text-zinc-500">MORA:</span> {(hoveredWp.mora_ft || 0).toLocaleString()} ft
                  </span>
                  <span>
                    <span className="text-zinc-500">ETO:</span> {hoveredWp.eto_utc.slice(11, 16)}Z
                  </span>
                  <span>
                    <span className="text-zinc-500">GS:</span> {hoveredWp.ground_speed_kt} kt
                  </span>
                </div>
              ) : (
                <span className="text-zinc-500">
                  Hover across the cross-section to inspect waypoint altitude, MORA, ETO, and ground speed. Use 1×/2×/4× zoom to inspect climb or approach detail.
                </span>
              )}
              <div className="flex items-center gap-3 text-[11px] text-zinc-400">
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-0.5 bg-[#64D2FF] inline-block" /> Trajectory
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2 bg-[#FF9F0A]/30 border border-[#FF9F0A]/60 inline-block rounded-sm" /> MORA Floor
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
