export interface GeoCoordinate {
  latitude: number;
  longitude: number;
}

/** Mapbox-ordered bounding box: [[neLng, neLat], [swLng, swLat]] */
export type MapboxBounds = [[number, number], [number, number]];

export interface BoundingBox {
  neLat: number;
  neLng: number;
  swLat: number;
  swLng: number;
}

export interface MapPinFeature {
  id: string;
  title: string;
  subtitle?: string;
  latitude: number;
  longitude: number;
  category: string;
  kind: 'place' | 'trip' | 'stop';
  orderNumber?: number;
  isSelected?: boolean;
}

const EARTH_RADIUS_KM = 6371;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/**
 * Computes great-circle Haversine distance in kilometers between two WGS-84 coordinates.
 */
export function haversineDistanceKm(a: GeoCoordinate, b: GeoCoordinate): number {
  const dLat = toRadians(b.latitude - a.latitude);
  const dLng = toRadians(b.longitude - a.longitude);
  const lat1 = toRadians(a.latitude);
  const lat2 = toRadians(b.latitude);

  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
  return Math.round(EARTH_RADIUS_KM * c * 10) / 10;
}

export function formatDistanceLabel(km: number): string {
  if (!Number.isFinite(km) || km < 0) {
    return '';
  }
  if (km < 1) {
    return `${Math.max(50, Math.round(km * 1000))} m away`;
  }
  if (km < 20) {
    return `${km.toFixed(1)} km away`;
  }
  return `${Math.round(km).toLocaleString()} km away`;
}

export function clampZoom(zoom: number, min = 2, max = 18): number {
  return Math.max(min, Math.min(max, Math.round(zoom * 10) / 10));
}

export function buildBoundsAroundPoint(
  center: GeoCoordinate,
  radiusKm = 25
): BoundingBox {
  const safeRadius = Math.max(1, Math.min(radiusKm, 500));
  const latDelta = safeRadius / 111.32;
  const cosLat = Math.max(0.2, Math.cos(toRadians(center.latitude)));
  const lngDelta = safeRadius / (111.32 * cosLat);

  return {
    neLat: Math.min(85, Number((center.latitude + latDelta).toFixed(5))),
    neLng: Math.min(180, Number((center.longitude + lngDelta).toFixed(5))),
    swLat: Math.max(-85, Number((center.latitude - latDelta).toFixed(5))),
    swLng: Math.max(-180, Number((center.longitude - lngDelta).toFixed(5))),
  };
}

export function computeBoundsFromPoints(
  points: readonly GeoCoordinate[],
  paddingDegrees = 0.08
): BoundingBox | null {
  if (points.length === 0) {
    return null;
  }

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;

  for (const point of points) {
    if (!Number.isFinite(point.latitude) || !Number.isFinite(point.longitude)) {
      continue;
    }
    if (point.latitude < minLat) minLat = point.latitude;
    if (point.latitude > maxLat) maxLat = point.latitude;
    if (point.longitude < minLng) minLng = point.longitude;
    if (point.longitude > maxLng) maxLng = point.longitude;
  }

  if (!Number.isFinite(minLat)) {
    return null;
  }

  return {
    neLat: Math.min(85, Number((maxLat + paddingDegrees).toFixed(5))),
    neLng: Math.min(180, Number((maxLng + paddingDegrees).toFixed(5))),
    swLat: Math.max(-85, Number((minLat - paddingDegrees).toFixed(5))),
    swLng: Math.max(-180, Number((minLng - paddingDegrees).toFixed(5))),
  };
}

export function toMapboxBounds(box: BoundingBox): MapboxBounds {
  return [
    [box.neLng, box.neLat],
    [box.swLng, box.swLat],
  ];
}

export function isPointInBounds(point: GeoCoordinate, box: BoundingBox): boolean {
  return (
    point.latitude >= box.swLat &&
    point.latitude <= box.neLat &&
    point.longitude >= box.swLng &&
    point.longitude <= box.neLng
  );
}

/**
 * Estimates vector tile count for a geographic bounding box across zoom levels [minZoom..maxZoom].
 * Used to give travelers transparent offline download size estimates before starting a download.
 */
export function estimateTileCount(box: BoundingBox, minZoom: number, maxZoom: number): number {
  const safeMin = Math.max(0, Math.min(minZoom, maxZoom));
  const safeMax = Math.min(16, Math.max(minZoom, maxZoom));
  let total = 0;

  const latToTileY = (lat: number, z: number): number => {
    const rad = toRadians(Math.max(-85.0511, Math.min(85.0511, lat)));
    const n = 2 ** z;
    return Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n);
  };

  const lngToTileX = (lng: number, z: number): number => {
    const n = 2 ** z;
    return Math.floor(((lng + 180) / 360) * n);
  };

  for (let z = safeMin; z <= safeMax; z += 1) {
    const x1 = lngToTileX(box.swLng, z);
    const x2 = lngToTileX(box.neLng, z);
    const y1 = latToTileY(box.neLat, z);
    const y2 = latToTileY(box.swLat, z);
    const cols = Math.abs(x2 - x1) + 1;
    const rows = Math.abs(y2 - y1) + 1;
    total += cols * rows;
  }

  return Math.max(1, total);
}

/**
 * Estimates Mapbox vector tile pack size in MB (approx ~32 KB per vector tile + style/glyph overhead).
 */
export function estimateOfflinePackSizeMb(
  box: BoundingBox,
  minZoom = 8,
  maxZoom = 14
): number {
  const tiles = estimateTileCount(box, minZoom, maxZoom);
  const mb = (tiles * 32) / 1024 + 1.8;
  return Math.round(mb * 10) / 10;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 KB';
  }
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function buildPlacesGeoJson(pins: readonly MapPinFeature[]) {
  return {
    type: 'FeatureCollection' as const,
    features: pins.map((pin) => ({
      type: 'Feature' as const,
      id: pin.id,
      properties: {
        id: pin.id,
        title: pin.title,
        subtitle: pin.subtitle ?? '',
        category: pin.category,
        kind: pin.kind,
        orderNumber: pin.orderNumber ?? 0,
        isSelected: Boolean(pin.isSelected),
      },
      geometry: {
        type: 'Point' as const,
        coordinates: [pin.longitude, pin.latitude] as [number, number],
      },
    })),
  };
}

export function buildTripRouteGeoJson(points: readonly GeoCoordinate[]) {
  if (points.length < 2) {
    return {
      type: 'FeatureCollection' as const,
      features: [] as {
        type: 'Feature';
        properties: Record<string, unknown>;
        geometry: { type: 'LineString'; coordinates: [number, number][] };
      }[],
    };
  }

  return {
    type: 'FeatureCollection' as const,
    features: [
      {
        type: 'Feature' as const,
        properties: {},
        geometry: {
          type: 'LineString' as const,
          coordinates: points.map((p) => [p.longitude, p.latitude] as [number, number]),
        },
      },
    ],
  };
}

export function buildBoundingBoxGeoJson(box: BoundingBox) {
  return {
    type: 'FeatureCollection' as const,
    features: [
      {
        type: 'Feature' as const,
        properties: {},
        geometry: {
          type: 'Polygon' as const,
          coordinates: [
            [
              [box.swLng, box.swLat],
              [box.neLng, box.swLat],
              [box.neLng, box.neLat],
              [box.swLng, box.neLat],
              [box.swLng, box.swLat],
            ],
          ],
        },
      },
    ],
  };
}
