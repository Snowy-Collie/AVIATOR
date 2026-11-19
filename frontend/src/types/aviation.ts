export type ThreatLevel = 'CRITICAL' | 'WARNING' | 'INFO' | 'IRRELEVANT';

export type NotamCategory =
  | 'RUNWAY'
  | 'TAXIWAY'
  | 'APPROACH_ILS'
  | 'AIRSPACE_RESTRICTION'
  | 'OBSTACLE'
  | 'FLOW_CONTROL'
  | 'DRONE_BALLOON';

export interface Coordinate2D {
  lat: number;
  lon: number;
}

export interface Waypoint3D {
  sequence: number;
  ident: string;
  name: string;
  airway_or_procedure: string;
  phase: 'DEPARTURE' | 'CLIMB' | 'CRUISE' | 'DESCENT_APPROACH' | 'ARRIVAL';
  raw_lat?: string;
  raw_lon?: string;
  lat: number;
  lon: number;
  flight_level: number;
  altitude_ft: number;
  mora_ft: number;
  leg_eet_minutes: number;
  cumulative_ttlt_minutes: number;
  eto_utc: string;
  leg_distance_nm: number;
  remaining_distance_nm: number;
  ground_speed_kt: number;
}

export interface Geometry3D {
  type:
    | 'POINT'
    | 'CIRCLE'
    | 'POLYGON'
    | 'POLYGON_WITH_ARC'
    | 'LINE_CORRIDOR'
    | 'AIRPORT_FACILITY'
    | 'FIR_SECTOR_OR_ROUTE';
  coordinates?: Coordinate2D | null;
  center?: Coordinate2D | null;
  radius_m?: number | null;
  radius_nm?: number | null;
  safety_buffer_nm?: number | null;
  half_width_m?: number | null;
  centerline_coordinates?: Coordinate2D[] | null;
  vertices?: Coordinate2D[] | null;
  interpolated_polygon_vertices?: Coordinate2D[] | null;
  airport_icao?: string | null;
  affected_runway?: string | null;
  affected_taxiway?: string | null;
  lower_limit_ft: number;
  upper_limit_ft: number;
  lower_ft_amsl: number;
  upper_ft_amsl: number;
  geojson?: {
    type: string;
    coordinates: any;
    properties?: Record<string, any>;
  } | null;
}

export interface ActiveTimeInterval {
  start_utc: string;
  end_utc: string;
}

export interface FilterResult {
  keep_in_briefing: boolean;
  is_relevant: boolean;
  threat_level: ThreatLevel;
  filter_reason:
    | 'RELEVANT_ACTIVE_THREAT'
    | 'TEMPORALLY_INACTIVE'
    | 'OUTSIDE_LATERAL_CORRIDOR'
    | 'BELOW_VERTICAL_CORRIDOR'
    | 'ABOVE_VERTICAL_CORRIDOR'
    | 'UNUSED_ROUTE_OR_FLOW_SECTOR';
  is_temporally_active: boolean;
  temporal_reason: string;
  active_intervals_utc: ActiveTimeInterval[];
  min_lateral_distance_nm?: number | null;
  intersects_lateral_corridor: boolean;
  nearest_waypoint_ident?: string | null;
  route_altitude_at_cpa_ft?: number | null;
  vertical_overlap: boolean;
  filter_decision_summary: string;
}

export interface ParsedNotam {
  notam_id: string;
  valid_header?: string | null;
  major_section: string;
  sub_section: string;
  location_icao: string;
  pdf_page: number;
  raw_text: string;
  plain_english_translation: string;
  operational_impact_summary: string;
  category: NotamCategory;
  geometry_3d: Geometry3D;
  filter_result: FilterResult;
}

export interface FilteringStatistics {
  total_raw_notams: number;
  kept_relevant_notams: number;
  filtered_noise_notams: number;
  noise_reduction_percentage: number;
  threat_level_counts: Record<ThreatLevel, number>;
  filter_reason_breakdown: Record<string, number>;
}

export interface CompoundRiskAlert {
  alert_id: string;
  airport_icao: string;
  severity: 'CRITICAL' | 'WARNING' | 'INFO';
  title: string;
  weather_triggers: string[];
  notam_triggers: string[];
  operational_recommendation: string;
  is_triggered: boolean;
}

export interface TurnaroundAnalysis {
  tail_registration: string;
  aircraft_type: string;
  scheduled_turnaround_minutes: number;
  minimum_required_turnaround_minutes: number;
  total_expected_inbound_delay_minutes: number;
  effective_ground_time_available_minutes: number;
  net_buffer_margin_minutes: number;
  projected_outbound_delay_minutes: number;
  risk_level: string;
  delay_contributors: Array<{
    factor: string;
    delay_minutes: number;
    source: string;
  }>;
  mitigation_actions: string[];
}

export interface BenchmarkNH990Response {
  flight_metadata: any;
  trajectory_4d: Waypoint3D[];
  filtering_statistics: FilteringStatistics;
  corridor_geojson_3d: any;
  corridor_merged_footprint: any;
  corridor_centerline_3d: any;
  kept_notams: ParsedNotam[];
  filtered_notams: ParsedNotam[];
  golden_test_cases_count: number;
  weather_analysis: {
    hazards_geojson: any;
    compound_risk_alerts: CompoundRiskAlert[];
    airport_weather_summary: Record<string, any>;
  };
  turnaround_analysis: TurnaroundAnalysis;
  airport_runways_gis: Record<string, any>;
}

export interface SFO2017DemoResponse {
  scenario_id: string;
  title: string;
  incident_metadata: {
    incident_id: string;
    title: string;
    date_utc: string;
    flight_number: string;
    aircraft: string;
    route: string;
    cleared_runway: string;
    closed_runway: string;
    notam_raw: string;
    notam_summary: string;
  };
  ksfo_gis: any;
  critical_notam: ParsedNotam;
  trajectories: {
    cleared_runway_28r_path: Array<{
      ident: string;
      lat: number;
      lon: number;
      altitude_ft: number;
      phase: string;
    }>;
    actual_ac759_taxiway_c_path: Array<{
      ident: string;
      lat: number;
      lon: number;
      altitude_ft: number;
      phase: string;
    }>;
  };
  aircraft_on_taxiway_c: Array<{
    callsign: string;
    lat: number;
    lon: number;
    heading_deg: number;
  }>;
  value_proposition: string;
}

export interface CameraViewState {
  longitude: number;
  latitude: number;
  zoom: number;
  pitch: number;
  bearing: number;
  transitionDuration?: number;
}
