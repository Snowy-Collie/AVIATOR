import React, { useMemo, useState } from 'react';
import {
  Search,
  ChevronDown,
  ChevronRight,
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
  const [expandedCardId, setExpandedCardId] = useState<string | null>(null);
  const [expandedRawIds, setExpandedRawIds] = useState<Record<string, boolean>>({});

  const counts = useMemo(() => {
    const reasonCounts: Record<string, number> = {};
    for (const n of filteredNotams) {
      const r = n.filter_result.filter_reason;
      reasonCounts[r] = (reasonCounts[r] || 0) + 1;
    }
    return {
      ALL_RELEVANT: keptNotams.length,
      CRITICAL: keptNotams.filter((n) => n.filter_result.threat_level === 'CRITICAL').length,
      WARNING: keptNotams.filter((n) => n.filter_result.threat_level === 'WARNING').length,
      INFO: keptNotams.filter((n) => n.filter_result.threat_level === 'INFO').length,
      FILTERED_NOISE: filteredNotams.length,
      reasonCounts,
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

  const accentBarClass = (lvl: ThreatLevel) => {
    if (lvl === 'CRITICAL') return 'bg-[#FF453A]';
    if (lvl === 'WARNING') return 'bg-[#FF9F0A]';
    if (lvl === 'INFO') return 'bg-[#0A84FF]';
    return 'bg-[#BF5AF2]';
  };

  const badgeClass = (lvl: ThreatLevel) => {
    if (lvl === 'CRITICAL') return 'text-[#FF453A] bg-[#FF453A]/15';
    if (lvl === 'WARNING') return 'text-[#FF9F0A] bg-[#FF9F0A]/15';
    if (lvl === 'INFO') return 'text-[#64D2FF] bg-[#0A84FF]/15';
    return 'text-[#BF5AF2] bg-[#BF5AF2]/15';
  };

  return (
    <aside className="flex flex-col h-full bg-zinc-950/90 backdrop-blur-2xl border-r border-white/[0.08] w-[330px] lg:w-[360px] shrink-0 select-none">
      {/* Compact Aviation Filter Header */}
      <div className="p-3 border-b border-white/[0.07] space-y-2.5">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter ID, ICAO, RWY..."
            className="w-full bg-white/[0.04] border border-white/[0.08] rounded-lg pl-8 pr-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-[#0A84FF] transition-colors"
          />
        </div>

        {/* Clean 5-Segment Threat Bar */}
        <div className="grid grid-cols-5 gap-1 p-0.5 rounded-lg bg-black/50 border border-white/[0.06] text-[10px] font-semibold tabular-nums">
          {(
            [
              { key: 'ALL_RELEVANT', label: `All`, count: counts.ALL_RELEVANT, active: 'bg-zinc-800 text-white' },
              { key: 'CRITICAL', label: `Crit`, count: counts.CRITICAL, active: 'bg-[#FF453A] text-white' },
              { key: 'WARNING', label: `Warn`, count: counts.WARNING, active: 'bg-[#FF9F0A] text-zinc-950' },
              { key: 'INFO', label: `Info`, count: counts.INFO, active: 'bg-[#0A84FF] text-white' },
              { key: 'FILTERED_NOISE', label: `Noise`, count: counts.FILTERED_NOISE, active: 'bg-[#BF5AF2] text-white' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`apple-press py-1 px-1 rounded-md text-center truncate ${
                activeTab === tab.key ? tab.active : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {tab.label} {tab.count}
            </button>
          ))}
        </div>

        {/* Dynamic Sub-filter Pills for Filtered Noise */}
        {activeTab === 'FILTERED_NOISE' && (
          <div className="flex flex-wrap gap-1 tabular-nums">
            {[
              { id: 'ALL', label: `All (${counts.FILTERED_NOISE})` },
              { id: 'OUTSIDE_LATERAL_CORRIDOR', label: `Lateral (${counts.reasonCounts.OUTSIDE_LATERAL_CORRIDOR || 0})` },
              { id: 'TEMPORALLY_INACTIVE', label: `Inactive (${counts.reasonCounts.TEMPORALLY_INACTIVE || 0})` },
              { id: 'UNUSED_ROUTE_OR_FLOW_SECTOR', label: `Sector (${counts.reasonCounts.UNUSED_ROUTE_OR_FLOW_SECTOR || 0})` },
              { id: 'BELOW_VERTICAL_CORRIDOR', label: `Altitude (${counts.reasonCounts.BELOW_VERTICAL_CORRIDOR || 0})` },
            ].map((rf) => (
              <button
                key={rf.id}
                onClick={() => setNoiseReasonFilter(rf.id)}
                className={`apple-press px-2 py-0.5 rounded-md text-[10px] font-medium ${
                  noiseReasonFilter === rf.id
                    ? 'bg-[#BF5AF2]/25 text-white border border-[#BF5AF2]/50'
                    : 'bg-white/[0.04] text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {rf.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Compact Scannable Briefing Rows (Expand-on-Click) */}
      <div className="flex-1 overflow-y-auto divide-y divide-white/[0.05]">
        {displayedNotams.length === 0 ? (
          <div className="p-6 text-center text-xs text-zinc-500">
            No NOTAMs match the current filter.
          </div>
        ) : (
          displayedNotams.map((n) => {
            const isSelected = selectedNotam?.notam_id === n.notam_id;
            const isExpanded = isSelected || expandedCardId === n.notam_id;
            const showRaw = !!expandedRawIds[n.notam_id];
            const lvl = n.filter_result.threat_level;

            return (
              <div
                key={`${n.notam_id}-${n.location_icao}-${n.pdf_page}`}
                onClick={() => {
                  setExpandedCardId((prev) => (prev === n.notam_id ? null : n.notam_id));
                  onSelectNotam(n);
                }}
                className={`relative pl-3.5 pr-3 py-2.5 cursor-pointer transition-colors ${
                  isSelected
                    ? 'bg-white/[0.07]'
                    : 'hover:bg-white/[0.035]'
                }`}
              >
                {/* Thin Vertical Severity Accent Bar */}
                <div className={`absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r ${accentBarClass(lvl)}`} />

                {/* Compact Top Row */}
                <div className="flex items-center justify-between gap-2 tabular-nums">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-mono text-xs font-semibold text-white truncate">
                      {n.notam_id}
                    </span>
                    <span className="px-1.5 py-0.5 text-[10px] font-mono bg-white/[0.07] text-[#64D2FF] rounded">
                      {n.location_icao}
                    </span>
                    <span className={`px-1.5 py-0.5 text-[9.5px] font-semibold uppercase rounded ${badgeClass(lvl)}`}>
                      {n.category.replace('_', ' ')}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 text-[10px] font-mono text-zinc-500 shrink-0">
                    <span>p.{n.pdf_page}</span>
                    {isExpanded ? (
                      <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 text-zinc-600" />
                    )}
                  </div>
                </div>

                {/* Concise 1-Line Operational Summary */}
                <p className="mt-1 text-[11.5px] text-zinc-300 leading-snug line-clamp-2">
                  {lvl === 'IRRELEVANT'
                    ? n.filter_result.filter_decision_summary
                    : n.operational_impact_summary || n.plain_english_translation}
                </p>

                {/* Expanded Details Drawer (Only Shown for Active/Clicked Card) */}
                {isExpanded && (
                  <div className="mt-2.5 pt-2.5 border-t border-white/[0.07] space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">
                        Plain-English Translation
                      </span>
                      <button
                        onClick={(e) => toggleRaw(n.notam_id, e)}
                        className="flex items-center gap-1 px-2 py-0.5 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[10px] text-[#64D2FF]"
                      >
                        <Code2 className="w-3 h-3" />
                        <span>{showRaw ? 'Hide Raw' : 'Raw NOTAM'}</span>
                      </button>
                    </div>
                    <p className="text-[11.5px] text-zinc-200 leading-relaxed select-text">
                      {n.plain_english_translation}
                    </p>

                    {showRaw && (
                      <div className="p-2 rounded-lg bg-black/60 border border-white/[0.07] font-mono text-[10.5px] text-[#FF9F0A] whitespace-pre-wrap select-text">
                        {n.raw_text}
                      </div>
                    )}

                    <div className="flex items-center justify-between text-[10.5px] text-zinc-400 font-mono pt-1">
                      <span className="flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-zinc-500" />
                        {n.geometry_3d.type} • {n.geometry_3d.lower_ft_amsl.toLocaleString()}–
                        {n.geometry_3d.upper_ft_amsl === 99999
                          ? 'UNL'
                          : `${n.geometry_3d.upper_ft_amsl.toLocaleString()}ft`}
                      </span>
                      {n.filter_result.min_lateral_distance_nm !== null &&
                        n.filter_result.min_lateral_distance_nm !== undefined && (
                          <span>{n.filter_result.min_lateral_distance_nm.toFixed(1)} NM</span>
                        )}
                    </div>
                    <div className="text-[10.5px] text-zinc-400 leading-snug">
                      {n.filter_result.filter_decision_summary}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
};
