"""
Phase 2 & Phase 3 Comprehensive TDD Test Suite (`backend/tests/test_4d_filtering.py`)
Validates:
  1. Airport & Runway GIS Database (`RJBB`, `RJTT`, `RJSN`, `KSFO` with exact thresholds & polygons)
  2. All 45 Golden Test Cases (Cases A, B, C, D, E, F + Taxiway/ILS/Flow Control/CDR/Company)
  3. 4D Collision Filtering across all 467 NOTAMs confirming ~85% to 93% noise reduction
  4. UTC Midnight Rollover & Altitude Normalization (`SFC/GND = 0`, `UNL = 99999`)
  5. Weather Hazard GeoJSON (TC Dujuan & Mt. Sakurajima) + Turnaround Buffer Simulator (`N321SB`)
  6. FastAPI Endpoints (`/api/health`, `/api/benchmark/nh990`, `/api/demos/sfo-2017`, `/api/analyze/pdf`, `/api/analyze/notam-text`)
"""

import json
from datetime import datetime, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.app.main import app
from backend.app.models.schemas import Waypoint3D
from backend.app.services.flight_analyzer import FlightWeatherAndTurnaroundAnalyzer
from backend.app.services.notam_parser import NotamParser, normalize_altitude_ft_amsl
from backend.app.services.spatial_filter import SpatialTemporalFilterEngine

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
BENCHMARK_PATH = ROOT_DIR / "data" / "test_fixtures" / "nh990_kix_hnd_benchmark.json"
AIRPORT_GIS_PATH = ROOT_DIR / "data" / "knowledge_base" / "airport_runways_gis.json"
PDF_PATH = ROOT_DIR / "RJBBRJTT_PDF_1789941272.99891715.pdf"


@pytest.fixture(scope="module")
def benchmark_data() -> dict:
    with open(BENCHMARK_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


@pytest.fixture(scope="module")
def airport_gis_data() -> dict:
    with open(AIRPORT_GIS_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


@pytest.fixture(scope="module")
def filter_engine() -> SpatialTemporalFilterEngine:
    return SpatialTemporalFilterEngine()


@pytest.fixture(scope="module")
def full_filtering_results(
    benchmark_data: dict,
    filter_engine: SpatialTemporalFilterEngine,
) -> dict:
    waypoints = [Waypoint3D(**w) for w in benchmark_data["trajectory_4d"]]
    return filter_engine.filter_all_notams(benchmark_data["all_raw_notams"], waypoints)


def test_airport_runways_gis_database(airport_gis_data: dict) -> None:
    """Task 1: Verify RJBB, RJTT, RJSN, and KSFO runway thresholds and GeoJSON polygons."""
    airports = airport_gis_data["airports"]
    for icao in ("RJBB", "RJTT", "RJSN", "KSFO"):
        assert icao in airports, f"Missing {icao} in airport_runways_gis.json"
        assert "arp" in airports[icao]
        assert "runways" in airports[icao]

    assert "06R/24L" in airports["RJBB"]["runways"]
    assert "06L/24R" in airports["RJBB"]["runways"]
    for rwy in ("16L/34R", "16R/34L", "04/22", "05/23"):
        assert rwy in airports["RJTT"]["runways"]
    assert "10/28" in airports["RJSN"]["runways"]
    assert "10R/28L" in airports["KSFO"]["runways"]
    assert "10L/28R" in airports["KSFO"]["runways"]
    assert "C" in airports["KSFO"]["taxiway_zones"]


def test_altitude_normalization_and_utc_midnight_rollover() -> None:
    """Critical Edge Cases 2 & 3: Altitude normalization and cross-midnight UTC schedule evaluation."""
    assert normalize_altitude_ft_amsl("SFC", 0) == 0
    assert normalize_altitude_ft_amsl("GND", 0) == 0
    assert normalize_altitude_ft_amsl("UNL", 99999) == 99999
    assert normalize_altitude_ft_amsl("FL600", 0) == 60000
    assert normalize_altitude_ft_amsl("13900FT AMSL", 0) == 13900
    assert normalize_altitude_ft_amsl("821FT AGL", 0, terrain_elev_ft=35) == 856

    parser = NotamParser()
    # Cross-midnight schedule 2200/1300 evaluated at 00:07Z on Sep 21
    arr_start = datetime(2026, 9, 20, 23, 45, tzinfo=timezone.utc)
    arr_end = datetime(2026, 9, 21, 0, 45, tzinfo=timezone.utc)
    res_cross = parser.evaluate_temporal_schedule("2200/1300\nFRNG EXER", None, arr_start, arr_end)
    assert res_cross["is_active"] is True

    # Schedule 20-21 24 26-28 1400/2330 evaluated at 22:50Z on Sep 20
    dep_start = datetime(2026, 9, 20, 22, 30, tzinfo=timezone.utc)
    dep_end = datetime(2026, 9, 20, 23, 30, tzinfo=timezone.utc)
    res_b2478 = parser.evaluate_temporal_schedule(
        "20-21 24 26-28 1400/2330\nRWY 06L/24R CLSD DUE TO MAINT",
        None,
        dep_start,
        dep_end,
    )
    assert res_b2478["is_active"] is True

    # Inactive schedule 18 22-23 25 29-30 1500/2130 evaluated on Sep 20
    res_b2457 = parser.evaluate_temporal_schedule(
        "18 22-23 25 29-30 1500/2130\nRWY 06R/24L CLSD DUE TO MAINT",
        None,
        dep_start,
        dep_end,
    )
    assert res_b2457["is_active"] is False


def test_overall_noise_filtering_rate(full_filtering_results: dict) -> None:
    """Task 3: Confirm ~85% to 93.5% noise reduction across all 467 NOTAMs."""
    stats = full_filtering_results["statistics"]
    assert stats["total_raw_notams"] == 467
    reduction_pct = stats["noise_reduction_percentage"]
    assert 85.0 <= reduction_pct <= 94.0, f"Expected 85-94% reduction, got {reduction_pct}%"
    assert stats["threat_level_counts"]["CRITICAL"] >= 2
    assert stats["threat_level_counts"]["WARNING"] >= 15


def test_all_45_golden_test_cases(
    benchmark_data: dict,
    full_filtering_results: dict,
) -> None:
    """Task 5: Validate all 45 Curated Golden Test Cases (Cases A through F + Airport/FIR/Route)."""
    evaluated_by_id = {n["notam_id"]: n for n in full_filtering_results["all_evaluated_notams"]}
    golden_cases = benchmark_data["golden_test_cases"]
    assert len(golden_cases) == 45

    for gc in golden_cases:
        nid = gc["notam_id"]
        assert nid in evaluated_by_id, f"Golden NOTAM {nid} missing from evaluated output"
        ev = evaluated_by_id[nid]
        fr = ev["filter_result"]

        assert fr["keep_in_briefing"] == gc["expected_keep_in_briefing"], (
            f"NOTAM {nid} keep_in_briefing mismatch: expected {gc['expected_keep_in_briefing']}, "
            f"got {fr['keep_in_briefing']} ({fr['filter_decision_summary']})"
        )
        assert fr["threat_level"] == gc["expected_threat_level"], (
            f"NOTAM {nid} threat_level mismatch: expected {gc['expected_threat_level']}, "
            f"got {fr['threat_level']}"
        )
        assert ev["geometry_3d"]["type"] == gc["expected_geometry_3d"]["type"], (
            f"NOTAM {nid} geometry type mismatch: expected {gc['expected_geometry_3d']['type']}, "
            f"got {ev['geometry_3d']['type']}"
        )


def test_human_readable_translator(full_filtering_results: dict) -> None:
    """Task 2B: Verify plain-English translation and operational impact summary."""
    evaluated_by_id = {n["notam_id"]: n for n in full_filtering_results["all_evaluated_notams"]}

    b2478 = evaluated_by_id["B2478/26"]
    assert "Runway 06L/24R is closed due to maintenance." in b2478["plain_english_translation"]

    j1827 = evaluated_by_id["J1827/26"]
    assert "downgraded from CAT II/III to CAT I" in j1827["plain_english_translation"]
    assert "CRITICAL APPROACH DOWNGRADE" in j1827["operational_impact_summary"]


def test_weather_and_turnaround_analyzer(
    benchmark_data: dict,
    full_filtering_results: dict,
) -> None:
    """Task 4: Verify Weather Hazard GeoJSON (TC Dujuan & Sakurajima) and N321SB Turnaround Simulator."""
    analyzer = FlightWeatherAndTurnaroundAnalyzer()
    wx_res = analyzer.analyze_weather_hazards(
        benchmark_data["weather_briefing"],
        full_filtering_results["kept_notams"],
    )
    features = wx_res["hazards_geojson"]["features"]
    hazard_ids = {f["properties"]["hazard_id"] for f in features}
    assert "SIGMET_D04_OBS" in hazard_ids
    assert "SIGMET_D04_FCST" in hazard_ids
    assert "SIGMET_P04_VA" in hazard_ids
    assert len(wx_res["compound_risk_alerts"]) >= 3

    turn_res = analyzer.simulate_turnaround_buffer(tail_registration="N321SB", scheduled_turnaround_minutes=55)
    assert turn_res["tail_registration"] == "N321SB"
    assert turn_res["total_expected_inbound_delay_minutes"] == 36
    assert turn_res["projected_outbound_delay_minutes"] == 26
    assert turn_res["risk_level"] == "HIGH_DELAY_PROPAGATION_RISK"


def test_fastapi_endpoints() -> None:
    """Task 5: Verify all FastAPI endpoints return HTTP 200 and valid payloads."""
    client = TestClient(app)

    # 1. GET /api/health
    r_health = client.get("/api/health")
    assert r_health.status_code == 200
    assert r_health.json()["status"] == "ok"

    # 2. GET /api/benchmark/nh990
    r_bench = client.get("/api/benchmark/nh990")
    assert r_bench.status_code == 200
    b_data = r_bench.json()
    assert b_data["filtering_statistics"]["total_raw_notams"] == 467
    assert 85.0 <= b_data["filtering_statistics"]["noise_reduction_percentage"] <= 94.0
    assert len(b_data["corridor_geojson_3d"]["features"]) == 22

    # 3. GET /api/demos/sfo-2017
    r_sfo = client.get("/api/demos/sfo-2017")
    assert r_sfo.status_code == 200
    sfo_data = r_sfo.json()
    assert sfo_data["scenario_id"] == "SFO_AC759_2017_07_07"
    assert sfo_data["critical_notam"]["filter_result"]["threat_level"] == "CRITICAL"

    # 4. POST /api/analyze/notam-text
    r_custom = client.post(
        "/api/analyze/notam-text",
        json={
            "raw_notam_text": "B2478/26\n20-21 24 26-28 1400/2330\nRWY 06L/24R CLSD DUE TO MAINT",
            "location_icao": "RJBB",
            "reference_time_utc": "2026-09-20T22:50:00Z",
            "tail_registration": "N321SB",
            "scheduled_turnaround_minutes": 55,
        },
    )
    assert r_custom.status_code == 200
    c_data = r_custom.json()
    assert c_data["parsed_count"] == 1
    assert "Runway 06L/24R is closed due to maintenance." in c_data["parsed_notams"][0]["plain_english_translation"]

    # 5. POST /api/analyze/pdf
    with open(PDF_PATH, "rb") as f:
        r_pdf = client.post(
            "/api/analyze/pdf",
            files={"file": ("RJBBRJTT_PDF_1789941272.99891715.pdf", f, "application/pdf")},
        )
    assert r_pdf.status_code == 200
    assert r_pdf.json()["upload_info"]["parsed_pages"] == 102
