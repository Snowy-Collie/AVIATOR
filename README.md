# AVIATOR — 3D Flight Route & GIS-based Smart NOTAM Filtering and Analysis System

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Python 3.11+](https://img.shields.io/badge/Python-3.11%2B-3776AB.svg)](#)
[![FastAPI](https://img.shields.io/badge/Backend-FastAPI%20%2B%20Shapely%20%2B%20PyProj-009688.svg)](#)
[![React + MapLibre + Deck.gl](https://img.shields.io/badge/Frontend-React%20%2B%20MapLibre%20%2B%20Deck.gl-0A84FF.svg)](#)
[![Pytest TDD](https://img.shields.io/badge/Tests-7%2F7%20Passed%20(45%2F45%20Golden%20Cases)-30D158.svg)](#)

> **"92.08% Less NOTAM Clutter. 4D Spatial Intelligence for Modern Flight Briefings."**

**AVIATOR** is an open-source, 100% offline-capable Electronic Flight Bag (EFB) and aviation GIS analysis platform that ingests pilot flight briefing packages (**SimBrief LIDO Operational Flight Plan PDFs** and raw telegraphic NOTAM text), extracts **4D flight trajectories** (3D route + UTC time window) and **3D NOTAM spatial volumes**, eliminates **~92.08% of irrelevant NOTAM noise** via 4D spatio-temporal geometry intersection, translates cryptic ICAO Doc 8400 codes into natural plain English, and visualizes active threats, closed runways, weather hazards, and turnaround buffer risks in 2D/3D.

---

## 1. Motivation: The 2017 San Francisco Runway 28L Wake-Up Call

On July 7, 2017, **Air Canada Flight 759 (`C-FKCK`)** was cleared for a night visual approach to **Runway 28R** at San Francisco International Airport (`KSFO`). Parallel **Runway 28L** was closed for maintenance under NOTAM `!SFO 07/046 SFO RWY 28L CLSD`—a single line of all-caps text buried on page 8 of a 27-page dispatch briefing package. Expecting two lit parallel runways, the flight crew mistook open Runway 28R for 28L and lined up on parallel **Taxiway C**, where four wide-body and narrow-body airliners loaded with fuel and passengers were holding for takeoff, descending to **59 feet AGL** before initiating a go-around.

AVIATOR directly solves this human-factors failure by:
1. **Filtering out ~90%+ of irrelevant geographic and temporal noise** (such as unlit obstacles 600 NM away in Okinawa or Hokkaido, or runway closures scheduled on different days of the month).
2. **Binding inline-coordinate-free airport NOTAMs** (`RWY`, `TWY`, `ILS`) to exact runway threshold polygons (`data/knowledge_base/airport_runways_gis.json`) and rendering closed/downgraded runways in high-contrast 3D directly on the approach map.
3. **Translating telegraphic ICAO codes into clear English** paired with compound weather (`METAR`/`TAF`/`SIGMET`) and tail turnaround buffer analysis.

---

## 2. Benchmark Results on SimBrief LIDO OFP (`NH 990` `RJBB` ➔ `RJTT`)

Evaluated against a real 102-page SimBrief LIDO OFP (`RJBBRJTT_PDF_1789941272.99891715.pdf`) for **Flight NH 990 (`ANA990`)** from Kansai International (`RJBB`/`KIX`, RWY `24L`) to Tokyo Haneda (`RJTT`/`HND`, RWY `34R`), Alternate Niigata (`RJSN`/`KIJ`, RWY `10`), on `20 SEP 2026` (`A321-200`, Tail `N321SB`):

| Metric | Value | Breakdown / Details |
| :--- | :--- | :--- |
| **Total Raw Bulletin NOTAMs** | **467** | Extracted across Pages 12–95 (`RJBB`, `RJTT`, `RJSN`, `RJJJ FIR`, `ROUTE`, `COMPANY`) |
| **Filtered Irrelevant Noise** | **430 (92.08%)** | `278` Outside Lateral Corridor • `79` Temporally Inactive • `69` Unused Route/Sector • `4` Below Vertical Corridor |
| **Surviving Active Threats** | **37 (7.92%)** | `2` **CRITICAL** (`J1827/26` RWY 34R CAT-1 Downgrade, `J1828/26` RWY 34R RCLL U/S) • `20` **WARNING** • `15` **INFO** |
| **Golden Test Cases Verified** | **45 / 45 (100%)** | Covers Cases A (Schedule Closures), B (CAT Downgrade), C (Point/Circle), D (Polygon), E (Line Corridor), F (Minor Arc) |

---

## 3. Repository Architecture

```text
AVIATOR_CapStone/
├── backend/
│   ├── app/
│   │   ├── main.py                  # FastAPI REST endpoints (/api/benchmark/nh990, /api/demos/sfo-2017, /api/analyze/...)
│   │   ├── models/schemas.py        # Strict Pydantic v2 schemas (FlightPlan, Waypoint3D, ParsedNotam, Geometry3D, FilterResult)
│   │   └── services/
│   │       ├── notam_parser.py      # Regex/NLP spatial geometry, altitude normalization & LIDO schedule parser
│   │       ├── translator.py        # ICAO Doc 8400 & Annex 15 plain-English translator (1,050+ abbreviations)
│   │       ├── spatial_filter.py    # PyProj + Shapely 3D route corridor buffer & 4D collision engine
│   │       └── flight_analyzer.py   # METAR/TAF/SIGMET 3D weather hazard & N321SB turnaround buffer simulator
│   └── tests/
│       └── test_4d_filtering.py     # Pytest TDD suite validating all 45 golden cases & 92.08% noise reduction
├── data/
│   ├── knowledge_base/
│   │   ├── icao_abbreviations.json          # 1,050 ICAO Doc 8400 abbreviations + 257 NOTAM Q-codes
│   │   ├── notam_classification_rules.json  # Threat classification rules & spatial/temporal regex library
│   │   └── airport_runways_gis.json         # Exact runway thresholds & polygons for RJBB, RJTT, RJSN, KSFO
│   └── test_fixtures/
│       └── nh990_kix_hnd_benchmark.json     # Extracted 4D trajectory (23 waypoints), weather, 467 NOTAMs & 45 golden cases
├── frontend/
│   ├── electron/main.mjs            # Native desktop wrapper for Windows (.exe), macOS (.dmg), and Linux (.deb)
│   ├── public/
│   │   ├── manifest.webmanifest     # iPadOS / Web Progressive Web App (PWA) manifest
│   │   └── fallback_data/           # Offline static JSON bundles for zero-backend static hosting
│   └── src/
│       ├── App.tsx                  # Apple HIG dark vibrancy shell with iPadOS Segmented Controls
│       └── components/
│           ├── MapViewport.tsx      # 2D/3D MapLibre GL + Deck.gl volumetric airspace & runway visualizer
│           ├── AlarmsSidebar.tsx    # Classified NOTAM cards with side-by-side plain-English vs raw translator
│           ├── VerticalProfile.tsx  # Interactive 4D SVG vertical cross-section chart (0–389 NM, GND–FL400)
│           ├── OperationalModals.tsx# Compound Weather × NOTAM Risk & N321SB Turnaround Simulator + PDF Sandbox
│           └── LandingShowcase.tsx  # Apple-style Official Project Overview & Multi-Platform Download Center
├── scripts/
│   ├── build_knowledge_base.py      # Extracts knowledge base from 3298.pdf (Doc 8400) & 3737.pdf (Annex 15)
│   ├── build_airport_gis.py         # Generates airport_runways_gis.json
│   └── extract_simbrief_benchmark.py# Extracts golden benchmark from RJBBRJTT_PDF_1789941272.99891715.pdf
├── docs/
│   ├── SPEC.md                      # System architecture & data contract specification
│   └── APPLE_DESIGN_RULES.md        # Apple Design & Emil Kowalski UI polish engineering guidelines
└── .github/workflows/
    └── release-builds.yml           # Automated CI/CD for Pytest + Windows (.exe), macOS (.dmg), Linux (.deb)
```

---

## 4. Quick Start & Build Instructions

### 4.1 Run Backend & Pytest Suite
```bash
pip install fastapi uvicorn pydantic pymupdf pdfplumber shapely pyproj pytest httpx python-multipart
pytest backend/tests/test_4d_filtering.py -v
python -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000
```

### 4.2 Run Web / iPadOS PWA Frontend
```bash
cd frontend
npm install
npm run dev
```
Open `http://127.0.0.1:5173/` in any modern browser or iPad Safari ("Add to Home Screen" for full-screen standalone EFB mode).

### 4.3 Build Native Desktop Packages (Windows `.exe`, macOS `.dmg`, Linux `.deb`)
```bash
cd frontend
npm run dist:win    # Generates frontend/release/AVIATOR-EFB-1.0.0-win-x64.exe
npm run dist:mac    # Generates macOS .dmg
npm run dist:linux  # Generates Debian/GNOME .deb & AppImage
```
