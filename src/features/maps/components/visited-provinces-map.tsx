import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import {
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Spacing } from '@/constants/theme';
import type { LocalVisitedProvinceRecord } from '@/database/local-store';
import {
  useRemoveVisitedProvinceMutation,
  useSyncProvincesFromTripsMutation,
  useUpsertVisitedProvinceMutation,
  useVisitedProvincesQuery,
} from '@/features/maps/hooks/use-maps';
import {
  computeProvinceStats,
  detectProvincesFromTrips,
  getTravelerRank,
  PHILIPPINE_PROVINCES,
  projectPhCoordToSvg,
  type PhilippineProvince,
} from '@/features/maps/provinces-data';
import { getReactNativeSvgModule } from '@/features/maps/svg-runtime';
import { useTripsQuery } from '@/features/trips/hooks/use-trips';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';
import { useExploreStore, type IslandFilterKey } from '@/stores/explore-store';

const ISLAND_TABS: readonly { id: IslandFilterKey; label: string }[] = [
  { id: 'all', label: 'All PH' },
  { id: 'luzon', label: 'Luzon' },
  { id: 'visayas', label: 'Visayas' },
  { id: 'mindanao', label: 'Mindanao' },
] as const;

const ISLAND_COLORS = {
  luzon: { light: '#0A7CFF', dark: '#3B9BFF' },
  visayas: { light: '#0F8A7B', dark: '#2DD4BF' },
  mindanao: { light: '#EA580C', dark: '#FB923C' },
} as const;

interface ProvinceStampSheetProps {
  province: PhilippineProvince | null;
  existingRecord: LocalVisitedProvinceRecord | null;
  matchedTripsCount: number;
  isSaving: boolean;
  onClose: () => void;
  onSave: (payload: {
    status: 'visited' | 'wishlist';
    visitCount: number;
    rating: number | null;
    notes: string;
  }) => void;
  onRemove: () => void;
}

function ProvinceStampSheet({
  province,
  existingRecord,
  matchedTripsCount,
  isSaving,
  onClose,
  onSave,
  onRemove,
}: ProvinceStampSheetProps) {
  const theme = useTheme();
  const [status, setStatus] = useState<'visited' | 'wishlist'>(
    existingRecord?.status ?? 'visited'
  );
  const [visitCount, setVisitCount] = useState<number>(
    Math.max(1, existingRecord?.visit_count ?? Math.max(1, matchedTripsCount))
  );
  const [rating, setRating] = useState<number | null>(existingRecord?.rating ?? null);
  const [notes, setNotes] = useState<string>(existingRecord?.notes ?? '');

  if (!province) {
    return null;
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <View
          style={[
            styles.modalCard,
            { backgroundColor: theme.surfaceCard, borderColor: theme.border },
          ]}>
          <View style={styles.modalHeader}>
            <View style={styles.modalTitleRow}>
              <ThemedText style={styles.modalEmoji}>{province.emoji}</ThemedText>
              <View style={styles.modalTitleCol}>
                <ThemedText style={[styles.modalTitle, { color: theme.text }]}>
                  {province.name}
                </ThemedText>
                <ThemedText style={[styles.modalSubtitle, { color: theme.textSecondary }]}>
                  {province.region} · Capital: {province.capital}
                </ThemedText>
              </View>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close province sheet"
              onPress={onClose}
              style={[styles.closeBtn, { backgroundColor: theme.pillMuted }]}>
              <Ionicons name="close" size={18} color={theme.text} />
            </Pressable>
          </View>

          <View style={[styles.highlightBox, { backgroundColor: theme.backgroundElement }]}>
            <Ionicons name="sparkles-outline" size={14} color={theme.primary} />
            <ThemedText style={[styles.highlightText, { color: theme.textSecondary }]}>
              {province.highlight}
            </ThemedText>
          </View>

          {matchedTripsCount > 0 && (
            <View style={[styles.matchedPill, { backgroundColor: theme.successBackground }]}>
              <Ionicons name="airplane-outline" size={13} color={theme.success} />
              <ThemedText style={[styles.matchedPillText, { color: theme.success }]}>
                Linked to {matchedTripsCount} of your trip{matchedTripsCount === 1 ? '' : 's'}
              </ThemedText>
            </View>
          )}

          {/* Status toggle */}
          <View style={styles.statusRow}>
            <Pressable
              accessibilityRole="button"
              onPress={() => setStatus('visited')}
              style={[
                styles.statusOption,
                {
                  backgroundColor: status === 'visited' ? theme.primary : theme.pillMuted,
                  borderColor: status === 'visited' ? theme.primary : theme.border,
                },
              ]}>
              <Ionicons
                name="checkmark-circle"
                size={16}
                color={status === 'visited' ? theme.primaryText : theme.textSecondary}
              />
              <ThemedText
                style={[
                  styles.statusOptionText,
                  { color: status === 'visited' ? theme.primaryText : theme.text },
                ]}>
                Visited
              </ThemedText>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={() => setStatus('wishlist')}
              style={[
                styles.statusOption,
                {
                  backgroundColor: status === 'wishlist' ? '#D97706' : theme.pillMuted,
                  borderColor: status === 'wishlist' ? '#D97706' : theme.border,
                },
              ]}>
              <Ionicons
                name="bookmark"
                size={16}
                color={status === 'wishlist' ? '#FFFFFF' : theme.textSecondary}
              />
              <ThemedText
                style={[
                  styles.statusOptionText,
                  { color: status === 'wishlist' ? '#FFFFFF' : theme.text },
                ]}>
                Want to Visit
              </ThemedText>
            </Pressable>
          </View>

          {status === 'visited' && (
            <>
              {/* Visit count stepper */}
              <View style={styles.stepperRow}>
                <ThemedText style={[styles.fieldLabel, { color: theme.text }]}>
                  Times visited
                </ThemedText>
                <View style={styles.stepperControls}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setVisitCount((c) => Math.max(1, c - 1))}
                    style={[styles.stepBtn, { backgroundColor: theme.pillMuted }]}>
                    <Ionicons name="remove" size={16} color={theme.text} />
                  </Pressable>
                  <ThemedText style={[styles.stepValue, { color: theme.text }]}>
                    {visitCount}
                  </ThemedText>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setVisitCount((c) => Math.min(99, c + 1))}
                    style={[styles.stepBtn, { backgroundColor: theme.pillMuted }]}>
                    <Ionicons name="add" size={16} color={theme.text} />
                  </Pressable>
                </View>
              </View>

              {/* Star rating */}
              <View style={styles.stepperRow}>
                <ThemedText style={[styles.fieldLabel, { color: theme.text }]}>
                  Your rating
                </ThemedText>
                <View style={styles.starsRow}>
                  {[1, 2, 3, 4, 5].map((star) => (
                    <Pressable
                      key={star}
                      accessibilityRole="button"
                      onPress={() => setRating((prev) => (prev === star ? null : star))}
                      style={styles.starBtn}>
                      <Ionicons
                        name={rating !== null && star <= rating ? 'star' : 'star-outline'}
                        size={22}
                        color={rating !== null && star <= rating ? '#F59E0B' : theme.textSecondary}
                      />
                    </Pressable>
                  ))}
                </View>
              </View>
            </>
          )}

          {/* Favorite memory / notes */}
          <View style={styles.notesCol}>
            <ThemedText style={[styles.fieldLabel, { color: theme.text }]}>
              Favorite memory or tip (optional)
            </ThemedText>
            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder={`Best meal, hidden beach, or note for ${province.name}...`}
              placeholderTextColor={theme.textSecondary}
              multiline
              numberOfLines={3}
              maxLength={400}
              style={[
                styles.notesInput,
                {
                  backgroundColor: theme.inputBackground,
                  borderColor: theme.border,
                  color: theme.text,
                },
              ]}
            />
          </View>

          <View style={styles.modalActions}>
            {existingRecord && !existingRecord.deleted_at && (
              <Button
                label="Clear stamp"
                variant="secondary"
                onPress={onRemove}
                disabled={isSaving}
              />
            )}
            <Button
              label={existingRecord ? 'Update stamp' : 'Save stamp'}
              onPress={() => onSave({ status, visitCount, rating, notes })}
              loading={isSaving}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

/**
 * Mayi Travel Buddy-inspired Philippines 82+ Provinces scratch-off travel passport map.
 * Works 100% offline via SQLite + PowerSync/Outbox sync.
 */
export function VisitedProvincesMap() {
  const theme = useTheme();
  const scheme = useColorScheme();
  const isDark = scheme === 'dark';
  const svgMod = useMemo(() => getReactNativeSvgModule(), []);
  const [fallbackMapWidth, setFallbackMapWidth] = useState(320);

  const islandFilter = useExploreStore((state) => state.islandFilter);
  const setIslandFilter = useExploreStore((state) => state.setIslandFilter);
  const selectedProvinceCode = useExploreStore((state) => state.selectedProvinceCode);
  const setSelectedProvinceCode = useExploreStore((state) => state.setSelectedProvinceCode);

  const [provinceSearch, setProvinceSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'visited' | 'wishlist' | 'unvisited'>(
    'all'
  );

  const visitedQuery = useVisitedProvincesQuery();
  const tripsQuery = useTripsQuery();
  const upsertMutation = useUpsertVisitedProvinceMutation();
  const removeMutation = useRemoveVisitedProvinceMutation();
  const syncTripsMutation = useSyncProvincesFromTripsMutation();

  const records = useMemo(() => visitedQuery.data ?? [], [visitedQuery.data]);
  const trips = useMemo(() => tripsQuery.data ?? [], [tripsQuery.data]);

  const recordByCode = useMemo(() => {
    const map = new Map<string, LocalVisitedProvinceRecord>();
    for (const rec of records) {
      if (!rec.deleted_at) {
        map.set(rec.province_code.toUpperCase(), rec);
      }
    }
    return map;
  }, [records]);

  const tripMatchesByCode = useMemo(() => {
    const matches = detectProvincesFromTrips(trips);
    const map = new Map<string, number>();
    for (const match of matches) {
      map.set(match.province.code, match.tripIds.length);
    }
    return map;
  }, [trips]);

  const stats = useMemo(() => computeProvinceStats(records), [records]);
  const rank = useMemo(() => getTravelerRank(stats.visitedCount), [stats.visitedCount]);

  const visibleProvinces = useMemo(() => {
    const q = provinceSearch.trim().toLowerCase();
    return PHILIPPINE_PROVINCES.filter((province) => {
      if (islandFilter !== 'all' && province.islandGroup !== islandFilter) {
        return false;
      }
      const rec = recordByCode.get(province.code);
      if (statusFilter === 'visited' && rec?.status !== 'visited') {
        return false;
      }
      if (statusFilter === 'wishlist' && rec?.status !== 'wishlist') {
        return false;
      }
      if (statusFilter === 'unvisited' && rec) {
        return false;
      }
      if (!q) {
        return true;
      }
      return (
        province.name.toLowerCase().includes(q) ||
        province.region.toLowerCase().includes(q) ||
        province.capital.toLowerCase().includes(q) ||
        province.aliases.some((alias) => alias.includes(q))
      );
    });
  }, [islandFilter, provinceSearch, recordByCode, statusFilter]);

  const activeProvince = useMemo(
    () =>
      selectedProvinceCode
        ? (PHILIPPINE_PROVINCES.find((p) => p.code === selectedProvinceCode) ?? null)
        : null,
    [selectedProvinceCode]
  );

  const handleSyncFromTrips = async () => {
    if (trips.length === 0) {
      Alert.alert(
        'No trips yet',
        'Create a trip to a Philippine destination first, then sync it into your Visited Map.'
      );
      return;
    }
    const result = await syncTripsMutation.mutateAsync(trips);
    const totalTouched = result.addedCount + result.updatedCount;
    if (totalTouched === 0) {
      Alert.alert(
        'Already up to date',
        'All Philippine provinces matched from your trips are already stamped.'
      );
    } else {
      Alert.alert(
        'Passport updated!',
        `Stamped ${result.addedCount} new and updated ${result.updatedCount} province${totalTouched === 1 ? '' : 's'} from your trips.`
      );
    }
  };

  const handleSharePassport = async () => {
    const summary = [
      `🇵🇭 My Taravel Philippines Passport — ${rank.emoji} ${rank.title}`,
      `Visited: ${stats.visitedCount} / ${stats.totalProvinces} provinces (${stats.percentage}%)`,
      `• Luzon: ${stats.byIslandGroup.luzon.visited}/${stats.byIslandGroup.luzon.total}`,
      `• Visayas: ${stats.byIslandGroup.visayas.visited}/${stats.byIslandGroup.visayas.total}`,
      `• Mindanao: ${stats.byIslandGroup.mindanao.visited}/${stats.byIslandGroup.mindanao.total}`,
      stats.wishlistCount > 0 ? `Bucket list: ${stats.wishlistCount} provinces` : '',
    ]
      .filter(Boolean)
      .join('\n');

    if (Platform.OS === 'web') {
      Alert.alert('Passport Summary', summary);
      return;
    }
    await Share.share({ message: summary });
  };

  const handleQuickToggle = (province: PhilippineProvince) => {
    const existing = recordByCode.get(province.code);
    if (!existing) {
      upsertMutation.mutate({
        provinceCode: province.code,
        status: 'visited',
        visitCount: 1,
      });
    } else {
      setSelectedProvinceCode(province.code);
    }
  };

  return (
    <View style={styles.root}>
      {/* Passport Progress Hero Card */}
      <View
        style={[
          styles.passportCard,
          { backgroundColor: theme.passportBg, borderColor: theme.passportBorder },
        ]}>
        <View style={styles.passportHeader}>
          <View style={styles.rankBadgeWrap}>
            <ThemedText style={styles.rankEmoji}>{rank.emoji}</ThemedText>
            <View>
              <ThemedText style={[styles.rankTitle, { color: theme.passportInk }]}>
                {rank.title}
              </ThemedText>
              <ThemedText style={[styles.rankTagline, { color: theme.textSecondary }]}>
                {rank.tagline}
              </ThemedText>
            </View>
          </View>
          <View style={[styles.percentBadge, { backgroundColor: theme.primary }]}>
            <ThemedText style={[styles.percentText, { color: theme.primaryText }]}>
              {stats.percentage}%
            </ThemedText>
          </View>
        </View>

        <View style={styles.bigCountRow}>
          <ThemedText style={[styles.bigCount, { color: theme.text }]}>
            {stats.visitedCount}
          </ThemedText>
          <ThemedText style={[styles.bigTotal, { color: theme.textSecondary }]}>
            / {stats.totalProvinces} provinces & NCR
          </ThemedText>
          {stats.wishlistCount > 0 && (
            <View style={[styles.wishlistChip, { backgroundColor: theme.warningBackground }]}>
              <ThemedText style={[styles.wishlistChipText, { color: theme.warning }]}>
                {stats.wishlistCount} wishlist
              </ThemedText>
            </View>
          )}
        </View>

        {/* Master progress bar */}
        <View style={[styles.progressTrack, { backgroundColor: theme.pillMuted }]}>
          <View
            style={[
              styles.progressFill,
              {
                width: `${Math.max(stats.visitedCount > 0 ? 4 : 0, stats.percentage)}%`,
                backgroundColor: theme.primary,
              },
            ]}
          />
        </View>

        {/* Island Group Mini Bars */}
        <View style={styles.islandBarsRow}>
          {(['luzon', 'visayas', 'mindanao'] as const).map((group) => {
            const g = stats.byIslandGroup[group];
            const color = isDark ? ISLAND_COLORS[group].dark : ISLAND_COLORS[group].light;
            return (
              <View
                key={group}
                style={[styles.islandMiniCard, { backgroundColor: theme.surfaceCard }]}>
                <ThemedText style={[styles.islandMiniLabel, { color: theme.textSecondary }]}>
                  {group.charAt(0).toUpperCase() + group.slice(1)}
                </ThemedText>
                <ThemedText style={[styles.islandMiniCount, { color }]}>
                  {g.visited}/{g.total}
                </ThemedText>
                <View style={[styles.miniTrack, { backgroundColor: theme.pillMuted }]}>
                  <View
                    style={[
                      styles.miniFill,
                      { width: `${g.percentage}%`, backgroundColor: color },
                    ]}
                  />
                </View>
              </View>
            );
          })}
        </View>

        {/* Passport quick actions */}
        <View style={styles.passportActions}>
          <Pressable
            accessibilityRole="button"
            onPress={() => void handleSyncFromTrips()}
            disabled={syncTripsMutation.isPending}
            style={[
              styles.passportActionBtn,
              { backgroundColor: theme.surfaceCard, borderColor: theme.border },
            ]}>
            <Ionicons name="sparkles-outline" size={14} color={theme.primary} />
            <ThemedText style={[styles.passportActionText, { color: theme.primary }]}>
              {syncTripsMutation.isPending ? 'Syncing…' : 'Sync from my trips'}
            </ThemedText>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => void handleSharePassport()}
            style={[
              styles.passportActionBtn,
              { backgroundColor: theme.surfaceCard, borderColor: theme.border },
            ]}>
            <Ionicons name="share-outline" size={14} color={theme.text} />
            <ThemedText style={[styles.passportActionText, { color: theme.text }]}>
              Share stats
            </ThemedText>
          </Pressable>
        </View>
      </View>

      {/* Interactive Stylized Philippines Archipelago Scratch-Off Map */}
      <View
        style={[
          styles.mapCard,
          { backgroundColor: isDark ? '#081526' : '#E7F4FF', borderColor: theme.border },
        ]}>
        <View style={styles.mapCardHeader}>
          <ThemedText style={[styles.mapCardTitle, { color: theme.text }]}>
            Tap any province to stamp
          </ThemedText>
          <View style={styles.legendRow}>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: theme.primary }]} />
              <ThemedText style={[styles.legendText, { color: theme.textSecondary }]}>
                Visited
              </ThemedText>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: '#F59E0B' }]} />
              <ThemedText style={[styles.legendText, { color: theme.textSecondary }]}>
                Wishlist
              </ThemedText>
            </View>
          </View>
        </View>

        {/* Island filter chips */}
        <View style={styles.islandTabsRow}>
          {ISLAND_TABS.map((tab) => {
            const active = tab.id === islandFilter;
            return (
              <Pressable
                key={tab.id}
                accessibilityRole="button"
                onPress={() => setIslandFilter(tab.id)}
                style={[
                  styles.islandTabPill,
                  {
                    backgroundColor: active ? theme.primary : theme.surfaceCard,
                    borderColor: active ? theme.primary : theme.border,
                  },
                ]}>
                <ThemedText
                  style={[
                    styles.islandTabText,
                    { color: active ? theme.primaryText : theme.text },
                  ]}>
                  {tab.label}
                </ThemedText>
              </Pressable>
            );
          })}
        </View>

        <View
          style={styles.svgWrap}
          onLayout={(event) => {
            const nextWidth = Math.round(event.nativeEvent.layout.width);
            if (nextWidth > 0) {
              setFallbackMapWidth((prev) => (Math.abs(prev - nextWidth) < 2 ? prev : nextWidth));
            }
          }}>
          {svgMod ? (
            (() => {
              const Svg = svgMod.default;
              const { Circle, Ellipse, G, Text: SvgText } = svgMod;
              return (
                <Svg width="100%" height={390} viewBox="0 0 320 500">
                  {/* Soft archipelago landmass silhouettes */}
                  <Ellipse
                    cx={152}
                    cy={170}
                    rx={54}
                    ry={92}
                    fill={isDark ? 'rgba(59, 155, 255, 0.08)' : 'rgba(255, 255, 255, 0.65)'}
                  />
                  <Ellipse
                    cx={198}
                    cy={295}
                    rx={66}
                    ry={44}
                    fill={isDark ? 'rgba(45, 212, 191, 0.08)' : 'rgba(255, 255, 255, 0.65)'}
                  />
                  <Ellipse
                    cx={218}
                    cy={405}
                    rx={68}
                    ry={62}
                    fill={isDark ? 'rgba(251, 146, 60, 0.08)' : 'rgba(255, 255, 255, 0.65)'}
                  />

                  {/* Archipelago region labels */}
                  <SvgText
                    x={38}
                    y={110}
                    fontSize={10}
                    fontWeight="700"
                    fill={isDark ? '#64748B' : '#475569'}>
                    LUZON
                  </SvgText>
                  <SvgText
                    x={38}
                    y={290}
                    fontSize={10}
                    fontWeight="700"
                    fill={isDark ? '#64748B' : '#475569'}>
                    VISAYAS
                  </SvgText>
                  <SvgText
                    x={38}
                    y={420}
                    fontSize={10}
                    fontWeight="700"
                    fill={isDark ? '#64748B' : '#475569'}>
                    MINDANAO
                  </SvgText>

                  {PHILIPPINE_PROVINCES.map((province) => {
                    const inFilter = islandFilter === 'all' || province.islandGroup === islandFilter;
                    const pos = projectPhCoordToSvg(province.lat, province.lng, 320, 500, 22);
                    const rec = recordByCode.get(province.code);
                    const isVisited = rec?.status === 'visited';
                    const isWishlist = rec?.status === 'wishlist';
                    const isSelected = selectedProvinceCode === province.code;

                    const groupColor = isDark
                      ? ISLAND_COLORS[province.islandGroup].dark
                      : ISLAND_COLORS[province.islandGroup].light;

                    const fill = isVisited
                      ? groupColor
                      : isWishlist
                        ? '#F59E0B'
                        : isDark
                          ? '#1E293B'
                          : '#CBD5E1';

                    return (
                      <G
                        key={province.code}
                        opacity={inFilter ? 1 : 0.2}
                        onPress={() => setSelectedProvinceCode(province.code)}>
                        {(isSelected || isVisited) && (
                          <Circle
                            cx={pos.x}
                            cy={pos.y}
                            r={province.mapRadius + (isSelected ? 5 : 2.5)}
                            fill={isVisited ? groupColor : '#F59E0B'}
                            fillOpacity={isSelected ? 0.3 : 0.16}
                          />
                        )}
                        <Circle
                          cx={pos.x}
                          cy={pos.y}
                          r={province.mapRadius}
                          fill={fill}
                          stroke={isSelected ? '#FFFFFF' : isDark ? '#0F172A' : '#FFFFFF'}
                          strokeWidth={isSelected ? 2.4 : 1.2}
                        />
                        {(isVisited || isSelected) && (
                          <SvgText
                            x={pos.x}
                            y={pos.y - province.mapRadius - 3}
                            fontSize={8.5}
                            fontWeight="700"
                            fill={isDark ? '#F8FAFC' : '#0F172A'}
                            textAnchor="middle">
                            {province.name}
                          </SvgText>
                        )}
                      </G>
                    );
                  })}
                </Svg>
              );
            })()
          ) : (
            <View style={styles.purePhCanvas}>
              {/* Soft archipelago landmass silhouettes */}
              <View
                pointerEvents="none"
                style={[
                  styles.phLandmassOval,
                  {
                    left: fallbackMapWidth * 0.475 - 48,
                    top: 390 * 0.34 - 66,
                    width: 96,
                    height: 132,
                    backgroundColor: isDark
                      ? 'rgba(59, 155, 255, 0.10)'
                      : 'rgba(255, 255, 255, 0.72)',
                  },
                ]}
              />
              <View
                pointerEvents="none"
                style={[
                  styles.phLandmassOval,
                  {
                    left: fallbackMapWidth * 0.62 - 58,
                    top: 390 * 0.59 - 34,
                    width: 116,
                    height: 68,
                    backgroundColor: isDark
                      ? 'rgba(45, 212, 191, 0.10)'
                      : 'rgba(255, 255, 255, 0.72)',
                  },
                ]}
              />
              <View
                pointerEvents="none"
                style={[
                  styles.phLandmassOval,
                  {
                    left: fallbackMapWidth * 0.68 - 60,
                    top: 390 * 0.81 - 46,
                    width: 120,
                    height: 92,
                    backgroundColor: isDark
                      ? 'rgba(251, 146, 60, 0.10)'
                      : 'rgba(255, 255, 255, 0.72)',
                  },
                ]}
              />

              {/* Archipelago region labels */}
              <ThemedText
                pointerEvents="none"
                style={[
                  styles.phRegionLabel,
                  { top: 76, color: isDark ? '#64748B' : '#475569' },
                ]}>
                LUZON
              </ThemedText>
              <ThemedText
                pointerEvents="none"
                style={[
                  styles.phRegionLabel,
                  { top: 218, color: isDark ? '#64748B' : '#475569' },
                ]}>
                VISAYAS
              </ThemedText>
              <ThemedText
                pointerEvents="none"
                style={[
                  styles.phRegionLabel,
                  { top: 320, color: isDark ? '#64748B' : '#475569' },
                ]}>
                MINDANAO
              </ThemedText>

              {PHILIPPINE_PROVINCES.map((province) => {
                const inFilter = islandFilter === 'all' || province.islandGroup === islandFilter;
                const pos = projectPhCoordToSvg(
                  province.lat,
                  province.lng,
                  Math.max(240, fallbackMapWidth),
                  390,
                  20
                );
                const rec = recordByCode.get(province.code);
                const isVisited = rec?.status === 'visited';
                const isWishlist = rec?.status === 'wishlist';
                const isSelected = selectedProvinceCode === province.code;

                const groupColor = isDark
                  ? ISLAND_COLORS[province.islandGroup].dark
                  : ISLAND_COLORS[province.islandGroup].light;

                const fill = isVisited
                  ? groupColor
                  : isWishlist
                    ? '#F59E0B'
                    : isDark
                      ? '#1E293B'
                      : '#CBD5E1';

                const diameter = Math.max(9, province.mapRadius * 1.85);
                const haloDiameter = diameter + (isSelected ? 10 : 5);

                return (
                  <Pressable
                    key={province.code}
                    accessibilityRole="button"
                    accessibilityLabel={`Stamp ${province.name}`}
                    hitSlop={6}
                    onPress={() => setSelectedProvinceCode(province.code)}
                    style={[
                      styles.pureProvinceNode,
                      {
                        left: pos.x - haloDiameter / 2,
                        top: pos.y - haloDiameter / 2,
                        width: haloDiameter,
                        height: haloDiameter,
                        opacity: inFilter ? 1 : 0.2,
                      },
                    ]}>
                    {(isSelected || isVisited) && (
                      <View
                        style={[
                          styles.pureProvinceHalo,
                          {
                            width: haloDiameter,
                            height: haloDiameter,
                            borderRadius: haloDiameter / 2,
                            backgroundColor: isVisited ? groupColor : '#F59E0B',
                            opacity: isSelected ? 0.3 : 0.18,
                          },
                        ]}
                      />
                    )}
                    <View
                      style={[
                        styles.pureProvinceDot,
                        {
                          width: diameter,
                          height: diameter,
                          borderRadius: diameter / 2,
                          backgroundColor: fill,
                          borderColor: isSelected ? '#FFFFFF' : isDark ? '#0F172A' : '#FFFFFF',
                          borderWidth: isSelected ? 2.2 : 1.2,
                        },
                      ]}
                    />
                    {(isVisited || isSelected) && (
                      <ThemedText
                        numberOfLines={1}
                        style={[
                          styles.pureProvinceLabel,
                          {
                            bottom: haloDiameter + 1,
                            color: isDark ? '#F8FAFC' : '#0F172A',
                          },
                        ]}>
                        {province.name}
                      </ThemedText>
                    )}
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>
      </View>

      {/* Searchable Province Checklist */}
      <View
        style={[
          styles.listCard,
          { backgroundColor: theme.surfaceCard, borderColor: theme.border },
        ]}>
        <View style={styles.listHeader}>
          <ThemedText style={[styles.listTitle, { color: theme.text }]}>
            Provinces ({visibleProvinces.length})
          </ThemedText>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.statusFilterRow}>
            {(['all', 'visited', 'wishlist', 'unvisited'] as const).map((key) => {
              const active = statusFilter === key;
              return (
                <Pressable
                  key={key}
                  onPress={() => setStatusFilter(key)}
                  style={[
                    styles.miniFilterPill,
                    { backgroundColor: active ? theme.primary : theme.pillMuted },
                  ]}>
                  <ThemedText
                    style={[
                      styles.miniFilterText,
                      { color: active ? theme.primaryText : theme.textSecondary },
                    ]}>
                    {key.charAt(0).toUpperCase() + key.slice(1)}
                  </ThemedText>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        <View
          style={[
            styles.searchBox,
            { backgroundColor: theme.inputBackground, borderColor: theme.border },
          ]}>
          <Ionicons name="search-outline" size={16} color={theme.textSecondary} />
          <TextInput
            value={provinceSearch}
            onChangeText={setProvinceSearch}
            placeholder="Search province, island, or spot (e.g. Siargao, Palawan)…"
            placeholderTextColor={theme.textSecondary}
            style={[styles.searchInput, { color: theme.text }]}
          />
          {provinceSearch.length > 0 && (
            <Pressable onPress={() => setProvinceSearch('')}>
              <Ionicons name="close-circle" size={16} color={theme.textSecondary} />
            </Pressable>
          )}
        </View>

        <View style={styles.provinceList}>
          {visibleProvinces.map((province) => {
            const rec = recordByCode.get(province.code);
            const isVisited = rec?.status === 'visited';
            const isWishlist = rec?.status === 'wishlist';
            const groupColor = isDark
              ? ISLAND_COLORS[province.islandGroup].dark
              : ISLAND_COLORS[province.islandGroup].light;

            return (
              <Pressable
                key={province.code}
                accessibilityRole="button"
                onPress={() => setSelectedProvinceCode(province.code)}
                style={[styles.provinceRow, { borderColor: theme.border }]}>
                <ThemedText style={styles.provinceEmoji}>{province.emoji}</ThemedText>
                <View style={styles.provinceInfo}>
                  <ThemedText style={[styles.provinceName, { color: theme.text }]}>
                    {province.name}
                  </ThemedText>
                  <ThemedText
                    numberOfLines={1}
                    style={[styles.provinceMeta, { color: theme.textSecondary }]}>
                    {province.region} · {province.highlight}
                  </ThemedText>
                </View>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Stamp ${province.name}`}
                  onPress={() => handleQuickToggle(province)}
                  style={[
                    styles.stampBtn,
                    isVisited
                      ? { backgroundColor: groupColor }
                      : isWishlist
                        ? { backgroundColor: '#F59E0B' }
                        : { backgroundColor: theme.pillMuted },
                  ]}>
                  <Ionicons
                    name={
                      isVisited
                        ? 'checkmark'
                        : isWishlist
                          ? 'bookmark'
                          : 'add'
                    }
                    size={15}
                    color={isVisited || isWishlist ? '#FFFFFF' : theme.textSecondary}
                  />
                  <ThemedText
                    style={[
                      styles.stampBtnText,
                      { color: isVisited || isWishlist ? '#FFFFFF' : theme.text },
                    ]}>
                    {isVisited
                      ? rec.visit_count > 1
                        ? `${rec.visit_count}x`
                        : 'Visited'
                      : isWishlist
                        ? 'Saved'
                        : 'Stamp'}
                  </ThemedText>
                </Pressable>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Interactive Province Stamp Sheet */}
      {activeProvince && (
        <ProvinceStampSheet
          key={activeProvince.code}
          province={activeProvince}
          existingRecord={recordByCode.get(activeProvince.code) ?? null}
          matchedTripsCount={tripMatchesByCode.get(activeProvince.code) ?? 0}
          isSaving={upsertMutation.isPending || removeMutation.isPending}
          onClose={() => setSelectedProvinceCode(null)}
          onSave={(payload) => {
            upsertMutation.mutate(
              {
                provinceCode: activeProvince.code,
                status: payload.status,
                visitCount: payload.visitCount,
                rating: payload.rating,
                notes: payload.notes,
              },
              {
                onSuccess: () => setSelectedProvinceCode(null),
              }
            );
          }}
          onRemove={() => {
            removeMutation.mutate(activeProvince.code, {
              onSuccess: () => setSelectedProvinceCode(null),
            });
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: Spacing.three,
  },
  passportCard: {
    borderRadius: 24,
    borderWidth: 1.5,
    padding: Spacing.three,
    gap: Spacing.two + 2,
  },
  passportHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  rankBadgeWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  rankEmoji: {
    fontSize: 28,
  },
  rankTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  rankTagline: {
    fontSize: 12,
    fontWeight: '500',
  },
  percentBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  percentText: {
    fontSize: 14,
    fontWeight: '800',
  },
  bigCountRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
    flexWrap: 'wrap',
  },
  bigCount: {
    fontSize: 32,
    fontWeight: '900',
    lineHeight: 36,
  },
  bigTotal: {
    fontSize: 14,
    fontWeight: '600',
  },
  wishlistChip: {
    marginLeft: 'auto',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
  },
  wishlistChipText: {
    fontSize: 11,
    fontWeight: '700',
  },
  progressTrack: {
    height: 8,
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  islandBarsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  islandMiniCard: {
    flex: 1,
    borderRadius: 14,
    padding: 10,
    gap: 4,
  },
  islandMiniLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  islandMiniCount: {
    fontSize: 14,
    fontWeight: '800',
  },
  miniTrack: {
    height: 4,
    borderRadius: 999,
    overflow: 'hidden',
  },
  miniFill: {
    height: '100%',
    borderRadius: 999,
  },
  passportActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 2,
  },
  passportActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
  },
  passportActionText: {
    fontSize: 12,
    fontWeight: '700',
  },
  mapCard: {
    borderRadius: 24,
    borderWidth: 1,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  mapCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  mapCardTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendText: {
    fontSize: 11,
    fontWeight: '600',
  },
  islandTabsRow: {
    flexDirection: 'row',
    gap: 6,
  },
  islandTabPill: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
  },
  islandTabText: {
    fontSize: 12,
    fontWeight: '700',
  },
  svgWrap: {
    width: '100%',
    alignItems: 'center',
  },
  purePhCanvas: {
    width: '100%',
    height: 390,
    position: 'relative',
    overflow: 'hidden',
  },
  phLandmassOval: {
    position: 'absolute',
    borderRadius: 999,
  },
  phRegionLabel: {
    position: 'absolute',
    left: 14,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  pureProvinceNode: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pureProvinceHalo: {
    position: 'absolute',
  },
  pureProvinceDot: {
    position: 'relative',
  },
  pureProvinceLabel: {
    position: 'absolute',
    width: 96,
    textAlign: 'center',
    fontSize: 9,
    fontWeight: '700',
    lineHeight: 11,
  },
  listCard: {
    borderRadius: 24,
    borderWidth: 1,
    padding: Spacing.three,
    gap: Spacing.two + 2,
  },
  listHeader: {
    gap: 8,
  },
  listTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  statusFilterRow: {
    gap: 6,
  },
  miniFilterPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  miniFilterText: {
    fontSize: 12,
    fontWeight: '700',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === 'ios' ? 10 : 6,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
  },
  provinceList: {
    gap: 8,
  },
  provinceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  provinceEmoji: {
    fontSize: 22,
  },
  provinceInfo: {
    flex: 1,
    gap: 2,
  },
  provinceName: {
    fontSize: 14,
    fontWeight: '700',
  },
  provinceMeta: {
    fontSize: 12,
  },
  stampBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
  },
  stampBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    padding: Spacing.four,
    gap: Spacing.three,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  modalTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  modalEmoji: {
    fontSize: 30,
  },
  modalTitleCol: {
    flex: 1,
    gap: 2,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '800',
  },
  modalSubtitle: {
    fontSize: 12,
    fontWeight: '500',
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  highlightBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 14,
  },
  highlightText: {
    fontSize: 12,
    flex: 1,
    lineHeight: 17,
  },
  matchedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  matchedPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  statusRow: {
    flexDirection: 'row',
    gap: 10,
  },
  statusOption: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: 1,
  },
  statusOptionText: {
    fontSize: 13,
    fontWeight: '700',
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  stepperControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  stepBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepValue: {
    fontSize: 16,
    fontWeight: '800',
    minWidth: 24,
    textAlign: 'center',
  },
  starsRow: {
    flexDirection: 'row',
    gap: 4,
  },
  starBtn: {
    padding: 4,
  },
  notesCol: {
    gap: 6,
  },
  notesInput: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    minHeight: 74,
    textAlignVertical: 'top',
    fontSize: 14,
  },
  modalActions: {
    gap: 8,
    marginTop: 4,
  },
});
