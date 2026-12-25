// Compact 100%-offline dark aviation basemap GeoJSON (Japan & East Asia coastlines + 2° graticule)
// Guarantees immediate dark avionics map rendering in Electron/offline environments even without CartoDB tiles.

export interface SimpleGeoJSONFeature {
  type: 'Feature';
  properties: Record<string, any>;
  geometry: {
    type: 'Polygon' | 'LineString';
    coordinates: any;
  };
}

export interface SimpleGeoJSONCollection {
  type: 'FeatureCollection';
  features: SimpleGeoJSONFeature[];
}

export const JAPAN_LAND_GEOJSON: SimpleGeoJSONCollection = {
  type: 'FeatureCollection',
  features: [
    // Honshu (detailed around Osaka Bay / Kii Peninsula / Ise Bay / Izu / Tokyo Bay / Boso / Niigata)
    {
      type: 'Feature',
      properties: { name: 'Honshu' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [130.92, 33.95], [131.35, 34.00], [131.95, 33.95], [132.25, 34.18],
            [132.55, 34.35], [133.15, 34.42], [133.85, 34.55], [134.35, 34.72],
            [134.80, 34.65], [135.20, 34.68], [135.42, 34.66], [135.38, 34.46],
            [135.24, 34.36], [135.12, 34.25], [135.15, 34.00], [135.35, 33.68],
            [135.78, 33.44], [136.02, 33.68], [136.28, 34.02], [136.68, 34.28],
            [136.88, 34.48], [136.65, 34.72], [136.85, 35.05], [136.98, 34.78],
            [137.18, 34.65], [137.55, 34.68], [138.15, 34.60], [138.32, 34.92],
            [138.75, 35.12], [138.78, 34.72], [138.88, 34.60], [139.15, 34.95],
            [139.18, 35.25], [139.52, 35.30], [139.70, 35.18], [139.65, 35.42],
            [139.78, 35.56], [139.88, 35.66], [140.08, 35.62], [139.92, 35.35],
            [139.82, 35.10], [139.92, 34.92], [140.32, 35.12], [140.42, 35.45],
            [140.86, 35.72], [140.68, 36.15], [140.62, 36.55], [140.95, 37.05],
            [141.02, 37.68], [140.95, 38.20], [141.45, 38.40], [141.65, 39.00],
            [142.02, 39.65], [141.78, 40.25], [141.42, 40.75], [141.45, 41.38],
            [140.90, 41.52], [140.70, 41.05], [140.35, 41.22], [140.02, 40.75],
            [139.92, 40.05], [139.75, 39.40], [139.50, 38.65], [139.10, 37.98],
            [138.65, 37.45], [138.15, 37.15], [137.35, 36.85], [137.05, 37.35],
            [136.70, 37.28], [136.62, 36.70], [136.20, 36.25], [135.85, 35.65],
            [135.22, 35.72], [134.55, 35.62], [133.75, 35.52], [132.70, 35.42],
            [131.90, 34.78], [131.35, 34.42], [130.92, 34.18], [130.92, 33.95],
          ],
        ],
      },
    },
    // Shikoku
    {
      type: 'Feature',
      properties: { name: 'Shikoku' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [132.02, 33.35], [132.45, 33.52], [132.80, 34.05], [133.25, 34.02],
            [133.65, 34.22], [134.18, 34.35], [134.62, 34.18], [134.72, 33.82],
            [134.18, 33.25], [133.78, 33.52], [133.32, 33.35], [132.98, 32.75],
            [132.65, 32.95], [132.35, 33.22], [132.02, 33.35],
          ],
        ],
      },
    },
    // Kyushu
    {
      type: 'Feature',
      properties: { name: 'Kyushu' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [130.95, 33.92], [131.65, 33.65], [131.88, 33.22], [131.72, 32.65],
            [131.50, 31.95], [131.32, 31.42], [130.98, 31.12], [130.65, 31.02],
            [130.52, 31.42], [130.22, 31.35], [130.18, 31.85], [130.42, 32.35],
            [130.15, 32.62], [129.75, 32.78], [129.68, 33.25], [130.05, 33.55],
            [130.45, 33.72], [130.95, 33.92],
          ],
        ],
      },
    },
    // Hokkaido
    {
      type: 'Feature',
      properties: { name: 'Hokkaido' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [140.05, 41.45], [140.68, 41.75], [141.15, 41.80], [140.95, 42.32],
            [141.42, 42.58], [142.35, 42.40], [143.22, 41.95], [143.65, 42.65],
            [144.45, 42.95], [145.45, 43.35], [145.18, 43.95], [145.32, 44.32],
            [144.30, 44.02], [143.45, 44.38], [142.65, 44.95], [141.95, 45.50],
            [141.62, 45.35], [141.65, 44.45], [141.32, 43.55], [140.55, 43.28],
            [139.85, 42.65], [140.05, 41.45],
          ],
        ],
      },
    },
    // Awaji Island (Osaka Bay near RJBB)
    {
      type: 'Feature',
      properties: { name: 'Awaji' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [134.99, 34.61], [135.02, 34.48], [134.92, 34.30], [134.73, 34.21],
            [134.70, 34.33], [134.84, 34.50], [134.99, 34.61],
          ],
        ],
      },
    },
    // Sado Island (near RJSN Niigata)
    {
      type: 'Feature',
      properties: { name: 'Sado' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [138.48, 38.32], [138.52, 38.08], [138.30, 37.82], [138.22, 37.98],
            [138.35, 38.22], [138.48, 38.32],
          ],
        ],
      },
    },
    // Okinawa Main Island
    {
      type: 'Feature',
      properties: { name: 'Okinawa' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [128.25, 26.86], [128.32, 26.65], [128.05, 26.42], [127.82, 26.15],
            [127.65, 26.08], [127.66, 26.25], [127.80, 26.52], [128.10, 26.75],
            [128.25, 26.86],
          ],
        ],
      },
    },
    // Korean Peninsula (regional reference)
    {
      type: 'Feature',
      properties: { name: 'Korea' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [126.10, 34.70], [127.50, 34.85], [129.05, 35.12], [129.45, 35.95],
            [129.35, 37.05], [128.55, 38.25], [127.55, 39.20], [129.10, 40.60],
            [124.50, 40.60], [125.40, 38.70], [126.55, 37.45], [126.35, 36.05],
            [126.10, 34.70],
          ],
        ],
      },
    },
  ],
};

function buildGraticuleGeoJSON(): SimpleGeoJSONCollection {
  const features: SimpleGeoJSONFeature[] = [];
  // Vertical meridians (124E to 148E every 2 deg)
  for (let lon = 124; lon <= 148; lon += 2) {
    features.push({
      type: 'Feature',
      properties: { axis: 'lon', value: lon },
      geometry: {
        type: 'LineString',
        coordinates: [
          [lon, 24],
          [lon, 46],
        ],
      },
    });
  }
  // Horizontal parallels (24N to 46N every 2 deg)
  for (let lat = 24; lat <= 46; lat += 2) {
    features.push({
      type: 'Feature',
      properties: { axis: 'lat', value: lat },
      geometry: {
        type: 'LineString',
        coordinates: [
          [124, lat],
          [148, lat],
        ],
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

export const AVIATION_GRATICULE_GEOJSON: SimpleGeoJSONCollection = buildGraticuleGeoJSON();

/** Global 15-degree Lat/Lon Graticule for 3D Globe & World Aviation Charts (highlights Equator & 180° Date Line). */
export function buildGlobalGraticuleGeoJSON(stepDeg = 15): SimpleGeoJSONCollection {
  const features: SimpleGeoJSONFeature[] = [];

  // Meridians (-180 to 180)
  for (let lon = -180; lon <= 180; lon += stepDeg) {
    const coords: number[][] = [];
    for (let lat = -85; lat <= 85; lat += 5) {
      coords.push([lon, lat]);
    }
    const kind =
      Math.abs(lon) === 180 ? 'antimeridian' : lon === 0 ? 'prime' : 'meridian';
    features.push({
      type: 'Feature',
      properties: {
        kind,
        axis: 'lon',
        value: lon,
        label:
          lon === 0
            ? '0°'
            : Math.abs(lon) === 180
            ? '180° IDL'
            : lon > 0
            ? `${lon}°E`
            : `${Math.abs(lon)}°W`,
      },
      geometry: {
        type: 'LineString',
        coordinates: coords,
      },
    });
  }

  // Parallels (-75 to 75)
  for (let lat = -75; lat <= 75; lat += stepDeg) {
    const coords: number[][] = [];
    for (let lon = -180; lon <= 180; lon += 5) {
      coords.push([lon, lat]);
    }
    const kind = lat === 0 ? 'equator' : 'parallel';
    features.push({
      type: 'Feature',
      properties: {
        kind,
        axis: 'lat',
        value: lat,
        label: lat === 0 ? '0° EQ' : lat > 0 ? `${lat}°N` : `${Math.abs(lat)}°S`,
      },
      geometry: {
        type: 'LineString',
        coordinates: coords,
      },
    });
  }

  return { type: 'FeatureCollection', features };
}

export const GLOBAL_GRATICULE_GEOJSON: SimpleGeoJSONCollection = buildGlobalGraticuleGeoJSON(15);

export const OFFLINE_DARK_AVIATION_STYLE: any = {
  version: 8,
  name: 'AVIATOR Offline Dark Avionics Basemap',
  sources: {
    'aviator-graticule': {
      type: 'geojson',
      data: AVIATION_GRATICULE_GEOJSON,
    },
    'aviator-land': {
      type: 'geojson',
      data: JAPAN_LAND_GEOJSON,
    },
  },
  layers: [
    {
      id: 'aviator-ocean-bg',
      type: 'background',
      paint: {
        'background-color': '#09090b',
      },
    },
    {
      id: 'aviator-graticule-lines',
      type: 'line',
      source: 'aviator-graticule',
      paint: {
        'line-color': 'rgba(100, 210, 255, 0.08)',
        'line-width': 1,
      },
    },
    {
      id: 'aviator-land-fill',
      type: 'fill',
      source: 'aviator-land',
      paint: {
        'fill-color': '#161922',
        'fill-opacity': 1,
      },
    },
    {
      id: 'aviator-land-outline',
      type: 'line',
      source: 'aviator-land',
      paint: {
        'line-color': '#2e374d',
        'line-width': 1.2,
      },
    },
  ],
};
