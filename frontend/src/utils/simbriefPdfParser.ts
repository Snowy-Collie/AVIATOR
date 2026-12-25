import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  BenchmarkNH990Response,
  CompoundRiskAlert,
  Coordinate2D,
  NotamCategory,
  ParsedNotam,
  ThreatLevel,
  TurnaroundAnalysis,
  Waypoint3D,
} from '../types/aviation';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const MONTHS: Record<string, number> = {
  JAN: 0,
  FEB: 1,
  MAR: 2,
  APR: 3,
  MAY: 4,
  JUN: 5,
  JUL: 6,
  AUG: 7,
  SEP: 8,
  OCT: 9,
  NOV: 10,
  DEC: 11,
};

const EARTH_RADIUS_NM = 3440.065;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function toDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

/** Great-circle Haversine distance in Nautical Miles (accurate at all latitudes including polar routes). */
function haversineNm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_NM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Initial spherical bearing from point 1 to point 2 (radians). */
function initialBearingRad(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const f1 = toRad(lat1);
  const f2 = toRad(lat2);
  const dl = toRad(lon2 - lon1);
  const y = Math.sin(dl) * Math.cos(f2);
  const x = Math.cos(f1) * Math.sin(f2) - Math.sin(f1) * Math.cos(f2) * Math.cos(dl);
  return Math.atan2(y, x);
}

/** Destination point given start (lat, lon), bearing (rad), and distance (NM). */
function destinationPoint(lat: number, lon: number, bearingRad: number, distNm: number): [number, number] {
  const ang = distNm / EARTH_RADIUS_NM;
  const f1 = toRad(lat);
  const l1 = toRad(lon);
  const f2 = Math.asin(
    Math.sin(f1) * Math.cos(ang) + Math.cos(f1) * Math.sin(ang) * Math.cos(bearingRad)
  );
  const l2 =
    l1 +
    Math.atan2(
      Math.sin(bearingRad) * Math.sin(ang) * Math.cos(f1),
      Math.cos(ang) - Math.sin(f1) * Math.sin(f2)
    );
  let degLon = toDeg(l2);
  if (degLon > 180) degLon -= 360;
  if (degLon < -180) degLon += 360;
  return [Number(degLon.toFixed(5)), Number(toDeg(f2).toFixed(5))];
}

/**
 * Spherical linear interpolation (SLERP) along the true Great Circle between two points,
 * splitting cleanly into separate LineStrings whenever the path crosses the ±180° International Date Line.
 */
export function buildAntimeridianSafePath(
  waypoints: Array<{ lat: number; lon: number }>,
  stepNm = 120
): number[][][] {
  if (!waypoints || waypoints.length < 2) return [];

  const toVec = (lat: number, lon: number): [number, number, number] => {
    const lr = toRad(lat);
    const nr = toRad(lon);
    return [Math.cos(lr) * Math.cos(nr), Math.cos(lr) * Math.sin(nr), Math.sin(lr)];
  };

  const densePts: Array<[number, number]> = [];
  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i];
    const b = waypoints[i + 1];
    const dist = haversineNm(a.lat, a.lon, b.lat, b.lon);
    const steps = Math.max(1, Math.min(40, Math.ceil(dist / stepNm)));
    const va = toVec(a.lat, a.lon);
    const vb = toVec(b.lat, b.lon);
    const dotVal = Math.max(-1, Math.min(1, va[0] * vb[0] + va[1] * vb[1] + va[2] * vb[2]));
    const omega = Math.acos(dotVal);
    const sinOmega = Math.sin(omega);

    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      let lat: number;
      let lon: number;
      if (sinOmega < 1e-6) {
        lat = a.lat + (b.lat - a.lat) * t;
        lon = a.lon + (b.lon - a.lon) * t;
      } else {
        const wa = Math.sin((1 - t) * omega) / sinOmega;
        const wb = Math.sin(t * omega) / sinOmega;
        const x = wa * va[0] + wb * vb[0];
        const y = wa * va[1] + wb * vb[1];
        const z = wa * va[2] + wb * vb[2];
        lat = toDeg(Math.atan2(z, Math.sqrt(x * x + y * y)));
        lon = toDeg(Math.atan2(y, x));
      }
      densePts.push([Number(lon.toFixed(5)), Number(lat.toFixed(5))]);
    }
  }
  const last = waypoints[waypoints.length - 1];
  densePts.push([Number(last.lon.toFixed(5)), Number(last.lat.toFixed(5))]);

  // Split cleanly at ±180° antimeridian crossings so neither Globe nor Mercator draws a 350° backwards streak
  const lines: number[][][] = [];
  let current: number[][] = [densePts[0]];

  for (let i = 1; i < densePts.length; i++) {
    const [lon1, lat1] = densePts[i - 1];
    const [lon2, lat2] = densePts[i];
    const dLon = lon2 - lon1;
    if (Math.abs(dLon) > 180) {
      // Crossing antimeridian
      const unwrappedLon2 = dLon > 0 ? lon2 - 360 : lon2 + 360;
      const boundary = dLon > 0 ? -179.995 : 179.995;
      const frac = Math.max(0, Math.min(1, (boundary - lon1) / (unwrappedLon2 - lon1)));
      const crossLat = Number((lat1 + frac * (lat2 - lat1)).toFixed(5));
      current.push([boundary, crossLat]);
      if (current.length >= 2) lines.push(current);
      current = [[-boundary, crossLat], [lon2, lat2]];
    } else {
      current.push([lon2, lat2]);
    }
  }
  if (current.length >= 2) lines.push(current);
  return lines;
}

/**
 * Computes the true 3D spherical centroid & angular span of ANY global route
 * (accurate across the ±180° International Date Line and North/South Poles).
 */
export function computeSphericalRouteView(
  waypoints: Array<{ lat: number; lon: number }>,
  isGlobe = true
): { longitude: number; latitude: number; zoom: number; pitch: number; bearing: number } {
  if (!waypoints || waypoints.length < 2) {
    return { longitude: 137.55, latitude: 34.45, zoom: 6.2, pitch: 45, bearing: 0 };
  }

  const lines = buildAntimeridianSafePath(waypoints, 150);
  const allPts = lines.flat();
  if (allPts.length === 0) {
    return { longitude: waypoints[0].lon, latitude: waypoints[0].lat, zoom: 4, pitch: 35, bearing: 0 };
  }

  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (const [lon, lat] of allPts) {
    const lr = toRad(lat);
    const nr = toRad(lon);
    sx += Math.cos(lr) * Math.cos(nr);
    sy += Math.cos(lr) * Math.sin(nr);
    sz += Math.sin(lr);
  }
  const norm = Math.sqrt(sx * sx + sy * sy + sz * sz) || 1;
  const centerLat = Number(toDeg(Math.asin(Math.max(-1, Math.min(1, sz / norm)))).toFixed(4));
  const centerLon = Number(toDeg(Math.atan2(sy, sx)).toFixed(4));

  // Compute max spherical angular radius in degrees from centroid
  let maxDeg = 0;
  for (const [lon, lat] of allPts) {
    const dDeg = haversineNm(centerLat, centerLon, lat, lon) / 60;
    if (dDeg > maxDeg) maxDeg = dDeg;
  }

  let zoom: number;
  if (maxDeg > 48) zoom = isGlobe ? 1.18 : 1.3;
  else if (maxDeg > 32) zoom = isGlobe ? 1.75 : 1.85;
  else if (maxDeg > 20) zoom = isGlobe ? 2.45 : 2.5;
  else if (maxDeg > 11) zoom = 3.5;
  else if (maxDeg > 5) zoom = 4.9;
  else zoom = 6.3;

  return {
    longitude: centerLon,
    latitude: centerLat,
    zoom,
    pitch: isGlobe ? (maxDeg > 20 ? 12 : 38) : maxDeg > 20 ? 25 : 48,
    bearing: 0,
  };
}

/**
 * Builds antimeridian-safe unified corridor ribbon GeoJSON Polygon rings (zero overlapping circles,
 * and splits cleanly at ±180° for trans-Pacific / NZ-Brazil routes!).
 */
export function buildUnifiedCorridorPolygons(
  waypoints: Array<{ lat: number; lon: number }>,
  halfWidthNm = 20
): number[][][] {
  const chunks = buildAntimeridianSafePath(waypoints, 150);
  const polygons: number[][][] = [];

  for (const chunk of chunks) {
    if (chunk.length < 2) continue;
    const pts = chunk.map(([lon, lat]) => ({ lat, lon }));

    // Simplify consecutive points closer than 6 NM to avoid kinks
    const simp: Array<{ lat: number; lon: number }> = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      const prev = simp[simp.length - 1];
      if (haversineNm(prev.lat, prev.lon, pts[i].lat, pts[i].lon) >= 8) {
        simp.push(pts[i]);
      }
    }
    const last = pts[pts.length - 1];
    if (haversineNm(simp[simp.length - 1].lat, simp[simp.length - 1].lon, last.lat, last.lon) >= 1) {
      simp.push(last);
    }
    if (simp.length < 2) continue;

    // Clamp destination lon to the chunk's hemisphere side when right near ±180° so a ribbon vertex never wraps across the globe
    const clampLonNear = (lon: number, refLon: number): number => {
      if (Math.abs(lon - refLon) > 180) {
        return refLon >= 0 ? 179.99 : -179.99;
      }
      return lon;
    };

    const leftSide: number[][] = [];
    const rightSide: number[][] = [];

    for (let i = 0; i < simp.length; i++) {
      let brng: number;
      if (i === 0) {
        brng = initialBearingRad(simp[0].lat, simp[0].lon, simp[1].lat, simp[1].lon);
      } else if (i === simp.length - 1) {
        brng = initialBearingRad(simp[i - 1].lat, simp[i - 1].lon, simp[i].lat, simp[i].lon);
      } else {
        const bIn = initialBearingRad(simp[i - 1].lat, simp[i - 1].lon, simp[i].lat, simp[i].lon);
        const bOut = initialBearingRad(simp[i].lat, simp[i].lon, simp[i + 1].lat, simp[i + 1].lon);
        brng = Math.atan2(Math.sin(bIn) + Math.sin(bOut), Math.cos(bIn) + Math.cos(bOut));
      }
      const lp = destinationPoint(simp[i].lat, simp[i].lon, brng - Math.PI / 2, halfWidthNm);
      const rp = destinationPoint(simp[i].lat, simp[i].lon, brng + Math.PI / 2, halfWidthNm);
      leftSide.push([clampLonNear(lp[0], simp[i].lon), lp[1]]);
      rightSide.push([clampLonNear(rp[0], simp[i].lon), rp[1]]);
    }

    const endPt = simp[simp.length - 1];
    const startPt = simp[0];
    const endBrng = initialBearingRad(simp[simp.length - 2].lat, simp[simp.length - 2].lon, endPt.lat, endPt.lon);
    const startBrng = initialBearingRad(startPt.lat, startPt.lon, simp[1].lat, simp[1].lon);

    const endCap: number[][] = [];
    const startCap: number[][] = [];
    const capSteps = 8;
    // Only add rounded caps at real airport ends (not at ±180° split seam)
    if (Math.abs(endPt.lon) < 179.5) {
      for (let s = 1; s < capSteps; s++) {
        const p = destinationPoint(endPt.lat, endPt.lon, endBrng - Math.PI / 2 + (s / capSteps) * Math.PI, halfWidthNm);
        endCap.push([clampLonNear(p[0], endPt.lon), p[1]]);
      }
    }
    if (Math.abs(startPt.lon) < 179.5) {
      for (let s = 1; s < capSteps; s++) {
        const p = destinationPoint(startPt.lat, startPt.lon, startBrng + Math.PI / 2 + (s / capSteps) * Math.PI, halfWidthNm);
        startCap.push([clampLonNear(p[0], startPt.lon), p[1]]);
      }
    }

    const ring = [...leftSide, ...endCap, ...rightSide.reverse(), ...startCap];
    if (ring.length >= 3) {
      ring.push([...ring[0]]);
      polygons.push(ring);
    }
  }

  return polygons;
}

/** Backwards-compatible single-ring helper. */
export function buildUnifiedCorridorPolygon(
  waypoints: Array<{ lat: number; lon: number }>,
  halfWidthNm = 20
): number[][] {
  return buildUnifiedCorridorPolygons(waypoints, halfWidthNm)[0] || [];
}

/** 3D unit-vector distance from point P to great-circle segment AB (in NM). Handles polar/antimeridian cleanly. */
function pointToSegmentNm(
  pLat: number,
  pLon: number,
  aLat: number,
  aLon: number,
  bLat: number,
  bLon: number
): number {
  const toVec = (lat: number, lon: number): [number, number, number] => {
    const lr = toRad(lat);
    const nr = toRad(lon);
    return [Math.cos(lr) * Math.cos(nr), Math.cos(lr) * Math.sin(nr), Math.sin(lr)];
  };
  const dot = (u: [number, number, number], v: [number, number, number]) =>
    u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const sub = (u: [number, number, number], v: [number, number, number]): [number, number, number] => [
    u[0] - v[0],
    u[1] - v[1],
    u[2] - v[2],
  ];

  const P = toVec(pLat, pLon);
  const A = toVec(aLat, aLon);
  const B = toVec(bLat, bLon);
  const AB = sub(B, A);
  const abLenSq = dot(AB, AB);
  if (abLenSq < 1e-12) return haversineNm(pLat, pLon, aLat, aLon);

  const AP = sub(P, A);
  const t = Math.max(0, Math.min(1, dot(AP, AB) / abLenSq));
  const cx = A[0] + t * AB[0];
  const cy = A[1] + t * AB[1];
  const cz = A[2] + t * AB[2];
  const cNorm = Math.sqrt(cx * cx + cy * cy + cz * cz) || 1;
  const cosAngle = Math.max(-1, Math.min(1, (P[0] * cx + P[1] * cy + P[2] * cz) / cNorm));
  return Math.acos(cosAngle) * EARTH_RADIUS_NM;
}

/** Generate a closed GeoJSON circle ring [lon, lat][] around center with radiusNm. */
function makeCircleRing(lat: number, lon: number, radiusNm: number, steps = 24): number[][] {
  const clampedR = Math.max(0.25, Math.min(radiusNm, 260));
  const ring: number[][] = [];
  for (let i = 0; i <= steps; i++) {
    const brng = (i / steps) * 2 * Math.PI;
    ring.push(destinationPoint(lat, lon, brng, clampedR));
  }
  return ring;
}

function parseLidoLat(token: string): number | null {
  const m = token.match(/^([NS])(\d{2})(\d{2}\.\d)$/);
  if (!m) return null;
  const val = parseInt(m[2], 10) + parseFloat(m[3]) / 60;
  return m[1] === 'S' ? -val : val;
}

function parseLidoLon(token: string): number | null {
  const m = token.match(/^([EW])(\d{3})(\d{2}\.\d)$/);
  if (!m) return null;
  const val = parseInt(m[2], 10) + parseFloat(m[3]) / 60;
  return m[1] === 'W' ? -val : val;
}

function extractCoordinatesFromText(text: string): Coordinate2D[] {
  const coords: Coordinate2D[] = [];
  const seen = new Set<string>();

  const pushCoord = (lat: number, lon: number) => {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return;
    const key = `${lat.toFixed(4)},${lon.toFixed(4)}`;
    if (!seen.has(key)) {
      seen.add(key);
      coords.push({ lat: Number(lat.toFixed(5)), lon: Number(lon.toFixed(5)) });
    }
  };

  // Pattern 1: DDMMSS(.ss)?[NS] + optional space + DDDMMSS(.ss)?[EW]
  const p1 = /\b(\d{2})(\d{2})(\d{2})(?:\.?(\d{1,2}))?([NS])\s*(\d{2,3})(\d{2})(\d{2})(?:\.?(\d{1,2}))?([EW])\b/g;
  let m: RegExpExecArray | null;
  while ((m = p1.exec(text)) !== null) {
    const latDeg = parseInt(m[1], 10);
    const latMin = parseInt(m[2], 10);
    const latSec = parseFloat(`${m[3]}.${m[4] || '0'}`);
    const lonDeg = parseInt(m[6], 10);
    const lonMin = parseInt(m[7], 10);
    const lonSec = parseFloat(`${m[8]}.${m[9] || '0'}`);
    if (latMin < 60 && latSec < 60 && lonMin < 60 && lonSec < 60) {
      let lat = latDeg + latMin / 60 + latSec / 3600;
      let lon = lonDeg + lonMin / 60 + lonSec / 3600;
      if (m[5] === 'S') lat = -lat;
      if (m[10] === 'W') lon = -lon;
      pushCoord(lat, lon);
    }
  }

  // Pattern 2: DDMM[NS] DDDMM[EW]
  if (coords.length === 0) {
    const p2 = /\b(\d{2})(\d{2})([NS])\s*(\d{3})(\d{2})([EW])\b/g;
    while ((m = p2.exec(text)) !== null) {
      const latMin = parseInt(m[2], 10);
      const lonMin = parseInt(m[5], 10);
      if (latMin < 60 && lonMin < 60) {
        let lat = parseInt(m[1], 10) + latMin / 60;
        let lon = parseInt(m[4], 10) + lonMin / 60;
        if (m[3] === 'S') lat = -lat;
        if (m[6] === 'W') lon = -lon;
        pushCoord(lat, lon);
      }
    }
  }

  // Pattern 3: SIGMET prefix format N6138 W06619
  if (coords.length === 0) {
    const p3 = /\b([NS])(\d{2})(\d{2})\s+([EW])(\d{3})(\d{2})\b/g;
    while ((m = p3.exec(text)) !== null) {
      const latMin = parseInt(m[3], 10);
      const lonMin = parseInt(m[6], 10);
      if (latMin < 60 && lonMin < 60) {
        let lat = parseInt(m[2], 10) + latMin / 60;
        let lon = parseInt(m[5], 10) + lonMin / 60;
        if (m[1] === 'S') lat = -lat;
        if (m[4] === 'W') lon = -lon;
        pushCoord(lat, lon);
      }
    }
  }

  return coords;
}

function parseAltitudeFt(token: string, defaultVal: number): number {
  const s = token.trim().toUpperCase();
  if (!s || s === 'SFC' || s === 'GND') return 0;
  if (s === 'UNL' || s === 'UNLIMITED') return 99999;
  const fl = s.match(/FL\s*(\d{2,3})/);
  if (fl) return parseInt(fl[1], 10) * 100;
  const ft = s.match(/(\d{2,5})\s*FT/);
  if (ft) return parseInt(ft[1], 10);
  const m = s.match(/(\d{2,5})\s*M\b/);
  if (m) return Math.round(parseInt(m[1], 10) * 3.28084);
  return defaultVal;
}

function extractAltitudeBounds(text: string): { lowerFt: number; upperFt: number } {
  const fg = text.match(/F\)\s*([A-Z0-9\s]+?)\s+G\)\s*([A-Z0-9\s/]+)/i);
  if (fg) {
    return {
      lowerFt: parseAltitudeFt(fg[1], 0),
      upperFt: parseAltitudeFt(fg[2], 99999),
    };
  }
  const flRange = text.match(/\b(SFC|GND|FL\d{2,3})\/(FL\d{2,3}|UNL)\b/i);
  if (flRange) {
    return {
      lowerFt: parseAltitudeFt(flRange[1], 0),
      upperFt: parseAltitudeFt(flRange[2], 99999),
    };
  }
  const elev = text.match(/ELEV[:\s]+(\d{2,5})\s*FT/i) || text.match(/MAX\s+HGT\s+(\d{2,5})\s*FT/i);
  if (elev) {
    return { lowerFt: 0, upperFt: parseInt(elev[1], 10) };
  }
  const maxM = text.match(/MAX\s+HEIGHT\s+(\d+(?:\.\d+)?)\s*M\b/i);
  if (maxM) {
    return { lowerFt: 0, upperFt: Math.round(parseFloat(maxM[1]) * 3.28084) };
  }
  return { lowerFt: 0, upperFt: 2500 };
}

function extractRadiusNm(text: string): number | null {
  let m = text.match(/RADIUS\s+(\d+(?:\.\d+)?)\s*(NM|KM|M|FT)\b/i);
  if (!m) m = text.match(/(\d+(?:\.\d+)?)\s*(NM|KM|FT)\s+RADIUS\b/i);
  if (!m) return null;
  const val = parseFloat(m[1]);
  const unit = m[2].toUpperCase();
  if (unit === 'NM') return val;
  if (unit === 'KM') return val / 1.852;
  if (unit === 'M') return val / 1852;
  if (unit === 'FT') return val / 6076.12;
  return val;
}

const ICAO_TOKEN_MAP: Record<string, string> = {
  RWY: 'Runway',
  TWY: 'Taxiway',
  APN: 'Apron',
  THR: 'Threshold',
  CLSD: 'closed',
  'U/S': 'unserviceable',
  MAINT: 'maintenance',
  CONST: 'construction',
  OBST: 'Obstacle',
  LGT: 'Light',
  APCH: 'Approach',
  DEP: 'Departure',
  ARR: 'Arrival',
  ACFT: 'aircraft',
  FLT: 'flight',
  BTN: 'between',
  FM: 'from',
  TIL: 'until',
  WEF: 'effective from',
  AVBL: 'available',
  AUTH: 'authorized',
  PROC: 'procedure',
  RTE: 'route',
  PSN: 'position',
  ELEV: 'elevation',
  FREQ: 'frequency',
  TWR: 'Tower',
  APP: 'Approach Control',
  ACC: 'Area Control Center',
  SFC: 'Surface',
  GND: 'Ground',
  UNL: 'Unlimited',
  AMSL: 'AMSL',
  AGL: 'AGL',
  WET: 'wet',
  PCT: '%',
  RSC: 'Runway Surface Condition',
  RPA: 'Remotely Piloted Aircraft (Drone)',
  UAS: 'Unmanned Aircraft System (Drone)',
  BLOS: 'Beyond Line of Sight',
  ARFF: 'Aircraft Rescue & Fire Fighting',
  HLDG: 'Holding',
  AD: 'Aerodrome',
  CTN: 'Caution',
  RMK: 'Remark',
  REF: 'Reference',
  ACT: 'activity',
  OPR: 'operate',
  CTC: 'contact',
};

export function translateNotamPlainEnglish(rawText: string, locationIcao = ''): {
  translation: string;
  impactSummary: string;
} {
  let clean = rawText
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join(' ');

  const phraseRules: Array<[RegExp, string]> = [
    [/\bRWY\s+(\d{2}[LRC]?(?:\/\d{2}[LRC]?)?)\s+CLSD\s+DUE\s+TO\s+MAINT\b/gi, 'Runway $1 is closed due to maintenance.'],
    [/\bRWY\s+(\d{2}[LRC]?(?:\/\d{2}[LRC]?)?)\s+CLSD\b/gi, 'Runway $1 is closed.'],
    [/\bILS\s+CAT\s+II\s+AND\s+III\s+APCH\s+RWY\s+(\d{2}[LRC]?)\s+NOT\s+AUTH\b/gi, 'ILS CAT II and CAT III approaches for Runway $1 are not authorized.'],
    [/\bLIGHTING SYSTEM CAT-2,3 FOR RWY (\d{2}[LRC]?) DOWNGRADED TO CAT-1\b/gi, 'Approach/Runway lighting for Runway $1 is downgraded from CAT II/III to CAT I.'],
    [/\bILS\s+RWY\s+(\d{2}[LRC]?)\s+U\/S\b/gi, 'ILS for Runway $1 is unserviceable.'],
    [/\bACFT\s+RESCUE\s+AND\s+FIRE\s+FIGHTING\s*\(ARFF\)\s*NOT\s+AVBL\b/gi, 'Aircraft Rescue and Fire Fighting is not available.'],
    [/\bDUE\s+TO\s+REDUCED\s+SYSTEM\s+CAPACITY\b/gi, 'Due to reduced ATC system capacity'],
    [/\bUNMANNED\s+ACFT\s*\(BLOS\)\b/gi, 'Beyond-Visual-Line-of-Sight (BVLOS) unmanned drone operations'],
    [/\bREMOTELY\s+PILOTED\s+ACFT\s*\(RPA\)\b/gi, 'Remotely Piloted Aircraft (Drone)'],
    [/\bBLASTING\s+ACT\s+WILL\s+TAKE\s+PLACE\b/gi, 'Explosive blasting activity will take place'],
    [/\bAVALANCHE\s+CTL\s+BLASTING\b/gi, 'Avalanche control blasting'],
  ];

  for (const [rx, rep] of phraseRules) {
    clean = clean.replace(rx, rep);
  }

  clean = clean.replace(/\b([A-Z]{2,5}(?:\/[A-Z])?)\b/g, (tok) => ICAO_TOKEN_MAP[tok] || tok);

  const upper = rawText.toUpperCase();
  let impact = `[${locationIcao || 'ROUTE'}] Operational advisory — review briefing details.`;
  if (/RWY\s*\d{2}[LRC]?(?:\/\d{2}[LRC]?)?\s+CLSD/.test(upper)) {
    impact = `[${locationIcao}] Runway closure — verify planned departure/arrival runway.`;
  } else if (/CAT\s*II|CAT-2|DOWNGRADED TO CAT-1|ILS.*U\/S|RNP APCH.*SUSPENDED|RNP APCH.*NOT AUTH/.test(upper)) {
    impact = `[${locationIcao}] Approach / ILS degradation — verify weather minimums.`;
  } else if (/ARFF.*NOT AVBL/.test(upper)) {
    impact = `[${locationIcao}] ARFF unavailable — check ETOPS / diversion suitability.`;
  } else if (/RSC\s+\d{2}/.test(upper) && /WET|SNOW|ICE|FROST/.test(upper)) {
    impact = `[${locationIcao}] Wet/contaminated runway surface reported — verify landing distance.`;
  } else if (/RADAR\s+U\/S|REDUCED SYSTEM CAPACITY|FLOW CTL/.test(upper)) {
    impact = `[${locationIcao}] ATC capacity / radar restriction — expect routing or delay.`;
  } else if (/TWY\s+[A-Z0-9]+.*CLSD/.test(upper)) {
    impact = `[${locationIcao}] Taxiway closure — verify ground taxi routing.`;
  } else if (/GPS\s+UNREL|GNSS|GPS SIGNAL INTERFERENCE/.test(upper)) {
    impact = `[${locationIcao}] GNSS / GPS interference reported — verify conventional nav backup.`;
  } else if (/CRANE|OBST/.test(upper)) {
    impact = `[${locationIcao}] Close-in obstacle / crane near airport approach/departure area.`;
  } else if (/DEACTIVATED/.test(upper)) {
    impact = `[${locationIcao}] Airspace area deactivated.`;
  }

  return {
    translation: clean.length > 620 ? `${clean.slice(0, 617)}...` : clean,
    impactSummary: impact,
  };
}

function classifyCategory(rawText: string, subSection: string): NotamCategory {
  const u = rawText.toUpperCase();
  const s = subSection.toUpperCase();
  if (s.includes('RUNWAY') || /\bRWY\s*\d{2}|\bRSC\b/.test(u)) return 'RUNWAY';
  if (s.includes('APPROACH') || /\bILS\b|\bRNAV\b|\bRNP\s+APCH\b|\bLOC\b|\bGP\b/.test(u)) return 'APPROACH_ILS';
  if (/\bTWY\b|\bTAXIWAY\b|\bAPN\b|\bAPRON\b/.test(u)) return 'TAXIWAY';
  if (/\bUAS\b|\bRPA\b|\bRPAS\b|\bUNMANNED\b|\bDRONE\b|\bBALLOON\b/.test(u)) return 'DRONE_BALLOON';
  if (/\bFLOW CTL\b|\bREDUCED SYSTEM CAPACITY\b|\bRADAR U\/S\b/.test(u)) return 'FLOW_CONTROL';
  if (/\bCRANE\b|\bOBST\b|\bANTENNA\b|\bCABLE\b|\bTREES\b/.test(u)) return 'OBSTACLE';
  return 'AIRSPACE_RESTRICTION';
}

function parseValidDate(str: string): Date | null {
  const m = str.trim().match(/^(\d{2})-([A-Z]{3})-(\d{2})\s+(\d{2})(\d{2})$/i);
  if (!m) return null;
  const mon = MONTHS[m[2].toUpperCase()];
  if (mon === undefined) return null;
  return new Date(
    Date.UTC(2000 + parseInt(m[3], 10), mon, parseInt(m[1], 10), parseInt(m[4], 10), parseInt(m[5], 10))
  );
}

/** Check if UTC time window [windowStart, windowEnd] overlaps daily HHMM-HHMM interval (supports cross-midnight). */
function timeRangeOverlapsWindow(sHhmm: string, eHhmm: string, windowStart: Date, windowEnd: Date): boolean {
  const sMin = parseInt(sHhmm.slice(0, 2), 10) * 60 + parseInt(sHhmm.slice(2, 4), 10);
  const eMin = parseInt(eHhmm.slice(0, 2), 10) * 60 + parseInt(eHhmm.slice(2, 4), 10);
  const wsMin = windowStart.getUTCHours() * 60 + windowStart.getUTCMinutes();
  const weMin = windowEnd.getUTCHours() * 60 + windowEnd.getUTCMinutes();

  const activeAt = (tMin: number) => (sMin <= eMin ? tMin >= sMin && tMin <= eMin : tMin >= sMin || tMin <= eMin);
  const durationMin = Math.min(24 * 60, Math.max(10, Math.round((windowEnd.getTime() - windowStart.getTime()) / 60000)));
  for (let offset = 0; offset <= durationMin; offset += 10) {
    if (activeAt((wsMin + offset) % (24 * 60))) return true;
  }
  return activeAt(weMin);
}

/** Expand a LIDO day-of-month list like "02 05-07 09 12-14 26-28 30" into Set<number>. */
function parseDayList(dayStr: string): Set<number> {
  const days = new Set<number>();
  const tokens = dayStr.replace(/,/g, ' ').split(/\s+/).filter(Boolean);
  for (const tok of tokens) {
    const rng = tok.match(/^(\d{2})-(\d{2})$/);
    if (rng) {
      const a = parseInt(rng[1], 10);
      const b = parseInt(rng[2], 10);
      for (let d = a; d <= b && d <= 31; d++) days.add(d);
    } else if (/^\d{2}$/.test(tok)) {
      days.add(parseInt(tok, 10));
    }
  }
  return days;
}

function evaluateTemporalActive(
  rawText: string,
  validHeader: string | null,
  windowStart: Date,
  windowEnd: Date
): { isActive: boolean; reason: string } {
  const upper = rawText.toUpperCase();
  const firstLine = (upper.split('\n')[0] || '').trim();

  if (/\bDEACTIVATED\b/.test(upper)) {
    return { isActive: false, reason: 'INACTIVE: Restricted/Danger airspace is explicitly DEACTIVATED.' };
  }

  // 1. Explicit VALID header range: "25-DEC-26 1625 - 26-DEC-26 0025" (split on spaced dash!)
  if (validHeader) {
    const parts = validHeader.split(/\s+-\s+/);
    if (parts.length === 2) {
      const sDt = parseValidDate(parts[0]);
      const eDt = parseValidDate(parts[1]);
      if (sDt && eDt) {
        if (eDt < windowStart || sDt > windowEnd) {
          return {
            isActive: false,
            reason: `INACTIVE: VALID (${validHeader}) outside aircraft window (${windowStart.toISOString().slice(11, 16)}Z–${windowEnd.toISOString().slice(11, 16)}Z).`,
          };
        }
      }
    }
  }

  const evalDays = new Set<number>([windowStart.getUTCDate(), windowEnd.getUTCDate()]);
  const evalMonth = windowStart.getUTCMonth();

  // 2. Explicit month-day schedule ranges like "NOV 20-DEC 24 1600-2200, DEC 26-JAN 02 1600-2200"
  const monthRanges = Array.from(
    upper.matchAll(/\b(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\s+(\d{2})(?:-(?:(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\s+)?(\d{2}))?\s*,?\s*(\d{4})[-/](\d{4})\b/g)
  );
  if (monthRanges.length > 0) {
    let anyActive = false;
    const baseYr = windowStart.getUTCFullYear();
    for (const mr of monthRanges) {
      const m1 = MONTHS[mr[1]];
      const d1 = parseInt(mr[2], 10);
      const m2 = mr[3] ? MONTHS[mr[3]] : m1;
      const d2 = mr[4] ? parseInt(mr[4], 10) : d1;
      const y1 = m1 > evalMonth + 6 ? baseYr - 1 : baseYr;
      const y2 = m2 < m1 ? y1 + 1 : y1;
      const startDayDt = new Date(Date.UTC(y1, m1, d1, 0, 0));
      const endDayDt = new Date(Date.UTC(y2, m2, d2, 23, 59));
      if (endDayDt >= windowStart && startDayDt <= windowEnd) {
        if (timeRangeOverlapsWindow(mr[5], mr[6], windowStart, windowEnd)) {
          anyActive = true;
          break;
        }
      }
    }
    if (!anyActive) {
      return {
        isActive: false,
        reason: `INACTIVE: Published date/time schedule does not include ${windowStart.toISOString().slice(0, 16)}Z.`,
      };
    }
  }

  // 3. LIDO day-of-month list + HHMM/HHMM or HHMM-HHMM on line 1
  //    e.g. "02 05-07 09 12-14 16 19-21 23 26-28 30 1430/2100" or "21 22 23 28 1400-2359"
  const dayListPairs = Array.from(
    firstLine.matchAll(/((?:\b\d{2}(?:-\d{2})?,?\s+)+)(\d{4})[-/](\d{4})/g)
  );
  if (dayListPairs.length > 0) {
    let anyPairActive = false;
    for (const dp of dayListPairs) {
      const activeDays = parseDayList(dp[1]);
      const dayHits = Array.from(evalDays).some((d) => activeDays.has(d));
      if (dayHits && timeRangeOverlapsWindow(dp[2], dp[3], windowStart, windowEnd)) {
        anyPairActive = true;
        break;
      }
    }
    if (!anyPairActive) {
      return {
        isActive: false,
        reason: `INACTIVE: Schedule (${firstLine.slice(0, 52)}) does not cover day ${Array.from(evalDays).join('/')} at ${windowStart.toISOString().slice(11, 16)}Z–${windowEnd.toISOString().slice(11, 16)}Z.`,
      };
    }
    return {
      isActive: true,
      reason: `ACTIVE: Schedule (${firstLine.slice(0, 44)}) overlaps flight window.`,
    };
  }

  // 4. DAILY / DLY / bare leading HHMM-HHMM or HHMM/HHMM schedule (supports multiple intervals like "0000/0600 1000/1300")
  const dailyMatch = upper.match(/\b(?:DAILY|DLY)(?:\s+BTN)?(?:\s+FM)?\s+(\d{4})[-/](\d{4})\b/) ||
    upper.match(/\b(\d{4})[-/](\d{4})\s+(?:DAILY|DLY)\b/);
  if (dailyMatch) {
    if (!timeRangeOverlapsWindow(dailyMatch[1], dailyMatch[2], windowStart, windowEnd)) {
      return {
        isActive: false,
        reason: `INACTIVE: Daily schedule ${dailyMatch[1]}–${dailyMatch[2]}Z does not overlap aircraft window (${windowStart.toISOString().slice(11, 16)}Z–${windowEnd.toISOString().slice(11, 16)}Z).`,
      };
    }
    return {
      isActive: true,
      reason: `ACTIVE: Daily schedule ${dailyMatch[1]}–${dailyMatch[2]}Z overlaps flight window.`,
    };
  }

  const bareTimeLine = firstLine.match(/^((?:\d{4}[-/]\d{4}\s*)+)(?:$|\s+[A-Z])/);
  if (bareTimeLine) {
    const slots = Array.from(bareTimeLine[1].matchAll(/(\d{4})[-/](\d{4})/g));
    if (slots.length > 0) {
      const hits = slots.some((s) => timeRangeOverlapsWindow(s[1], s[2], windowStart, windowEnd));
      if (!hits) {
        return {
          isActive: false,
          reason: `INACTIVE: Time schedule (${bareTimeLine[1].trim()}Z) does not overlap aircraft window (${windowStart.toISOString().slice(11, 16)}Z–${windowEnd.toISOString().slice(11, 16)}Z).`,
        };
      }
    }
  }

  return {
    isActive: true,
    reason: validHeader
      ? `ACTIVE: Valid period (${validHeader}) overlaps flight time window.`
      : 'ACTIVE: Active throughout flight window.',
  };
}

/** Extract clean line-by-line text from every page of a PDF ArrayBuffer using pdfjs-dist. */
export async function extractPdfPagesText(arrayBuffer: ArrayBuffer): Promise<string[]> {
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdf = await loadingTask.promise;
  const pages: string[] = [];

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const textContent = await page.getTextContent();
    const rows = new Map<number, Array<{ x: number; str: string }>>();

    for (const item of textContent.items as any[]) {
      if (!item || typeof item.str !== 'string') continue;
      const str = item.str;
      if (!str.trim()) continue;
      const x = item.transform?.[4] ?? 0;
      const y = item.transform?.[5] ?? 0;
      const yKey = Math.round(y / 2.5);
      if (!rows.has(yKey)) rows.set(yKey, []);
      rows.get(yKey)!.push({ x, str });
    }

    const sortedY = Array.from(rows.keys()).sort((a, b) => b - a);
    const lines = sortedY.map((yk) => {
      const parts = rows.get(yk)!.sort((a, b) => a.x - b.x);
      let line = '';
      let prevEnd = -1;
      for (const part of parts) {
        if (prevEnd >= 0 && part.x - prevEnd > 2) {
          line += ' ';
        }
        line += part.str;
        prevEnd = part.x + part.str.length * 4;
      }
      return line.trim();
    });
    pages.push(lines.join('\n'));
  }

  return pages;
}

/**
 * Universal SimBrief LIDO OFP Parser & 4D Spatial-Temporal Filtering Engine.
 * Supports Imperial & Chinese Metric RVSM flight levels, global ICAO schedule formats,
 * unified smooth corridor polygon, and clean aviation-grade threat classification.
 */
export function parseSimBriefLidoPages(pages: string[], filename = 'SimBrief_OFP.pdf'): BenchmarkNH990Response & {
  upload_info: { filename: string; parsed_pages: number; mode: string };
} {
  if (!pages.length) {
    throw new Error('PDF contains no readable pages.');
  }

  const p1 = pages[0] || '';
  const p2 = pages[1] || '';
  const p3 = pages[2] || '';
  const headerSample = `${p1}\n${p2}\n${p3}`;

  // 1. Parse Flight Metadata
  const topLine =
    p1.match(/\b([A-Z0-9]{2,8})\s+(\d{2}[A-Z]{3}\d{4})\s+([A-Z]{4})-([A-Z]{4})\s+([A-Z0-9]{3,4})\s+([A-Z0-9-]+)\b/) ||
    headerSample.match(/\b([A-Z0-9]{2,8})\s+(\d{2}[A-Z]{3}\d{2,4})\s+([A-Z]{4})-([A-Z]{4})\b/);

  const flightCallsign = topLine?.[1] || 'FLIGHT';
  const rawDate = topLine?.[2] || '25DEC2026';
  const depIcao = topLine?.[3] || (headerSample.match(/ROUTE:\s*([A-Z]{4})\s*-\s*([A-Z]{4})/)?.[1] ?? 'ORIG');
  const destIcao = topLine?.[4] || (headerSample.match(/ROUTE:\s*([A-Z]{4})\s*-\s*([A-Z]{4})/)?.[2] ?? 'DEST');
  const tailReg = topLine?.[6] || (headerSample.match(/REG\/([A-Z0-9-]+)/)?.[1] ?? flightCallsign);

  const iataPair = p1.match(new RegExp(`${depIcao}\\/([A-Z0-9]{3})\\s+${destIcao}\\/([A-Z0-9]{3})`));
  const depIata = iataPair?.[1] || depIcao;
  const destIata = iataPair?.[2] || destIcao;

  const acModelMatch = p1.match(/\b([AB]\d{3}-\d[A-Z0-9]*|B\d{2}[A-Z0-9-]+|A\d{2}[A-Z0-9-]+|CRJ\d+|E\d{3}|MD\d{2})\s*\//);
  const aircraftModel = acModelMatch?.[1] || topLine?.[5] || 'JET';

  const altnMatch = p1.match(/\bALTN\s+([A-Z]{4})\b/);
  const rawAltn = altnMatch?.[1];
  const altnIcao = rawAltn && rawAltn !== 'TKOF' && rawAltn !== 'NONE' && rawAltn !== 'NIL' ? rawAltn : 'NONE';

  const timePair = p1.match(/\b(\d{4})\/(\d{4})\s+(\d{4})\/(\d{4})\b/);
  const outHhmm = timePair?.[1] || '1200';
  const offHhmm = timePair?.[2] || outHhmm;
  const onHhmm = timePair?.[3] || '1500';

  const gndDistMatch = p1.match(/GND\s+DIST\s+(\d{2,5})/);
  let totalDistNm = gndDistMatch ? parseInt(gndDistMatch[1], 10) : 0;

  // Detect Chinese Metric RVSM flights (e.g. "FL STEPS ZBAD/1250/AGAVO/0410")
  const flStepsLine = p1.match(/FL\s+STEPS\s+([^\n]+)/)?.[1] || '';
  const hasMetricRvsm =
    depIcao.startsWith('Z') ||
    destIcao.startsWith('Z') ||
    /\/(0[6-9]\d{2}|1[0-4]\d{2})\b/.test(flStepsLine);

  const depRwyMatch =
    headerSample.match(new RegExp(`${depIcao}\\/(\\d{2}[LRC]?)\\b`)) ||
    pages.slice(0, 20).join('\n').match(new RegExp(`TAKEOFF DATA[\\s\\S]{0,200}${depIcao}\\s+(\\d{2}[LRC]?)\\b`));
  const destRwyMatch =
    headerSample.match(new RegExp(`${destIcao}\\/(\\d{2}[LRC]?)\\b`)) ||
    pages.slice(0, 20).join('\n').match(new RegExp(`LANDING DATA[\\s\\S]{0,200}${destIcao}\\s+(\\d{2}[LRC]?)\\b`));
  const altnRwyMatch = p2.match(new RegExp(`${altnIcao}\\/(\\d{2}[LRC]?)\\b`));

  const depRwy = depRwyMatch?.[1] || '01';
  const destRwy = destRwyMatch?.[1] || '01';
  const altnRwy = altnRwyMatch?.[1] || '01';

  const dateM = rawDate.match(/^(\d{2})([A-Z]{3})(\d{2,4})$/);
  const baseYear = dateM ? (dateM[3].length === 2 ? 2000 + parseInt(dateM[3], 10) : parseInt(dateM[3], 10)) : 2026;
  const baseMon = dateM ? (MONTHS[dateM[2]] ?? 0) : 0;
  const baseDay = dateM ? parseInt(dateM[1], 10) : 1;
  const offHour = parseInt(offHhmm.slice(0, 2), 10) || 0;
  const offMin = parseInt(offHhmm.slice(2, 4), 10) || 0;
  const depOffDate = new Date(Date.UTC(baseYear, baseMon, baseDay, offHour, offMin, 0));

  const routingBlock = p2.match(/ROUTING:[\s\S]*?(?:-{10,}|DEPARTURE ATC)/)?.[0] || '';
  const usedRouteTokens = new Set(
    (routingBlock.match(/\b[A-Z0-9]{2,11}\b/g) || []).map((t) => t.toUpperCase())
  );

  // Extract crossed FIRs from ATC Flight Plan EET/ line (if present) for smart FIR filtering
  const atcText = pages.slice(0, 20).join('\n');
  const crossedFirs = new Set<string>(
    (atcText.match(/\b([A-Z]{4})\d{4}\b/g) || []).map((t) => t.slice(0, 4))
  );

  // 2. Parse 4D Waypoints from FLIGHT LOG pages
  const waypoints: Waypoint3D[] = [];
  let inFlightLog = false;
  let lastFl = 0;
  let inMetricAirspace = depIcao.startsWith('Z');

  for (let i = 0; i < pages.length; i++) {
    const pg = pages[i];
    if (/FLIGHT\s+LOG/i.test(pg)) {
      inFlightLog = true;
    }
    if (!inFlightLog) continue;
    if (/ETOPS\/ETP\s+CRITICAL|WIND\s+INFORMATION|\[\s*ATC\s+Flight\s+Plan\s*\]|\[\s*Airport\s+WX\s+List\s*\]/i.test(pg)) {
      break;
    }

    const lines = pg.split('\n').map((l) => l.trim()).filter(Boolean);
    for (let li = 0; li < lines.length; li++) {
      const line = lines[li];
      const latMatch = line.match(/([NS]\d{4}\.\d)/);
      if (!latMatch) continue;
      const nextLine = lines[li + 1] || '';
      const lonMatch = nextLine.match(/([EW]\d{5}\.\d)/);
      if (!lonMatch) continue;

      const prevLine = li > 0 ? lines[li - 1] : '';
      const beforeLat = line.slice(0, latMatch.index).trim();
      const beforeLon = nextLine.slice(0, lonMatch.index).trim();

      // Track FIR crossings (e.g. -RKRR switches out of Chinese Metric RVSM; -ZBPE/-ZYSH is Metric RVSM)
      if (beforeLat.startsWith('-') || beforeLon.startsWith('-')) {
        const firCode = (beforeLat.startsWith('-') ? beforeLat : beforeLon).slice(1, 5).toUpperCase();
        if (/^[A-Z]{4}$/.test(firCode)) {
          crossedFirs.add(firCode);
          if (hasMetricRvsm) {
            inMetricAirspace = firCode.startsWith('Z');
          }
        }
        li += 1;
        continue;
      }

      const lat = parseLidoLat(latMatch[1]);
      const lon = parseLidoLon(lonMatch[1]);
      if (lat === null || lon === null) {
        li += 1;
        continue;
      }

      let ident = beforeLon || beforeLat;
      if (/^T\s*O\s*C$/i.test(beforeLat)) ident = 'TOC';
      else if (/^T\s*O\s*D$/i.test(beforeLat)) ident = 'TOD';
      else if (/^ETOPS$/i.test(beforeLat) && /^(ENTRY|EXIT)$/i.test(beforeLon)) ident = `ETOPS_${beforeLon.toUpperCase()}`;
      else if (!ident || ident.length > 14) ident = beforeLat.split(/\s+/)[0] || `WP${waypoints.length + 1}`;
      ident = ident.replace(/\s+/g, '').toUpperCase();
      usedRouteTokens.add(ident);

      // Extract airway & FL (supports 3-digit Imperial FL and 3/4-digit Chinese Metric tens-of-meters)
      let airway = 'DCT';
      let fl = lastFl;
      const prevNoDash = prevLine.replace(/[-=]/g, '').trim();
      if (prevNoDash && !/^(AWY|POSITION|IDENT|FREQ)/i.test(prevNoDash)) {
        const awyFl = prevLine.match(/^([A-Z0-9]{2,8})?\s*(\d{3,4})\s+\d{3}\s+\.\d{2}/);
        const flOnly = !awyFl ? prevLine.match(/^\s*(\d{3,4})\s+\d{3}\s+\.\d{2}/) : null;
        if (awyFl || flOnly) {
          if (awyFl?.[1]) airway = awyFl[1];
          const rawLvl = parseInt((awyFl ? awyFl[2] : flOnly![1]) ?? '0', 10);
          if (rawLvl > 510 || (inMetricAirspace && hasMetricRvsm && rawLvl >= 60)) {
            // Chinese Metric RVSM: rawLvl is in tens of meters (e.g. 1250 -> 12,500m -> 41,010ft -> FL410)
            fl = Math.min(450, Math.round((rawLvl * 10 * 3.28084) / 100));
          } else {
            fl = Math.min(450, rawLvl);
          }
          lastFl = fl;
        } else if (ident === depIcao || ident === destIcao) {
          fl = 0;
          if (/^[A-Z0-9]{3,8}$/.test(prevLine.split(/\s+/)[0] || '')) {
            airway = prevLine.split(/\s+/)[0];
          }
        }
      }
      if (ident === depIcao || ident === destIcao) fl = 0;

      const afterLat = line.slice((latMatch.index || 0) + latMatch[1].length).trim();
      const eetM = afterLat.match(/^(\d{4})/);
      const legEetMin = eetM ? parseInt(eetM[1].slice(0, 2), 10) * 60 + parseInt(eetM[1].slice(2, 4), 10) : 0;
      const moraM = afterLat.match(/\.\.\.\s*(\d{2,3})\b/);
      const moraFt = moraM ? parseInt(moraM[1], 10) * 100 : 2000;

      const afterLon = nextLine.slice((lonMatch.index || 0) + lonMatch[1].length).trim();
      const ttltM = afterLon.match(/^(\d{4})/);
      const cumMin = ttltM ? parseInt(ttltM[1].slice(0, 2), 10) * 60 + parseInt(ttltM[1].slice(2, 4), 10) : 0;
      const numsAfterDots = (afterLon.split('...')[1] || '').match(/\b\d{1,4}\b/g) || [];

      let legDis = 0;
      let remDis = 0;
      let gs = 450;
      if (ident === depIcao) {
        remDis = numsAfterDots[0] ? parseInt(numsAfterDots[0], 10) : totalDistNm;
        gs = numsAfterDots[1] ? parseInt(numsAfterDots[1], 10) : 250;
        if (!totalDistNm && remDis > 0) totalDistNm = remDis;
      } else if (ident === destIcao) {
        legDis = numsAfterDots[0] ? parseInt(numsAfterDots[0], 10) : 0;
        remDis = 0;
        gs = 160;
      } else if (numsAfterDots.length >= 2) {
        legDis = parseInt(numsAfterDots[0] ?? '0', 10);
        remDis = parseInt(numsAfterDots[1] ?? '0', 10);
        if (numsAfterDots[2]) gs = parseInt(numsAfterDots[2], 10);
      }

      const etoDate = new Date(depOffDate.getTime() + cumMin * 60000);
      waypoints.push({
        sequence: waypoints.length + 1,
        ident,
        name: beforeLat || ident,
        airway_or_procedure: airway,
        phase: 'CRUISE',
        raw_lat: latMatch[1],
        raw_lon: lonMatch[1],
        lat: Number(lat.toFixed(5)),
        lon: Number(lon.toFixed(5)),
        flight_level: fl,
        altitude_ft: fl * 100,
        mora_ft: moraFt,
        leg_eet_minutes: legEetMin,
        cumulative_ttlt_minutes: cumMin,
        eto_utc: etoDate.toISOString(),
        leg_distance_nm: legDis,
        remaining_distance_nm: remDis,
        ground_speed_kt: gs,
      });

      li += 1;
    }
  }

  if (waypoints.length < 2) {
    throw new Error(
      `Could not extract Flight Log waypoints from "${filename}". Please upload a SimBrief LIDO OFP PDF (including Flight Log & NOTAM sections).`
    );
  }

  const tocIdx = waypoints.findIndex((w) => w.ident === 'TOC');
  const todIdx = waypoints.findIndex((w) => w.ident === 'TOD');
  let maxFl = 0;
  waypoints.forEach((w, idx) => {
    if (w.flight_level > maxFl) maxFl = w.flight_level;
    if (idx === 0) w.phase = 'DEPARTURE';
    else if (idx === waypoints.length - 1) w.phase = 'ARRIVAL';
    else if (tocIdx > 0 && idx < tocIdx) w.phase = 'CLIMB';
    else if (todIdx > 0 && idx > todIdx) w.phase = 'DESCENT_APPROACH';
    else w.phase = 'CRUISE';
  });

  if (!totalDistNm) {
    totalDistNm =
      waypoints[0].remaining_distance_nm ||
      Math.round(
        waypoints.reduce(
          (acc, w, i) => (i === 0 ? 0 : acc + haversineNm(waypoints[i - 1].lat, waypoints[i - 1].lon, w.lat, w.lon)),
          0
        )
      );
  }

  const flightStartDate = new Date(depOffDate.getTime() - 30 * 60000);
  const lastWpTime = new Date(waypoints[waypoints.length - 1].eto_utc);
  const flightEndDate = new Date(lastWpTime.getTime() + 45 * 60000);

  const airportCoords: Record<string, Coordinate2D> = {
    [depIcao]: { lat: waypoints[0].lat, lon: waypoints[0].lon },
    [destIcao]: { lat: waypoints[waypoints.length - 1].lat, lon: waypoints[waypoints.length - 1].lon },
  };
  const relevantAirportIcaos = new Set<string>([depIcao, destIcao, altnIcao]);

  // 3. Parse Weather Briefing ([ Airport WX List ])
  const wxPages: string[] = [];
  let inWx = false;
  for (const pg of pages) {
    if (/\[\s*Airport\s+WX\s+List\s*\]/i.test(pg)) inWx = true;
    if (inWx) {
      wxPages.push(pg);
      if (/AIRPORTLIST\s+ENDED/i.test(pg) || /\[\s*NOTAM\s*\]/i.test(pg)) break;
    }
  }
  const wxText = wxPages.join('\n');

  const hazardFeatures: any[] = [];
  const sigmetRegex = /\b(WS|WC|WV)\s+SIGMET\s+([A-Z0-9]+)\s+VALID\s+([\d/]+)([\s\S]*?=)/g;
  let sm: RegExpExecArray | null;
  while ((sm = sigmetRegex.exec(wxText)) !== null) {
    const kind = sm[1];
    const sigId = sm[2];
    const body = sm[4].replace(/\s+/g, ' ').trim();
    const coords = extractCoordinatesFromText(body);
    const { lowerFt, upperFt } = extractAltitudeBounds(body);
    const hazardType =
      kind === 'WC'
        ? 'TROPICAL_CYCLONE_SIGMET'
        : kind === 'WV'
        ? 'VOLCANIC_ASH_SIGMET'
        : 'CONVECTIVE_TURB_SIGMET';

    if (coords.length >= 3) {
      const ring = coords.map((c) => [c.lon, c.lat]);
      if (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1]) {
        ring.push([...ring[0]]);
      }
      hazardFeatures.push({
        type: 'Feature',
        properties: {
          hazard_id: `SIGMET_${sigId}`,
          name: `${kind} SIGMET ${sigId}`,
          hazard_type: hazardType,
          lower_ft_amsl: lowerFt,
          upper_ft_amsl: Math.min(upperFt, 45000),
          raw_text: `${kind} SIGMET ${sigId} VALID ${sm[3]} ${body}`,
        },
        geometry: {
          type: 'Polygon',
          coordinates: [ring],
        },
      });
    } else if (coords.length === 2) {
      const midLat = (coords[0].lat + coords[1].lat) / 2;
      const midLon = (coords[0].lon + coords[1].lon) / 2;
      const widM = body.match(/(\d+)\s*NM\s+WID/i);
      const radNm = widM ? parseInt(widM[1], 10) / 2 : 35;
      hazardFeatures.push({
        type: 'Feature',
        properties: {
          hazard_id: `SIGMET_${sigId}`,
          name: `${kind} SIGMET ${sigId}`,
          hazard_type: hazardType,
          lower_ft_amsl: lowerFt,
          upper_ft_amsl: Math.min(upperFt, 45000),
          raw_text: `${kind} SIGMET ${sigId} VALID ${sm[3]} ${body}`,
        },
        geometry: {
          type: 'Polygon',
          coordinates: [makeCircleRing(midLat, midLon, radNm)],
        },
      });
      hazardFeatures.push({
        type: 'Feature',
        properties: { hazard_id: `SIGMET_${sigId}_LINE`, name: `${kind} SIGMET ${sigId}` },
        geometry: {
          type: 'LineString',
          coordinates: coords.map((c) => [c.lon, c.lat]),
        },
      });
    }
  }

  const airportWeatherSummary: Record<string, any> = {};
  let wxRole = 'Airport';
  const wxLines = wxText.split('\n');
  let currWxIcao = '';
  for (let i = 0; i < wxLines.length; i++) {
    const l = wxLines[i].trim();
    if (/^Departure:/i.test(l)) {
      wxRole = 'Departure';
      continue;
    }
    if (/^Destination:/i.test(l)) {
      wxRole = 'Destination';
      continue;
    }
    if (/^Destination Alternates:/i.test(l)) {
      wxRole = 'Alternate';
      continue;
    }
    if (/^Critical ETOPS Airports:/i.test(l)) {
      wxRole = 'ETOPS Suitable';
      continue;
    }

    const apHead = l.match(/^([A-Z]{4})\/([A-Z0-9]{3})\s+(.+)$/);
    if (apHead) {
      currWxIcao = apHead[1];
      relevantAirportIcaos.add(currWxIcao);
      airportWeatherSummary[currWxIcao] = {
        icao: currWxIcao,
        iata: apHead[2],
        name: apHead[3].trim(),
        role: wxRole,
        metar: 'N/A',
        taf: 'N/A',
      };
      continue;
    }

    if (currWxIcao && airportWeatherSummary[currWxIcao]) {
      if (/^SA\s+\d{6}\b/.test(l)) {
        const parts = [l];
        while (
          i + 1 < wxLines.length &&
          !/^(FT\s+\d{6}|[A-Z]{4}\/[A-Z0-9]{3}|Destination|Critical|AIRPORTLIST|- Not for)/i.test(wxLines[i + 1].trim())
        ) {
          i++;
          if (wxLines[i].trim()) parts.push(wxLines[i].trim());
        }
        airportWeatherSummary[currWxIcao].metar = parts.join(' ');
      } else if (/^FT\s+\d{6}\b/.test(l)) {
        const parts = [l];
        while (
          i + 1 < wxLines.length &&
          !/^(SA\s+\d{6}|[A-Z]{4}\/[A-Z0-9]{3}|Destination|Critical|AIRPORTLIST|- Not for)/i.test(wxLines[i + 1].trim())
        ) {
          i++;
          if (wxLines[i].trim()) parts.push(wxLines[i].trim());
        }
        airportWeatherSummary[currWxIcao].taf = parts.join(' ');
      }
    }
  }

  // 4. Parse NOTAM Bulletin
  interface RawNotamEntry {
    notam_id: string;
    valid_header: string | null;
    major_section: string;
    sub_section: string;
    location_icao: string;
    pdf_page: number;
    raw_text: string;
  }

  const rawNotams: RawNotamEntry[] = [];
  let inNotamSection = false;
  let currMajor = 'GENERAL';
  let currSub = 'AIRPORT';
  let currLoc = depIcao;
  let currEntry: RawNotamEntry | null = null;
  let currLines: string[] = [];

  const flushEntry = () => {
    if (currEntry && currLines.length > 0) {
      currEntry.raw_text = currLines.join('\n').trim();
      if (currEntry.raw_text) rawNotams.push(currEntry);
    }
    currEntry = null;
    currLines = [];
  };

  for (let pIdx = 0; pIdx < pages.length; pIdx++) {
    const pg = pages[pIdx];
    if (/\[\s*NOTAM\s*\]|LIDO-NOTAM-BULLETIN/i.test(pg)) {
      inNotamSection = true;
    }
    if (!inNotamSection) continue;

    const lines = pg.split('\n');
    for (const rawLine of lines) {
      const l = rawLine.trim();
      if (!l) continue;
      if (/^-\s*Not for real world navigation/i.test(l)) continue;
      if (/^\d{1,3}$/.test(l)) continue;
      if (/Page\s+\d+$/i.test(l) && l.includes('/')) continue;
      if (/^={5,}$/.test(l) || /^-{5,}$/.test(l)) continue;
      if (/END OF LIDO-NOTAM-BULLETIN/i.test(l)) {
        flushEntry();
        inNotamSection = false;
        break;
      }

      if (
        /^(DEPARTURE AIRPORT|DESTINATION AIRPORT|DESTINATION ALTERNATE|ETOPS SUITABLE|EXTENDED AREA|AREA ENROUTE|CREW ALERT|CREW BULLETIN)/i.test(
          l
        )
      ) {
        flushEntry();
        currMajor = l;
        continue;
      }

      const subM = l.match(/^\+{4,}\s*([A-Z0-9/&\s-]+?)\s*\+{4,}$/);
      if (subM) {
        flushEntry();
        currSub = subM[1].trim();
        continue;
      }

      const locAp = l.match(/^([A-Z]{4})\/([A-Z0-9]{3})\s+[A-Z]/);
      const locFir = l.match(/^([A-Z]{4})\s+[A-Z][A-Z\s-]+(?:FIR|UIR)\b/);
      if (locAp) {
        flushEntry();
        currLoc = locAp[1];
        continue;
      }
      if (locFir) {
        flushEntry();
        currLoc = locFir[1];
        continue;
      }

      if (
        /^(Please see section|NIL|LIDO-NOTAM-BULLETIN|VALID:\s*\d{10}|ROUTE:|OFP-NR:|\[\s*(NOTAM|Company NOTAM)\s*\])$/i.test(
          l
        ) ||
        /^Please see section/i.test(l)
      ) {
        continue;
      }

      const idM = l.match(/^([A-Z]{1,2}\d{3,4}\/\d{2}|\d{2}\/\d{3})(?:\s+VALID:\s*(.+))?$/);
      if (idM && idM[1]) {
        flushEntry();
        currEntry = {
          notam_id: idM[1],
          valid_header: idM[2] ? idM[2].trim() : null,
          major_section: currMajor,
          sub_section: currSub,
          location_icao: currLoc,
          pdf_page: pIdx + 1,
          raw_text: '',
        };
        continue;
      }

      if (currEntry) {
        currLines.push(l);
      }
    }
  }
  flushEntry();

  // 5. Build Antimeridian-Safe Unified Seamless Corridor Polygons (Zero Overlapping Circles!)
  const unifiedRings = buildUnifiedCorridorPolygons(waypoints, 20);
  const corridorFeatures = unifiedRings.map((ring, idx) => ({
    type: 'Feature',
    properties: {
      ident: `${depIcao}-${destIcao}-${idx + 1}`,
      radius_nm: 20,
      unified: true,
    },
    geometry: {
      type: 'Polygon',
      coordinates: [ring],
    },
  }));

  // Deduplicate identical NOTAMs by ID + raw text prefix
  const seenNotamIds = new Map<string, number>();
  const keptNotams: ParsedNotam[] = [];
  const filteredNotams: ParsedNotam[] = [];
  const threatCounts: Record<ThreatLevel, number> = {
    CRITICAL: 0,
    WARNING: 0,
    INFO: 0,
    IRRELEVANT: 0,
  };
  const reasonCounts: Record<string, number> = {};

  for (const raw of rawNotams) {
    const dupCount = seenNotamIds.get(raw.notam_id) || 0;
    seenNotamIds.set(raw.notam_id, dupCount + 1);
    const uniqueId = dupCount === 0 ? raw.notam_id : `${raw.notam_id} (${raw.location_icao})`;

    const upper = raw.raw_text.toUpperCase();
    const category = classifyCategory(raw.raw_text, raw.sub_section);
    const { translation, impactSummary } = translateNotamPlainEnglish(raw.raw_text, raw.location_icao);
    const { lowerFt, upperFt } = extractAltitudeBounds(raw.raw_text);
    const coords = extractCoordinatesFromText(raw.raw_text);
    const radNm = extractRadiusNm(raw.raw_text);

    // Build 3D Geometry (note: multi-circle NOTAMs like "1. ... CIRCLE RADIUS ... 2. ..." stay CIRCLE, never bogus triangles!)
    let geomType: ParsedNotam['geometry_3d']['type'] = 'FIR_SECTOR_OR_ROUTE';
    let geojson: any = null;
    let centerCoord: Coordinate2D | null = null;
    let pointCoord: Coordinate2D | null = null;
    const isCircleText = /\bRADIUS\b|\bCIRCLE\b/.test(upper);

    if (coords.length >= 1 && radNm !== null && isCircleText) {
      geomType = 'CIRCLE';
      centerCoord = coords[0];
      geojson = { type: 'Polygon', coordinates: [makeCircleRing(coords[0].lat, coords[0].lon, radNm)] };
    } else if (coords.length >= 3 && !isCircleText) {
      geomType = 'POLYGON';
      const ring = coords.map((c) => [c.lon, c.lat]);
      if (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1]) {
        ring.push([...ring[0]]);
      }
      geojson = { type: 'Polygon', coordinates: [ring] };
      const avgLat = coords.reduce((s, c) => s + c.lat, 0) / coords.length;
      const avgLon = coords.reduce((s, c) => s + c.lon, 0) / coords.length;
      centerCoord = { lat: avgLat, lon: avgLon };
    } else if (coords.length === 2 && /LINE/i.test(upper)) {
      geomType = 'LINE_CORRIDOR';
      const midLat = (coords[0].lat + coords[1].lat) / 2;
      const midLon = (coords[0].lon + coords[1].lon) / 2;
      centerCoord = { lat: midLat, lon: midLon };
      geojson = { type: 'Polygon', coordinates: [makeCircleRing(midLat, midLon, radNm || 3)] };
    } else if (coords.length >= 1) {
      geomType = 'POINT';
      pointCoord = coords[0];
      centerCoord = coords[0];
      geojson = { type: 'Polygon', coordinates: [makeCircleRing(coords[0].lat, coords[0].lon, 0.45)] };
    } else if (relevantAirportIcaos.has(raw.location_icao)) {
      geomType = 'AIRPORT_FACILITY';
      const apPt = airportCoords[raw.location_icao];
      if (apPt) {
        pointCoord = apPt;
        centerCoord = apPt;
        // Do NOT stack 35 identical airport polygons on the map; MapViewport renders a clean airport status marker instead!
        geojson = null;
      }
    }

    // Temporal evaluation window tailored to departure / destination / en-route
    const evalWinStart =
      raw.location_icao === depIcao
        ? new Date(depOffDate.getTime() - 40 * 60000)
        : raw.location_icao === destIcao
        ? new Date(lastWpTime.getTime() - 45 * 60000)
        : flightStartDate;
    const evalWinEnd =
      raw.location_icao === depIcao
        ? new Date(depOffDate.getTime() + 30 * 60000)
        : raw.location_icao === destIcao
        ? new Date(lastWpTime.getTime() + 45 * 60000)
        : flightEndDate;

    const temporal = evaluateTemporalActive(raw.raw_text, raw.valid_header, evalWinStart, evalWinEnd);

    // Compute closest point of approach (CPA) to the 4D flight trajectory
    let minLateralNm: number | null = null;
    let nearestWp: Waypoint3D = waypoints[0];

    if (centerCoord) {
      let bestDist = Infinity;
      for (let wi = 0; wi < waypoints.length - 1; wi++) {
        const d = pointToSegmentNm(
          centerCoord.lat,
          centerCoord.lon,
          waypoints[wi].lat,
          waypoints[wi].lon,
          waypoints[wi + 1].lat,
          waypoints[wi + 1].lon
        );
        if (d < bestDist) {
          bestDist = d;
          nearestWp =
            haversineNm(centerCoord.lat, centerCoord.lon, waypoints[wi].lat, waypoints[wi].lon) <=
            haversineNm(centerCoord.lat, centerCoord.lon, waypoints[wi + 1].lat, waypoints[wi + 1].lon)
              ? waypoints[wi]
              : waypoints[wi + 1];
        }
      }
      const effectiveRadius = radNm || 0;
      minLateralNm = Math.max(0, Number((bestDist - effectiveRadius).toFixed(1)));
    } else if (raw.location_icao === depIcao) {
      minLateralNm = 0;
      nearestWp = waypoints[0];
    } else if (raw.location_icao === destIcao) {
      minLateralNm = 0;
      nearestWp = waypoints[waypoints.length - 1];
    }

    const routeAltAtCpa = nearestWp.altitude_ft;
    const corridorWidthNm = nearestWp.phase === 'DEPARTURE' || nearestWp.phase === 'ARRIVAL' ? 12 : 20;
    const intersectsLateral = minLateralNm !== null ? minLateralNm <= corridorWidthNm : false;
    const verticalOverlap =
      geomType === 'AIRPORT_FACILITY' ||
      (upperFt >= Math.max(0, routeAltAtCpa - 2000) && lowerFt <= routeAltAtCpa + 2000);

    // Decide keep vs filter with strict aviation-grade precision
    let keep = true;
    let filterReason: ParsedNotam['filter_result']['filter_reason'] = 'RELEVANT_ACTIVE_THREAT';
    let threatLevel: ThreatLevel = 'INFO';
    let decisionSummary = '';

    const isForeignSecurityNoise =
      /SECURITY\s*-\s*HAZARDOUS SITUATION IN (LIBYA|NIGER|LEBANON|SAUDI|JORDAN|IRAQ|IRAN|YEMEN|SUDAN|SYRIA)|CONFLICT ZONES OUTSIDE GERMANY|JEDDAH FIR|TRIPOLI|NIAMEY|BEIRUT|AMMAN|RUSSIAN FEDERATION|BELARUS/.test(
        upper
      );
    const isAdminOrMinorGroundNoise =
      /TRIGGER NOTAM|AIRAC AIP AMDT|APPROACHING THE MAXIMUM NOTAM NUMBER|AIP GERMANY|AMEND PUBLICATIONS|OBSTACLE LIGHTS UNSERVICEABLE ON MULTIPLE POWER LINE|SHALL HAVE A LABEL READING|NO LONGER EXEMPT FROM THE OBLIGATION|GEMIL FLIP VAD|CHANGE OF DOMESTIC NOTAM NUMBERS|MARKING.*ERASED|PAINTED DIRECTION SIGN|SIDE-STRIPE-MARKING|CL-MARKING|ACFT-STAND-ID-SIGN|TAXIING-GUIDANCE-SIGN|APN-FLOOD-LGT|STOP-BAR-LGT|COMPASS AREA|VISUAL-DOCKING-GUIDANCE|PARKING STAND|SPOT \d+|REF AIP SUP.*\(CHANGE TO READ\)|MANDATORY INFO SIGN|LEAD OFF LIGHT|BIRD ACTIVITY|BIRD FLOCKS|EASTBOUND PACOTS|WESTBOUND PACOTS|CONDITIONAL ROUTE\(CDR/.test(
        upper
      );
    const isUnrelatedOverflyRouting =
      /OVERFLYING TFC\s+[A-Z]{4}\s+FIR|TFC ENTERING\s+[A-Z]{4}\s+FIR|INBD TFC TO\s+[A-Z]{4}\s+AD|SWB TFC\s+[A-Z]{4}|EB TFC\s+[A-Z]{4}/.test(
        upper
      ) &&
      !upper.includes(depIcao) &&
      !upper.includes(destIcao);
    const isLowUrbanActivity =
      /SEARCHLIGHT|LASER DISPLAY|FIREWORKS|FOUNTAIN|HOT AIR BALLOON|UAS|RPA|RPAS|UNMANNED ACFT|BLASTING/.test(upper);
    const isDistantObstLight =
      /OBST LGT U\/S|OBST DAY MARKING ERASED/.test(upper) &&
      upperFt <= 1200 &&
      (minLateralNm === null || minLateralNm > 2.5);

    if (!temporal.isActive) {
      keep = false;
      filterReason = 'TEMPORALLY_INACTIVE';
      threatLevel = 'IRRELEVANT';
      decisionSummary = `Filtered (Temporal): ${temporal.reason}`;
    } else if (isForeignSecurityNoise) {
      keep = false;
      filterReason = 'OUTSIDE_LATERAL_CORRIDOR';
      threatLevel = 'IRRELEVANT';
      decisionSummary = `Filtered (Lateral): Foreign conflict-zone/sanction FIR advisory outside ${depIcao}➔${destIcao} corridor.`;
    } else if (isUnrelatedOverflyRouting) {
      keep = false;
      filterReason = 'UNUSED_ROUTE_OR_FLOW_SECTOR';
      threatLevel = 'IRRELEVANT';
      decisionSummary = `Filtered (Unused Sector): FIR overflight routing directive not applicable to ${depIcao}➔${destIcao}.`;
    } else if (isAdminOrMinorGroundNoise) {
      keep = false;
      filterReason = 'UNUSED_ROUTE_OR_FLOW_SECTOR';
      threatLevel = 'IRRELEVANT';
      decisionSummary = `Filtered (Editorial / Minor Surface): Publication amendment, stand/paint marking, or routine advisory.`;
    } else if (isDistantObstLight) {
      keep = false;
      filterReason = 'BELOW_VERTICAL_CORRIDOR';
      threatLevel = 'IRRELEVANT';
      decisionSummary = `Filtered (Low Obstacle): Distant urban obstacle light (${upperFt} ft AMSL, ${minLateralNm ?? '?'} NM from route) below IFR approach surface.`;
    } else if (raw.sub_section === 'ROUTE' || raw.sub_section === 'WAYPOINT') {
      const mentioned = Array.from(usedRouteTokens).some(
        (tok) => tok.length >= 3 && new RegExp(`\\b${tok}\\b`).test(upper)
      );
      if (!mentioned) {
        keep = false;
        filterReason = 'UNUSED_ROUTE_OR_FLOW_SECTOR';
        threatLevel = 'IRRELEVANT';
        decisionSummary = `Filtered (Unused Route): Waypoint/Airway modification not on ${depIcao}➔${destIcao} planned route.`;
      } else {
        keep = true;
        threatLevel = 'WARNING';
        decisionSummary = `Kept (WARNING): Active route/navaid NOTAM intersects planned routing.`;
      }
    } else if (geomType !== 'AIRPORT_FACILITY' && centerCoord !== null) {
      // Explicit spatial geometry (POINT, CIRCLE, POLYGON, LINE_CORRIDOR) — ALWAYS enforce 4D spatial & vertical envelope!
      if (!intersectsLateral) {
        keep = false;
        filterReason = 'OUTSIDE_LATERAL_CORRIDOR';
        threatLevel = 'IRRELEVANT';
        decisionSummary = `Filtered (Lateral): ${minLateralNm} NM from route centerline (outside ±${corridorWidthNm} NM tube).`;
      } else if (isLowUrbanActivity && (upperFt <= 2500 || /SEARCHLIGHT|LASER/.test(upper)) && (minLateralNm ?? 0) > 2.5) {
        keep = false;
        filterReason = 'BELOW_VERTICAL_CORRIDOR';
        threatLevel = 'IRRELEVANT';
        decisionSummary = `Filtered (Low-Alt Activity): Localized urban drone/fireworks/searchlight (${minLateralNm} NM from route) clear of IFR corridor.`;
      } else if (!verticalOverlap) {
        keep = false;
        filterReason = upperFt < routeAltAtCpa ? 'BELOW_VERTICAL_CORRIDOR' : 'ABOVE_VERTICAL_CORRIDOR';
        threatLevel = 'IRRELEVANT';
        decisionSummary = `Filtered (Vertical): Ceiling ${upperFt.toLocaleString()} ft safely separated from route altitude ${routeAltAtCpa.toLocaleString()} ft near ${nearestWp.ident}.`;
      } else {
        keep = true;
        threatLevel = /RADAR U\/S|GPS UNREL|DANGER|PROHIBITED|RESTRICTED|CRANE/.test(upper) ? 'WARNING' : 'INFO';
        decisionSummary = `Kept (${threatLevel}): Active 3D volume intersects flight corridor (${minLateralNm} NM from ${nearestWp.ident}, ${lowerFt}–${upperFt === 99999 ? 'UNL' : `${upperFt} ft`}).`;
      }
    } else if (geomType === 'AIRPORT_FACILITY' || relevantAirportIcaos.has(raw.location_icao)) {
      const isPrimaryAirport = raw.location_icao === depIcao || raw.location_icao === destIcao;
      const hitsPlannedDepRwy = raw.location_icao === depIcao && new RegExp(`\\b${depRwy}\\b`).test(upper);
      const hitsPlannedDestRwy = raw.location_icao === destIcao && new RegExp(`\\b${destRwy}\\b`).test(upper);

      // Filter routine non-critical taxiway/frequency clutter at distant alternates unless it's runway/ILS/ARFF/tower closure
      const isAlternateMinor =
        !isPrimaryAirport && !/RWY\s*\d{2}.*CLSD|ILS.*U\/S|ARFF.*NOT AVBL|TWR.*CLSD|RSC\s+\d{2}/.test(upper);

      if (isAlternateMinor) {
        keep = false;
        filterReason = 'UNUSED_ROUTE_OR_FLOW_SECTOR';
        threatLevel = 'IRRELEVANT';
        decisionSummary = `Filtered (Alternate Minor): Routine surface/navaid notice at alternate ${raw.location_icao}.`;
      } else if (
        /ARFF.*NOT AVBL/.test(upper) ||
        (isPrimaryAirport && /RWY\s*\d{2}[LRC]?(?:\/\d{2}[LRC]?)?\s+CLSD/.test(upper)) ||
        ((hitsPlannedDepRwy || hitsPlannedDestRwy) &&
          /CAT\s*II|CAT-2|DOWNGRADED TO CAT-1|ILS.*U\/S|RNP APCH.*SUSPENDED|RNP APCH.*NOT AUTH/.test(upper))
      ) {
        keep = true;
        threatLevel = 'CRITICAL';
        decisionSummary = `Kept (CRITICAL): Direct runway closure, planned approach downgrade, or ARFF outage at ${raw.location_icao}.`;
      } else if (/CLSD|U\/S|NOT AUTH|REDUCED SYSTEM CAPACITY|RSC\s+\d{2}|TWR HR|GPS SIGNAL INTERFERENCE/.test(upper)) {
        keep = true;
        threatLevel = 'WARNING';
        decisionSummary = `Kept (WARNING): Active operational constraint at ${raw.location_icao} during flight window.`;
      } else {
        keep = true;
        threatLevel = 'INFO';
        decisionSummary = `Kept (INFO): Active operational advisory at ${raw.location_icao}.`;
      }
    } else {
      // Unlocated FIR/Company text NOTAMs
      if (raw.major_section.includes('CREW ALERT')) {
        keep = true;
        threatLevel = 'INFO';
        decisionSummary = `Kept (INFO): Company Crew Alert.`;
      } else if (
        crossedFirs.has(raw.location_icao) &&
        /RADAR U\/S|GPS UNREL|MILITARY INVASION|REDUCED SYSTEM CAPACITY/.test(upper)
      ) {
        keep = true;
        threatLevel = 'WARNING';
        decisionSummary = `Kept (WARNING): Active FIR operational warning in crossed FIR ${raw.location_icao}.`;
      } else {
        keep = false;
        filterReason = 'UNUSED_ROUTE_OR_FLOW_SECTOR';
        threatLevel = 'IRRELEVANT';
        decisionSummary = `Filtered (FIR General): Non-intersecting regional FIR notice (${raw.location_icao}).`;
      }
    }

    threatCounts[threatLevel] += 1;
    reasonCounts[filterReason] = (reasonCounts[filterReason] || 0) + 1;

    const evaluated: ParsedNotam = {
      notam_id: uniqueId,
      valid_header: raw.valid_header,
      major_section: raw.major_section,
      sub_section: raw.sub_section,
      location_icao: raw.location_icao,
      pdf_page: raw.pdf_page,
      raw_text: raw.raw_text,
      plain_english_translation: translation,
      operational_impact_summary: impactSummary,
      category,
      geometry_3d: {
        type: geomType,
        coordinates: pointCoord,
        center: centerCoord,
        radius_nm: radNm,
        lower_limit_ft: lowerFt,
        upper_limit_ft: upperFt,
        lower_ft_amsl: lowerFt,
        upper_ft_amsl: upperFt,
        geojson,
      },
      filter_result: {
        keep_in_briefing: keep,
        is_relevant: keep,
        threat_level: threatLevel,
        filter_reason: filterReason,
        is_temporally_active: temporal.isActive,
        temporal_reason: temporal.reason,
        active_intervals_utc: [],
        min_lateral_distance_nm: minLateralNm,
        intersects_lateral_corridor: intersectsLateral,
        nearest_waypoint_ident: nearestWp.ident,
        route_altitude_at_cpa_ft: routeAltAtCpa,
        vertical_overlap: verticalOverlap,
        filter_decision_summary: decisionSummary,
      },
    };

    if (keep) keptNotams.push(evaluated);
    else filteredNotams.push(evaluated);
  }

  const sevRank: Record<ThreatLevel, number> = { CRITICAL: 0, WARNING: 1, INFO: 2, IRRELEVANT: 3 };
  keptNotams.sort((a, b) => sevRank[a.filter_result.threat_level] - sevRank[b.filter_result.threat_level]);

  // 6. Generate Compound Weather × NOTAM Alerts
  const compoundAlerts: CompoundRiskAlert[] = [];
  const destWx = airportWeatherSummary[destIcao];
  const destNotams = keptNotams.filter((n) => n.location_icao === destIcao);
  if (destWx && /SHRA|TSRA|RA|SN|BR|G\d{2}KT|OVC00|OVC01|BKN00/i.test(`${destWx.metar} ${destWx.taf}`)) {
    const rwyAlerts = destNotams.filter(
      (n) => n.category === 'RUNWAY' || n.category === 'APPROACH_ILS' || n.category === 'FLOW_CONTROL'
    );
    compoundAlerts.push({
      alert_id: `COMPOUND_${destIcao}_ARR`,
      airport_icao: destIcao,
      severity: rwyAlerts.some((n) => n.filter_result.threat_level === 'CRITICAL') ? 'CRITICAL' : 'WARNING',
      title: `${destIcao} Arrival Weather × Airport Facility Compound Risk`,
      weather_triggers: [
        destWx.metar ? `METAR: ${destWx.metar.slice(0, 120)}` : `${destIcao} adverse weather`,
        destWx.taf ? `TAF: ${destWx.taf.slice(0, 140)}` : '',
      ].filter(Boolean),
      notam_triggers:
        rwyAlerts.length > 0
          ? rwyAlerts.slice(0, 3).map((n) => `${n.notam_id}: ${n.operational_impact_summary}`)
          : ['Monitor destination runway surface conditions and ATC arrival capacity.'],
      operational_recommendation: `Verify factored wet/contaminated landing distance for ${destIcao} RWY ${destRwy} and ensure alternate (${altnIcao}) fuel reserve covers holding/EDCT delays.`,
      is_triggered: true,
    });
  }

  if (hazardFeatures.length > 0) {
    compoundAlerts.push({
      alert_id: 'COMPOUND_ENROUTE_SIGMET',
      airport_icao: `${depIcao}-${destIcao}`,
      severity: 'WARNING',
      title: `${hazardFeatures.filter((f) => f.geometry.type === 'Polygon').length} Active En-Route Weather SIGMET(s)`,
      weather_triggers: hazardFeatures
        .filter((f) => f.geometry.type === 'Polygon')
        .slice(0, 3)
        .map((f) => `${f.properties.name}: ${String(f.properties.raw_text || '').slice(0, 110)}`),
      notam_triggers: keptNotams
        .filter((n) => n.filter_result.threat_level === 'CRITICAL' || n.filter_result.threat_level === 'WARNING')
        .slice(0, 2)
        .map((n) => `${n.notam_id} (${n.location_icao}): ${n.operational_impact_summary}`),
      operational_recommendation:
        'Cross-check SIGMET severe turbulence altitude bands against planned step-climb flight levels.',
      is_triggered: true,
    });
  }

  const arffNotam = keptNotams.find((n) => /ARFF.*NOT AVBL/i.test(n.raw_text));
  if (arffNotam) {
    compoundAlerts.push({
      alert_id: `COMPOUND_${arffNotam.location_icao}_ARFF`,
      airport_icao: arffNotam.location_icao,
      severity: 'CRITICAL',
      title: `ETOPS En-Route Alternate ${arffNotam.location_icao}: ARFF Unavailable`,
      weather_triggers: [
        airportWeatherSummary[arffNotam.location_icao]?.metar || `ETOPS airport ${arffNotam.location_icao}`,
      ],
      notam_triggers: [`${arffNotam.notam_id}: ${arffNotam.plain_english_translation}`],
      operational_recommendation: `Confirm ETOPS suitability window for ${arffNotam.location_icao} against ARFF outage window (${arffNotam.valid_header || 'check NOTAM'}).`,
      is_triggered: true,
    });
  }

  const turnaroundDelay =
    (compoundAlerts.length > 0 ? 15 : 5) +
    (keptNotams.some((n) => n.category === 'FLOW_CONTROL') ? 12 : 0);
  const schedTurnaround = 65;
  const minReqTurnaround = /B78|B77|A35|A33|A38/.test(aircraftModel) ? 60 : 45;
  const availGround = schedTurnaround - turnaroundDelay;
  const netMargin = availGround - minReqTurnaround;

  const turnaroundAnalysis: TurnaroundAnalysis = {
    tail_registration: tailReg,
    aircraft_type: aircraftModel,
    scheduled_turnaround_minutes: schedTurnaround,
    minimum_required_turnaround_minutes: minReqTurnaround,
    total_expected_inbound_delay_minutes: turnaroundDelay,
    effective_ground_time_available_minutes: availGround,
    net_buffer_margin_minutes: netMargin,
    projected_outbound_delay_minutes: Math.max(0, -netMargin),
    risk_level:
      netMargin < -10
        ? 'HIGH_DELAY_PROPAGATION_RISK'
        : netMargin < 0
        ? 'MODERATE_BUFFER_EROSION'
        : 'ADEQUATE_TURNAROUND_BUFFER',
    delay_contributors: [
      {
        factor: `${destIcao} arrival weather & runway surface margin`,
        delay_minutes: compoundAlerts.length > 0 ? 15 : 5,
        source: 'OFP Weather Briefing',
      },
      ...(keptNotams.some((n) => n.category === 'FLOW_CONTROL')
        ? [
            {
              factor: `${destIcao} ATC reduced system capacity / radar restriction`,
              delay_minutes: 12,
              source: 'Active NOTAM Bulletin',
            },
          ]
        : []),
    ],
    mitigation_actions: [
      `Monitor ${destIcao} arrival ATFM restrictions and fuel margin for alternate ${altnIcao}.`,
    ],
  };

  const totalRaw = rawNotams.length;
  const filteredCount = filteredNotams.length;
  const reductionPct = totalRaw > 0 ? Number(((filteredCount / totalRaw) * 100).toFixed(2)) : 0;

  return {
    flight_metadata: {
      flight_number_iata: flightCallsign,
      flight_date: rawDate,
      departure: {
        icao: depIcao,
        iata: depIata,
        planned_runway: depRwy,
        std_out_hhmm: `${outHhmm.slice(0, 2)}:${outHhmm.slice(2, 4)}Z`,
      },
      destination: {
        icao: destIcao,
        iata: destIata,
        planned_runway: destRwy,
        on_hhmm: `${onHhmm.slice(0, 2)}:${onHhmm.slice(2, 4)}Z`,
      },
      alternate: {
        icao: altnIcao,
        planned_runway: altnRwy,
      },
      aircraft: {
        model: aircraftModel,
        tail_registration: tailReg,
        cruise_fl: maxFl || 350,
      },
      total_distance_nm: totalDistNm,
    },
    trajectory_4d: waypoints,
    filtering_statistics: {
      total_raw_notams: totalRaw,
      kept_relevant_notams: keptNotams.length,
      filtered_noise_notams: filteredCount,
      noise_reduction_percentage: reductionPct,
      threat_level_counts: threatCounts,
      filter_reason_breakdown: reasonCounts,
    },
    corridor_geojson_3d: {
      type: 'FeatureCollection',
      features: corridorFeatures,
    },
    corridor_merged_footprint: corridorFeatures[0]?.geometry || null,
    corridor_centerline_3d: null,
    kept_notams: keptNotams,
    filtered_notams: filteredNotams,
    golden_test_cases_count: 0,
    weather_analysis: {
      hazards_geojson: {
        type: 'FeatureCollection',
        features: hazardFeatures,
      },
      compound_risk_alerts: compoundAlerts,
      airport_weather_summary: airportWeatherSummary,
    },
    turnaround_analysis: turnaroundAnalysis,
    airport_runways_gis: {},
    upload_info: {
      filename,
      parsed_pages: pages.length,
      mode: 'OFFLINE_CLIENT_PDFJS_ENGINE',
    },
  };
}

export async function parseSimBriefPdfFileOffline(file: File) {
  const buf = await file.arrayBuffer();
  const pages = await extractPdfPagesText(buf);
  return parseSimBriefLidoPages(pages, file.name);
}

export function analyzeCustomNotamTextOffline(
  rawText: string,
  locationIcao: string,
  referenceTimeUtc: string
): ParsedNotam[] {
  const refDate = new Date(referenceTimeUtc);
  const validRef = Number.isNaN(refDate.getTime()) ? new Date() : refDate;
  const winStart = new Date(validRef.getTime() - 30 * 60000);
  const winEnd = new Date(validRef.getTime() + 45 * 60000);

  const lines = rawText.trim().split('\n');
  const blocks: Array<{ id: string; valid: string | null; lines: string[] }> = [];
  let curr: { id: string; valid: string | null; lines: string[] } = {
    id: 'CUSTOM01/26',
    valid: null,
    lines: [],
  };

  for (const line of lines) {
    const ls = line.trim();
    if (!ls) continue;
    const m = ls.match(/^([A-Z]{1,2}\d{3,4}\/\d{2}|\d{2}\/\d{3})(?:\s+VALID:\s*(.+))?$/);
    if (m && m[1]) {
      if (curr.lines.length > 0) blocks.push(curr);
      curr = { id: m[1], valid: m[2] || null, lines: [] };
    } else {
      curr.lines.push(ls);
    }
  }
  if (curr.lines.length > 0) blocks.push(curr);

  return blocks.map((b) => {
    const txt = b.lines.join('\n');
    const { translation, impactSummary } = translateNotamPlainEnglish(txt, locationIcao);
    const temporal = evaluateTemporalActive(txt, b.valid, winStart, winEnd);
    const { lowerFt, upperFt } = extractAltitudeBounds(txt);
    const coords = extractCoordinatesFromText(txt);
    const radNm = extractRadiusNm(txt);
    const upper = txt.toUpperCase();
    const level: ThreatLevel = !temporal.isActive
      ? 'IRRELEVANT'
      : /CLSD|CAT-1|CAT II|ARFF.*NOT AVBL/.test(upper)
      ? 'CRITICAL'
      : /U\/S|NOT AUTH|RESTRICTED|BLASTING/.test(upper)
      ? 'WARNING'
      : 'INFO';

    return {
      notam_id: b.id,
      valid_header: b.valid,
      major_section: 'CUSTOM SANDBOX',
      sub_section: 'CUSTOM',
      location_icao: locationIcao.toUpperCase(),
      pdf_page: 1,
      raw_text: txt,
      plain_english_translation: translation,
      operational_impact_summary: impactSummary,
      category: classifyCategory(txt, 'CUSTOM'),
      geometry_3d: {
        type: coords.length >= 3 ? 'POLYGON' : coords.length >= 1 && radNm ? 'CIRCLE' : coords.length >= 1 ? 'POINT' : 'AIRPORT_FACILITY',
        coordinates: coords[0] || null,
        center: coords[0] || null,
        radius_nm: radNm,
        lower_limit_ft: lowerFt,
        upper_limit_ft: upperFt,
        lower_ft_amsl: lowerFt,
        upper_ft_amsl: upperFt,
        geojson:
          coords.length >= 1
            ? { type: 'Polygon', coordinates: [makeCircleRing(coords[0].lat, coords[0].lon, radNm || 1.5)] }
            : null,
      },
      filter_result: {
        keep_in_briefing: temporal.isActive,
        is_relevant: temporal.isActive,
        threat_level: level,
        filter_reason: temporal.isActive ? 'RELEVANT_ACTIVE_THREAT' : 'TEMPORALLY_INACTIVE',
        is_temporally_active: temporal.isActive,
        temporal_reason: temporal.reason,
        active_intervals_utc: [],
        intersects_lateral_corridor: true,
        vertical_overlap: true,
        filter_decision_summary: impactSummary,
      },
    };
  });
}
