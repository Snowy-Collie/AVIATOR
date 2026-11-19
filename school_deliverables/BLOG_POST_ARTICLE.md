# Eliminating 92.08% of Pre-Flight NOTAM Clutter with 4D Spatial-Temporal GIS & ICAO NLP

**By the AVIATOR Capstone Engineering Team**  
*Open-Source Aviation Safety & Electronic Flight Bag (EFB) Architecture • MIT License*

---

## 1. The Hidden Crisis in Modern Cockpits: When a 102-Page Briefing Hides a Closed Runway

Before every commercial flight, pilots receive an Operational Flight Plan (OFP) containing route waypoints, fuel calculations, weather reports (`METAR`, `TAF`, `SIGMET`), and **NOTAMs** (*Notices to Air Missions*). Originally designed for 1920s teletype machines, NOTAMs are still transmitted in dense, all-caps telegraphic abbreviations.

As global airspace has grown more complex, pre-flight NOTAM bulletins have ballooned from a few critical alerts into **60-to-100+ page walls of text**. When everything is marked as an alert, nothing stands out.

On the night of **July 7, 2017**, the danger of buried NOTAMs nearly caused the deadliest aviation disaster in history. **Air Canada Flight 759 (`C-FKCK`)** was cleared for a visual approach to **Runway 28R** at San Francisco International Airport (`KSFO`). Parallel **Runway 28L** was closed for maintenance, with its lights turned off except for a flashing closure marker. That closure notice—`!SFO 07/046 SFO RWY 28L CLSD`—was buried on **page 8 of a 27-page briefing package**. Expecting to see two lit parallel runways, the pilots mistook open Runway 28R for 28L and lined up on parallel **Taxiway C**, where four airliners loaded with fuel and passengers were waiting for takeoff. The Airbus A320 descended to **59 feet above the ground** before initiating a go-around.

We built **AVIATOR** (*3D Flight Route & GIS-based Smart NOTAM Filtering and Analysis System*) to ensure that critical runway closures, approach lighting downgrades, and airspace hazards are never lost in a sea of irrelevant text again.

---

## 2. Inside Our Golden Benchmark: Flight `NH 990` (`RJBB` ➔ `RJTT`)

To test AVIATOR against real-world airline dispatch conditions without relying on paid external APIs, we extracted a comprehensive golden benchmark dataset (`data/test_fixtures/nh990_kix_hnd_benchmark.json`) from a **102-page SimBrief LIDO Operational Flight Plan** for **Flight NH 990 (`ANA990`)**:
- **Route**: Kansai International (`RJBB`/`KIX`, Planned Takeoff Runway `24L`, `STD 22:50Z`, `OFF 23:10Z`) $\rightarrow$ Tokyo Haneda (`RJTT`/`HND`, Planned Landing Runway `34R`, `ON 00:07Z +1 day`, `STA 00:15Z +1 day`), Alternate Niigata (`RJSN`/`KIJ`, Planned Runway `10`).
- **Aircraft**: Airbus `A321-200`, Tail Registration `N321SB`, Cruise `FL350` (`35,000 ft`), Total Ground Distance `389 NM` across **23 4D waypoints**.
- **Raw NOTAM Volume**: Pages 12 through 95 of the PDF contain **467 raw NOTAMs**.

Why does a 57-minute domestic flight from Osaka to Tokyo contain 467 NOTAMs? Because the Fukuoka Flight Information Region (`RJJJ FIR`) covers the entire Japanese archipelago. A traditional text briefing dumps every unlit chimney, 1-kilogram hobbyist drone, and military firing exercise from **Hokkaido** (550+ NM northeast) to **Okinawa** (600+ NM southwest) onto the pilot's lap.

---

## 3. How the 4D Spatio-Temporal Filtering Engine Removes 92.08% of Noise

AVIATOR processes raw OFP PDFs and NOTAM text through a four-stage deterministic pipeline powered by `PyMuPDF`, `PyProj`, and `Shapely`:

### Stage A: Temporal Schedule & UTC Midnight Rollover Evaluation
LIDO NOTAMs frequently contain complex day-of-month schedules such as:
- `B2478/26` (at `RJBB`): `20-21 24 26-28 1400/2330` — `RWY 06L/24R CLSD DUE TO MAINT`
- `B2457/26` (at `RJBB`): `18 22-23 25 29-30 1500/2130` — `RWY 06R/24L CLSD DUE TO MAINT`
- `J1843/26` (at `RJTT`): `03-04 08 10-11 15 17-18 22 24-25 29 1530/2130` — `RWY 16L/34R CLSD DUE TO MAINT`

Notice the trap: `B2457/26` and `J1843/26` refer to our **exact planned takeoff and landing runways (`24L` and `34R`)**! A simple keyword search for `"RWY 24L CLSD"` or `"RWY 34R CLSD"` would trigger a false alarm. AVIATOR's temporal engine (`evaluate_temporal_schedule()`) expands LIDO day ranges and cross-midnight UTC intervals (`2200/1300`) against our flight's phase-specific operational windows on **September 20–21, 2026**, automatically filtering out **79 temporally inactive NOTAMs** while keeping active parallel runway closure `B2478/26`.

### Stage B: 2D/3D Metric GIS Projection & Corridor Buffering
Using `PyProj` (`+proj=aeqd` Azimuthal Equidistant metric projection centered on `35.0°N, 137.5°E`) and `Shapely`, AVIATOR converts all six NOTAM spatial formats into 3D geometries:
1. **Point Obstacles (`POINT`)**: e.g., `B2130/26` (`PSN: 343243.0N1352552.0E ELEV: 374FT AMSL`).
2. **Radius Circles (`CIRCLE`)**: e.g., `J1784/26` (`RADIUS 60M CENTER 353751N1395305E`).
3. **Polygons (`POLYGON`)**: e.g., `P4383/26` (`BOUNDED BY FLW POINTS ...` Higashifuji firing area).
4. **Polygons with Circular Arcs (`POLYGON_WITH_ARC`)**: e.g., `P4551/26` (`THE LINE CONNECTING ... IS THE MINOR ARC WITH A RADIUS OF 50NM FM ...`).
5. **Line Corridors (`LINE_CORRIDOR`)**: e.g., `J1864/26` (`70M EITHER SIDE OF A LINE ...`).
6. **Airport Facilities (`AIRPORT_FACILITY`)**: Coordinate-free runway, taxiway, and ILS NOTAMs are bound to exact threshold polygons in `data/knowledge_base/airport_runways_gis.json`.

Around the 22 flight legs connecting our 23 waypoints, AVIATOR builds a segmented 3D safety tube (`±10 NM` lateral buffer in terminal airspace within `30 NM` of `RJBB`/`RJTT`, and `±20 NM` en-route). Any extended-area NOTAM outside this horizontal tube—accounting for **278 spatially distant NOTAMs**—is immediately filtered out.

### Stage C: Vertical 3D Altitude Envelope Intersection
Even when a hazard lies near the lateral track, AVIATOR normalizes all vertical limits (`F) SFC/GND` $\rightarrow 0\text{ ft}$, `G) UNL` $\rightarrow 99,999\text{ ft}$, `FLxxx`, `FT AMSL/AGL`) and checks whether `[lower_ft_amsl, upper_ft_amsl]` intersects the aircraft's altitude envelope `[leg_min_alt - 2,000 ft, leg_max_alt + 2,000 ft]`. Low-altitude urban drones (`<1,000 ft AMSL`) and unused airways/foreign flow control sectors (**73 additional NOTAMs**) are cleanly separated.

### Stage D: The Final Score — 467 Raw NOTAMs Reduced to 37 Actionable Threats
Out of **467 raw NOTAMs**, **430 (`92.08%`)** are filtered out with an explicit, auditable `filter_decision_summary`. Only **37 (`7.92%`)** relevant notices survive:
- **2 `CRITICAL` Alerts**:
  - `J1827/26`: Planned landing **Runway 34R** at Tokyo Haneda (`RJTT`) has its **CAT-2/3 approach lighting system downgraded to CAT-1**, with Runway Edge Lights (`REDL`) partly unserviceable.
  - `J1828/26`: Planned landing **Runway 16L/34R** has its **Runway Centerline Lights (`RCLL`) unserviceable**.
- **20 `WARNING` Alerts**: Active parallel runway closure `B2478/26` (`RJBB RWY 06L/24R CLSD`), suspended Runway Incursion Warning systems (`B2043/26`, `J1678/26`), active taxiway closures (`B2479/26`, `E5207/26`), and ATFM Flow Control (`X5910/26` issuing EDCT delays for Tokyo Approach CTA).
- **15 `INFO` Advisories**: Planned landing runway surface grooving partly erased (`J1623/26`, `J1541/26`), terminal chimney obstacles, and FIR advisories.

---

## 4. Plain-English ICAO Doc 8400 Translation & Compound Weather Intelligence

Using **1,050 official abbreviations and 257 NOTAM Q-codes** extracted from **ICAO Doc 8400 (`3298.pdf`)** and **ICAO Annex 15 (`3737.pdf`)**, AVIATOR translates every surviving NOTAM into clear English while allowing one-click side-by-side comparison with the raw LIDO telegraphic text.

Furthermore, AVIATOR's `FlightWeatherAndTurnaroundAnalyzer` cross-checks active NOTAMs against parsed `METAR`, `TAF`, and `SIGMET` data:
- At destination `RJTT`, the forecast shows **heavy thunderstorm rain and mist (`TEMPO +TSRA BR`) with a 500-foot broken ceiling (`BKN005`) and a wet runway**. AVIATOR automatically raises a **Compound Operational Risk Alert** linking this severe weather to `J1827/26` (Runway 34R CAT-1 downgrade), `J1828/26` (RCLL outage), and `J1623/26` (erased runway grooving).
- Simultaneously, the **Tail `N321SB` Turnaround Buffer Simulator** combines OFP block time slippage (`+10 min`), `X5910/26` ATFM EDCT flow control (`+12 min`), `RJBB` single-runway departure queues in `34 kt` gusts (`+6 min`), and `RJTT` approach spacing (`+8 min`) to warn dispatchers and passengers of a `+26 min` outbound turnaround delay risk.

---

## 5. Built with Apple Design Principles for Web, iPad EFB, Windows, macOS & Linux

Designed following **Apple Human Interface Guidelines (`apple-design`)** and **Emil Kowalski's Design Engineering principles**, AVIATOR features layered dark vibrancy materials (`backdrop-blur-2xl`), concentric border radii, strict `tabular-nums` numeric alignment, tactile iPadOS segmented controls, a 2D/3D `MapLibre GL + Deck.gl` volumetric viewport, and an interactive **4D Vertical Profile Cross-Section Chart**.

AVIATOR is 100% open-source under the **MIT License** at [`https://github.com/Snowy-Collie/AVIATOR`](https://github.com/Snowy-Collie/AVIATOR) and runs across Web browsers, iPadOS PWA, Windows (`.exe`), macOS (`.dmg`), and Debian/GNOME Linux (`.deb`).
