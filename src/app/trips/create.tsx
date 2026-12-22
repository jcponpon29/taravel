import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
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
import { useProfileQuery } from '@/features/profile/hooks/use-profile';
import {
  TripForm,
  type TripFormSubmitPayload,
} from '@/features/trips/components/trip-form';
import { QUICK_START_DESTINATIONS } from '@/features/trips/constants';
import { suggestDefaultTripDates } from '@/features/trips/date-utils';
import { useCreateTripMutation } from '@/features/trips/hooks/use-trips';
import type { TripFormValues } from '@/features/trips/schemas';
import { useTheme } from '@/hooks/use-theme';

export default function CreateTripScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ preset?: string }>();
  const profileQuery = useProfileQuery();
  const createTripMutation = useCreateTripMutation();

  const initialValues = useMemo<TripFormValues>(() => {
    const preset = params.preset
      ? QUICK_START_DESTINATIONS.find(
          (item) => item.destination.toLowerCase() === params.preset?.toLowerCase()
        )
      : undefined;

    const { startDate, endDate } = suggestDefaultTripDates(undefined, preset?.defaultDays ?? 5, 14);
    const currency = profileQuery.data?.preferred_currency || 'PHP';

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
  }, [params.preset, profileQuery.data?.preferred_currency]);

  const handleCreate = ({ values }: TripFormSubmitPayload) => {
    createTripMutation.mutate(values, {
      onSuccess: (created) => {
        router.replace({
          pathname: '/trips/[tripId]',
          params: { tripId: created.id },
        });
      },
    });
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

          <TripForm
            mode="create"
            initialValues={initialValues}
            isSubmitting={createTripMutation.isPending}
            submitError={createTripMutation.error?.message ?? null}
            onSubmit={handleCreate}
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
});
