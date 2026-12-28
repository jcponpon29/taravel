import { Ionicons } from '@expo/vector-icons';
import { useMemo } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { OfflineBanner } from '@/components/ui/offline-banner';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import {
  buildSanitizedProfileContext,
  buildSanitizedTripContext,
} from '@/features/ai/ai-utils';
import { AiBudgetPanel } from '@/features/ai/components/ai-budget-panel';
import { AiChatPanel } from '@/features/ai/components/ai-chat-panel';
import { AiDestinationsPanel } from '@/features/ai/components/ai-destinations-panel';
import { AiItineraryPanel } from '@/features/ai/components/ai-itinerary-panel';
import { AI_MODE_TABS } from '@/features/ai/constants';
import type { AiSuggestedAction } from '@/features/ai/schemas';
import { SkyBackdrop } from '@/features/auth/components/sky-backdrop';
import { computeCategoryBudgetBreakdown } from '@/features/expenses/expense-utils';
import { useTripExpenseBundleQuery } from '@/features/expenses/hooks/use-expenses';
import { useTripItineraryQuery } from '@/features/itinerary/hooks/use-itinerary';
import { useVisitedProvincesQuery } from '@/features/maps/hooks/use-maps';
import { useProfileQuery } from '@/features/profile/hooks/use-profile';
import { SyncStatusPill } from '@/features/trips/components/sync-status-pill';
import { enumerateTripDays } from '@/features/trips/date-utils';
import { useTripsQuery } from '@/features/trips/hooks/use-trips';
import { useTheme } from '@/hooks/use-theme';
import { useAiStore } from '@/stores/ai-store';
import { useAuthStore } from '@/stores/auth-store';
import type { ExpenseCategory } from '@/types/database';

export default function AssistantScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const isOnline = useAuthStore((state) => state.isOnline);

  const activeMode = useAiStore((state) => state.activeMode);
  const setActiveMode = useAiStore((state) => state.setActiveMode);
  const contextTripId = useAiStore((state) => state.contextTripId);
  const setContextTripId = useAiStore((state) => state.setContextTripId);
  const openAiWithContext = useAiStore((state) => state.openAiWithContext);
  const prefillNonce = useAiStore((state) => state.prefill?.nonce ?? 0);
  const lastQuotaRemaining = useAiStore((state) => state.lastQuotaRemaining);

  const profileQuery = useProfileQuery();
  const tripsQuery = useTripsQuery();
  const visitedProvincesQuery = useVisitedProvincesQuery();

  const trips = useMemo(() => tripsQuery.data ?? [], [tripsQuery.data]);
  const activeTrip = useMemo(
    () => (contextTripId ? trips.find((t) => t.id === contextTripId) ?? null : null),
    [contextTripId, trips]
  );

  const activeTripItineraryQuery = useTripItineraryQuery(activeTrip?.id);
  const activeTripExpenseQuery = useTripExpenseBundleQuery(activeTrip?.id);

  const visitedProvinceCodes = useMemo(
    () =>
      (visitedProvincesQuery.data ?? [])
        .filter((p) => p.status === 'visited' && !p.deleted_at)
        .map((p) => p.province_code),
    [visitedProvincesQuery.data]
  );

  const profileContext = useMemo(() => {
    const profile = profileQuery.data;
    const rawStyles = profile?.travel_styles?.length
      ? profile.travel_styles
      : profile?.travel_style
        ? [profile.travel_style]
        : [];
    return buildSanitizedProfileContext({
      homeBase: profile?.home_base,
      preferredCurrency: profile?.preferred_currency,
      travelStyles: rawStyles,
      visitedProvincesCount: visitedProvinceCodes.length,
    });
  }, [profileQuery.data, visitedProvinceCodes.length]);

  const tripContext = useMemo(() => {
    if (!activeTrip) {
      return null;
    }

    const stops = activeTripItineraryQuery.data ?? [];
    const bundle = activeTripExpenseQuery.data;
    const overview = bundle
      ? computeCategoryBudgetBreakdown(bundle.expenses, bundle.budgets, {
          tripDaysCount: Math.max(
            1,
            enumerateTripDays(activeTrip.start_date, activeTrip.end_date).length
          ),
          travelersCount: Math.max(1, bundle.participants.length || activeTrip.travelers_count),
        })
      : null;

    const categorySpendCents: Partial<Record<ExpenseCategory, number>> = {};
    if (overview) {
      for (const row of overview.categories) {
        if (row.spentCents > 0) {
          categorySpendCents[row.category] = row.spentCents;
        }
      }
    }

    return buildSanitizedTripContext({
      trip: activeTrip,
      stops,
      totalSpentCents: overview?.totalSpentCents ?? 0,
      overallBudgetCents: overview?.overallLimitCents ?? null,
      categorySpendCents,
    });
  }, [activeTrip, activeTripItineraryQuery.data, activeTripExpenseQuery.data]);

  const activeModeMeta =
    AI_MODE_TABS.find((tab) => tab.id === activeMode) ?? AI_MODE_TABS[0];

  const handleTriggerSuggestedAction = (action: AiSuggestedAction) => {
    const targetMode =
      action.type === 'recommend_destinations'
        ? 'destinations'
        : action.type === 'budget_suggestions'
          ? 'budget'
          : 'itinerary';
    openAiWithContext({
      mode: targetMode,
      tripId: activeTrip?.id ?? null,
      destination: action.destination ?? activeTrip?.destination ?? null,
      days: action.days ?? null,
      budgetAmount: action.budgetAmount ?? null,
    });
  };

  const topPadding =
    Platform.OS === 'web'
      ? Spacing.six + Spacing.three
      : Math.max(
          insets.top,
          Platform.OS === 'android' ? (StatusBar.currentHeight ?? 0) : 0,
          Spacing.three
        ) + Spacing.two;

  return (
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <SkyBackdrop height={230} showPlane />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 12 : 0}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            styles.scrollContent,
            {
              paddingTop: topPadding,
              paddingBottom: insets.bottom + BottomTabInset + 28,
            },
          ]}>
          {/* Top Header */}
          <View style={styles.headerRow}>
            <View style={styles.headerTextCol}>
              <View style={styles.eyebrowRow}>
                <Ionicons name="sparkles" size={13} color={theme.primary} />
                <ThemedText style={[styles.eyebrow, { color: theme.primary }]}>
                  Gemini Travel Buddy
                </ThemedText>
              </View>
              <ThemedText style={[styles.title, { color: theme.text }]}>Ask AI</ThemedText>
            </View>

            <View style={styles.headerRight}>
              <SyncStatusPill />
            </View>
          </View>

          <OfflineBanner message="You're offline. Past AI chats & saved plans stay readable, and Offline Smart Planner works immediately." />

          {/* Status & Rate-Limit Pill Strip */}
          <View style={styles.statusStrip}>
            <View
              style={[
                styles.statusBadge,
                {
                  backgroundColor: isOnline ? `${theme.primary}16` : theme.warningBackground,
                },
              ]}>
              <Ionicons
                name={isOnline ? 'sparkles-outline' : 'cloud-offline-outline'}
                size={13}
                color={isOnline ? theme.primary : theme.warning}
              />
              <ThemedText
                numberOfLines={1}
                style={[
                  styles.statusBadgeText,
                  { color: isOnline ? theme.primary : theme.warning },
                ]}>
                {isOnline ? 'Gemini AI Ready' : 'Offline Smart Mode'}
              </ThemedText>
            </View>

            {lastQuotaRemaining !== null && isOnline && (
              <View style={[styles.quotaPill, { backgroundColor: theme.pillMuted }]}>
                <ThemedText style={[styles.quotaText, { color: theme.textSecondary }]}>
                  {lastQuotaRemaining} requests left in window
                </ThemedText>
              </View>
            )}
          </View>

          {/* 4-Mode Studio Switcher */}
          <View
            style={[
              styles.modeTabsWrap,
              { backgroundColor: theme.surfaceCard, borderColor: theme.border },
            ]}>
            {AI_MODE_TABS.map((tab) => {
              const selected = activeMode === tab.id;
              return (
                <Pressable
                  key={tab.id}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  onPress={() => setActiveMode(tab.id)}
                  style={[
                    styles.modeTabBtn,
                    { backgroundColor: selected ? theme.primary : 'transparent' },
                  ]}>
                  <ThemedText style={styles.modeEmoji}>{tab.emoji}</ThemedText>
                  <ThemedText
                    numberOfLines={1}
                    style={[
                      styles.modeTabLabel,
                      { color: selected ? '#FFFFFF' : theme.textSecondary },
                    ]}>
                    {tab.shortLabel}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>

          <ThemedText style={[styles.modeSubtitle, { color: theme.textSecondary }]}>
            {activeModeMeta.subtitle}
          </ThemedText>

          {/* Active Trip Context Selector (used by Chat, Itinerary & Budget Coach) */}
          {activeMode !== 'destinations' && trips.length > 0 && (
            <View style={styles.contextSection}>
              <ThemedText style={[styles.contextLabel, { color: theme.textSecondary }]}>
                Trip context
              </ThemedText>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.contextChipsRow}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setContextTripId(null)}
                  style={[
                    styles.contextChip,
                    {
                      backgroundColor: !activeTrip ? theme.primary : theme.surfaceCard,
                      borderColor: !activeTrip ? theme.primary : theme.border,
                    },
                  ]}>
                  <Ionicons
                    name="globe-outline"
                    size={13}
                    color={!activeTrip ? '#FFFFFF' : theme.textSecondary}
                  />
                  <ThemedText
                    numberOfLines={1}
                    style={[
                      styles.contextChipText,
                      { color: !activeTrip ? '#FFFFFF' : theme.text },
                    ]}>
                    General travel
                  </ThemedText>
                </Pressable>

                {trips.slice(0, 8).map((trip) => {
                  const selected = activeTrip?.id === trip.id;
                  return (
                    <Pressable
                      key={trip.id}
                      accessibilityRole="button"
                      onPress={() => setContextTripId(trip.id)}
                      style={[
                        styles.contextChip,
                        {
                          backgroundColor: selected ? theme.primary : theme.surfaceCard,
                          borderColor: selected ? theme.primary : theme.border,
                        },
                      ]}>
                      <ThemedText style={styles.contextChipEmoji}>{trip.cover_emoji}</ThemedText>
                      <ThemedText
                        numberOfLines={1}
                        style={[
                          styles.contextChipText,
                          { color: selected ? '#FFFFFF' : theme.text },
                        ]}>
                        {trip.title}
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          )}

          {/* Active Studio Panel */}
          {activeMode === 'chat' && (
            <AiChatPanel
              activeTrip={activeTrip}
              tripContext={tripContext}
              profileContext={profileContext}
              onTriggerSuggestedAction={handleTriggerSuggestedAction}
            />
          )}

          {activeMode === 'itinerary' && (
            <AiItineraryPanel
              key={`itin-${activeTrip?.id ?? 'none'}-${prefillNonce}`}
              activeTrip={activeTrip}
              tripContext={tripContext}
              profileContext={profileContext}
            />
          )}

          {activeMode === 'destinations' && (
            <AiDestinationsPanel
              profileContext={profileContext}
              visitedProvinceCodes={visitedProvinceCodes}
            />
          )}

          {activeMode === 'budget' && (
            <AiBudgetPanel
              key={`budg-${activeTrip?.id ?? 'none'}-${prefillNonce}`}
              activeTrip={activeTrip}
              tripContext={tripContext}
              profileContext={profileContext}
            />
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: Spacing.three,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  eyebrow: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  title: {
    fontSize: 28,
    fontWeight: '900',
    letterSpacing: -0.6,
  },
  headerRight: {
    flexShrink: 0,
  },
  statusStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  statusBadgeText: {
    fontSize: 12,
    fontWeight: '800',
  },
  quotaPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  quotaText: {
    fontSize: 11,
    fontWeight: '700',
  },
  modeTabsWrap: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: 18,
    padding: 4,
    gap: 4,
  },
  modeTabBtn: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 9,
    paddingHorizontal: 6,
    borderRadius: 14,
  },
  modeEmoji: {
    fontSize: 13,
  },
  modeTabLabel: {
    fontSize: 12,
    fontWeight: '800',
  },
  modeSubtitle: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: -6,
  },
  contextSection: {
    gap: 6,
  },
  contextLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  contextChipsRow: {
    gap: 8,
    paddingVertical: 2,
  },
  contextChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: 200,
  },
  contextChipEmoji: {
    fontSize: 13,
  },
  contextChipText: {
    fontSize: 12,
    fontWeight: '700',
    flexShrink: 1,
  },
});
