export type MapStyleKey = 'streets' | 'outdoors' | 'satellite' | 'dark';

export type MapStyleProvider = 'mapbox' | 'open-vector';

export type ConfiguredMapStyleProvider = 'auto' | MapStyleProvider;

export interface MapboxStyleOption {
  id: MapStyleKey;
  label: string;
  styleUrl: string;
}

export const MAPBOX_STYLE_OPTIONS: readonly MapboxStyleOption[] = [
  {
    id: 'streets',
    label: 'Streets',
    styleUrl: 'mapbox://styles/mapbox/streets-v12',
  },
  {
    id: 'outdoors',
    label: 'Outdoors',
    styleUrl: 'mapbox://styles/mapbox/outdoors-v12',
  },
  {
    id: 'satellite',
    label: 'Satellite',
    styleUrl: 'mapbox://styles/mapbox/satellite-streets-v12',
  },
  {
    id: 'dark',
    label: 'Night',
    styleUrl: 'mapbox://styles/mapbox/dark-v11',
  },
] as const;

/**
 * Mapbox GL Style Spec v8 JSON for high-resolution Esri World Imagery + place labels,
 * paired with OpenFreeMap glyphs so SymbolLayer pin labels render cleanly with zero API key.
 */
export const OPEN_SATELLITE_STYLE_JSON = JSON.stringify({
  version: 8,
  name: 'Taravel Satellite',
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {
    'esri-world-imagery': {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      maxzoom: 18,
      attribution: 'Imagery © Esri',
    },
    'esri-world-labels': {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      maxzoom: 18,
    },
  },
  layers: [
    {
      id: 'esri-imagery-layer',
      type: 'raster',
      source: 'esri-world-imagery',
    },
    {
      id: 'esri-labels-layer',
      type: 'raster',
      source: 'esri-world-labels',
    },
  ],
});

/**
 * Free, zero-API-key Mapbox Style Spec v8 styles backed by OpenFreeMap, CARTO, and Esri.
 * Used automatically whenever `EXPO_PUBLIC_MAPBOX_TOKEN` is revoked/unbilled (HTTP 401/403)
 * or when `EXPO_PUBLIC_MAP_STYLE_PROVIDER=open` is configured.
 */
export const OPEN_VECTOR_STYLE_OPTIONS: readonly MapboxStyleOption[] = [
  {
    id: 'streets',
    label: 'Streets',
    styleUrl: 'https://tiles.openfreemap.org/styles/liberty',
  },
  {
    id: 'outdoors',
    label: 'Outdoors',
    styleUrl: 'https://tiles.openfreemap.org/styles/bright',
  },
  {
    id: 'satellite',
    label: 'Satellite',
    styleUrl: OPEN_SATELLITE_STYLE_JSON,
  },
  {
    id: 'dark',
    label: 'Night',
    styleUrl: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
  },
] as const;

export function resolveMapStyleUrl(
  styleKey: MapStyleKey,
  provider: MapStyleProvider = 'mapbox'
): string {
  const catalog = provider === 'open-vector' ? OPEN_VECTOR_STYLE_OPTIONS : MAPBOX_STYLE_OPTIONS;
  return catalog.find((option) => option.id === styleKey)?.styleUrl ?? catalog[0].styleUrl;
}

/**
 * Offline pack downloads require a remote style URL rather than inline JSON.
 * For open-vector satellite mode, falls back to OpenFreeMap's Liberty vector style URL.
 */
export function resolveOfflineMapStyleUrl(
  styleKey: MapStyleKey,
  provider: MapStyleProvider = 'mapbox'
): string {
  const resolved = resolveMapStyleUrl(styleKey, provider);
  if (resolved.trim().startsWith('{')) {
    return OPEN_VECTOR_STYLE_OPTIONS[0].styleUrl;
  }
  return resolved;
}

export function parseConfiguredMapStyleProvider(
  raw: string | undefined | null
): ConfiguredMapStyleProvider {
  const normalized = (raw ?? '').trim().toLowerCase();
  if (
    normalized === 'open' ||
    normalized === 'open-vector' ||
    normalized === 'openfreemap' ||
    normalized === 'osm'
  ) {
    return 'open-vector';
  }
  if (normalized === 'mapbox') {
    return 'mapbox';
  }
  return 'auto';
}

/**
 * Detects Mapbox token authorization / billing errors (401 TokenRevoked, 402, 403 Unauthorized)
 * while deliberately excluding transient offline/DNS errors so Airplane Mode doesn't trip auth failover.
 */
export function isMapboxStyleAuthError(message: string | undefined | null): boolean {
  if (!message) {
    return false;
  }
  return (
    /http\s+status\s+code\s*(401|402|403)\b/i.test(message) ||
    /\bstatus\s*[:=]?\s*(401|402|403)\b/i.test(message) ||
    /\b(tokenrevoked|tokeninvalid|unauthorized|forbidden)\b/i.test(message) ||
    /invalid\s+access\s+token/i.test(message) ||
    /access\s+token.*(invalid|expired|revoked|missing)/i.test(message)
  );
}

/**
 * Detects expected offline / network interruption log messages from Mapbox GL
 * so going offline never triggers noisy red LogBox errors.
 */
export function isTransientMapboxNetworkError(message: string | undefined | null): boolean {
  if (!message) {
    return false;
  }
  return (
    /unable to resolve host/i.test(message) ||
    /network is unreachable/i.test(message) ||
    /failed to connect/i.test(message) ||
    /\b(enetunreach|eai_again|etimedout|econnreset)\b/i.test(message) ||
    /timed?\s*out/i.test(message) ||
    /no address associated with hostname/i.test(message) ||
    /request failed due to a permanent error:\s*canceled/i.test(message) ||
    /connection\s+(reset|aborted|closed)/i.test(message)
  );
}
