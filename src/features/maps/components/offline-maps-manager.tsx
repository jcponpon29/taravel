import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import {
  Alert,
  Pressable,
  StyleSheet,
  Switch,
  View,
} from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import type { LocalOfflineMapPackRecord } from '@/database/local-store';
import {
  buildBoundsAroundPoint,
  estimateOfflinePackSizeMb,
  formatBytes,
} from '@/features/maps/geo-utils';
import {
  useDeleteOfflinePackMutation,
  useDownloadOfflinePackMutation,
  useOfflineMapPacksQuery,
} from '@/features/maps/hooks/use-maps';
import { getMapboxRuntimeInfo } from '@/features/maps/mapbox-runtime';
import {
  buildOfflineRegionForTrip,
  CURATED_OFFLINE_REGIONS,
  type OfflineRegionPreset,
} from '@/features/maps/offline-maps-service';
import { useTripsQuery } from '@/features/trips/hooks/use-trips';
import { useTheme } from '@/hooks/use-theme';
import { useExploreStore } from '@/stores/explore-store';

export interface OfflineMapsManagerProps {
  onPreviewRegionOnMap?: (region: OfflineRegionPreset) => void;
}

export function OfflineMapsManager({ onPreviewRegionOnMap }: OfflineMapsManagerProps) {
  const theme = useTheme();

  const mapStyle = useExploreStore((state) => state.mapStyle);
  const cameraCenter = useExploreStore((state) => state.cameraCenter);
  const wifiOnlyDownloads = useExploreStore((state) => state.wifiOnlyDownloads);
  const setWifiOnlyDownloads = useExploreStore((state) => state.setWifiOnlyDownloads);

  const packsQuery = useOfflineMapPacksQuery();
  const tripsQuery = useTripsQuery();
  const downloadMutation = useDownloadOfflinePackMutation();
  const deleteMutation = useDeleteOfflinePackMutation();

  const [downloadingRegionId, setDownloadingRegionId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const runtime = useMemo(() => getMapboxRuntimeInfo(), []);
  const packs = useMemo(() => packsQuery.data ?? [], [packsQuery.data]);
  const trips = useMemo(() => tripsQuery.data ?? [], [tripsQuery.data]);

  const packByRegionId = useMemo(() => {
    const map = new Map<string, LocalOfflineMapPackRecord>();
    for (const pack of packs) {
      map.set(pack.region_id, pack);
    }
    return map;
  }, [packs]);

  const readyPacks = useMemo(() => packs.filter((p) => p.status === 'ready'), [packs]);
  const totalBytes = useMemo(
    () => readyPacks.reduce((sum, pack) => sum + (pack.size_bytes || 0), 0),
    [readyPacks]
  );

  // Deduplicated offline map suggestions matched to the user's trips
  const tripRegions = useMemo(() => {
    const seen = new Set<string>();
    const results: OfflineRegionPreset[] = [];
    for (const trip of trips) {
      const candidate = buildOfflineRegionForTrip(trip);
      if (candidate && !seen.has(candidate.id)) {
        seen.add(candidate.id);
        results.push(candidate);
      }
    }
    return results;
  }, [trips]);

  const handleDownload = async (region: OfflineRegionPreset) => {
    setDownloadError(null);
    setDownloadingRegionId(region.id);
    try {
      await downloadMutation.mutateAsync({
        region,
        styleKey: mapStyle,
        wifiOnly: wifiOnlyDownloads,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to download offline map pack.';
      setDownloadError(msg);
      Alert.alert('Offline Map Download', msg);
    } finally {
      setDownloadingRegionId(null);
    }
  };

  const handleDelete = (pack: LocalOfflineMapPackRecord) => {
    Alert.alert(
      'Remove offline map?',
      `Delete "${pack.name}" from offline device storage? You can download it again anytime.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => {
            deleteMutation.mutate(pack.id);
          },
        },
      ]
    );
  };

  const handleDownloadCurrentView = () => {
    const bounds = buildBoundsAroundPoint(cameraCenter, 18);
    const customRegion: OfflineRegionPreset = {
      id: `custom-${cameraCenter.latitude.toFixed(2)}-${cameraCenter.longitude.toFixed(2)}`,
      name: `Custom Area (${cameraCenter.latitude.toFixed(2)}°, ${cameraCenter.longitude.toFixed(2)}°)`,
      subtitle: 'Saved from your current Explore map viewport',
      emoji: '📍',
      provinceCode: null,
      bounds,
      minZoom: 9,
      maxZoom: 14,
      estimatedMb: estimateOfflinePackSizeMb(bounds, 9, 14),
    };
    void handleDownload(customRegion);
  };

  const renderRegionRow = (region: OfflineRegionPreset) => {
    const pack = packByRegionId.get(region.id);
    const isDownloading =
      downloadingRegionId === region.id || pack?.status === 'downloading';
    const isReady = pack?.status === 'ready';

    return (
      <View
        key={region.id}
        style={[
          styles.regionRow,
          { backgroundColor: theme.surfaceCard, borderColor: theme.border },
        ]}>
        <View style={styles.regionTop}>
          <ThemedText style={styles.regionEmoji}>{region.emoji}</ThemedText>
          <View style={styles.regionInfo}>
            <View style={styles.regionTitleLine}>
              <ThemedText style={[styles.regionName, { color: theme.text }]}>
                {region.name}
              </ThemedText>
              {isReady && (
                <View style={[styles.readyBadge, { backgroundColor: theme.successBackground }]}>
                  <Ionicons name="checkmark-circle" size={11} color={theme.success} />
                  <ThemedText style={[styles.readyBadgeText, { color: theme.success }]}>
                    {pack.engine === 'mapbox-tiles' ? 'Tiles Ready' : 'Saved'}
                  </ThemedText>
                </View>
              )}
            </View>
            <ThemedText numberOfLines={1} style={[styles.regionSubtitle, { color: theme.textSecondary }]}>
              {region.subtitle}
            </ThemedText>
            <ThemedText style={[styles.regionMeta, { color: theme.textSecondary }]}>
              {isReady
                ? `${formatBytes(pack.size_bytes)} · Zoom ${pack.min_zoom}–${pack.max_zoom}`
                : `Est. ~${region.estimatedMb} MB · Zoom ${region.minZoom}–${region.maxZoom}`}
            </ThemedText>
          </View>
        </View>

        {isDownloading && (
          <View style={styles.progressSection}>
            <View style={[styles.progressTrack, { backgroundColor: theme.pillMuted }]}>
              <View
                style={[
                  styles.progressFill,
                  {
                    width: `${Math.max(8, pack?.progress ?? 15)}%`,
                    backgroundColor: theme.primary,
                  },
                ]}
              />
            </View>
            <ThemedText style={[styles.progressLabel, { color: theme.primary }]}>
              Downloading {Math.round(pack?.progress ?? 0)}%…
            </ThemedText>
          </View>
        )}

        <View style={styles.regionActions}>
          {onPreviewRegionOnMap && (
            <Pressable
              accessibilityRole="button"
              onPress={() => onPreviewRegionOnMap(region)}
              style={[styles.secondaryBtn, { backgroundColor: theme.pillMuted }]}>
              <Ionicons name="map-outline" size={14} color={theme.text} />
              <ThemedText style={[styles.secondaryBtnText, { color: theme.text }]}>
                View area
              </ThemedText>
            </Pressable>
          )}

          {isReady ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => handleDelete(pack)}
              style={[styles.secondaryBtn, { backgroundColor: theme.errorBackground }]}>
              <Ionicons name="trash-outline" size={14} color={theme.error} />
              <ThemedText style={[styles.secondaryBtnText, { color: theme.error }]}>
                Remove
              </ThemedText>
            </Pressable>
          ) : (
            <Pressable
              accessibilityRole="button"
              disabled={isDownloading}
              onPress={() => void handleDownload(region)}
              style={[
                styles.downloadBtn,
                {
                  backgroundColor: isDownloading ? theme.backgroundSelected : theme.primary,
                },
              ]}>
              <Ionicons
                name={isDownloading ? 'hourglass-outline' : 'cloud-download-outline'}
                size={14}
                color={isDownloading ? theme.textSecondary : theme.primaryText}
              />
              <ThemedText
                style={[
                  styles.downloadBtnText,
                  { color: isDownloading ? theme.textSecondary : theme.primaryText },
                ]}>
                {isDownloading ? 'Saving…' : 'Download'}
              </ThemedText>
            </Pressable>
          )}
        </View>
      </View>
    );
  };

  return (
    <View style={styles.root}>
      {/* Offline Storage Overview Card */}
      <View
        style={[
          styles.summaryCard,
          { backgroundColor: theme.surfaceCard, borderColor: theme.border },
        ]}>
        <View style={styles.summaryHeader}>
          <View style={[styles.iconBadge, { backgroundColor: `${theme.primary}18` }]}>
            <Ionicons name="download-outline" size={20} color={theme.primary} />
          </View>
          <View style={styles.summaryTitleCol}>
            <ThemedText style={[styles.summaryTitle, { color: theme.text }]}>
              Offline Map Packs
            </ThemedText>
            <ThemedText style={[styles.summarySubtitle, { color: theme.textSecondary }]}>
              {runtime.offlineManagerAvailable
                ? 'Mapbox GL Offline Tile Engine Active'
                : 'Offline Region Cache Active (Vector Tiles on Native Rebuild)'}
            </ThemedText>
          </View>
        </View>

        <View style={styles.metricsRow}>
          <View style={[styles.metricTile, { backgroundColor: theme.backgroundElement }]}>
            <ThemedText style={[styles.metricValue, { color: theme.text }]}>
              {readyPacks.length}
            </ThemedText>
            <ThemedText style={[styles.metricLabel, { color: theme.textSecondary }]}>
              Downloaded
            </ThemedText>
          </View>
          <View style={[styles.metricTile, { backgroundColor: theme.backgroundElement }]}>
            <ThemedText style={[styles.metricValue, { color: theme.primary }]}>
              {formatBytes(totalBytes)}
            </ThemedText>
            <ThemedText style={[styles.metricLabel, { color: theme.textSecondary }]}>
              Storage Used
            </ThemedText>
          </View>
        </View>

        <View style={[styles.wifiRow, { borderTopColor: theme.border }]}>
          <View style={styles.wifiTextCol}>
            <ThemedText style={[styles.wifiTitle, { color: theme.text }]}>
              Wi-Fi only downloads
            </ThemedText>
            <ThemedText style={[styles.wifiSub, { color: theme.textSecondary }]}>
              Prevent large tile packs over mobile roaming data
            </ThemedText>
          </View>
          <Switch
            value={wifiOnlyDownloads}
            onValueChange={setWifiOnlyDownloads}
            trackColor={{ false: theme.border, true: theme.primary }}
          />
        </View>

        <Pressable
          accessibilityRole="button"
          onPress={handleDownloadCurrentView}
          style={[styles.customAreaBtn, { backgroundColor: `${theme.primary}15`, borderColor: `${theme.primary}40` }]}>
          <Ionicons name="scan-outline" size={16} color={theme.primary} />
          <ThemedText style={[styles.customAreaBtnText, { color: theme.primary }]}>
            Download current Explore map area
          </ThemedText>
        </Pressable>

        {downloadError && (
          <View style={[styles.errorBanner, { backgroundColor: theme.errorBackground }]}>
            <Ionicons name="alert-circle-outline" size={15} color={theme.error} />
            <ThemedText style={[styles.errorText, { color: theme.error }]}>
              {downloadError}
            </ThemedText>
          </View>
        )}
      </View>

      {/* Auto-Suggested Packs for User's Trips */}
      {tripRegions.length > 0 && (
        <View style={styles.section}>
          <ThemedText style={[styles.sectionHeading, { color: theme.text }]}>
            Suggested for your trips
          </ThemedText>
          <View style={styles.listGap}>{tripRegions.map(renderRegionRow)}</View>
        </View>
      )}

      {/* Downloaded Custom Packs (if any not in curated catalog) */}
      {readyPacks.some(
        (pack) =>
          !CURATED_OFFLINE_REGIONS.some((preset) => preset.id === pack.region_id) &&
          !tripRegions.some((preset) => preset.id === pack.region_id)
      ) && (
        <View style={styles.section}>
          <ThemedText style={[styles.sectionHeading, { color: theme.text }]}>
            Your custom saved areas
          </ThemedText>
          <View style={styles.listGap}>
            {readyPacks
              .filter(
                (pack) =>
                  !CURATED_OFFLINE_REGIONS.some((preset) => preset.id === pack.region_id) &&
                  !tripRegions.some((preset) => preset.id === pack.region_id)
              )
              .map((pack) =>
                renderRegionRow({
                  id: pack.region_id,
                  name: pack.name,
                  subtitle: pack.subtitle,
                  emoji: '📍',
                  provinceCode: null,
                  bounds: {
                    neLat: pack.ne_lat,
                    neLng: pack.ne_lng,
                    swLat: pack.sw_lat,
                    swLng: pack.sw_lng,
                  },
                  minZoom: pack.min_zoom,
                  maxZoom: pack.max_zoom,
                  estimatedMb: Number((pack.size_bytes / (1024 * 1024)).toFixed(1)),
                })
              )}
          </View>
        </View>
      )}

      {/* Curated Philippine & Regional Packs */}
      <View style={styles.section}>
        <ThemedText style={[styles.sectionHeading, { color: theme.text }]}>
          Popular island & city packs
        </ThemedText>
        <View style={styles.listGap}>{CURATED_OFFLINE_REGIONS.map(renderRegionRow)}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: Spacing.three,
  },
  summaryCard: {
    borderRadius: 24,
    borderWidth: 1,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  summaryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconBadge: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryTitleCol: {
    flex: 1,
    gap: 2,
  },
  summaryTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
  summarySubtitle: {
    fontSize: 12,
    fontWeight: '500',
  },
  metricsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  metricTile: {
    flex: 1,
    borderRadius: 16,
    padding: 12,
    gap: 2,
  },
  metricValue: {
    fontSize: 20,
    fontWeight: '900',
  },
  metricLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  wifiRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingTop: Spacing.two + 2,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  wifiTextCol: {
    flex: 1,
    gap: 2,
  },
  wifiTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  wifiSub: {
    fontSize: 12,
  },
  customAreaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: 1,
  },
  customAreaBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 12,
  },
  errorText: {
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  section: {
    gap: 10,
  },
  sectionHeading: {
    fontSize: 16,
    fontWeight: '800',
    paddingHorizontal: 2,
  },
  listGap: {
    gap: 10,
  },
  regionRow: {
    borderRadius: 20,
    borderWidth: 1,
    padding: Spacing.three,
    gap: 10,
  },
  regionTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  regionEmoji: {
    fontSize: 26,
  },
  regionInfo: {
    flex: 1,
    gap: 2,
  },
  regionTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  regionName: {
    fontSize: 15,
    fontWeight: '800',
  },
  readyBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  readyBadgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  regionSubtitle: {
    fontSize: 12,
  },
  regionMeta: {
    fontSize: 11,
    fontWeight: '600',
  },
  progressSection: {
    gap: 4,
  },
  progressTrack: {
    height: 6,
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  progressLabel: {
    fontSize: 11,
    fontWeight: '700',
  },
  regionActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
  },
  secondaryBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  downloadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  downloadBtnText: {
    fontSize: 12,
    fontWeight: '800',
  },
});
