# AVIATOR User Survey, Interview Guide & Design Iteration Log

**Project Title**: 3D Flight Route & GIS-based Smart NOTAM Filtering and Analysis System (**AVIATOR**)  
**Target Participants**: Student Pilots, Flight Simulation / Aviation Enthusiasts, Flight Dispatchers, and Air Travelers

---

## Part 1: 10-Question User Testing Survey & Interview Guide

### Participant Instructions
Before completing this survey, please spend 5–10 minutes exploring the **AVIATOR 3D EFB Cockpit (`#/efb`)** and **Official Project Overview (`#/overview`)**:
1. Inspect the default SimBrief LIDO Operational Flight Plan for **Flight NH 990 (`RJBB` Kansai ➔ `RJTT` Tokyo Haneda)**.
2. Toggle the top-bar segmented control between **`Smart 4D Filter (37) • 92.08% Reduced`** and **`Raw Briefing (467)`**.
3. Click **`Crit (2)`** in the left sidebar, select **`J1827/26`** (`RJTT RWY 34R CAT-1 Downgrade`), and toggle **`Compare Raw NOTAM`**.
4. Open **`WX & Turnaround (N321SB)`** and test the interactive turnaround sliders.

### Survey Questions (1–10)

1. **Background & Aviation Experience** *(Multiple Choice)*  
   Which best describes your background?
   - [ ] Student Pilot / Licensed Pilot (PPL / CPL / ATPL)
   - [ ] Flight Simulation / Aviation GIS Enthusiast (MSFS / X-Plane / VATSIM / SimBrief user)
   - [ ] Frequent Air Traveler
   - [ ] Software Engineer / UI Designer

2. **Baseline Raw NOTAM Readability** *(1–5 Likert Scale: 1 = Very Difficult, 5 = Very Easy)*  
   When looking at raw all-caps telegraphic NOTAM text (such as `REDL FOR RWY 16L/34R PARTLY U/S / LIGHTING SYSTEM CAT-2,3 FOR RWY 34R DOWNGRADED TO CAT-1`), how easy is it to immediately understand the operational impact without a translator?

3. **Effectiveness of the 92.08% 4D Noise Filter** *(1–5 Likert Scale: 1 = Not Helpful, 5 = Extremely Helpful)*  
   When switching between **`Raw Briefing (467)`** and **`Smart 4D Filter (37)`**, how effectively does the 4D spatio-temporal filter reduce visual and cognitive overload?

4. **Plain-English ICAO Doc 8400 Translation Clarity** *(1–5 Likert Scale)*  
   Rate the clarity and accuracy of the **Plain-English Translation** and **Operational Impact Banner** on the sidebar NOTAM cards, as well as the ability to click **`Compare Raw NOTAM`** for side-by-side verification.

5. **3D Airspace & Airport Runway Visualization** *(1–5 Likert Scale)*  
   When clicking a NOTAM card (or using the `Full Route`, `RJBB Dep`, and `RJTT Arr` camera pills), how clearly does the 3D map communicate closed runways (`#FF453A` crimson), downgraded runways (`#FF9F0A` amber), planned active runways (`#30D158` green), and 3D SIGMET volumes (`TC DUJUAN`)?

6. **4D Vertical Profile Cross-Section Utility** *(1–5 Likert Scale)*  
   Does the bottom **4D Vertical Profile Cross-Section (`0 NM RJBB ➔ 389 NM RJTT`)** help you understand *why* low-altitude hazards (`<1,000 ft` urban drones or `13,900 ft` firing exercises under `FL350` cruise) are vertically separated from the aircraft's `±2,000 ft` safety corridor?

7. **Compound Weather × NOTAM Risk & Tail `N321SB` Turnaround Simulator** *(1–5 Likert Scale)*  
   How valuable is the **`WX & Turnaround (N321SB)`** sheet for understanding how destination thunderstorms (`+TSRA BKN005`), ATFM Flow Control (`X5910/26`), and runway downgrades combine to cause flight delays?

8. **Task Verification Check** *(Short Answer)*  
   Using the dashboard, answer in 10 seconds: *Is planned Takeoff Runway `24L` at `RJBB` open or closed during NH 990's `22:50Z` departure on Sep 20, and which parallel runway at `RJBB` is actually closed?*

9. **UI Aesthetics & Apple HIG Usability** *(Open Feedback)*  
   How does the V2 Apple-inspired dark vibrancy interface (frosted-glass pills, segmented controls, tabular numerals, and concentric cards) feel on your screen (Desktop or iPad)? Were any labels overlapping or hard to read?

10. **Feature Requests & Improvement Suggestions** *(Open Feedback)*  
    What one additional feature or refinement would make AVIATOR even more useful for your pre-flight briefings or travel tracking?

---

## Part 2: User Feedback Summary & Engineering Iteration Log (V1 ➔ V2)

During development and user testing, we logged every UI and architectural issue identified by testers and executed concrete engineering fixes:

| Iteration ID | Tester Feedback / Issue Identified | Root Cause Analysis | Engineering Fix Implemented in V2 | Verification Status |
| :--- | :--- | :--- | :--- | :---: |
| **ITER-01** | *"When running the compiled Windows `.exe` (`AVIATOR-EFB.exe`), the 3D map viewport turns white or fails to load."* | Electron's `win.loadFile('dist/index.html')` uses the `file://` protocol, which breaks root-relative fetches, blocks MapLibre GL's `blob:` WebGL web workers, and fails if remote CartoDB tiles are unreachable offline. | Embedded a zero-dependency Node.js `http.createServer` inside `frontend/electron/main.mjs` on `http://127.0.0.1:0` with proper MIME types + GPU WebGL flags, added an inline offline dark style fallback in `MapViewport.tsx`, and wrapped the viewport in `MapErrorBoundary`. | **Verified Fixed** |
| **ITER-02** | *"In the V1 bottom Vertical Profile chart, the `TC DUJUAN CB Shield` label overlapped the `TOC` waypoint text, and `RJTT RWY 34R CAT-1` overlapped `Urban Drones <1,000 FT`."* | All hazard block labels were rendered at a fixed offset (`yTop + 11`), causing collisions whenever a tall hazard (`FL550`) crossed cruise (`FL350`) or stacked near arrival (`389 NM`). | Refactored `VerticalProfile.tsx` with explicit per-block `labelYFt` altitude coordinates, rounded pill backgrounds, and dashed leader lines so zero labels collide across the entire `0–389 NM` profile. | **Verified Fixed** |
| **ITER-03** | *"The 2017 SFO Runway 28L demo preset inside the EFB map HUD felt out of place next to real NH 990 (`RJBB–RJTT`) cockpit controls, and the top of the Project Overview page was slightly clipped."* | V1 mixed the historical SFO demo switcher into the live EFB map HUD and rendered the overview inside a flex child without dedicated scroll padding. | Removed all SFO 2017 demo buttons from the operational `3D EFB View` (`#/efb`) and cleanly separated the standalone scrollable **Official Project Website (`#/overview`)** (`h-screen overflow-y-auto pt-16 pb-24`), keeping the 2017 SFO story as a written motivation card on the website. | **Verified Fixed** |
| **ITER-04** | *"Coordinate numbers and distances jittered slightly when scanning down the NOTAM sidebar, and neon borders looked busy."* | Proportional numeral widths and high-saturation borders on structural containers competed with actual `CRITICAL`/`WARNING` alerts. | Applied `docs/APPLE_DESIGN_RULES.md`: enforced `tabular-nums` (`font-variant-numeric: tabular-nums`) across all telemetry, replaced neon borders with `1px` `border-white/[0.08]` hairlines, and added tactile iPadOS segmented controls. | **Verified Fixed** |
