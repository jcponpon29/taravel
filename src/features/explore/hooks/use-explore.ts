import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import type { DiscoveryCategory } from '@/features/explore/curated-places';
import {
  fetchPlaceAutocomplete,
  searchDiscoveryPlaces,
} from '@/features/explore/places-service';
import type { GeoCoordinate } from '@/features/maps/geo-utils';

export function useDebouncedValue<T>(value: T, delayMs = 320): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}

export function useDiscoveryPlacesQuery(options: {
  query: string;
  category: DiscoveryCategory;
  near: GeoCoordinate | null;
  nearOnly: boolean;
  provinceCode?: string | null;
}) {
  const debouncedQuery = useDebouncedValue(options.query.trim(), 320);
  const nearKey = options.near
    ? `${options.near.latitude.toFixed(2)},${options.near.longitude.toFixed(2)}`
    : 'none';

  return useQuery({
    queryKey: [
      'explore-places',
      debouncedQuery.toLowerCase(),
      options.category,
      nearKey,
      options.nearOnly,
      options.provinceCode ?? 'all',
    ],
    queryFn: () =>
      searchDiscoveryPlaces({
        query: debouncedQuery,
        category: options.category,
        near: options.near,
        nearOnly: options.nearOnly,
        provinceCode: options.provinceCode ?? null,
      }),
    staleTime: 1000 * 60 * 10,
    networkMode: 'always',
  });
}

export function usePlaceAutocompleteQuery(options: {
  query: string;
  sessionToken?: string;
  near?: GeoCoordinate | null;
  enabled?: boolean;
}) {
  const debouncedQuery = useDebouncedValue(options.query.trim(), 280);
  const nearKey = options.near
    ? `${options.near.latitude.toFixed(2)},${options.near.longitude.toFixed(2)}`
    : 'none';

  return useQuery({
    queryKey: ['place-autocomplete', debouncedQuery.toLowerCase(), nearKey],
    queryFn: () =>
      fetchPlaceAutocomplete({
        query: debouncedQuery,
        sessionToken: options.sessionToken,
        near: options.near,
      }),
    enabled: (options.enabled ?? true) && debouncedQuery.length >= 2,
    staleTime: 1000 * 60 * 15,
    networkMode: 'always',
  });
}
