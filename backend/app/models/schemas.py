"""Pydantic v2 Data Contracts for the 3D Flight Route & Smart NOTAM Filtering System."""

from datetime import datetime
from typing import Any, Literal, Optional
from pydantic import BaseModel, Field


class Waypoint3D(BaseModel):
    sequence: int = Field(..., description="1-based sequence index along route")
    ident: str = Field(..., description="Waypoint or airport identifier, e.g. 'RJBB', 'LELUS', 'TOC', 'RJTT'")
    name: str = Field(..., description="Full facility or fix name")
    airway_or_procedure: str = Field(..., description="SID, Airway, DCT, or STAR")
    phase: Literal["DEPARTURE", "CLIMB", "CRUISE", "DESCENT_APPROACH", "ARRIVAL"]
    raw_lat: Optional[str] = None
    raw_lon: Optional[str] = None
    lat: float = Field(..., ge=-90.0, le=90.0)
    lon: float = Field(..., ge=-180.0, le=180.0)
    flight_level: int = Field(..., ge=0)
    altitude_ft: int = Field(..., ge=0)
    mora_ft: int = Field(..., ge=0)
    leg_eet_minutes: int = Field(..., ge=0)
    cumulative_ttlt_minutes: int = Field(..., ge=0)
    eto_utc: datetime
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
    flight_number_iata: str
    flight_number_icao: str
    date: str
    aircraft_type: str
    tail_registration: str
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
    safety_buffer_nm: Optional[float] = None
    half_width_m: Optional[float] = None
    centerline_coordinates: Optional[list[Coordinate2D]] = None
    vertices: Optional[list[Coordinate2D]] = None
    arc_definition: Optional[ArcDefinition] = None
    interpolated_polygon_vertices: Optional[list[Coordinate2D]] = None
    airport_icao: Optional[str] = None
    affected_runway: Optional[str] = None
    affected_taxiway: Optional[str] = None
    lower_limit_ft: int = Field(0, description="Lower vertical limit in feet AMSL (GND/SFC = 0)")
    upper_limit_ft: int = Field(99999, description="Upper vertical limit in feet AMSL (UNL = 99999)")
    lower_ft_amsl: int = Field(0, description="Standardized lower limit in feet AMSL")
    upper_ft_amsl: int = Field(99999, description="Standardized upper limit in feet AMSL")
    geojson: Optional[dict[str, Any]] = Field(None, description="2D/3D GeoJSON representation for CesiumJS/Deck.gl")


class ActiveTimeInterval(BaseModel):
    start_utc: str
    end_utc: str


class FilterResult(BaseModel):
    keep_in_briefing: bool
    is_relevant: bool = True
    threat_level: Literal["CRITICAL", "WARNING", "INFO", "IRRELEVANT"]
    filter_reason: Literal[
        "RELEVANT_ACTIVE_THREAT",
        "TEMPORALLY_INACTIVE",
        "OUTSIDE_LATERAL_CORRIDOR",
        "BELOW_VERTICAL_CORRIDOR",
        "ABOVE_VERTICAL_CORRIDOR",
        "UNUSED_ROUTE_OR_FLOW_SECTOR",
    ] = "RELEVANT_ACTIVE_THREAT"
    is_temporally_active: bool
    temporal_reason: str
    active_intervals_utc: list[ActiveTimeInterval] = Field(default_factory=list)
    min_lateral_distance_nm: Optional[float] = None
    intersects_lateral_corridor: bool
    nearest_waypoint_ident: Optional[str] = None
    route_altitude_at_cpa_ft: Optional[int] = None
    vertical_overlap: bool
    filter_decision_summary: str


class ParsedNotam(BaseModel):
    notam_id: str
    valid_header: Optional[str] = None
    major_section: str
    sub_section: str
    location_icao: str
    pdf_page: int = 1
    raw_text: str
    plain_english_translation: str
    operational_impact_summary: str = ""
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
    filter_result: Optional[FilterResult] = None


class CustomNotamAnalyzeRequest(BaseModel):
    raw_notam_text: str = Field(..., description="One or more raw NOTAM blocks or LIDO NOTAM text")
    location_icao: str = Field("RJTT", description="Default airport or FIR ICAO if not embedded")
    reference_time_utc: str = Field("2026-09-21T00:07:00Z", description="Reference UTC timestamp for schedule evaluation")
    tail_registration: str = Field("N321SB", description="Aircraft tail registration for turnaround simulation")
    scheduled_turnaround_minutes: int = Field(55, description="Scheduled ground turnaround buffer in minutes")
