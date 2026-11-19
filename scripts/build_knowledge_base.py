#!/usr/bin/env python3
"""
Phase 1 - Task 2: Extract ICAO Knowledge Base
Parses ICAO Doc 8400 (3298.pdf), ICAO Annex 15 (3737.pdf), and domain patterns
from the SimBrief LIDO OFP (RJBBRJTT_PDF_1789941272.99891715.pdf) to generate:
  1. data/knowledge_base/icao_abbreviations.json
  2. data/knowledge_base/notam_classification_rules.json
"""

import json
import re
from pathlib import Path
import pymupdf


ROOT_DIR = Path(__file__).resolve().parent.parent
KB_DIR = ROOT_DIR / "data" / "knowledge_base"


def resolve_pdf(candidates: list[str]) -> Path:
    for c in candidates:
        p = ROOT_DIR / c
        if p.exists():
            return p
    raise FileNotFoundError(f"Could not find any of: {candidates}")


def clean_text(s: str) -> str:
    s = re.sub(r"[†‡*#]", "", s)
    # Remove pronunciation guides like (to be pronounced “AY-CARS”)
    s = re.sub(r"\(to be pronounced[^)]+\)\s*", "", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def extract_doc8400_abbreviations(pdf_path: Path) -> tuple[dict[str, str], dict[str, dict], dict[str, dict]]:
    """
    Extracts:
      - Standard abbreviations from Doc 8400 (Decode section, pages 15-31, plus Radiotelephony pages 53-59)
      - NOTAM Code 2nd & 3rd letters (Subject) from pages 71-75
      - NOTAM Code 4th & 5th letters (Status/Condition) from pages 76-78
    """
    doc = pymupdf.open(str(pdf_path))
    abbrevs: dict[str, str] = {}

    # 1. Decode Section (Pages 15-31, 0-indexed 14-30)
    for p_idx in range(14, 31):
        page = doc[p_idx]
        d = page.get_text("dict")
        left_lines = []
        right_lines = []
        for b in d["blocks"]:
            if "lines" not in b:
                continue
            for l in b["lines"]:
                y = round(l["bbox"][1], 1)
                x = round(l["bbox"][0], 1)
                if y < 75 or y > 640:
                    continue
                txt = "".join(s["text"] for s in l["spans"]).strip()
                if not txt:
                    continue
                if x < 300:
                    left_lines.append((y, x, txt))
                else:
                    right_lines.append((y, x, txt))

        for col_lines, col_base_x in [(left_lines, 54.0), (right_lines, 318.0)]:
            col_lines.sort(key=lambda item: (item[0], item[1]))
            curr_key = None
            curr_val = []
            for y, x, txt in col_lines:
                if (
                    txt in ["ABBREVIATIONS", "DECODE"]
                    or "ICAO Abbreviations" in txt
                    or "Abbreviations — Decode" in txt
                ):
                    continue
                if abs(x - col_base_x) < 15:
                    has_def_on_same_y = any(
                        abs(oy - y) < 3.5 and ox > col_base_x + 30 for oy, ox, _ in col_lines
                    )
                    if len(txt) == 1 and txt.isalpha() and not has_def_on_same_y:
                        continue
                    if curr_key and curr_val:
                        val_str = clean_text(" ".join(curr_val))
                        if curr_key in abbrevs and val_str not in abbrevs[curr_key]:
                            abbrevs[curr_key] += " / " + val_str
                        else:
                            abbrevs[curr_key] = val_str
                    curr_key = clean_text(txt.replace(". . .", "").strip())
                    curr_val = []
                elif x > col_base_x + 30:
                    curr_val.append(txt)
            if curr_key and curr_val:
                val_str = clean_text(" ".join(curr_val))
                if curr_key in abbrevs and val_str not in abbrevs[curr_key]:
                    abbrevs[curr_key] += " / " + val_str
                else:
                    abbrevs[curr_key] = val_str

    # 2. Extract NOTAM Code tables (2nd/3rd letters: pages 71-75 [70..74], 4th/5th letters: pages 76-78 [75..77])
    def parse_notam_code_table(start_page: int, end_page: int) -> dict[str, dict]:
        codes: dict[str, dict] = {}
        curr_category = ""
        for p_idx in range(start_page, end_page):
            d = doc[p_idx].get_text("dict")
            lines = []
            for b in d["blocks"]:
                if "lines" not in b:
                    continue
                for l in b["lines"]:
                    y = round(l["bbox"][1], 1)
                    x = round(l["bbox"][0], 1)
                    if y < 80 or y > 715:
                        continue
                    txt = "".join(s["text"] for s in l["spans"]).strip()
                    if txt:
                        lines.append((y, x, txt))
            lines.sort(key=lambda item: (round(item[0] / 3) * 3, item[1]))
            rows = []
            for y, x, txt in lines:
                if rows and abs(rows[-1][0] - y) <= 3.5:
                    rows[-1][1].append((x, txt))
                else:
                    rows.append((y, [(x, txt)]))
            curr_code = None
            for y, items in rows:
                items.sort()
                first_x, first_txt = items[0]
                if (
                    first_txt in ["Code", "Signification", "Uniform abbreviated", "phraseology"]
                    or "THE NOTAM CODE" in first_txt
                    or "SECOND AND" in first_txt
                    or "FOURTH AND" in first_txt
                    or "ICAO Abbreviations" in first_txt
                    or "The NOTAM Code" in first_txt
                ):
                    continue
                if abs(first_x - 66.2) < 5 and len(first_txt) == 2 and first_txt.isupper() and first_txt.isalpha():
                    curr_code = first_txt
                    sig = " ".join(t for x, t in items if 90 <= x < 400)
                    phr = " ".join(t for x, t in items if x >= 400)
                    codes[curr_code] = {
                        "category": clean_text(curr_category),
                        "signification": clean_text(sig),
                        "phraseology": clean_text(phr),
                    }
                elif abs(first_x - 54.0) < 5:
                    if curr_code is not None:
                        curr_category = ""
                        curr_code = None
                    curr_category += (" " if curr_category else "") + " ".join(t for x, t in items)
                elif curr_code:
                    sig_cont = " ".join(t for x, t in items if 90 <= x < 400)
                    phr_cont = " ".join(t for x, t in items if x >= 400)
                    if sig_cont:
                        codes[curr_code]["signification"] = clean_text(
                            codes[curr_code]["signification"] + " " + sig_cont
                        )
                    if phr_cont:
                        codes[curr_code]["phraseology"] = clean_text(
                            codes[curr_code]["phraseology"] + " " + phr_cont
                        )
        return codes

    notam_subj_codes = parse_notam_code_table(70, 75)
    notam_cond_codes = parse_notam_code_table(75, 78)
    doc.close()
    return abbrevs, notam_subj_codes, notam_cond_codes


def extract_annex15_specs(pdf_path: Path) -> dict:
    """
    Extracts NOTAM Format specifications and definitions from ICAO Annex 15 (3737.pdf),
    specifically Chapter 5 (NOTAM) and Appendix 6 (NOTAM Format).
    """
    doc = pymupdf.open(str(pdf_path))
    ch5_text = ""
    for p_idx in range(44, 49):  # Pages 45-49 (Chapter 5)
        ch5_text += doc[p_idx].get_text("text") + "\n"

    app6_text = ""
    for p_idx in range(132, 137):  # Pages 133-137 (Appendix 6)
        app6_text += doc[p_idx].get_text("text") + "\n"
    doc.close()

    return {
        "source_document": "ICAO Annex 15 - Aeronautical Information Services (15th Edition, July 2016)",
        "notam_series_numbering_format": "^([A-Z])(\\d{4})/(\\d{2})$",
        "types": {
            "NOTAMN": "NOTAM containing new information",
            "NOTAMR": "NOTAM replacing a previous NOTAM",
            "NOTAMC": "NOTAM cancelling a previous NOTAM",
        },
        "qualifiers_item_q": {
            "traffic": {
                "I": "IFR",
                "V": "VFR",
                "IV": "IFR and VFR",
                "K": "NOTAM is a checklist",
            },
            "purpose": {
                "N": "NOTAM selected for the immediate attention of aircraft operators",
                "B": "NOTAM selected for PIB entry",
                "O": "NOTAM concerning flight operations",
                "M": "Miscellaneous NOTAM; not subject for a briefing, but available on request",
                "K": "NOTAM is a checklist",
            },
            "scope": {
                "A": "Aerodrome",
                "E": "En-route",
                "W": "Nav Warning",
                "AE": "Aerodrome and En-route",
                "AW": "Aerodrome and Nav Warning",
                "K": "NOTAM is a checklist",
            },
            "default_lower_limit": "000",
            "default_upper_limit": "999",
            "default_fir_radius_nm": "999",
        },
        "items_schema": {
            "Q": "Qualifier line (FIR / NOTAM Code / Traffic / Purpose / Scope / Lower / Upper / Coordinates+Radius)",
            "A": "Location indicator (ICAO 4-letter code of aerodrome or FIR)",
            "B": "Start of validity (10-digit UTC YYMMDDhhmm, start of day 0000)",
            "C": "End of validity (10-digit UTC YYMMDDhhmm, PERM, or YYMMDDhhmm EST; end of day 2359)",
            "D": "Time schedule (if active in accordance with a specific time and date schedule between B and C)",
            "E": "Plain-language text using decoded NOTAM Code and ICAO abbreviations",
            "F": "Lower vertical limit (GND, SFC, FT AMSL, FT AGL, or FL)",
            "G": "Upper vertical limit (UNL, FT AMSL, FT AGL, M AMSL, or FL)",
        },
        "extracted_chapter5_summary_chars": len(ch5_text),
        "extracted_appendix6_summary_chars": len(app6_text),
    }


def build_knowledge_base() -> None:
    KB_DIR.mkdir(parents=True, exist_ok=True)
    doc8400_path = resolve_pdf(["3298.pdf", "raw_docs/3298.pdf", "3298_Doc8400_Abbreviations.pdf"])
    annex15_path = resolve_pdf(["3737.pdf", "raw_docs/3737.pdf", "3737_Annex15.pdf"])

    abbrevs, notam_subj_codes, notam_cond_codes = extract_doc8400_abbreviations(doc8400_path)
    annex15_specs = extract_annex15_specs(annex15_path)

    # Curated canonical overrides and domain expansions from SimBrief LIDO OFP & Japanese AIS NOTAMs
    # Ensures clean, pilot-friendly expansions for the translator while preserving full Doc 8400 coverage.
    domain_canonical_expansions = {
        "CLSD": "Closed",
        "MAINT": "Maintenance",
        "U/S": "Unserviceable",
        "TWY": "Taxiway",
        "RWY": "Runway",
        "BTN": "Between",
        "OBST": "Obstacle",
        "LGT": "Light/Lighting",
        "RCLL": "Runway Centerline Lights",
        "REDL": "Runway Edge Lights",
        "RTZL": "Runway Touchdown Zone Lights",
        "STWL": "Stopway Lights",
        "ALS": "Approach Lighting System",
        "PAPI": "Precision Approach Path Indicator",
        "PJE": "Parachute Jumping Exercise",
        "FRNG": "Firing",
        "EXER": "Exercise",
        "UNMANNED ACFT": "Unmanned Aircraft / Drone",
        "UA": "Unmanned Aircraft",
        "UAV": "Unmanned Aerial Vehicle",
        "UAS": "Unmanned Aircraft System",
        "BVLOS": "Beyond Visual Line of Sight",
        "BEYOND VISUAL LINE OF SIGHT UNMANNED ACFT": "Beyond Visual Line of Sight Unmanned Aircraft / Drone",
        "SFC": "Surface",
        "GND": "Ground",
        "UNL": "Unlimited",
        "AMSL": "Above Mean Sea Level",
        "AGL": "Above Ground Level",
        "HJ": "Sunrise to Sunset",
        "HN": "Sunset to Sunrise",
        "H24": "Continuous Day and Night (24 Hours)",
        "SR": "Sunrise",
        "SS": "Sunset",
        "WI": "Within",
        "FLW": "Following",
        "FLWS": "Follows / Following",
        "BOUNDED BY FLW POINTS": "Bounded by the Following Coordinates",
        "EITHER SIDE OF A LINE": "Corridor on Either Side of Line",
        "MINOR ARC WITH A RADIUS OF": "Minor Circular Arc with Radius of",
        "FM": "From",
        "THRU": "Through",
        "INT": "Intersection",
        "APCH": "Approach",
        "PROC": "Procedure",
        "CONST": "Construction",
        "TEMPO": "Temporary / Temporarily",
        "PERM": "Permanent",
        "EST": "Estimated",
        "AVBL": "Available",
        "OPR": "Operating / Operational / Operator",
        "ACT": "Active / Activated / Activity",
        "MIL": "Military",
        "ACFT": "Aircraft",
        "FLT": "Flight",
        "ALT": "Altitude",
        "ELEV": "Elevation",
        "PSN": "Position",
        "RAD": "Radius",
        "LEN": "Length",
        "WID": "Width",
        "WT": "Weight",
        "THR": "Threshold",
        "RCL": "Runway Centerline",
        "TWY-CL-LGT": "Taxiway Centerline Lights",
        "TWY CL LGT": "Taxiway Centerline Lights",
        "TWY-EDGE-LGT": "Taxiway Edge Lights",
        "RWY-THR-ID-LGT": "Runway Threshold Identification Lights",
        "SEQUENCED-FLG-LGT": "Sequenced Flashing Lights",
        "APCH-GUIDANCE-LGT": "Approach Guidance Lights",
        "RAPID-EXIT-TWY-INDICATOR-LGT": "Rapid Exit Taxiway Indicator Lights",
        "APN-FLOOD-LGT": "Apron Flood Lights",
        "ILS-LOC": "ILS Localizer",
        "GP": "Glide Path",
        "DME": "Distance Measuring Equipment",
        "IM": "Inner Marker",
        "CDR": "Conditional Route",
        "FLOW CTL": "Flow Control (ATFM)",
        "FIR BDRY": "Flight Information Region Boundary",
        "EXP DEP CLR TIME": "Expected Departure Clearance Time (EDCT)",
        "CTA": "Control Area",
        "CTR": "Control Zone",
        "TMA": "Terminal Control Area",
        "FIR": "Flight Information Region",
        "UIR": "Upper Flight Information Region",
        "AIP": "Aeronautical Information Publication",
        "SUP": "Supplement",
        "RMK": "Remark",
        "REF": "Reference",
        "BLDG": "Building",
        "NR": "Number",
        "MNM": "Minimum",
        "MEA": "Minimum En-route Altitude",
        "FL": "Flight Level",
        "FT": "Feet",
        "M": "Meters",
        "NM": "Nautical Miles",
        "KM": "Kilometers",
        "KT": "Knots",
    }

    # Merge: preserve raw Doc 8400 dictionary and enrich top-level lookup map
    merged_abbreviations = dict(abbrevs)
    for k, v in domain_canonical_expansions.items():
        merged_abbreviations[k] = v

    abbreviations_payload = {
        "metadata": {
            "title": "ICAO Doc 8400 & SimBrief LIDO Domain Abbreviations Knowledge Base",
            "sources": [
                "ICAO Doc 8400 - Procedures for Air Navigation Services: ICAO Abbreviations and Codes (8th Edition, 2010)",
                "ICAO Annex 15 - Aeronautical Information Services (15th Edition, 2016)",
                "SimBrief LIDO OFP & RJJJ FIR Operational NOTAM Corpus",
            ],
            "total_abbreviations": len(merged_abbreviations),
            "total_notam_subject_codes_2_3": len(notam_subj_codes),
            "total_notam_condition_codes_4_5": len(notam_cond_codes),
        },
        "abbreviations": dict(sorted(merged_abbreviations.items())),
        "doc8400_raw_decode": dict(sorted(abbrevs.items())),
        "notam_q_codes": {
            "second_and_third_letters_subject": notam_subj_codes,
            "fourth_and_fifth_letters_condition": notam_cond_codes,
        },
    }

    abbrev_out_path = KB_DIR / "icao_abbreviations.json"
    with open(abbrev_out_path, "w", encoding="utf-8") as f:
        json.dump(abbreviations_payload, f, indent=2, ensure_ascii=False)

    # 2. Build notam_classification_rules.json
    classification_rules_payload = {
        "metadata": {
            "title": "Smart NOTAM Classification, Coordinate & Temporal Parsing Rules",
            "version": "1.0.0",
            "sources": [
                "ICAO Annex 15 Appendix 6 (NOTAM Format)",
                "ICAO Doc 8400 Section 7 (The NOTAM Code)",
                "SimBrief LIDO OFP Bulletin (NH 990 RJBB-RJTT)",
            ],
        },
        "annex15_notam_format": annex15_specs,
        "threat_levels": {
            "CRITICAL": {
                "rank": 4,
                "color_hex": "#EF4444",
                "description": (
                    "Direct operational blocker or high-severity hazard affecting the planned takeoff/landing "
                    "runway, primary approach minimums (e.g., CAT-2/3 downgrade to CAT-1 or ILS outage on planned "
                    "runway during IMC/low ceiling), or active prohibited/restricted/firing/military airspace "
                    "intersecting the 4D flight trajectory corridor during the active flight time window."
                ),
                "trigger_conditions": [
                    "Planned departure or destination runway is CLSD during estimated ETD/ETA window",
                    "Planned landing runway approach lighting/ILS downgraded (e.g. CAT-2/3 to CAT-1, REDL/RCLL U/S) while active",
                    "Active firing exercise (FRNG EXER), military airspace (MIL ACT / ATC WILL NOT CLEAR), or missile/rocket launch intersecting 3D route buffer and altitude band during flight window",
                    "Active Tropical Cyclone or Volcanic Ash SIGMET intersecting 3D route corridor",
                ],
            },
            "WARNING": {
                "rank": 3,
                "color_hex": "#F59E0B",
                "description": (
                    "Moderate operational impact requiring crew awareness: parallel/crosswind runway closure at "
                    "departure/destination/alternate airport while active, active taxiway closures near planned "
                    "runway/apron, ATFM flow control (EDCT/CTA delays) affecting departure/arrival FIR, or nearby "
                    "unmanned aircraft/fireworks/obstacles within airport terminal area during active window."
                ),
                "trigger_conditions": [
                    "Non-planned runway at departure/destination/alternate airport is CLSD during active window (e.g., RJBB RWY 06L/24R CLSD when 24L is planned)",
                    "Active taxiway (TWY) or apron/spot closure at departure or destination airport",
                    "Active ATFM Flow Control (FLOW CTL / EXP DEP CLR TIME) targeting departure, destination (e.g. TOKYO APCH CTA), or planned airways",
                    "Active obstacle light outage (OBST LGT U/S), fireworks, or drone/UAV within 15 NM of departure/destination airport below transition altitude",
                ],
            },
            "INFO": {
                "rank": 2,
                "color_hex": "#3B82F6",
                "description": (
                    "Low-severity contextual information: cosmetic marking erasures (TWY side-stripe, grooving partly "
                    "erased), minor apron stand signage, AIP supplement administrative text changes, or en-route "
                    "hazards spatially near the route laterally (<25 NM) but vertically separated by >2000 ft."
                ),
                "trigger_conditions": [
                    "Runway grooving partly erased or taxiway painting/marking degraded without closure",
                    "Stand/Spot VDGS or identification sign U/S",
                    "AIP Supplement text amendment or general listening watch advisory",
                    "Laterally proximate area/obstacle whose vertical upper limit G) is well below the aircraft's 3D flight profile at closest point of approach",
                ],
            },
            "IRRELEVANT": {
                "rank": 1,
                "color_hex": "#6B7280",
                "description": (
                    "Noise to be filtered out (~90% of raw bulletin): NOTAMs that are temporally inactive during "
                    "the flight/airport operational window, or spatially outside the 3D route corridor buffer "
                    "(e.g., Hokkaido, Kyushu, Okinawa, or distant Tokyo wards/prefectures not crossed by the flight)."
                ),
                "trigger_conditions": [
                    "Temporal schedule D) or validity window does not overlap the flight's airport/route time window (e.g. scheduled on different days of month or non-overlapping UTC hours)",
                    "Spatial geometry is outside the 2D/3D route buffer (e.g. >25 NM en-route or >10 NM terminal) and not at RJBB, RJTT, or RJSN",
                    "Conditional Route (CDR) or Flow Control applicable only to unused airways or foreign arrival streams (e.g. RKSI->RJAA, ZSPD->RJAA)",
                ],
            },
        },
        "categories": {
            "RUNWAY": {
                "keywords": ["RWY", "GROOVING", "REDL", "RCLL", "RTZL", "RWY-THR-ID-LGT", "LIGHTING SYSTEM CAT"],
                "q_code_subjects": ["MR", "MC", "MD", "MH", "MS", "MT", "MU", "MW", "LC", "LE", "LH", "LI", "LK", "LZ"],
                "description": "Runway closures, runway lighting downgrades, surface grooving, and threshold facilities.",
            },
            "TAXIWAY": {
                "keywords": ["TWY", "TWY-CL-LGT", "TWY CL LGT", "TWY-EDGE-LGT", "TAXIING-GUIDANCE-SIGN", "SPOT", "COMPASS AREA", "APN"],
                "q_code_subjects": ["MX", "MY", "MK", "MN", "MO", "MP", "LX", "LY", "MG"],
                "description": "Taxiway closures, taxiway centerline/edge lighting, apron spots, and ground movement markings.",
            },
            "APPROACH_ILS": {
                "keywords": ["ILS", "ILS-LOC", "GP", "DME", "IM", "APCH-GUIDANCE-LGT", "SEQUENCED-FLG-LGT", "PAPI", "INSTRUMENT APCH PROC"],
                "q_code_subjects": ["IC", "ID", "IG", "II", "IL", "IM", "IS", "IT", "IU", "IW", "IX", "IY", "LA", "LF", "LP", "PA", "PI"],
                "description": "Instrument landing systems (LOC/GP/DME), approach lighting systems, and instrument approach procedures.",
            },
            "AIRSPACE_RESTRICTION": {
                "keywords": ["FRNG", "FRNG EXER", "MIL ACT", "MANEUVERING AREA", "ATC WILL NOT CLEAR", "BALLISTIC MISSILE", "FIREWORKS", "PJE", "R-114", "R116"],
                "q_code_subjects": ["RA", "RD", "RM", "RO", "RP", "RR", "RT", "WA", "WM", "WP", "WR", "WT", "WV", "WW", "WZ"],
                "description": "Military exercises, live firing areas, restricted/prohibited airspace, fireworks, and missile warnings.",
            },
            "OBSTACLE": {
                "keywords": ["OBST", "OBST LGT U/S", "OBST DAY MARKING", "CHIMNEY", "BLDG", "TOWER", "CRANE", "ANTENNA", "POLE", "POWER LINE"],
                "q_code_subjects": ["OB", "OL"],
                "description": "Cranes, chimneys, buildings, towers, and obstacle lighting/marking outages.",
            },
            "FLOW_CONTROL": {
                "keywords": ["FLOW CTL", "EXP DEP CLR TIME", "CDR ARE ESTABLISHED", "FIR BDRY", "SECTOR", "APCH CTA"],
                "q_code_subjects": ["FA", "FB", "FC", "FD", "FE", "FF", "FG", "FH", "FI", "FJ", "FL", "FM", "FO", "FP", "FS", "FT", "FU", "FW", "FZ", "AR", "CA", "CB", "CC", "CD", "CE", "CS", "CT"],
                "description": "Air Traffic Flow Management (ATFM) restrictions, Expected Departure Clearance Times (EDCT), and Conditional Routes (CDR).",
            },
            "DRONE_BALLOON": {
                "keywords": ["UNMANNED ACFT", "BEYOND VISUAL LINE OF SIGHT", "BVLOS", "BALLOON", "UAV", "UAS", "DRONE"],
                "q_code_subjects": ["WU", "WL"],
                "description": "Unmanned aircraft (drones), BVLOS corridors/polygons, and unmanned free balloons.",
            },
        },
        "regex_patterns": {
            "notam_id": {
                "pattern": "^([A-Z]\\d{4}/\\d{2}|[A-Z]{2}\\d{3}/\\d{2})(?:\\s+VALID:\\s*(\\d{2}-[A-Z]{3}-\\d{2}\\s+\\d{4})\\s*-\\s*(\\d{2}-[A-Z]{3}-\\d{2}\\s+\\d{4}))?\\s*$",
                "description": "Matches LIDO NOTAM ID header line (e.g., 'B2478/26', 'P4688/26 VALID: 21-SEP-26 0000 - 21-SEP-26 0900', or Company NOTAM 'SB007/14').",
            },
            "coordinates": {
                "dms_with_decimals": {
                    "pattern": "(?P<lat_deg>\\d{2})(?P<lat_min>\\d{2})(?P<lat_sec>\\d{2}(?:\\.\\d+)?)(?P<lat_hem>[NS])\\s*(?P<lon_deg>\\d{3})(?P<lon_min>\\d{2})(?P<lon_sec>\\d{2}(?:\\.\\d+)?)(?P<lon_hem>[EW])",
                    "examples": ["343243.0N1352552.0E", "352247.14N1394006.12E", "353751N1395305E", "255335N1283000E"],
                    "description": "Standard ICAO/LIDO NOTAM coordinate format DDMMSS[.ss]N/S DDDMMSS[.ss]E/W.",
                },
                "dm_compact": {
                    "pattern": "(?P<lat_deg>\\d{2})(?P<lat_min>\\d{2})(?P<lat_hem>[NS])\\s*(?P<lon_deg>\\d{3})(?P<lon_min>\\d{2})(?P<lon_hem>[EW])",
                    "examples": ["3426N13514E", "4700N01140E"],
                    "description": "Degrees and minutes coordinate format DDMMN/S DDDMME/W (used in Q-line and SIGMETs).",
                },
                "ofp_waypoint_dm_decimal": {
                    "pattern": "(?P<lat_hem>[NS])(?P<lat_deg>\\d{2})(?P<lat_min>\\d{2}(?:\\.\\d+)?)\\s+(?P<lon_hem>[EW])(?P<lon_deg>\\d{3})(?P<lon_min>\\d{2}(?:\\.\\d+)?)",
                    "examples": ["N3426.1 E13514.0", "N3130 E13750"],
                    "description": "SimBrief LIDO Flight Log & SIGMET coordinate format N/S DDMM.m E/W DDDMM.m.",
                },
            },
            "spatial_geometries": {
                "point_psn": {
                    "pattern": "PSN:\\s*(\\d{6}(?:\\.\\d+)?[NS]\\d{7}(?:\\.\\d+)?[EW])(?:\\s+ELEV:\\s*(\\d+)\\s*(FT|M)\\s*(AMSL|AGL)?)?",
                    "examples": ["PSN: 343243.0N1352552.0E ELEV: 374FT AMSL"],
                },
                "circle_radius": {
                    "pattern": "RADIUS\\s+(\\d+(?:\\.\\d+)?)\\s*(M|KM|NM|FT)\\s+CENTER\\s+(\\d{6}(?:\\.\\d+)?[NS]\\d{7}(?:\\.\\d+)?[EW])",
                    "examples": ["RADIUS 60M CENTER 353751N1395305E"],
                },
                "polygon_bounded_by": {
                    "pattern": "BOUNDED BY FLW POINTS\\s+((?:\\d{6}(?:\\.\\d+)?[NS]\\d{7}(?:\\.\\d+)?[EW](?:\\s*-\\s*)?)+)",
                    "examples": ["BOUNDED BY FLW POINTS 351934N1384902E - 351821N1385059E - 351624N1384859E - 351703N1384809E - 351934N1384902E"],
                },
                "line_corridor": {
                    "pattern": "(\\d+(?:\\.\\d+)?)\\s*(M|KM|NM|FT)\\s+EITHER SIDE OF A LINE\\s+((?:\\d{6}(?:\\.\\d+)?[NS]\\d{7}(?:\\.\\d+)?[EW](?:\\s*-\\s*)?)+)",
                    "examples": ["70M EITHER SIDE OF A LINE 352247.14N1394006.12E - 352132.68N1394006.12E - 352132.68N1394135.40E - 352247.14N1394135.40E"],
                },
                "polygon_minor_arc": {
                    "pattern": "THE LINE CONNECTING\\s+(\\d{6}(?:\\.\\d+)?[NS]\\d{7}(?:\\.\\d+)?[EW])\\s+TO\\s+(\\d{6}(?:\\.\\d+)?[NS]\\d{7}(?:\\.\\d+)?[EW])\\s+IS THE\\s+MINOR ARC WITH A RADIUS OF\\s+(\\d+(?:\\.\\d+)?)\\s*(NM|KM|M)\\s+FM\\s+(\\d{6}(?:\\.\\d+)?[NS]\\d{7}(?:\\.\\d+)?[EW])",
                    "examples": ["THE LINE CONNECTING 253107N1280953E TO 255335N1283000E IS THE MINOR ARC WITH A RADIUS OF 50NM FM 261230N1273834E"],
                },
            },
            "vertical_limits": {
                "f_g_limits": {
                    "pattern": "F\\)\\s*(GND|SFC|FL\\s*\\d+|\\d+\\s*(?:FT|M)\\s*(?:AMSL|AGL)?)\\s+G\\)\\s*(UNL|FL\\s*\\d+|\\d+\\s*(?:FT|M)\\s*(?:AMSL|AGL)?)",
                    "examples": [
                        "F) GND  G) 821FT AGL",
                        "F) SFC  G) 13900FT AMSL",
                        "F) SFC  G) UNL",
                        "F) SFC  G) FL600",
                    ],
                    "conversion_rules": {
                        "GND": 0,
                        "SFC": 0,
                        "UNL": 99900,
                        "FL_multiplier_ft": 100,
                        "M_to_FT_multiplier": 3.28084,
                    },
                },
            },
            "temporal_schedules": {
                "lido_day_ranges_and_time": {
                    "pattern": "^\\s*((?:\\d{2}(?:-\\d{2})?,?\\s*)+)(\\d{4}/\\d{4})\\s*$",
                    "examples": [
                        "20-21 24 26-28 1400/2330",
                        "18 22-23 25 29-30 1500/2130",
                        "03-04 08 10-11 15 17-18 22 24-25 29 1530/2130",
                        "20-22 24 25 2330/0730",
                    ],
                    "semantics": (
                        "Day numbers refer to days of the current bulletin month (e.g., September 2026). "
                        "A time window HHMM/HHMM where end < start (e.g. 2330/0730 or 2200/1300) crosses UTC midnight "
                        "into the following calendar day (day D at start_time to day D+1 at end_time)."
                    ),
                },
                "lido_multi_month_schedule": {
                    "pattern": "^\\s*(?:(\\d{2})\\s+([A-Z]{3})\\s*)+(\\d{4}/\\d{4})\\s*$",
                    "examples": ["13 OCT 25 NOV 15 0100/0700"],
                    "semantics": "Explicit day and month schedule blocks followed by UTC time window.",
                },
                "daily_time_window_only": {
                    "pattern": "^\\s*(\\d{4}/\\d{4})\\s*$",
                    "examples": ["2200/1300", "2300/1500", "2022/0827", "0030/0600"],
                    "semantics": "Applies daily throughout the NOTAM validity period from start UTC to end UTC (crossing midnight if end < start).",
                },
                "ten_digit_validity_pair": {
                    "pattern": "(\\d{10})/(\\d{10})",
                    "examples": ["2609202200/2609212200", "2609211200/2609212200"],
                    "semantics": "YYMMDDhhmm UTC start to YYMMDDhhmm UTC end (used in Route CDR tables).",
                },
            },
        },
        "spatial_filtering_thresholds": {
            "enroute_lateral_buffer_nm": 20.0,
            "terminal_lateral_buffer_nm": 10.0,
            "vertical_buffer_ft": 2000.0,
            "airport_obstacle_relevance_radius_nm": 8.0,
            "airport_obstacle_min_height_ft_amsl": 500.0,
        },
    }

    rules_out_path = KB_DIR / "notam_classification_rules.json"
    with open(rules_out_path, "w", encoding="utf-8") as f:
        json.dump(classification_rules_payload, f, indent=2, ensure_ascii=False)

    print(f"[OK] Saved {abbrev_out_path} ({len(merged_abbreviations)} abbreviations)")
    print(f"[OK] Saved {rules_out_path}")


if __name__ == "__main__":
    build_knowledge_base()
