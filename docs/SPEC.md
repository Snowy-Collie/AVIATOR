# AVIATOR Capstone System Specification (`SPEC.md`)

**Project Title**: 3D Flight Route & GIS-based Smart NOTAM Filtering and Analysis System  
**Architecture Paradigm**: 100% Offline-Capable / Zero Paid External API Dependency  
**Primary Benchmark Flight**: SimBrief LIDO OFP `NH 990` (`ANA990`), `RJBB` (KIX) ➔ `RJTT` (HND), Alternate `RJSN` (KIJ), `20 SEP 2026`, Aircraft `A321-200` (`N321SB`)

---

## 1. System Architecture & End-to-End Pipeline

The system eliminates ~90% of irrelevant NOTAM noise from multi-page operational flight plans (such as 102-page SimBrief LIDO OFP briefings containing 460+ raw NOTAMs) using deterministic 4D spatial-temporal geometry intersection, domain rule classification, and human-readable ICAO translation.

```mermaid
flowchart LR
    subgraph Ingestion ["1. Offline PDF / Text Ingestion"]
        A["SimBrief LIDO OFP PDF<br/>(PyMuPDF / pdfplumber)"]
        B["Raw NOTAM / METAR / TAF Text"]
        KB["ICAO Knowledge Base<br/>(Doc 8400 + Annex 15 JSON)"]
    end

    subgraph Parser ["2. Regex + Rule / Local LLM Hybrid Parser"]
        C["Flight Metadata &<br/>4D Trajectory Extractor"]
        D["Weather & SIGMET<br/>Extractor (TC / VA / METAR / TAF)"]
        E["Spatial Geometry &<br/>LIDO Schedule Parser"]
    end

    subgraph Engine4D ["3. 4D Filtering & Simulation Engine"]
        F["Temporal Window<br/>Intersection Engine"]
        G["3D Route Corridor Buffer<br/>(Shapely + PyProj GIS)"]
        H["Threat Classifier &<br/>ICAO Plain-English Translator"]
        I["Turnaround Buffer<br/>Risk Simulator (N321SB)"]
    end

    subgraph Visualizer ["4. 2D/3D Cross-Platform Visualizer"]
        J["CesiumJS / Deck.gl<br/>3D Corridor & Volumes"]
        K["Airport Diagram &<br/>Runway/Taxiway Status Overlay"]
        L["Smart Briefing Dashboard<br/>(Web, iPad, macOS, Win, Linux)"]
    end

    A --> C
    A --> D
    A --> E
    B --> E
    KB --> E
    KB --> H
    C --> F
    C --> G
    C --> I
    D --> G
    D --> I
    E --> F
    F --> G
    G --> H
    H --> J
    H --> K
    H --> L
    I --> L
```

### 1.1 Stage-by-Stage Processing Flow
1. **Stage 1 — Offline Document Ingestion (`backend/app/parsers/ofp_parser.py`)**:
   - Accepts an uploaded SimBrief LIDO OFP PDF (e.g., `RJBBRJTT_PDF_1789941272.99891715.pdf`) or pasted raw NOTAM/weather text.
   - Extracts Flight Metadata (Pages 1–3, 7, 9), the 4D Flight Log Trajectory (Pages 4–5), Airport Weather & SIGMETs (Page 11), and all sectioned NOTAM blocks (`DEPARTURE AIRPORT`, `DESTINATION AIRPORT`, `DESTINATION ALTERNATE`, `EXTENDED AREA FIR/UIR & RESTRICTED AIRSPACE`, `ROUTE`, and `COMPANY NOTAM`).
2. **Stage 2 — Regex + Rule/LLM Hybrid Parser (`backend/app/parsers/notam_parser.py`)**:
   - **Deterministic Primary Path**: Uses compiled regular expressions from `data/knowledge_base/notam_classification_rules.json` to parse coordinates (`DDMMSS.ssN/SDDDMMSS.ssE/W`, `N/SDDMM.m`), spatial shapes (`POINT`, `CIRCLE`, `POLYGON`, `LINE_CORRIDOR`, `POLYGON_WITH_ARC`, `AIRPORT_FACILITY`), vertical limits (`F) ... G) ...`), and LIDO schedules (`19-21 24 26-28 1400/2330`).
   - **Fallback Path**: Ambiguous free-text remarks (`RMK: ...`) are structured via deterministic rule heuristics or an optional local/offline LLM adapter while strictly preserving coordinate and time ground truth.
3. **Stage 3 — 4D Spatial-Temporal Filtering Engine (`backend/app/services/filter_engine.py`)**:
   - **Temporal Gate**: Evaluates NOTAM `VALID` headers and LIDO day/time schedule lines against the phase-specific operational window:
     - *Departure Airport (`RJBB`)*: `[STD - 30 min, OFF + 30 min]` (`22:20Z` to `23:40Z` on `20 SEP 2026`).
     - *En-Route (`RJJJ` FIR / `ROUTE`)*: `[OFF, ON + 15 min]` (`23:10Z` on `20 SEP` to `00:22Z` on `21 SEP`).
     - *Destination Airport (`RJTT`)*: `[ON - 30 min, STA + 45 min]` (`23:37Z` on `20 SEP` to `01:00Z` on `21 SEP`).
     - *Alternate Airport (`RJSN`)*: `[ON, Bulletin End]` (`00:07Z` to `03:52Z` on `21 SEP`).
   - **3D Spatial Gate (`Shapely` + `PyProj`)**:
     - Projects WGS84 (`EPSG:4326`) coordinates into a local metric projection (`EPSG:3857` or azimuthal equidistant / UTM Zone 53N/54N) to construct a 3D segmented flight tube around each leg `(WP_i ➔ WP_{i+1})`:
       - **Terminal Lateral Buffer**: $\pm 10\text{ NM}$ around departure/arrival procedures (`UPMIN1`, `AKSEL1A`).
       - **En-Route Lateral Buffer**: $\pm 20\text{ NM}$ around cruise airways (`Y43`, `Y21`).
       - **Vertical Buffer**: $\pm 2,000\text{ ft}$ around the leg's climb/cruise/descent altitude profile `[min(alt_i, alt_{i+1}) - 2000, max(alt_i, alt_{i+1}) + 2000]`.
     - Computes exact lateral distance in Nautical Miles (`min_lateral_distance_nm`), Closest Point of Approach (`nearest_waypoint_ident`), and vertical overlap (`vertical_overlap`).
4. **Stage 4 — Plain-English Translator (`backend/app/services/translator.py`)**:
   - Expands cryptic ICAO abbreviations using `data/knowledge_base/icao_abbreviations.json` (1,050+ entries extracted from ICAO Doc 8400 + LIDO operational phrases) into clear pilot-facing advisories while preserving raw text for legal cross-reference.

---

## 2. Strict Data Contracts (Pydantic / TypeScript Schemas)

All backend endpoints (`FastAPI`) and frontend components (`React + TypeScript`) MUST adhere to these exact data contracts.

### 2.1 `Waypoint3D` & `FlightPlan`

```python
from datetime import datetime
from typing import Literal, Optional
from pydantic import BaseModel, Field

class Waypoint3D(BaseModel):
    sequence: int = Field(..., description="1-based sequence index along route")
    ident: str = Field(..., description="Waypoint or airport identifier, e.g. 'RJBB', 'LELUS', 'TOC', 'RJTT'")
    name: str = Field(..., description="Full facility or fix name")
    airway_or_procedure: str = Field(..., description="SID, Airway, DCT, or STAR, e.g. 'UPMIN1', 'Y43', 'AKSEL1A'")
    phase: Literal["DEPARTURE", "CLIMB", "CRUISE", "DESCENT_APPROACH", "ARRIVAL"]
    lat: float = Field(..., ge=-90.0, le=90.0, description="Decimal degrees latitude (WGS84)")
    lon: float = Field(..., ge=-180.0, le=180.0, description="Decimal degrees longitude (WGS84)")
    flight_level: int = Field(..., ge=0, description="Planned Flight Level, e.g. 350")
    altitude_ft: int = Field(..., ge=0, description="Planned altitude in feet AMSL, e.g. 35000")
    mora_ft: int = Field(..., ge=0, description="Minimum Off-Route Altitude in feet")
    leg_eet_minutes: int = Field(..., ge=0, description="Segment elapsed time in minutes")
    cumulative_ttlt_minutes: int = Field(..., ge=0, description="Cumulative flight time from takeoff (OFF) in minutes")
    eto_utc: datetime = Field(..., description="Estimated Time Over waypoint in UTC")
    leg_distance_nm: float = Field(..., ge=0.0)
    remaining_distance_nm: float = Field(..., ge=0.0)
    ground_speed_kt: int = Field(..., ge=0)

class AirportEndpoint(BaseModel):
    icao: str
    iata: str
    name: str
    planned_runway: str
    lat: float
    lon: float
    elevation_ft: int

class FlightPlan(BaseModel):
    flight_number_iata: str = "NH 990"
    flight_number_icao: str = "ANA990"
    date: str = "2026-09-20"
    aircraft_type: str = "A321-200"
    tail_registration: str = "N321SB"
    departure: AirportEndpoint
    destination: AirportEndpoint
    alternate: AirportEndpoint
    std_out_utc: datetime
    etd_off_utc: datetime
    eta_on_utc: datetime
    sta_in_utc: datetime
    bulletin_valid_start_utc: datetime
    bulletin_valid_end_utc: datetime
    route_string: str
    trajectory_4d: list[Waypoint3D]
```

### 2.2 `Geometry3D`, `ParsedNotam`, and `FilterResult`

```python
class Coordinate2D(BaseModel):
    lat: float = Field(..., ge=-90.0, le=90.0)
    lon: float = Field(..., ge=-180.0, le=180.0)

class ArcDefinition(BaseModel):
    start: Coordinate2D
    end: Coordinate2D
    center: Coordinate2D
    radius_nm: float
    arc_type: Literal["MINOR_ARC", "MAJOR_ARC"] = "MINOR_ARC"

class Geometry3D(BaseModel):
    type: Literal[
        "POINT",
        "CIRCLE",
        "POLYGON",
        "POLYGON_WITH_ARC",
        "LINE_CORRIDOR",
        "AIRPORT_FACILITY",
        "FIR_SECTOR_OR_ROUTE",
    ]
    coordinates: Optional[Coordinate2D] = None
    center: Optional[Coordinate2D] = None
    radius_m: Optional[float] = None
    radius_nm: Optional[float] = None
    half_width_m: Optional[float] = None
    centerline_coordinates: Optional[list[Coordinate2D]] = None
    vertices: Optional[list[Coordinate2D]] = None
    arc_definition: Optional[ArcDefinition] = None
    interpolated_polygon_vertices: Optional[list[Coordinate2D]] = None
    airport_icao: Optional[str] = None
    affected_runway: Optional[str] = None
    affected_taxiway: Optional[str] = None
    lower_limit_ft: int = Field(0, description="Lower vertical limit in feet AMSL/AGL (GND/SFC = 0)")
    upper_limit_ft: int = Field(99900, description="Upper vertical limit in feet AMSL/AGL (UNL = 99900)")

class FilterResult(BaseModel):
    keep_in_briefing: bool = Field(..., description="True if relevant to flight; False if filtered out as noise")
    threat_level: Literal["CRITICAL", "WARNING", "INFO", "IRRELEVANT"]
    is_temporally_active: bool
    temporal_reason: str
    min_lateral_distance_nm: Optional[float]
    intersects_lateral_corridor: bool
    nearest_waypoint_ident: Optional[str]
    route_altitude_at_cpa_ft: Optional[int]
    vertical_overlap: bool
    filter_decision_summary: str = Field(..., description="Explicit human-readable explanation of why the NOTAM was kept or filtered out")

class ParsedNotam(BaseModel):
    notam_id: str
    valid_header: Optional[str] = None
    major_section: str
    sub_section: str
    location_icao: str
    pdf_page: int
    raw_text: str
    plain_english_translation: str
    category: Literal[
        "RUNWAY",
        "TAXIWAY",
        "APPROACH_ILS",
        "AIRSPACE_RESTRICTION",
        "OBSTACLE",
        "FLOW_CONTROL",
        "DRONE_BALLOON",
    ]
    geometry_3d: Geometry3D
    filter_result: FilterResult
```

---

## 3. Turnaround Buffer Simulation Module (`backend/app/services/turnaround_simulator.py`)

Because the system operates **100% offline without paid flight-tracking APIs**, preceding flight turnaround buffer risks are simulated deterministically using data already present in the OFP package:
1. **Inputs**:
   - **Tail Registration & Aircraft Type**: `N321SB` (`A321-200`, 174 PAX, minimum standard turnaround time $T_{\text{min\_turn}} = 45\text{ min}$ for domestic trunk / $60\text{ min}$ with catering).
   - **OFP Scheduled vs. Estimated Block Times (Page 3)**:
     - Scheduled `OUT`: `22:50Z`, `OFF`: `23:10Z`, Scheduled `ON`: `23:57Z`, Scheduled `IN`: `00:05Z` (Scheduled Block = `01h 15m`).
     - Estimated `ON`: `00:07Z`, Estimated `IN`: `00:15Z` (Estimated Block = `01h 25m` ➔ **+10 min en-route/arrival delay** already baked into OFP!).
   - **Active ATFM Flow Control NOTAMs (Page 22)**:
     - `X5910/26`: `FLOW CTL ... AREA: TOKYO APCH CTA / PROC: EXP DEP CLR TIME WILL BE ISSUED TO ACFT FOR RJTT` (`VALID 20-SEP 2120Z - 21-SEP 0200Z`) ➔ adds simulated EDCT ground hold delay distribution ($+10\text{ to }+25\text{ min}$).
   - **Departure & Destination METAR/TAF & Runway State (Pages 9, 11, 16, 19)**:
     - `RJBB`: `TEMPO 2022/2101 36024G34KT` (crosswind gusts on `RWY 24L` while parallel `RWY 06L/24R` is `CLSD` per `B2478/26` -> single-runway departure queue).
     - `RJTT`: `TEMPO 2000 +TSRA BR FEW003 BKN005 FEW020CB`, `WET RUNWAY`, plus `J1827/26` (`RWY 34R CAT-2/3 DOWNGRADED TO CAT-1`, `REDL PARTLY U/S`) and `J1828/26` (`RCLL U/S`) -> increased landing spacing and potential holding/go-around risk.
2. **Simulation Output (`TurnaroundRiskReport`)**:
   - Computes **Schedule Slippage**, **Required vs. Available Turnaround Buffer** for configurable inbound turnaround windows (e.g., 45 / 60 / 90 min), **Delay Propagation Probability**, and **Actionable Dispatcher/PIC Recommendations** (e.g., *Request GPU/dual-bridge boarding at RJBB, monitor EDCT for RJTT CTA, and brief RJSN alternate fuel margins*).

---

## 4. Cross-Platform Target Architecture

The frontend (`frontend/`) is designed from day one to run across five target environments from a single codebase:
1. **Web & iPadOS (Safari / PWA)**:
   - Responsive split-pane layout with touch-friendly 44px minimum tap targets, collapsible bottom/side drawer for NOTAM inspection, and WebGL hardware-accelerated 2D/3D canvas (`CesiumJS` / `Deck.gl` / `MapLibre`).
2. **Desktop Native Packaging (macOS, Windows, Debian/GNOME Linux)**:
   - Packaged via **Tauri v2** (or Electron wrapper) bundling the static React/TypeScript frontend with the local Python FastAPI sidecar (`PyInstaller` binary) so pilots and dispatchers can drag-and-drop SimBrief PDFs with zero internet connectivity.
