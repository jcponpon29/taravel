import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Spacing } from '@/constants/theme';
import type { DiscoveryPlace } from '@/features/explore/curated-places';
import { buildInitialStopFromPlace } from '@/features/explore/plan-trip-from-place';
import { createItineraryItemOfflineFirst } from '@/features/itinerary/itinerary-service';
import {
  buildBoundsAroundPoint,
  estimateOfflinePackSizeMb,
  formatDistanceLabel,
  haversineDistanceKm,
  type GeoCoordinate,
} from '@/features/maps/geo-utils';
import {
  useDownloadOfflinePackMutation,
  useUpsertVisitedProvinceMutation,
} from '@/features/maps/hooks/use-maps';
import type { OfflineRegionPreset } from '@/features/maps/offline-maps-service';
import { getProvinceByCode } from '@/features/maps/provinces-data';
import { enumerateTripDays } from '@/features/trips/date-utils';
import { useTripsQuery } from '@/features/trips/hooks/use-trips';
import { useTheme } from '@/hooks/use-theme';
import { queryClient } from '@/services/query-client';
import { useAuthStore } from '@/stores/auth-store';
import { useExploreStore } from '@/stores/explore-store';

export interface PlaceDetailSheetProps {
  place: DiscoveryPlace | null;
  userLocation: GeoCoordinate | null;
  onClose: () => void;
}

export function PlaceDetailSheet({ place, userLocation, onClose }: PlaceDetailSheetProps) {
  const theme = useTheme();
  const userId = useAuthStore((state) => state.user?.id);
  const mapStyle = useExploreStore((state) => state.mapStyle);
  const wifiOnlyDownloads = useExploreStore((state) => state.wifiOnlyDownloads);
  const setPendingTripSeedPlace = useExploreStore((state) => state.setPendingTripSeedPlace);

  const tripsQuery = useTripsQuery();
  const upsertProvinceMutation = useUpsertVisitedProvinceMutation();
  const downloadPackMutation = useDownloadOfflinePackMutation();

  const [showTripPicker, setShowTripPicker] = useState(false);
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);
  const [selectedDayDate, setSelectedDayDate] = useState<string | null>(null);
  const [isAddingStop, setIsAddingStop] = useState(false);

  const trips = useMemo(() => tripsQuery.data ?? [], [tripsQuery.data]);
  const selectedTrip = useMemo(
    () => trips.find((t) => t.id === selectedTripId) ?? trips[0] ?? null,
    [selectedTripId, trips]
  );
  const selectedTripDays = useMemo(
    () => (selectedTrip ? enumerateTripDays(selectedTrip.start_date, selectedTrip.end_date) : []),
    [selectedTrip]
  );

  if (!place) {
    return null;
  }

  const province = getProvinceByCode(place.provinceCode);
  const distanceLabel = userLocation
    ? formatDistanceLabel(haversineDistanceKm(userLocation, place))
    : null;

  const sourceBadge =
    place.source === 'geoapify'
      ? 'Geoapify Live'
      : place.source === 'osm_places'
        ? 'OpenStreetMap Live'
        : place.source === 'google_places'
          ? 'Google Places Live'
          : place.source === 'cached_places'
            ? 'Live Places · Cached'
            : 'Offline Guide';

  const handleClose = () => {
    setShowTripPicker(false);
    setSelectedTripId(null);
    setSelectedDayDate(null);
    onClose();
  };

  const handleStartNewTrip = () => {
    if (!userId) {
      Alert.alert('Sign in required', 'Sign in to plan a new trip.');
      return;
    }
    setPendingTripSeedPlace(place);
    handleClose();
    router.push({
      pathname: '/trips/create',
      params: { fromPlace: '1' },
    });
  };

  const handleAddStopToTrip = async () => {
    if (!userId) {
      Alert.alert('Sign in required', 'Sign in to add stops to your trips.');
      return;
    }
    if (!selectedTrip) {
      handleStartNewTrip();
      return;
    }

    setIsAddingStop(true);
    try {
      await createItineraryItemOfflineFirst(
        userId,
        selectedTrip.id,
        buildInitialStopFromPlace(place, selectedDayDate ?? selectedTripDays[0]?.isoDate ?? null)
      );
      void queryClient.invalidateQueries({ queryKey: ['itinerary', selectedTrip.id] });
      void queryClient.invalidateQueries({ queryKey: ['trips', userId] });
      void queryClient.invalidateQueries({ queryKey: ['sync'] });
      Alert.alert(
        'Added to itinerary!',
        `"${place.name}" was saved to "${selectedTrip.title}" (works offline too).`
      );
      handleClose();
    } catch (error) {
      Alert.alert(
        'Could not add stop',
        error instanceof Error ? error.message : 'Please try again.'
      );
    } finally {
      setIsAddingStop(false);
    }
  };

  const handleStampProvince = () => {
    if (!province) {
      return;
    }
    upsertProvinceMutation.mutate(
      {
        provinceCode: province.code,
        status: 'visited',
        visitCount: 1,
      },
      {
        onSuccess: () => {
          Alert.alert('Province stamped!', `${province.name} is now marked as Visited on your map.`);
        },
      }
    );
  };

  const handleDownloadAreaPack = async () => {
    const bounds = buildBoundsAroundPoint(place, 16);
    const region: OfflineRegionPreset = {
      id: `place-${place.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
      name: place.provinceName || place.name,
      subtitle: place.shortAddress || place.formattedAddress,
      emoji: province?.emoji ?? '🗺️',
      provinceCode: place.provinceCode,
      bounds,
      minZoom: 9,
      maxZoom: 14,
      estimatedMb: estimateOfflinePackSizeMb(bounds, 9, 14),
    };
    try {
      await downloadPackMutation.mutateAsync({
        region,
        styleKey: mapStyle,
        wifiOnly: wifiOnlyDownloads,
      });
      Alert.alert('Offline map saved', `Map pack for ${region.name} is ready for offline use.`);
    } catch (error) {
      Alert.alert(
        'Download failed',
        error instanceof Error ? error.message : 'Unable to save offline map right now.'
      );
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={handleClose}>
      <View style={styles.backdrop}>
        <View
          style={[
            styles.sheet,
            { backgroundColor: theme.surfaceCard, borderColor: theme.border },
          ]}>
          <View style={styles.sheetHeader}>
            <View style={styles.titleCol}>
              <View style={styles.badgesRow}>
                <View style={[styles.badge, { backgroundColor: `${theme.primary}18` }]}>
                  <ThemedText style={[styles.badgeText, { color: theme.primary }]}>
                    {place.category.replace('_', ' ')}
                  </ThemedText>
                </View>
                <View style={[styles.badge, { backgroundColor: theme.pillMuted }]}>
                  <ThemedText style={[styles.badgeText, { color: theme.textSecondary }]}>
                    {sourceBadge}
                  </ThemedText>
                </View>
                {place.openNow === true && (
                  <View style={[styles.badge, { backgroundColor: theme.successBackground }]}>
                    <ThemedText style={[styles.badgeText, { color: theme.success }]}>
                      Open now
                    </ThemedText>
                  </View>
                )}
              </View>
              <ThemedText style={[styles.placeName, { color: theme.text }]}>
                {place.name}
              </ThemedText>
              <ThemedText style={[styles.address, { color: theme.textSecondary }]}>
                {place.formattedAddress || place.shortAddress}
              </ThemedText>
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close place details"
              onPress={handleClose}
              style={[styles.closeBtn, { backgroundColor: theme.pillMuted }]}>
              <Ionicons name="close" size={18} color={theme.text} />
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollBody}>
            {/* Metrics strip */}
            <View style={styles.metricsStrip}>
              {place.rating !== null && (
                <View style={[styles.metricPill, { backgroundColor: theme.backgroundElement }]}>
                  <Ionicons name="star" size={14} color="#F59E0B" />
                  <ThemedText style={[styles.metricText, { color: theme.text }]}>
                    {place.rating.toFixed(1)}
                    {place.userRatingCount
                      ? ` (${place.userRatingCount.toLocaleString()})`
                      : ''}
                  </ThemedText>
                </View>
              )}
              {distanceLabel && (
                <View style={[styles.metricPill, { backgroundColor: theme.backgroundElement }]}>
                  <Ionicons name="navigate-outline" size={13} color={theme.primary} />
                  <ThemedText style={[styles.metricText, { color: theme.text }]}>
                    {distanceLabel}
                  </ThemedText>
                </View>
              )}
              {province && (
                <View style={[styles.metricPill, { backgroundColor: theme.backgroundElement }]}>
                  <ThemedText style={styles.tinyEmoji}>{province.emoji}</ThemedText>
                  <ThemedText style={[styles.metricText, { color: theme.text }]}>
                    {province.name}
                  </ThemedText>
                </View>
              )}
            </View>

            {place.summary && (
              <ThemedText style={[styles.summaryText, { color: theme.text }]}>
                {place.summary}
              </ThemedText>
            )}

            {place.bestTime && (
              <View style={[styles.tipBox, { backgroundColor: theme.backgroundElement }]}>
                <Ionicons name="time-outline" size={15} color={theme.primary} />
                <ThemedText style={[styles.tipText, { color: theme.textSecondary }]}>
                  Best time to go: {place.bestTime}
                </ThemedText>
              </View>
            )}

            <ThemedText style={[styles.coordsText, { color: theme.textSecondary }]}>
              GPS: {place.latitude.toFixed(4)}° N, {place.longitude.toFixed(4)}° E
            </ThemedText>

            {/* Quick Add to Trip inline picker */}
            {showTripPicker && (
              <View
                style={[
                  styles.tripPickerBox,
                  { backgroundColor: theme.backgroundElement, borderColor: theme.border },
                ]}>
                <View style={styles.pickerHeaderRow}>
                  <ThemedText style={[styles.pickerTitle, { color: theme.text }]}>
                    Choose a trip & day
                  </ThemedText>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Close trip picker"
                    onPress={() => setShowTripPicker(false)}
                    hitSlop={8}>
                    <ThemedText style={[styles.pickerCancelText, { color: theme.textSecondary }]}>
                      Cancel
                    </ThemedText>
                  </Pressable>
                </View>

                {trips.length === 0 ? (
                  <ThemedText style={[styles.emptyTripsText, { color: theme.textSecondary }]}>
                    You don’t have a trip yet. Start a new trip pre-filled with this spot!
                  </ThemedText>
                ) : (
                  <>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.pickerRow}>
                      {trips.map((trip) => {
                        const active = selectedTrip?.id === trip.id;
                        return (
                          <Pressable
                            key={trip.id}
                            onPress={() => {
                              setSelectedTripId(trip.id);
                              setSelectedDayDate(null);
                            }}
                            style={[
                              styles.tripChip,
                              {
                                backgroundColor: active ? theme.primary : theme.surfaceCard,
                                borderColor: active ? theme.primary : theme.border,
                              },
                            ]}>
                            <ThemedText
                              style={[
                                styles.tripChipText,
                                { color: active ? theme.primaryText : theme.text },
                              ]}>
                              {trip.cover_emoji} {trip.title}
                            </ThemedText>
                          </Pressable>
                        );
                      })}

                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Start a new trip with this place"
                        onPress={handleStartNewTrip}
                        style={[
                          styles.newTripChip,
                          {
                            backgroundColor: `${theme.primary}12`,
                            borderColor: theme.primary,
                          },
                        ]}>
                        <Ionicons name="add-circle-outline" size={15} color={theme.primary} />
                        <ThemedText style={[styles.tripChipText, { color: theme.primary }]}>
                          New trip
                        </ThemedText>
                      </Pressable>
                    </ScrollView>

                    {selectedTripDays.length > 0 && (
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.pickerRow}>
                        {selectedTripDays.map((day) => {
                          const active =
                            (selectedDayDate ?? selectedTripDays[0]?.isoDate) === day.isoDate;
                          return (
                            <Pressable
                              key={day.isoDate}
                              onPress={() => setSelectedDayDate(day.isoDate)}
                              style={[
                                styles.dayChip,
                                {
                                  backgroundColor: active ? theme.primary : theme.surfaceCard,
                                  borderColor: active ? theme.primary : theme.border,
                                },
                              ]}>
                              <ThemedText
                                style={[
                                  styles.dayChipText,
                                  { color: active ? theme.primaryText : theme.text },
                                ]}>
                                Day {day.dayNumber} · {day.shortLabel}
                              </ThemedText>
                            </Pressable>
                          );
                        })}
                      </ScrollView>
                    )}
                  </>
                )}

                <Button
                  label={trips.length === 0 ? 'Start a New Trip Here' : 'Confirm add to itinerary'}
                  onPress={() => void handleAddStopToTrip()}
                  loading={isAddingStop}
                />

                {trips.length > 0 && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Start a new trip instead"
                    onPress={handleStartNewTrip}
                    style={[
                      styles.newTripOutlineBtn,
                      {
                        backgroundColor: theme.surfaceCard,
                        borderColor: theme.primary,
                      },
                    ]}>
                    <Ionicons name="airplane-outline" size={16} color={theme.primary} />
                    <ThemedText style={[styles.newTripOutlineText, { color: theme.primary }]}>
                      Or start a new trip here
                    </ThemedText>
                  </Pressable>
                )}
              </View>
            )}

            {/* Action buttons */}
            <View style={styles.actionsCol}>
              {!showTripPicker &&
                (trips.length > 0 ? (
                  <>
                    <Button
                      label="Add to Existing Trip"
                      onPress={() => setShowTripPicker(true)}
                    />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Start a new trip with this place"
                      onPress={handleStartNewTrip}
                      style={[
                        styles.newTripOutlineBtn,
                        {
                          backgroundColor: `${theme.primary}10`,
                          borderColor: theme.primary,
                        },
                      ]}>
                      <Ionicons name="add-circle-outline" size={18} color={theme.primary} />
                      <ThemedText style={[styles.newTripOutlineText, { color: theme.primary }]}>
                        Start a New Trip Here
                      </ThemedText>
                    </Pressable>
                  </>
                ) : (
                  <Button label="Start a New Trip Here" onPress={handleStartNewTrip} />
                ))}

              <View style={styles.secondaryActionsRow}>
                {province && (
                  <Pressable
                    accessibilityRole="button"
                    onPress={handleStampProvince}
                    disabled={upsertProvinceMutation.isPending}
                    style={[
                      styles.secondaryActionBtn,
                      { backgroundColor: theme.pillMuted, borderColor: theme.border },
                    ]}>
                    <Ionicons name="flag-outline" size={15} color={theme.primary} />
                    <ThemedText style={[styles.secondaryActionText, { color: theme.text }]}>
                      Stamp {province.name}
                    </ThemedText>
                  </Pressable>
                )}

                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handleDownloadAreaPack()}
                  disabled={downloadPackMutation.isPending}
                  style={[
                    styles.secondaryActionBtn,
                    { backgroundColor: theme.pillMuted, borderColor: theme.border },
                  ]}>
                  <Ionicons name="cloud-download-outline" size={15} color={theme.primary} />
                  <ThemedText style={[styles.secondaryActionText, { color: theme.text }]}>
                    {downloadPackMutation.isPending ? 'Saving…' : 'Save Offline Map'}
                  </ThemedText>
                </Pressable>
              </View>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.52)',
    justifyContent: 'flex-end',
  },
  sheet: {
    maxHeight: '82%',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    padding: Spacing.four,
    gap: Spacing.three,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  titleCol: {
    flex: 1,
    gap: 6,
  },
  badgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  badge: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'capitalize',
  },
  placeName: {
    fontSize: 21,
    fontWeight: '800',
    lineHeight: 26,
  },
  address: {
    fontSize: 13,
    lineHeight: 18,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollBody: {
    gap: Spacing.three,
    paddingBottom: Spacing.two,
  },
  metricsStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  metricPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  metricText: {
    fontSize: 12,
    fontWeight: '700',
  },
  tinyEmoji: {
    fontSize: 13,
  },
  summaryText: {
    fontSize: 14,
    lineHeight: 21,
  },
  tipBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 14,
  },
  tipText: {
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  coordsText: {
    fontSize: 11,
    fontWeight: '600',
  },
  tripPickerBox: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  pickerHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  pickerTitle: {
    fontSize: 14,
    fontWeight: '800',
  },
  pickerCancelText: {
    fontSize: 12,
    fontWeight: '700',
  },
  emptyTripsText: {
    fontSize: 13,
  },
  pickerRow: {
    gap: 8,
  },
  tripChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  newTripChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1.2,
    borderStyle: 'dashed',
  },
  newTripOutlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 46,
    borderRadius: 16,
    borderWidth: 1.2,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  newTripOutlineText: {
    fontSize: 14,
    fontWeight: '800',
  },
  tripChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  dayChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  dayChipText: {
    fontSize: 11,
    fontWeight: '700',
  },
  actionsCol: {
    gap: 10,
  },
  secondaryActionsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  secondaryActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: 1,
  },
  secondaryActionText: {
    fontSize: 12,
    fontWeight: '700',
  },
});
