import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useActiveConflictsQuery } from '@/features/sync/hooks/use-sync-data';
import { useTheme } from '@/hooks/use-theme';
import { useSyncStore } from '@/stores/sync-store';

export interface ConflictAlertBannerProps {
  tripId?: string;
}

export function ConflictAlertBanner({ tripId }: ConflictAlertBannerProps) {
  const theme = useTheme();
  const conflictCount = useSyncStore((state) => state.conflictCount);
  const openConflictResolver = useSyncStore((state) => state.openConflictResolver);
  const conflictsQuery = useActiveConflictsQuery(conflictCount > 0);

  const matchingConflicts = (conflictsQuery.data ?? []).filter(
    (entry) => !tripId || entry.trip_id === tripId
  );

  if (matchingConflicts.length === 0) {
    return null;
  }

  const first = matchingConflicts[0];
  const count = matchingConflicts.length;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Review ${count} sync conflict${count === 1 ? '' : 's'}`}
      onPress={() => openConflictResolver(first.id)}
      style={({ pressed }) => [
        styles.banner,
        {
          backgroundColor: theme.errorBackground,
          borderColor: `${theme.error}55`,
          opacity: pressed ? 0.88 : 1,
        },
      ]}>
      <View style={[styles.iconCircle, { backgroundColor: theme.surfaceCard }]}>
        <Ionicons name="git-compare-outline" size={17} color={theme.error} />
      </View>
      <View style={styles.textCol}>
        <ThemedText style={[styles.title, { color: theme.error }]}>
          {count} sync {count === 1 ? 'conflict needs' : 'conflicts need'} your choice
        </ThemedText>
        <ThemedText style={[styles.sub, { color: theme.textSecondary }]} numberOfLines={2}>
          {first.entity_title} was edited on another device while offline. Tap to compare and merge.
        </ThemedText>
      </View>
      <View style={[styles.ctaPill, { backgroundColor: theme.surfaceCard }]}>
        <ThemedText style={[styles.ctaText, { color: theme.error }]}>Review</ThemedText>
        <Ionicons name="chevron-forward" size={13} color={theme.error} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 18,
    paddingHorizontal: Spacing.three,
    paddingVertical: 11,
  },
  iconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textCol: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 13,
    fontWeight: '800',
  },
  sub: {
    fontSize: 12,
    lineHeight: 16,
  },
  ctaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  ctaText: {
    fontSize: 12,
    fontWeight: '700',
  },
});
