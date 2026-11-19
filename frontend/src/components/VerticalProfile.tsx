import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Activity } from 'lucide-react';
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
  filteredNotams,
  selectedNotam,
  onSelectNotam,
  showFilteredNoise,
}) => {
  const [isCollapsed, setIsCollapsed] = useState<boolean>(false);

  const totalDistNm = 389;
  const maxAltFt = 44000;
  const svgW = 1040;
  const svgH = 188;
  const padL = 56;
  const padR = 28;
  const padT = 22;
  const padB = 28;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const xForDist = (dNm: number) =>
    padL + (Math.min(Math.max(dNm, 0), totalDistNm) / totalDistNm) * plotW;
  const yForAlt = (altFt: number) =>
    padT + plotH - (Math.min(Math.max(altFt, 0), maxAltFt) / maxAltFt) * plotH;

  const wpPoints = waypoints.map((w) => {
    const cumDist = totalDistNm - w.remaining_distance_nm;
    return {
      ...w,
      cumDist,
      x: xForDist(cumDist),
      y: yForAlt(w.altitude_ft),
      yUpper: yForAlt(w.altitude_ft + 2000),
      yLower: yForAlt(Math.max(0, w.altitude_ft - 2000)),
    };
  });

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

  // Carefully positioned callout blocks with staggered labelYOffset so ZERO labels collide
  const profileBlocks: Array<{
    id: string;
    label: string;
    xStartNm: number;
    xEndNm: number;
    lowerFt: number;
    upperFt: number;
    labelYFt: number;
    color: string;
    stroke: string;
    pillFill: string;
    notam?: ParsedNotam;
    isFilteredNoise?: boolean;
  }> = [
    {
      id: 'B2478/26',
      label: 'RJBB RWY 06L/24R CLSD',
      xStartNm: 0,
      xEndNm: 18,
      lowerFt: 0,
      upperFt: 4500,
      labelYFt: 8200,
      color: 'rgba(255, 159, 10, 0.25)',
      stroke: '#FF9F0A',
      pillFill: '#27272a',
      notam: keptNotams.find((n) => n.notam_id === 'B2478/26'),
    },
    {
      id: 'TC_DUJUAN',
      label: 'TC DUJUAN 75NM CB Shield (Tops FL550)',
      xStartNm: 162,
      xEndNm: 232,
      lowerFt: 2000,
      upperFt: 42500,
      labelYFt: 25500, // Placed cleanly inside mid-altitude of the shield, well below FL350 TOC/MENUR
      color: 'rgba(255, 69, 58, 0.12)',
      stroke: 'rgba(255, 69, 58, 0.65)',
      pillFill: '#291415',
    },
    {
      id: 'P4383/26',
      label: 'P4383/26 Higashifuji Firing (13,900 FT — Safely Below FL350)',
      xStartNm: 242,
      xEndNm: 282,
      lowerFt: 0,
      upperFt: 13900,
      labelYFt: 9500,
      color: 'rgba(191, 90, 242, 0.18)',
      stroke: '#BF5AF2',
      pillFill: '#231729',
      notam: filteredNotams.find((n) => n.notam_id === 'P4383/26'),
      isFilteredNoise: true,
    },
    {
      id: 'LOW_DRONES',
      label: 'Urban Drones <1,000 FT (Filtered)',
      xStartNm: 295,
      xEndNm: 338,
      lowerFt: 0,
      upperFt: 2200,
      labelYFt: 4500,
      color: 'rgba(161, 161, 170, 0.18)',
      stroke: '#71717a',
      pillFill: '#18181b',
      notam: filteredNotams.find((n) => n.notam_id === 'J1896/26'),
      isFilteredNoise: true,
    },
    {
      id: 'J1827/26',
      label: 'RJTT RWY 34R CAT-1 Downgrade',
      xStartNm: 368,
      xEndNm: 389,
      lowerFt: 0,
      upperFt: 5200,
      labelYFt: 12200, // Staggered higher so it never collides with Urban Drones or RJTT label
      color: 'rgba(255, 69, 58, 0.35)',
      stroke: '#FF453A',
      pillFill: '#311313',
      notam: keptNotams.find((n) => n.notam_id === 'J1827/26'),
    },
  ];

  return (
    <div className="bg-zinc-900/80 backdrop-blur-2xl border-t border-white/[0.08] select-none tabular-nums">
      {/* Header Bar */}
      <div className="flex items-center justify-between px-4 py-1.5 bg-zinc-950/60 border-b border-white/[0.06]">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64D2FF]">
            <Activity className="w-3.5 h-3.5" />
            <span>4D Vertical Profile Cross-Section (0 NM RJBB ➔ 389 NM RJTT • ±2,000 FT Corridor)</span>
          </div>
          <span className="hidden md:inline-block text-[11px] text-zinc-400">
            Cruise <strong className="text-zinc-200 font-medium">FL350 (35,000 FT)</strong> • Critical MORA{' '}
            <strong className="text-zinc-200 font-medium">4,200 FT</strong> at DOPDA
          </span>
        </div>

        <button
          onClick={() => setIsCollapsed((v) => !v)}
          className="apple-press flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-zinc-300"
        >
          <span>{isCollapsed ? 'Expand Profile' : 'Collapse'}</span>
          {isCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* Collapsible Apple-Styled SVG Chart */}
      {!isCollapsed && (
        <div className="px-3.5 py-2 overflow-x-auto">
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="w-full h-40 min-w-[760px] bg-zinc-950/70 rounded-xl border border-white/[0.06]"
          >
            <defs>
              <linearGradient id="flightProfileAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#0A84FF" stopOpacity="0.24" />
                <stop offset="100%" stopColor="#0A84FF" stopOpacity="0.0" />
              </linearGradient>
            </defs>

            {/* Subtle Apple Grid Hairlines */}
            {[0, 10000, 20000, 30000, 35000, 40000].map((alt) => {
              const y = yForAlt(alt);
              return (
                <g key={alt}>
                  <line
                    x1={padL}
                    y1={y}
                    x2={svgW - padR}
                    y2={y}
                    stroke={alt === 35000 ? 'rgba(100, 210, 255, 0.25)' : 'rgba(255, 255, 255, 0.06)'}
                    strokeDasharray={alt === 35000 ? '4 4' : undefined}
                    strokeWidth={1}
                  />
                  <text
                    x={padL - 8}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-zinc-400 font-mono text-[9px]"
                  >
                    {alt === 0 ? 'GND' : `FL${alt / 100}`}
                  </text>
                </g>
              );
            })}

            {/* Eased Area Gradient Under Flight Path */}
            <polygon points={areaPointsStr} fill="url(#flightProfileAreaGrad)" />

            {/* Vertical Hazard Blocks with Staggered Non-Overlapping Pill Callouts */}
            {profileBlocks.map((b) => {
              const x1 = xForDist(b.xStartNm);
              const x2 = xForDist(b.xEndNm);
              const yTop = yForAlt(b.upperFt);
              const yBot = yForAlt(b.lowerFt);
              const yLabel = yForAlt(b.labelYFt);
              const cx = Math.min(Math.max((x1 + x2) / 2, padL + 75), svgW - padR - 85);
              const isSel = selectedNotam && b.notam && selectedNotam.notam_id === b.notam.notam_id;
              const pillWidth = b.label.length * 4.9 + 14;

              return (
                <g
                  key={b.id}
                  className={b.notam ? 'cursor-pointer' : ''}
                  onClick={() => b.notam && onSelectNotam(b.notam)}
                >
                  <rect
                    x={x1}
                    y={yTop}
                    width={Math.max(x2 - x1, 10)}
                    height={Math.max(yBot - yTop, 6)}
                    fill={b.color}
                    stroke={isSel ? '#ffffff' : b.stroke}
                    strokeWidth={isSel ? 2 : 1.2}
                    rx={3}
                  />
                  {/* Leader Line if label is above block */}
                  {yLabel < yTop - 4 && (
                    <line
                      x1={(x1 + x2) / 2}
                      y1={yTop}
                      x2={cx}
                      y2={yLabel + 6}
                      stroke={b.stroke}
                      strokeWidth={1}
                      strokeDasharray="2 2"
                    />
                  )}
                  <rect
                    x={cx - pillWidth / 2}
                    y={yLabel - 8}
                    width={pillWidth}
                    height={15}
                    rx={7.5}
                    fill={b.pillFill}
                    stroke={b.stroke}
                    strokeWidth={0.9}
                  />
                  <text
                    x={cx}
                    y={yLabel + 2.5}
                    textAnchor="middle"
                    className="fill-zinc-100 font-mono text-[8.5px] font-medium pointer-events-none"
                  >
                    {b.label}
                  </text>
                </g>
              );
            })}

            {/* ±2,000 ft Vertical Safety Envelope Band */}
            <polygon
              points={bufferPolygonPoints}
              fill="rgba(100, 210, 255, 0.11)"
              stroke="rgba(100, 210, 255, 0.32)"
              strokeWidth={1}
            />

            {/* Main Aircraft 4D Altitude Trajectory Line */}
            <polyline fill="none" stroke="#64D2FF" strokeWidth={2.4} points={linePointsStr} />

            {/* Waypoint Nodes & Clean Non-Colliding Labels */}
            {wpPoints.map((p) => {
              const showLabel = [
                'RJBB',
                'UPMIN',
                'DOPDA',
                'KEC',
                'KILAP',
                'TOC',
                'MENUR',
                'PAMVI',
                'TOD',
                'AKSEL',
                'WALLY',
                'RJTT',
              ].includes(p.ident);

              return (
                <g key={p.sequence}>
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r={p.ident === 'TOC' || p.ident === 'TOD' ? 4 : 3}
                    fill={
                      p.ident === 'RJBB' || p.ident === 'RJTT'
                        ? '#30D158'
                        : p.ident === 'TOC' || p.ident === 'TOD'
                        ? '#FF9F0A'
                        : '#64D2FF'
                    }
                    stroke="#09090b"
                    strokeWidth={1.3}
                  />
                  {showLabel && (
                    <>
                      <text
                        x={p.x}
                        y={Math.max(p.y - 8, 13)}
                        textAnchor="middle"
                        className="fill-white font-mono text-[8.5px] font-semibold"
                      >
                        {p.ident}
                      </text>
                      <text
                        x={p.x}
                        y={svgH - 8}
                        textAnchor="middle"
                        className="fill-zinc-400 font-mono text-[8px]"
                      >
                        {p.cumDist} NM
                      </text>
                    </>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
};
