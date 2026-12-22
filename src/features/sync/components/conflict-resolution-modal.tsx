import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import {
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
import {
  parseConflictFieldDiffs,
  type ConflictFieldChoice,
  type ConflictResolutionStrategy,
} from '@/database/conflict-resolver';
import {
  useActiveConflictsQuery,
  useResolveConflictMutation,
} from '@/features/sync/hooks/use-sync-data';
import { useTheme } from '@/hooks/use-theme';
import { useAuthStore } from '@/stores/auth-store';
import { useSyncStore } from '@/stores/sync-store';

export function ConflictResolutionModal() {
  const theme = useTheme();
  const isOnline = useAuthStore((state) => state.isOnline);
  const activeConflictId = useSyncStore((state) => state.activeConflictId);
  const closeConflictResolver = useSyncStore((state) => state.closeConflictResolver);
  const openConflictResolver = useSyncStore((state) => state.openConflictResolver);

  const conflictsQuery = useActiveConflictsQuery(Boolean(activeConflictId));
  const resolveMutation = useResolveConflictMutation();

  const conflict = useMemo(
    () => (conflictsQuery.data ?? []).find((entry) => entry.id === activeConflictId) ?? null,
    [conflictsQuery.data, activeConflictId]
  );

  const diffs = useMemo(
    () => (conflict ? parseConflictFieldDiffs(conflict.conflicting_fields_json) : []),
    [conflict]
  );

  const [choicesByConflictId, setChoicesByConflictId] = useState<
    Record<string, Record<string, ConflictFieldChoice>>
  >({});

  if (!activeConflictId || !conflict) {
    return null;
  }

  const fieldChoices: Record<string, ConflictFieldChoice> = {};
  const savedForConflict = choicesByConflictId[conflict.id];
  for (const diff of diffs) {
    fieldChoices[diff.field] = savedForConflict?.[diff.field] ?? 'local';
  }

  const setFieldChoice = (field: string, choice: ConflictFieldChoice) => {
    setChoicesByConflictId((prev) => ({
      ...prev,
      [conflict.id]: {
        ...(prev[conflict.id] ?? {}),
        [field]: choice,
      },
    }));
  };

  const remainingAfterCurrent = (conflictsQuery.data ?? []).filter(
    (entry) => entry.id !== conflict.id
  );

  const selectedLocalCount = diffs.filter((d) => (fieldChoices[d.field] ?? 'local') === 'local').length;
  const selectedServerCount = diffs.length - selectedLocalCount;

  const handleResolve = (strategy: ConflictResolutionStrategy) => {
    resolveMutation.mutate(
      {
        conflictId: conflict.id,
        strategy,
        fieldChoices: strategy === 'custom_merge' ? fieldChoices : undefined,
      },
      {
        onSuccess: () => {
          if (remainingAfterCurrent.length > 0) {
            openConflictResolver(remainingAfterCurrent[0].id);
          } else {
            closeConflictResolver();
          }
        },
      }
    );
  };

  const applyStrategyFromChoices = () => {
    if (selectedServerCount === 0) {
      handleResolve('keep_local');
    } else if (selectedLocalCount === 0) {
      handleResolve('keep_server');
    } else {
      handleResolve('custom_merge');
    }
  };

  const entityLabel = conflict.entity_type === 'trip' ? 'Trip details' : 'Itinerary stop';

  return (
    <Modal
      visible={Boolean(activeConflictId)}
      transparent
      animationType="slide"
      onRequestClose={closeConflictResolver}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={closeConflictResolver} />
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
            <View style={styles.headerLeft}>
              <View style={[styles.entityBadge, { backgroundColor: theme.errorBackground }]}>
                <Ionicons name="git-compare-outline" size={13} color={theme.error} />
                <ThemedText style={[styles.entityBadgeText, { color: theme.error }]}>
                  {entityLabel} conflict
                </ThemedText>
              </View>
              <ThemedText style={[styles.title, { color: theme.text }]} numberOfLines={2}>
                {conflict.entity_title}
              </ThemedText>
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close conflict resolver"
              hitSlop={10}
              onPress={closeConflictResolver}
              style={[styles.closeBtn, { backgroundColor: theme.pillMuted }]}>
              <Ionicons name="close" size={18} color={theme.text} />
            </Pressable>
          </View>

          <ThemedText style={[styles.subtitle, { color: theme.textSecondary }]}>
            Edited on another device while you were offline. Tap your preferred value for each
            changed field, or pick a quick resolution below.
          </ThemedText>

          {!isOnline && (
            <View
              style={[
                styles.offlineNotice,
                { backgroundColor: theme.warningBackground, borderColor: theme.warning },
              ]}>
              <Ionicons name="cloud-offline-outline" size={14} color={theme.warning} />
              <ThemedText style={[styles.offlineNoticeText, { color: theme.warning }]}>
                You&apos;re offline — your choice saves locally now and syncs once back online.
              </ThemedText>
            </View>
          )}

          {/* Side-by-side field diff selector */}
          <ScrollView
            style={styles.diffScroll}
            contentContainerStyle={styles.diffContent}
            showsVerticalScrollIndicator={false}>
            {diffs.map((diff) => {
              const selected = fieldChoices[diff.field] ?? 'local';
              const localSelected = selected === 'local';
              const serverSelected = selected === 'server';

              return (
                <View
                  key={diff.field}
                  style={[
                    styles.diffCard,
                    {
                      backgroundColor: theme.inputBackground,
                      borderColor: theme.border,
                    },
                  ]}>
                  <ThemedText style={[styles.fieldLabel, { color: theme.text }]}>
                    {diff.label}
                  </ThemedText>

                  <View style={styles.choiceRow}>
                    <Pressable
                      accessibilityRole="radio"
                      accessibilityState={{ checked: localSelected }}
                      onPress={() => setFieldChoice(diff.field, 'local')}
                      style={[
                        styles.choiceTile,
                        {
                          backgroundColor: theme.surfaceCard,
                          borderColor: localSelected ? theme.primary : theme.border,
                        },
                      ]}>
                      <View style={styles.choiceHeader}>
                        <View
                          style={[
                            styles.choicePill,
                            {
                              backgroundColor: localSelected
                                ? `${theme.primary}1A`
                                : theme.pillMuted,
                            },
                          ]}>
                          <ThemedText
                            style={[
                              styles.choicePillText,
                              { color: localSelected ? theme.primary : theme.textSecondary },
                            ]}>
                            This device
                          </ThemedText>
                        </View>
                        {localSelected && (
                          <Ionicons name="checkmark-circle" size={16} color={theme.primary} />
                        )}
                      </View>
                      <ThemedText style={[styles.choiceValue, { color: theme.text }]}>
                        {diff.localDisplay}
                      </ThemedText>
                    </Pressable>

                    <Pressable
                      accessibilityRole="radio"
                      accessibilityState={{ checked: serverSelected }}
                      onPress={() => setFieldChoice(diff.field, 'server')}
                      style={[
                        styles.choiceTile,
                        {
                          backgroundColor: theme.surfaceCard,
                          borderColor: serverSelected ? theme.primary : theme.border,
                        },
                      ]}>
                      <View style={styles.choiceHeader}>
                        <View
                          style={[
                            styles.choicePill,
                            {
                              backgroundColor: serverSelected
                                ? `${theme.primary}1A`
                                : theme.pillMuted,
                            },
                          ]}>
                          <ThemedText
                            style={[
                              styles.choicePillText,
                              { color: serverSelected ? theme.primary : theme.textSecondary },
                            ]}>
                            Cloud version
                          </ThemedText>
                        </View>
                        {serverSelected && (
                          <Ionicons name="checkmark-circle" size={16} color={theme.primary} />
                        )}
                      </View>
                      <ThemedText style={[styles.choiceValue, { color: theme.text }]}>
                        {diff.serverDisplay}
                      </ThemedText>
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </ScrollView>

          {resolveMutation.error && (
            <ThemedText style={[styles.errorText, { color: theme.error }]}>
              {resolveMutation.error.message}
            </ThemedText>
          )}

          {/* Quick resolution buttons */}
          <View style={styles.quickRow}>
            <Pressable
              accessibilityRole="button"
              disabled={resolveMutation.isPending}
              onPress={() => handleResolve('keep_local')}
              style={({ pressed }) => [
                styles.quickBtn,
                {
                  backgroundColor: theme.pillMuted,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}>
              <ThemedText style={[styles.quickBtnText, { color: theme.text }]}>
                Keep all mine
              </ThemedText>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              disabled={resolveMutation.isPending}
              onPress={() => handleResolve('keep_server')}
              style={({ pressed }) => [
                styles.quickBtn,
                {
                  backgroundColor: theme.pillMuted,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}>
              <ThemedText style={[styles.quickBtnText, { color: theme.text }]}>
                Use cloud version
              </ThemedText>
            </Pressable>
          </View>

          <Button
            label={
              selectedLocalCount > 0 && selectedServerCount > 0
                ? 'Save custom merge'
                : selectedLocalCount > 0
                  ? 'Apply my device version'
                  : 'Apply cloud version'
            }
            pill
            loading={resolveMutation.isPending}
            onPress={applyStrategyFromChoices}
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.48)',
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
  headerLeft: {
    flex: 1,
    gap: 6,
  },
  entityBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  entityBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  title: {
    fontSize: 20,
    lineHeight: 25,
    fontWeight: '800',
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 19,
  },
  offlineNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  offlineNoticeText: {
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  diffScroll: {
    maxHeight: 340,
  },
  diffContent: {
    gap: Spacing.two,
    paddingBottom: 4,
  },
  diffCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: Spacing.three,
    gap: 8,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '800',
  },
  choiceRow: {
    flexDirection: 'row',
    gap: 8,
  },
  choiceTile: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1.5,
    padding: 10,
    gap: 6,
  },
  choiceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  choicePill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  choicePillText: {
    fontSize: 10,
    fontWeight: '700',
  },
  choiceValue: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  quickRow: {
    flexDirection: 'row',
    gap: 8,
  },
  quickBtn: {
    flex: 1,
    borderRadius: 999,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  errorText: {
    fontSize: 12,
    fontWeight: '600',
  },
});
