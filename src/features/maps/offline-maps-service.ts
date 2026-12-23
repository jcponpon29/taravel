import NetInfo from '@react-native-community/netinfo';

import {
  localTravelStore,
  type LocalOfflineMapPackRecord,
} from '@/database/local-store';
import {
  buildBoundsAroundPoint,
  estimateOfflinePackSizeMb,
  estimateTileCount,
  toMapboxBounds,
  type BoundingBox,
} from '@/features/maps/geo-utils';
import {
  getMapboxRuntimeInfo,
  getMapboxSdk,
  getOfflineMapStyleUrl,
  isMapboxStyleAuthError,
  markMapboxStyleAuthFailed,
  type MapStyleKey,
} from '@/features/maps/mapbox-runtime';
import { getProvinceByCode, matchProvinceFromText } from '@/features/maps/provinces-data';
import type { Trip } from '@/types/database';

export interface OfflineRegionPreset {
  id: string;
  name: string;
  subtitle: string;
  emoji: string;
  provinceCode: string | null;
  bounds: BoundingBox;
  minZoom: number;
  maxZoom: number;
  estimatedMb: number;
  tripId?: string | null;
}

export const CURATED_OFFLINE_REGIONS: readonly OfflineRegionPreset[] = [
  {
    id: 'region-siargao',
    name: 'Siargao Island',
    subtitle: 'General Luna, Cloud 9, Pacifico & Del Carmen',
    emoji: '🌊',
    provinceCode: 'PH-SUN',
    bounds: { neLat: 10.09, neLng: 126.22, swLat: 9.72, swLng: 125.91 },
    minZoom: 9,
    maxZoom: 14,
    estimatedMb: 14.6,
  },
  {
    id: 'region-elnido-palawan',
    name: 'El Nido & Bacuit Bay',
    subtitle: 'Town proper, Nacpan, Lio & lagoon islands',
    emoji: '🏝️',
    provinceCode: 'PH-PLW',
    bounds: { neLat: 11.42, neLng: 119.56, swLat: 11.02, swLng: 119.22 },
    minZoom: 9,
    maxZoom: 14,
    estimatedMb: 18.2,
  },
  {
    id: 'region-coron-palawan',
    name: 'Coron & Busuanga',
    subtitle: 'Coron Town, Kayangan Lake & Calamian Islands',
    emoji: '🚤',
    provinceCode: 'PH-PLW',
    bounds: { neLat: 12.22, neLng: 120.36, swLat: 11.82, swLng: 119.86 },
    minZoom: 9,
    maxZoom: 14,
    estimatedMb: 21.4,
  },
  {
    id: 'region-boracay-aklan',
    name: 'Boracay & Caticlan',
    subtitle: 'Stations 1–3, Bulabog, Puka & Caticlan Jetty',
    emoji: '🌅',
    provinceCode: 'PH-AKL',
    bounds: { neLat: 12.04, neLng: 121.99, swLat: 11.9, swLng: 121.88 },
    minZoom: 10,
    maxZoom: 15,
    estimatedMb: 11.8,
  },
  {
    id: 'region-metro-manila',
    name: 'Metro Manila (NCR)',
    subtitle: 'Intramuros, Makati, BGC, QC & NAIA terminals',
    emoji: '🏙️',
    provinceCode: 'PH-NCR',
    bounds: { neLat: 14.78, neLng: 121.14, swLat: 14.38, swLng: 120.9 },
    minZoom: 9,
    maxZoom: 14,
    estimatedMb: 26.5,
  },
  {
    id: 'region-cebu-bohol',
    name: 'Cebu & Bohol',
    subtitle: 'Cebu City, Mactan, Moalboal, Panglao & Carmen',
    emoji: '🐠',
    provinceCode: 'PH-CEB',
    bounds: { neLat: 10.48, neLng: 124.25, swLat: 9.5, swLng: 123.3 },
    minZoom: 8,
    maxZoom: 13,
    estimatedMb: 28.9,
  },
  {
    id: 'region-baguio-cordillera',
    name: 'Baguio & La Trinidad',
    subtitle: 'Session Road, Camp John Hay, Atok & BenCab',
    emoji: '🏔️',
    provinceCode: 'PH-BEN',
    bounds: { neLat: 16.58, neLng: 120.72, swLat: 16.3, swLng: 120.48 },
    minZoom: 9,
    maxZoom: 14,
    estimatedMb: 15.2,
  },
  {
    id: 'region-batanes',
    name: 'Batanes Islands',
    subtitle: 'Basco, Marlboro Hills, Mahatao & Sabtang',
    emoji: '🌬️',
    provinceCode: 'PH-BTN',
    bounds: { neLat: 20.52, neLng: 122.05, swLat: 20.26, swLng: 121.82 },
    minZoom: 9,
    maxZoom: 14,
    estimatedMb: 12.1,
  },
  {
    id: 'region-siquijor-dumaguete',
    name: 'Siquijor & Dumaguete',
    subtitle: 'San Juan, Cambugahay, Dauin & Apo Island',
    emoji: '✨',
    provinceCode: 'PH-SIG',
    bounds: { neLat: 9.42, neLng: 123.72, swLat: 9.03, swLng: 123.16 },
    minZoom: 9,
    maxZoom: 14,
    estimatedMb: 16.4,
  },
  {
    id: 'region-la-union',
    name: 'La Union (Elyu)',
    subtitle: 'San Juan surf zone, San Fernando & Tangadan',
    emoji: '🏄',
    provinceCode: 'PH-LUN',
    bounds: { neLat: 16.78, neLng: 120.46, swLat: 16.52, swLng: 120.24 },
    minZoom: 9,
    maxZoom: 14,
    estimatedMb: 13.4,
  },
  {
    id: 'region-tokyo',
    name: 'Central Tokyo',
    subtitle: 'Shibuya, Shinjuku, Asakusa, Ginza & Haneda',
    emoji: '🌸',
    provinceCode: null,
    bounds: { neLat: 35.78, neLng: 139.88, swLat: 35.54, swLng: 139.62 },
    minZoom: 9,
    maxZoom: 14,
    estimatedMb: 29.4,
  },
  {
    id: 'region-seoul',
    name: 'Central Seoul',
    subtitle: 'Myeongdong, Hongdae, Seongsu & Gangnam',
    emoji: '🍜',
    provinceCode: null,
    bounds: { neLat: 37.64, neLng: 127.14, swLat: 37.45, swLng: 126.86 },
    minZoom: 9,
    maxZoom: 14,
    estimatedMb: 27.1,
  },
] as const;

export function buildOfflineRegionForTrip(trip: Trip): OfflineRegionPreset | null {
  const matchedProvince =
    getProvinceByCode(trip.province_code) ??
    matchProvinceFromText(trip.destination, trip.destination_region);

  // Check if a curated preset already matches this trip's destination/province
  const normalizedDest = `${trip.destination} ${trip.destination_region ?? ''}`.toLowerCase();
  const existingPreset = CURATED_OFFLINE_REGIONS.find(
    (preset) =>
      normalizedDest.includes(preset.name.toLowerCase().split(' ')[0]) ||
      (matchedProvince && preset.provinceCode === matchedProvince.code)
  );
  if (existingPreset) {
    return {
      ...existingPreset,
      tripId: trip.id,
    };
  }

  const lat = trip.latitude ?? matchedProvince?.lat ?? null;
  const lng = trip.longitude ?? matchedProvince?.lng ?? null;
  if (lat === null || lng === null) {
    return null;
  }

  const bounds = buildBoundsAroundPoint({ latitude: lat, longitude: lng }, 22);
  const minZoom = 9;
  const maxZoom = 14;
  return {
    id: `trip-pack-${trip.id}`,
    name: trip.destination,
    subtitle: [trip.destination_region, trip.destination_country].filter(Boolean).join(', ') || trip.title,
    emoji: trip.cover_emoji || '🗺️',
    provinceCode: matchedProvince?.code ?? null,
    bounds,
    minZoom,
    maxZoom,
    estimatedMb: estimateOfflinePackSizeMb(bounds, minZoom, maxZoom),
    tripId: trip.id,
  };
}

export async function listOfflineMapPacksLocal(
  userId: string
): Promise<LocalOfflineMapPackRecord[]> {
  return localTravelStore.listOfflineMapPacks(userId);
}

export interface DownloadOfflinePackOptions {
  userId: string;
  region: OfflineRegionPreset;
  styleKey?: MapStyleKey;
  wifiOnly?: boolean;
  onProgress?: (pack: LocalOfflineMapPackRecord) => void;
}

/**
 * Downloads an offline map pack:
 * - When native `@rnmapbox/maps` + `EXPO_PUBLIC_MAPBOX_TOKEN` are active, downloads real
 *   Mapbox GL vector tiles via `Mapbox.offlineManager.createPack(...)` with live progress.
 * - Otherwise stores a local Offline Region Pack (bounding box + offline POIs + travel metadata)
 *   in SQLite so the entire offline flow works seamlessly on web and pre-rebuild dev clients.
 */
export async function downloadOfflineMapPack(
  options: DownloadOfflinePackOptions
): Promise<LocalOfflineMapPackRecord> {
  const { userId, region, styleKey = 'streets', wifiOnly = false, onProgress } = options;

  const netState = await NetInfo.fetch();
  const isConnected = Boolean(netState.isConnected && netState.isInternetReachable !== false);
  const runtime = getMapboxRuntimeInfo();

  if (runtime.offlineManagerAvailable) {
    if (!isConnected) {
      throw new Error('Connect to the internet to download Mapbox vector tiles.');
    }
    if (wifiOnly && netState.type !== 'wifi') {
      throw new Error('Wi-Fi only downloads is enabled. Connect to Wi-Fi or turn off Wi-Fi only.');
    }
  }

  const packId = `${userId}:${region.id}`;
  const styleUrl = getOfflineMapStyleUrl(styleKey);
  const now = new Date().toISOString();
  const estimatedTiles = estimateTileCount(region.bounds, region.minZoom, region.maxZoom);

  const initialRecord: LocalOfflineMapPackRecord = {
    id: packId,
    user_id: userId,
    region_id: region.id,
    name: region.name,
    subtitle: region.subtitle,
    style_url: styleUrl,
    ne_lat: region.bounds.neLat,
    ne_lng: region.bounds.neLng,
    sw_lat: region.bounds.swLat,
    sw_lng: region.bounds.swLng,
    min_zoom: region.minZoom,
    max_zoom: region.maxZoom,
    status: 'downloading',
    progress: 0,
    size_bytes: 0,
    tile_count: estimatedTiles,
    engine: runtime.offlineManagerAvailable ? 'mapbox-tiles' : 'offline-guide',
    trip_id: region.tripId ?? null,
    last_error: null,
    downloaded_at: null,
    updated_at: now,
  };

  await localTravelStore.upsertOfflineMapPack(initialRecord);
  onProgress?.(initialRecord);

  const saveOfflineGuideFallback = async (): Promise<LocalOfflineMapPackRecord> => {
    const steps = [35, 75, 100] as const;
    let latest = initialRecord;
    for (const pct of steps) {
      await new Promise((resolve) => setTimeout(resolve, 140));
      const isDone = pct === 100;
      const simulatedBytes = Math.round(240 * 1024 * (pct / 100));
      latest = {
        ...initialRecord,
        engine: 'offline-guide',
        status: isDone ? 'ready' : 'downloading',
        progress: pct,
        size_bytes: simulatedBytes,
        tile_count: estimatedTiles,
        last_error: null,
        downloaded_at: isDone ? new Date().toISOString() : null,
        updated_at: new Date().toISOString(),
      };
      await localTravelStore.upsertOfflineMapPack(latest);
      onProgress?.(latest);
    }
    return latest;
  };

  const mapbox = getMapboxSdk();
  if (runtime.offlineManagerAvailable && mapbox?.offlineManager) {
    // Remove any stale native pack with the same name first so re-downloads succeed cleanly
    try {
      await mapbox.offlineManager.deletePack(packId);
    } catch {
      // Ignore if not previously downloaded
    }

    return new Promise<LocalOfflineMapPackRecord>((resolve, reject) => {
      let settled = false;

      const handleProgress = (
        _pack: unknown,
        status: {
          percentage?: number | null;
          state?: string;
          completedResourceSize?: number;
          completedResourceCount?: number;
        }
      ) => {
        const pct = Math.max(0, Math.min(100, Math.round(Number(status.percentage ?? 0))));
        const isDone = status.state === 'complete' || pct >= 100;
        const nextRecord: LocalOfflineMapPackRecord = {
          ...initialRecord,
          status: isDone ? 'ready' : 'downloading',
          progress: isDone ? 100 : pct,
          size_bytes: Number(status.completedResourceSize ?? 0),
          tile_count: Number(status.completedResourceCount ?? estimatedTiles),
          downloaded_at: isDone ? new Date().toISOString() : null,
          updated_at: new Date().toISOString(),
        };

        void localTravelStore.upsertOfflineMapPack(nextRecord);
        onProgress?.(nextRecord);

        if (isDone && !settled) {
          settled = true;
          resolve(nextRecord);
        }
      };

      const handleError = (_pack: unknown, err: { message?: string }) => {
        const message = err?.message || 'Mapbox offline pack download failed.';
        if (isMapboxStyleAuthError(message)) {
          markMapboxStyleAuthFailed(message);
          if (!settled) {
            settled = true;
            void saveOfflineGuideFallback().then(resolve, reject);
          }
          return;
        }

        const failedRecord: LocalOfflineMapPackRecord = {
          ...initialRecord,
          status: 'error',
          last_error: message,
          updated_at: new Date().toISOString(),
        };
        void localTravelStore.upsertOfflineMapPack(failedRecord);
        onProgress?.(failedRecord);
        if (!settled) {
          settled = true;
          reject(new Error(message));
        }
      };

      void mapbox.offlineManager
        .createPack(
          {
            name: packId,
            styleURL: styleUrl,
            bounds: toMapboxBounds(region.bounds),
            minZoom: region.minZoom,
            maxZoom: region.maxZoom,
            metadata: {
              regionId: region.id,
              name: region.name,
            },
          },
          handleProgress,
          handleError
        )
        .catch((err) => {
          handleError(null, { message: err instanceof Error ? err.message : String(err) });
        });
    });
  }

  // Fallback / Web mode: cache lightweight Offline Region Pack (bounds + local POIs) in SQLite
  return saveOfflineGuideFallback();
}

export async function deleteOfflineMapPack(userId: string, packId: string): Promise<void> {
  const runtime = getMapboxRuntimeInfo();
  const mapbox = getMapboxSdk();
  if (runtime.offlineManagerAvailable && mapbox?.offlineManager) {
    try {
      await mapbox.offlineManager.deletePack(packId);
    } catch {
      // Always continue deleting local metadata even if native pack was already cleared
    }
  }
  await localTravelStore.deleteOfflineMapPack(userId, packId);
}
