import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { MapboxCanvas } from '@/features/maps/components/mapbox-canvas';
import type { GeoCoordinate, MapPinFeature } from '@/features/maps/geo-utils';
import { useDownloadOfflinePackMutation } from '@/features/maps/hooks/use-maps';
import type { MapStyleKey } from '@/features/maps/mapbox-runtime';
import { buildOfflineRegionForTrip } from '@/features/maps/offline-maps-service';
import { getProvinceByCode, matchProvinceFromText } from '@/features/maps/provinces-data';
import { enumerateTripDays } from '@/features/trips/date-utils';
import { useTheme } from '@/hooks/use-theme';
import { useExploreStore } from '@/stores/explore-store';
import type { ItineraryItem, Trip } from '@/types/database';

export interface TripMapModalProps {
  visible: boolean;
  trip: Trip;
  items: readonly ItineraryItem[];
  onClose: () => void;
}

export function TripMapModal({ visible, trip, items, onClose }: TripMapModalProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const wifiOnlyDownloads = useExploreStore((state) => state.wifiOnlyDownloads);
  const downloadPackMutation = useDownloadOfflinePackMutation();

  const [selectedDay, setSelectedDay] = useState<'all' | string>('all');
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [mapStyle, setMapStyle] = useState<MapStyleKey>('streets');
  const [zoom, setZoom] = useState(11.5);

  const tripDays = useMemo(
    () => enumerateTripDays(trip.start_date, trip.end_date),
    [trip.start_date, trip.end_date]
  );

  const matchedProvince = useMemo(
    () =>
      getProvinceByCode(trip.province_code) ??
      matchProvinceFromText(trip.destination, trip.destination_region),
    [trip.destination, trip.destination_region, trip.province_code]
  );

  const offlineRegion = useMemo(() => buildOfflineRegionForTrip(trip), [trip]);

  const filteredItems = useMemo(() => {
    const active = items.filter((item) => !item.deleted_at);
    if (selectedDay === 'all') {
      return active;
    }
    return active.filter((item) => item.day_date === selectedDay);
  }, [items, selectedDay]);

  const geocodedStops = useMemo(
    () =>
      filteredItems.filter(
        (item): item is ItineraryItem & { latitude: number; longitude: number } =>
          typeof item.latitude === 'number' &&
          Number.isFinite(item.latitude) &&
          typeof item.longitude === 'number' &&
          Number.isFinite(item.longitude)
      ),
    [filteredItems]
  );

  const destinationCenter: GeoCoordinate = useMemo(() => {
    if (geocodedStops.length > 0) {
      return {
        latitude: geocodedStops[0].latitude,
        longitude: geocodedStops[0].longitude,
      };
    }
    if (typeof trip.latitude === 'number' && typeof trip.longitude === 'number') {
      return { latitude: trip.latitude, longitude: trip.longitude };
    }
    if (matchedProvince) {
      return { latitude: matchedProvince.lat, longitude: matchedProvince.lng };
    }
    return { latitude: 12.2, longitude: 122.4 };
  }, [geocodedStops, matchedProvince, trip.latitude, trip.longitude]);

  const pins = useMemo<MapPinFeature[]>(() => {
    if (geocodedStops.length === 0) {
      return [
        {
          id: `trip-center:${trip.id}`,
          title: trip.destination,
          subtitle: trip.title,
          latitude: destinationCenter.latitude,
          longitude: destinationCenter.longitude,
          category: 'trip',
          kind: 'trip',
          isSelected: true,
        },
      ];
    }

    return geocodedStops.map((stop, idx) => ({
      id: stop.id,
      title: stop.title,
      subtitle: stop.location_name ?? undefined,
      latitude: stop.latitude,
      longitude: stop.longitude,
      category: stop.category,
      kind: 'stop',
      orderNumber: idx + 1,
      isSelected: selectedPinId === stop.id,
    }));
  }, [destinationCenter, geocodedStops, selectedPinId, trip.destination, trip.id, trip.title]);

  const activeCenter = useMemo(() => {
    if (selectedPinId) {
      const found = pins.find((p) => p.id === selectedPinId);
      if (found) {
        return { latitude: found.latitude, longitude: found.longitude };
      }
    }
    return destinationCenter;
  }, [destinationCenter, pins, selectedPinId]);

  const routePoints = useMemo<GeoCoordinate[]>(
    () => geocodedStops.map((stop) => ({ latitude: stop.latitude, longitude: stop.longitude })),
    [geocodedStops]
  );

  const handleDownloadTripMap = async () => {
    if (!offlineRegion) {
      Alert.alert(
        'Location needed',
        'Add a stop with a location pin or select a Philippine destination to download its offline map.'
      );
      return;
    }

    try {
      await downloadPackMutation.mutateAsync({
        region: offlineRegion,
        styleKey: mapStyle,
        wifiOnly: wifiOnlyDownloads,
      });
      Alert.alert(
        'Offline map ready',
        `Saved "${offlineRegion.name}" for offline viewing during ${trip.title}.`
      );
    } catch (error) {
      Alert.alert(
        'Download failed',
        error instanceof Error ? error.message : 'Unable to save offline map right now.'
      );
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View
        style={[
          styles.screen,
          {
            backgroundColor: theme.background,
            paddingTop: insets.top + Spacing.two,
            paddingBottom: insets.bottom + Spacing.three,
          },
        ]}>
        {/* Header */}
        <View style={styles.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close trip map"
            onPress={onClose}
            style={[styles.headerBtn, { backgroundColor: theme.pillMuted }]}>
            <Ionicons name="close" size={20} color={theme.text} />
          </Pressable>
          <View style={styles.headerTitleCol}>
            <ThemedText numberOfLines={1} style={[styles.headerTitle, { color: theme.text }]}>
              {trip.cover_emoji} {trip.title}
            </ThemedText>
            <ThemedText style={[styles.headerSub, { color: theme.textSecondary }]}>
              {geocodedStops.length} mapped stop{geocodedStops.length === 1 ? '' : 's'} ·{' '}
              {trip.destination}
            </ThemedText>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => void handleDownloadTripMap()}
            disabled={downloadPackMutation.isPending}
            style={[styles.offlinePill, { backgroundColor: `${theme.primary}18` }]}>
            <Ionicons name="cloud-download-outline" size={15} color={theme.primary} />
            <ThemedText style={[styles.offlinePillText, { color: theme.primary }]}>
              {downloadPackMutation.isPending ? 'Saving…' : 'Offline'}
            </ThemedText>
          </Pressable>
        </View>

        {/* Day filter strip */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.dayStrip}>
          <Pressable
            onPress={() => {
              setSelectedDay('all');
              setSelectedPinId(null);
            }}
            style={[
              styles.dayPill,
              {
                backgroundColor: selectedDay === 'all' ? theme.primary : theme.pillMuted,
              },
            ]}>
            <ThemedText
              style={[
                styles.dayPillText,
                { color: selectedDay === 'all' ? theme.primaryText : theme.text },
              ]}>
              All Days
            </ThemedText>
          </Pressable>
          {tripDays.map((day) => {
            const active = selectedDay === day.isoDate;
            return (
              <Pressable
                key={day.isoDate}
                onPress={() => {
                  setSelectedDay(day.isoDate);
                  setSelectedPinId(null);
                }}
                style={[
                  styles.dayPill,
                  {
                    backgroundColor: active ? theme.primary : theme.pillMuted,
                  },
                ]}>
                <ThemedText
                  style={[
                    styles.dayPillText,
                    { color: active ? theme.primaryText : theme.text },
                  ]}>
                  Day {day.dayNumber}
                </ThemedText>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Interactive Mapbox Canvas */}
        <View style={styles.mapWrap}>
          <MapboxCanvas
            center={activeCenter}
            zoom={zoom}
            styleKey={mapStyle}
            pins={pins}
            routePoints={routePoints}
            highlightBounds={offlineRegion?.bounds ?? null}
            height={380}
            onSelectPin={(id) => {
              setSelectedPinId(id);
              setZoom(13);
            }}
            onStyleChange={setMapStyle}
            onZoomChange={setZoom}
          />
        </View>

        {/* Stops list */}
        <ScrollView contentContainerStyle={styles.stopsList}>
          {geocodedStops.length === 0 ? (
            <View
              style={[
                styles.emptyCard,
                { backgroundColor: theme.surfaceCard, borderColor: theme.border },
              ]}>
              <Ionicons name="pin-outline" size={22} color={theme.primary} />
              <ThemedText style={[styles.emptyTitle, { color: theme.text }]}>
                Showing {trip.destination} region
              </ThemedText>
              <ThemedText style={[styles.emptyDesc, { color: theme.textSecondary }]}>
                Add stops from Explore or pick a place suggestion when creating a stop to plot your
                turn-by-turn itinerary pins on this map.
              </ThemedText>
            </View>
          ) : (
            geocodedStops.map((stop, idx) => {
              const active = selectedPinId === stop.id;
              return (
                <Pressable
                  key={stop.id}
                  onPress={() => {
                    setSelectedPinId(stop.id);
                    setZoom(13.5);
                  }}
                  style={[
                    styles.stopCard,
                    {
                      backgroundColor: theme.surfaceCard,
                      borderColor: active ? theme.primary : theme.border,
                    },
                  ]}>
                  <View style={[styles.orderCircle, { backgroundColor: theme.primary }]}>
                    <ThemedText style={[styles.orderNum, { color: theme.primaryText }]}>
                      {idx + 1}
                    </ThemedText>
                  </View>
                  <View style={styles.stopInfo}>
                    <ThemedText style={[styles.stopTitle, { color: theme.text }]}>
                      {stop.title}
                    </ThemedText>
                    <ThemedText numberOfLines={1} style={[styles.stopSub, { color: theme.textSecondary }]}>
                      {stop.start_time ? `${stop.start_time} · ` : ''}
                      {stop.location_name || `${stop.latitude.toFixed(3)}, ${stop.longitude.toFixed(3)}`}
                    </ThemedText>
                  </View>
                  <Ionicons name="navigate-circle-outline" size={20} color={theme.primary} />
                </Pressable>
              );
            })
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    paddingHorizontal: Spacing.three,
    gap: Spacing.two + 2,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleCol: {
    flex: 1,
    gap: 2,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
  headerSub: {
    fontSize: 12,
    fontWeight: '500',
  },
  offlinePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
  },
  offlinePillText: {
    fontSize: 12,
    fontWeight: '800',
  },
  dayStrip: {
    gap: 8,
    paddingVertical: 2,
  },
  dayPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
  },
  dayPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  mapWrap: {
    width: '100%',
  },
  stopsList: {
    gap: 8,
    paddingBottom: Spacing.four,
  },
  emptyCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: Spacing.three,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  emptyDesc: {
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
  },
  stopCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 16,
    borderWidth: 1.5,
    padding: 12,
  },
  orderCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orderNum: {
    fontSize: 12,
    fontWeight: '800',
  },
  stopInfo: {
    flex: 1,
    gap: 2,
  },
  stopTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  stopSub: {
    fontSize: 12,
  },
});
