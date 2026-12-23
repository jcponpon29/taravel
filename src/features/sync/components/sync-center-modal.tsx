import { Ionicons } from '@expo/vector-icons';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { parseConflictFieldDiffs } from '@/database/conflict-resolver';
import { startPowerSync } from '@/database/powersync/powersync-manager';
import { retryFailedOutboxNow, syncTravelDataNow } from '@/database/sync-engine';
import {
  useActiveConflictsQuery,
  usePendingMutationsQuery,
  useStorageDiagnosticsQuery,
} from '@/features/sync/hooks/use-sync-data';
import { useTheme } from '@/hooks/use-theme';
import { useAuthStore } from '@/stores/auth-store';
import { useSyncStore } from '@/stores/sync-store';

function formatRelativeSyncTime(iso: string | null): string {
  if (!iso) {
    return 'Not synced yet';
  }
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) {
    return 'Recently synced';
  }
  const diffSec = Math.max(0, Math.round((Date.now() - parsed) / 1000));
  if (diffSec < 15) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(parsed).toLocaleDateString();
}

function summarizeMutationLabel(entityType: string, operation: string): string {
  const target =
    entityType === 'trip'
      ? 'Trip'
      : entityType === 'itinerary_item'
        ? 'Itinerary stop'
        : entityType === 'visited_province'
          ? 'Visited province'
          : entityType === 'trip_budget'
            ? 'Trip budget'
            : entityType === 'trip_participant'
              ? 'Traveler'
              : entityType === 'trip_expense'
                ? 'Expense'
                : entityType === 'expense_settlement'
                  ? 'Settlement'
                  : 'Travel record';
  if (operation === 'delete') return `${target} removed`;
  if (operation === 'shift_dates') return 'Travel dates shifted';
  return `${target} saved offline`;
}

export function SyncCenterModal() {
  const theme = useTheme();
  const isOnline = useAuthStore((state) => state.isOnline);
  const userId = useAuthStore((state) => state.user?.id ?? null);
  const visible = useSyncStore((state) => state.syncCenterVisible);
  const closeSyncCenter = useSyncStore((state) => state.closeSyncCenter);
  const openConflictResolver = useSyncStore((state) => state.openConflictResolver);

  const isSyncing = useSyncStore((state) => state.isSyncing);
  const pendingCount = useSyncStore((state) => state.pendingCount);
  const conflictCount = useSyncStore((state) => state.conflictCount);
  const lastSyncedAt = useSyncStore((state) => state.lastSyncedAt);
  const lastError = useSyncStore((state) => state.lastError);
  const syncDriver = useSyncStore((state) => state.syncDriver);
  const powerSyncConnected = useSyncStore((state) => state.powerSyncConnected);

  const conflictsQuery = useActiveConflictsQuery(visible);
  const pendingQuery = usePendingMutationsQuery(visible);
  const diagnosticsQuery = useStorageDiagnosticsQuery(visible);

  if (!visible) {
    return null;
  }

  const conflicts = conflictsQuery.data ?? [];
  const pendingMutations = pendingQuery.data ?? [];
  const diagnostics = diagnosticsQuery.data;

  const driverTitle =
    syncDriver === 'powersync'
      ? !isOnline
        ? 'SQLite Local (PowerSync Paused)'
        : powerSyncConnected
          ? 'PowerSync Live + SQLite'
          : 'PowerSync Reconnecting'
      : 'SQLite WAL + Outbox Sync';

  const hasRetryingMutations = pendingMutations.some((m) => m.attempts > 0);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={closeSyncCenter}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={closeSyncCenter} />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.surfaceCard,
              borderColor: theme.border,
            },
          ]}>
          <View style={[styles.handle, { backgroundColor: theme.border }]} />

          {/* Header */}
          <View style={styles.headerRow}>
            <View style={styles.headerTextCol}>
              <ThemedText style={[styles.title, { color: theme.text }]}>
                Offline & Sync Center
              </ThemedText>
              <ThemedText style={[styles.subtitle, { color: theme.textSecondary }]}>
                Your trips live locally in SQLite so every plan works on flights and weak signals.
              </ThemedText>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close sync center"
              hitSlop={10}
              onPress={closeSyncCenter}
              style={[styles.closeBtn, { backgroundColor: theme.pillMuted }]}>
              <Ionicons name="close" size={18} color={theme.text} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}>
            {/* Connection & Engine Status Card */}
            <View
              style={[
                styles.statusCard,
                {
                  backgroundColor: theme.inputBackground,
                  borderColor: theme.border,
                },
              ]}>
              <View style={styles.statusTopRow}>
                <View
                  style={[
                    styles.connectionBadge,
                    {
                      backgroundColor: isOnline
                        ? `${theme.primary}1A`
                        : theme.warningBackground,
                    },
                  ]}>
                  <Ionicons
                    name={isOnline ? 'wifi-outline' : 'cloud-offline-outline'}
                    size={13}
                    color={isOnline ? theme.primary : theme.warning}
                  />
                  <ThemedText
                    style={[
                      styles.connectionBadgeText,
                      { color: isOnline ? theme.primary : theme.warning },
                    ]}>
                    {isOnline ? 'Online' : 'Offline mode'}
                  </ThemedText>
                </View>

                <ThemedText style={[styles.lastSyncText, { color: theme.textSecondary }]}>
                  Last sync: {formatRelativeSyncTime(lastSyncedAt)}
                </ThemedText>
              </View>

              <View style={styles.driverRow}>
                <Ionicons name="hardware-chip-outline" size={15} color={theme.primary} />
                <ThemedText style={[styles.driverTitle, { color: theme.text }]}>
                  {driverTitle}
                </ThemedText>
                {diagnostics && (
                  <View style={[styles.schemaPill, { backgroundColor: theme.surfaceCard }]}>
                    <ThemedText style={[styles.schemaPillText, { color: theme.textSecondary }]}>
                      {diagnostics.walEnabled ? 'WAL' : 'Local'} v{diagnostics.schemaVersion}
                    </ThemedText>
                  </View>
                )}
              </View>

              {/* 4 Compact Metric Tiles */}
              <View style={styles.statsGrid}>
                <View style={[styles.statTile, { backgroundColor: theme.surfaceCard }]}>
                  <ThemedText style={[styles.statValue, { color: theme.text }]}>
                    {diagnostics?.cachedTripsCount ?? 0}
                  </ThemedText>
                  <ThemedText style={[styles.statLabel, { color: theme.textSecondary }]}>
                    Trips cached
                  </ThemedText>
                </View>
                <View style={[styles.statTile, { backgroundColor: theme.surfaceCard }]}>
                  <ThemedText style={[styles.statValue, { color: theme.text }]}>
                    {diagnostics?.cachedStopsCount ?? 0}
                  </ThemedText>
                  <ThemedText style={[styles.statLabel, { color: theme.textSecondary }]}>
                    Stops cached
                  </ThemedText>
                </View>
                <View style={[styles.statTile, { backgroundColor: theme.surfaceCard }]}>
                  <ThemedText
                    style={[
                      styles.statValue,
                      { color: pendingCount > 0 ? theme.warning : theme.text },
                    ]}>
                    {pendingCount}
                  </ThemedText>
                  <ThemedText style={[styles.statLabel, { color: theme.textSecondary }]}>
                    Queued
                  </ThemedText>
                </View>
                <View style={[styles.statTile, { backgroundColor: theme.surfaceCard }]}>
                  <ThemedText
                    style={[
                      styles.statValue,
                      { color: conflictCount > 0 ? theme.error : theme.text },
                    ]}>
                    {conflictCount}
                  </ThemedText>
                  <ThemedText style={[styles.statLabel, { color: theme.textSecondary }]}>
                    Conflicts
                  </ThemedText>
                </View>
              </View>

              {lastError ? (
                <View style={[styles.errorBanner, { backgroundColor: theme.errorBackground }]}>
                  <Ionicons name="alert-circle-outline" size={14} color={theme.error} />
                  <ThemedText style={[styles.errorBannerText, { color: theme.error }]}>
                    {lastError}
                  </ThemedText>
                </View>
              ) : null}
            </View>

            {/* Conflicts Section */}
            {conflicts.length > 0 && (
              <View style={styles.section}>
                <View style={styles.sectionHeader}>
                  <ThemedText style={[styles.sectionTitle, { color: theme.error }]}>
                    Needs your review ({conflicts.length})
                  </ThemedText>
                </View>
                {conflicts.map((conflict) => {
                  const diffs = parseConflictFieldDiffs(conflict.conflicting_fields_json);
                  return (
                    <Pressable
                      key={conflict.id}
                      accessibilityRole="button"
                      onPress={() => openConflictResolver(conflict.id)}
                      style={({ pressed }) => [
                        styles.conflictRow,
                        {
                          backgroundColor: theme.errorBackground,
                          borderColor: `${theme.error}45`,
                          opacity: pressed ? 0.85 : 1,
                        },
                      ]}>
                      <View style={styles.conflictInfo}>
                        <ThemedText style={[styles.conflictTitle, { color: theme.text }]}>
                          {conflict.entity_title}
                        </ThemedText>
                        <ThemedText style={[styles.conflictMeta, { color: theme.textSecondary }]}>
                          {conflict.entity_type === 'trip' ? 'Trip' : 'Itinerary stop'} ·{' '}
                          {diffs.length} conflicting {diffs.length === 1 ? 'field' : 'fields'}
                        </ThemedText>
                      </View>
                      <View style={[styles.resolvePill, { backgroundColor: theme.surfaceCard }]}>
                        <ThemedText style={[styles.resolvePillText, { color: theme.error }]}>
                          Resolve
                        </ThemedText>
                        <Ionicons name="chevron-forward" size={13} color={theme.error} />
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            )}

            {/* Pending Offline Queue */}
            {pendingMutations.length > 0 && (
              <View style={styles.section}>
                <View style={styles.sectionHeader}>
                  <ThemedText style={[styles.sectionTitle, { color: theme.text }]}>
                    Queued offline edits ({pendingMutations.length})
                  </ThemedText>
                  {hasRetryingMutations && isOnline && (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        void retryFailedOutboxNow();
                      }}
                      style={[styles.retryLink, { backgroundColor: theme.pillMuted }]}>
                      <ThemedText style={[styles.retryLinkText, { color: theme.primary }]}>
                        Retry all
                      </ThemedText>
                    </Pressable>
                  )}
                </View>

                <View style={styles.queueList}>
                  {pendingMutations.slice(0, 8).map((mutation) => (
                    <View
                      key={mutation.id}
                      style={[
                        styles.queueRow,
                        {
                          backgroundColor: theme.inputBackground,
                          borderColor: theme.border,
                        },
                      ]}>
                      <Ionicons
                        name={
                          mutation.operation === 'delete'
                            ? 'trash-outline'
                            : mutation.operation === 'shift_dates'
                              ? 'calendar-outline'
                              : 'cloud-upload-outline'
                        }
                        size={15}
                        color={mutation.attempts > 0 ? theme.warning : theme.primary}
                      />
                      <View style={styles.queueTextCol}>
                        <ThemedText style={[styles.queueTitle, { color: theme.text }]}>
                          {summarizeMutationLabel(mutation.entity_type, mutation.operation)}
                        </ThemedText>
                        <ThemedText
                          style={[styles.queueSub, { color: theme.textSecondary }]}
                          numberOfLines={1}>
                          {mutation.last_error
                            ? `Retry ${mutation.attempts}: ${mutation.last_error}`
                            : 'Saved in SQLite · ready to upload'}
                        </ThemedText>
                      </View>
                    </View>
                  ))}
                </View>
              </View>
            )}

            {/* Offline vs Cloud-only Capability Guide */}
            <View
              style={[
                styles.guideCard,
                {
                  backgroundColor: theme.inputBackground,
                  borderColor: theme.border,
                },
              ]}>
              <ThemedText style={[styles.guideHeading, { color: theme.text }]}>
                What works without internet
              </ThemedText>

              <View style={styles.guideRow}>
                <Ionicons name="checkmark-circle" size={16} color={theme.primary} />
                <ThemedText style={[styles.guideText, { color: theme.textSecondary }]}>
                  Create & edit trips, travel dates, day-by-day stops, checklists, and conflict choices
                </ThemedText>
              </View>
              <View style={styles.guideRow}>
                <Ionicons
                  name={isOnline ? 'cloud-done-outline' : 'cloud-offline-outline'}
                  size={16}
                  color={isOnline ? theme.primary : theme.warning}
                />
                <ThemedText style={[styles.guideText, { color: theme.textSecondary }]}>
                  Cloud backup, multi-device PowerSync updates, and AI Assistant{' '}
                  {isOnline ? 'are active' : 'pause offline and resume automatically'}
                </ThemedText>
              </View>
            </View>
          </ScrollView>

          {/* Footer Sync CTA */}
          <View style={styles.footerRow}>
            {isSyncing ? (
              <View style={[styles.syncingBanner, { backgroundColor: theme.pillMuted }]}>
                <ActivityIndicator size="small" color={theme.primary} />
                <ThemedText style={[styles.syncingText, { color: theme.primary }]}>
                  Syncing changes with cloud…
                </ThemedText>
              </View>
            ) : (
              <Button
                label={isOnline ? 'Sync now' : 'Waiting for connection'}
                pill
                disabled={!isOnline}
                onPress={() => {
                  if (userId) {
                    void startPowerSync(userId, { forceRetry: true });
                  }
                  void syncTravelDataNow();
                }}
              />
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  sheet: {
    width: '100%',
    maxWidth: MaxContentWidth,
    maxHeight: '88%',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
    paddingBottom: Platform.OS === 'ios' ? Spacing.five : Spacing.four,
    gap: Spacing.three,
  },
  handle: {
    width: 42,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 2,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  headerTextCol: {
    flex: 1,
    gap: 3,
  },
  title: {
    fontSize: 21,
    lineHeight: 26,
    fontWeight: '800',
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 18,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    maxHeight: 440,
  },
  scrollContent: {
    gap: Spacing.three,
    paddingBottom: 6,
  },
  statusCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  statusTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  connectionBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  connectionBadgeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  lastSyncText: {
    fontSize: 12,
    fontWeight: '600',
  },
  driverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  driverTitle: {
    fontSize: 14,
    fontWeight: '700',
    flex: 1,
  },
  schemaPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  schemaPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  statsGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  statTile: {
    flex: 1,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    gap: 2,
  },
  statValue: {
    fontSize: 18,
    fontWeight: '800',
  },
  statLabel: {
    fontSize: 10,
    fontWeight: '600',
    textAlign: 'center',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  errorBannerText: {
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  section: {
    gap: 8,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '800',
  },
  conflictRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    borderRadius: 16,
    borderWidth: 1,
    padding: Spacing.three,
  },
  conflictInfo: {
    flex: 1,
    gap: 2,
  },
  conflictTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  conflictMeta: {
    fontSize: 12,
  },
  resolvePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  resolvePillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  retryLink: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  retryLinkText: {
    fontSize: 12,
    fontWeight: '700',
  },
  queueList: {
    gap: 7,
  },
  queueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  queueTextCol: {
    flex: 1,
    gap: 1,
  },
  queueTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  queueSub: {
    fontSize: 11,
  },
  guideCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: Spacing.three,
    gap: 8,
  },
  guideHeading: {
    fontSize: 13,
    fontWeight: '800',
  },
  guideRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  guideText: {
    fontSize: 12,
    lineHeight: 17,
    flex: 1,
  },
  footerRow: {
    paddingTop: 2,
  },
  syncingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 999,
    paddingVertical: 13,
  },
  syncingText: {
    fontSize: 14,
    fontWeight: '700',
  },
});
