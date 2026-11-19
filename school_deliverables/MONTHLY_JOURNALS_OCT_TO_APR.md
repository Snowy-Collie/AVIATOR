# AVIATOR Capstone Monthly Journals (October 2026 – April 2027)

**Project Title**: 3D Flight Route & GIS-based Smart NOTAM Filtering and Analysis System (**AVIATOR**)  
**Advisor**: Ms. Misceo (Submitted via Microsoft Teams)  
**Benchmark Flight Package**: SimBrief LIDO Operational Flight Plan (`RJBBRJTT_PDF_1789941272.99891715.pdf`) — Flight `NH 990` (`ANA990`) from Kansai International (`RJBB`/`KIX`, RWY `24L`) to Tokyo Haneda (`RJTT`/`HND`, RWY `34R`), Alternate Niigata (`RJSN`/`KIJ`, RWY `10`), Aircraft `A321-200` (`N321SB`)

---

## Journal #1: October & November (Ready for Immediate Submission — Due Nov 18)

### 1. Executive Summary of Bi-Monthly Progress
During October and November, I completed the foundational research, aviation domain knowledge base construction, UI architecture prototyping (evolving from an initial V1 dark avionics dashboard to a V2 Apple Human Interface Guidelines dark vibrancy design), and the core Python regular-expression and rule-based NOTAM decoding engine (`scripts/build_knowledge_base.py`, `scripts/extract_simbrief_benchmark.py`, and `backend/app/services/notam_parser.py`).

### 2. Detailed Hours Logged Table (October – November: 28.5 Hours)

| Date | Phase / Milestone | Specific Technical Activities Completed | Hours |
| :--- | :--- | :--- | :---: |
| **Oct 06, 2026** | Domain Research | Studied **ICAO Annex 15** (*Aeronautical Information Services*, `3737.pdf`, Chapter 5 & Appendix 6) to master standard NOTAM structure (`Q)`, `A)`, `B)`, `C)`, `D)`, `E)`, `F)`, `G)` fields) and LIDO briefing formats. | 3.5 hrs |
| **Oct 13, 2026** | Q-Code & Abbreviation Dictionary | Parsed **ICAO Doc 8400** (*PANS-ABC Abbreviations and Codes*, `3298.pdf`) using `PyMuPDF` (`pymupdf`) to extract **1,050 aviation abbreviations**, **179 NOTAM 2nd/3rd-letter Subject codes**, and **78 NOTAM 4th/5th-letter Condition codes** into `data/knowledge_base/icao_abbreviations.json`. | 4.0 hrs |
| **Oct 20, 2026** | Classification Rules & Schema Design | Built `data/knowledge_base/notam_classification_rules.json` defining 4 threat levels (`CRITICAL`, `WARNING`, `INFO`, `IRRELEVANT`), 7 operational categories (`RUNWAY`, `TAXIWAY`, `APPROACH_ILS`, `AIRSPACE_RESTRICTION`, `OBSTACLE`, `FLOW_CONTROL`, `DRONE_BALLOON`), and strict Pydantic v2 contracts (`backend/app/models/schemas.py`). | 3.5 hrs |
| **Oct 27, 2026** | UI Architecture & Prototype Design | Designed the initial V1 multi-platform Electronic Flight Bag (EFB) layout (3D map viewport, classified alarm sidebar, and 4D vertical profile cross-section) and iterated toward the V2 Apple HIG translucent dark material layout (`docs/SPEC.md` & `docs/APPLE_DESIGN_RULES.md`). | 4.0 hrs |
| **Nov 03, 2026** | SimBrief LIDO OFP Corpus Extraction | Wrote `scripts/extract_simbrief_benchmark.py` to parse our 102-page SimBrief LIDO OFP PDF (`RJBBRJTT_PDF_1789941272.99891715.pdf`), extracting all **23 4D flight log waypoints**, **METAR/TAF/SIGMET weather**, and **467 raw NOTAM blocks** across `RJBB`, `RJTT`, `RJSN`, and `RJJJ FIR`. | 4.5 hrs |
| **Nov 10, 2026** | Regex Coordinate & Geometry Decoder | Implemented `extract_geometry_3d()` in `backend/app/services/notam_parser.py` to decode DMS coordinates (`DDMMSS.ssN/SDDDMMSS.ssE/W`), radii (`RADIUS 60M CENTER ...`), polygons (`BOUNDED BY FLW POINTS`), corridors (`70M EITHER SIDE OF A LINE`), circular arcs (`MINOR ARC WITH A RADIUS OF 50NM`), and vertical limits (`F) SFC G) 13900FT AMSL`). | 5.0 hrs |
| **Nov 16, 2026** | Temporal Schedule & Runway Fallback Decoder | Built `evaluate_temporal_schedule()` handling LIDO day ranges (`20-21 24 26-28 1400/2330` vs `18 22-23 25 29-30 1500/2130`) and UTC midnight rollovers (`2200/1300`), plus `data/knowledge_base/airport_runways_gis.json` to map coordinate-free runway/taxiway NOTAMs to exact threshold polygons. | 4.0 hrs |
| **TOTAL** | **Oct – Nov Cumulative** | **Phase 1 & Core Decoder Complete** | **28.5 hrs** |

### 3. Technical Deep-Dive: What I Built & How It Works
1. **Extracting the ICAO Knowledge Base from Official PDFs (`scripts/build_knowledge_base.py`)**:
   - Rather than hardcoding a few dozen terms, I wrote a two-column coordinate-aware `PyMuPDF` extractor that reads pages 15–31 and 71–78 of **ICAO Doc 8400 (`3298.pdf`)** and Appendix 6 of **ICAO Annex 15 (`3737.pdf`)**.
   - The resulting `data/knowledge_base/icao_abbreviations.json` contains **1,050 abbreviations** (e.g., `CLSD` $\rightarrow$ *Closed*, `RCLL` $\rightarrow$ *Runway Centerline Lights*, `REDL` $\rightarrow$ *Runway Edge Lights*, `PJE` $\rightarrow$ *Parachute Jumping Exercise*, `FRNG` $\rightarrow$ *Firing*, `BVLOS` $\rightarrow$ *Beyond Visual Line of Sight*) and **257 Q-Code combinations**.
2. **Solving Real-World LIDO NOTAM Parsing Challenges (`backend/app/services/notam_parser.py`)**:
   - **Challenge 1 — Coordinate-Free Airport NOTAMs**: Critical airport NOTAMs such as `B2478/26` (`RWY 06L/24R CLSD DUE TO MAINT` at `RJBB`) and `J1827/26` (`LIGHTING SYSTEM CAT-2,3 FOR RWY 34R DOWNGRADED TO CAT-1` at `RJTT`) do not contain inline latitude/longitude strings. I solved this by building `data/knowledge_base/airport_runways_gis.json` (`scripts/build_airport_gis.py`), which computes exact 4-corner GeoJSON polygons from runway threshold coordinates and dimensions so any runway/ILS NOTAM automatically binds to its physical 3D runway surface.
   - **Challenge 2 — LIDO Day-List Schedules & UTC Midnight Rollover**: Flight `NH 990` pushes back on `20 SEP 2026` at `22:50Z` (`OFF` `23:10Z`) and lands at `RJTT` on `21 SEP 2026` at `00:07Z` (`IN` `00:15Z`). Many NOTAMs in the bulletin list complex day-of-month schedules—for example, `B2457/26` closes our planned departure runway `06R/24L` on `18 22-23 25 29-30 1500/2130`. A naive keyword parser would falsely alarm the pilot that their takeoff runway is closed! My temporal parser expands day-range tokens into concrete UTC `datetime` intervals, handles midnight cross-overs (`end_hhmm <= start_hhmm` adds `+1 day`), and proves that `B2457/26` is **INACTIVE** on Sep 20 while parallel runway closure `B2478/26` (`20-21 24 26-28 1400/2330`) is **ACTIVE** during our `22:50Z` departure.

### 4. Personal Reflections & Next Steps
- **Reflection**: Working with a real 102-page SimBrief LIDO Operational Flight Plan (`467` raw NOTAMs) revealed why pilots suffer from severe information overload. Over 60% of the NOTAMs in the Fukuoka FIR (`RJJJ`) section are tiny low-altitude drone polygons or artillery exercises hundreds of miles away in Hokkaido or Okinawa. Seeing our regex and temporal parser accurately structure all 467 NOTAMs into 45 ground-truth benchmark cases gave me strong confidence in the architecture.
- **Next Steps for December**: Convert the decoded coordinate strings and vertical limits (`F) ... G) ...`) into projected metric `Shapely` 2D/3D geometries using `PyProj`, and construct the 3D route corridor around the 23 waypoints of Flight `NH 990`.

### 5. Evidence Checklist to Attach to Teams Submission
- [x] `data/knowledge_base/icao_abbreviations.json` & `data/knowledge_base/notam_classification_rules.json`
- [x] `data/test_fixtures/nh990_kix_hnd_benchmark.json` (showing the 23 extracted waypoints & 45 labeled golden test cases)
- [x] Code snippet / screenshot of `backend/app/services/notam_parser.py` & `pytest` output passing `test_altitude_normalization_and_utc_midnight_rollover`
- [x] Screenshot of the V2 Apple HIG EFB UI architecture (`apple_efb_3d_dashboard.png`)

---

## Journal #2: December — GIS Coordinate Projection & 3D Geometric Modeling

### 1. Monthly Goal (Per Capstone Proposal)
> *"Convert the parsed coordinate strings into geographic spatial data (lines, polygons, or circles). Combine with altitude restrictions to construct 3D risk zone models. Use flight route data from SimBrief to construct a 3D flight trajectory."*

### 2. Hours Logged Summary (16.0 Hours)
- **Week 1 (4.0 hrs)**: Implemented Azimuthal Equidistant metric coordinate projection (`+proj=aeqd +lat_0=35.0 +lon_0=137.5`) using `pyproj.Transformer` in `backend/app/services/spatial_filter.py` so distances across Japan are measured with sub-meter accuracy in Nautical Miles (`1 NM = 1852 m`).
- **Week 2 (4.5 hrs)**: Built `_geometry_to_shapely_m()` converting all 6 NOTAM spatial types (`POINT` with `0.5 NM` safety buffer, `CIRCLE`, `POLYGON`, `POLYGON_WITH_ARC` using spherical minor-arc interpolation `interpolate_arc_points()`, `LINE_CORRIDOR`, and `AIRPORT_FACILITY`) into metric `Shapely` polygons and 3D GeoJSON features.
- **Week 3 (4.0 hrs)**: Constructed the 4D flight trajectory model from the 23 SimBrief waypoints (`RJBB` $\rightarrow$ `LELUS` $\rightarrow$ `UPMIN` $\rightarrow$ `DOPDA` $\rightarrow$ `KEC` $\rightarrow$ `TOC FL350` $\rightarrow$ `MENUR` $\rightarrow$ `TOD` $\rightarrow$ `AKSEL` $\rightarrow$ `WALLY` $\rightarrow$ `RJTT`), normalizing all Flight Levels and `AMSL`/`AGL`/`SFC`/`UNL` limits into standardized feet AMSL (`lower_ft_amsl` to `upper_ft_amsl`).
- **Week 4 (3.5 hrs)**: Verified 3D volume extrusion in `MapViewport.tsx` using `MapLibre GL JS` and `Deck.gl` (`PolygonLayer`, `PathLayer`, `LineLayer`, `ScatterplotLayer`).

### 3. Technical Reflection
Interpolating the 50 NM circular arc on NOTAM `P4551/26` (`THE LINE CONNECTING 253107N1280953E TO 255335N1283000E IS THE MINOR ARC WITH A RADIUS OF 50NM FM 261230N1273834E`) into a 16-segment closed `Shapely` polygon was a major GIS milestone that allowed seamless geometric operations on complex military airspace boundaries.

---

## Journal #3: January — Tail `N321SB` Turnaround Buffer & Compound Weather Analysis

### 1. Monthly Goal (Per Capstone Proposal)
> *"Add the new tracking functionality: use the aircraft's Tail Number to calculate the turnaround time buffer from the previous flight. Parse weather data (such as wind, thunderstorms) from the flight plan to assess potential delay risks."*

### 2. Hours Logged Summary (15.5 Hours)
- **Week 1 (4.0 hrs)**: Built `extract_weather_briefing()` to parse Page 11 of the SimBrief OFP, extracting **Tropical Cyclone SIGMET `D04` (`TC DUJUAN`)** (`N3130 E13750` moving to `N3225 E13820`, `75 NM` CB radius, top `FL550`), **Volcanic Ash SIGMET `P04` (`MT SAKURAJIMA`)** (`FL090` moving SE), and airport `METAR`/`TAF` bulletins for `RJBB`, `RJTT`, and `RJSN`.
- **Week 2 (4.0 hrs)**: Implemented `analyze_weather_hazards()` in `backend/app/services/flight_analyzer.py` to convert `TC DUJUAN` and `MT SAKURAJIMA` into 3D GeoJSON hazard volumes and synthesize **Compound Weather × NOTAM Risk Alerts** (flagging how `RJTT` destination thunderstorms `+TSRA BKN005` and `WET RUNWAY` compound `J1827/26` Runway `34R` CAT-2/3 downgrade to CAT-1 and `J1828/26` RCLL outage).
- **Week 3 (4.5 hrs)**: Developed `simulate_turnaround_buffer()` for Tail **`N321SB` (`A321-200`)** combining OFP scheduled vs. estimated block slippage (`+10 min` on Page 3), ATFM Flow Control (`NOTAM X5910/26` issuing EDCT delays for Tokyo Approach CTA, `+12 min`), `RJBB` single-runway departure queue in `34 kt` gusts (`B2478/26`, `+6 min`), and `RJTT` thunderstorm approach spacing (`+8 min`).
- **Week 4 (3.0 hrs)**: Built the interactive **Compound Weather & Tail `N321SB` Turnaround Simulator Sheet** (`OperationalModals.tsx`) with live sliders for scheduled ground turnaround time and inbound delay propagation.

---

## Journal #4: February — 3D Route Safety Corridor & 92.08% 4D Collision Filtering

### 1. Monthly Goal (Per Capstone Proposal)
> *"Build a 3D safety buffer around the flight path. Run a 4D (3D space + time) collision detection algorithm to automatically filter out 90% of irrelevant NOTAMs (e.g., obstacles too far away or low-altitude drones under a high-altitude cruise). Classify remaining threats into Critical, Warning, and Normal."*

### 2. Hours Logged Summary (18.0 Hours)
- **Week 1 (4.5 hrs)**: Implemented `build_3d_route_corridor()` in `backend/app/services/spatial_filter.py` creating a segmented 3D safety corridor across all 22 route legs: `±10 NM` horizontal buffer in terminal airspace (within `30 NM` of `RJBB`/`RJTT`), `±20 NM` en-route buffer along airways `Y43`/`Y21`, and `±2,000 ft` vertical safety envelope around each leg's altitude profile.
- **Week 2 (5.0 hrs)**: Implemented the 4-stage 4D collision algorithm (`evaluate_notam_4d()`):
  1. **Step A (Temporal Filter)** $\rightarrow$ Eliminated **79** temporally inactive NOTAMs (`B2457/26`, `J1843/26`, `J1784/26`, `J1864/26`).
  2. **Step B (Horizontal 2D GIS Corridor)** $\rightarrow$ Eliminated **278** spatially distant NOTAMs (`P4588/26` in Hokkaido, `P4551/26` in Okinawa, `P4688/26` offshore).
  3. **Step C (Vertical 3D Altitude Envelope)** $\rightarrow$ Eliminated low-altitude hazards underneath cruise/approach and **69** unused route/flow sectors.
  4. **Step D (Operational Threat Classification)** $\rightarrow$ Classified the **37** surviving threats (`92.08%` noise reduction from `467` raw NOTAMs!) into **2 `CRITICAL`**, **20 `WARNING`**, and **15 `INFO`**.
- **Week 3 (4.5 hrs)**: Built the interactive **4D Vertical Profile Cross-Section Chart** (`VerticalProfile.tsx`) and the top header **"Smart 4D Filter (37) • 92.08% Reduced" vs. "Raw Briefing (467)"** segmented control.
- **Week 4 (4.0 hrs)**: Authored the comprehensive 7-test `pytest` suite (`backend/tests/test_4d_filtering.py`) verifying 100% accuracy across all **45 Golden Test Cases**.

---

## Journal #5: March — Plain-English ICAO Translation, Cross-Platform Packaging & Open-Source Release

### 1. Monthly Goal (Per Capstone Proposal)
> *"Use the Doc 8400 dictionary to automatically translate the remaining all-caps NOTAM codes into plain, easy-to-read English sentences. Connect the data to the UI to display the 3D route, red warning zones, closed runways, and weather alerts. Package the software for multiple platforms (Windows, Mac, Linux, Web/iPad), open-source the code on GitHub (MIT License), and write a blog post."*

### 2. Hours Logged Summary (17.0 Hours)
- **Week 1 (4.5 hrs)**: Implemented `NotamTranslator` (`backend/app/services/translator.py`) using phrase-level grammar rules and our 1,050-term `icao_abbreviations.json` dictionary to convert telegraphic NOTAMs into natural English sentences and operational impact banners, with a one-click `"Compare Raw NOTAM"` toggle in `AlarmsSidebar.tsx`.
- **Week 2 (4.5 hrs)**: Built the FastAPI backend (`backend/app/main.py`) and live SimBrief OFP PDF upload & custom NOTAM sandbox (`/api/analyze/pdf` and `/api/analyze/notam-text`).
- **Week 3 (4.5 hrs)**: Configured iPadOS Progressive Web App support (`manifest.webmanifest`) and packaged the desktop application via `Electron` (`electron-builder`), embedding a zero-dependency Node.js loopback HTTP server (`frontend/electron/main.mjs`) so MapLibre GL WebGL workers and 3D Deck.gl layers render flawlessly inside the compiled Windows executable (`AVIATOR-EFB-1.0.0-win-x64.exe`), plus GitHub Actions CI/CD (`.github/workflows/release-builds.yml`) for Windows `.exe`, macOS `.dmg`, and Debian Linux `.deb`.
- **Week 4 (3.5 hrs)**: Published the repository under the **MIT License** (`LICENSE`, `README.md`) to `https://github.com/Snowy-Collie/AVIATOR.git` and authored the engineering blog article (`school_deliverables/BLOG_POST_ARTICLE.md`).

---

## Journal #6: April — Official Project Website, Logo Design, User Testing & Final Polish

### 1. Monthly Goal (Per Capstone Proposal)
> *"Record a demonstration video and upload it to YouTube. Make the official website for the project and design a logo. Invite aviation enthusiasts, student pilots, or travelers to test the software. Collect their feedback via surveys or interviews to fix bugs and improve the UI."*

### 2. Hours Logged Summary (14.0 Hours)
- **Week 1 (4.5 hrs)**: Designed the minimalist vector squircle **AVIATOR Logo** (`AviatorLogo.tsx` & `public/aviator-icon.svg`) and built the standalone Apple-style **Official Project Website** (`LandingShowcase.tsx` at `#/overview`) featuring the Hero showcase, live benchmark KPI telemetry, the 2017 Air Canada 759 SFO Runway 28L motivation story, and the Multi-Platform Download Center.
- **Week 2 (4.5 hrs)**: Conducted user testing with student pilots, flight simulation enthusiasts, and aviation travelers using our 10-question structured survey (`school_deliverables/SURVEY_AND_FEEDBACK_TEMPLATE.md`).
- **Week 3 (5.0 hrs)**: Executed V2 UI and engineering iterations based on tester feedback:
  1. Fixed the Windows `.exe` white-map WebGL worker restriction by serving `dist/` over an embedded `127.0.0.1` loopback HTTP server in `electron/main.mjs` with an offline dark style fallback.
  2. Separated the **Official Project Website** (`#/overview`) from the pure operational **3D EFB Cockpit View** (`#/efb`), removing demo distractions from the cockpit HUD.
  3. Staggered SVG callout pills on the **4D Vertical Profile Cross-Section** so zero labels overlap.
