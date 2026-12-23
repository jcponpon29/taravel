import type { DiscoveryPlace } from '@/features/explore/curated-places';
import type { ItineraryItemFormValues } from '@/features/itinerary/schemas';
import type { TripFormValues } from '@/features/trips/schemas';
import type { ItineraryCategory, TripCoverTheme } from '@/types/database';

export interface TripGeoMetadata {
  latitude: number | null;
  longitude: number | null;
  google_place_id: string | null;
  province_code: string | null;
}

const CATEGORY_VISUALS: Record<
  DiscoveryPlace['category'],
  { theme: TripCoverTheme; emoji: string }
> = {
  beach: { theme: 'lagoon', emoji: '🏝️' },
  nature: { theme: 'forest', emoji: '🌿' },
  food: { theme: 'sunset', emoji: '🍜' },
  cafe: { theme: 'sand', emoji: '☕' },
  stay: { theme: 'sand', emoji: '🏨' },
  hidden_gem: { theme: 'blossom', emoji: '💎' },
  sightseeing: { theme: 'sky', emoji: '🗺️' },
};

function clampText(value: string, maxLength: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= maxLength) {
    return trimmed;
  }
  return trimmed.slice(0, maxLength).trim();
}

function deriveTitleAnchor(place: DiscoveryPlace): string {
  const shortAddress = place.shortAddress.trim();
  const provinceName = place.provinceName.trim();
  const country = place.country.trim();

  if (shortAddress) {
    const parts = shortAddress
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);

    if (parts.length >= 2) {
      const first = parts[0];
      const second = parts[1];
      const secondMatchesContext =
        second.toLowerCase() === provinceName.toLowerCase() ||
        second.toLowerCase() === country.toLowerCase();
      return secondMatchesContext ? first : second;
    }

    if (parts.length === 1) {
      return parts[0];
    }
  }

  return provinceName || place.name.trim() || 'New Destination';
}

function mapCategoryToStopCategory(category: DiscoveryPlace['category'] | string): ItineraryCategory {
  switch (category) {
    case 'food':
    case 'cafe':
      return 'food';
    case 'stay':
      return 'stay';
    case 'beach':
    case 'nature':
      return 'activity';
    case 'sightseeing':
    case 'hidden_gem':
    default:
      return 'sightseeing';
  }
}

function addDaysUtc(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + days));
  const year = utc.getUTCFullYear();
  const month = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const day = String(utc.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function defaultTodayIso(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function buildTripInitialValuesFromPlace(
  place: DiscoveryPlace,
  options?: {
    currency?: string;
    defaultDays?: number;
    startOffsetDays?: number;
    todayIso?: string;
    provinceEmoji?: string | null;
    provinceName?: string | null;
  }
): TripFormValues {
  const visuals = CATEGORY_VISUALS[place.category] ?? { theme: 'sky' as const, emoji: '✈️' };
  const destination = clampText(
    place.shortAddress || place.provinceName || place.name || 'New Destination',
    160
  );
  const anchor = deriveTitleAnchor(place);
  const title = clampText(`${anchor} Trip`, 120);
  const baseDate = options?.todayIso ?? defaultTodayIso();
  const defaultDays = Math.max(1, options?.defaultDays ?? 4);
  const startOffsetDays = options?.startOffsetDays ?? 14;
  const startDate = addDaysUtc(baseDate, startOffsetDays);
  const endDate = addDaysUtc(startDate, defaultDays - 1);
  const currency = (options?.currency || 'PHP').trim().toUpperCase().slice(0, 3) || 'PHP';

  return {
    title,
    destination,
    destination_region: clampText(place.provinceName || options?.provinceName || '', 120),
    destination_country: clampText(place.country || 'Philippines', 120),
    start_date: startDate,
    end_date: endDate,
    cover_theme: visuals.theme,
    cover_emoji: options?.provinceEmoji ?? visuals.emoji,
    currency,
    travelers_count: 1,
    notes: '',
  };
}

export function extractTripGeoFromPlace(place: DiscoveryPlace): TripGeoMetadata {
  return {
    latitude: Number.isFinite(place.latitude) ? place.latitude : null,
    longitude: Number.isFinite(place.longitude) ? place.longitude : null,
    google_place_id: place.googlePlaceId ?? null,
    province_code: place.provinceCode ?? null,
  };
}

export function buildInitialStopFromPlace(
  place: DiscoveryPlace,
  dayDate: string | null
): ItineraryItemFormValues {
  return {
    title: clampText(place.name, 160),
    category: mapCategoryToStopCategory(place.category),
    day_date: dayDate,
    start_time: '10:00',
    location_name: clampText(place.shortAddress || place.formattedAddress || place.name, 200),
    latitude: Number.isFinite(place.latitude) ? place.latitude : null,
    longitude: Number.isFinite(place.longitude) ? place.longitude : null,
    google_place_id: place.googlePlaceId ?? null,
    notes: clampText(place.summary ?? '', 2000),
    estimated_cost: null,
    booking_ref: '',
  };
}
