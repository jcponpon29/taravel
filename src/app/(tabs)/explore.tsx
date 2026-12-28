import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { OfflineBanner } from '@/components/ui/offline-banner';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { generateUuid } from '@/database/uuid';
import { SkyBackdrop } from '@/features/auth/components/sky-backdrop';
import { PlaceDetailSheet } from '@/features/explore/components/place-detail-sheet';
import {
  DISCOVERY_CATEGORIES,
  type DiscoveryPlace,
} from '@/features/explore/curated-places';
import {
  useDiscoveryPlacesQuery,
  usePlaceAutocompleteQuery,
} from '@/features/explore/hooks/use-explore';
import {
  fetchPlaceDetails,
  type PlaceAutocompleteSuggestion,
} from '@/features/explore/places-service';
import { MapboxCanvas } from '@/features/maps/components/mapbox-canvas';
import { OfflineMapsManager } from '@/features/maps/components/offline-maps-manager';
import { VisitedProvincesMap } from '@/features/maps/components/visited-provinces-map';
import {
  formatDistanceLabel,
  haversineDistanceKm,
  type BoundingBox,
  type MapPinFeature,
} from '@/features/maps/geo-utils';
import { useOfflineMapPacksQuery, useVisitedProvincesQuery } from '@/features/maps/hooks/use-maps';
import { getOptionalExpoLocation } from '@/features/maps/location-runtime';
import type { OfflineRegionPreset } from '@/features/maps/offline-maps-service';
import {
  computeProvinceStats,
  getProvinceByCode,
  matchProvinceFromText,
} from '@/features/maps/provinces-data';
import { SyncStatusPill } from '@/features/trips/components/sync-status-pill';
import { useTripsQuery } from '@/features/trips/hooks/use-trips';
import { useTheme } from '@/hooks/use-theme';
import { useAiStore } from '@/stores/ai-store';
import {
  DEFAULT_PH_CENTER,
  useExploreStore,
  type ExploreSubTab,
} from '@/stores/explore-store';

const EXPLORE_SUB_TABS: readonly {
  id: ExploreSubTab;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  { id: 'map', label: 'Discover', icon: 'map-outline' },
  { id: 'provinces', label: 'Visited PH', icon: 'flag-outline' },
  { id: 'offline', label: 'Offline Maps', icon: 'cloud-download-outline' },
] as const;

export default function ExploreScreen() {
  const theme = useTheme();
  const safeAreaInsets = useSafeAreaInsets();
  const openAiWithContext = useAiStore((state) => state.openAiWithContext);

  const activeTab = useExploreStore((state) => state.activeTab);
  const setActiveTab = useExploreStore((state) => state.setActiveTab);
  const mapStyle = useExploreStore((state) => state.mapStyle);
  const setMapStyle = useExploreStore((state) => state.setMapStyle);
  const searchQuery = useExploreStore((state) => state.searchQuery);
  const setSearchQuery = useExploreStore((state) => state.setSearchQuery);
  const selectedCategory = useExploreStore((state) => state.selectedCategory);
  const setSelectedCategory = useExploreStore((state) => state.setSelectedCategory);
  const selectedPlace = useExploreStore((state) => state.selectedPlace);
  const setSelectedPlace = useExploreStore((state) => state.setSelectedPlace);
  const nearOnly = useExploreStore((state) => state.nearOnly);
  const setNearOnly = useExploreStore((state) => state.setNearOnly);
  const cameraCenter = useExploreStore((state) => state.cameraCenter);
  const cameraZoom = useExploreStore((state) => state.cameraZoom);
  const focusCamera = useExploreStore((state) => state.focusCamera);
  const userLocation = useExploreStore((state) => state.userLocation);
  const setUserLocation = useExploreStore((state) => state.setUserLocation);

  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [isResolvingPlace, setIsResolvingPlace] = useState(false);
  const [previewBounds, setPreviewBounds] = useState<BoundingBox | null>(null);
  const [sessionToken, setSessionToken] = useState<string>(() => generateUuid());

  const tripsQuery = useTripsQuery();
  const visitedProvincesQuery = useVisitedProvincesQuery();
  const offlinePacksQuery = useOfflineMapPacksQuery();

  const placesQuery = useDiscoveryPlacesQuery({
    query: searchQuery,
    category: selectedCategory,
    near: userLocation,
    nearOnly,
  });

  const autocompleteQuery = usePlaceAutocompleteQuery({
    query: searchQuery,
    sessionToken,
    near: userLocation,
    enabled: isSearchFocused && activeTab === 'map',
  });

  const places = useMemo(() => placesQuery.data?.places ?? [], [placesQuery.data]);
  const trips = useMemo(() => tripsQuery.data ?? [], [tripsQuery.data]);
  const visitedStats = useMemo(
    () => computeProvinceStats(visitedProvincesQuery.data ?? []),
    [visitedProvincesQuery.data]
  );
  const readyPacksCount = useMemo(
    () => (offlinePacksQuery.data ?? []).filter((p) => p.status === 'ready').length,
    [offlinePacksQuery.data]
  );

  // Merge discovered places + user's geocoded/matched trips onto the Mapbox canvas
  const mapPins = useMemo<MapPinFeature[]>(() => {
    const placePins: MapPinFeature[] = places.map((place) => ({
      id: place.id,
      title: place.name,
      subtitle: place.shortAddress,
      latitude: place.latitude,
      longitude: place.longitude,
      category: place.category,
      kind: 'place',
      isSelected: selectedPlace?.id === place.id,
    }));

    const tripPins: MapPinFeature[] = [];
    for (const trip of trips) {
      const matched =
        getProvinceByCode(trip.province_code) ??
        matchProvinceFromText(trip.destination, trip.destination_region);
      const lat = trip.latitude ?? matched?.lat ?? null;
      const lng = trip.longitude ?? matched?.lng ?? null;
      if (lat !== null && lng !== null) {
        tripPins.push({
          id: `trip:${trip.id}`,
          title: `${trip.cover_emoji} ${trip.destination}`,
          subtitle: trip.title,
          latitude: lat,
          longitude: lng,
          category: 'trip',
          kind: 'trip',
        });
      }
    }

    return [...placePins, ...tripPins];
  }, [places, selectedPlace?.id, trips]);

  const placeById = useMemo(() => {
    const map = new Map<string, DiscoveryPlace>();
    for (const place of places) {
      map.set(place.id, place);
    }
    return map;
  }, [places]);

  const handleLocateMe = async (enableNearFilter = false) => {
    setIsLocating(true);
    try {
      const Location = getOptionalExpoLocation();
      if (!Location) {
        Alert.alert(
          'GPS needs a native rebuild',
          'Your current dev build does not include ExpoLocation yet. Centered on the Philippines map — rebuild your dev client once to enable GPS Near Me.'
        );
        focusCamera(DEFAULT_PH_CENTER, 5.4);
        return;
      }
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        Alert.alert(
          'Location permission',
          'Enable location access in settings to discover nearby spots around you.'
        );
        return;
      }
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const coords = {
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
      };
      setUserLocation(coords);
      focusCamera(coords, 11.5);
      if (enableNearFilter) {
        setNearOnly(true);
      }
    } catch {
      Alert.alert(
        'Location unavailable',
        'Could not fetch GPS coordinates right now. Centered on the Philippines map.'
      );
      focusCamera(DEFAULT_PH_CENTER, 5.4);
    } finally {
      setIsLocating(false);
    }
  };

  const handleSelectSuggestion = async (suggestion: PlaceAutocompleteSuggestion) => {
    setIsSearchFocused(false);
    setSearchQuery(suggestion.mainText);

    if (suggestion.curatedPlace) {
      setSelectedPlace(suggestion.curatedPlace);
      return;
    }

    if (suggestion.resolvedPlace) {
      const resolvedId = suggestion.resolvedPlace.id;
      setSelectedPlace(suggestion.resolvedPlace);
      focusCamera(
        {
          latitude: suggestion.resolvedPlace.latitude,
          longitude: suggestion.resolvedPlace.longitude,
        },
        13
      );
      // Optionally enrich details (website, phone, opening hours) in the background
      void fetchPlaceDetails(suggestion.placeId, sessionToken).then((enriched) => {
        if (enriched && useExploreStore.getState().selectedPlace?.id === resolvedId) {
          setSelectedPlace(enriched);
        }
      });
      return;
    }

    setIsResolvingPlace(true);
    try {
      const details = await fetchPlaceDetails(suggestion.placeId, sessionToken);
      // Rotate session token after completing a details lookup
      setSessionToken(generateUuid());
      if (details) {
        setSelectedPlace(details);
      }
    } finally {
      setIsResolvingPlace(false);
    }
  };

  const handleSelectPin = (pinId: string) => {
    const place = placeById.get(pinId);
    if (place) {
      setSelectedPlace(place);
      return;
    }
    const pin = mapPins.find((entry) => entry.id === pinId);
    if (pin) {
      focusCamera({ latitude: pin.latitude, longitude: pin.longitude }, 10.5);
    }
  };

  const handlePreviewRegionOnMap = (region: OfflineRegionPreset) => {
    const midLat = (region.bounds.neLat + region.bounds.swLat) / 2;
    const midLng = (region.bounds.neLng + region.bounds.swLng) / 2;
    setPreviewBounds(region.bounds);
    focusCamera({ latitude: midLat, longitude: midLng }, Math.max(9.5, region.minZoom));
    setActiveTab('map');
  };

  const dataSourceLabel =
    placesQuery.data?.source === 'geoapify'
      ? 'Geoapify Live'
      : placesQuery.data?.source === 'osm_places'
        ? 'OpenStreetMap Live'
        : placesQuery.data?.source === 'google_places'
          ? 'Google Places Live'
          : placesQuery.data?.source === 'cached_places'
            ? 'Live Places · Cached'
            : 'Curated Offline Guide';

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <SkyBackdrop height={210} showPlane />

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop:
              Platform.OS === 'web'
                ? Spacing.six
                : Math.max(safeAreaInsets.top, Spacing.three) + Spacing.two,
            paddingBottom: safeAreaInsets.bottom + BottomTabInset + Spacing.four,
          },
        ]}>
        <View style={styles.innerContainer}>
          {/* Top Mayi Header */}
          <View style={styles.topHeader}>
            <View style={styles.headerTextCol}>
              <ThemedText style={[styles.headerTitle, { color: theme.text }]}>Explore</ThemedText>
              <ThemedText style={[styles.headerSub, { color: theme.textSecondary }]}>
                {activeTab === 'map'
                  ? 'Mapbox maps & live places discovery'
                  : activeTab === 'provinces'
                    ? `${visitedStats.visitedCount}/${visitedStats.totalProvinces} PH provinces stamped`
                    : `${readyPacksCount} offline map pack${readyPacksCount === 1 ? '' : 's'} saved`}
              </ThemedText>
            </View>
            <SyncStatusPill />
          </View>

          <OfflineBanner message="Offline mode active. Visited Provinces, saved Offline Maps, and curated destination guides work with zero internet." />

          {/* Segmented Pill Switcher */}
          <View
            style={[
              styles.segmentedBar,
              { backgroundColor: theme.surfaceCard, borderColor: theme.border },
            ]}>
            {EXPLORE_SUB_TABS.map((tab) => {
              const active = tab.id === activeTab;
              return (
                <Pressable
                  key={tab.id}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => setActiveTab(tab.id)}
                  style={[
                    styles.segmentedTab,
                    active && { backgroundColor: theme.primary },
                  ]}>
                  <Ionicons
                    name={tab.icon}
                    size={15}
                    color={active ? theme.primaryText : theme.textSecondary}
                  />
                  <ThemedText
                    style={[
                      styles.segmentedLabel,
                      { color: active ? theme.primaryText : theme.text },
                    ]}>
                    {tab.label}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>

          {/* ── TAB 1: DISCOVER MAP (MAPBOX + GOOGLE PLACES) ──────────────── */}
          {activeTab === 'map' && (
            <View style={styles.tabBody}>
              {/* Google Places Search Bar + Near Me */}
              <View style={styles.searchSection}>
                <View
                  style={[
                    styles.searchBar,
                    { backgroundColor: theme.surfaceCard, borderColor: theme.border },
                  ]}>
                  <Ionicons name="search-outline" size={18} color={theme.primary} />
                  <TextInput
                    value={searchQuery}
                    onChangeText={(text) => {
                      setSearchQuery(text);
                      if (nearOnly && text.trim().length > 0) {
                        setNearOnly(false);
                      }
                    }}
                    onFocus={() => setIsSearchFocused(true)}
                    onBlur={() => setTimeout(() => setIsSearchFocused(false), 180)}
                    placeholder="Search beaches, cafés, sights, provinces…"
                    placeholderTextColor={theme.textSecondary}
                    returnKeyType="search"
                    style={[styles.searchInput, { color: theme.text }]}
                  />
                  {(placesQuery.isFetching || isResolvingPlace) && (
                    <ActivityIndicator size="small" color={theme.primary} />
                  )}
                  {searchQuery.length > 0 && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Clear search"
                      onPress={() => {
                        setSearchQuery('');
                        setPreviewBounds(null);
                      }}>
                      <Ionicons name="close-circle" size={18} color={theme.textSecondary} />
                    </Pressable>
                  )}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Find places near me"
                    onPress={() => void handleLocateMe(true)}
                    style={[
                      styles.nearMePill,
                      {
                        backgroundColor: nearOnly ? theme.primary : `${theme.primary}16`,
                      },
                    ]}>
                    {isLocating ? (
                      <ActivityIndicator
                        size="small"
                        color={nearOnly ? theme.primaryText : theme.primary}
                      />
                    ) : (
                      <Ionicons
                        name="navigate"
                        size={14}
                        color={nearOnly ? theme.primaryText : theme.primary}
                      />
                    )}
                    <ThemedText
                      style={[
                        styles.nearMeText,
                        { color: nearOnly ? theme.primaryText : theme.primary },
                      ]}>
                      Near me
                    </ThemedText>
                  </Pressable>
                </View>

                {/* Live Autocomplete Dropdown */}
                {isSearchFocused &&
                  searchQuery.trim().length >= 2 &&
                  (autocompleteQuery.data?.suggestions.length ?? 0) > 0 && (
                    <View
                      style={[
                        styles.autocompleteCard,
                        { backgroundColor: theme.surfaceCard, borderColor: theme.border },
                      ]}>
                      {autocompleteQuery.data?.suggestions.map((suggestion) => (
                        <Pressable
                          key={suggestion.placeId}
                          onPress={() => void handleSelectSuggestion(suggestion)}
                          style={[styles.suggestionRow, { borderBottomColor: theme.border }]}>
                          <Ionicons name="location-outline" size={16} color={theme.primary} />
                          <View style={styles.suggestionTextCol}>
                            <ThemedText style={[styles.suggestionMain, { color: theme.text }]}>
                              {suggestion.mainText}
                            </ThemedText>
                            {suggestion.secondaryText ? (
                              <ThemedText
                                numberOfLines={1}
                                style={[styles.suggestionSub, { color: theme.textSecondary }]}>
                                {suggestion.secondaryText}
                              </ThemedText>
                            ) : null}
                          </View>
                        </Pressable>
                      ))}
                    </View>
                  )}
              </View>

              {/* Category Filter Strip */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.categoryRow}>
                {DISCOVERY_CATEGORIES.map((cat) => {
                  const active = cat.id === selectedCategory;
                  return (
                    <Pressable
                      key={cat.id}
                      accessibilityRole="button"
                      onPress={() => setSelectedCategory(cat.id)}
                      style={[
                        styles.categoryChip,
                        {
                          backgroundColor: active ? theme.primary : theme.surfaceCard,
                          borderColor: active ? theme.primary : theme.border,
                        },
                      ]}>
                      <ThemedText style={styles.catEmoji}>{cat.emoji}</ThemedText>
                      <ThemedText
                        style={[
                          styles.catLabel,
                          { color: active ? theme.primaryText : theme.text },
                        ]}>
                        {cat.label}
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </ScrollView>

              {/* Interactive Mapbox Canvas */}
              <MapboxCanvas
                center={cameraCenter}
                zoom={cameraZoom}
                styleKey={mapStyle}
                pins={mapPins}
                highlightBounds={previewBounds}
                userLocation={userLocation}
                height={330}
                onSelectPin={handleSelectPin}
                onStyleChange={setMapStyle}
                onLocateMe={() => void handleLocateMe(false)}
                onZoomChange={(nextZoom) => focusCamera(cameraCenter, nextZoom)}
              />

              {/* AI Destination Scout Shortcut */}
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  openAiWithContext({ mode: 'destinations' });
                  router.push('/(tabs)/assistant');
                }}
                style={({ pressed }) => [
                  styles.aiScoutBanner,
                  {
                    backgroundColor: theme.surfaceCard,
                    borderColor: `${theme.primary}38`,
                    opacity: pressed ? 0.88 : 1,
                  },
                ]}>
                <View style={[styles.aiScoutIcon, { backgroundColor: `${theme.primary}16` }]}>
                  <Ionicons name="sparkles" size={16} color={theme.primary} />
                </View>
                <View style={styles.aiScoutTextCol}>
                  <ThemedText numberOfLines={1} style={[styles.aiScoutTitle, { color: theme.text }]}>
                    Not sure where to go next?
                  </ThemedText>
                  <ThemedText
                    numberOfLines={1}
                    style={[styles.aiScoutSub, { color: theme.textSecondary }]}>
                    Ask Gemini AI for matched destinations based on your vibe & budget
                  </ThemedText>
                </View>
                <Ionicons name="chevron-forward" size={16} color={theme.primary} />
              </Pressable>

              {/* Source & Result Summary Strip */}
              <View style={styles.resultsHeaderRow}>
                <ThemedText style={[styles.resultsTitle, { color: theme.text }]}>
                  {searchQuery.trim()
                    ? `Results for "${searchQuery.trim()}" (${places.length})`
                    : nearOnly
                      ? `Near your location (${places.length})`
                      : `Top spots to explore (${places.length})`}
                </ThemedText>
                <View style={[styles.sourcePill, { backgroundColor: theme.pillMuted }]}>
                  <Ionicons name="sparkles-outline" size={11} color={theme.primary} />
                  <ThemedText style={[styles.sourcePillText, { color: theme.textSecondary }]}>
                    {dataSourceLabel}
                  </ThemedText>
                </View>
              </View>

              {placesQuery.data?.rateLimited && (
                <View style={[styles.noticeBanner, { backgroundColor: theme.warningBackground }]}>
                  <Ionicons name="speedometer-outline" size={15} color={theme.warning} />
                  <ThemedText style={[styles.noticeText, { color: theme.warning }]}>
                    Search rate limit reached — showing instant cached & curated places meanwhile.
                  </ThemedText>
                </View>
              )}

              {/* Discovery Place Cards */}
              {places.length === 0 ? (
                <View
                  style={[
                    styles.emptyCard,
                    { backgroundColor: theme.surfaceCard, borderColor: theme.border },
                  ]}>
                  <Ionicons name="compass-outline" size={28} color={theme.textSecondary} />
                  <ThemedText style={[styles.emptyTitle, { color: theme.text }]}>
                    No matching places yet
                  </ThemedText>
                  <ThemedText style={[styles.emptySub, { color: theme.textSecondary }]}>
                    Try another destination keyword or switch category filters.
                  </ThemedText>
                </View>
              ) : (
                <View style={styles.placesGrid}>
                  {places.map((place) => {
                    const dist = userLocation
                      ? formatDistanceLabel(haversineDistanceKm(userLocation, place))
                      : null;
                    return (
                      <Pressable
                        key={place.id}
                        accessibilityRole="button"
                        onPress={() => setSelectedPlace(place)}
                        style={[
                          styles.placeCard,
                          {
                            backgroundColor: theme.surfaceCard,
                            borderColor:
                              selectedPlace?.id === place.id ? theme.primary : theme.border,
                          },
                        ]}>
                        <View style={styles.placeCardTop}>
                          <View style={styles.placeCardTitleCol}>
                            <ThemedText
                              numberOfLines={1}
                              style={[styles.placeCardName, { color: theme.text }]}>
                              {place.name}
                            </ThemedText>
                            <ThemedText
                              numberOfLines={1}
                              style={[styles.placeCardSub, { color: theme.textSecondary }]}>
                              {place.shortAddress || place.formattedAddress}
                              {dist ? ` · ${dist}` : ''}
                            </ThemedText>
                          </View>
                          {place.rating !== null && (
                            <View style={[styles.ratingPill, { backgroundColor: theme.backgroundElement }]}>
                              <Ionicons name="star" size={12} color="#F59E0B" />
                              <ThemedText style={[styles.ratingText, { color: theme.text }]}>
                                {place.rating.toFixed(1)}
                              </ThemedText>
                            </View>
                          )}
                        </View>

                        {place.summary && (
                          <ThemedText
                            numberOfLines={2}
                            style={[styles.placeCardDesc, { color: theme.textSecondary }]}>
                            {place.summary}
                          </ThemedText>
                        )}

                        <View style={styles.placeCardFooter}>
                          <View style={[styles.catBadge, { backgroundColor: `${theme.primary}14` }]}>
                            <ThemedText style={[styles.catBadgeText, { color: theme.primary }]}>
                              {place.category.replace('_', ' ')}
                            </ThemedText>
                          </View>
                          <View style={styles.openDetailHint}>
                            <ThemedText style={[styles.openDetailText, { color: theme.primary }]}>
                              Details & Add to trip
                            </ThemedText>
                            <Ionicons name="chevron-forward" size={14} color={theme.primary} />
                          </View>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </View>
          )}

          {/* ── TAB 2: VISITED PROVINCES (PH 82+ PASSPORT MAP) ───────────── */}
          {activeTab === 'provinces' && <VisitedProvincesMap />}

          {/* ── TAB 3: OFFLINE MAP DOWNLOADS ─────────────────────────────── */}
          {activeTab === 'offline' && (
            <OfflineMapsManager onPreviewRegionOnMap={handlePreviewRegionOnMap} />
          )}
        </View>
      </ScrollView>

      {/* Interactive Place Details + Quick Add to Trip Sheet */}
      <PlaceDetailSheet
        place={selectedPlace}
        userLocation={userLocation}
        onClose={() => setSelectedPlace(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  scrollContent: {
    alignItems: 'center',
    paddingHorizontal: Spacing.four,
  },
  innerContainer: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: Spacing.three,
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  headerTextCol: {
    flex: 1,
    gap: 2,
  },
  headerTitle: {
    fontSize: 28,
    fontWeight: '900',
    lineHeight: 34,
  },
  headerSub: {
    fontSize: 13,
    fontWeight: '600',
  },
  segmentedBar: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 18,
    borderWidth: 1,
    gap: 4,
  },
  segmentedTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 14,
  },
  segmentedLabel: {
    fontSize: 12,
    fontWeight: '800',
  },
  tabBody: {
    gap: Spacing.three,
  },
  searchSection: {
    gap: 6,
    zIndex: 10,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === 'ios' ? 10 : 6,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
  },
  nearMePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  nearMeText: {
    fontSize: 11,
    fontWeight: '800',
  },
  autocompleteCard: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  suggestionTextCol: {
    flex: 1,
    gap: 2,
  },
  suggestionMain: {
    fontSize: 14,
    fontWeight: '700',
  },
  suggestionSub: {
    fontSize: 12,
  },
  categoryRow: {
    gap: 8,
    paddingVertical: 2,
  },
  categoryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  catEmoji: {
    fontSize: 13,
  },
  catLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  resultsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  resultsTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  aiScoutBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  aiScoutIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  aiScoutTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  aiScoutTitle: {
    fontSize: 13,
    fontWeight: '800',
  },
  aiScoutSub: {
    fontSize: 11,
    fontWeight: '500',
  },
  sourcePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  sourcePillText: {
    fontSize: 10,
    fontWeight: '700',
  },
  noticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 12,
  },
  noticeText: {
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  emptyCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: Spacing.four,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  emptySub: {
    fontSize: 12,
    textAlign: 'center',
  },
  placesGrid: {
    gap: 10,
  },
  placeCard: {
    borderRadius: 20,
    borderWidth: 1.5,
    padding: Spacing.three,
    gap: 8,
  },
  placeCardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  placeCardTitleCol: {
    flex: 1,
    gap: 2,
  },
  placeCardName: {
    fontSize: 16,
    fontWeight: '800',
  },
  placeCardSub: {
    fontSize: 12,
    fontWeight: '500',
  },
  ratingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  ratingText: {
    fontSize: 12,
    fontWeight: '800',
  },
  placeCardDesc: {
    fontSize: 13,
    lineHeight: 19,
  },
  placeCardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 2,
  },
  catBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  catBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'capitalize',
  },
  openDetailHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  openDetailText: {
    fontSize: 12,
    fontWeight: '700',
  },
});
