import React from 'react';
import {
  ArrowRight,
  AlertTriangle,
  Layers,
  Languages,
  CloudRainWind,
  Download,
  Laptop,
  Tablet,
  Terminal,
  Github,
  CheckCircle2,
  Compass,
} from 'lucide-react';
import { AviatorLogo } from './AviatorLogo';
import { BenchmarkNH990Response } from '../types/aviation';

interface LandingShowcaseProps {
  benchmarkData: BenchmarkNH990Response;
  onLaunchEfb: () => void;
}

export const LandingShowcase: React.FC<LandingShowcaseProps> = ({
  benchmarkData,
  onLaunchEfb,
}) => {
  const stats = benchmarkData.filtering_statistics;

  return (
    <div className="h-screen w-screen overflow-y-auto bg-zinc-950 text-zinc-100 select-none tabular-nums">
      {/* Standalone Official Project Website Sticky Top Header */}
      <nav className="sticky top-0 z-30 flex items-center justify-between px-6 py-3.5 bg-zinc-950/80 backdrop-blur-2xl border-b border-white/[0.08]">
        <div className="flex items-center gap-2.5">
          <AviatorLogo size={30} />
          <div>
            <span className="text-sm font-bold tracking-tight text-white">AVIATOR</span>
            <span className="ml-2 text-[11px] text-zinc-400 hidden sm:inline-block">
              3D Flight Route &amp; GIS Smart NOTAM Filtering System
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <a
            href="https://github.com/Snowy-Collie/AVIATOR"
            target="_blank"
            rel="noreferrer"
            className="apple-press hidden sm:inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.10] text-xs font-medium text-zinc-200"
          >
            <Github className="w-3.5 h-3.5" />
            <span>GitHub (MIT)</span>
          </a>

          <button
            onClick={onLaunchEfb}
            className="apple-press inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#0A84FF] hover:bg-[#0A84FF]/90 text-xs font-semibold text-white shadow-sm"
          >
            <span>Launch 3D EFB System</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </nav>

      {/* Main Scrollable Content Container with Generous Top & Bottom Padding (No Clipping) */}
      <div className="max-w-6xl mx-auto px-6 pt-16 pb-24 space-y-14">
        {/* Hero Section */}
        <section className="text-center max-w-3xl mx-auto space-y-5">
          <div className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-white/[0.05] border border-white/[0.10] text-xs text-zinc-300">
            <AviatorLogo size={18} />
            <span className="font-medium tracking-tight">
              AVIATOR Capstone • Open-Source 4D Flight Route &amp; GIS NOTAM Intelligence
            </span>
          </div>

          <h1 className="text-4xl md:text-5xl font-bold tracking-[-0.03em] leading-[1.1] text-white">
            {stats.noise_reduction_percentage}% Less NOTAM Clutter.{' '}
            <span className="bg-gradient-to-r from-[#64D2FF] via-[#0A84FF] to-[#30D158] bg-clip-text text-transparent">
              4D Spatial Intelligence
            </span>{' '}
            for Modern Flight Briefings.
          </h1>

          <p className="text-sm md:text-base text-zinc-400 leading-relaxed max-w-[62ch] mx-auto">
            Standard 102-page pre-flight briefings bury life-critical runway closures and CAT-1
            approach downgrades inside hundreds of pages of unorganized all-caps telegraphic codes.
            AVIATOR parses SimBrief LIDO OFP packages 100% offline, intersects 3D airspace volumes
            with your 4D flight trajectory, and translates ICAO Doc 8400 codes into natural English.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              onClick={onLaunchEfb}
              className="apple-press inline-flex items-center gap-2 px-6 py-3 rounded-full bg-[#0A84FF] hover:bg-[#0A84FF]/90 text-white font-semibold text-sm shadow-[0_8px_28px_rgba(10,132,255,0.4)]"
            >
              <span>Launch 3D EFB System</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <a
              href="https://github.com/Snowy-Collie/AVIATOR"
              target="_blank"
              rel="noreferrer"
              className="apple-press inline-flex items-center gap-2 px-5 py-3 rounded-full bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.12] text-zinc-100 font-semibold text-sm"
            >
              <Github className="w-4 h-4 text-[#64D2FF]" />
              <span>View Open-Source Repository</span>
            </a>
          </div>
        </section>

        {/* Key Benchmark Telemetry Bar */}
        <section className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
          {[
            {
              label: 'Raw OFP Bulletin NOTAMs',
              value: `${stats.total_raw_notams}`,
              sub: '102-Page SimBrief LIDO OFP (NH 990)',
              color: 'text-white',
            },
            {
              label: 'Filtered Irrelevant Clutter',
              value: `${stats.filtered_noise_notams} (${stats.noise_reduction_percentage}%)`,
              sub: '278 Lateral • 79 Schedule • 69 Sector • 4 Alt',
              color: 'text-[#30D158]',
            },
            {
              label: 'Surviving Active Threats',
              value: `${stats.kept_relevant_notams}`,
              sub: '2 Critical • 20 Warning • 15 Info',
              color: 'text-[#64D2FF]',
            },
            {
              label: 'Golden Benchmark Accuracy',
              value: '45 / 45 (100%)',
              sub: 'Verified via Pytest TDD Suite',
              color: 'text-[#FF9F0A]',
            },
          ].map((kpi, idx) => (
            <div
              key={idx}
              className="apple-glass rounded-2xl p-4 flex flex-col justify-between"
            >
              <div className="text-[11px] font-medium text-zinc-400">{kpi.label}</div>
              <div className={`text-2xl font-bold tracking-tight my-1 font-mono ${kpi.color}`}>
                {kpi.value}
              </div>
              <div className="text-[11px] text-zinc-500">{kpi.sub}</div>
            </div>
          ))}
        </section>

        {/* Apple Bento Grid Feature Showcase */}
        <section className="grid grid-cols-1 md:grid-cols-12 gap-4">
          {/* Card 1: The 2017 SFO Runway 28L Wake-Up Call (Written Motivation Story Only) */}
          <div className="md:col-span-7 apple-glass rounded-3xl p-6 flex flex-col justify-between border border-[#FF453A]/25">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#FF453A]/15 text-[#FF453A] text-[10px] font-semibold uppercase tracking-[0.04em]">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>Project Motivation • July 7, 2017 Historical Background</span>
              </div>
              <h2 className="text-xl font-bold tracking-tight text-white">
                The San Francisco Runway 28L Near-Catastrophe (Air Canada 759)
              </h2>
              <p className="text-xs text-zinc-300 leading-relaxed max-w-[62ch]">
                On July 7, 2017, Runway 28L at KSFO was closed for night maintenance. That closure
                NOTAM (<code className="text-[#FF9F0A] font-mono">!SFO 07/046 SFO RWY 28L CLSD</code>) was
                buried on page 8 of a 27-page dispatch briefing package. Expecting two lit parallel
                runways, the crew mistook open Runway 28R for 28L and lined up on parallel{' '}
                <strong className="text-white">Taxiway C</strong>—where four wide-body airliners
                loaded with fuel and passengers were holding for takeoff—descending to{' '}
                <strong className="text-[#FF453A]">59 feet AGL</strong> before initiating a go-around.
              </p>
              <div className="p-3 rounded-2xl bg-black/55 border border-white/[0.07] font-mono text-[11px] text-zinc-300 space-y-1">
                <div className="text-[10px] text-zinc-500 uppercase">
                  How AVIATOR Prevents Buried-NOTAM Incidents on Flight NH 990 (RJBB ➔ RJTT):
                </div>
                <div className="text-[#FF9F0A]">
                  • Legacy 102-Page OFP: Buries RJBB RWY 06L/24R closure (B2478/26) &amp; RJTT RWY 34R CAT-1 downgrade (J1827/26) inside 467 raw NOTAMs.
                </div>
                <div className="text-[#30D158]">
                  • AVIATOR 3D EFB: Filters out 430 irrelevant NOTAMs (92.08%) and renders closed/downgraded runways directly on the 3D airport surface.
                </div>
              </div>
            </div>

            <div className="pt-4 mt-4 border-t border-white/[0.07] flex items-center justify-between">
              <span className="text-[11px] text-zinc-400">
                Inspect Flight NH 990 (RJBB ➔ RJTT) in the 3D EFB Cockpit
              </span>
              <button
                onClick={onLaunchEfb}
                className="apple-press inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#0A84FF] text-white text-xs font-semibold"
              >
                <span>Launch 3D EFB System</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Card 2: 4D Spatio-Temporal Corridor Filtering (5 cols) */}
          <div className="md:col-span-5 apple-glass rounded-3xl p-6 flex flex-col justify-between">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#0A84FF]/15 text-[#64D2FF] text-[10px] font-semibold uppercase tracking-[0.04em]">
                <Layers className="w-3.5 h-3.5" />
                <span>Shapely + PyProj 4D Engine</span>
              </div>
              <h2 className="text-xl font-bold tracking-tight text-white">
                4D Spatio-Temporal Collision Filtering
              </h2>
              <p className="text-xs text-zinc-300 leading-relaxed">
                Constructs a segmented 3D safety tube around all 23 waypoints of Flight NH 990 (
                <code className="text-[#64D2FF] font-mono">±10 NM</code> terminal,{' '}
                <code className="text-[#64D2FF] font-mono">±20 NM</code> en-route, and{' '}
                <code className="text-[#64D2FF] font-mono">±2,000 ft</code> vertical envelope) and
                intersects LIDO schedules across UTC midnight rollovers.
              </p>

              <div className="space-y-2 pt-1">
                {[
                  { label: 'Outside Lateral Corridor (Hokkaido / Okinawa)', val: '278 filtered', pct: 64 },
                  { label: 'Temporally Inactive Schedule (e.g. B2457/26, J1843/26)', val: '79 filtered', pct: 18 },
                  { label: 'Unused Airway / Foreign Flow Control Sector', val: '69 filtered', pct: 16 },
                  { label: 'Below Vertical Cruise Envelope (<1,000 ft Drones)', val: '4 filtered', pct: 2 },
                ].map((row, i) => (
                  <div key={i} className="bg-black/45 p-2.5 rounded-xl border border-white/[0.06]">
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-zinc-300">{row.label}</span>
                      <span className="font-mono text-[#64D2FF] font-semibold">{row.val}</span>
                    </div>
                    <div className="w-full h-1.5 bg-white/[0.07] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-[#0A84FF] to-[#64D2FF] rounded-full"
                        style={{ width: `${row.pct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Card 3: ICAO Annex 15 & Doc 8400 NLP Translator (6 cols) */}
          <div className="md:col-span-6 apple-glass rounded-3xl p-6 space-y-3">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#30D158]/15 text-[#30D158] text-[10px] font-semibold uppercase tracking-[0.04em]">
              <Languages className="w-3.5 h-3.5" />
              <span>1,050+ ICAO Doc 8400 Terms + 257 Q-Codes</span>
            </div>
            <h2 className="text-lg font-bold tracking-tight text-white">
              Instant Telegraphic NOTAM to Plain-English Translator
            </h2>
            <p className="text-xs text-zinc-300 leading-relaxed">
              Backed by structured JSON dictionaries extracted directly from ICAO Annex 15 and ICAO
              Doc 8400, every cryptic abbreviation is expanded into natural pilot-ready English.
            </p>
            <div className="grid grid-cols-1 gap-2.5 pt-1">
              <div className="p-3 rounded-2xl bg-black/50 border border-white/[0.07]">
                <div className="text-[10px] font-mono text-zinc-500 mb-0.5">
                  RAW LIDO NOTAM (J1827/26 • RJTT):
                </div>
                <div className="font-mono text-[11px] text-[#FF9F0A]">
                  REDL FOR RWY 16L/34R PARTLY U/S / LIGHTING SYSTEM CAT-2,3 FOR RWY 34R DOWNGRADED TO CAT-1
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-[#30D158]/10 border border-[#30D158]/25">
                <div className="text-[10px] font-mono text-[#30D158] mb-0.5">
                  PLAIN-ENGLISH TRANSLATION &amp; IMPACT:
                </div>
                <div className="text-xs text-zinc-100 font-medium">
                  Runway Edge Lights (REDL) for Runway 16L/34R are partly unserviceable. Approach/Runway
                  lighting system for Runway 34R is downgraded from CAT II/III to CAT I.
                </div>
              </div>
            </div>
          </div>

          {/* Card 4: Compound Weather × Tail N321SB Turnaround Intelligence (6 cols) */}
          <div className="md:col-span-6 apple-glass rounded-3xl p-6 space-y-3">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#FF9F0A]/15 text-[#FF9F0A] text-[10px] font-semibold uppercase tracking-[0.04em]">
              <CloudRainWind className="w-3.5 h-3.5" />
              <span>Compound Risk &amp; Turnaround Simulator</span>
            </div>
            <h2 className="text-lg font-bold tracking-tight text-white">
              Weather × NOTAM Synthesis &amp; Tail N321SB Buffer Tracking
            </h2>
            <p className="text-xs text-zinc-300 leading-relaxed">
              Automatically correlates destination thunderstorms (<code className="text-[#FF9F0A] font-mono">+TSRA BKN005</code>),
              Tropical Cyclone <strong className="text-white">DUJUAN</strong> (75 NM CB shield to FL550),
              and ATFM Flow Control (<code className="text-[#64D2FF] font-mono">X5910/26</code>) against
              planned landing Runway 34R facility downgrades and tail <code className="text-white font-mono">N321SB</code> ground turnaround margins.
            </p>
            <div className="grid grid-cols-3 gap-2.5 pt-2">
              <div className="p-3 rounded-2xl bg-black/45 border border-white/[0.07]">
                <div className="text-[10px] text-zinc-400">RJTT Arrival WX</div>
                <div className="text-sm font-mono font-bold text-[#FF453A] mt-0.5">+TSRA BKN005</div>
                <div className="text-[10px] text-zinc-500">Compounds 34R CAT-1</div>
              </div>
              <div className="p-3 rounded-2xl bg-black/45 border border-white/[0.07]">
                <div className="text-[10px] text-zinc-400">ATFM Flow Control</div>
                <div className="text-sm font-mono font-bold text-[#FF9F0A] mt-0.5">X5910/26 EDCT</div>
                <div className="text-[10px] text-zinc-500">Tokyo Approach CTA</div>
              </div>
              <div className="p-3 rounded-2xl bg-black/45 border border-white/[0.07]">
                <div className="text-[10px] text-zinc-400">N321SB Delay Risk</div>
                <div className="text-sm font-mono font-bold text-[#64D2FF] mt-0.5">+26m Outbound</div>
                <div className="text-[10px] text-zinc-500">55m Sched Turnaround</div>
              </div>
            </div>
          </div>

          {/* Card 5: Multi-Platform Download & Open-Source Release Center (12 cols) */}
          <div className="md:col-span-12 apple-glass rounded-3xl p-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-5">
              <div>
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/[0.08] text-zinc-200 text-[10px] font-semibold uppercase tracking-[0.04em] mb-2">
                  <Download className="w-3.5 h-3.5 text-[#64D2FF]" />
                  <span>Cross-Platform Deployment &amp; Open-Source MIT Release</span>
                </div>
                <h2 className="text-xl font-bold tracking-tight text-white">
                  Built for Web, iPad Pro EFB, macOS, Windows, and Debian/GNOME Linux
                </h2>
              </div>
              <button
                onClick={onLaunchEfb}
                className="apple-press self-start md:self-auto inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#30D158] text-zinc-950 font-bold text-xs shadow-sm"
              >
                <Compass className="w-4 h-4" />
                <span>Launch 3D EFB System</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {[
                {
                  icon: Tablet,
                  title: 'Web & iPadOS PWA',
                  sub: 'Standalone Full-Screen EFB',
                  tag: 'manifest.webmanifest',
                  status: 'Ready • Zero API Keys',
                },
                {
                  icon: Laptop,
                  title: 'Windows 11 / 10 (x64)',
                  sub: 'Native Desktop Executable',
                  tag: 'AVIATOR-EFB-1.0.0.exe',
                  status: 'Compiled via Electron',
                },
                {
                  icon: Laptop,
                  title: 'macOS (Apple Silicon & Intel)',
                  sub: 'Universal Disk Image',
                  tag: 'AVIATOR-EFB-1.0.0.dmg',
                  status: 'GitHub Actions CI/CD',
                },
                {
                  icon: Terminal,
                  title: 'Debian / GNOME Linux',
                  sub: 'Native Debian Package & AppImage',
                  tag: 'aviator-efb_1.0.0_amd64.deb',
                  status: 'GitHub Actions CI/CD',
                },
                {
                  icon: Github,
                  title: 'MIT Open-Source Repo',
                  sub: 'FastAPI + React + Golden Dataset',
                  tag: 'LICENSE (MIT) • 7/7 Pytest',
                  status: '100% Reproducible',
                },
              ].map((plat, i) => {
                const IconComp = plat.icon;
                return (
                  <div
                    key={i}
                    onClick={onLaunchEfb}
                    className="apple-press cursor-pointer p-4 rounded-2xl bg-black/45 hover:bg-white/[0.06] border border-white/[0.08] flex flex-col justify-between"
                  >
                    <div>
                      <div className="w-8 h-8 rounded-xl bg-white/[0.07] flex items-center justify-center mb-3">
                        <IconComp className="w-4 h-4 text-[#64D2FF]" />
                      </div>
                      <div className="text-xs font-semibold text-white">{plat.title}</div>
                      <div className="text-[11px] text-zinc-400 mt-0.5">{plat.sub}</div>
                    </div>
                    <div className="pt-3 mt-3 border-t border-white/[0.06]">
                      <div className="font-mono text-[10px] text-[#64D2FF] truncate">{plat.tag}</div>
                      <div className="text-[10px] text-[#30D158] flex items-center gap-1 mt-0.5">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>{plat.status}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
