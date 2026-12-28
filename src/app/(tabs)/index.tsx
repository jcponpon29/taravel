import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useCallback, useMemo } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { OfflineBanner } from '@/components/ui/offline-banner';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { syncTravelDataNow } from '@/database/sync-engine';
import { SkyBackdrop } from '@/features/auth/components/sky-backdrop';
import { useProfileQuery } from '@/features/profile/hooks/use-profile';
import { ConflictAlertBanner } from '@/features/sync/components/conflict-alert-banner';
import { ActiveTripHero } from '@/features/trips/components/active-trip-hero';
import { SyncStatusPill } from '@/features/trips/components/sync-status-pill';
import { TripStickyCard } from '@/features/trips/components/trip-sticky-card';
import {
  QUICK_START_DESTINATIONS,
  type TripStatusFilter,
} from '@/features/trips/constants';
import { getTodayIsoDate, getTripTimingSummary } from '@/features/trips/date-utils';
import { useTripsQuery } from '@/features/trips/hooks/use-trips';
import type { TripWithProgress } from '@/features/trips/trip-service';
import { useTheme } from '@/hooks/use-theme';
import { useAiStore } from '@/stores/ai-store';
import { useAuthStore } from '@/stores/auth-store';
import { useSyncStore } from '@/stores/sync-store';

const FILTER_TABS: readonly { id: TripStatusFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'ongoing', label: 'Ongoing' },
  { id: 'past', label: 'Past' },
] as const;

export default function TripsDashboardScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const user = useAuthStore((state) => state.user);
  const profileQuery = useProfileQuery();
  const tripsQuery = useTripsQuery();

  const isSyncing = useSyncStore((state) => state.isSyncing);
  const dashboardFilter = useSyncStore((state) => state.dashboardFilter);
  const searchQuery = useSyncStore((state) => state.searchQuery);
  const setDashboardFilter = useSyncStore((state) => state.setDashboardFilter);
  const setSearchQuery = useSyncStore((state) => state.setSearchQuery);
  const openAiWithContext = useAiStore((state) => state.openAiWithContext);

  const todayIso = useMemo(() => getTodayIsoDate(), []);

  const metadataName =
    typeof user?.user_metadata?.full_name === 'string' ? user.user_metadata.full_name : null;
  const fullName =
    profileQuery.data?.full_name || metadataName || user?.email?.split('@')[0] || 'Traveler';
  const firstName = fullName.trim().split(/\s+/)[0] || 'Traveler';

  const allTrips = useMemo(() => tripsQuery.data ?? [], [tripsQuery.data]);

  const categorized = useMemo(() => {
    const ongoing: TripWithProgress[] = [];
    const upcoming: TripWithProgress[] = [];
    const past: TripWithProgress[] = [];

    for (const trip of allTrips) {
      const status = getTripTimingSummary(trip.start_date, trip.end_date, todayIso).status;
      if (status === 'ongoing') {
        ongoing.push(trip);
      } else if (status === 'upcoming') {
        upcoming.push(trip);
      } else {
        past.push(trip);
      }
    }

    upcoming.sort((a, b) => a.start_date.localeCompare(b.start_date));
    ongoing.sort((a, b) => a.end_date.localeCompare(b.end_date));
    past.sort((a, b) => b.end_date.localeCompare(a.end_date));

    return { ongoing, upcoming, past };
  }, [allTrips, todayIso]);

  const featuredTrip = categorized.ongoing[0] ?? categorized.upcoming[0] ?? null;

  const filteredTrips = useMemo(() => {
    let base: TripWithProgress[];
    if (dashboardFilter === 'upcoming') {
      base = categorized.upcoming;
    } else if (dashboardFilter === 'ongoing') {
      base = categorized.ongoing;
    } else if (dashboardFilter === 'past') {
      base = categorized.past;
    } else {
      base = [...categorized.ongoing, ...categorized.upcoming, ...categorized.past];
    }

    const needle = searchQuery.trim().toLowerCase();
    if (!needle) {
      return base;
    }

    return base.filter(
      (trip) =>
        trip.title.toLowerCase().includes(needle) ||
        trip.destination.toLowerCase().includes(needle) ||
        (trip.destination_country ?? '').toLowerCase().includes(needle)
    );
  }, [categorized, dashboardFilter, searchQuery]);

  const handleOpenTrip = useCallback((tripId: string) => {
    router.push({
      pathname: '/trips/[tripId]',
      params: { tripId },
    });
  }, []);

  const handleCreateTrip = useCallback((presetDestination?: string) => {
    if (presetDestination) {
      router.push({
        pathname: '/trips/create',
        params: { preset: presetDestination },
      });
    } else {
      router.push('/trips/create');
    }
  }, []);

  const renderTripCard = useCallback(
    ({ item, index }: { item: TripWithProgress; index: number }) => (
      <TripStickyCard trip={item} index={index} onPress={handleOpenTrip} />
    ),
    [handleOpenTrip]
  );

  const tabCounts: Record<TripStatusFilter, number> = {
    all: allTrips.length,
    upcoming: categorized.upcoming.length,
    ongoing: categorized.ongoing.length,
    past: categorized.past.length,
  };

  return (
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <SkyBackdrop height={240} showPlane />

      <FlatList
        data={filteredTrips}
        keyExtractor={(item) => item.id}
        numColumns={2}
        columnWrapperStyle={styles.gridRow}
        renderItem={renderTripCard}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isSyncing}
            onRefresh={() => {
              void syncTravelDataNow();
            }}
            tintColor={theme.primary}
          />
        }
        contentContainerStyle={[
          styles.listContent,
          {
            paddingTop:
              Platform.OS === 'web'
                ? Spacing.six + Spacing.three
                : Math.max(insets.top, Spacing.three) + Spacing.two,
            paddingBottom: insets.bottom + BottomTabInset + 84,
          },
        ]}
        ListHeaderComponent={
          <View style={styles.headerStack}>
            {/* Top Greeting + Sync Pill */}
            <View style={styles.greetingRow}>
              <View style={styles.greetingCol}>
                <ThemedText style={[styles.greetingEyebrow, { color: theme.textSecondary }]}>
                  Welcome back, {firstName}
                </ThemedText>
                <ThemedText style={[styles.greetingTitle, { color: theme.text }]}>
                  Your trips
                </ThemedText>
              </View>
              <SyncStatusPill />
            </View>

            <OfflineBanner message="You are offline. Your trips and itineraries stay fully editable and sync automatically." />

            <ConflictAlertBanner />

            {/* Featured ongoing / next trip hero */}
            {featuredTrip && dashboardFilter === 'all' && !searchQuery.trim() && (
              <ActiveTripHero trip={featuredTrip} onPress={handleOpenTrip} />
            )}

            {/* Gemini AI Travel Buddy Quick Banner */}
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                openAiWithContext({
                  mode: featuredTrip ? 'itinerary' : 'destinations',
                  tripId: featuredTrip?.id ?? null,
                });
                router.push('/(tabs)/assistant');
              }}
              style={({ pressed }) => [
                styles.aiShortcutCard,
                {
                  backgroundColor: theme.surfaceCard,
                  borderColor: `${theme.primary}38`,
                  opacity: pressed ? 0.88 : 1,
                },
              ]}>
              <View style={[styles.aiShortcutIcon, { backgroundColor: `${theme.primary}18` }]}>
                <Ionicons name="sparkles" size={18} color={theme.primary} />
              </View>
              <View style={styles.aiShortcutTextCol}>
                <ThemedText numberOfLines={1} style={[styles.aiShortcutTitle, { color: theme.text }]}>
                  Plan with Gemini AI Buddy
                </ThemedText>
                <ThemedText
                  numberOfLines={1}
                  style={[styles.aiShortcutSub, { color: theme.textSecondary }]}>
                  {featuredTrip
                    ? `Generate stops or audit budget for ${featuredTrip.destination}`
                    : 'Build day-by-day itineraries, destination picks & budgets'}
                </ThemedText>
              </View>
              <Ionicons name="chevron-forward" size={17} color={theme.primary} />
            </Pressable>

            {/* Search bar when user has 3+ trips */}
            {allTrips.length >= 3 && (
              <View
                style={[
                  styles.searchWrap,
                  {
                    backgroundColor: theme.surfaceCard,
                    borderColor: theme.border,
                  },
                ]}>
                <Ionicons name="search-outline" size={17} color={theme.textSecondary} />
                <TextInput
                  accessibilityLabel="Search trips"
                  placeholder="Search destinations or trip names..."
                  placeholderTextColor={theme.textSecondary}
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  style={[styles.searchInput, { color: theme.text }]}
                />
                {searchQuery.length > 0 && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Clear search"
                    hitSlop={8}
                    onPress={() => setSearchQuery('')}>
                    <Ionicons name="close-circle" size={17} color={theme.textSecondary} />
                  </Pressable>
                )}
              </View>
            )}

            {/* Filter Pills */}
            {allTrips.length > 0 && (
              <View style={styles.filterRow}>
                {FILTER_TABS.map((tab) => {
                  const active = dashboardFilter === tab.id;
                  const count = tabCounts[tab.id];
                  return (
                    <Pressable
                      key={tab.id}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: active }}
                      onPress={() => setDashboardFilter(tab.id)}
                      style={[
                        styles.filterPill,
                        {
                          backgroundColor: active ? theme.primary : theme.surfaceCard,
                          borderColor: active ? theme.primary : theme.border,
                        },
                      ]}>
                      <ThemedText
                        style={[
                          styles.filterPillText,
                          { color: active ? '#FFFFFF' : theme.textSecondary },
                        ]}>
                        {tab.label} {count > 0 ? `(${count})` : ''}
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </View>
            )}

            {filteredTrips.length > 0 && (
              <View style={styles.boardHeaderRow}>
                <ThemedText style={[styles.boardHeading, { color: theme.text }]}>
                  {dashboardFilter === 'upcoming'
                    ? 'Upcoming board'
                    : dashboardFilter === 'ongoing'
                      ? 'Happening now'
                      : dashboardFilter === 'past'
                        ? 'Past adventures'
                        : 'Trip board'}
                </ThemedText>
                <ThemedText style={[styles.boardCount, { color: theme.textSecondary }]}>
                  {filteredTrips.length} {filteredTrips.length === 1 ? 'trip' : 'trips'}
                </ThemedText>
              </View>
            )}
          </View>
        }
        ListEmptyComponent={
          tripsQuery.isLoading ? (
            <View style={styles.loadingBox}>
              <ActivityIndicator size="large" color={theme.primary} />
            </View>
          ) : allTrips.length === 0 ? (
            <View
              style={[
                styles.emptyCard,
                {
                  backgroundColor: theme.surfaceCard,
                  borderColor: theme.border,
                },
              ]}>
              <View style={[styles.emptyIconCircle, { backgroundColor: theme.pillMuted }]}>
                <Ionicons name="airplane" size={28} color={theme.primary} />
              </View>
              <ThemedText style={[styles.emptyTitle, { color: theme.text }]}>
                Where to next, {firstName}?
              </ThemedText>
              <ThemedText style={[styles.emptySub, { color: theme.textSecondary }]}>
                Pin your first trip to the board, set your travel dates, and build your day-by-day
                itinerary — even offline on a flight.
              </ThemedText>

              <Button
                label="Create your first trip"
                pill
                onPress={() => handleCreateTrip()}
                style={styles.emptyPrimaryBtn}
              />

              <View style={styles.quickStartBlock}>
                <ThemedText style={[styles.quickStartLabel, { color: theme.textSecondary }]}>
                  Or quick-start a popular getaway
                </ThemedText>
                <View style={styles.quickGrid}>
                  {QUICK_START_DESTINATIONS.map((preset) => (
                    <Pressable
                      key={preset.destination}
                      accessibilityRole="button"
                      onPress={() => handleCreateTrip(preset.destination)}
                      style={({ pressed }) => [
                        styles.quickPresetChip,
                        {
                          backgroundColor: theme.inputBackground,
                          borderColor: theme.border,
                          opacity: pressed ? 0.78 : 1,
                        },
                      ]}>
                      <ThemedText style={styles.quickEmoji}>{preset.emoji}</ThemedText>
                      <ThemedText style={[styles.quickText, { color: theme.text }]}>
                        {preset.destination}
                      </ThemedText>
                    </Pressable>
                  ))}
                </View>
              </View>
            </View>
          ) : (
            <View
              style={[
                styles.emptyFilterCard,
                { backgroundColor: theme.surfaceCard, borderColor: theme.border },
              ]}>
              <Ionicons name="search-outline" size={26} color={theme.textSecondary} />
              <ThemedText style={[styles.emptyTitle, { color: theme.text }]}>
                No matching trips
              </ThemedText>
              <ThemedText style={[styles.emptySub, { color: theme.textSecondary }]}>
                Try switching filters or clearing your search.
              </ThemedText>
              <Button
                label="Show all trips"
                variant="secondary"
                pill
                onPress={() => {
                  setDashboardFilter('all');
                  setSearchQuery('');
                }}
              />
            </View>
          )
        }
      />

      {/* Floating + New trip pill */}
      {allTrips.length > 0 && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Create new trip"
          onPress={() => handleCreateTrip()}
          style={({ pressed }) => [
            styles.fab,
            {
              backgroundColor: theme.primary,
              bottom:
                (Platform.OS === 'web' ? Spacing.four : insets.bottom + BottomTabInset) +
                Spacing.two,
              opacity: pressed ? 0.88 : 1,
            },
          ]}>
          <Ionicons name="add" size={20} color="#FFFFFF" />
          <ThemedText style={styles.fabText}>New trip</ThemedText>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: Spacing.four,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  headerStack: {
    gap: Spacing.three,
  },
  greetingRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  greetingCol: {
    flex: 1,
    gap: 2,
  },
  greetingEyebrow: {
    fontSize: 13,
    fontWeight: '600',
  },
  greetingTitle: {
    fontSize: 30,
    lineHeight: 36,
    fontWeight: '800',
    letterSpacing: -0.6,
  },
  searchWrap: {
    minHeight: 44,
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    gap: Spacing.two,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 8,
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  filterPill: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  filterPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  boardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  boardHeading: {
    fontSize: 17,
    fontWeight: '800',
  },
  boardCount: {
    fontSize: 12,
    fontWeight: '600',
  },
  aiShortcutCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  aiShortcutIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  aiShortcutTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  aiShortcutTitle: {
    fontSize: 14,
    fontWeight: '800',
  },
  aiShortcutSub: {
    fontSize: 12,
    fontWeight: '500',
  },
  gridRow: {
    gap: Spacing.three,
  },
  loadingBox: {
    paddingVertical: 64,
    alignItems: 'center',
  },
  emptyCard: {
    borderRadius: 24,
    borderWidth: 1,
    padding: Spacing.four,
    alignItems: 'center',
    gap: Spacing.three,
  },
  emptyFilterCard: {
    borderRadius: 22,
    borderWidth: 1,
    padding: Spacing.four,
    alignItems: 'center',
    gap: Spacing.two,
  },
  emptyIconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontSize: 21,
    lineHeight: 26,
    fontWeight: '800',
    textAlign: 'center',
  },
  emptySub: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    maxWidth: 320,
  },
  emptyPrimaryBtn: {
    alignSelf: 'stretch',
  },
  quickStartBlock: {
    alignSelf: 'stretch',
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
  quickStartLabel: {
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
  },
  quickGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  quickPresetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  quickEmoji: {
    fontSize: 14,
  },
  quickText: {
    fontSize: 13,
    fontWeight: '600',
  },
  fab: {
    position: 'absolute',
    right: Spacing.four,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 18,
    paddingVertical: 13,
    borderRadius: 999,
    ...Platform.select({
      ios: {
        shadowColor: '#0A7CFF',
        shadowOpacity: 0.28,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 6 },
      },
      android: {
        elevation: 6,
      },
      default: {},
    }),
  },
  fabText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
});
