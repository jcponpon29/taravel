import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { OfflineBanner } from '@/components/ui/offline-banner';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { SkyBackdrop } from '@/features/auth/components/sky-backdrop';
import {
  buildInitialStopFromPlace,
  buildTripInitialValuesFromPlace,
  extractTripGeoFromPlace,
} from '@/features/explore/plan-trip-from-place';
import { tripItineraryQueryKey } from '@/features/itinerary/hooks/use-itinerary';
import { createItineraryItemOfflineFirst } from '@/features/itinerary/itinerary-service';
import { getProvinceByCode } from '@/features/maps/provinces-data';
import { useProfileQuery } from '@/features/profile/hooks/use-profile';
import {
  TripForm,
  type TripFormSubmitPayload,
} from '@/features/trips/components/trip-form';
import { QUICK_START_DESTINATIONS } from '@/features/trips/constants';
import { suggestDefaultTripDates } from '@/features/trips/date-utils';
import { tripsQueryKey, useCreateTripMutation } from '@/features/trips/hooks/use-trips';
import type { TripFormValues } from '@/features/trips/schemas';
import { useTheme } from '@/hooks/use-theme';
import { queryClient } from '@/services/query-client';
import { useAuthStore } from '@/stores/auth-store';
import { useExploreStore } from '@/stores/explore-store';

export default function CreateTripScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ preset?: string; fromPlace?: string }>();
  const userId = useAuthStore((state) => state.user?.id);
  const profileQuery = useProfileQuery();
  const createTripMutation = useCreateTripMutation();
  const pendingTripSeedPlace = useExploreStore((state) => state.pendingTripSeedPlace);
  const setPendingTripSeedPlace = useExploreStore((state) => state.setPendingTripSeedPlace);

  const seedPlace = params.fromPlace === '1' ? pendingTripSeedPlace : null;
  const [includeSeedStop, setIncludeSeedStop] = useState(true);
  const [isSeedingStop, setIsSeedingStop] = useState(false);

  useEffect(() => {
    return () => {
      if (params.fromPlace === '1') {
        setPendingTripSeedPlace(null);
      }
    };
  }, [params.fromPlace, setPendingTripSeedPlace]);

  const initialValues = useMemo<TripFormValues>(() => {
    const currency = profileQuery.data?.preferred_currency || 'PHP';

    if (seedPlace) {
      const province = getProvinceByCode(seedPlace.provinceCode);
      return buildTripInitialValuesFromPlace(seedPlace, {
        currency,
        provinceEmoji: province?.emoji ?? null,
        provinceName: province?.name ?? null,
      });
    }

    const preset = params.preset
      ? QUICK_START_DESTINATIONS.find(
          (item) => item.destination.toLowerCase() === params.preset?.toLowerCase()
        )
      : undefined;

    const { startDate, endDate } = suggestDefaultTripDates(undefined, preset?.defaultDays ?? 5, 14);

    return {
      title: preset?.title ?? '',
      destination: preset?.destination ?? '',
      destination_region: preset?.region ?? '',
      destination_country: preset?.country ?? '',
      start_date: startDate,
      end_date: endDate,
      cover_theme: preset?.theme ?? 'sky',
      cover_emoji: preset?.emoji ?? '✈️',
      currency,
      travelers_count: 1,
      notes: '',
    };
  }, [params.preset, profileQuery.data?.preferred_currency, seedPlace]);

  const handleCreate = async ({ values }: TripFormSubmitPayload) => {
    try {
      const created = await createTripMutation.mutateAsync({
        values,
        geo: seedPlace ? extractTripGeoFromPlace(seedPlace) : undefined,
      });

      if (seedPlace && includeSeedStop && userId) {
        setIsSeedingStop(true);
        try {
          await createItineraryItemOfflineFirst(
            userId,
            created.id,
            buildInitialStopFromPlace(seedPlace, created.start_date)
          );
          void queryClient.invalidateQueries({ queryKey: tripItineraryQueryKey(created.id) });
          void queryClient.invalidateQueries({ queryKey: tripsQueryKey(userId) });
          void queryClient.invalidateQueries({ queryKey: ['sync'] });
        } finally {
          setIsSeedingStop(false);
        }
      }

      if (seedPlace) {
        setPendingTripSeedPlace(null);
      }

      router.replace({
        pathname: '/trips/[tripId]',
        params: { tripId: created.id },
      });
    } catch {
      // Mutation state exposes error message in TripForm
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.root, { backgroundColor: theme.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <SkyBackdrop height={190} showPlane />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop: Math.max(insets.top, Spacing.three) + Spacing.two,
            paddingBottom: insets.bottom + Spacing.five,
          },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        <View style={styles.inner}>
          <View style={styles.navHeader}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Go back"
              hitSlop={10}
              onPress={() => router.back()}
              style={[
                styles.backBtn,
                {
                  backgroundColor: theme.surfaceCard,
                  borderColor: theme.border,
                },
              ]}>
              <Ionicons name="chevron-back" size={20} color={theme.text} />
            </Pressable>

            <View style={styles.headerTextCol}>
              <ThemedText style={[styles.title, { color: theme.text }]}>Plan a trip</ThemedText>
              <ThemedText style={[styles.subtitle, { color: theme.textSecondary }]}>
                Tap the chips below to build your trip in seconds.
              </ThemedText>
            </View>
          </View>

          <OfflineBanner message="Offline mode active. Your new trip will save locally and sync automatically once you reconnect." />

          {seedPlace && (
            <View
              style={[
                styles.seedCard,
                {
                  backgroundColor: theme.surfaceCard,
                  borderColor: `${theme.primary}45`,
                },
              ]}>
              <View style={styles.seedCardHeader}>
                <View style={[styles.seedPinBadge, { backgroundColor: `${theme.primary}18` }]}>
                  <Ionicons name="location" size={16} color={theme.primary} />
                </View>
                <View style={styles.seedTextCol}>
                  <ThemedText style={[styles.seedEyebrow, { color: theme.primary }]}>
                    Starting from Discover
                  </ThemedText>
                  <ThemedText style={[styles.seedPlaceName, { color: theme.text }]}>
                    {seedPlace.name}
                  </ThemedText>
                  <ThemedText
                    numberOfLines={1}
                    style={[styles.seedAddress, { color: theme.textSecondary }]}>
                    {seedPlace.shortAddress || seedPlace.formattedAddress}
                  </ThemedText>
                </View>
              </View>

              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: includeSeedStop }}
                onPress={() => setIncludeSeedStop((prev) => !prev)}
                style={[
                  styles.seedToggleRow,
                  { backgroundColor: theme.backgroundElement, borderColor: theme.border },
                ]}>
                <Ionicons
                  name={includeSeedStop ? 'checkbox' : 'square-outline'}
                  size={20}
                  color={includeSeedStop ? theme.primary : theme.textSecondary}
                />
                <ThemedText style={[styles.seedToggleLabel, { color: theme.text }]}>
                  Add “{seedPlace.name}” automatically as a Day 1 stop
                </ThemedText>
              </Pressable>
            </View>
          )}

          <TripForm
            key={seedPlace ? `place:${seedPlace.id}` : `preset:${params.preset ?? 'default'}`}
            mode="create"
            initialValues={initialValues}
            isSubmitting={createTripMutation.isPending || isSeedingStop}
            submitError={createTripMutation.error?.message ?? null}
            onSubmit={(payload) => void handleCreate(payload)}
          />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  scrollContent: {
    alignItems: 'center',
    paddingHorizontal: Spacing.four,
  },
  inner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: Spacing.four,
  },
  navHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTextCol: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  subtitle: {
    fontSize: 13,
  },
  seedCard: {
    borderRadius: 20,
    borderWidth: 1.2,
    padding: 14,
    gap: 12,
  },
  seedCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  seedPinBadge: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  seedTextCol: {
    flex: 1,
    gap: 2,
  },
  seedEyebrow: {
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  seedPlaceName: {
    fontSize: 15,
    fontWeight: '800',
  },
  seedAddress: {
    fontSize: 12,
  },
  seedToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  seedToggleLabel: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
  },
});
