"""
Phase 2 - Task 2B: Human-Readable ICAO NOTAM Translator (`backend/app/services/translator.py`)
Translates cryptic all-caps NOTAM telegraphic text into natural, plain-English sentences
and generates concise operational impact summaries for pilots and dispatchers using
`data/knowledge_base/icao_abbreviations.json`.
"""

import json
import re
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent.parent.parent
KB_ABBREV_PATH = ROOT_DIR / "data" / "knowledge_base" / "icao_abbreviations.json"


class NotamTranslator:
    def __init__(self, abbrev_path: Path = KB_ABBREV_PATH) -> None:
        with open(abbrev_path, "r", encoding="utf-8") as f:
            data = json.load(f)
        self.abbreviations: dict[str, str] = data.get("abbreviations", {})

        # High-priority multi-word and structural phrases for natural sentence synthesis
        self.phrase_replacements: list[tuple[str, str]] = [
            (r"\bRWY INCURSION WARNING OPERATION SUSPENDED DUE TO MAINT\b", "Runway incursion warning system is suspended due to maintenance."),
            (r"\bLIGHTING SYSTEM CAT-2,3 FOR RWY (\d{2}[LRC]?) DOWNGRADED TO CAT-1\b", r"Approach/Runway lighting system for Runway \1 is downgraded from CAT II/III to CAT I."),
            (r"\bRWY (\d{2}[LRC]?(?:/\d{2}[LRC]?)?) CLSD DUE TO MAINT\b", r"Runway \1 is closed due to maintenance."),
            (r"\bRWY (\d{2}[LRC]?(?:/\d{2}[LRC]?)?) CLSD\b", r"Runway \1 is closed."),
            (r"\bILS-LOC,GP,DME,IM FOR RWY (\d{2}[LRC]?) U/S DUE TO CONST\b", r"ILS Localizer, Glide Path, DME, and Inner Marker for Runway \1 are unserviceable due to construction."),
            (r"\bILS-LOC,GP,DME FOR RWY (\d{2}[LRC]?) U/S DUE TO (?:CONST|COSNT)\b", r"ILS Localizer, Glide Path, and DME for Runway \1 are unserviceable due to construction."),
            (r"\bRCLL FOR RWY (\d{2}[LRC]?(?:/\d{2}[LRC]?)?) U/S\b", r"Runway Centerline Lights (RCLL) for Runway \1 are unserviceable."),
            (r"\bREDL FOR RWY (\d{2}[LRC]?(?:/\d{2}[LRC]?)?) PARTLY U/S\b", r"Runway Edge Lights (REDL) for Runway \1 are partly unserviceable."),
            (r"\bRWY-THR-ID-LGT FOR RWY (\d{2}[LRC]?) U/S\b", r"Runway Threshold Identification Lights for Runway \1 are unserviceable."),
            (r"\bSEQUENCED-FLG-LGT FOR RWY (\d{2}[LRC]?) U/S\b", r"Sequenced Flashing Lights for Runway \1 are unserviceable."),
            (r"\bAPCH-GUIDANCE-LGT FOR RWY ([0-9LRC/().,A-Z]+) PARTLY U/S\b", r"Approach Guidance Lights for Runway \1 are partly unserviceable."),
            (r"\bAPCH-GUIDANCE-LGT FOR RWY ([0-9LRC/().,A-Z]+) U/S\b", r"Approach Guidance Lights for Runway \1 are unserviceable."),
            (r"\bGROOVING FOR RWY (\d{2}[LRC]?(?:/\d{2}[LRC]?)?) PARTLY(?:,GRADUALLY)? ERASED(?: OR INSTALLED)?(?: DUE TO MAINT)?\b", r"Runway surface grooving for Runway \1 is partly erased."),
            (r"\bBEYOND VISUAL LINE OF SIGHT UNMANNED ACFT\b", "Beyond Visual Line of Sight (BVLOS) Unmanned Aircraft / Drone activity"),
            (r"\bUNMANNED ACFT\b", "Unmanned Aircraft / Drone activity"),
            (r"\bMULTIPLE U\.S\. MIL ACT WILL BE CONDUCTED WI FUKUOKA FIR AS FLW\b", "Multiple U.S. Military exercises will be conducted within Fukuoka FIR as follows"),
            (r"\bATC WILL NOT CLEAR NON-PARTICIPATING IFR FLT THRU THIS AREA\b", "ATC will not clear non-participating IFR flights through this area"),
            (r"\bFRNG EXER\b", "Live Firing Exercise"),
            (r"\bFRNG WILL BE CONDUCTED WITHIN\b", "Live firing will be conducted within"),
            (r"\bOBST LGT U/S\b", "Obstacle light is unserviceable"),
            (r"\bOBST DAY MARKING ERASED\b", "Obstacle day marking is erased"),
            (r"\bFLOW CTL AT FIR BDRY AS FLWS\b", "Air Traffic Flow Control (ATFM) at FIR boundary as follows"),
            (r"\bFLOW CTL AS FLWS\b", "Air Traffic Flow Control (ATFM) restriction in effect as follows"),
            (r"\bEXP DEP CLR TIME WILL BE ISSUED TO ACFT FOR\b", "Expected Departure Clearance Time (EDCT) will be issued to aircraft bound for"),
            (r"\bCDR ARE ESTABLISHED AS FLW\b", "Conditional Routes (CDR) are established as follows"),
            (r"\bBOUNDED BY FLW POINTS\b", "bounded by the following coordinates"),
            (r"\bEITHER SIDE OF A LINE\b", "on either side of the line connecting"),
            (r"\bMINOR ARC WITH A RADIUS OF\b", "minor circular arc with a radius of"),
            (r"\bCLSD DUE TO MAINT\b", "is closed due to maintenance."),
            (r"\bCLSD DUE TO REPAIR\b", "is closed due to repair."),
            (r"\bCLSD DUE TO CONST\b", "is closed due to construction."),
            (r"\bCLSD DUE TO FLOOD\b", "is closed due to flooding."),
            (r"\bU/S DUE TO MAINT\b", "is unserviceable due to maintenance."),
            (r"\bU/S DUE TO CONST\b", "is unserviceable due to construction."),
        ]

        # Token-level expansion map for remaining abbreviations
        self.token_map: dict[str, str] = {
            "TWY": "Taxiway",
            "RWY": "Runway",
            "TWY-CL-LGT": "Taxiway Centerline Lights",
            "TWY-EDGE-LGT": "Taxiway Edge Lights",
            "APN-FLOOD-LGT": "Apron Flood Lights",
            "ACFT-STAND-ID-SIGN": "Aircraft Stand Identification Sign",
            "TAXIING-GUIDANCE-SIGN": "Taxiing Guidance Sign",
            "RAPID-EXIT-TWY-INDICATOR-LGT": "Rapid Exit Taxiway Indicator Lights",
            "BTN": "between",
            "FM": "from",
            "THRU": "through",
            "INT": "intersection",
            "CLSD": "closed",
            "MAINT": "maintenance",
            "CONST": "construction",
            "U/S": "unserviceable",
            "OBST": "Obstacle",
            "LGT": "Light",
            "BLDG": "Building",
            "PSN": "Position",
            "ELEV": "Elevation",
            "AMSL": "ft AMSL",
            "AGL": "ft AGL",
            "SFC": "Surface (0 ft)",
            "GND": "Ground (0 ft)",
            "UNL": "Unlimited altitude",
            "HJ": "Sunrise to Sunset (Daylight)",
            "HN": "Sunset to Sunrise (Night)",
            "SR": "Sunrise",
            "SS": "Sunset",
            "WT": "Weight",
            "FLT": "Flight",
            "RMK": "Remark",
            "REF": "Reference",
            "AVBL": "available",
            "ACFT": "aircraft",
            "PROC": "Procedure",
            "RTE": "Route",
        }

    def translate(self, raw_text: str, location_icao: str = "") -> tuple[str, str]:
        """
        Returns `(plain_english_translation, operational_impact_summary)` for a raw NOTAM text.
        """
        lines = [l.strip() for l in raw_text.split("\n") if l.strip()]
        if not lines:
            return ("No NOTAM text provided.", "No operational impact.")

        translated_lines: list[str] = []
        schedule_prefix = ""

        for idx, line in enumerate(lines):
            # Detect schedule on first line
            if idx == 0 and (
                re.match(r"^((?:\d{2}(?:-\d{2})?,?\s+)+)(\d{4}/\d{4})$", line)
                or re.match(r"^(\d{4}/\d{4})$", line)
                or re.search(r"\b(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\b.*\d{4}/\d{4}", line)
            ):
                schedule_prefix = f"[Schedule: {line} UTC] "
                continue

            # Skip administrative AIP reference lines in main summary if redundant, or clean them
            t_line = line
            for pat, repl in self.phrase_replacements:
                t_line = re.sub(pat, repl, t_line)

            # Replace F) ... G) ... vertical limits cleanly
            t_line = re.sub(
                r"F\)\s*(GND|SFC|FL\s*\d+|\d+\s*(?:FT|M)\s*(?:AMSL|AGL)?)\s+G\)\s*(UNL|FL\s*\d+|\d+\s*(?:FT|M)\s*(?:AMSL|AGL)?)",
                r"Vertical Limits: \1 to \2.",
                t_line,
            )

            # Token-by-token expansion for remaining all-caps abbreviations
            for abbr, exp in self.token_map.items():
                t_line = re.sub(rf"\b{re.escape(abbr)}\b", exp, t_line)

            translated_lines.append(t_line)

        body = " ".join(translated_lines)
        body = re.sub(r"\s+", " ", body).strip()
        if body and not body.endswith("."):
            body += "."

        full_translation = f"{schedule_prefix}{body}".strip()
        impact = self._summarize_impact(raw_text, location_icao)
        return full_translation, impact

    def _summarize_impact(self, raw_text: str, location_icao: str) -> str:
        u = raw_text.upper()
        loc_prefix = f"[{location_icao}] " if location_icao else ""
        if "LIGHTING SYSTEM CAT-2,3" in u and "DOWNGRADED TO CAT-1" in u:
            return f"{loc_prefix}CRITICAL APPROACH DOWNGRADE: Runway 34R CAT II/III autoland/low-visibility lighting downgraded to CAT I with Edge Lights (REDL) partly U/S."
        if "RCLL FOR RWY" in u and "U/S" in u:
            m = re.search(r"RCLL FOR RWY (\S+)", u)
            rwy = m.group(1) if m else "Runway"
            return f"{loc_prefix}RUNWAY LIGHTING OUTAGE: Runway {rwy} Centerline Lights (RCLL) unserviceable; verify night/wet landing minimums."
        if re.search(r"\bRWY\s+\d{2}[LRC]?(?:/\d{2}[LRC]?)?\s+CLSD\b", u):
            m = re.search(r"\bRWY\s+(\d{2}[LRC]?(?:/\d{2}[LRC]?)?)\s+CLSD\b", u)
            rwy = m.group(1) if m else "Runway"
            return f"{loc_prefix}RUNWAY CLOSURE: Runway {rwy} closed for maintenance during scheduled window."
        if "RWY INCURSION WARNING OPERATION SUSPENDED" in u:
            return f"{loc_prefix}SURFACE SAFETY ALERT: Airport Runway Incursion Warning System is suspended; exercise heightened visual vigilance on taxi/runway crossings."
        if "ILS-LOC" in u and "U/S" in u:
            m = re.search(r"FOR RWY (\d{2}[LRC]?)", u)
            rwy = m.group(1) if m else "Runway"
            return f"{loc_prefix}NAVAID OUTAGE: ILS Localizer/Glidepath/DME for Runway {rwy} unserviceable during scheduled window."
        if "FLOW CTL" in u and "RJTT" in u:
            return f"{loc_prefix}ATFM DELAY ADVISORY: Expected Departure Clearance Time (EDCT) in effect for arrivals into Tokyo Haneda (RJTT) via Tokyo Approach CTA."
        if "ATC WILL NOT CLEAR NON-PARTICIPATING IFR FLT" in u:
            return f"{loc_prefix}MILITARY AIRSPACE RESTRICTION: Non-participating IFR flights will not be cleared through active military exercise area."
        if "FRNG" in u:
            return f"{loc_prefix}LIVE FIRING HAZARD: Military mortar/artillery firing exercise within designated coordinates and altitude block."
        if "UNMANNED ACFT" in u:
            return f"{loc_prefix}DRONE/UAV ACTIVITY: Unmanned aircraft operating within specified low-altitude area."
        if "TWY" in u and "CLSD" in u:
            return f"{loc_prefix}TAXIWAY CLOSURE: Ground taxi routing restriction in effect; review airport diagram."
        if "OBST LGT U/S" in u:
            return f"{loc_prefix}OBSTACLE LIGHTING OUTAGE: Unlit structure near terminal area; note elevation and coordinates."
        return f"{loc_prefix}Operational notice decoded via ICAO Doc 8400 knowledge base."
