import { Ionicons } from '@expo/vector-icons';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { getTripThemeSwatch } from '@/features/trips/constants';
import { getTripTimingSummary } from '@/features/trips/date-utils';
import type { TripWithProgress } from '@/features/trips/trip-service';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';

export interface ActiveTripHeroProps {
  trip: TripWithProgress;
  onPress: (tripId: string) => void;
}

export function ActiveTripHero({ trip, onPress }: ActiveTripHeroProps) {
  const theme = useTheme();
  const scheme = useColorScheme();
  const isDark = scheme === 'dark';
  const swatch = getTripThemeSwatch(trip.cover_theme);
  const timing = getTripTimingSummary(trip.start_date, trip.end_date);
  const accent = isDark ? swatch.accentDark : swatch.accentLight;
  const progress = trip.totalStops > 0 ? trip.completedStops / trip.totalStops : 0;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open featured trip ${trip.title}`}
      onPress={() => onPress(trip.id)}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: theme.surfaceCard,
          borderColor: `${accent}55`,
          opacity: pressed ? 0.94 : 1,
        },
      ]}>
      <View style={styles.topRow}>
        <View style={[styles.liveBadge, { backgroundColor: `${accent}1A` }]}>
          <View style={[styles.liveDot, { backgroundColor: accent }]} />
          <ThemedText style={[styles.liveText, { color: accent }]}>
            {timing.status === 'ongoing' ? `Happening now · ${timing.badgeLabel}` : `Up next · ${timing.badgeLabel}`}
          </ThemedText>
        </View>
        <ThemedText style={styles.emoji}>{trip.cover_emoji || '✈️'}</ThemedText>
      </View>

      <View style={styles.titleBlock}>
        <ThemedText style={[styles.title, { color: theme.text }]} numberOfLines={1}>
          {trip.title}
        </ThemedText>
        <View style={styles.metaRow}>
          <Ionicons name="location-outline" size={14} color={theme.textSecondary} />
          <ThemedText style={[styles.metaText, { color: theme.textSecondary }]} numberOfLines={1}>
            {trip.destination} · {timing.shortRangeLabel}
          </ThemedText>
        </View>
      </View>

      {/* Progress strip */}
      <View style={styles.progressSection}>
        <View style={styles.progressLabels}>
          <ThemedText style={[styles.progressLabel, { color: theme.textSecondary }]}>
            {trip.totalStops === 0
              ? 'No itinerary stops yet'
              : `${trip.completedStops} of ${trip.totalStops} stops completed`}
          </ThemedText>
          <View style={styles.ctaRow}>
            <ThemedText style={[styles.ctaText, { color: accent }]}>Open plan</ThemedText>
            <Ionicons name="arrow-forward" size={14} color={accent} />
          </View>
        </View>
        <View style={[styles.progressTrack, { backgroundColor: theme.pillMuted }]}>
          <View
            style={[
              styles.progressFill,
              {
                backgroundColor: accent,
                width: `${Math.round(progress * 100)}%`,
              },
            ]}
          />
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 22,
    borderWidth: 1.25,
    padding: Spacing.three,
    gap: Spacing.three,
    ...Platform.select({
      ios: {
        shadowColor: '#0A7CFF',
        shadowOpacity: 0.1,
        shadowRadius: 14,
        shadowOffset: { width: 0, height: 6 },
      },
      android: {
        elevation: 3,
      },
      default: {},
    }),
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  liveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  liveText: {
    fontSize: 12,
    fontWeight: '700',
  },
  emoji: {
    fontSize: 22,
    lineHeight: 26,
  },
  titleBlock: {
    gap: 3,
  },
  title: {
    fontSize: 20,
    lineHeight: 25,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metaText: {
    fontSize: 13,
    fontWeight: '500',
    flex: 1,
  },
  progressSection: {
    gap: 7,
  },
  progressLabels: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  progressLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  ctaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  ctaText: {
    fontSize: 13,
    fontWeight: '700',
  },
  progressTrack: {
    height: 7,
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
});
