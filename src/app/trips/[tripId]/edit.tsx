import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { OfflineBanner } from '@/components/ui/offline-banner';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { SkyBackdrop } from '@/features/auth/components/sky-backdrop';
import { useTripItineraryQuery } from '@/features/itinerary/hooks/use-itinerary';
import { ConflictAlertBanner } from '@/features/sync/components/conflict-alert-banner';
import {
  TripForm,
  type TripFormSubmitPayload,
} from '@/features/trips/components/trip-form';
import {
  useDeleteTripMutation,
  useTripQuery,
  useUpdateTripMutation,
} from '@/features/trips/hooks/use-trips';
import type { TripFormValues } from '@/features/trips/schemas';
import { useTheme } from '@/hooks/use-theme';

export default function EditTripScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ tripId: string }>();
  const tripId = typeof params.tripId === 'string' ? params.tripId : '';

  const tripQuery = useTripQuery(tripId);
  const itineraryQuery = useTripItineraryQuery(tripId);
  const updateTripMutation = useUpdateTripMutation(tripId);
  const deleteTripMutation = useDeleteTripMutation();

  const trip = tripQuery.data;

  const initialValues = useMemo<TripFormValues | null>(() => {
    if (!trip) {
      return null;
    }
    return {
      title: trip.title,
      destination: trip.destination,
      destination_region: trip.destination_region ?? '',
      destination_country: trip.destination_country ?? '',
      start_date: trip.start_date,
      end_date: trip.end_date,
      cover_theme: trip.cover_theme,
      cover_emoji: trip.cover_emoji,
      currency: trip.currency,
      travelers_count: trip.travelers_count,
      notes: trip.notes ?? '',
    };
  }, [trip]);

  const handleUpdate = ({ values, shiftItems, overflowStrategy }: TripFormSubmitPayload) => {
    updateTripMutation.mutate(
      { values, shiftItems, overflowStrategy },
      {
        onSuccess: () => {
          router.back();
        },
      }
    );
  };

  const executeDelete = () => {
    deleteTripMutation.mutate(tripId, {
      onSuccess: () => {
        router.replace('/(tabs)');
      },
    });
  };

  const confirmDelete = () => {
    if (Platform.OS === 'web') {
      const confirmed =
        typeof globalThis.confirm === 'function'
          ? globalThis.confirm(`Delete "${trip?.title ?? 'this trip'}"? This removes its itinerary stops too.`)
          : true;
      if (confirmed) {
        executeDelete();
      }
      return;
    }

    Alert.alert(
      'Delete trip?',
      `Are you sure you want to delete "${trip?.title ?? 'this trip'}" and all of its itinerary stops?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: executeDelete },
      ]
    );
  };

  return (
    <KeyboardAvoidingView
      style={[styles.root, { backgroundColor: theme.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <SkyBackdrop height={180} showPlane={false} />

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
              <ThemedText style={[styles.title, { color: theme.text }]}>Edit trip</ThemedText>
              <ThemedText style={[styles.subtitle, { color: theme.textSecondary }]}>
                Update destination, travel dates, theme, or notes.
              </ThemedText>
            </View>
          </View>

          <OfflineBanner message="Offline mode active. Edits are saved locally and queued for sync." />

          {tripId ? <ConflictAlertBanner tripId={tripId} /> : null}

          {tripQuery.isLoading ? (
            <View style={styles.centeredBox}>
              <ActivityIndicator size="large" color={theme.primary} />
            </View>
          ) : !initialValues ? (
            <View
              style={[
                styles.notFoundBox,
                { backgroundColor: theme.surfaceCard, borderColor: theme.border },
              ]}>
              <ThemedText type="smallBold">Trip not found</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                This trip may have been deleted on another device.
              </ThemedText>
              <Button label="Back to trips" pill onPress={() => router.replace('/(tabs)')} />
            </View>
          ) : (
            <TripForm
              mode="edit"
              initialValues={initialValues}
              existingItineraryItems={itineraryQuery.data ?? []}
              isSubmitting={updateTripMutation.isPending}
              submitError={updateTripMutation.error?.message ?? deleteTripMutation.error?.message ?? null}
              onSubmit={handleUpdate}
              onDelete={confirmDelete}
              isDeleting={deleteTripMutation.isPending}
            />
          )}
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
  centeredBox: {
    paddingVertical: 64,
    alignItems: 'center',
  },
  notFoundBox: {
    borderRadius: 20,
    borderWidth: 1,
    padding: Spacing.four,
    gap: Spacing.three,
    alignItems: 'center',
  },
});
