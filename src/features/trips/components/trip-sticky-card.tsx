import { Ionicons } from '@expo/vector-icons';
import { memo } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { getTripThemeSwatch } from '@/features/trips/constants';
import { getTripTimingSummary } from '@/features/trips/date-utils';
import type { TripWithProgress } from '@/features/trips/trip-service';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';

export interface TripStickyCardProps {
  trip: TripWithProgress;
  index: number;
  onPress: (tripId: string) => void;
}

export const TripStickyCard = memo(function TripStickyCard({
  trip,
  index,
  onPress,
}: TripStickyCardProps) {
  const theme = useTheme();
  const scheme = useColorScheme();
  const isDark = scheme === 'dark';
  const swatch = getTripThemeSwatch(trip.cover_theme);
  const timing = getTripTimingSummary(trip.start_date, trip.end_date);

  const accent = isDark ? swatch.accentDark : swatch.accentLight;
  const cardBg = isDark ? swatch.cardBgDark : swatch.cardBgLight;
  const tapeBg = isDark ? swatch.tapeDark : swatch.tapeLight;
  const tiltDeg = index % 2 === 0 ? '-1.1deg' : '1.1deg';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open trip ${trip.title} to ${trip.destination}`}
      onPress={() => onPress(trip.id)}
      style={({ pressed }) => [
        styles.wrapper,
        {
          transform: [{ rotate: tiltDeg }, { scale: pressed ? 0.97 : 1 }],
        },
      ]}>
      <View
        style={[
          styles.card,
          {
            backgroundColor: cardBg,
            borderColor: theme.border,
          },
        ]}>
        {/* Iconic Mayi translucent masking tape strip */}
        <View style={[styles.maskingTape, { backgroundColor: tapeBg }]} />

        {/* Top row: emoji badge + sync/status indicator */}
        <View style={styles.topRow}>
          <View style={[styles.emojiCircle, { backgroundColor: theme.surfaceCard }]}>
            <ThemedText style={styles.emojiText}>{trip.cover_emoji || '✈️'}</ThemedText>
          </View>

          {trip.sync_status === 'pending' ? (
            <View style={[styles.syncDot, { backgroundColor: theme.warningBackground }]}>
              <Ionicons name="cloud-upload-outline" size={11} color={theme.warning} />
            </View>
          ) : trip.sync_status === 'conflict' ? (
            <View style={[styles.syncDot, { backgroundColor: theme.errorBackground }]}>
              <Ionicons name="alert-circle-outline" size={11} color={theme.error} />
            </View>
          ) : (
            <View style={[styles.daysPill, { backgroundColor: `${accent}18` }]}>
              <ThemedText style={[styles.daysPillText, { color: accent }]}>
                {timing.daysCount}d
              </ThemedText>
            </View>
          )}
        </View>

        {/* Bold countdown headline */}
        <View style={styles.countdownBlock}>
          <ThemedText style={[styles.countdownNum, { color: accent }]} numberOfLines={1}>
            {timing.countdownNumber}
          </ThemedText>
          <ThemedText style={[styles.countdownCaption, { color: theme.textSecondary }]}>
            {timing.countdownCaption}
          </ThemedText>
        </View>

        <View style={[styles.divider, { backgroundColor: theme.border }]} />

        {/* Trip title, destination, dates */}
        <View style={styles.metaBlock}>
          <ThemedText style={[styles.title, { color: theme.text }]} numberOfLines={2}>
            {trip.title}
          </ThemedText>

          <View style={styles.locationRow}>
            <Ionicons name="location-outline" size={12} color={theme.textSecondary} />
            <ThemedText
              style={[styles.destination, { color: theme.textSecondary }]}
              numberOfLines={1}>
              {trip.destination}
            </ThemedText>
          </View>

          <ThemedText style={[styles.dates, { color: accent }]} numberOfLines={1}>
            {timing.shortRangeLabel}
          </ThemedText>
        </View>

        {/* Compact itinerary progress footer */}
        <View style={[styles.footerPill, { backgroundColor: theme.surfaceCard }]}>
          <Ionicons
            name={trip.totalStops > 0 && trip.completedStops === trip.totalStops ? 'checkmark-circle' : 'list-outline'}
            size={12}
            color={accent}
          />
          <ThemedText style={[styles.footerText, { color: theme.textSecondary }]} numberOfLines={1}>
            {trip.totalStops === 0
              ? 'Plan stops'
              : `${trip.completedStops}/${trip.totalStops} stops`}
          </ThemedText>
        </View>
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  wrapper: {
    flex: 1,
    paddingTop: 8,
  },
  card: {
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.three,
    gap: 8,
    minHeight: 206,
    justifyContent: 'space-between',
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOpacity: 0.06,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 5 },
      },
      android: {
        elevation: 2,
      },
      default: {},
    }),
  },
  maskingTape: {
    position: 'absolute',
    top: -8,
    alignSelf: 'center',
    width: 48,
    height: 15,
    borderRadius: 4,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  emojiCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiText: {
    fontSize: 15,
    lineHeight: 20,
  },
  daysPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  daysPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  syncDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countdownBlock: {
    alignItems: 'flex-start',
    gap: 1,
  },
  countdownNum: {
    fontSize: 32,
    lineHeight: 36,
    fontWeight: '800',
    letterSpacing: -0.8,
  },
  countdownCaption: {
    fontSize: 12,
    fontWeight: '600',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    width: '100%',
  },
  metaBlock: {
    gap: 3,
  },
  title: {
    fontSize: 15,
    lineHeight: 19,
    fontWeight: '700',
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  destination: {
    fontSize: 12,
    flex: 1,
  },
  dates: {
    fontSize: 11,
    fontWeight: '700',
    marginTop: 1,
  },
  footerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  footerText: {
    fontSize: 11,
    fontWeight: '600',
  },
});
