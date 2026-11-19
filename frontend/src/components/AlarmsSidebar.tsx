import React, { useMemo, useState } from 'react';
import {
  Filter,
  Search,
  Navigation,
  Code2,
  MapPin,
} from 'lucide-react';
import { ParsedNotam, ThreatLevel } from '../types/aviation';

interface AlarmsSidebarProps {
  keptNotams: ParsedNotam[];
  filteredNotams: ParsedNotam[];
  selectedNotam: ParsedNotam | null;
  onSelectNotam: (notam: ParsedNotam) => void;
}

type TabKey = 'ALL_RELEVANT' | 'CRITICAL' | 'WARNING' | 'INFO' | 'FILTERED_NOISE';

export const AlarmsSidebar: React.FC<AlarmsSidebarProps> = ({
  keptNotams,
  filteredNotams,
  selectedNotam,
  onSelectNotam,
}) => {
  const [activeTab, setActiveTab] = useState<TabKey>('ALL_RELEVANT');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [noiseReasonFilter, setNoiseReasonFilter] = useState<string>('ALL');
  const [expandedRawIds, setExpandedRawIds] = useState<Record<string, boolean>>({});

  const counts = useMemo(() => {
    return {
      ALL_RELEVANT: keptNotams.length,
      CRITICAL: keptNotams.filter((n) => n.filter_result.threat_level === 'CRITICAL').length,
      WARNING: keptNotams.filter((n) => n.filter_result.threat_level === 'WARNING').length,
      INFO: keptNotams.filter((n) => n.filter_result.threat_level === 'INFO').length,
      FILTERED_NOISE: filteredNotams.length,
    };
  }, [keptNotams, filteredNotams]);

  const displayedNotams = useMemo(() => {
    let list: ParsedNotam[] = [];
    if (activeTab === 'ALL_RELEVANT') list = keptNotams;
    else if (activeTab === 'CRITICAL')
      list = keptNotams.filter((n) => n.filter_result.threat_level === 'CRITICAL');
    else if (activeTab === 'WARNING')
      list = keptNotams.filter((n) => n.filter_result.threat_level === 'WARNING');
    else if (activeTab === 'INFO')
      list = keptNotams.filter((n) => n.filter_result.threat_level === 'INFO');
    else {
      list = filteredNotams;
      if (noiseReasonFilter !== 'ALL') {
        list = list.filter((n) => n.filter_result.filter_reason === noiseReasonFilter);
      }
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(
        (n) =>
          n.notam_id.toLowerCase().includes(q) ||
          n.location_icao.toLowerCase().includes(q) ||
          n.plain_english_translation.toLowerCase().includes(q) ||
          n.raw_text.toLowerCase().includes(q) ||
          n.category.toLowerCase().includes(q)
      );
    }
    return list;
  }, [activeTab, keptNotams, filteredNotams, searchQuery, noiseReasonFilter]);

  const toggleRaw = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedRawIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const semanticPillStyle = (lvl: ThreatLevel) => {
    if (lvl === 'CRITICAL')
      return 'bg-[#FF453A]/15 text-[#FF453A] border-[#FF453A]/35';
    if (lvl === 'WARNING')
      return 'bg-[#FF9F0A]/15 text-[#FF9F0A] border-[#FF9F0A]/35';
    if (lvl === 'INFO')
      return 'bg-[#0A84FF]/15 text-[#64D2FF] border-[#0A84FF]/35';
    return 'bg-[#BF5AF2]/15 text-[#BF5AF2] border-[#BF5AF2]/35';
  };

  return (
    <aside className="flex flex-col h-full bg-zinc-900/75 backdrop-blur-2xl border-r border-white/[0.08] w-full md:w-[415px] lg:w-[445px] shrink-0 select-none">
      {/* Sidebar Header & Search */}
      <div className="p-3.5 border-b border-white/[0.07] bg-zinc-950/40">
        <div className="flex items-center justify-between mb-2.5">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.04em] text-zinc-300 flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5 text-[#64D2FF]" />
            <span>4D Classified NOTAMs & ICAO Translator</span>
          </h2>
          <span className="text-[11px] font-mono text-zinc-400 tabular-nums">
            {displayedNotams.length} items
          </span>
        </div>

        {/* Apple Spotlight-style Search Input */}
        <div className="relative mb-3">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-2.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search NOTAM ID (J1827/26, B2478/26), RWY, keyword..."
            className="w-full bg-white/[0.05] border border-white/[0.08] rounded-xl pl-8 pr-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-[#0A84FF] focus:bg-white/[0.07] transition-colors"
          />
        </div>

        {/* iPadOS Segmented Control for Threat Level Tabs */}
        <div className="grid grid-cols-5 gap-1 p-1 rounded-xl bg-black/45 border border-white/[0.06] text-[10px] font-semibold tabular-nums">
          <button
            onClick={() => setActiveTab('ALL_RELEVANT')}
            className={`apple-press py-1.5 px-1 rounded-lg text-center ${
              activeTab === 'ALL_RELEVANT'
                ? 'bg-zinc-800 text-white shadow-sm border border-white/10'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Active ({counts.ALL_RELEVANT})
          </button>
          <button
            onClick={() => setActiveTab('CRITICAL')}
            className={`apple-press py-1.5 px-1 rounded-lg text-center ${
              activeTab === 'CRITICAL'
                ? 'bg-[#FF453A] text-white shadow-sm'
                : 'text-[#FF453A]/90 hover:bg-[#FF453A]/10'
            }`}
          >
            Crit ({counts.CRITICAL})
          </button>
          <button
            onClick={() => setActiveTab('WARNING')}
            className={`apple-press py-1.5 px-1 rounded-lg text-center ${
              activeTab === 'WARNING'
                ? 'bg-[#FF9F0A] text-zinc-950 font-bold shadow-sm'
                : 'text-[#FF9F0A]/90 hover:bg-[#FF9F0A]/10'
            }`}
          >
            Warn ({counts.WARNING})
          </button>
          <button
            onClick={() => setActiveTab('INFO')}
            className={`apple-press py-1.5 px-1 rounded-lg text-center ${
              activeTab === 'INFO'
                ? 'bg-[#0A84FF] text-white shadow-sm'
                : 'text-[#64D2FF]/90 hover:bg-[#0A84FF]/10'
            }`}
          >
            Info ({counts.INFO})
          </button>
          <button
            onClick={() => setActiveTab('FILTERED_NOISE')}
            className={`apple-press py-1.5 px-1 rounded-lg text-center ${
              activeTab === 'FILTERED_NOISE'
                ? 'bg-[#BF5AF2] text-white shadow-sm'
                : 'text-[#BF5AF2]/90 hover:bg-[#BF5AF2]/10'
            }`}
          >
            Noise ({counts.FILTERED_NOISE})
          </button>
        </div>

        {/* Sub-filter pills when inspecting the 430 Filtered Noise NOTAMs */}
        {activeTab === 'FILTERED_NOISE' && (
          <div className="mt-2.5 flex flex-wrap gap-1 tabular-nums">
            {[
              { id: 'ALL', label: 'All (430)' },
              { id: 'OUTSIDE_LATERAL_CORRIDOR', label: 'Outside Lateral (278)' },
              { id: 'TEMPORALLY_INACTIVE', label: 'Inactive Schedule (79)' },
              { id: 'UNUSED_ROUTE_OR_FLOW_SECTOR', label: 'Unused Route (69)' },
              { id: 'BELOW_VERTICAL_CORRIDOR', label: 'Below Altitude (4)' },
            ].map((rf) => (
              <button
                key={rf.id}
                onClick={() => setNoiseReasonFilter(rf.id)}
                className={`apple-press px-2.5 py-0.5 rounded-full text-[10px] font-medium ${
                  noiseReasonFilter === rf.id
                    ? 'bg-[#BF5AF2]/25 text-white border border-[#BF5AF2]/50'
                    : 'bg-white/[0.05] text-zinc-400 hover:text-zinc-200 border border-transparent'
                }`}
              >
                {rf.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Scrollable iPadOS Notification-Style NOTAM Cards List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {displayedNotams.map((n) => {
          const isSelected = selectedNotam?.notam_id === n.notam_id;
          const showRaw = !!expandedRawIds[n.notam_id];
          const lvl = n.filter_result.threat_level;

          return (
            <div
              key={`${n.notam_id}-${n.pdf_page}`}
              onClick={() => onSelectNotam(n)}
              className={`apple-press rounded-2xl p-3.5 border cursor-pointer ${
                isSelected
                  ? 'bg-white/[0.09] border-[#64D2FF]/60 shadow-[0_8px_28px_rgba(10,132,255,0.18)]'
                  : lvl === 'CRITICAL'
                  ? 'bg-[#FF453A]/[0.06] border-[#FF453A]/30 hover:bg-[#FF453A]/[0.09]'
                  : 'bg-white/[0.03] border-white/[0.08] hover:bg-white/[0.06] hover:border-white/[0.14]'
              }`}
            >
              {/* Top Row: Semantic Pill + NOTAM ID + Location + Page */}
              <div className="flex items-center justify-between gap-2 mb-2 tabular-nums">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span
                    className={`px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.04em] rounded-full border ${semanticPillStyle(
                      lvl
                    )}`}
                  >
                    {lvl}
                  </span>
                  <span className="font-mono text-xs font-semibold text-white">
                    {n.notam_id}
                  </span>
                  <span className="px-2 py-0.5 text-[10px] font-mono font-medium bg-white/[0.07] text-[#64D2FF] rounded-md">
                    {n.location_icao}
                  </span>
                  <span className="px-2 py-0.5 text-[10px] bg-white/[0.05] text-zinc-300 rounded-md">
                    {n.category.replace('_', ' ')}
                  </span>
                </div>

                <span className="text-[10px] font-mono text-zinc-400 flex items-center gap-1 tabular-nums">
                  <Navigation className="w-3 h-3 text-[#64D2FF]" />
                  <span>p.{n.pdf_page}</span>
                </span>
              </div>

              {/* Concentric Inner Impact Banner (rounded-xl inside rounded-2xl card) */}
              {n.operational_impact_summary && lvl !== 'IRRELEVANT' && (
                <div
                  className={`text-[11px] font-medium px-2.5 py-1.5 rounded-xl mb-2.5 leading-snug ${
                    lvl === 'CRITICAL'
                      ? 'bg-[#FF453A]/15 text-red-100 border border-[#FF453A]/30'
                      : lvl === 'WARNING'
                      ? 'bg-[#FF9F0A]/12 text-amber-100 border border-[#FF9F0A]/25'
                      : 'bg-[#0A84FF]/12 text-sky-100 border border-[#0A84FF]/25'
                  }`}
                >
                  {n.operational_impact_summary}
                </div>
              )}

              {/* Plain-English Human-Readable Translation */}
              <div className="mb-2.5">
                <div className="text-[10px] uppercase tracking-[0.04em] text-zinc-400 font-semibold mb-1 flex items-center justify-between">
                  <span>Plain-English Translation (ICAO Doc 8400)</span>
                  <button
                    onClick={(e) => toggleRaw(n.notam_id, e)}
                    className="apple-press flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[10px] text-[#64D2FF] font-medium normal-case tracking-normal"
                  >
                    <Code2 className="w-3 h-3" />
                    <span>{showRaw ? 'Hide Raw Text' : 'Compare Raw NOTAM'}</span>
                  </button>
                </div>
                <p className="text-xs text-zinc-100 leading-relaxed select-text max-w-[65ch]">
                  {n.plain_english_translation}
                </p>
              </div>

              {/* Concentric Inner Raw Telegraphic NOTAM Block */}
              {showRaw && (
                <div className="mb-2.5 p-2.5 rounded-xl bg-black/55 border border-white/[0.07] font-mono text-[11px] text-[#FF9F0A] whitespace-pre-wrap select-text tabular-nums">
                  <div className="text-[9px] uppercase tracking-[0.05em] text-zinc-500 mb-1">
                    RAW LIDO TELEGRAPHIC TEXT:
                  </div>
                  {n.raw_text}
                </div>
              )}

              {/* 4D Spatio-Temporal Filter Decision Metadata Footer */}
              <div className="pt-2 border-t border-white/[0.06] flex flex-col gap-1 text-[10.5px] text-zinc-400 tabular-nums">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-zinc-500" />
                    <span>
                      Geometry: <strong className="text-zinc-200 font-medium">{n.geometry_3d.type}</strong> (
                      {n.geometry_3d.lower_ft_amsl.toLocaleString()}–
                      {n.geometry_3d.upper_ft_amsl === 99999
                        ? 'UNL'
                        : `${n.geometry_3d.upper_ft_amsl.toLocaleString()} FT`}
                      )
                    </span>
                  </span>
                  {n.filter_result.min_lateral_distance_nm !== null &&
                    n.filter_result.min_lateral_distance_nm !== undefined && (
                      <span className="font-mono text-zinc-300 tabular-nums">
                        {n.filter_result.min_lateral_distance_nm.toFixed(1)} NM
                      </span>
                    )}
                </div>
                <div className="text-[10.5px] text-zinc-400 leading-snug">
                  <strong className="text-zinc-300 font-medium">4D Verdict:</strong>{' '}
                  {n.filter_result.filter_decision_summary}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
};
