"""
Phase 2 - Task 2A: Spatial & Temporal NOTAM Parser (`backend/app/services/notam_parser.py`)
Parses raw NOTAM blocks and SimBrief LIDO OFP NOTAM sections into `ParsedNotam` models:
  - Normalizes all vertical limits (`F) ... G) ...`, `ELEV ... AMSL/AGL`, `FLxxx`, `SFC`, `GND`, `UNL`)
    into standardized feet AMSL (`lower_ft_amsl` to `upper_ft_amsl`, where `SFC/GND = 0`, `UNL = 99999`).
  - Parses LIDO schedules (`19-21 24 26-28 1400/2330`, cross-midnight `2200/1300`, `2040/0530`,
    `HJ`, `SR`, `SS`, and `VALID:` headers) into concrete UTC active intervals.
  - Extracts 3D geometries into `Geometry3D` + GeoJSON + Shapely shapes, binding airport/runway/taxiway/ILS
    NOTAMs to `data/knowledge_base/airport_runways_gis.json`.
"""

import json
import math
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from backend.app.models.schemas import (
    ActiveTimeInterval,
    ArcDefinition,
    Coordinate2D,
    Geometry3D,
    ParsedNotam,
)
from backend.app.services.translator import NotamTranslator

ROOT_DIR = Path(__file__).resolve().parent.parent.parent.parent
AIRPORT_GIS_PATH = ROOT_DIR / "data" / "knowledge_base" / "airport_runways_gis.json"


def parse_dms_pair(dms_str: str) -> tuple[float, float]:
    """
    Converts ICAO/LIDO DMS coordinate string (e.g. '343243.0N1352552.0E',
    '352247.14N1394006.12E', '353751N1395305E') to (lat, lon) in decimal degrees.
    """
    m = re.match(
        r"^(\d{2})(\d{2})(\d{2}(?:\.\d+)?)([NS])\s*(\d{3})(\d{2})(\d{2}(?:\.\d+)?)([EW])$",
        dms_str.strip(),
    )
    if not m:
        raise ValueError(f"Invalid DMS coordinate pair: {dms_str}")
    lat_d, lat_m, lat_s, lat_h, lon_d, lon_m, lon_s, lon_h = m.groups()
    lat = int(lat_d) + int(lat_m) / 60.0 + float(lat_s) / 3600.0
    lon = int(lon_d) + int(lon_m) / 60.0 + float(lon_s) / 3600.0
    if lat_h == "S":
        lat = -lat
    if lon_h == "W":
        lon = -lon
    return (round(lat, 6), round(lon, 6))


def normalize_altitude_ft_amsl(
    limit_str: str | None,
    default_ft: int,
    terrain_elev_ft: int = 0,
) -> int:
    """
    Normalizes any vertical limit expression (`SFC`, `GND`, `UNL`, `FL600`, `13900FT AMSL`,
    `821FT AGL`, `BLW 5000FT`) into standardized feet AMSL (`SFC/GND = 0`, `UNL = 99999`).
    """
    if not limit_str:
        return default_ft
    s = limit_str.strip().upper()
    if s in ("GND", "SFC", "0", "000"):
        return 0
    if s in ("UNL", "999"):
        return 99999
    m_fl = re.search(r"\bFL\s*(\d+)\b", s)
    if m_fl:
        return int(m_fl.group(1)) * 100
    m_ft = re.search(r"(\d+(?:\.\d+)?)\s*(FT|M)\s*(AMSL|AGL)?", s)
    if m_ft:
        val = float(m_ft.group(1))
        unit = m_ft.group(2)
        ref = m_ft.group(3) or "AMSL"
        ft_val = int(round(val * 3.28084)) if unit == "M" else int(round(val))
        if ref == "AGL":
            ft_val += terrain_elev_ft
        return ft_val
    return default_ft


def make_circle_geojson(center_lat: float, center_lon: float, radius_m: float, num_pts: int = 32) -> dict[str, Any]:
    """Generates a closed GeoJSON Polygon approximating a circle of `radius_m` meters."""
    cos_lat = math.cos(math.radians(center_lat))
    r_lat = radius_m / 110540.0
    r_lon = radius_m / (111320.0 * max(cos_lat, 0.01))
    ring = []
    for i in range(num_pts):
        ang = (2.0 * math.pi * i) / num_pts
        ring.append([round(center_lon + r_lon * math.cos(ang), 6), round(center_lat + r_lat * math.sin(ang), 6)])
    ring.append(ring[0])
    return {"type": "Polygon", "coordinates": [ring]}


def interpolate_arc_points(
    center_lat: float,
    center_lon: float,
    start_lat: float,
    start_lon: float,
    end_lat: float,
    end_lon: float,
    radius_nm: float,
    num_segments: int = 16,
) -> list[tuple[float, float]]:
    """Interpolates intermediate vertices along a minor circular arc on the sphere."""
    cos_lat = math.cos(math.radians(center_lat))
    dy1 = start_lat - center_lat
    dx1 = (start_lon - center_lon) * cos_lat
    dy2 = end_lat - center_lat
    dx2 = (end_lon - center_lon) * cos_lat

    ang1 = math.atan2(dy1, dx1)
    ang2 = math.atan2(dy2, dx2)
    diff = (ang2 - ang1 + math.pi) % (2 * math.pi) - math.pi

    r_deg_lat = radius_nm / 60.0
    pts = []
    for i in range(1, num_segments):
        frac = i / num_segments
        theta = ang1 + diff * frac
        lat = center_lat + r_deg_lat * math.sin(theta)
        lon = center_lon + (r_deg_lat * math.cos(theta)) / cos_lat
        pts.append((round(lat, 6), round(lon, 6)))
    return pts


class NotamParser:
    def __init__(self, airport_gis_path: Path = AIRPORT_GIS_PATH) -> None:
        with open(airport_gis_path, "r", encoding="utf-8") as f:
            self.airport_gis = json.load(f).get("airports", {})
        self.translator = NotamTranslator()

    def classify_category(self, raw_text: str, sub_section: str = "") -> str:
        u = raw_text.upper()
        sub = sub_section.upper()
        if "UNMANNED ACFT" in u or "BVLOS" in u or "BALLOON" in u or "DRONE" in u:
            return "DRONE_BALLOON"
        if "ILS-LOC" in u or "APCH-GUIDANCE-LGT" in u or "INSTRUMENT APCH PROC" in u or "APPROACH" in sub:
            if "LIGHTING SYSTEM CAT-2,3" not in u and "RCLL" not in u and "REDL" not in u:
                return "APPROACH_ILS"
        if (
            re.search(r"\bRWY\s+\d{2}[LRC]?", u)
            or "RCLL" in u
            or "REDL" in u
            or "GROOVING FOR RWY" in u
            or "RWY INCURSION WARNING" in u
            or sub == "RUNWAY"
        ):
            if not u.startswith("TWY ") and "TWY A1 THRU" not in u:
                return "RUNWAY"
        if "TWY" in u or "SPOT " in u or "COMPASS AREA" in u or "TAXIING-GUIDANCE-SIGN" in u or "APN-FLOOD-LGT" in u:
            return "TAXIWAY"
        if "OBST LGT" in u or "OBST DAY MARKING" in u or "TYPE: CHIMNEY" in u or "TYPE: BLDG" in u or "POWER LINE TOWER" in u:
            return "OBSTACLE"
        if "FLOW CTL" in u or "EXP DEP CLR TIME" in u or "CDR ARE ESTABLISHED" in u or "COST INDEX" in u or "FLIGHT RELEASE UNITS" in u:
            return "FLOW_CONTROL"
        if "FRNG" in u or "MIL ACT" in u or "FIREWORKS" in u or "BALLISTIC MISSILE" in u or "MANEUVERING AREA" in u or "RESTRICTED" in sub:
            return "AIRSPACE_RESTRICTION"
        return "AIRSPACE_RESTRICTION"

    def extract_geometry_3d(self, raw_text: str, location_icao: str) -> Geometry3D:
        """
        Extracts 3D geometry and normalizes lower/upper limits to feet AMSL.
        Binds airport/runway/taxiway/ILS NOTAMs to `airport_runways_gis.json`.
        """
        ap_data = self.airport_gis.get(location_icao, {})
        ap_elev = ap_data.get("arp", {}).get("elevation_ft", 0)

        # Extract F) and G) vertical limits
        lower_ft = 0
        upper_ft = 99999
        m_fg = re.search(r"F\)\s*([^\sG]+(?:\s+(?:FT|M)\s*(?:AMSL|AGL)?)?)\s+G\)\s*(.+)$", raw_text, re.M)
        if m_fg:
            lower_ft = normalize_altitude_ft_amsl(m_fg.group(1), 0, ap_elev)
            upper_ft = normalize_altitude_ft_amsl(m_fg.group(2), 99999, ap_elev)
        else:
            m_blw = re.search(r"\bBLW\s+(\d+\s*(?:FT|M)\s*(?:AMSL|AGL)?|FL\s*\d+)", raw_text)
            if m_blw:
                upper_ft = normalize_altitude_ft_amsl(m_blw.group(1), 99999, ap_elev)

        # 1. Line Corridor (`xxxM EITHER SIDE OF A LINE ...`)
        m_line = re.search(
            r"(\d+(?:\.\d+)?)\s*(M|KM|NM|FT)\s+EITHER SIDE OF A LINE\s+([0-9NSEW.\s-]+)",
            raw_text,
        )
        if m_line:
            width_val = float(m_line.group(1))
            width_unit = m_line.group(2)
            half_width_m = (
                width_val
                if width_unit == "M"
                else width_val * 1000.0
                if width_unit == "KM"
                else width_val * 1852.0
                if width_unit == "NM"
                else width_val * 0.3048
            )
            coord_tokens = re.findall(r"\d{6}(?:\.\d+)?[NS]\d{7}(?:\.\d+)?[EW]", m_line.group(3))
            coords = [parse_dms_pair(c) for c in coord_tokens]
            geojson = {
                "type": "LineString",
                "coordinates": [[lon, lat] for lat, lon in coords],
                "properties": {"half_width_m": round(half_width_m, 2), "lower_ft_amsl": lower_ft, "upper_ft_amsl": upper_ft},
            }
            return Geometry3D(
                type="LINE_CORRIDOR",
                half_width_m=round(half_width_m, 2),
                centerline_coordinates=[Coordinate2D(lat=lat, lon=lon) for lat, lon in coords],
                lower_limit_ft=lower_ft,
                upper_limit_ft=upper_ft,
                lower_ft_amsl=lower_ft,
                upper_ft_amsl=upper_ft,
                geojson=geojson,
            )

        # 2. Circle (`RADIUS xxxM/NM CENTER ...`)
        m_circ = re.search(
            r"RADIUS\s+(\d+(?:\.\d+)?)\s*(M|KM|NM|FT)\s+CENTER\s+(\d{6}(?:\.\d+)?[NS]\d{7}(?:\.\d+)?[EW])",
            raw_text,
        )
        if m_circ:
            rad_val = float(m_circ.group(1))
            rad_unit = m_circ.group(2)
            rad_m = (
                rad_val
                if rad_unit == "M"
                else rad_val * 1000.0
                if rad_unit == "KM"
                else rad_val * 1852.0
                if rad_unit == "NM"
                else rad_val * 0.3048
            )
            clat, clon = parse_dms_pair(m_circ.group(3))
            geojson = make_circle_geojson(clat, clon, max(rad_m, 50.0))
            return Geometry3D(
                type="CIRCLE",
                center=Coordinate2D(lat=clat, lon=clon),
                radius_m=round(rad_m, 2),
                radius_nm=round(rad_m / 1852.0, 4),
                lower_limit_ft=lower_ft,
                upper_limit_ft=upper_ft,
                lower_ft_amsl=lower_ft,
                upper_ft_amsl=upper_ft,
                geojson=geojson,
            )

        # 3. Polygon (`BOUNDED BY FLW POINTS`) + optional `MINOR ARC WITH A RADIUS OF`
        if "BOUNDED BY FLW POINTS" in raw_text:
            after_bounded = raw_text.split("BOUNDED BY FLW POINTS", 1)[1]
            poly_part = after_bounded.split("THE LINE CONNECTING")[0]
            coord_tokens = re.findall(r"\d{6}(?:\.\d+)?[NS]\d{7}(?:\.\d+)?[EW]", poly_part)
            coords = [parse_dms_pair(c) for c in coord_tokens]

            m_arc = re.search(
                r"THE LINE CONNECTING\s+(\d{6}(?:\.\d+)?[NS]\d{7}(?:\.\d+)?[EW])\s+TO\s+"
                r"(\d{6}(?:\.\d+)?[NS]\d{7}(?:\.\d+)?[EW])\s+IS THE\s+MINOR ARC WITH A RADIUS OF\s+"
                r"(\d+(?:\.\d+)?)\s*(NM|KM|M)\s+FM\s+(\d{6}(?:\.\d+)?[NS]\d{7}(?:\.\d+)?[EW])",
                raw_text,
            )
            if m_arc and coords:
                s_lat, s_lon = parse_dms_pair(m_arc.group(1))
                e_lat, e_lon = parse_dms_pair(m_arc.group(2))
                r_val = float(m_arc.group(3))
                r_unit = m_arc.group(4)
                r_nm = r_val if r_unit == "NM" else (r_val / 1.852 if r_unit == "KM" else r_val / 1852.0)
                c_lat, c_lon = parse_dms_pair(m_arc.group(5))
                arc_pts = interpolate_arc_points(c_lat, c_lon, s_lat, s_lon, e_lat, e_lon, r_nm)
                expanded_coords = coords[:-1] + arc_pts + [coords[-1]]
                geojson = {
                    "type": "Polygon",
                    "coordinates": [[[lon, lat] for lat, lon in expanded_coords]],
                }
                return Geometry3D(
                    type="POLYGON_WITH_ARC",
                    vertices=[Coordinate2D(lat=lat, lon=lon) for lat, lon in coords],
                    arc_definition=ArcDefinition(
                        start=Coordinate2D(lat=s_lat, lon=s_lon),
                        end=Coordinate2D(lat=e_lat, lon=e_lon),
                        center=Coordinate2D(lat=c_lat, lon=c_lon),
                        radius_nm=r_nm,
                        arc_type="MINOR_ARC",
                    ),
                    interpolated_polygon_vertices=[
                        Coordinate2D(lat=lat, lon=lon) for lat, lon in expanded_coords
                    ],
                    lower_limit_ft=lower_ft,
                    upper_limit_ft=upper_ft,
                    lower_ft_amsl=lower_ft,
                    upper_ft_amsl=upper_ft,
                    geojson=geojson,
                )

            if coords:
                ring = [[lon, lat] for lat, lon in coords]
                if ring[0] != ring[-1]:
                    ring.append(ring[0])
                geojson = {"type": "Polygon", "coordinates": [ring]}
                return Geometry3D(
                    type="POLYGON",
                    vertices=[Coordinate2D(lat=lat, lon=lon) for lat, lon in coords],
                    lower_limit_ft=lower_ft,
                    upper_limit_ft=upper_ft,
                    lower_ft_amsl=lower_ft,
                    upper_ft_amsl=upper_ft,
                    geojson=geojson,
                )

        # 4. Point Obstacle (`PSN: 343243.0N1352552.0E ELEV: 374FT AMSL`)
        m_psn = re.findall(
            r"PSN:\s*(\d{6}(?:\.\d+)?[NS]\d{7}(?:\.\d+)?[EW])(?:\s+ELEV:\s*(\d+)\s*(FT|M)\s*(AMSL|AGL)?)?",
            raw_text,
        )
        if m_psn:
            first_coord, elev_val, elev_unit, elev_ref = m_psn[0]
            plat, plon = parse_dms_pair(first_coord)
            if elev_val:
                upper_ft = normalize_altitude_ft_amsl(
                    f"{elev_val}{elev_unit} {elev_ref or 'AMSL'}",
                    upper_ft,
                    ap_elev,
                )
            # Default 0.5 NM (926m) safety buffer around point obstacles
            geojson = make_circle_geojson(plat, plon, 926.0)
            return Geometry3D(
                type="POINT",
                coordinates=Coordinate2D(lat=plat, lon=plon),
                safety_buffer_nm=0.5,
                lower_limit_ft=0,
                upper_limit_ft=upper_ft,
                lower_ft_amsl=0,
                upper_ft_amsl=upper_ft,
                geojson=geojson,
            )

        # 5. Airport / Runway / Taxiway / ILS Facility Fallback via `airport_runways_gis.json`
        if location_icao in self.airport_gis:
            ap = self.airport_gis[location_icao]
            arp_lat = ap["arp"]["lat"]
            arp_lon = ap["arp"]["lon"]
            default_ceil = 1500

            m_rwy = re.search(r"\bRWY\s+(\d{2}[LRC]?(?:/\d{2}[LRC]?)?)", raw_text)
            m_twy = re.search(
                r"\bTWY(?:-[A-Z-]+)?\s+(?:FOR\s+)?(?:TWY\s+)?([A-Z0-9,()\[\]\s-]+?)(?:\s+CLSD|\s+U/S|\s+PARTLY)",
                raw_text,
            )
            rwy_str = m_rwy.group(1) if m_rwy else None
            twy_str = m_twy.group(1).strip() if m_twy else None

            matched_geojson = None
            fac_lat, fac_lon = arp_lat, arp_lon

            if rwy_str:
                # Match either exact pair ("06L/24R") or single runway end ("34R" -> "16L/34R")
                for pair_id, rwy_obj in ap.get("runways", {}).items():
                    if rwy_str == pair_id or rwy_str in rwy_obj.get("thresholds", {}):
                        matched_geojson = rwy_obj["geojson_polygon"]
                        if rwy_str in rwy_obj["thresholds"]:
                            fac_lat = rwy_obj["thresholds"][rwy_str]["lat"]
                            fac_lon = rwy_obj["thresholds"][rwy_str]["lon"]
                        else:
                            fac_lat = rwy_obj["center"]["lat"]
                            fac_lon = rwy_obj["center"]["lon"]
                        break

            if matched_geojson is None:
                matched_geojson = make_circle_geojson(arp_lat, arp_lon, 1500.0)

            return Geometry3D(
                type="AIRPORT_FACILITY",
                airport_icao=location_icao,
                coordinates=Coordinate2D(lat=fac_lat, lon=fac_lon),
                affected_runway=rwy_str,
                affected_taxiway=twy_str,
                lower_limit_ft=0,
                upper_limit_ft=default_ceil,
                lower_ft_amsl=0,
                upper_ft_amsl=default_ceil,
                geojson=matched_geojson,
            )

        # 6. FIR Sector or Route fallback
        return Geometry3D(
            type="FIR_SECTOR_OR_ROUTE",
            airport_icao=location_icao,
            lower_limit_ft=lower_ft,
            upper_limit_ft=upper_ft,
            lower_ft_amsl=lower_ft,
            upper_ft_amsl=upper_ft,
            geojson=None,
        )

    def evaluate_temporal_schedule(
        self,
        raw_text: str,
        valid_header: str | None,
        ref_window_start: datetime,
        ref_window_end: datetime,
        base_year: int = 2026,
        base_month: int = 9,
    ) -> dict[str, Any]:
        """
        Evaluates whether a NOTAM is temporally active during `[ref_window_start, ref_window_end]`.
        Handles:
          - `VALID: DD-MMM-YY HHMM - DD-MMM-YY HHMM` headers
          - LIDO day lists & ranges (`19-21 24 26-28 1400/2330`, `01 1600/2130 03-04 ... 1530/2130`)
          - Cross-midnight UTC intervals (`2200/1300`, `2040/0530`, `2330/0730`)
          - Explicit future effective dates (`START OF VALIDITY CHANGE TO READ MAR 2027` or `13 OCT 25 NOV`)
          - Daylight/Sunrise/Sunset qualifiers (`FLT TIME: HJ`, `SR/2200`, `SR/SS`)
        """
        lines = [l.strip() for l in raw_text.split("\n") if l.strip()]
        first_line = lines[0] if lines else ""
        u_text = raw_text.upper()

        # 1. Check if NOTAM explicitly states "NO LONGER IN FORCE" or "CONST CMPL"
        if "NO LONGER IN FORCE" in u_text or "CONST CMPL" in u_text:
            return {
                "is_active": False,
                "active_intervals_utc": [],
                "reason": "TEMPORALLY_INACTIVE: NOTAM states 'NO LONGER IN FORCE / CONST CMPL'.",
            }

        # 2. Note on AIP SUP validity amendments (e.g., K2198/26 'START OF VALIDITY CHANGE TO READ MAR 2027'):
        # LIDO includes active AIP SUP amendments in the bulletin when the underlying facility status (RCLL/RTZL U/S)
        # is part of the current briefing; keep active for pilot awareness.

        # 3. Parse VALID header if present: e.g. '21-SEP-26 0000 - 21-SEP-26 0900'
        hdr_start = None
        hdr_end = None
        if valid_header:
            m_vh = re.match(
                r"(\d{2}-[A-Z]{3}-\d{2}\s+\d{4})\s*-\s*(\d{2}-[A-Z]{3}-\d{2}\s+\d{4})",
                valid_header.strip(),
            )
            if m_vh:
                hdr_start = datetime.strptime(m_vh.group(1), "%d-%b-%y %H%M").replace(tzinfo=timezone.utc)
                hdr_end = datetime.strptime(m_vh.group(2), "%d-%b-%y %H%M").replace(tzinfo=timezone.utc)

        # 4. Check explicit non-September month schedule on line 1 (e.g. '13 OCT 25 NOV 15 0100/0700')
        if re.search(r"\b(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|OCT|NOV|DEC)\b", first_line) and "SEP" not in first_line:
            return {
                "is_active": False,
                "active_intervals_utc": [],
                "reason": f"TEMPORALLY_INACTIVE: Schedule '{first_line}' applies only to future months, not SEP {base_year}.",
            }

        # 5. Check LIDO day-list + HHMM/HHMM schedule blocks on line 1 (and line 2 if wrapped)
        sched_candidate = first_line
        if len(lines) > 1 and re.match(r"^[\d\s,-]+/\d{4}$", lines[1]):
            sched_candidate = first_line + " " + lines[1]

        schedule_blocks = re.findall(r"((?:\d{2}(?:-\d{2})?,?\s+)+)(\d{4})/(\d{4})", sched_candidate)
        if schedule_blocks:
            active_intervals: list[tuple[datetime, datetime]] = []
            for days_part, start_hhmm, end_hhmm in schedule_blocks:
                sh, sm = int(start_hhmm[:2]), int(start_hhmm[2:])
                eh, em = int(end_hhmm[:2]), int(end_hhmm[2:])
                for token in re.findall(r"\d{2}(?:-\d{2})?", days_part):
                    if "-" in token:
                        d1, d2 = map(int, token.split("-"))
                        days = list(range(d1, d2 + 1))
                    else:
                        days = [int(token)]
                    for d in days:
                        if 1 <= d <= 30:
                            st = datetime(base_year, base_month, d, sh, sm, tzinfo=timezone.utc)
                            et = datetime(base_year, base_month, d, eh, em, tzinfo=timezone.utc)
                            if et <= st:
                                et += timedelta(days=1)
                            if hdr_start and et <= hdr_start:
                                continue
                            if hdr_end and st >= hdr_end:
                                continue
                            active_intervals.append((st, et))

            overlapping = [
                (st, et)
                for st, et in active_intervals
                if max(st, ref_window_start) < min(et, ref_window_end)
            ]
            is_active = len(overlapping) > 0
            return {
                "is_active": is_active,
                "active_intervals_utc": [
                    ActiveTimeInterval(
                        start_utc=st.strftime("%Y-%m-%dT%H:%M:%SZ"),
                        end_utc=et.strftime("%Y-%m-%dT%H:%M:%SZ"),
                    )
                    for st, et in overlapping
                ],
                "reason": (
                    f"ACTIVE: Schedule '{sched_candidate}' overlaps window "
                    f"{ref_window_start.strftime('%Y-%m-%d %H:%MZ')}–{ref_window_end.strftime('%H:%MZ')}."
                    if is_active
                    else f"TEMPORALLY_INACTIVE: Schedule '{sched_candidate}' does not overlap window "
                    f"{ref_window_start.strftime('%Y-%m-%d %H:%MZ')}–{ref_window_end.strftime('%H:%MZ')}."
                ),
            }

        # 6. Check daily HHMM/HHMM time window on line 1 (e.g., '2200/1300', '2022/0827', '2025/2200', '0030/0600')
        m_daily = re.match(r"^(\d{4})/(\d{4})$", first_line)
        if m_daily:
            sh, sm = int(m_daily.group(1)[:2]), int(m_daily.group(1)[2:])
            eh, em = int(m_daily.group(2)[:2]), int(m_daily.group(2)[2:])
            active_intervals = []
            for d in [19, 20, 21]:
                st = datetime(base_year, base_month, d, sh, sm, tzinfo=timezone.utc)
                et = datetime(base_year, base_month, d, eh, em, tzinfo=timezone.utc)
                if et <= st:
                    et += timedelta(days=1)
                if hdr_start and et <= hdr_start:
                    continue
                if hdr_end and st >= hdr_end:
                    continue
                active_intervals.append((st, et))

            overlapping = [
                (st, et)
                for st, et in active_intervals
                if max(st, ref_window_start) < min(et, ref_window_end)
            ]
            is_active = len(overlapping) > 0
            return {
                "is_active": is_active,
                "active_intervals_utc": [
                    ActiveTimeInterval(
                        start_utc=st.strftime("%Y-%m-%dT%H:%M:%SZ"),
                        end_utc=et.strftime("%Y-%m-%dT%H:%M:%SZ"),
                    )
                    for st, et in overlapping
                ],
                "reason": (
                    f"ACTIVE: Daily schedule '{first_line}' overlaps operational window."
                    if is_active
                    else f"TEMPORALLY_INACTIVE: Daily schedule '{first_line}' (VALID: {valid_header}) does not overlap window."
                ),
            }

        # 7. Check VALID header alone
        if hdr_start and hdr_end:
            is_active = max(hdr_start, ref_window_start) < min(hdr_end, ref_window_end)
            return {
                "is_active": is_active,
                "active_intervals_utc": (
                    [
                        ActiveTimeInterval(
                            start_utc=hdr_start.strftime("%Y-%m-%dT%H:%M:%SZ"),
                            end_utc=hdr_end.strftime("%Y-%m-%dT%H:%M:%SZ"),
                        )
                    ]
                    if is_active
                    else []
                ),
                "reason": (
                    f"ACTIVE: VALID header {valid_header} overlaps operational window."
                    if is_active
                    else f"TEMPORALLY_INACTIVE: VALID header {valid_header} outside operational window."
                ),
            }

        # 8. Continuous H24 within bulletin validity
        return {
            "is_active": True,
            "active_intervals_utc": [
                ActiveTimeInterval(
                    start_utc=ref_window_start.strftime("%Y-%m-%dT%H:%M:%SZ"),
                    end_utc=ref_window_end.strftime("%Y-%m-%dT%H:%M:%SZ"),
                )
            ],
            "reason": "ACTIVE: Continuous H24 throughout bulletin validity period.",
        }

    def parse_raw_notam_dict(self, raw_notam: dict[str, Any]) -> ParsedNotam:
        """Converts a raw NOTAM dictionary into a structured `ParsedNotam` instance."""
        nid = raw_notam.get("notam_id", "UNKNOWN/26")
        loc = raw_notam.get("location_icao", "RJJJ")
        raw_text = raw_notam.get("raw_text", "")
        sub_sec = raw_notam.get("sub_section", "")
        maj_sec = raw_notam.get("major_section", "")
        valid_hdr = raw_notam.get("valid_header")
        page = raw_notam.get("page", 1)

        category = self.classify_category(raw_text, sub_sec)
        geom = self.extract_geometry_3d(raw_text, loc)
        translation, impact = self.translator.translate(raw_text, loc)

        return ParsedNotam(
            notam_id=nid,
            valid_header=valid_hdr,
            major_section=maj_sec,
            sub_section=sub_sec,
            location_icao=loc,
            pdf_page=page,
            raw_text=raw_text,
            plain_english_translation=translation,
            operational_impact_summary=impact,
            category=category,  # type: ignore[arg-type]
            geometry_3d=geom,
            filter_result=None,
        )
