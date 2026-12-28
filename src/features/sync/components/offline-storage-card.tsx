import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { formatBytes } from '@/features/maps/geo-utils';
import { useStorageDiagnosticsQuery } from '@/features/sync/hooks/use-sync-data';
import { useTheme } from '@/hooks/use-theme';
import { useAuthStore } from '@/stores/auth-store';
import { useSyncStore } from '@/stores/sync-store';

export function OfflineStorageCard() {
  const theme = useTheme();
  const isOnline = useAuthStore((state) => state.isOnline);
  const syncDriver = useSyncStore((state) => state.syncDriver);
  const powerSyncConnected = useSyncStore((state) => state.powerSyncConnected);
  const pendingCount = useSyncStore((state) => state.pendingCount);
  const conflictCount = useSyncStore((state) => state.conflictCount);
  const openSyncCenter = useSyncStore((state) => state.openSyncCenter);

  const diagnosticsQuery = useStorageDiagnosticsQuery(true);
  const diagnostics = diagnosticsQuery.data;

  const engineLabel =
    syncDriver === 'powersync'
      ? powerSyncConnected
        ? 'PowerSync Live + SQLite'
        : 'PowerSync Ready'
      : 'SQLite WAL + Outbox Sync';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Open Offline and Sync Center"
      onPress={openSyncCenter}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: theme.surfaceCard,
          borderColor: conflictCount > 0 ? `${theme.error}60` : theme.border,
          opacity: pressed ? 0.9 : 1,
        },
      ]}>
      <View style={styles.topRow}>
        <View style={styles.titleRow}>
          <View style={[styles.iconCircle, { backgroundColor: `${theme.primary}18` }]}>
            <Ionicons
              name={isOnline ? 'cloud-done-outline' : 'cloud-offline-outline'}
              size={18}
              color={isOnline ? theme.primary : theme.warning}
            />
          </View>
          <View style={styles.titleCol}>
            <ThemedText style={[styles.title, { color: theme.text }]}>
              Offline & Sync Engine
            </ThemedText>
            <ThemedText style={[styles.subtitle, { color: theme.textSecondary }]}>
              {engineLabel}
            </ThemedText>
          </View>
        </View>
        <Ionicons name="chevron-forward" size={18} color={theme.textSecondary} />
      </View>

      <View style={styles.pillsRow}>
        <View style={[styles.pill, { backgroundColor: theme.pillMuted }]}>
          <ThemedText style={[styles.pillText, { color: theme.text }]}>
            {diagnostics?.cachedTripsCount ?? 0} trips offline
          </ThemedText>
        </View>
        <View style={[styles.pill, { backgroundColor: theme.pillMuted }]}>
          <ThemedText style={[styles.pillText, { color: theme.text }]}>
            {diagnostics?.cachedStopsCount ?? 0} stops
          </ThemedText>
        </View>
        {(diagnostics?.cachedExpensesCount ?? 0) > 0 && (
          <View style={[styles.pill, { backgroundColor: theme.pillMuted }]}>
            <ThemedText style={[styles.pillText, { color: theme.text }]}>
              {diagnostics?.cachedExpensesCount} expense
              {diagnostics?.cachedExpensesCount === 1 ? '' : 's'}
            </ThemedText>
          </View>
        )}
        {(diagnostics?.cachedAiPlansCount ?? 0) > 0 && (
          <View style={[styles.pill, { backgroundColor: theme.pillMuted }]}>
            <ThemedText style={[styles.pillText, { color: theme.text }]}>
              {diagnostics?.cachedAiPlansCount} AI plan
              {diagnostics?.cachedAiPlansCount === 1 ? '' : 's'}
            </ThemedText>
          </View>
        )}
        {(diagnostics?.visitedProvincesCount ?? 0) > 0 && (
          <View style={[styles.pill, { backgroundColor: theme.pillMuted }]}>
            <ThemedText style={[styles.pillText, { color: theme.text }]}>
              {diagnostics?.visitedProvincesCount} PH provinces
            </ThemedText>
          </View>
        )}
        {(diagnostics?.offlineMapPacksCount ?? 0) > 0 && (
          <View style={[styles.pill, { backgroundColor: theme.pillMuted }]}>
            <ThemedText style={[styles.pillText, { color: theme.text }]}>
              {diagnostics?.offlineMapPacksCount} offline map
              {diagnostics?.offlineMapPacksCount === 1 ? '' : 's'} (
              {formatBytes(diagnostics?.offlineMapBytes ?? 0)})
            </ThemedText>
          </View>
        )}
        {pendingCount > 0 && (
          <View style={[styles.pill, { backgroundColor: theme.warningBackground }]}>
            <ThemedText style={[styles.pillText, { color: theme.warning }]}>
              {pendingCount} queued
            </ThemedText>
          </View>
        )}
        {conflictCount > 0 && (
          <View style={[styles.pill, { backgroundColor: theme.errorBackground }]}>
            <ThemedText style={[styles.pillText, { color: theme.error }]}>
              {conflictCount} conflict{conflictCount === 1 ? '' : 's'}
            </ThemedText>
          </View>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 20,
    borderWidth: 1,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleCol: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 15,
    fontWeight: '800',
  },
  subtitle: {
    fontSize: 12,
    fontWeight: '500',
  },
  pillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  pillText: {
    fontSize: 11,
    fontWeight: '700',
  },
});
