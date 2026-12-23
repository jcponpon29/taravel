import { z } from 'zod';

import { localTravelStore } from '@/database/local-store';
import {
  DISCOVERY_CATEGORIES,
  searchCuratedPlaces,
  type DiscoveryCategory,
  type DiscoveryPlace,
  type DiscoveryPlaceSource,
} from '@/features/explore/curated-places';
import { haversineDistanceKm, type GeoCoordinate } from '@/features/maps/geo-utils';
import { matchProvinceFromText } from '@/features/maps/provinces-data';
import { supabase } from '@/services/supabase';
import { useAuthStore } from '@/stores/auth-store';

export interface PlaceAutocompleteSuggestion {
  placeId: string;
  mainText: string;
  secondaryText: string;
  fullText: string;
  types: string[];
  source: DiscoveryPlaceSource;
  curatedPlace?: DiscoveryPlace;
  resolvedPlace?: DiscoveryPlace;
}

export interface PlacesSearchResult {
  places: DiscoveryPlace[];
  source: DiscoveryPlaceSource;
  rateLimited: boolean;
  configured: boolean;
}

const LOCAL_CACHE_TTL_MS = {
  autocomplete: 4 * 60 * 60 * 1000, // 4 hours
  text_search: 12 * 60 * 60 * 1000, // 12 hours
  nearby: 6 * 60 * 60 * 1000, // 6 hours
  details: 7 * 24 * 60 * 60 * 1000, // 7 days
} as const;

const proxyPlaceSchema = z.object({
  id: z.string(),
  googlePlaceId: z.string(),
  name: z.string(),
  formattedAddress: z.string().default(''),
  shortAddress: z.string().default(''),
  latitude: z.number(),
  longitude: z.number(),
  category: z.string().default('sightseeing'),
  types: z.array(z.string()).default([]),
  rating: z.number().nullable().optional(),
  userRatingCount: z.number().nullable().optional(),
  priceLevel: z.string().nullable().optional(),
  openNow: z.boolean().nullable().optional(),
  summary: z.string().nullable().optional(),
  websiteUri: z.string().nullable().optional(),
  phoneNumber: z.string().nullable().optional(),
  source: z.string().optional(),
});

const proxySuggestionSchema = z.object({
  placeId: z.string(),
  mainText: z.string(),
  secondaryText: z.string().default(''),
  fullText: z.string(),
  types: z.array(z.string()).default([]),
  place: proxyPlaceSchema.optional(),
});

function resolveProxySource(
  provider: unknown,
  cached: unknown
): Exclude<DiscoveryPlaceSource, 'curated_offline'> {
  if (cached === true) {
    return 'cached_places';
  }
  if (provider === 'geoapify') {
    return 'geoapify';
  }
  if (
    provider === 'osm_photon' ||
    provider === 'osm_overpass' ||
    provider === 'osm_nominatim' ||
    provider === 'osm_places'
  ) {
    return 'osm_places';
  }
  return 'google_places';
}

function normalizeCategory(raw: string): DiscoveryPlace['category'] {
  switch (raw) {
    case 'beach':
    case 'sightseeing':
    case 'nature':
    case 'food':
    case 'cafe':
    case 'stay':
    case 'hidden_gem':
      return raw;
    default:
      return 'sightseeing';
  }
}

function hydrateProxyPlace(
  raw: z.infer<typeof proxyPlaceSchema>,
  source: Exclude<DiscoveryPlaceSource, 'curated_offline'>
): DiscoveryPlace {
  const matchedProvince = matchProvinceFromText(raw.formattedAddress, raw.shortAddress, raw.name);
  const parts = raw.formattedAddress.split(',').map((part) => part.trim()).filter(Boolean);
  const inferredCountry =
    matchedProvince ? 'Philippines' : parts.length > 0 ? parts[parts.length - 1] : 'Philippines';

  return {
    id: raw.id,
    googlePlaceId: raw.googlePlaceId,
    name: raw.name,
    formattedAddress: raw.formattedAddress || raw.shortAddress,
    shortAddress: raw.shortAddress || raw.formattedAddress,
    latitude: raw.latitude,
    longitude: raw.longitude,
    category: normalizeCategory(raw.category),
    provinceCode: matchedProvince?.code ?? null,
    provinceName: matchedProvince?.name ?? (parts.length > 1 ? parts[parts.length - 2] : ''),
    country: inferredCountry,
    rating: raw.rating ?? null,
    userRatingCount: raw.userRatingCount ?? null,
    priceLevel: raw.priceLevel ?? null,
    openNow: raw.openNow ?? null,
    summary: raw.summary ?? null,
    websiteUri: raw.websiteUri ?? null,
    phoneNumber: raw.phoneNumber ?? null,
    source,
  };
}

function buildLocalCacheKey(
  action: 'autocomplete' | 'text_search' | 'nearby' | 'details',
  keyPart: string
): string {
  return `places:v2:${action}:${keyPart.trim().toLowerCase().replace(/\s+/g, ' ')}`;
}

/**
 * Queries live Places Autocomplete through the authenticated `places-proxy` Edge Function
 * (Geoapify primary + Photon/OpenStreetMap automatic failover, or Google Places when configured),
 * with SQLite caching + instant curated offline fallback (zero client API key exposure).
 */
export async function fetchPlaceAutocomplete(options: {
  query: string;
  sessionToken?: string;
  near?: GeoCoordinate | null;
}): Promise<{
  suggestions: PlaceAutocompleteSuggestion[];
  source: DiscoveryPlaceSource;
}> {
  const trimmed = options.query.trim();
  if (trimmed.length < 2) {
    return { suggestions: [], source: 'curated_offline' };
  }

  const curatedFallback = (): PlaceAutocompleteSuggestion[] =>
    searchCuratedPlaces({ query: trimmed, limit: 6 }).map((place) => ({
      placeId: place.id,
      mainText: place.name,
      secondaryText: place.shortAddress,
      fullText: `${place.name}, ${place.shortAddress}`,
      types: [place.category],
      source: 'curated_offline',
      curatedPlace: place,
    }));

  const cacheKey = buildLocalCacheKey('autocomplete', trimmed);
  const cachedRaw = await localTravelStore.getCachedPlacesPayload(cacheKey);
  if (cachedRaw) {
    try {
      const parsed = z.array(proxySuggestionSchema).parse(JSON.parse(cachedRaw));
      if (parsed.length > 0) {
        return {
          suggestions: parsed.map((entry) => ({
            placeId: entry.placeId,
            mainText: entry.mainText,
            secondaryText: entry.secondaryText,
            fullText: entry.fullText,
            types: entry.types,
            source: 'cached_places',
            resolvedPlace: entry.place
              ? hydrateProxyPlace(entry.place, 'cached_places')
              : undefined,
          })),
          source: 'cached_places',
        };
      }
    } catch {
      // Ignore corrupt cache
    }
  }

  if (!useAuthStore.getState().isOnline) {
    return { suggestions: curatedFallback(), source: 'curated_offline' };
  }

  try {
    const { data, error } = await supabase.functions.invoke('places-proxy', {
      body: {
        action: 'autocomplete',
        query: trimmed,
        sessionToken: options.sessionToken,
        latitude: options.near?.latitude,
        longitude: options.near?.longitude,
      },
    });

    if (error || !data || data.configured === false) {
      return { suggestions: curatedFallback(), source: 'curated_offline' };
    }

    const parsed = z.array(proxySuggestionSchema).safeParse(data.suggestions ?? []);
    if (!parsed.success || parsed.data.length === 0) {
      return { suggestions: curatedFallback(), source: 'curated_offline' };
    }

    await localTravelStore.setCachedPlacesPayload(
      cacheKey,
      JSON.stringify(parsed.data),
      Date.now() + LOCAL_CACHE_TTL_MS.autocomplete
    );

    const source = resolveProxySource(data.provider, data.cached);
    return {
      suggestions: parsed.data.map((entry) => ({
        placeId: entry.placeId,
        mainText: entry.mainText,
        secondaryText: entry.secondaryText,
        fullText: entry.fullText,
        types: entry.types,
        source,
        resolvedPlace: entry.place ? hydrateProxyPlace(entry.place, source) : undefined,
      })),
      source,
    };
  } catch {
    return { suggestions: curatedFallback(), source: 'curated_offline' };
  }
}

/**
 * Searches destinations via `places-proxy` (`text_search` or `nearby` when `nearOnly` is set),
 * using Geoapify + Photon/OpenStreetMap Overpass failover, backed by SQLite caching and
 * Taravel's offline curated discovery catalog.
 */
export async function searchDiscoveryPlaces(options: {
  query?: string;
  category?: DiscoveryCategory;
  near?: GeoCoordinate | null;
  nearOnly?: boolean;
  provinceCode?: string | null;
}): Promise<PlacesSearchResult> {
  const query = (options.query ?? '').trim();
  const category = options.category ?? 'all';
  const curated = searchCuratedPlaces({
    query,
    category,
    provinceCode: options.provinceCode ?? null,
    limit: 30,
  });

  const sortByDistanceIfNear = (items: DiscoveryPlace[]): DiscoveryPlace[] => {
    if (!options.near) {
      return items;
    }
    const origin = options.near;
    return [...items].sort((a, b) => {
      const distA = haversineDistanceKm(origin, a);
      const distB = haversineDistanceKm(origin, b);
      return distA - distB;
    });
  };

  // Default browsing with no text query and no explicit "Near me" tap uses instant offline curated catalog
  if (!query && !options.nearOnly) {
    return {
      places: sortByDistanceIfNear(curated),
      source: 'curated_offline',
      rateLimited: false,
      configured: true,
    };
  }

  const action = options.nearOnly && !query ? 'nearby' : 'text_search';
  const includedType =
    action === 'nearby' && category !== 'all'
      ? DISCOVERY_CATEGORIES.find((entry) => entry.id === category)?.googleType
      : undefined;
  const keyPart =
    action === 'nearby' && options.near
      ? `${options.near.latitude.toFixed(2)},${options.near.longitude.toFixed(2)}:${category}`
      : `${query}:${category}`;
  const cacheKey = buildLocalCacheKey(action, keyPart);

  const cachedRaw = await localTravelStore.getCachedPlacesPayload(cacheKey);
  if (cachedRaw) {
    try {
      const parsed = z.array(proxyPlaceSchema).parse(JSON.parse(cachedRaw));
      if (parsed.length > 0) {
        return {
          places: parsed.map((entry) => hydrateProxyPlace(entry, 'cached_places')),
          source: 'cached_places',
          rateLimited: false,
          configured: true,
        };
      }
    } catch {
      // Ignore corrupt cache
    }
  }

  if (!useAuthStore.getState().isOnline) {
    return {
      places: sortByDistanceIfNear(curated),
      source: 'curated_offline',
      rateLimited: false,
      configured: true,
    };
  }

  try {
    const { data, error } = await supabase.functions.invoke('places-proxy', {
      body: {
        action,
        query: query || undefined,
        latitude: options.near?.latitude,
        longitude: options.near?.longitude,
        radiusMeters: action === 'nearby' ? 15_000 : 25_000,
        includedType,
      },
    });

    if (error) {
      const msg = error.message?.toLowerCase() ?? '';
      return {
        places: sortByDistanceIfNear(curated),
        source: 'curated_offline',
        rateLimited: msg.includes('429') || msg.includes('rate limit'),
        configured: true,
      };
    }

    if (!data || data.configured === false) {
      return {
        places: sortByDistanceIfNear(curated),
        source: 'curated_offline',
        rateLimited: false,
        configured: false,
      };
    }

    const parsed = z.array(proxyPlaceSchema).safeParse(data.places ?? []);
    if (!parsed.success || parsed.data.length === 0) {
      return {
        places: sortByDistanceIfNear(curated),
        source: 'curated_offline',
        rateLimited: false,
        configured: true,
      };
    }

    await localTravelStore.setCachedPlacesPayload(
      cacheKey,
      JSON.stringify(parsed.data),
      Date.now() + LOCAL_CACHE_TTL_MS[action]
    );

    const source = resolveProxySource(data.provider ?? parsed.data[0]?.source, data.cached);
    const hydrated = parsed.data.map((entry) => hydrateProxyPlace(entry, source));
    const filtered =
      category === 'all' ? hydrated : hydrated.filter((place) => place.category === category);

    return {
      places: filtered.length > 0 ? filtered : hydrated,
      source,
      rateLimited: false,
      configured: true,
    };
  } catch {
    return {
      places: sortByDistanceIfNear(curated),
      source: 'curated_offline',
      rateLimited: false,
      configured: true,
    };
  }
}

/**
 * Fetches rich Place Details for a selected place ID (Geoapify, OSM, or Google Place ID)
 * with a 7-day SQLite cache.
 */
export async function fetchPlaceDetails(
  placeId: string,
  sessionToken?: string
): Promise<DiscoveryPlace | null> {
  if (placeId.startsWith('curated:')) {
    return (
      searchCuratedPlaces({ limit: 50 }).find((entry) => entry.id === placeId) ?? null
    );
  }

  const cacheKey = buildLocalCacheKey('details', placeId);
  const cachedRaw = await localTravelStore.getCachedPlacesPayload(cacheKey);
  if (cachedRaw) {
    try {
      const parsed = proxyPlaceSchema.parse(JSON.parse(cachedRaw));
      return hydrateProxyPlace(parsed, 'cached_places');
    } catch {
      // Ignore corrupt cache
    }
  }

  if (!useAuthStore.getState().isOnline) {
    return null;
  }

  try {
    const { data, error } = await supabase.functions.invoke('places-proxy', {
      body: {
        action: 'details',
        placeId,
        sessionToken,
      },
    });

    if (error || !data?.place) {
      return null;
    }

    const parsed = proxyPlaceSchema.safeParse(data.place);
    if (!parsed.success) {
      return null;
    }

    await localTravelStore.setCachedPlacesPayload(
      cacheKey,
      JSON.stringify(parsed.data),
      Date.now() + LOCAL_CACHE_TTL_MS.details
    );

    const source = resolveProxySource(data.provider ?? parsed.data.source, data.cached);
    return hydrateProxyPlace(parsed.data, source);
  } catch {
    return null;
  }
}
