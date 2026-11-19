#!/usr/bin/env python3
"""
Phase 2 - Task 1: Build Airport & Runway GIS Database
Generates `data/knowledge_base/airport_runways_gis.json` with exact threshold coordinates,
headings, dimensions, and 2D/3D GeoJSON polygon geometries for:
  - RJBB (Kansai Intl): 06L/24R, 06R/24L + key taxiways
  - RJTT (Tokyo Haneda Intl): 16L/34R, 16R/34L, 04/22, 05/23 + key taxiways
  - RJSN (Niigata): 10/28 + key taxiways
  - KSFO (San Francisco Intl): 28L/10R, 28R/10L + Taxiway C (for the 2017 Air Canada AC759 demo)
"""

import json
import math
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
KB_DIR = ROOT_DIR / "data" / "knowledge_base"


def compute_runway_polygon(
    lat1: float,
    lon1: float,
    lat2: float,
    lon2: float,
    width_m: float,
    elev_ft: float,
) -> dict:
    """
    Computes a 4-corner closed GeoJSON Polygon (plus 3D elevation metadata) around the
    centerline segment from threshold 1 (lat1, lon1) to threshold 2 (lat2, lon2).
    """
    mean_lat_rad = math.radians((lat1 + lat2) / 2.0)
    cos_lat = math.cos(mean_lat_rad)

    # Vector from threshold 1 to threshold 2 in meters
    dx_m = (lon2 - lon1) * 111320.0 * cos_lat
    dy_m = (lat2 - lat1) * 110540.0
    length_m = math.hypot(dx_m, dy_m)
    if length_m == 0:
        length_m = 1.0

    # Unit perpendicular vector (-dy, dx)
    nx = -dy_m / length_m
    ny = dx_m / length_m

    half_w = width_m / 2.0
    dlon = (nx * half_w) / (111320.0 * cos_lat)
    dlat = (ny * half_w) / 110540.0

    # Four corners counter-clockwise: [lon, lat]
    c1 = [round(lon1 + dlon, 6), round(lat1 + dlat, 6)]
    c2 = [round(lon2 + dlon, 6), round(lat2 + dlat, 6)]
    c3 = [round(lon2 - dlon, 6), round(lat2 - dlat, 6)]
    c4 = [round(lon1 - dlon, 6), round(lat1 - dlat, 6)]

    return {
        "type": "Polygon",
        "coordinates": [[c1, c2, c3, c4, c1]],
        "properties": {
            "elevation_ft_amsl": elev_ft,
            "extruded_height_ft_amsl": elev_ft + 15,
        },
    }


def make_runway_entry(
    pair_id: str,
    end1_id: str,
    lat1: float,
    lon1: float,
    hdg1: float,
    ils1: str | None,
    end2_id: str,
    lat2: float,
    lon2: float,
    hdg2: float,
    ils2: str | None,
    length_ft: int,
    width_m: int,
    elev_ft: int,
    surface: str = "ASPH-CONC",
) -> dict:
    poly = compute_runway_polygon(lat1, lon1, lat2, lon2, width_m, elev_ft)
    center_lat = round((lat1 + lat2) / 2.0, 6)
    center_lon = round((lon1 + lon2) / 2.0, 6)
    return {
        "runway_pair_id": pair_id,
        "length_ft": length_ft,
        "length_m": int(round(length_ft * 0.3048)),
        "width_m": width_m,
        "surface": surface,
        "elevation_ft": elev_ft,
        "center": {"lat": center_lat, "lon": center_lon},
        "thresholds": {
            end1_id: {
                "designator": end1_id,
                "lat": lat1,
                "lon": lon1,
                "heading_deg": hdg1,
                "ils_freq_mhz": ils1,
                "elevation_ft": elev_ft,
            },
            end2_id: {
                "designator": end2_id,
                "lat": lat2,
                "lon": lon2,
                "heading_deg": hdg2,
                "ils_freq_mhz": ils2,
                "elevation_ft": elev_ft,
            },
        },
        "geojson_polygon": poly,
        "geojson_centerline": {
            "type": "LineString",
            "coordinates": [[lon1, lat1], [lon2, lat2]],
        },
    }


def build_airport_gis() -> dict:
    airports = {
        "RJBB": {
            "icao": "RJBB",
            "iata": "KIX",
            "name": "KANSAI INTL",
            "city": "Osaka",
            "country": "Japan",
            "fir_icao": "RJJJ",
            "arp": {"lat": 34.434722, "lon": 135.244167, "elevation_ft": 26},
            "transition_altitude_ft": 14000,
            "runways": {
                "06R/24L": make_runway_entry(
                    pair_id="06R/24L",
                    end1_id="06R",
                    lat1=34.415278,
                    lon1=135.232222,
                    hdg1=58.0,
                    ils1="108.10",
                    end2_id="24L",
                    lat2=34.439444,
                    lon2=135.257500,
                    hdg2=238.0,
                    ils2="110.70",
                    length_ft=11483,
                    width_m=60,
                    elev_ft=26,
                ),
                "06L/24R": make_runway_entry(
                    pair_id="06L/24R",
                    end1_id="06L",
                    lat1=34.428333,
                    lon1=135.213056,
                    hdg1=58.0,
                    ils1="108.70",
                    end2_id="24R",
                    lat2=34.455833,
                    lon2=135.241667,
                    hdg2=238.0,
                    ils2="108.50",
                    length_ft=13123,
                    width_m=60,
                    elev_ft=26,
                ),
            },
            "taxiway_zones": {
                "P": {
                    "name": "Parallel Taxiway P (Adjacent to RWY 06R/24L)",
                    "center": {"lat": 34.4265, "lon": 135.2460},
                    "geojson_line": {
                        "type": "LineString",
                        "coordinates": [[135.2335, 34.4142], [135.2588, 34.4384]],
                    },
                },
                "Y": {
                    "name": "Parallel Taxiway Y (Adjacent to RWY 06L/24R)",
                    "center": {"lat": 34.4412, "lon": 135.2282},
                    "geojson_line": {
                        "type": "LineString",
                        "coordinates": [[135.2142, 34.4272], [135.2428, 34.4547]],
                    },
                },
                "J4": {
                    "name": "Cross-Island Taxiway J4",
                    "center": {"lat": 34.4345, "lon": 135.2360},
                    "geojson_line": {
                        "type": "LineString",
                        "coordinates": [[135.2280, 34.4400], [135.2440, 34.4290]],
                    },
                },
            },
        },
        "RJTT": {
            "icao": "RJTT",
            "iata": "HND",
            "name": "TOKYO (HANEDA) INTL",
            "city": "Tokyo",
            "country": "Japan",
            "fir_icao": "RJJJ",
            "arp": {"lat": 35.553333, "lon": 139.781111, "elevation_ft": 35},
            "transition_altitude_ft": 14000,
            "runways": {
                "16L/34R": make_runway_entry(
                    pair_id="16L/34R",
                    end1_id="16L",
                    lat1=35.576111,
                    lon1=139.784444,
                    hdg1=157.0,
                    ils1="111.95",
                    end2_id="34R",
                    lat2=35.549444,
                    lon2=139.803056,
                    hdg2=337.0,
                    ils2="108.90",
                    length_ft=9843,
                    width_m=60,
                    elev_ft=35,
                ),
                "16R/34L": make_runway_entry(
                    pair_id="16R/34L",
                    end1_id="16R",
                    lat1=35.565556,
                    lon1=139.761111,
                    hdg1=157.0,
                    ils1="111.55",
                    end2_id="34L",
                    lat2=35.538889,
                    lon2=139.779722,
                    hdg2=337.0,
                    ils2="111.70",
                    length_ft=9843,
                    width_m=60,
                    elev_ft=35,
                ),
                "04/22": make_runway_entry(
                    pair_id="04/22",
                    end1_id="04",
                    lat1=35.539167,
                    lon1=139.763611,
                    hdg1=42.0,
                    ils1=None,
                    end2_id="22",
                    lat2=35.558611,
                    lon2=139.782500,
                    hdg2=222.0,
                    ils2="108.10",
                    length_ft=8202,
                    width_m=60,
                    elev_ft=35,
                ),
                "05/23": make_runway_entry(
                    pair_id="05/23",
                    end1_id="05",
                    lat1=35.524167,
                    lon1=139.798056,
                    hdg1=50.0,
                    ils1=None,
                    end2_id="23",
                    lat2=35.541667,
                    lon2=139.821389,
                    hdg2=230.0,
                    ils2="110.50",
                    length_ft=8202,
                    width_m=60,
                    elev_ft=35,
                ),
            },
            "taxiway_zones": {
                "C": {
                    "name": "Parallel Taxiway C (West of RWY 16L/34R)",
                    "center": {"lat": 35.5625, "lon": 139.7920},
                    "geojson_line": {
                        "type": "LineString",
                        "coordinates": [[139.7828, 35.5752], [139.8012, 35.5488]],
                    },
                },
                "G": {
                    "name": "Taxiway G (BTN E AND R)",
                    "center": {"lat": 35.5560, "lon": 139.7860},
                    "geojson_line": {
                        "type": "LineString",
                        "coordinates": [[139.7810, 35.5550], [139.7910, 35.5570]],
                    },
                },
            },
        },
        "RJSN": {
            "icao": "RJSN",
            "iata": "KIJ",
            "name": "NIIGATA",
            "city": "Niigata",
            "country": "Japan",
            "fir_icao": "RJJJ",
            "arp": {"lat": 37.955833, "lon": 139.111667, "elevation_ft": 6},
            "transition_altitude_ft": 14000,
            "runways": {
                "10/28": make_runway_entry(
                    pair_id="10/28",
                    end1_id="10",
                    lat1=37.956667,
                    lon1=139.097778,
                    hdg1=99.0,
                    ils1="109.30",
                    end2_id="28",
                    lat2=37.954167,
                    lon2=139.125833,
                    hdg2=279.0,
                    ils2="109.30",
                    length_ft=8202,
                    width_m=45,
                    elev_ft=6,
                ),
            },
            "taxiway_zones": {
                "A1": {
                    "name": "Taxiway A1 (Threshold 10 Connector)",
                    "center": {"lat": 37.9555, "lon": 139.0985},
                    "geojson_line": {
                        "type": "LineString",
                        "coordinates": [[139.0978, 37.9566], [139.0992, 37.9545]],
                    },
                },
            },
        },
        "KSFO": {
            "icao": "KSFO",
            "iata": "SFO",
            "name": "SAN FRANCISCO INTL",
            "city": "San Francisco, CA",
            "country": "United States",
            "fir_icao": "KZOA",
            "arp": {"lat": 37.618806, "lon": -122.375417, "elevation_ft": 13},
            "transition_altitude_ft": 18000,
            "runways": {
                "10R/28L": make_runway_entry(
                    pair_id="10R/28L",
                    end1_id="10R",
                    lat1=37.621392,
                    lon1=-122.393031,
                    hdg1=118.0,
                    ils1="109.55",
                    end2_id="28L",
                    lat2=37.611689,
                    lon2=-122.358331,
                    hdg2=298.0,
                    ils2="109.55",
                    length_ft=11381,
                    width_m=61,
                    elev_ft=13,
                ),
                "10L/28R": make_runway_entry(
                    pair_id="10L/28R",
                    end1_id="10L",
                    lat1=37.628739,
                    lon1=-122.393419,
                    hdg1=118.0,
                    ils1="111.70",
                    end2_id="28R",
                    lat2=37.613525,
                    lon2=-122.357106,
                    hdg2=298.0,
                    ils2="111.70",
                    length_ft=11870,
                    width_m=61,
                    elev_ft=13,
                ),
            },
            "taxiway_zones": {
                "C": {
                    "name": "Parallel Taxiway C (North of RWY 28R, Overflight Incident Location for AC759)",
                    "center": {"lat": 37.6225, "lon": -122.3735},
                    "geojson_polygon": compute_runway_polygon(
                        37.630100,
                        -122.392600,
                        37.614900,
                        -122.356300,
                        30,
                        13,
                    ),
                    "geojson_line": {
                        "type": "LineString",
                        "coordinates": [[-122.392600, 37.630100], [-122.356300, 37.614900]],
                    },
                },
            },
            "historical_case_study": {
                "incident_id": "SFO_AC759_2017_07_07",
                "title": "Air Canada Flight 759 (C-FKCK) Near-Collision on Taxiway C during Runway 28L Closure",
                "date_utc": "2017-07-08T06:56:00Z",
                "flight_number": "AC 759 / ACA759",
                "aircraft": "A320-211 (C-FKCK)",
                "route": "CYYZ (Toronto) -> KSFO (San Francisco)",
                "cleared_runway": "28R",
                "closed_runway": "28L",
                "notam_raw": "!SFO 07/046 SFO RWY 28L CLSD 1707080500-1707081500",
                "notam_summary": (
                    "Runway 28L was closed for night maintenance (05:00Z–15:00Z) with approach & runway lights "
                    "extinguished except a 20.5-ft wide lighted flashing 'X' closure marker. This NOTAM was "
                    "buried on page 8 of a 27-page dispatch briefing package. Expecting two lit parallel runways, "
                    "the crew mistook Runway 28R for 28L and lined up on parallel Taxiway C (where four wide-body "
                    "aircraft were holding for takeoff), descending to 59 ft AGL before initiating a go-around."
                ),
            },
        },
    }

    return {
        "metadata": {
            "title": "Airport & Runway 2D/3D GIS Lookup Database",
            "version": "1.0.0",
            "supported_airports": list(airports.keys()),
            "description": (
                "Provides exact threshold coordinates, headings, dimensions, and GeoJSON Polygon/LineString "
                "geometries for airport-facility NOTAMs (RWY, TWY, ILS) that lack inline coordinates."
            ),
        },
        "airports": airports,
    }


def main() -> None:
    KB_DIR.mkdir(parents=True, exist_ok=True)
    payload = build_airport_gis()
    out_path = KB_DIR / "airport_runways_gis.json"
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2, ensure_ascii=False)
    print(f"[OK] Saved {out_path} ({len(payload['airports'])} airports)")


if __name__ == "__main__":
    main()
