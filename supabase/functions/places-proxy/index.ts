import { createClient } from 'npm:@supabase/supabase-js@2';

/**
 * Authenticated multi-provider Places proxy engineered for 10,000+ concurrent travelers:
 * - Keeps all API keys strictly server-side (GOOGLE_PLACES_API_KEY, GEOAPIFY_API_KEY)
 * - Automatic provider fallback chain:
 *     1. Google Places API (New) — used if GOOGLE_PLACES_API_KEY is configured
 *     2. Geoapify Places & Geocoding — primary no-card provider when GEOAPIFY_API_KEY is configured
 *     3. Photon (Komoot) + OpenStreetMap Overpass + Nominatim — always-on zero-key fallback & failover
 * - Validates every authenticated user via Supabase Auth JWT
 * - Enforces atomic per-user sliding-window rate limits (`check_and_increment_rate_limit`)
 * - Serves popular searches and place details from shared Postgres/PostGIS `places_cache`
 *   to eliminate redundant upstream API calls under heavy concurrent traffic
 * - Applies strict `X-Goog-FieldMask` headers when Google Places is enabled
 */

const GOOGLE_PLACES_BASE = 'https://places.googleapis.com/v1';
const GEOAPIFY_BASE = 'https://api.geoapify.com';
const PHOTON_BASE = 'https://photon.komoot.io/api/';
const NOMINATIM_LOOKUP_BASE = 'https://nominatim.openstreetmap.org/lookup';
const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
] as const;

const OSM_USER_AGENT = 'TaravelTravelApp/1.0 (+https://github.com/taravel)';
const UPSTREAM_TIMEOUT_MS = 10_000;
const OVERPASS_TIMEOUT_MS = 9_500;
const MAX_QUERY_LENGTH = 160;
const MAX_PLACE_ID_LENGTH = 300;
const RATE_LIMIT_WINDOW_SECONDS = 600;
const RATE_LIMIT_MAX_SEARCH = 60;
const RATE_LIMIT_MAX_DETAILS = 40;

const CACHE_TTL_MS = {
  autocomplete: 6 * 60 * 60 * 1000, // 6 hours
  text_search: 24 * 60 * 60 * 1000, // 24 hours
  nearby: 12 * 60 * 60 * 1000, // 12 hours
  details: 7 * 24 * 60 * 60 * 1000, // 7 days
} as const;

const EMPTY_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes for empty results

type ProxyAction = 'autocomplete' | 'text_search' | 'nearby' | 'details';
type PlaceProvider =
  | 'google_places'
  | 'geoapify'
  | 'osm_photon'
  | 'osm_overpass'
  | 'osm_nominatim';

interface NormalizedPlace {
  id: string;
  googlePlaceId: string;
  name: string;
  formattedAddress: string;
  shortAddress: string;
  latitude: number;
  longitude: number;
  category: string;
  types: string[];
  rating: number | null;
  userRatingCount: number | null;
  priceLevel: string | null;
  openNow: boolean | null;
  summary: string | null;
  websiteUri: string | null;
  phoneNumber: string | null;
  source: PlaceProvider;
}

interface NormalizedSuggestion {
  placeId: string;
  mainText: string;
  secondaryText: string;
  fullText: string;
  types: string[];
  place?: NormalizedPlace;
}

interface ProviderExecutionResult {
  provider: PlaceProvider;
  payload: Record<string, unknown>;
  cacheLat: number | null;
  cacheLng: number | null;
  cachePlaceId: string | null;
  hasResults: boolean;
}

function getCorsHeaders(req: Request): Record<string, string> {
  const allowedOriginsEnv = Deno.env.get('ALLOWED_ORIGINS');
  const requestOrigin = req.headers.get('Origin');

  let allowOrigin = '*';
  if (allowedOriginsEnv) {
    const allowedOrigins = allowedOriginsEnv
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean);
    if (requestOrigin && allowedOrigins.includes(requestOrigin)) {
      allowOrigin = requestOrigin;
    } else if (allowedOrigins.length > 0) {
      allowOrigin = allowedOrigins[0];
    }
  }

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

function jsonResponse(
  body: Record<string, unknown>,
  corsHeaders: Record<string, string>,
  status = 200,
  extraHeaders?: Record<string, string>
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, ...(extraHeaders ?? {}), 'Content-Type': 'application/json' },
  });
}

function normalizeQuery(input: string): string {
  return input.trim().toLowerCase().replace(/\s+/g, ' ');
}

function roundCoord(value: number, precision = 2): number {
  const factor = 10 ** precision;
  return Math.round(value * factor) / factor;
}

function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function inferCategoryFromTypes(types: string[]): string {
  const joined = types.join(' ').toLowerCase();
  if (
    joined.includes('beach') ||
    joined.includes('island') ||
    joined.includes('resort') ||
    joined.includes('coast')
  ) {
    return 'beach';
  }
  if (joined.includes('cafe') || joined.includes('coffee') || joined.includes('bakery')) {
    return 'cafe';
  }
  if (
    joined.includes('restaurant') ||
    joined.includes('food') ||
    joined.includes('catering') ||
    joined.includes('bar') ||
    joined.includes('pub')
  ) {
    return 'food';
  }
  if (
    joined.includes('lodging') ||
    joined.includes('accommodation') ||
    joined.includes('hotel') ||
    joined.includes('hostel') ||
    joined.includes('guest_house') ||
    joined.includes('motel')
  ) {
    return 'stay';
  }
  if (
    joined.includes('park') ||
    joined.includes('mountain') ||
    joined.includes('peak') ||
    joined.includes('natural') ||
    joined.includes('nature') ||
    joined.includes('waterfall') ||
    joined.includes('forest') ||
    joined.includes('volcano') ||
    joined.includes('lake')
  ) {
    return 'nature';
  }
  if (
    joined.includes('airport') ||
    joined.includes('transit') ||
    joined.includes('public_transport') ||
    joined.includes('ferry') ||
    joined.includes('station')
  ) {
    return 'transport';
  }
  if (
    joined.includes('shopping') ||
    joined.includes('commercial') ||
    joined.includes('market') ||
    joined.includes('mall')
  ) {
    return 'shopping';
  }
  return 'sightseeing';
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function buildShortAddress(parts: Array<string | undefined | null>): string {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    const trimmed = (part ?? '').trim();
    if (!trimmed) {
      continue;
    }
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(trimmed);
    }
  }
  return unique.join(', ');
}

function sanitizePlaceId(rawId: string): string {
  return rawId.slice(0, MAX_PLACE_ID_LENGTH);
}

function normalizeGooglePlace(raw: Record<string, unknown>): NormalizedPlace | null {
  const placeId = asString(raw.id);
  const displayName = asString(asRecord(raw.displayName)?.text);
  const location = asRecord(raw.location);
  const latitude = asNumber(location?.latitude);
  const longitude = asNumber(location?.longitude);

  if (!placeId || !displayName || latitude === null || longitude === null) {
    return null;
  }

  const types = Array.isArray(raw.types)
    ? raw.types.filter((entry): entry is string => typeof entry === 'string')
    : [];
  const formattedAddress = asString(raw.formattedAddress);
  const shortAddress = asString(raw.shortFormattedAddress) || formattedAddress;
  const openNowValue = asRecord(raw.regularOpeningHours)?.openNow;
  const summaryText = asRecord(raw.editorialSummary)?.text;
  const safeId = sanitizePlaceId(placeId);

  return {
    id: `gp:${safeId}`,
    googlePlaceId: safeId,
    name: displayName,
    formattedAddress,
    shortAddress,
    latitude,
    longitude,
    category: inferCategoryFromTypes(types),
    types,
    rating: asNumber(raw.rating),
    userRatingCount: asNumber(raw.userRatingCount),
    priceLevel: asString(raw.priceLevel) || null,
    openNow: typeof openNowValue === 'boolean' ? openNowValue : null,
    summary: typeof summaryText === 'string' ? summaryText : null,
    websiteUri: asString(raw.websiteUri) || null,
    phoneNumber: asString(raw.nationalPhoneNumber) || null,
    source: 'google_places',
  };
}

function normalizeGeoapifyFeature(feature: Record<string, unknown>): NormalizedPlace | null {
  const props = asRecord(feature.properties);
  const geom = asRecord(feature.geometry);
  if (!props) {
    return null;
  }

  const coords = Array.isArray(geom?.coordinates) ? geom.coordinates : [];
  const longitude = asNumber(props.lon) ?? asNumber(coords[0]);
  const latitude = asNumber(props.lat) ?? asNumber(coords[1]);
  if (latitude === null || longitude === null) {
    return null;
  }

  const rawPlaceId = asString(props.place_id);
  const name =
    asString(props.name) ||
    asString(props.address_line1) ||
    asString(props.city) ||
    asString(props.county) ||
    asString(props.state) ||
    asString(props.formatted);
  if (!name) {
    return null;
  }

  const formattedAddress =
    asString(props.formatted) ||
    buildShortAddress([
      asString(props.address_line1),
      asString(props.address_line2),
      asString(props.city),
      asString(props.state),
      asString(props.country),
    ]);
  const shortAddress =
    asString(props.address_line2) ||
    buildShortAddress([
      asString(props.suburb) || asString(props.district),
      asString(props.city) || asString(props.county),
      asString(props.state),
      asString(props.country),
    ]) ||
    formattedAddress;

  const categories: string[] = [];
  if (Array.isArray(props.categories)) {
    for (const entry of props.categories) {
      if (typeof entry === 'string' && entry.trim()) {
        categories.push(entry.trim());
      }
    }
  }
  const singleCategory = asString(props.category);
  if (singleCategory && !categories.includes(singleCategory)) {
    categories.push(singleCategory);
  }
  const resultType = asString(props.result_type);
  if (resultType && !categories.includes(resultType)) {
    categories.push(resultType);
  }

  const datasourceRaw = asRecord(asRecord(props.datasource)?.raw);
  const contact = asRecord(props.contact);
  const websiteUri =
    asString(props.website) ||
    asString(contact?.website) ||
    asString(datasourceRaw?.website) ||
    asString(datasourceRaw?.['contact:website']) ||
    null;
  const phoneNumber =
    asString(contact?.phone) ||
    asString(props.phone) ||
    asString(datasourceRaw?.phone) ||
    asString(datasourceRaw?.['contact:phone']) ||
    null;
  const openingHours =
    asString(props.opening_hours) || asString(datasourceRaw?.opening_hours) || '';
  const description =
    asString(props.description) || asString(datasourceRaw?.description) || '';
  const summary =
    description ||
    (openingHours ? `Hours: ${openingHours}` : null);

  const prefixedPlaceId = rawPlaceId
    ? sanitizePlaceId(`geoapify:${rawPlaceId}`)
    : sanitizePlaceId(`geoapify:${roundCoord(latitude, 5)}_${roundCoord(longitude, 5)}`);

  return {
    id: prefixedPlaceId,
    googlePlaceId: prefixedPlaceId,
    name,
    formattedAddress,
    shortAddress,
    latitude,
    longitude,
    category: inferCategoryFromTypes(categories),
    types: categories.slice(0, 8),
    rating: null,
    userRatingCount: null,
    priceLevel: null,
    openNow: null,
    summary,
    websiteUri,
    phoneNumber,
    source: 'geoapify',
  };
}

function normalizePhotonFeature(feature: Record<string, unknown>): NormalizedPlace | null {
  const props = asRecord(feature.properties);
  const geom = asRecord(feature.geometry);
  if (!props || !geom) {
    return null;
  }

  const coords = Array.isArray(geom.coordinates) ? geom.coordinates : [];
  const longitude = asNumber(coords[0]);
  const latitude = asNumber(coords[1]);
  if (latitude === null || longitude === null) {
    return null;
  }

  const name =
    asString(props.name) ||
    asString(props.street) ||
    asString(props.locality) ||
    asString(props.city) ||
    asString(props.state);
  if (!name) {
    return null;
  }

  const osmType = asString(props.osm_type).toUpperCase();
  const osmId = props.osm_id !== undefined && props.osm_id !== null ? String(props.osm_id) : '';
  const placeId =
    (osmType === 'N' || osmType === 'W' || osmType === 'R') && /^\d+$/.test(osmId)
      ? sanitizePlaceId(`osm:${osmType}${osmId}`)
      : sanitizePlaceId(`osm:pt_${roundCoord(latitude, 5)}_${roundCoord(longitude, 5)}`);

  const streetPart = buildShortAddress([asString(props.housenumber), asString(props.street)]);
  const shortAddress = buildShortAddress([
    asString(props.district) || asString(props.locality),
    asString(props.city) || asString(props.county),
    asString(props.state),
    asString(props.country),
  ]);
  const formattedAddress =
    buildShortAddress([
      streetPart,
      asString(props.district) || asString(props.locality),
      asString(props.city) || asString(props.county),
      asString(props.state),
      asString(props.country),
    ]) || name;

  const types = [
    asString(props.osm_key),
    asString(props.osm_value),
    asString(props.type),
  ].filter(Boolean);

  return {
    id: placeId,
    googlePlaceId: placeId,
    name,
    formattedAddress,
    shortAddress: shortAddress || formattedAddress,
    latitude,
    longitude,
    category: inferCategoryFromTypes(types),
    types,
    rating: null,
    userRatingCount: null,
    priceLevel: null,
    openNow: null,
    summary: null,
    websiteUri: null,
    phoneNumber: null,
    source: 'osm_photon',
  };
}

function normalizeOverpassElement(el: Record<string, unknown>): NormalizedPlace | null {
  const tags = asRecord(el.tags);
  if (!tags) {
    return null;
  }

  const name = asString(tags['name:en']) || asString(tags.name);
  if (!name) {
    return null;
  }

  const center = asRecord(el.center);
  const latitude = asNumber(el.lat) ?? asNumber(center?.lat);
  const longitude = asNumber(el.lon) ?? asNumber(center?.lon);
  if (latitude === null || longitude === null) {
    return null;
  }

  const rawType = asString(el.type).toLowerCase();
  const osmPrefix = rawType === 'node' ? 'N' : rawType === 'way' ? 'W' : rawType === 'relation' ? 'R' : '';
  const osmId = el.id !== undefined && el.id !== null ? String(el.id) : '';
  const placeId =
    osmPrefix && /^\d+$/.test(osmId)
      ? sanitizePlaceId(`osm:${osmPrefix}${osmId}`)
      : sanitizePlaceId(`osm:pt_${roundCoord(latitude, 5)}_${roundCoord(longitude, 5)}`);

  const types = [
    asString(tags.tourism),
    asString(tags.natural),
    asString(tags.amenity),
    asString(tags.leisure),
    asString(tags.shop),
    asString(tags.historic),
  ].filter(Boolean);

  const street = buildShortAddress([asString(tags['addr:housenumber']), asString(tags['addr:street'])]);
  const shortAddress =
    buildShortAddress([
      asString(tags['addr:suburb']) || asString(tags['addr:barangay']),
      asString(tags['addr:city']) || asString(tags['addr:municipality']),
      asString(tags['addr:province']) || asString(tags['addr:state']),
    ]) ||
    types[0]?.replace(/_/g, ' ') ||
    'Nearby point of interest';
  const formattedAddress =
    buildShortAddress([
      street,
      asString(tags['addr:suburb']) || asString(tags['addr:barangay']),
      asString(tags['addr:city']) || asString(tags['addr:municipality']),
      asString(tags['addr:province']) || asString(tags['addr:state']),
      asString(tags['addr:country']),
    ]) || shortAddress;

  const websiteUri = asString(tags.website) || asString(tags['contact:website']) || null;
  const phoneNumber = asString(tags.phone) || asString(tags['contact:phone']) || null;
  const openingHours = asString(tags.opening_hours);
  const description = asString(tags.description) || asString(tags.cuisine);
  const summary =
    description ||
    (openingHours ? `Hours: ${openingHours}` : null);

  return {
    id: placeId,
    googlePlaceId: placeId,
    name,
    formattedAddress,
    shortAddress,
    latitude,
    longitude,
    category: inferCategoryFromTypes(types),
    types,
    rating: null,
    userRatingCount: null,
    priceLevel: null,
    openNow: null,
    summary,
    websiteUri,
    phoneNumber,
    source: 'osm_overpass',
  };
}

function normalizeNominatimEntry(raw: Record<string, unknown>, requestedPlaceId: string): NormalizedPlace | null {
  const latitude = asNumber(raw.lat);
  const longitude = asNumber(raw.lon);
  if (latitude === null || longitude === null) {
    return null;
  }

  const address = asRecord(raw.address);
  const extratags = asRecord(raw.extratags);
  const namedetails = asRecord(raw.namedetails);

  const displayName = asString(raw.display_name);
  const name =
    asString(namedetails?.['name:en']) ||
    asString(raw.name) ||
    asString(namedetails?.name) ||
    displayName.split(',')[0]?.trim();
  if (!name) {
    return null;
  }

  const shortAddress =
    buildShortAddress([
      asString(address?.suburb) || asString(address?.village) || asString(address?.town),
      asString(address?.city) || asString(address?.municipality),
      asString(address?.state) || asString(address?.province),
      asString(address?.country),
    ]) || displayName;

  const types = [
    asString(raw.category),
    asString(raw.type),
    asString(raw.addresstype),
  ].filter(Boolean);

  const websiteUri =
    asString(extratags?.website) || asString(extratags?.['contact:website']) || null;
  const phoneNumber =
    asString(extratags?.phone) || asString(extratags?.['contact:phone']) || null;
  const openingHours = asString(extratags?.opening_hours);
  const description = asString(extratags?.description);
  const summary =
    description || (openingHours ? `Hours: ${openingHours}` : null);

  const safeId = sanitizePlaceId(requestedPlaceId);
  return {
    id: safeId,
    googlePlaceId: safeId,
    name,
    formattedAddress: displayName || shortAddress,
    shortAddress,
    latitude,
    longitude,
    category: inferCategoryFromTypes(types),
    types,
    rating: null,
    userRatingCount: null,
    priceLevel: null,
    openNow: null,
    summary,
    websiteUri,
    phoneNumber,
    source: 'osm_nominatim',
  };
}

function placeToSuggestion(place: NormalizedPlace): NormalizedSuggestion {
  const secondaryText =
    place.shortAddress && place.shortAddress.toLowerCase() !== place.name.toLowerCase()
      ? place.shortAddress
      : place.formattedAddress !== place.name
        ? place.formattedAddress
        : '';
  return {
    placeId: place.googlePlaceId,
    mainText: place.name,
    secondaryText,
    fullText: secondaryText ? `${place.name}, ${secondaryText}` : place.name,
    types: place.types,
    place,
  };
}

function deduplicatePlaces(places: NormalizedPlace[], maxCount = 15): NormalizedPlace[] {
  const result: NormalizedPlace[] = [];
  const seen = new Set<string>();
  for (const place of places) {
    const key = `${place.name.toLowerCase()}|${roundCoord(place.latitude, 3)},${roundCoord(place.longitude, 3)}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(place);
    if (result.length >= maxCount) {
      break;
    }
  }
  return result;
}

function mapIncludedTypeToGeoapifyCategories(includedType?: string): string {
  switch (includedType) {
    case 'beach':
      return 'beach,natural.water';
    case 'restaurant':
    case 'food':
      return 'catering.restaurant,catering.fast_food';
    case 'cafe':
      return 'catering.cafe';
    case 'hotel':
    case 'stay':
      return 'accommodation.hotel,accommodation.hostel,accommodation.guest_house';
    case 'park':
    case 'nature':
      return 'leisure.park,natural,national_park';
    case 'tourist_attraction':
    case 'sightseeing':
      return 'tourism.attraction,tourism.sights,heritage';
    default:
      return 'tourism.attraction,tourism.sights,catering.restaurant,catering.cafe,accommodation.hotel,leisure.park,beach,natural';
  }
}

function buildOverpassNearbyQuery(
  latitude: number,
  longitude: number,
  radiusMeters: number,
  includedType?: string
): string {
  // Keep Overpass queries fast and gentle on public instances
  const clampedRadius = Math.min(15_000, Math.max(500, Math.round(radiusMeters)));
  const around = `(around:${clampedRadius},${latitude.toFixed(5)},${longitude.toFixed(5)})`;

  let clauses: string[];
  switch (includedType) {
    case 'beach':
      clauses = [
        `nw["name"]["natural"~"beach|bay|coastline"]${around};`,
        `nw["name"]["leisure"="beach_resort"]${around};`,
      ];
      break;
    case 'restaurant':
    case 'food':
      clauses = [`nw["name"]["amenity"~"restaurant|fast_food|food_court"]${around};`];
      break;
    case 'cafe':
      clauses = [`nw["name"]["amenity"="cafe"]${around};`];
      break;
    case 'hotel':
    case 'stay':
      clauses = [`nw["name"]["tourism"~"hotel|hostel|guest_house|resort|motel"]${around};`];
      break;
    case 'park':
    case 'nature':
      clauses = [
        `nw["name"]["leisure"~"park|nature_reserve|garden"]${around};`,
        `nw["name"]["natural"~"waterfall|peak|spring|cave_entrance"]${around};`,
      ];
      break;
    case 'tourist_attraction':
    case 'sightseeing':
      clauses = [
        `nw["name"]["tourism"~"attraction|viewpoint|museum|gallery|artwork"]${around};`,
        `nw["name"]["historic"~"monument|memorial|castle|fort|ruins"]${around};`,
      ];
      break;
    default:
      clauses = [
        `nw["name"]["tourism"~"attraction|viewpoint|museum|resort|hotel|hostel"]${around};`,
        `nw["name"]["natural"~"beach|waterfall|peak"]${around};`,
        `nw["name"]["amenity"~"restaurant|cafe"]${around};`,
        `nw["name"]["leisure"~"park|nature_reserve"]${around};`,
      ];
      break;
  }

  return `[out:json][timeout:8];(${clauses.join('')});out center 30;`;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = UPSTREAM_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function executeGooglePlaces(params: {
  action: ProxyAction;
  apiKey: string;
  query: string;
  placeId: string;
  sessionToken?: string;
  latitude: number | null;
  longitude: number | null;
  radiusMeters: number;
  includedType?: string;
  regionCode: string;
}): Promise<ProviderExecutionResult> {
  const {
    action,
    apiKey,
    query,
    placeId,
    sessionToken,
    latitude,
    longitude,
    radiusMeters,
    includedType,
    regionCode,
  } = params;

  if (action === 'autocomplete') {
    const reqBody: Record<string, unknown> = {
      input: query,
      includedRegionCodes: [regionCode],
      languageCode: 'en',
    };
    if (sessionToken) {
      reqBody.sessionToken = sessionToken;
    }
    if (latitude !== null && longitude !== null) {
      reqBody.locationBias = {
        circle: {
          center: { latitude, longitude },
          radius: radiusMeters,
        },
      };
    }

    const upstream = await fetchWithTimeout(`${GOOGLE_PLACES_BASE}/places:autocomplete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask':
          'suggestions.placePrediction.placeId,suggestions.placePrediction.text.text,suggestions.placePrediction.structuredFormat.mainText.text,suggestions.placePrediction.structuredFormat.secondaryText.text,suggestions.placePrediction.types',
      },
      body: JSON.stringify(reqBody),
    });

    if (!upstream.ok) {
      const detail = await upstream.text().catch(() => '');
      throw new Error(`Google autocomplete ${upstream.status}: ${detail.slice(0, 200)}`);
    }

    const data = (await upstream.json()) as {
      suggestions?: Array<{ placePrediction?: Record<string, unknown> }>;
    };

    const suggestions: NormalizedSuggestion[] = [];
    for (const item of data.suggestions ?? []) {
      const pred = item.placePrediction;
      if (!pred || typeof pred.placeId !== 'string') {
        continue;
      }
      const structured = pred.structuredFormat as
        | { mainText?: { text?: string }; secondaryText?: { text?: string } }
        | undefined;
      const fullText =
        typeof (pred.text as { text?: unknown } | undefined)?.text === 'string'
          ? (pred.text as { text: string }).text
          : '';
      const mainText = structured?.mainText?.text || fullText;
      const secondaryText = structured?.secondaryText?.text || '';
      const types = Array.isArray(pred.types)
        ? pred.types.filter((t): t is string => typeof t === 'string')
        : [];
      suggestions.push({
        placeId: pred.placeId,
        mainText,
        secondaryText,
        fullText: fullText || [mainText, secondaryText].filter(Boolean).join(', '),
        types,
      });
    }

    return {
      provider: 'google_places',
      payload: { suggestions },
      cacheLat: latitude,
      cacheLng: longitude,
      cachePlaceId: null,
      hasResults: suggestions.length > 0,
    };
  }

  if (action === 'text_search') {
    const reqBody: Record<string, unknown> = {
      textQuery: query,
      languageCode: 'en',
      regionCode,
      maxResultCount: 15,
    };
    if (latitude !== null && longitude !== null) {
      reqBody.locationBias = {
        circle: {
          center: { latitude, longitude },
          radius: radiusMeters,
        },
      };
    }

    const upstream = await fetchWithTimeout(`${GOOGLE_PLACES_BASE}/places:searchText`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask':
          'places.id,places.displayName,places.formattedAddress,places.shortFormattedAddress,places.location,places.types,places.rating,places.userRatingCount,places.priceLevel,places.regularOpeningHours.openNow,places.editorialSummary',
      },
      body: JSON.stringify(reqBody),
    });

    if (!upstream.ok) {
      const detail = await upstream.text().catch(() => '');
      throw new Error(`Google text_search ${upstream.status}: ${detail.slice(0, 200)}`);
    }

    const data = (await upstream.json()) as { places?: Array<Record<string, unknown>> };
    const places = (data.places ?? [])
      .map(normalizeGooglePlace)
      .filter((entry): entry is NormalizedPlace => entry !== null);

    return {
      provider: 'google_places',
      payload: { places },
      cacheLat: latitude ?? places[0]?.latitude ?? null,
      cacheLng: longitude ?? places[0]?.longitude ?? null,
      cachePlaceId: null,
      hasResults: places.length > 0,
    };
  }

  if (action === 'nearby') {
    const reqBody: Record<string, unknown> = {
      maxResultCount: 15,
      languageCode: 'en',
      locationRestriction: {
        circle: {
          center: { latitude, longitude },
          radius: radiusMeters,
        },
      },
      includedTypes: includedType
        ? [includedType]
        : ['tourist_attraction', 'restaurant', 'cafe', 'hotel', 'park'],
    };

    const upstream = await fetchWithTimeout(`${GOOGLE_PLACES_BASE}/places:searchNearby`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask':
          'places.id,places.displayName,places.formattedAddress,places.shortFormattedAddress,places.location,places.types,places.rating,places.userRatingCount,places.priceLevel,places.regularOpeningHours.openNow,places.editorialSummary',
      },
      body: JSON.stringify(reqBody),
    });

    if (!upstream.ok) {
      const detail = await upstream.text().catch(() => '');
      throw new Error(`Google nearby ${upstream.status}: ${detail.slice(0, 200)}`);
    }

    const data = (await upstream.json()) as { places?: Array<Record<string, unknown>> };
    const places = (data.places ?? [])
      .map(normalizeGooglePlace)
      .filter((entry): entry is NormalizedPlace => entry !== null);

    return {
      provider: 'google_places',
      payload: { places },
      cacheLat: latitude,
      cacheLng: longitude,
      cachePlaceId: null,
      hasResults: places.length > 0,
    };
  }

  // details
  const rawGoogleId = placeId.startsWith('gp:') ? placeId.slice(3) : placeId;
  const detailsUrl = new URL(`${GOOGLE_PLACES_BASE}/places/${encodeURIComponent(rawGoogleId)}`);
  if (sessionToken) {
    detailsUrl.searchParams.set('sessionToken', sessionToken);
  }

  const upstream = await fetchWithTimeout(detailsUrl.toString(), {
    method: 'GET',
    headers: {
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask':
        'id,displayName,formattedAddress,shortFormattedAddress,location,types,rating,userRatingCount,priceLevel,regularOpeningHours.openNow,editorialSummary,websiteUri,nationalPhoneNumber',
    },
  });

  if (!upstream.ok) {
    const detail = await upstream.text().catch(() => '');
    throw new Error(`Google details ${upstream.status}: ${detail.slice(0, 200)}`);
  }

  const data = (await upstream.json()) as Record<string, unknown>;
  const place = normalizeGooglePlace(data);

  return {
    provider: 'google_places',
    payload: { place },
    cacheLat: place?.latitude ?? latitude,
    cacheLng: place?.longitude ?? longitude,
    cachePlaceId: place?.googlePlaceId ?? placeId,
    hasResults: Boolean(place),
  };
}

async function executeGeoapify(params: {
  action: ProxyAction;
  apiKey: string;
  query: string;
  placeId: string;
  latitude: number | null;
  longitude: number | null;
  radiusMeters: number;
  includedType?: string;
  regionCode: string;
}): Promise<ProviderExecutionResult> {
  const {
    action,
    apiKey,
    query,
    placeId,
    latitude,
    longitude,
    radiusMeters,
    includedType,
    regionCode,
  } = params;

  if (action === 'autocomplete' || action === 'text_search') {
    const endpoint =
      action === 'autocomplete'
        ? `${GEOAPIFY_BASE}/v1/geocode/autocomplete`
        : `${GEOAPIFY_BASE}/v1/geocode/search`;
    const url = new URL(endpoint);
    url.searchParams.set('text', query);
    url.searchParams.set('lang', 'en');
    url.searchParams.set('limit', action === 'autocomplete' ? '8' : '15');
    if (latitude !== null && longitude !== null) {
      url.searchParams.set('bias', `proximity:${longitude},${latitude}`);
    } else if (regionCode) {
      url.searchParams.set('bias', `countrycode:${regionCode.toLowerCase()}`);
    }
    url.searchParams.set('apiKey', apiKey);

    const upstream = await fetchWithTimeout(url.toString(), { method: 'GET' });
    if (!upstream.ok) {
      const detail = await upstream.text().catch(() => '');
      throw new Error(`Geoapify ${action} ${upstream.status}: ${detail.slice(0, 200)}`);
    }

    const data = (await upstream.json()) as { features?: Array<Record<string, unknown>> };
    const places = deduplicatePlaces(
      (data.features ?? [])
        .map(normalizeGeoapifyFeature)
        .filter((entry): entry is NormalizedPlace => entry !== null),
      action === 'autocomplete' ? 8 : 15
    );

    if (action === 'autocomplete') {
      const suggestions = places.map(placeToSuggestion);
      return {
        provider: 'geoapify',
        payload: { suggestions },
        cacheLat: latitude ?? places[0]?.latitude ?? null,
        cacheLng: longitude ?? places[0]?.longitude ?? null,
        cachePlaceId: null,
        hasResults: suggestions.length > 0,
      };
    }

    return {
      provider: 'geoapify',
      payload: { places },
      cacheLat: latitude ?? places[0]?.latitude ?? null,
      cacheLng: longitude ?? places[0]?.longitude ?? null,
      cachePlaceId: null,
      hasResults: places.length > 0,
    };
  }

  if (action === 'nearby') {
    const url = new URL(`${GEOAPIFY_BASE}/v2/places`);
    url.searchParams.set('categories', mapIncludedTypeToGeoapifyCategories(includedType));
    url.searchParams.set('filter', `circle:${longitude},${latitude},${radiusMeters}`);
    url.searchParams.set('bias', `proximity:${longitude},${latitude}`);
    url.searchParams.set('limit', '15');
    url.searchParams.set('lang', 'en');
    url.searchParams.set('apiKey', apiKey);

    const upstream = await fetchWithTimeout(url.toString(), { method: 'GET' });
    if (!upstream.ok) {
      const detail = await upstream.text().catch(() => '');
      throw new Error(`Geoapify nearby ${upstream.status}: ${detail.slice(0, 200)}`);
    }

    const data = (await upstream.json()) as { features?: Array<Record<string, unknown>> };
    const places = deduplicatePlaces(
      (data.features ?? [])
        .map(normalizeGeoapifyFeature)
        .filter((entry): entry is NormalizedPlace => entry !== null),
      15
    );

    return {
      provider: 'geoapify',
      payload: { places },
      cacheLat: latitude,
      cacheLng: longitude,
      cachePlaceId: null,
      hasResults: places.length > 0,
    };
  }

  // details
  const rawId = placeId.startsWith('geoapify:') ? placeId.slice('geoapify:'.length) : placeId;
  const url = new URL(`${GEOAPIFY_BASE}/v2/place-details`);
  url.searchParams.set('id', rawId);
  url.searchParams.set('features', 'details');
  url.searchParams.set('lang', 'en');
  url.searchParams.set('apiKey', apiKey);

  const upstream = await fetchWithTimeout(url.toString(), { method: 'GET' });
  if (!upstream.ok) {
    const detail = await upstream.text().catch(() => '');
    throw new Error(`Geoapify details ${upstream.status}: ${detail.slice(0, 200)}`);
  }

  const data = (await upstream.json()) as { features?: Array<Record<string, unknown>> };
  const firstFeature = data.features?.[0];
  const place = firstFeature ? normalizeGeoapifyFeature(firstFeature) : null;

  return {
    provider: 'geoapify',
    payload: { place },
    cacheLat: place?.latitude ?? latitude,
    cacheLng: place?.longitude ?? longitude,
    cachePlaceId: place?.googlePlaceId ?? placeId,
    hasResults: Boolean(place),
  };
}

async function executePhotonOrOsm(params: {
  action: ProxyAction;
  query: string;
  placeId: string;
  latitude: number | null;
  longitude: number | null;
  radiusMeters: number;
  includedType?: string;
  regionCode: string;
}): Promise<ProviderExecutionResult> {
  const {
    action,
    query,
    placeId,
    latitude,
    longitude,
    radiusMeters,
    includedType,
    regionCode,
  } = params;

  if (action === 'autocomplete' || action === 'text_search') {
    const url = new URL(PHOTON_BASE);
    url.searchParams.set('q', query);
    url.searchParams.set('limit', action === 'autocomplete' ? '8' : '15');
    url.searchParams.set('lang', 'en');
    if (latitude !== null && longitude !== null) {
      url.searchParams.set('lat', latitude.toFixed(5));
      url.searchParams.set('lon', longitude.toFixed(5));
    } else if (regionCode === 'PH') {
      // Gentle bias toward the Philippines while still returning international cities accurately
      url.searchParams.set('lat', '12.8797');
      url.searchParams.set('lon', '121.7740');
      url.searchParams.set('location_bias_scale', '0.1');
    }

    const upstream = await fetchWithTimeout(url.toString(), {
      method: 'GET',
      headers: {
        'User-Agent': OSM_USER_AGENT,
        Accept: 'application/json',
      },
    });
    if (!upstream.ok) {
      const detail = await upstream.text().catch(() => '');
      throw new Error(`Photon ${action} ${upstream.status}: ${detail.slice(0, 200)}`);
    }

    const data = (await upstream.json()) as { features?: Array<Record<string, unknown>> };
    const places = deduplicatePlaces(
      (data.features ?? [])
        .map(normalizePhotonFeature)
        .filter((entry): entry is NormalizedPlace => entry !== null),
      action === 'autocomplete' ? 8 : 15
    );

    if (action === 'autocomplete') {
      const suggestions = places.map(placeToSuggestion);
      return {
        provider: 'osm_photon',
        payload: { suggestions },
        cacheLat: latitude ?? places[0]?.latitude ?? null,
        cacheLng: longitude ?? places[0]?.longitude ?? null,
        cachePlaceId: null,
        hasResults: suggestions.length > 0,
      };
    }

    return {
      provider: 'osm_photon',
      payload: { places },
      cacheLat: latitude ?? places[0]?.latitude ?? null,
      cacheLng: longitude ?? places[0]?.longitude ?? null,
      cachePlaceId: null,
      hasResults: places.length > 0,
    };
  }

  if (action === 'nearby') {
    if (latitude === null || longitude === null) {
      throw new Error('Coordinates are required for Overpass nearby search.');
    }

    const overpassQuery = buildOverpassNearbyQuery(latitude, longitude, radiusMeters, includedType);
    let lastError: Error | null = null;

    for (const endpoint of OVERPASS_ENDPOINTS) {
      try {
        const upstream = await fetchWithTimeout(
          endpoint,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
              'User-Agent': OSM_USER_AGENT,
              Accept: 'application/json',
            },
            body: `data=${encodeURIComponent(overpassQuery)}`,
          },
          OVERPASS_TIMEOUT_MS
        );

        if (!upstream.ok) {
          const detail = await upstream.text().catch(() => '');
          lastError = new Error(`Overpass ${upstream.status}: ${detail.slice(0, 200)}`);
          continue;
        }

        const data = (await upstream.json()) as { elements?: Array<Record<string, unknown>> };
        const normalized = (data.elements ?? [])
          .map(normalizeOverpassElement)
          .filter((entry): entry is NormalizedPlace => entry !== null)
          .sort(
            (a, b) =>
              haversineDistanceKm(latitude, longitude, a.latitude, a.longitude) -
              haversineDistanceKm(latitude, longitude, b.latitude, b.longitude)
          );
        const places = deduplicatePlaces(normalized, 15);

        return {
          provider: 'osm_overpass',
          payload: { places },
          cacheLat: latitude,
          cacheLng: longitude,
          cachePlaceId: null,
          hasResults: places.length > 0,
        };
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
      }
    }

    throw lastError ?? new Error('All Overpass mirrors failed.');
  }

  // details via Nominatim OSM ID lookup (e.g. osm:N12345, osm:W67890, osm:R111)
  const osmMatch = /^osm:([NWR]\d+)$/i.exec(placeId);
  if (!osmMatch) {
    return {
      provider: 'osm_nominatim',
      payload: { place: null },
      cacheLat: latitude,
      cacheLng: longitude,
      cachePlaceId: placeId,
      hasResults: false,
    };
  }

  const osmIdParam = osmMatch[1].toUpperCase();
  const url = new URL(NOMINATIM_LOOKUP_BASE);
  url.searchParams.set('osm_ids', osmIdParam);
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('addressdetails', '1');
  url.searchParams.set('extratags', '1');
  url.searchParams.set('namedetails', '1');

  const upstream = await fetchWithTimeout(url.toString(), {
    method: 'GET',
    headers: {
      'User-Agent': OSM_USER_AGENT,
      'Accept-Language': 'en',
      Accept: 'application/json',
    },
  });
  if (!upstream.ok) {
    const detail = await upstream.text().catch(() => '');
    throw new Error(`Nominatim details ${upstream.status}: ${detail.slice(0, 200)}`);
  }

  const entries = (await upstream.json()) as Array<Record<string, unknown>>;
  const place = entries[0] ? normalizeNominatimEntry(entries[0], placeId) : null;

  return {
    provider: 'osm_nominatim',
    payload: { place },
    cacheLat: place?.latitude ?? latitude,
    cacheLng: place?.longitude ?? longitude,
    cachePlaceId: place?.googlePlaceId ?? placeId,
    hasResults: Boolean(place),
  };
}

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, corsHeaders, 405);
  }

  try {
    // 1. Authenticate caller via Supabase Auth JWT
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return jsonResponse({ error: 'Missing Authorization header' }, corsHeaders, 401);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const supabaseServiceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !supabaseAnonKey) {
      return jsonResponse({ error: 'Server configuration error' }, corsHeaders, 500);
    }

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const {
      data: { user },
      error: authError,
    } = await userClient.auth.getUser();

    if (authError || !user) {
      return jsonResponse({ error: 'Unauthorized' }, corsHeaders, 401);
    }

    const adminClient = supabaseServiceRoleKey
      ? createClient(supabaseUrl, supabaseServiceRoleKey)
      : null;

    // 2. Parse & validate request body
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const action = body?.action as ProxyAction | undefined;
    if (
      action !== 'autocomplete' &&
      action !== 'text_search' &&
      action !== 'nearby' &&
      action !== 'details'
    ) {
      return jsonResponse(
        { error: 'Invalid action. Expected autocomplete, text_search, nearby, or details.' },
        corsHeaders,
        400
      );
    }

    const query = typeof body?.query === 'string' ? body.query.trim() : '';
    const placeId = typeof body?.placeId === 'string' ? body.placeId.trim() : '';
    const sessionToken =
      typeof body?.sessionToken === 'string' ? body.sessionToken.trim().slice(0, 128) : undefined;
    const latitude =
      typeof body?.latitude === 'number' && Number.isFinite(body.latitude) ? body.latitude : null;
    const longitude =
      typeof body?.longitude === 'number' && Number.isFinite(body.longitude)
        ? body.longitude
        : null;
    const radiusMeters =
      typeof body?.radiusMeters === 'number' && Number.isFinite(body.radiusMeters)
        ? Math.min(50_000, Math.max(500, Math.round(body.radiusMeters)))
        : 15_000;
    const includedType =
      typeof body?.includedType === 'string' && /^[a-z_]{2,48}$/.test(body.includedType)
        ? body.includedType
        : undefined;
    const regionCode =
      typeof body?.regionCode === 'string' && /^[A-Z]{2}$/.test(body.regionCode.toUpperCase())
        ? body.regionCode.toUpperCase()
        : 'PH';

    if (
      (action === 'autocomplete' || action === 'text_search') &&
      (!query || query.length > MAX_QUERY_LENGTH)
    ) {
      return jsonResponse(
        { error: `query is required and must be ${MAX_QUERY_LENGTH} characters or fewer.` },
        corsHeaders,
        400
      );
    }

    if (
      action === 'details' &&
      (!placeId || !/^[A-Za-z0-9_.:-]{4,300}$/.test(placeId))
    ) {
      return jsonResponse({ error: 'Valid placeId is required.' }, corsHeaders, 400);
    }

    if (
      action === 'nearby' &&
      (latitude === null || longitude === null || Math.abs(latitude) > 90 || Math.abs(longitude) > 180)
    ) {
      return jsonResponse(
        { error: 'Valid latitude and longitude are required for nearby search.' },
        corsHeaders,
        400
      );
    }

    // 3. Build deterministic shared cache key so concurrent users share hot queries
    const normalizedQ = normalizeQuery(query);
    const coordBucket =
      latitude !== null && longitude !== null
        ? `${roundCoord(latitude, 2)},${roundCoord(longitude, 2)}`
        : 'any';
    const cacheKey =
      action === 'details'
        ? `v2:details:${placeId}`
        : action === 'nearby'
          ? `v2:nearby:${coordBucket}:${Math.round(radiusMeters / 1000)}km:${includedType ?? 'all'}`
          : `v2:${action}:${regionCode}:${coordBucket}:${normalizedQ}`;

    // 4. Serve from shared Postgres `places_cache` BEFORE burning upstream quota or rate limit
    if (adminClient) {
      const { data: cached } = await adminClient
        .from('places_cache')
        .select('payload_json, expires_at, hit_count')
        .eq('cache_key', cacheKey)
        .gt('expires_at', new Date().toISOString())
        .maybeSingle();

      if (cached?.payload_json) {
        // Best-effort hit counter increment (non-blocking)
        void adminClient
          .from('places_cache')
          .update({
            hit_count: Number(cached.hit_count ?? 1) + 1,
            updated_at: new Date().toISOString(),
          })
          .eq('cache_key', cacheKey);

        return jsonResponse(
          {
            ...(cached.payload_json as Record<string, unknown>),
            cached: true,
            configured: true,
          },
          corsHeaders
        );
      }
    }

    // 5. Enforce per-user rate limit on cache misses
    if (adminClient) {
      const bucket = action === 'details' ? 'places_details' : 'places_search';
      const limit = action === 'details' ? RATE_LIMIT_MAX_DETAILS : RATE_LIMIT_MAX_SEARCH;
      const { data: rateResult } = await adminClient.rpc('check_and_increment_rate_limit', {
        p_user_id: user.id,
        p_bucket: bucket,
        p_limit: limit,
        p_window_seconds: RATE_LIMIT_WINDOW_SECONDS,
      });

      if (rateResult && rateResult.allowed === false) {
        const retryAfter = Number(rateResult.retry_after_seconds ?? 60);
        return jsonResponse(
          {
            error: 'Rate limit exceeded. Please wait before searching again.',
            retryAfterSeconds: retryAfter,
          },
          corsHeaders,
          429,
          { 'Retry-After': String(retryAfter) }
        );
      }
    }

    // 6. Execute multi-provider chain with automatic failover:
    //    Google Places (optional) -> Geoapify (primary no-card) -> Photon + OSM Overpass (always-on free fallback)
    const googleApiKey = Deno.env.get('GOOGLE_PLACES_API_KEY')?.trim() || '';
    const geoapifyApiKey = Deno.env.get('GEOAPIFY_API_KEY')?.trim() || '';

    const attempts: Array<() => Promise<ProviderExecutionResult>> = [];
    const baseParams = {
      action,
      query,
      placeId,
      sessionToken,
      latitude,
      longitude,
      radiusMeters,
      includedType,
      regionCode,
    };

    if (action === 'details') {
      if (placeId.startsWith('geoapify:')) {
        if (geoapifyApiKey) {
          attempts.push(() => executeGeoapify({ ...baseParams, apiKey: geoapifyApiKey }));
        }
      } else if (placeId.startsWith('osm:')) {
        attempts.push(() => executePhotonOrOsm(baseParams));
      } else {
        if (googleApiKey) {
          attempts.push(() => executeGooglePlaces({ ...baseParams, apiKey: googleApiKey }));
        }
        if (geoapifyApiKey) {
          attempts.push(() => executeGeoapify({ ...baseParams, apiKey: geoapifyApiKey }));
        }
        attempts.push(() => executePhotonOrOsm(baseParams));
      }
    } else {
      if (googleApiKey) {
        attempts.push(() => executeGooglePlaces({ ...baseParams, apiKey: googleApiKey }));
      }
      if (geoapifyApiKey) {
        attempts.push(() => executeGeoapify({ ...baseParams, apiKey: geoapifyApiKey }));
      }
      // Photon + OpenStreetMap Overpass always acts as automatic zero-key fallback & quota failover
      attempts.push(() => executePhotonOrOsm(baseParams));
    }

    if (attempts.length === 0) {
      return jsonResponse(
        {
          place: null,
          places: [],
          suggestions: [],
          cached: false,
          configured: true,
        },
        corsHeaders,
        200
      );
    }

    let finalResult: ProviderExecutionResult | null = null;
    const providerErrors: string[] = [];

    for (const runAttempt of attempts) {
      try {
        const result = await runAttempt();
        finalResult = result;
        if (result.hasResults) {
          break;
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        providerErrors.push(message);
        console.warn('places-proxy provider attempt failed, trying fallback:', message);
      }
    }

    if (!finalResult) {
      console.error('places-proxy all providers failed:', providerErrors.join(' | '));
      return jsonResponse(
        { error: 'All places providers are temporarily unavailable. Please try again.' },
        corsHeaders,
        502
      );
    }

    const payloadToCache: Record<string, unknown> = {
      ...finalResult.payload,
      provider: finalResult.provider,
    };

    // 7. Store result in shared Postgres/PostGIS cache for subsequent concurrent users
    if (adminClient) {
      const ttlMs = finalResult.hasResults ? CACHE_TTL_MS[action] : EMPTY_CACHE_TTL_MS;
      const expiresAt = new Date(Date.now() + ttlMs).toISOString();
      const nowIso = new Date().toISOString();
      const locationWkt =
        finalResult.cacheLat !== null && finalResult.cacheLng !== null
          ? `SRID=4326;POINT(${finalResult.cacheLng} ${finalResult.cacheLat})`
          : null;

      void adminClient.from('places_cache').upsert(
        {
          cache_key: cacheKey,
          cache_type: action,
          google_place_id: finalResult.cachePlaceId,
          query_normalized: normalizedQ || null,
          location: locationWkt,
          payload_json: payloadToCache,
          hit_count: 1,
          expires_at: expiresAt,
          updated_at: nowIso,
        },
        { onConflict: 'cache_key' }
      );
    }

    return jsonResponse(
      {
        ...payloadToCache,
        cached: false,
        configured: true,
      },
      corsHeaders
    );
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return jsonResponse({ error: 'Places service timed out. Please try again.' }, corsHeaders, 504);
    }
    console.error('places-proxy error:', err);
    return jsonResponse({ error: 'Failed to query places service.' }, corsHeaders, 502);
  }
});
