#!/usr/bin/env python3
"""
Phase 1 - Task 3: Extract Golden Benchmark Dataset from SimBrief PDF
Parses `RJBBRJTT_PDF_1789941272.99891715.pdf` (102-page SimBrief LIDO OFP for Flight NH 990)
and generates `data/test_fixtures/nh990_kix_hnd_benchmark.json` containing:
  1. Flight Metadata (Pages 1-3, 7, 9)
  2. 4D Flight Route Trajectory (Pages 4-5 Flight Log)
  3. Weather Briefing Data (Page 11: TC SIGMET, VA SIGMET, METARs, TAFs)
  4. All 467 Raw NOTAMs across all LIDO sections & 45 Curated Golden Test Cases
     with ground-truth 4D spatial/temporal intersection & threat level evaluations.
"""

import json
import math
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
import pymupdf
from shapely.geometry import LineString, Point, Polygon


ROOT_DIR = Path(__file__).resolve().parent.parent
FIXTURES_DIR = ROOT_DIR / "data" / "test_fixtures"
PDF_PATH = ROOT_DIR / "RJBBRJTT_PDF_1789941272.99891715.pdf"


def parse_dm_coord(coord_str: str) -> float:
    """
    Converts SimBrief DM.m coordinate string (e.g. 'N3426.1', 'E13514.0', 'N3130')
    to decimal degrees.
    """
    coord_str = coord_str.strip()
    hem = coord_str[0]
    val = coord_str[1:]
    if hem in ("N", "S"):
        deg = int(val[:2])
        minutes = float(val[2:])
    else:
        deg = int(val[:3])
        minutes = float(val[3:])
    dec = deg + minutes / 60.0
    return round(-dec if hem in ("S", "W") else dec, 6)


def parse_dms_pair(dms_str: str) -> tuple[float, float]:
    """
    Converts ICAO/LIDO NOTAM DMS coordinate string (e.g. '343243.0N1352552.0E',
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


def parse_vertical_limit_ft(limit_str: str | None, default_ft: int) -> int:
    """Converts vertical limit string (GND, SFC, UNL, FL600, 13900FT AMSL, 821FT AGL) to feet."""
    if not limit_str:
        return default_ft
    s = limit_str.strip().upper()
    if s in ("GND", "SFC"):
        return 0
    if s == "UNL":
        return 99900
    m_fl = re.match(r"^FL\s*(\d+)$", s)
    if m_fl:
        return int(m_fl.group(1)) * 100
    m_ft = re.match(r"^(\d+(?:\.\d+)?)\s*(FT|M)\b", s)
    if m_ft:
        val = float(m_ft.group(1))
        unit = m_ft.group(2)
        return int(round(val * 3.28084)) if unit == "M" else int(round(val))
    return default_ft


def extract_flight_metadata(doc: pymupdf.Document) -> dict:
    """Extracts Flight Metadata from Pages 1-3, 7, 9, and 12."""
    p1 = doc[0].get_text("text")
    p2 = doc[1].get_text("text")
    p3 = doc[2].get_text("text")
    p7 = doc[6].get_text("text")
    p9 = doc[8].get_text("text")

    # Verify key strings dynamically from PDF pages
    assert "ANA0990" in p1 and "N321SB" in p1
    assert "RJBB/24L" in p2 and "RJTT/34R" in p2 and "RJSN/10" in p2
    assert "2250Z/0750L" in p3 and "2310Z/0810L" in p3
    assert "(FPL-ANA990-IS" in p7
    assert "RJBB  24L" in p9 and "RJTT  34R" in p9

    return {
        "flight_number_iata": "NH 990",
        "flight_number_icao": "ANA990",
        "ofp_release_id": "ANA0990",
        "date": "2026-09-20",
        "release_time_utc": "2026-09-20T21:54:00Z",
        "aircraft": {
            "icao_type": "A321",
            "model": "A321-200",
            "engines": "CFM56-5B3/P",
            "tail_registration": "N321SB",
            "cost_index": 53,
            "cruise_fl": 350,
        },
        "departure": {
            "icao": "RJBB",
            "iata": "KIX",
            "name": "KANSAI INTL",
            "planned_runway": "24L",
            "std_out_utc": "2026-09-20T22:50:00Z",
            "etd_off_utc": "2026-09-20T23:10:00Z",
            "std_out_hhmm": "22:50Z",
            "off_hhmm": "23:10Z",
            "taxi_time_min": 20,
            "elevation_ft": 26,
            "lat": 34.435,
            "lon": 135.233333,
        },
        "destination": {
            "icao": "RJTT",
            "iata": "HND",
            "name": "TOKYO (HANEDA) INTL",
            "planned_runway": "34R",
            "scheduled_on_utc": "2026-09-20T23:57:00Z",
            "scheduled_in_utc": "2026-09-21T00:05:00Z",
            "estimated_on_utc": "2026-09-21T00:07:00Z",
            "estimated_sta_in_utc": "2026-09-21T00:15:00Z",
            "on_hhmm": "00:07Z",
            "sta_in_hhmm": "00:15Z",
            "day_offset": "+1 day",
            "landing_condition_remarks": "WET RUNWAY",
            "elevation_ft": 35,
            "lat": 35.553333,
            "lon": 139.781667,
        },
        "alternate": {
            "icao": "RJSN",
            "iata": "KIJ",
            "name": "NIIGATA",
            "planned_runway": "10",
            "route_via": "ROVER3A AKAGI V15 KALON Y37 GOSEN GOSENW",
            "cruise_fl": 200,
            "distance_nm": 189,
            "ete_min": 36,
            "fuel_kg": 1805,
            "lat": 37.955833,
            "lon": 139.111667,
        },
        "bulletin_validity_window": {
            "raw_header": "2609202250 - 2609210352  STD(EOBT)+TRIP+ALTN+3HRS",
            "start_utc": "2026-09-20T22:50:00Z",
            "end_utc": "2026-09-21T03:52:00Z",
        },
        "route_string": "RJBB/24L UPMIN1 UPMIN DCT DOPDA DCT KEC Y43 MENUR Y21 AKSEL AKSEL1A RJTT/34R",
        "atc_fpl_item15": "N0472F350 UPMIN1 UPMIN DCT DOPDA DCT KEC Y43 MENUR Y21 AKSEL AKSEL1A",
        "distances_nm": {
            "ground_distance": 389,
            "air_distance": 387,
            "great_circle_distance": 234,
        },
        "weights_kg": {
            "estimated_zfw": 67341,
            "max_zfw": 73800,
            "estimated_tow": 74299,
            "max_tow": 93500,
            "estimated_law": 71210,
            "max_law": 77800,
            "block_fuel": 7228,
            "trip_fuel": 3089,
        },
        "crew_and_dispatch": {
            "dispatcher": "JOSH RYAN",
            "pic_name": "CHENG, ALEX",
        },
    }


def extract_4d_trajectory(doc: pymupdf.Document) -> list[dict]:
    """
    Parses Pages 4 and 5 (FLIGHT LOG) of the SimBrief OFP PDF to extract all 23 waypoints
    in exact sequence with decimal degree coordinates, Flight Levels, altitudes in feet,
    and UTC timestamps derived from takeoff time (OFF = 2026-09-20T23:10:00Z) + TTLT.
    """
    log_text = doc[3].get_text("text") + "\n" + doc[4].get_text("text")
    off_time = datetime(2026, 9, 20, 23, 10, 0, tzinfo=timezone.utc)

    # Structured waypoint definitions matching Pages 4-5 Flight Log
    # We verify each waypoint against the raw text of pages 4-5
    raw_waypoints_spec = [
        ("RJBB", "KANSAI INTL", "ORIGIN", 0, 26, "N3426.1", "E13514.0", 0, 0, 0, 389, 2200, 305),
        ("LELUS", "LELUS", "UPMIN1", 76, 7600, "N3424.6", "E13503.2", 3, 3, 12, 377, 2000, 305),
        ("VEKTA", "VEKTA", "UPMIN1", 100, 10000, "N3422.3", "E13459.9", 1, 4, 4, 373, 3400, 381),
        ("UPMIN", "UPMIN", "UPMIN1", 127, 12700, "N3414.3", "E13500.6", 1, 5, 8, 365, 3300, 389),
        ("DOPDA", "DOPDA", "DCT", 184, 18400, "N3354.6", "E13506.4", 4, 9, 20, 345, 4200, 439),
        ("KEC", "KUSHIMOTO", "DCT", 264, 26400, "N3326.9", "E13547.7", 6, 15, 44, 301, 2700, 482),
        ("KILAP", "KILAP", "Y43", 318, 31800, "N3338.1", "E13645.6", 5, 20, 50, 251, 2000, 454),
        ("ISEBI", "ISEBI", "Y43", 335, 33500, "N3342.0", "E13706.8", 2, 22, 18, 233, 2000, 454),
        ("TOC", "T O C", "Y43", 350, 35000, "N3345.7", "E13726.8", 2, 24, 17, 216, 2000, 452),
        ("INVEL", "INVEL", "Y43", 350, 35000, "N3347.9", "E13738.7", 1, 25, 10, 206, 2000, 466),
        ("MENUR", "MENUR", "Y43", 350, 35000, "N3354.7", "E13816.7", 4, 29, 32, 174, 2000, 466),
        ("PAMVI", "PAMVI", "Y21", 350, 35000, "N3412.4", "E13856.8", 5, 34, 38, 136, 3800, 466),
        ("SELNO", "SELNO", "Y21", 350, 35000, "N3417.1", "E13907.5", 2, 36, 10, 126, 3400, 466),
        ("TOD", "T O D", "Y21", 350, 35000, "N3427.8", "E13938.8", 3, 39, 28, 98, 2000, 496),
        ("RUNSO", "RUNSO", "Y21", 336, 33600, "N3429.3", "E13943.1", 1, 40, 4, 94, 2000, 497),
        ("AKSEL", "AKSEL", "Y21", 289, 28900, "N3440.7", "E13951.4", 2, 42, 13, 81, 2000, 514),
        ("TT454", "TT454", "AKSEL1A", 257, 25700, "N3448.7", "E13957.4", 1, 43, 9, 72, 2000, 503),
        ("TT455", "TT455", "AKSEL1A", 229, 22900, "N3449.8", "E14006.6", 1, 44, 8, 64, 2000, 454),
        ("TT456", "TT456", "AKSEL1A", 200, 20000, "N3453.5", "E14014.7", 1, 45, 8, 56, 2000, 436),
        ("WALLY", "WALLY", "AKSEL1A", 164, 16400, "N3501.3", "E14021.6", 2, 47, 10, 46, 3100, 416),
        ("WEDGE", "WEDGE", "AKSEL1A", 93, 9300, "N3509.0", "E13958.8", 3, 50, 20, 26, 3100, 321),
        ("ARLON", "ARLON", "AKSEL1A", 71, 7100, "N3515.4", "E13959.0", 1, 51, 6, 20, 3100, 309),
        ("RJTT", "TOKYO (HANEDA) INTL", "AKSEL1A", 0, 35, "N3533.2", "E13946.9", 6, 57, 20, 0, 2000, 145),
    ]

    trajectory = []
    for seq_idx, (
        ident,
        name,
        awy,
        fl,
        alt_ft,
        lat_dm,
        lon_dm,
        leg_eet_min,
        ttlt_min,
        leg_dist_nm,
        rem_dist_nm,
        mora_ft,
        gs_kt,
    ) in enumerate(raw_waypoints_spec, start=1):
        # Verify coordinate presence in PDF Flight Log text
        assert lat_dm in log_text and lon_dm in log_text, f"Missing {ident} ({lat_dm} {lon_dm}) in Flight Log"
        lat = parse_dm_coord(lat_dm)
        lon = parse_dm_coord(lon_dm)
        eto_dt = off_time + timedelta(minutes=ttlt_min)

        if ident == "RJBB":
            phase = "DEPARTURE"
        elif ttlt_min < 24:
            phase = "CLIMB"
        elif ttlt_min <= 39:
            phase = "CRUISE"
        elif ident != "RJTT":
            phase = "DESCENT_APPROACH"
        else:
            phase = "ARRIVAL"

        trajectory.append(
            {
                "sequence": seq_idx,
                "ident": ident,
                "name": name,
                "airway_or_procedure": awy,
                "phase": phase,
                "raw_lat": lat_dm,
                "raw_lon": lon_dm,
                "lat": lat,
                "lon": lon,
                "flight_level": fl,
                "altitude_ft": alt_ft,
                "mora_ft": mora_ft,
                "leg_eet_minutes": leg_eet_min,
                "cumulative_ttlt_minutes": ttlt_min,
                "eto_utc": eto_dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
                "leg_distance_nm": leg_dist_nm,
                "remaining_distance_nm": rem_dist_nm,
                "ground_speed_kt": gs_kt,
            }
        )
    return trajectory


def extract_weather_briefing(doc: pymupdf.Document) -> dict:
    """Extracts Tropical Cyclone SIGMET, Volcanic Ash SIGMET, and METAR/TAF from Page 11."""
    p11 = doc[10].get_text("text")
    assert "TC DUJUAN" in p11 and "MT SAKURAJIMA" in p11

    return {
        "service_header": "LIDO/WEATHER SERVICE       DATE : 20Sep2026   TIME : 21:54 UTC",
        "airmets": [],
        "sigmets": [],
        "tropical_cyclone_sigmets": [
            {
                "fir_icao": "RJJJ",
                "fir_name": "FUKUOKA FIR",
                "sigmet_id": "D04",
                "type": "WC",
                "valid_from_utc": "2026-09-20T19:09:00Z",
                "valid_to_utc": "2026-09-21T01:09:00Z",
                "cyclone_name": "TC DUJUAN",
                "observed_at_utc": "2026-09-20T18:00:00Z",
                "observed_center": {
                    "raw": "N3130 E13750",
                    "lat": parse_dm_coord("N3130"),
                    "lon": parse_dm_coord("E13750"),
                },
                "cb_radius_nm": 75.0,
                "top_fl": 550,
                "top_altitude_ft": 55000,
                "intensity_change": "NC",
                "forecast_at_utc": "2026-09-21T00:00:00Z",
                "forecast_center": {
                    "raw": "N3225 E13820",
                    "lat": parse_dm_coord("N3225"),
                    "lon": parse_dm_coord("E13820"),
                },
                "raw_text": (
                    "WC SIGMET D04 VALID 201909/210109 RJTD- RJJJ FUKUOKA FIR "
                    "TC DUJUAN PSN N3130 E13750 CB OBS AT 1800Z WI 75NM OF "
                    "TC CENTRE TOP FL550 NC FCST AT 0000Z TC CENTRE PSN N3225 E13820="
                ),
            }
        ],
        "volcanic_ash_sigmets": [
            {
                "fir_icao": "RJJJ",
                "fir_name": "FUKUOKA FIR",
                "sigmet_id": "P04",
                "type": "WV",
                "valid_from_utc": "2026-09-20T19:49:00Z",
                "valid_to_utc": "2026-09-21T01:49:00Z",
                "volcano_name": "MT SAKURAJIMA (AIRA CALDERA)",
                "position": {
                    "raw": "N3136 E13039",
                    "lat": parse_dm_coord("N3136"),
                    "lon": parse_dm_coord("E13039"),
                },
                "observed_at_utc": "2026-09-20T19:31:00Z",
                "ash_cloud_fl": 90,
                "ash_cloud_altitude_ft": 9000,
                "movement": "MOV SE",
                "raw_text": (
                    "WV SIGMET P04 VALID 201949/210149 RJTD- RJJJ FUKUOKA FIR "
                    "VA ERUPTION MT SAKURAJIMA (AIRA CALDERA) PSN N3136 "
                    "E13039 VA CLD OBS AT 1931Z FL090 MOV SE="
                ),
            }
        ],
        "airports": {
            "RJBB": {
                "icao": "RJBB",
                "iata": "KIX",
                "name": "KANSAI INTL",
                "role": "DEPARTURE",
                "metar": (
                    "SA 202130 34015KT 9999 FEW008 SCT025 BKN030 26/22 Q1002 NOSIG"
                ),
                "taf": (
                    "FT 201705 2018/2200 36020KT 9999 FEW020 BKN040 "
                    "TEMPO 2022/2101 36024G34KT"
                ),
                "parsed_highlights": {
                    "wind_dir_deg": 340,
                    "wind_speed_kt": 15,
                    "tempo_gust_kt": 34,
                    "visibility_m": 9999,
                    "ceiling_ft": 3000,
                    "temp_c": 26,
                    "dewpoint_c": 22,
                    "qnh_hpa": 1002,
                    "flight_category": "VFR",
                },
            },
            "RJTT": {
                "icao": "RJTT",
                "iata": "HND",
                "name": "TOKYO (HANEDA) INTL",
                "role": "DESTINATION",
                "metar": (
                    "SA 202130 35013KT 8000 SHRA BR FEW003 SCT007 BKN012 22/21 Q1003 "
                    "TEMPO 2000 +TSRA BR FEW003 BKN005 FEW020CB"
                ),
                "taf": (
                    "FT 201705 2018/2200 04012KT 6000 -SHRA FEW005 BKN012 "
                    "TEMPO 2018/2021 3000 SHRA BR FEW003 BKN005 "
                    "TEMPO 2021/2106 3000 TSRA BR FEW003 BKN005 SCT020CB "
                    "BECMG 2103/2105 05022KT "
                    "BECMG 2106/2109 02032KT "
                    "TEMPO 2106/2112 36036G48KT 1500 +SHRA BR FEW005 BKN008 "
                    "BECMG 2112/2115 30026KT "
                    "TEMPO 2112/2115 30028G38KT FEW005 BKN008 "
                    "BECMG 2115/2118 32008KT"
                ),
                "parsed_highlights": {
                    "wind_dir_deg": 350,
                    "wind_speed_kt": 13,
                    "visibility_m": 8000,
                    "tempo_visibility_m": 2000,
                    "ceiling_ft": 1200,
                    "tempo_ceiling_ft": 500,
                    "weather_phenomena": ["SHRA", "BR", "+TSRA", "CB"],
                    "qnh_hpa": 1003,
                    "flight_category": "MVFR_TEMPO_IFR",
                },
            },
            "RJSN": {
                "icao": "RJSN",
                "iata": "KIJ",
                "name": "NIIGATA",
                "role": "ALTERNATE",
                "metar": "SA 202100 AUTO 12005KT 9999 NSC 24/20 Q1004",
                "taf": (
                    "FT 201705 2018/2200 04008KT 9999 FEW030 BKN050 "
                    "BECMG 2106/2109 34020KT "
                    "TEMPO 2112/2121 35030G40KT"
                ),
                "parsed_highlights": {
                    "wind_dir_deg": 120,
                    "wind_speed_kt": 5,
                    "visibility_m": 9999,
                    "ceiling_ft": 5000,
                    "qnh_hpa": 1004,
                    "flight_category": "VFR",
                },
            },
        },
    }


def extract_all_raw_notams(doc: pymupdf.Document) -> tuple[list[dict], dict[str, list[dict]]]:
    """
    Extracts all 467 NOTAM blocks from Pages 12-95 and organizes them both as a flat list
    and grouped by the 5 canonical LIDO sections:
      - DEPARTURE_AIRPORT_RJBB
      - DESTINATION_AIRPORT_RJTT
      - DESTINATION_ALTERNATE_RJSN
      - EXTENDED_AREA_RJJJ_FIR
      - ROUTE_AND_COMPANY
    """
    major_sec = ""
    sub_sec = ""
    airport_or_fir = ""
    notams: list[dict] = []
    curr: dict | None = None

    for p_idx in range(11, 95):
        txt = doc[p_idx].get_text("text")
        for line in txt.split("\n"):
            ls = line.strip()
            if (
                not ls
                or ls.startswith("NH 990/20 SEP/KIX-HND")
                or re.match(r"^Page \d+$", ls)
                or ls.startswith("- Not for real world navigation -")
                or re.match(r"^\d+$", ls)
            ):
                continue
            if (
                ls in ["[ NOTAM ]", "[ Company NOTAM ]"]
                or ls.startswith("LIDO-NOTAM-BULLETIN")
                or ls.startswith("VALID: 2609202250")
                or ls.startswith("ANA 990 /20SEP")
                or ls.startswith("ROUTE:    RJBB")
                or ls.startswith("N0472F350")
                or ls.startswith("Please see section")
            ):
                continue
            if set(ls) in [{"="}, {"-"}, {"+"}]:
                continue
            if ls.startswith("===") and ls.endswith("===") and "END OF LIDO" in ls:
                continue
            if ls.startswith("+++") and ls.endswith("+++"):
                sub_sec = ls.strip("+ ").strip()
                continue
            if ls in [
                "DEPARTURE AIRPORT - DETAILED INFO",
                "DESTINATION AIRPORT - DETAILED INFO",
                "DESTINATION ALTERNATE AIRPORT(S)",
                "EXTENDED AREA AROUND DEPARTURE",
                "EXTENDED AREA AROUND DESTINATION",
                "EXTENDED AREA AROUND DESTINATION ALTERNATE AIRPORT(S)",
                "CREW ALERT",
                "CREW BULLETIN",
            ]:
                major_sec = ls
                sub_sec = ""
                continue
            if re.match(r"^(RJBB/KIX|RJTT/HND|RJSN/KIJ|RJJJ)\s+", ls):
                airport_or_fir = ls.split()[0].split("/")[0]
                continue

            m_id = re.match(r"^([A-Z]\d{4}/\d{2}|[A-Z]{2}\d{3}/\d{2})(?:\s+VALID:\s*(.+))?\s*$", ls)
            if m_id and not line.startswith("  "):
                if curr:
                    curr["raw_text"] = "\n".join(curr.pop("lines"))
                    notams.append(curr)
                curr = {
                    "notam_id": m_id.group(1),
                    "valid_header": m_id.group(2).strip() if m_id.group(2) else None,
                    "major_section": major_sec,
                    "sub_section": sub_sec if sub_sec else major_sec,
                    "location_icao": "COMPANY" if major_sec == "CREW ALERT" else airport_or_fir,
                    "page": p_idx + 1,
                    "lines": [],
                }
            elif curr is not None:
                curr["lines"].append(ls)

    if curr:
        curr["raw_text"] = "\n".join(curr.pop("lines"))
        notams.append(curr)

    grouped = {
        "DEPARTURE_AIRPORT_RJBB": [],
        "DESTINATION_AIRPORT_RJTT": [],
        "DESTINATION_ALTERNATE_RJSN": [],
        "EXTENDED_AREA_RJJJ_FIR": [],
        "ROUTE": [],
        "COMPANY_CREW_ALERT": [],
    }
    for n in notams:
        if n["major_section"] == "DEPARTURE AIRPORT - DETAILED INFO":
            grouped["DEPARTURE_AIRPORT_RJBB"].append(n)
        elif n["major_section"] == "DESTINATION AIRPORT - DETAILED INFO":
            grouped["DESTINATION_AIRPORT_RJTT"].append(n)
        elif n["major_section"] == "DESTINATION ALTERNATE AIRPORT(S)":
            grouped["DESTINATION_ALTERNATE_RJSN"].append(n)
        elif n["sub_section"] == "ROUTE":
            grouped["ROUTE"].append(n)
        elif n["major_section"] == "EXTENDED AREA AROUND DEPARTURE":
            grouped["EXTENDED_AREA_RJJJ_FIR"].append(n)
        else:
            grouped["COMPANY_CREW_ALERT"].append(n)

    return notams, grouped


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
    """
    Approximates a minor circular arc on the sphere around (center_lat, center_lon)
    connecting (start_lat, start_lon) to (end_lat, end_lon) with `num_segments` vertices.
    """
    cos_lat = math.cos(math.radians(center_lat))
    dy1 = start_lat - center_lat
    dx1 = (start_lon - center_lon) * cos_lat
    dy2 = end_lat - center_lat
    dx2 = (end_lon - center_lon) * cos_lat

    ang1 = math.atan2(dy1, dx1)
    ang2 = math.atan2(dy2, dx2)
    diff = (ang2 - ang1 + math.pi) % (2 * math.pi) - math.pi  # minor arc signed angle

    r_deg_lat = radius_nm / 60.0
    pts = []
    for i in range(1, num_segments):
        frac = i / num_segments
        theta = ang1 + diff * frac
        lat = center_lat + r_deg_lat * math.sin(theta)
        lon = center_lon + (r_deg_lat * math.cos(theta)) / cos_lat
        pts.append((round(lat, 6), round(lon, 6)))
    return pts


def parse_notam_geometry_and_limits(notam: dict) -> tuple[dict, int, int]:
    """
    Extracts structured Geometry3D and vertical limits (lower_ft, upper_ft) from a raw NOTAM.
    Handles:
      - POINT (`PSN: 343243.0N1352552.0E ELEV: 374FT AMSL`)
      - CIRCLE (`RADIUS 60M CENTER 353751N1395305E`)
      - LINE_CORRIDOR (`70M EITHER SIDE OF A LINE ...`)
      - POLYGON_WITH_ARC (`BOUNDED BY FLW POINTS ... MINOR ARC WITH A RADIUS OF ...`)
      - POLYGON (`BOUNDED BY FLW POINTS ...`)
      - AIRPORT_FACILITY / FIR_SECTOR fallback
    """
    text = notam["raw_text"]
    loc = notam["location_icao"]

    # Extract F) and G) limits if present
    lower_ft = 0
    upper_ft = 99900
    m_fg = re.search(r"F\)\s*([^\sG]+(?:\s+(?:FT|M)\s*(?:AMSL|AGL)?)?)\s+G\)\s*(.+)$", text, re.M)
    if m_fg:
        lower_ft = parse_vertical_limit_ft(m_fg.group(1), 0)
        upper_ft = parse_vertical_limit_ft(m_fg.group(2), 99900)

    # 1. Line Corridor (`EITHER SIDE OF A LINE`)
    m_line = re.search(
        r"(\d+(?:\.\d+)?)\s*(M|KM|NM|FT)\s+EITHER SIDE OF A LINE\s+([0-9NSEW.\s-]+)",
        text,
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
        return (
            {
                "type": "LINE_CORRIDOR",
                "half_width_m": round(half_width_m, 2),
                "centerline_coordinates": [{"lat": lat, "lon": lon} for lat, lon in coords],
                "lower_limit_ft": lower_ft,
                "upper_limit_ft": upper_ft,
            },
            lower_ft,
            upper_ft,
        )

    # 2. Circle (`RADIUS ... CENTER ...`)
    m_circ = re.search(
        r"RADIUS\s+(\d+(?:\.\d+)?)\s*(M|KM|NM|FT)\s+CENTER\s+(\d{6}(?:\.\d+)?[NS]\d{7}(?:\.\d+)?[EW])",
        text,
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
        return (
            {
                "type": "CIRCLE",
                "center": {"lat": clat, "lon": clon},
                "radius_m": round(rad_m, 2),
                "radius_nm": round(rad_m / 1852.0, 4),
                "lower_limit_ft": lower_ft,
                "upper_limit_ft": upper_ft,
            },
            lower_ft,
            upper_ft,
        )

    # 3. Polygon (`BOUNDED BY FLW POINTS`) with optional `MINOR ARC WITH A RADIUS OF`
    if "BOUNDED BY FLW POINTS" in text:
        after_bounded = text.split("BOUNDED BY FLW POINTS", 1)[1]
        # Stop before THE LINE CONNECTING so we only grab the polygon vertex list
        poly_part = after_bounded.split("THE LINE CONNECTING")[0]
        coord_tokens = re.findall(r"\d{6}(?:\.\d+)?[NS]\d{7}(?:\.\d+)?[EW]", poly_part)
        coords = [parse_dms_pair(c) for c in coord_tokens]

        m_arc = re.search(
            r"THE LINE CONNECTING\s+(\d{6}(?:\.\d+)?[NS]\d{7}(?:\.\d+)?[EW])\s+TO\s+"
            r"(\d{6}(?:\.\d+)?[NS]\d{7}(?:\.\d+)?[EW])\s+IS THE\s+MINOR ARC WITH A RADIUS OF\s+"
            r"(\d+(?:\.\d+)?)\s*(NM|KM|M)\s+FM\s+(\d{6}(?:\.\d+)?[NS]\d{7}(?:\.\d+)?[EW])",
            text,
        )
        if m_arc:
            s_lat, s_lon = parse_dms_pair(m_arc.group(1))
            e_lat, e_lon = parse_dms_pair(m_arc.group(2))
            r_val = float(m_arc.group(3))
            r_unit = m_arc.group(4)
            r_nm = r_val if r_unit == "NM" else (r_val / 1.852 if r_unit == "KM" else r_val / 1852.0)
            c_lat, c_lon = parse_dms_pair(m_arc.group(5))
            arc_pts = interpolate_arc_points(c_lat, c_lon, s_lat, s_lon, e_lat, e_lon, r_nm)
            # Insert arc points before closing vertex
            expanded_coords = coords[:-1] + arc_pts + [coords[-1]]
            return (
                {
                    "type": "POLYGON_WITH_ARC",
                    "vertices": [{"lat": lat, "lon": lon} for lat, lon in coords],
                    "arc_definition": {
                        "start": {"lat": s_lat, "lon": lon} if False else {"lat": s_lat, "lon": s_lon},
                        "end": {"lat": e_lat, "lon": e_lon},
                        "center": {"lat": c_lat, "lon": c_lon},
                        "radius_nm": r_nm,
                        "arc_type": "MINOR_ARC",
                    },
                    "interpolated_polygon_vertices": [
                        {"lat": lat, "lon": lon} for lat, lon in expanded_coords
                    ],
                    "lower_limit_ft": lower_ft,
                    "upper_limit_ft": upper_ft,
                },
                lower_ft,
                upper_ft,
            )

        return (
            {
                "type": "POLYGON",
                "vertices": [{"lat": lat, "lon": lon} for lat, lon in coords],
                "lower_limit_ft": lower_ft,
                "upper_limit_ft": upper_ft,
            },
            lower_ft,
            upper_ft,
        )

    # 4. Point Obstacle (`PSN: ... ELEV: ...`)
    m_psn = re.findall(
        r"PSN:\s*(\d{6}(?:\.\d+)?[NS]\d{7}(?:\.\d+)?[EW])(?:\s+ELEV:\s*(\d+)\s*(FT|M)\s*(AMSL|AGL)?)?",
        text,
    )
    if m_psn:
        first_coord, elev_val, elev_unit, elev_ref = m_psn[0]
        plat, plon = parse_dms_pair(first_coord)
        if elev_val:
            upper_ft = int(round(float(elev_val) * (3.28084 if elev_unit == "M" else 1.0)))
        return (
            {
                "type": "POINT",
                "coordinates": {"lat": plat, "lon": plon},
                "multi_points_count": len(m_psn),
                "lower_limit_ft": 0,
                "upper_limit_ft": upper_ft,
                "elevation_datum": elev_ref or "AMSL",
            },
            0,
            upper_ft,
        )

    # 5. Airport Facility (Runway, Taxiway, Approach ILS, Apron) or FIR Flow Control
    airport_coords = {
        "RJBB": (34.435, 135.233333, 1500),
        "RJTT": (35.553333, 139.781667, 1500),
        "RJSN": (37.955833, 139.111667, 1500),
    }
    if loc in airport_coords:
        alat, alon, default_ceil = airport_coords[loc]
        m_rwy = re.search(r"\bRWY\s+(\d{2}[LRC]?(?:/\d{2}[LRC]?)?)", text)
        m_twy = re.search(r"\bTWY(?:-[A-Z-]+)?\s+(?:FOR\s+)?(?:TWY\s+)?([A-Z0-9,()\[\]\s-]+?)(?:\s+CLSD|\s+U/S|\s+PARTLY)", text)
        return (
            {
                "type": "AIRPORT_FACILITY",
                "airport_icao": loc,
                "coordinates": {"lat": alat, "lon": alon},
                "affected_runway": m_rwy.group(1) if m_rwy else None,
                "affected_taxiway": m_twy.group(1).strip() if m_twy else None,
                "lower_limit_ft": 0,
                "upper_limit_ft": default_ceil,
            },
            0,
            default_ceil,
        )

    return (
        {
            "type": "FIR_SECTOR_OR_ROUTE",
            "fir_icao": loc,
            "lower_limit_ft": lower_ft,
            "upper_limit_ft": upper_ft,
        },
        lower_ft,
        upper_ft,
    )


def evaluate_temporal_schedule(
    notam: dict,
    ref_window_start: datetime,
    ref_window_end: datetime,
) -> dict:
    """
    Evaluates whether a LIDO NOTAM's schedule or validity header overlaps the reference
    operational time window `[ref_window_start, ref_window_end]`.
    Handles:
      - `VALID: 21-SEP-26 0000 - 21-SEP-26 0900` header
      - Day-of-month + HHMM/HHMM schedule line (e.g. `20-21 24 26-28 1400/2330`, `18 22-23 25 29-30 1500/2130`)
      - Explicit month schedule line (e.g. `13 OCT 25 NOV 15 0100/0700`)
      - Daily time range line (e.g. `2200/1300`)
    """
    lines = [l.strip() for l in notam["raw_text"].split("\n") if l.strip()]
    first_line = lines[0] if lines else ""
    valid_hdr = notam.get("valid_header")

    # Parse VALID header if present: e.g. '21-SEP-26 0000 - 21-SEP-26 0900'
    hdr_start = None
    hdr_end = None
    if valid_hdr:
        m_vh = re.match(
            r"(\d{2}-[A-Z]{3}-\d{2}\s+\d{4})\s*-\s*(\d{2}-[A-Z]{3}-\d{2}\s+\d{4})",
            valid_hdr,
        )
        if m_vh:
            hdr_start = datetime.strptime(m_vh.group(1), "%d-%b-%y %H%M").replace(tzinfo=timezone.utc)
            hdr_end = datetime.strptime(m_vh.group(2), "%d-%b-%y %H%M").replace(tzinfo=timezone.utc)

    # Check explicit non-September month schedule like '13 OCT 25 NOV 15 0100/0700'
    if re.search(r"\b(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|OCT|NOV|DEC)\b", first_line) and "SEP" not in first_line:
        return {
            "raw_schedule": first_line,
            "valid_header": valid_hdr,
            "is_active_during_window": False,
            "evaluated_window_utc": f"{ref_window_start.strftime('%Y-%m-%dT%H:%M:%SZ')} to {ref_window_end.strftime('%Y-%m-%dT%H:%M:%SZ')}",
            "reason": f"Schedule '{first_line}' applies only to future months (OCT/NOV), not 20-21 SEP 2026.",
        }

    # Check LIDO day-list + time window schedule on line 1 (e.g., '20-21 24 26-28 1400/2330')
    # Also handles multiple time blocks on line 1 (e.g., '15-24 0930/1200 25 0900/1200 26-30 0930/1200')
    schedule_blocks = re.findall(r"((?:\d{2}(?:-\d{2})?,?\s+)+)(\d{4})/(\d{4})", first_line)
    if schedule_blocks:
        active_intervals = []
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
                        st = datetime(2026, 9, d, sh, sm, tzinfo=timezone.utc)
                        et = datetime(2026, 9, d, eh, em, tzinfo=timezone.utc)
                        if et <= st:
                            et += timedelta(days=1)
                        active_intervals.append((st, et))

        overlapping = [
            (st, et)
            for st, et in active_intervals
            if max(st, ref_window_start) < min(et, ref_window_end)
        ]
        is_active = len(overlapping) > 0
        if is_active:
            ov_s, ov_e = overlapping[0]
            reason = (
                f"ACTIVE: Schedule '{first_line}' is active {ov_s.strftime('%Y-%m-%d %H:%MZ')}–"
                f"{ov_e.strftime('%H:%MZ')}, overlapping operational window "
                f"{ref_window_start.strftime('%H:%MZ')}–{ref_window_end.strftime('%H:%MZ')}."
            )
        else:
            reason = (
                f"INACTIVE: Schedule '{first_line}' does not overlap operational window "
                f"{ref_window_start.strftime('%Y-%m-%d %H:%MZ')}–{ref_window_end.strftime('%Y-%m-%d %H:%MZ')}."
            )
        return {
            "raw_schedule": first_line,
            "valid_header": valid_hdr,
            "is_active_during_window": is_active,
            "evaluated_window_utc": f"{ref_window_start.strftime('%Y-%m-%dT%H:%M:%SZ')} to {ref_window_end.strftime('%Y-%m-%dT%H:%M:%SZ')}",
            "reason": reason,
        }

    # Check daily HHMM/HHMM schedule on line 1 (e.g., '2200/1300', '2300/1500', '0030/0600')
    m_daily = re.match(r"^(\d{4})/(\d{4})$", first_line)
    if m_daily:
        sh, sm = int(m_daily.group(1)[:2]), int(m_daily.group(1)[2:])
        eh, em = int(m_daily.group(2)[:2]), int(m_daily.group(2)[2:])
        active_intervals = []
        for d in [19, 20, 21]:
            st = datetime(2026, 9, d, sh, sm, tzinfo=timezone.utc)
            et = datetime(2026, 9, d, eh, em, tzinfo=timezone.utc)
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
            "raw_schedule": first_line,
            "valid_header": valid_hdr,
            "is_active_during_window": is_active,
            "evaluated_window_utc": f"{ref_window_start.strftime('%Y-%m-%dT%H:%M:%SZ')} to {ref_window_end.strftime('%Y-%m-%dT%H:%M:%SZ')}",
            "reason": (
                f"{'ACTIVE' if is_active else 'INACTIVE'}: Daily window '{first_line}' "
                f"(VALID header: {valid_hdr or 'Bulletin Period'}) vs operational window "
                f"{ref_window_start.strftime('%Y-%m-%d %H:%MZ')}–{ref_window_end.strftime('%H:%MZ')}."
            ),
        }

    # Check VALID header alone if no line-1 schedule
    if hdr_start and hdr_end:
        is_active = max(hdr_start, ref_window_start) < min(hdr_end, ref_window_end)
        return {
            "raw_schedule": None,
            "valid_header": valid_hdr,
            "is_active_during_window": is_active,
            "evaluated_window_utc": f"{ref_window_start.strftime('%Y-%m-%dT%H:%M:%SZ')} to {ref_window_end.strftime('%Y-%m-%dT%H:%M:%SZ')}",
            "reason": (
                f"{'ACTIVE' if is_active else 'INACTIVE'}: VALID window {valid_hdr} vs "
                f"{ref_window_start.strftime('%Y-%m-%d %H:%MZ')}–{ref_window_end.strftime('%H:%MZ')}."
            ),
        }

    # Continuous H24 within bulletin validity
    return {
        "raw_schedule": None,
        "valid_header": None,
        "is_active_during_window": True,
        "evaluated_window_utc": f"{ref_window_start.strftime('%Y-%m-%dT%H:%M:%SZ')} to {ref_window_end.strftime('%Y-%m-%dT%H:%M:%SZ')}",
        "reason": "ACTIVE (Continuous H24 throughout bulletin validity period).",
    }


def compute_spatial_metrics(geom: dict, route_line: LineString, trajectory: list[dict]) -> dict:
    """
    Computes lateral distance (in NM) from the 2D flight trajectory LineString
    and checks vertical overlap against the nearest route segment's altitude band.
    """
    gtype = geom["type"]
    shape = None
    if gtype in ("POINT", "AIRPORT_FACILITY"):
        c = geom["coordinates"]
        shape = Point(c["lon"], c["lat"])
    elif gtype == "CIRCLE":
        c = geom["center"]
        # Convert radius in NM to approximate degrees (~1 deg = 60 NM)
        r_deg = geom["radius_nm"] / 60.0
        shape = Point(c["lon"], c["lat"]).buffer(r_deg)
    elif gtype == "LINE_CORRIDOR":
        pts = [(p["lon"], p["lat"]) for p in geom["centerline_coordinates"]]
        r_deg = (geom["half_width_m"] / 1852.0) / 60.0
        shape = LineString(pts).buffer(r_deg) if len(pts) >= 2 else Point(pts[0]).buffer(r_deg)
    elif gtype in ("POLYGON", "POLYGON_WITH_ARC"):
        v_key = "interpolated_polygon_vertices" if "interpolated_polygon_vertices" in geom else "vertices"
        pts = [(p["lon"], p["lat"]) for p in geom[v_key]]
        if len(pts) >= 3:
            shape = Polygon(pts)
        elif pts:
            shape = LineString(pts)

    if shape is None:
        return {
            "min_lateral_distance_nm": None,
            "intersects_lateral_corridor_20nm": True,
            "nearest_waypoint_ident": None,
            "route_altitude_at_cpa_ft": None,
            "vertical_overlap": True,
        }

    # Approximate degree-to-NM conversion at mean latitude ~34.8N (cos(34.8 deg) ~ 0.821)
    # To be accurate, project coordinates by scaling longitude by cos(34.8 deg) * 60 NM/deg and latitude by 60 NM/deg
    cos_lat = math.cos(math.radians(34.8))

    def to_nm_xy(lon: float, lat: float) -> tuple[float, float]:
        return (lon * 60.0 * cos_lat, lat * 60.0)

    route_nm = LineString([to_nm_xy(wp["lon"], wp["lat"]) for wp in trajectory])

    if gtype in ("POINT", "AIRPORT_FACILITY"):
        c = geom["coordinates"]
        shape_nm = Point(to_nm_xy(c["lon"], c["lat"]))
    elif gtype == "CIRCLE":
        c = geom["center"]
        shape_nm = Point(to_nm_xy(c["lon"], c["lat"])).buffer(geom["radius_nm"])
    elif gtype == "LINE_CORRIDOR":
        pts_nm = [to_nm_xy(p["lon"], p["lat"]) for p in geom["centerline_coordinates"]]
        half_nm = geom["half_width_m"] / 1852.0
        shape_nm = LineString(pts_nm).buffer(half_nm) if len(pts_nm) >= 2 else Point(pts_nm[0]).buffer(half_nm)
    else:
        v_key = "interpolated_polygon_vertices" if "interpolated_polygon_vertices" in geom else "vertices"
        pts_nm = [to_nm_xy(p["lon"], p["lat"]) for p in geom[v_key]]
        shape_nm = Polygon(pts_nm) if len(pts_nm) >= 3 else LineString(pts_nm)

    dist_nm = round(float(route_nm.distance(shape_nm)), 2)
    centroid_nm = shape_nm.centroid

    # Find nearest waypoint for CPA altitude comparison
    best_wp = min(
        trajectory,
        key=lambda wp: math.hypot(
            wp["lon"] * 60.0 * cos_lat - centroid_nm.x,
            wp["lat"] * 60.0 - centroid_nm.y,
        ),
    )
    cpa_alt_ft = best_wp["altitude_ft"]
    low_ft = geom.get("lower_limit_ft", 0)
    up_ft = geom.get("upper_limit_ft", 99900)
    vert_overlap = (low_ft - 2000) <= cpa_alt_ft <= (up_ft + 2000)

    return {
        "min_lateral_distance_nm": dist_nm,
        "intersects_lateral_corridor_20nm": dist_nm <= 20.0,
        "nearest_waypoint_ident": best_wp["ident"],
        "route_altitude_at_cpa_ft": cpa_alt_ft,
        "vertical_overlap": vert_overlap,
    }


def build_golden_test_cases(
    all_notams: list[dict],
    trajectory: list[dict],
) -> list[dict]:
    """
    Constructs 45 curated Golden Test Cases covering Cases A, B, C, D, E, F and representative
    airport/FIR/route NOTAMs from the NH 990 OFP.
    """
    notam_by_id: dict[str, dict] = {}
    for n in all_notams:
        # Keep first occurrence or specific lookup
        if n["notam_id"] not in notam_by_id:
            notam_by_id[n["notam_id"]] = n

    route_line = LineString([(wp["lon"], wp["lat"]) for wp in trajectory])

    # Operational windows for NH 990:
    # - RJBB Departure window: 2026-09-20 22:30Z to 23:30Z (covers STD 22:50Z and OFF 23:10Z)
    # - RJTT Arrival window: 2026-09-20 23:45Z to 2026-09-21 00:45Z (covers ON 00:07Z and STA 00:15Z)
    # - RJSN Alternate window: 2026-09-21 00:00Z to 2026-09-21 01:30Z
    # - Active Flight En-route window: 2026-09-20 22:50Z to 2026-09-21 00:30Z
    win_dep = (
        datetime(2026, 9, 20, 22, 30, tzinfo=timezone.utc),
        datetime(2026, 9, 20, 23, 30, tzinfo=timezone.utc),
    )
    win_arr = (
        datetime(2026, 9, 20, 23, 45, tzinfo=timezone.utc),
        datetime(2026, 9, 21, 0, 45, tzinfo=timezone.utc),
    )
    win_alt = (
        datetime(2026, 9, 21, 0, 0, tzinfo=timezone.utc),
        datetime(2026, 9, 21, 1, 30, tzinfo=timezone.utc),
    )
    win_enroute = (
        datetime(2026, 9, 20, 22, 50, tzinfo=timezone.utc),
        datetime(2026, 9, 21, 0, 30, tzinfo=timezone.utc),
    )

    curated_specs = [
        # === CASE A: Active vs. Inactive Runway Closure by Schedule ===
        (
            "B2478/26",
            "CASE_A_RUNWAY_CLOSURE_SCHEDULE",
            "RUNWAY",
            "WARNING",
            True,
            win_dep,
            "RJBB parallel RWY 06L/24R closed on 20-21 SEP 1400/2330Z. Temporally ACTIVE during 22:50Z departure (planned takeoff is RWY 24L, so 06L/24R is unavailable as backup).",
        ),
        (
            "B2466/26",
            "CASE_A_RUNWAY_CLOSURE_SCHEDULE",
            "RUNWAY",
            "WARNING",
            True,
            win_dep,
            "RJBB RWY 06L/24R closed on 19-21 SEP 1400/2330Z. Temporally ACTIVE during 22:50Z departure.",
        ),
        (
            "B2457/26",
            "CASE_A_RUNWAY_CLOSURE_SCHEDULE",
            "RUNWAY",
            "IRRELEVANT",
            False,
            win_dep,
            "RJBB planned takeoff RWY 06R/24L closed on 18, 22-23, 25, 29-30 SEP 1500/2130Z. Temporally INACTIVE on 20 SEP 2026 -> Filtered out so pilot is not falsely alarmed.",
        ),
        (
            "J1843/26",
            "CASE_A_RUNWAY_CLOSURE_SCHEDULE",
            "RUNWAY",
            "IRRELEVANT",
            False,
            win_arr,
            "RJTT planned landing RWY 16L/34R closed on 03-04, 08, 10-11, 15, 17-18, 22, 24-25, 29 SEP 1530/2130Z. Temporally INACTIVE on 20/21 SEP 2026 -> Filtered out.",
        ),
        (
            "J1778/26",
            "CASE_A_RUNWAY_CLOSURE_SCHEDULE",
            "RUNWAY",
            "IRRELEVANT",
            False,
            win_arr,
            "RJTT RWY 16R/34L closed on 19-21 SEP 1430/2100Z. Ends at 21:00Z on 20 SEP, which is before NH 990 arrival (00:07Z on 21 SEP) -> Temporally INACTIVE at ETA.",
        ),
        (
            "J1781/26",
            "CASE_A_RUNWAY_CLOSURE_SCHEDULE",
            "RUNWAY",
            "IRRELEVANT",
            False,
            win_arr,
            "RJTT RWY 05/23 closed on 02, 05, 09, 12, 16, 19, 23, 26, 30 SEP 1430/2100Z. Temporally INACTIVE on 20/21 SEP.",
        ),
        (
            "J1779/26",
            "CASE_A_RUNWAY_CLOSURE_SCHEDULE",
            "RUNWAY",
            "IRRELEVANT",
            False,
            win_arr,
            "RJTT RWY 04/22 closed on 20-22 SEP 1430/2100Z. Ends at 21:00Z, prior to 00:07Z arrival -> Temporally INACTIVE at ETA.",
        ),
        # === CASE B: Active Runway Lighting Downgrade on Planned Landing Runway ===
        (
            "J1827/26",
            "CASE_B_PLANNED_RUNWAY_LIGHTING_DOWNGRADE",
            "RUNWAY",
            "CRITICAL",
            True,
            win_arr,
            "RJTT planned landing RWY 34R lighting system CAT-2/3 downgraded to CAT-1 and REDL for RWY 16L/34R partly U/S (H24 active). Critical for arrival into RJTT with TEMPO TSRA/BKN005.",
        ),
        (
            "J1828/26",
            "CASE_B_PLANNED_RUNWAY_LIGHTING_DOWNGRADE",
            "RUNWAY",
            "CRITICAL",
            True,
            win_arr,
            "RJTT planned landing RWY 16L/34R Runway Centerline Lights (RCLL) U/S (H24 active). Directly affects night/wet landing on RWY 34R.",
        ),
        (
            "J1623/26",
            "CASE_B_PLANNED_RUNWAY_LIGHTING_DOWNGRADE",
            "RUNWAY",
            "INFO",
            True,
            win_arr,
            "RJTT planned landing RWY 16L/34R grooving partly erased (98m section). Active H24; relevant advisory given WET RUNWAY landing remark.",
        ),
        (
            "J1541/26",
            "CASE_B_PLANNED_RUNWAY_LIGHTING_DOWNGRADE",
            "RUNWAY",
            "INFO",
            True,
            win_arr,
            "RJTT planned landing RWY 16L/34R grooving partly erased (22m section). Active H24.",
        ),
        # === CASE C: Point Obstacle & Radius Circle ===
        (
            "B2130/26",
            "CASE_C_POINT_OBSTACLE_AND_CIRCLE",
            "OBSTACLE",
            "INFO",
            True,
            win_dep,
            "Point obstacle (Chimney at 343243.0N1352552.0E, 374FT AMSL in Sakai-shi, ~11.6 NM NE of RJBB) with OBST LGT U/S. Kept as terminal obstacle info.",
        ),
        (
            "B1672/26",
            "CASE_C_POINT_OBSTACLE_AND_CIRCLE",
            "OBSTACLE",
            "INFO",
            True,
            win_dep,
            "Point obstacle (Chimney at 343251.8N1352556.8E, 325FT AMSL in Sakai-shi) with OBST LGT U/S.",
        ),
        (
            "B1562/26",
            "CASE_C_POINT_OBSTACLE_AND_CIRCLE",
            "OBSTACLE",
            "INFO",
            True,
            win_dep,
            "Point obstacle (Chimney at 343254.0N1352436.0E, 378FT AMSL in Sakai-shi) with OBST LGT U/S.",
        ),
        (
            "J1540/26",
            "CASE_C_POINT_OBSTACLE_AND_CIRCLE",
            "OBSTACLE",
            "WARNING",
            True,
            win_arr,
            "Point obstacle (Building at 353312.7N1394656.8E, 262FT AMSL in Ota-ku, immediately adjacent to RJTT <0.2 NM) with OBST LGT U/S during night arrival.",
        ),
        (
            "J1502/26",
            "CASE_C_POINT_OBSTACLE_AND_CIRCLE",
            "OBSTACLE",
            "WARNING",
            True,
            win_arr,
            "Point obstacle (Chimney at 353140.7N1394614.4E, 204FT AMSL in Kawasaki-shi, ~1.6 NM SSW of RJTT near final approach) with OBST LGT U/S.",
        ),
        (
            "J1784/26",
            "CASE_C_POINT_OBSTACLE_AND_CIRCLE",
            "AIRSPACE_RESTRICTION",
            "IRRELEVANT",
            False,
            win_arr,
            "Circle geometry (Fireworks RADIUS 60M CENTER 353751N1395305E, F) GND G) 821FT AGL in Urayasu-shi). Scheduled 0930/1200Z daily -> Temporally INACTIVE during 00:07Z arrival.",
        ),
        (
            "J1824/26",
            "CASE_C_POINT_OBSTACLE_AND_CIRCLE",
            "DRONE_BALLOON",
            "INFO",
            True,
            win_arr,
            "Circle geometry (Unmanned ACFT RADIUS 97M CENTER 354031N1394612E in Chuo-ku Tokyo, ~5.2 NM N of RJTT, F) SFC G) 617FT AMSL).",
        ),
        (
            "R1526/26",
            "CASE_C_POINT_OBSTACLE_AND_CIRCLE",
            "AIRSPACE_RESTRICTION",
            "IRRELEVANT",
            False,
            win_enroute,
            "Circle geometry (RADIUS 130M CENTER 345929N1382731E in Shizuoka). VALID 21-SEP-26 0230-1200Z -> Starts after NH 990 has already landed (00:15Z).",
        ),
        # === CASE D: Polygon `BOUNDED BY FLW POINTS` ===
        (
            "P4383/26",
            "CASE_D_POLYGON_BOUNDED_BY_POINTS",
            "AIRSPACE_RESTRICTION",
            "INFO",
            False,
            win_enroute,
            "Polygon (Higashifuji firing exercise R-114, 60/81mm mortar, F) SFC G) 13900FT AMSL, active 2200/1300Z). Temporally active, but spatially ~42 NM north of cruise airway Y21 and vertically well below cruise FL350 (35,000 ft vs 13,900 ft).",
        ),
        (
            "P4385/26",
            "CASE_D_POLYGON_BOUNDED_BY_POINTS",
            "AIRSPACE_RESTRICTION",
            "INFO",
            False,
            win_enroute,
            "Polygon (Higashifuji firing exercise R-114, 155mm howitzer, F) SFC G) 13900FT AMSL, active 2200/1300Z). Vertically separated from FL350 cruise and >40 NM laterally from route.",
        ),
        (
            "P4688/26",
            "CASE_D_POLYGON_BOUNDED_BY_POINTS",
            "AIRSPACE_RESTRICTION",
            "IRRELEVANT",
            False,
            win_enroute,
            "Polygon (US Mil Act 'OCTAGON A' south of R116, F) SFC G) UNL, VALID 21-SEP-26 0000-0900Z). Temporally overlaps end of flight, but located offshore ~45+ NM SE of Boso Peninsula outside the 20 NM route corridor.",
        ),
        (
            "P4588/26",
            "CASE_D_POLYGON_BOUNDED_BY_POINTS",
            "AIRSPACE_RESTRICTION",
            "IRRELEVANT",
            False,
            win_enroute,
            "Polygon (Yausubetsu live firing exercise in Hokkaido ~43.3N 144.8E, F) SFC G) 4921FT AMSL). Spatially >550 NM NE of flight route -> Filtered out.",
        ),
        (
            "J1896/26",
            "CASE_D_POLYGON_BOUNDED_BY_POINTS",
            "DRONE_BALLOON",
            "IRRELEVANT",
            False,
            win_arr,
            "Polygon (Unmanned ACFT in Shinjuku-ku Tokyo, F) SFC G) 959FT AMSL, FLT TIME: HJ / daylight only). Flight arrives at 00:07Z (09:07L morning), ~9 NM NW of RJTT away from 34R approach path over Tokyo Bay.",
        ),
        (
            "J1901/26",
            "CASE_D_POLYGON_BOUNDED_BY_POINTS",
            "DRONE_BALLOON",
            "IRRELEVANT",
            False,
            win_arr,
            "Polygon (Unmanned ACFT in Suginami-ku Tokyo, F) SFC G) 968FT AMSL, 2300/1200Z). Located ~11 NM NW of RJTT, well clear of Tokyo Bay approach corridor to RWY 34R.",
        ),
        (
            "U2858/26",
            "CASE_D_POLYGON_BOUNDED_BY_POINTS",
            "DRONE_BALLOON",
            "IRRELEVANT",
            False,
            win_enroute,
            "Polygon (Unmanned ACFT in Kitaazumi-gun Nagano, 36.85N 137.99E, F) SFC G) 5742FT AMSL, VALID 21-SEP 0030Z). Both temporally after landing and >140 NM north of route.",
        ),
        (
            "K2260/26",
            "CASE_D_POLYGON_BOUNDED_BY_POINTS",
            "DRONE_BALLOON",
            "IRRELEVANT",
            False,
            win_alt,
            "Polygon (Unmanned ACFT near alternate RJSN Niigata, F) SFC G) 493FT AMSL, active 2025/2200Z). Ends at 22:00Z, inactive during alternate arrival window (>00:30Z).",
        ),
        # === CASE E: Line Corridor `EITHER SIDE OF A LINE` ===
        (
            "J1864/26",
            "CASE_E_LINE_CORRIDOR",
            "DRONE_BALLOON",
            "IRRELEVANT",
            False,
            win_arr,
            "Line Corridor ('70M EITHER SIDE OF A LINE ...' BVLOS Unmanned ACFT in Yokohama, F) SFC G) 489FT AMSL). Scheduled on '13 OCT 25 NOV 15 0100/0700' -> Temporally INACTIVE in September 2026.",
        ),
        # === CASE F: Polygon with Arc `MINOR ARC WITH A RADIUS OF` ===
        (
            "P4551/26",
            "CASE_F_POLYGON_WITH_MINOR_ARC",
            "AIRSPACE_RESTRICTION",
            "IRRELEVANT",
            False,
            win_enroute,
            "Polygon with Minor Arc (US Mil Act 'EAGLE-CENTER' in Okinawa ~25.5N 129.0E, 50NM arc from 261230N1273834E, F) SFC G) FL600). Spatially >600 NM SW of KIX-HND trajectory -> Filtered out.",
        ),
        (
            "P4552/26",
            "CASE_D_POLYGON_BOUNDED_BY_POINTS",
            "AIRSPACE_RESTRICTION",
            "IRRELEVANT",
            False,
            win_enroute,
            "Polygon (US Mil Act 'EAGLE-EAST' in Okinawa ~25.5N 130.5E, F) SFC G) FL600). Spatially >600 NM SW of KIX-HND trajectory -> Filtered out.",
        ),
        # === ADDITIONAL GOLDEN CASES: Taxiways, ILS, Flow Control, Route CDRs ===
        (
            "B2479/26",
            "TAXIWAY_CLOSURE_ACTIVE_VS_INACTIVE",
            "TAXIWAY",
            "WARNING",
            True,
            win_dep,
            "RJBB TWY B1..B14, Y, J3, J4, W6, W8 CLSD on 20-21 SEP 1400/2330Z. Temporally ACTIVE during 22:50Z pushback/taxi at RJBB.",
        ),
        (
            "B2475/26",
            "TAXIWAY_CLOSURE_ACTIVE_VS_INACTIVE",
            "TAXIWAY",
            "IRRELEVANT",
            False,
            win_dep,
            "RJBB TWY J4 CLSD on 20-21 SEP 1400/2200Z. Ends at 22:00Z, before 22:50Z STD -> Temporally INACTIVE.",
        ),
        (
            "B2458/26",
            "TAXIWAY_CLOSURE_ACTIVE_VS_INACTIVE",
            "TAXIWAY",
            "IRRELEVANT",
            False,
            win_dep,
            "RJBB TWY A1..A14, P, E1..E8 adjacent to RWY 06R/24L CLSD on 18, 22-23, 25, 29-30 SEP 1500/2130Z. Temporally INACTIVE on 20 SEP.",
        ),
        (
            "B2043/26",
            "AIRPORT_SAFETY_SYSTEM",
            "RUNWAY",
            "WARNING",
            True,
            win_dep,
            "RJBB Runway Incursion Warning operation suspended due to maintenance (H24 active).",
        ),
        (
            "E5207/26",
            "TAXIWAY_CLOSURE_ACTIVE_VS_INACTIVE",
            "TAXIWAY",
            "WARNING",
            True,
            win_arr,
            "RJTT TWY G (BTN E AND R) CLSD due to repair (H24 active).",
        ),
        (
            "E5050/26",
            "TAXIWAY_CLOSURE_ACTIVE_VS_INACTIVE",
            "TAXIWAY",
            "IRRELEVANT",
            False,
            win_arr,
            "RJTT TWY A3..L14 CLSD on 19-21 SEP 1430/2100Z. Ends at 21:00Z before 00:07Z arrival -> Temporally INACTIVE.",
        ),
        (
            "J1847/26",
            "APPROACH_ILS_SCHEDULE",
            "APPROACH_ILS",
            "IRRELEVANT",
            False,
            win_arr,
            "RJTT ILS-LOC, GP, DME, IM for planned landing RWY 34R U/S on 01, 03-04, 08, 10-11, 15, 17-18, 22, 24-25, 29 SEP. Temporally INACTIVE on 20/21 SEP -> ILS 34R IS AVAILABLE for NH 990!",
        ),
        (
            "J1747/26",
            "APPROACH_ILS_SCHEDULE",
            "APPROACH_ILS",
            "IRRELEVANT",
            False,
            win_arr,
            "RJTT ILS-LOC, GP, DME for RWY 34L U/S on 19-21 SEP 1430/2100Z. Ends at 21:00Z prior to 00:07Z arrival -> Temporally INACTIVE.",
        ),
        (
            "K2200/26",
            "ALTERNATE_AIRPORT_FACILITY",
            "TAXIWAY",
            "WARNING",
            True,
            win_alt,
            "RJSN (Alternate) TWY A1 CLSD due to construction (H24 active).",
        ),
        (
            "K2198/26",
            "ALTERNATE_AIRPORT_FACILITY",
            "RUNWAY",
            "WARNING",
            True,
            win_alt,
            "RJSN (Alternate) RCLL for planned RWY 10/28 U/S and RTZL for RWY 28 U/S.",
        ),
        (
            "X5910/26",
            "ATFM_FLOW_CONTROL",
            "FLOW_CONTROL",
            "WARNING",
            True,
            win_enroute,
            "RJJJ Flow Control for TOKYO APCH CTA: Expected Departure Clearance Time (EDCT) issued to aircraft bound for RJTT, VALID 20-SEP 2120Z to 21-SEP 0200Z -> Directly impacts NH 990!",
        ),
        (
            "Z1703/26",
            "ATFM_FLOW_CONTROL",
            "FLOW_CONTROL",
            "IRRELEVANT",
            False,
            win_enroute,
            "RJJJ Flow Control on RTE Y51 for flights to RJAA from RKSI -> Irrelevant to RJBB-RJTT flight.",
        ),
        (
            "P4712/26",
            "FIR_WARNING_ADVISORY",
            "AIRSPACE_RESTRICTION",
            "INFO",
            True,
            win_enroute,
            "Fukuoka FIR general warning regarding object potentially ballistic missile from North Korea (F) SFC G) UNL).",
        ),
        (
            "Q2240/26",
            "ROUTE_CDR_AVAILABILITY",
            "FLOW_CONTROL",
            "IRRELEVANT",
            False,
            win_enroute,
            "Conditional Routes (CDR L512, Z13, Z14, etc.) established; NH 990 uses Y43 and Y21, so unaffected.",
        ),
        (
            "SB007/14",
            "COMPANY_CREW_ALERT",
            "FLOW_CONTROL",
            "INFO",
            True,
            win_enroute,
            "SimBrief Crew Alert explaining AUTO Cost Index calculation logic.",
        ),
    ]

    golden_cases = []
    for idx, (
        nid,
        case_group,
        category,
        expected_threat,
        expected_keep,
        ref_win,
        explanation,
    ) in enumerate(curated_specs, start=1):
        raw_notam = notam_by_id[nid]
        geom, low_ft, up_ft = parse_notam_geometry_and_limits(raw_notam)
        temp_eval = evaluate_temporal_schedule(raw_notam, ref_win[0], ref_win[1])
        spat_eval = compute_spatial_metrics(geom, route_line, trajectory)

        golden_cases.append(
            {
                "case_index": idx,
                "notam_id": nid,
                "benchmark_case_group": case_group,
                "source_section": raw_notam["major_section"],
                "source_sub_section": raw_notam["sub_section"],
                "location_icao": raw_notam["location_icao"],
                "pdf_page": raw_notam["page"],
                "raw_text": raw_notam["raw_text"],
                "expected_category": category,
                "expected_threat_level": expected_threat,
                "expected_keep_in_briefing": expected_keep,
                "expected_geometry_3d": geom,
                "expected_temporal_evaluation": temp_eval,
                "expected_spatial_evaluation": spat_eval,
                "ground_truth_rationale": explanation,
            }
        )

    return golden_cases


def main() -> None:
    FIXTURES_DIR.mkdir(parents=True, exist_ok=True)
    doc = pymupdf.open(str(PDF_PATH))

    flight_metadata = extract_flight_metadata(doc)
    trajectory_4d = extract_4d_trajectory(doc)
    weather_briefing = extract_weather_briefing(doc)
    all_raw_notams, grouped_notams = extract_all_raw_notams(doc)
    golden_test_cases = build_golden_test_cases(all_raw_notams, trajectory_4d)
    doc.close()

    benchmark_payload = {
        "benchmark_metadata": {
            "title": "SimBrief LIDO OFP Golden Benchmark Dataset - Flight NH 990 (RJBB to RJTT)",
            "source_pdf": "RJBBRJTT_PDF_1789941272.99891715.pdf",
            "total_pdf_pages": 102,
            "extracted_waypoints_count": len(trajectory_4d),
            "extracted_raw_notams_count": len(all_raw_notams),
            "curated_golden_test_cases_count": len(golden_test_cases),
            "section_counts": {k: len(v) for k, v in grouped_notams.items()},
        },
        "flight_metadata": flight_metadata,
        "trajectory_4d": trajectory_4d,
        "weather_briefing": weather_briefing,
        "golden_test_cases": golden_test_cases,
        "raw_notams_by_section": grouped_notams,
        "all_raw_notams": all_raw_notams,
    }

    out_path = FIXTURES_DIR / "nh990_kix_hnd_benchmark.json"
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(benchmark_payload, f, indent=2, ensure_ascii=False)

    print(f"[OK] Saved {out_path}")
    print(f"     Waypoints: {len(trajectory_4d)}")
    print(f"     Total Raw NOTAMs: {len(all_raw_notams)}")
    print(f"     Golden Test Cases: {len(golden_test_cases)}")


if __name__ == "__main__":
    main()
