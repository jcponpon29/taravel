import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { OfflineBanner } from '@/components/ui/offline-banner';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import type { LocalTripExpenseRecord } from '@/database/local-store';
import { syncTravelDataNow } from '@/database/sync-engine';
import { SkyBackdrop } from '@/features/auth/components/sky-backdrop';
import { BudgetSetupModal } from '@/features/expenses/components/budget-setup-modal';
import { ExpenseFormModal } from '@/features/expenses/components/expense-form-modal';
import { SettleUpModal } from '@/features/expenses/components/settle-up-modal';
import { SquadManagerModal } from '@/features/expenses/components/squad-manager-modal';
import { TripExpensesPanel } from '@/features/expenses/components/trip-expenses-panel';
import {
  computeCategoryBudgetBreakdown,
  formatCents,
  type SuggestedSettlementTransfer,
} from '@/features/expenses/expense-utils';
import {
  useAddParticipantMutation,
  useCreateExpenseMutation,
  useDeleteExpenseMutation,
  useDeleteSettlementMutation,
  useRecordSettlementMutation,
  useRemoveParticipantMutation,
  useSaveBudgetPlanMutation,
  useTripExpenseBundleQuery,
  useUpdateExpenseMutation,
} from '@/features/expenses/hooks/use-expenses';
import type {
  ExpenseFormInput,
  ParticipantFormValues,
  SettlementFormInput,
} from '@/features/expenses/schemas';
import { ItineraryDayCard } from '@/features/itinerary/components/itinerary-day-card';
import { ItineraryItemModal } from '@/features/itinerary/components/itinerary-item-modal';
import type { QuickStopTemplate } from '@/features/itinerary/constants';
import {
  useCreateItineraryItemMutation,
  useDeleteItineraryItemMutation,
  useMoveItineraryItemDayMutation,
  useReorderItineraryItemsMutation,
  useToggleItineraryItemMutation,
  useTripItineraryQuery,
  useUpdateItineraryItemMutation,
} from '@/features/itinerary/hooks/use-itinerary';
import {
  computeItineraryStats,
  computeReorderedItems,
  computeTimeSortedOrder,
  formatCurrencyAmount,
  groupItineraryByDays,
  type ItineraryDayGroup,
} from '@/features/itinerary/itinerary-utils';
import type { ItineraryItemFormInput } from '@/features/itinerary/schemas';
import { ConflictAlertBanner } from '@/features/sync/components/conflict-alert-banner';
import { TripMapModal } from '@/features/maps/components/trip-map-modal';
import { SyncStatusPill } from '@/features/trips/components/sync-status-pill';
import { TravelDatesModal } from '@/features/trips/components/travel-dates-modal';
import { getTripThemeSwatch } from '@/features/trips/constants';
import {
  enumerateTripDays,
  getTodayIsoDate,
  getTripTimingSummary,
  type DateOverflowStrategy,
} from '@/features/trips/date-utils';
import {
  useTripQuery,
  useUpdateTripDatesMutation,
} from '@/features/trips/hooks/use-trips';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';
import { useAiStore } from '@/stores/ai-store';
import { useSyncStore } from '@/stores/sync-store';
import type { ExpenseCategory, ItineraryItem } from '@/types/database';

type DayFilterKey = 'all' | 'unscheduled' | string;
type TripDashboardSection = 'itinerary' | 'expenses';

export default function TripDashboardScreen() {
  const theme = useTheme();
  const scheme = useColorScheme();
  const isDark = scheme === 'dark';
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ tripId: string }>();
  const tripId = typeof params.tripId === 'string' ? params.tripId : '';

  const isSyncing = useSyncStore((state) => state.isSyncing);
  const openAiWithContext = useAiStore((state) => state.openAiWithContext);
  const tripQuery = useTripQuery(tripId);
  const itineraryQuery = useTripItineraryQuery(tripId);
  const expenseBundleQuery = useTripExpenseBundleQuery(tripId);

  const createStopMutation = useCreateItineraryItemMutation(tripId);
  const updateStopMutation = useUpdateItineraryItemMutation(tripId);
  const toggleStopMutation = useToggleItineraryItemMutation(tripId);
  const reorderStopsMutation = useReorderItineraryItemsMutation(tripId);
  const moveStopDayMutation = useMoveItineraryItemDayMutation(tripId);
  const deleteStopMutation = useDeleteItineraryItemMutation(tripId);
  const updateDatesMutation = useUpdateTripDatesMutation(tripId);

  const createExpenseMutation = useCreateExpenseMutation(tripId);
  const updateExpenseMutation = useUpdateExpenseMutation(tripId);
  const deleteExpenseMutation = useDeleteExpenseMutation(tripId);
  const saveBudgetPlanMutation = useSaveBudgetPlanMutation(tripId, tripQuery.data?.currency ?? 'PHP');
  const addParticipantMutation = useAddParticipantMutation(tripId);
  const removeParticipantMutation = useRemoveParticipantMutation(tripId);
  const recordSettlementMutation = useRecordSettlementMutation(tripId);
  const deleteSettlementMutation = useDeleteSettlementMutation(tripId);

  const [activeSection, setActiveSection] = useState<TripDashboardSection>('itinerary');
  const [selectedDayFilter, setSelectedDayFilter] = useState<DayFilterKey>('all');
  const [itemModalVisible, setItemModalVisible] = useState(false);
  const [editingItem, setEditingItem] = useState<ItineraryItem | null>(null);
  const [modalInitialDay, setModalInitialDay] = useState<string | null>(null);
  const [datesModalVisible, setDatesModalVisible] = useState(false);
  const [mapModalVisible, setMapModalVisible] = useState(false);

  const [expenseModalVisible, setExpenseModalVisible] = useState(false);
  const [editingExpense, setEditingExpense] = useState<LocalTripExpenseRecord | null>(null);
  const [expenseDefaultCategory, setExpenseDefaultCategory] = useState<ExpenseCategory>('food');
  const [budgetModalVisible, setBudgetModalVisible] = useState(false);
  const [squadModalVisible, setSquadModalVisible] = useState(false);
  const [squadError, setSquadError] = useState<string | null>(null);
  const [settleModalVisible, setSettleModalVisible] = useState(false);
  const [pendingTransfer, setPendingTransfer] = useState<SuggestedSettlementTransfer | null>(null);

  const trip = tripQuery.data;
  const items = useMemo(() => itineraryQuery.data ?? [], [itineraryQuery.data]);
  const budgets = useMemo(() => expenseBundleQuery.data?.budgets ?? [], [expenseBundleQuery.data]);
  const participants = useMemo(
    () => expenseBundleQuery.data?.participants ?? [],
    [expenseBundleQuery.data]
  );
  const expenses = useMemo(
    () => expenseBundleQuery.data?.expenses ?? [],
    [expenseBundleQuery.data]
  );
  const settlements = useMemo(
    () => expenseBundleQuery.data?.settlements ?? [],
    [expenseBundleQuery.data]
  );
  const todayIso = useMemo(() => getTodayIsoDate(), []);

  const swatch = getTripThemeSwatch(trip?.cover_theme);
  const accentColor = isDark ? swatch.accentDark : swatch.accentLight;

  const tripDays = useMemo(
    () => (trip ? enumerateTripDays(trip.start_date, trip.end_date) : []),
    [trip]
  );

  const timing = useMemo(
    () => (trip ? getTripTimingSummary(trip.start_date, trip.end_date, todayIso) : null),
    [trip, todayIso]
  );

  const grouped = useMemo(() => groupItineraryByDays(tripDays, items), [tripDays, items]);
  const stats = useMemo(() => computeItineraryStats(items), [items]);
  const budgetOverview = useMemo(
    () =>
      computeCategoryBudgetBreakdown(expenses, budgets, {
        tripDaysCount: Math.max(tripDays.length, 1),
        travelersCount: Math.max(participants.length, trip?.travelers_count ?? 1),
      }),
    [expenses, budgets, tripDays.length, participants.length, trip?.travelers_count]
  );

  const visibleDayGroups = useMemo<ItineraryDayGroup[]>(() => {
    if (activeSection !== 'itinerary') {
      return [];
    }
    if (selectedDayFilter === 'unscheduled') {
      return [];
    }
    if (selectedDayFilter === 'all') {
      return grouped.days;
    }
    return grouped.days.filter((g) => g.day.isoDate === selectedDayFilter);
  }, [activeSection, grouped.days, selectedDayFilter]);

  const showUnscheduledSection =
    activeSection === 'itinerary' &&
    (selectedDayFilter === 'unscheduled' ||
      (selectedDayFilter === 'all' && grouped.unscheduled.length > 0));

  const openAddStopModal = useCallback(
    (dayIsoDate: string | null) => {
      setEditingItem(null);
      setModalInitialDay(dayIsoDate);
      setItemModalVisible(true);
    },
    []
  );

  const openEditStopModal = useCallback((item: ItineraryItem) => {
    setEditingItem(item);
    setModalInitialDay(item.day_date);
    setItemModalVisible(true);
  }, []);

  const handleToggleItem = useCallback(
    (itemId: string) => {
      toggleStopMutation.mutate(itemId);
    },
    [toggleStopMutation]
  );

  const handleQuickAddTemplate = useCallback(
    (dayIsoDate: string, template: QuickStopTemplate) => {
      createStopMutation.mutate({
        title: template.title,
        category: template.category,
        day_date: dayIsoDate,
        start_time: template.startTime,
        location_name: trip?.destination ?? '',
        notes: '',
        estimated_cost: null,
        booking_ref: '',
      });
    },
    [createStopMutation, trip?.destination]
  );

  const handleMoveItemOrder = useCallback(
    (dayItems: readonly ItineraryItem[], itemId: string, direction: 'up' | 'down') => {
      const updates = computeReorderedItems(dayItems, itemId, direction);
      if (updates.length > 0) {
        reorderStopsMutation.mutate(updates);
      }
    },
    [reorderStopsMutation]
  );

  const handleSortDayByTime = useCallback(
    (dayItems: readonly ItineraryItem[]) => {
      const updates = computeTimeSortedOrder(dayItems);
      if (updates.length > 0) {
        reorderStopsMutation.mutate(updates);
      }
    },
    [reorderStopsMutation]
  );

  const handleSaveStop = (values: ItineraryItemFormInput) => {
    if (editingItem) {
      updateStopMutation.mutate(
        { itemId: editingItem.id, values },
        {
          onSuccess: () => {
            setItemModalVisible(false);
            setEditingItem(null);
          },
        }
      );
    } else {
      createStopMutation.mutate(values, {
        onSuccess: () => {
          setItemModalVisible(false);
        },
      });
    }
  };

  const handleDeleteStop = (itemId: string) => {
    const runDelete = () => {
      deleteStopMutation.mutate(itemId, {
        onSuccess: () => {
          setItemModalVisible(false);
          setEditingItem(null);
        },
      });
    };

    if (Platform.OS === 'web') {
      const ok =
        typeof globalThis.confirm === 'function'
          ? globalThis.confirm('Remove this itinerary stop?')
          : true;
      if (ok) {
        runDelete();
      }
      return;
    }

    Alert.alert('Remove stop?', 'This stop will be removed from your itinerary.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: runDelete },
    ]);
  };

  const handleSaveDates = (payload: {
    start_date: string;
    end_date: string;
    shift_items: boolean;
    overflow_strategy: DateOverflowStrategy;
  }) => {
    updateDatesMutation.mutate(payload, {
      onSuccess: () => {
        setDatesModalVisible(false);
        setSelectedDayFilter('all');
      },
    });
  };

  const openAddExpenseModal = useCallback((defaultCategory: ExpenseCategory = 'food') => {
    setEditingExpense(null);
    setExpenseDefaultCategory(defaultCategory);
    setExpenseModalVisible(true);
  }, []);

  const openEditExpenseModal = useCallback((expense: LocalTripExpenseRecord) => {
    setEditingExpense(expense);
    setExpenseDefaultCategory(expense.category);
    setExpenseModalVisible(true);
  }, []);

  const handleSaveExpense = (input: ExpenseFormInput) => {
    if (editingExpense) {
      updateExpenseMutation.mutate(
        { expenseId: editingExpense.id, input },
        {
          onSuccess: () => {
            setExpenseModalVisible(false);
            setEditingExpense(null);
          },
        }
      );
    } else {
      createExpenseMutation.mutate(input, {
        onSuccess: () => {
          setExpenseModalVisible(false);
        },
      });
    }
  };

  const handleDeleteExpense = (expenseId: string) => {
    const runDelete = () => {
      deleteExpenseMutation.mutate(expenseId, {
        onSuccess: () => {
          setExpenseModalVisible(false);
          setEditingExpense(null);
        },
      });
    };

    if (Platform.OS === 'web') {
      const ok =
        typeof globalThis.confirm === 'function'
          ? globalThis.confirm('Remove this expense from your trip budget?')
          : true;
      if (ok) {
        runDelete();
      }
      return;
    }

    Alert.alert('Remove expense?', 'This expense will be removed and balances recalculated.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: runDelete },
    ]);
  };

  const handleSaveBudgetPlan = (plan: {
    overallLimitCents: number;
    alertThresholdPct: number;
    categoryLimits: Partial<Record<ExpenseCategory, number>>;
  }) => {
    saveBudgetPlanMutation.mutate(plan, {
      onSuccess: () => {
        setBudgetModalVisible(false);
      },
    });
  };

  const handleAddParticipant = (values: ParticipantFormValues) => {
    setSquadError(null);
    addParticipantMutation.mutate(values, {
      onError: (err) => {
        setSquadError(err instanceof Error ? err.message : 'Unable to add traveler.');
      },
    });
  };

  const handleRemoveParticipant = (participantId: string) => {
    setSquadError(null);
    removeParticipantMutation.mutate(participantId, {
      onError: (err) => {
        setSquadError(err instanceof Error ? err.message : 'Unable to remove traveler.');
      },
    });
  };

  const handleOpenSettleModal = useCallback((transfer: SuggestedSettlementTransfer | null) => {
    setPendingTransfer(transfer);
    setSettleModalVisible(true);
  }, []);

  const handleSaveSettlement = (input: SettlementFormInput) => {
    recordSettlementMutation.mutate(input, {
      onSuccess: () => {
        setSettleModalVisible(false);
        setPendingTransfer(null);
      },
    });
  };

  const handleDeleteSettlement = useCallback(
    (settlementId: string) => {
      deleteSettlementMutation.mutate(settlementId);
    },
    [deleteSettlementMutation]
  );

  const renderDayCard = useCallback(
    ({ item }: { item: ItineraryDayGroup }) => (
      <ItineraryDayCard
        group={item}
        currency={trip?.currency ?? 'PHP'}
        accentColor={accentColor}
        isToday={item.day.isoDate === todayIso}
        onToggleItem={handleToggleItem}
        onEditItem={openEditStopModal}
        onAddStop={(dayIso) => openAddStopModal(dayIso)}
        onQuickAddTemplate={handleQuickAddTemplate}
        onMoveItemOrder={handleMoveItemOrder}
        onSortDayByTime={handleSortDayByTime}
      />
    ),
    [
      trip?.currency,
      accentColor,
      todayIso,
      handleToggleItem,
      openEditStopModal,
      openAddStopModal,
      handleQuickAddTemplate,
      handleMoveItemOrder,
      handleSortDayByTime,
    ]
  );

  if (tripQuery.isLoading) {
    return (
      <View style={[styles.root, styles.centerFill, { backgroundColor: theme.background }]}>
        <ActivityIndicator size="large" color={theme.primary} />
      </View>
    );
  }

  if (!trip || !timing) {
    return (
      <View style={[styles.root, styles.centerFill, { backgroundColor: theme.background }]}>
        <View
          style={[
            styles.notFoundCard,
            { backgroundColor: theme.surfaceCard, borderColor: theme.border },
          ]}>
          <Ionicons name="compass-outline" size={32} color={theme.textSecondary} />
          <ThemedText style={[styles.notFoundTitle, { color: theme.text }]}>
            Trip not found
          </ThemedText>
          <ThemedText style={[styles.notFoundSub, { color: theme.textSecondary }]}>
            This trip may have been deleted or belongs to another account.
          </ThemedText>
          <Button label="Back to my trips" pill onPress={() => router.replace('/(tabs)')} />
        </View>
      </View>
    );
  }

  const defaultDayForQuickAdd =
    selectedDayFilter !== 'all' && selectedDayFilter !== 'unscheduled'
      ? selectedDayFilter
      : selectedDayFilter === 'unscheduled'
        ? null
        : tripDays[0]?.isoDate ?? null;

  return (
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <SkyBackdrop height={225} showPlane />

      <FlatList
        data={visibleDayGroups}
        keyExtractor={(item) => item.day.isoDate}
        renderItem={renderDayCard}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isSyncing}
            onRefresh={() => {
              void syncTravelDataNow();
            }}
            tintColor={accentColor}
          />
        }
        contentContainerStyle={[
          styles.listContent,
          {
            paddingTop:
              Math.max(
                insets.top,
                Platform.OS === 'android' ? (StatusBar.currentHeight ?? 0) : 0,
                Spacing.three
              ) + Spacing.two,
            paddingBottom: Math.max(insets.bottom, Spacing.three) + Spacing.four,
          },
        ]}
        ListHeaderComponent={
          <View style={styles.headerStack}>
            {/* Top Bar */}
            <View style={styles.topBar}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Back to trips"
                hitSlop={10}
                onPress={() => router.back()}
                style={[
                  styles.iconCircleBtn,
                  { backgroundColor: theme.surfaceCard, borderColor: theme.border },
                ]}>
                <Ionicons name="chevron-back" size={20} color={theme.text} />
              </Pressable>

              <View style={styles.topBarRight}>
                <SyncStatusPill />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Edit trip details"
                  hitSlop={10}
                  onPress={() =>
                    router.push({
                      pathname: '/trips/[tripId]/edit',
                      params: { tripId: trip.id },
                    })
                  }
                  style={[
                    styles.iconCircleBtn,
                    { backgroundColor: theme.surfaceCard, borderColor: theme.border },
                  ]}>
                  <Ionicons name="create-outline" size={18} color={theme.text} />
                </Pressable>
              </View>
            </View>

            <OfflineBanner message="Offline mode active. Check off stops, add plans, or change dates — everything syncs when back online." />

            <ConflictAlertBanner tripId={trip.id} />

            {/* Mayi Trip Command Center Hero Card */}
            <View
              style={[
                styles.heroCard,
                {
                  backgroundColor: theme.surfaceCard,
                  borderColor: theme.border,
                },
              ]}>
              <View style={styles.heroTopRow}>
                <View style={styles.heroBadgeGroup}>
                  <View style={[styles.statusBadge, { backgroundColor: `${accentColor}1C` }]}>
                    <ThemedText style={[styles.statusBadgeText, { color: accentColor }]}>
                      {timing.badgeLabel}
                    </ThemedText>
                  </View>
                  <View style={[styles.metaChip, { backgroundColor: theme.pillMuted }]}>
                    <Ionicons name="people-outline" size={12} color={theme.textSecondary} />
                    <ThemedText style={[styles.metaChipText, { color: theme.textSecondary }]}>
                      {trip.travelers_count}
                    </ThemedText>
                  </View>
                </View>

                <ThemedText style={styles.heroEmoji}>{trip.cover_emoji || '✈️'}</ThemedText>
              </View>

              <View style={styles.heroTitleBlock}>
                <ThemedText style={[styles.heroTitle, { color: theme.text }]}>
                  {trip.title}
                </ThemedText>
                <View style={styles.destRow}>
                  <Ionicons name="location-outline" size={14} color={accentColor} />
                  <ThemedText style={[styles.destText, { color: theme.textSecondary }]}>
                    {[trip.destination, trip.destination_country].filter(Boolean).join(', ')}
                  </ThemedText>
                </View>
              </View>

              {/* Tappable Mayi-style Travel Dates Chip */}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Manage travel dates"
                onPress={() => setDatesModalVisible(true)}
                style={({ pressed }) => [
                  styles.datesBanner,
                  {
                    backgroundColor: isDark ? swatch.cardBgDark : swatch.cardBgLight,
                    borderColor: `${accentColor}40`,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}>
                <View style={styles.datesBannerLeft}>
                  <Ionicons name="calendar-outline" size={16} color={accentColor} />
                  <View style={styles.datesBannerTextCol}>
                    <ThemedText style={[styles.datesBannerTitle, { color: theme.text }]}>
                      {timing.shortRangeLabel}
                    </ThemedText>
                    <ThemedText style={[styles.datesBannerSub, { color: theme.textSecondary }]}>
                      {timing.daysCount} {timing.daysCount === 1 ? 'day' : 'days'} ·{' '}
                      {timing.nightsCount} {timing.nightsCount === 1 ? 'night' : 'nights'} · Tap to
                      adjust dates
                    </ThemedText>
                  </View>
                </View>
                <Ionicons name="chevron-forward" size={16} color={accentColor} />
              </Pressable>

              {/* Progress + Budget stats */}
              <View style={styles.statsBlock}>
                <View style={styles.statsHeaderRow}>
                  <ThemedText style={[styles.statsLabel, { color: theme.textSecondary }]}>
                    {stats.totalStops === 0
                      ? 'Ready to plan your days'
                      : `${stats.completedStops} of ${stats.totalStops} stops completed`}
                  </ThemedText>
                  {budgetOverview.totalSpentCents > 0 ? (
                    <Pressable onPress={() => setActiveSection('expenses')} hitSlop={6}>
                      <ThemedText style={[styles.statsBudget, { color: accentColor }]}>
                        {formatCents(budgetOverview.totalSpentCents, trip.currency)}
                        {budgetOverview.overallLimitCents
                          ? ` / ${formatCents(budgetOverview.overallLimitCents, trip.currency)}`
                          : ' spent'}
                      </ThemedText>
                    </Pressable>
                  ) : stats.totalEstimatedCost > 0 ? (
                    <ThemedText style={[styles.statsBudget, { color: accentColor }]}>
                      {formatCurrencyAmount(stats.totalEstimatedCost, trip.currency)} est.
                    </ThemedText>
                  ) : null}
                </View>
                <View style={[styles.progressTrack, { backgroundColor: theme.pillMuted }]}>
                  <View
                    style={[
                      styles.progressFill,
                      {
                        backgroundColor: accentColor,
                        width: `${Math.round(stats.completionRatio * 100)}%`,
                      },
                    ]}
                  />
                </View>
              </View>

              {trip.notes ? (
                <View style={[styles.notesBox, { backgroundColor: theme.inputBackground }]}>
                  <Ionicons name="document-text-outline" size={14} color={theme.textSecondary} />
                  <ThemedText style={[styles.notesText, { color: theme.textSecondary }]}>
                    {trip.notes}
                  </ThemedText>
                </View>
              ) : null}

              {/* Quick action buttons */}
              <View style={styles.quickActionRow}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() =>
                    activeSection === 'expenses'
                      ? openAddExpenseModal()
                      : openAddStopModal(defaultDayForQuickAdd)
                  }
                  style={({ pressed }) => [
                    styles.quickActionPill,
                    styles.quickActionPrimaryPill,
                    { backgroundColor: accentColor, opacity: pressed ? 0.88 : 1 },
                  ]}>
                  <Ionicons name="add" size={16} color="#FFFFFF" />
                  <ThemedText numberOfLines={1} style={styles.quickActionPrimaryText}>
                    {activeSection === 'expenses' ? 'Expense' : 'Add stop'}
                  </ThemedText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  onPress={() => setMapModalVisible(true)}
                  style={({ pressed }) => [
                    styles.quickActionPill,
                    { backgroundColor: theme.pillMuted, opacity: pressed ? 0.85 : 1 },
                  ]}>
                  <Ionicons name="map-outline" size={14} color={theme.text} />
                  <ThemedText numberOfLines={1} style={[styles.quickActionText, { color: theme.text }]}>
                    Map
                  </ThemedText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  onPress={() => setDatesModalVisible(true)}
                  style={({ pressed }) => [
                    styles.quickActionPill,
                    { backgroundColor: theme.pillMuted, opacity: pressed ? 0.85 : 1 },
                  ]}>
                  <Ionicons name="calendar-outline" size={14} color={theme.text} />
                  <ThemedText numberOfLines={1} style={[styles.quickActionText, { color: theme.text }]}>
                    Dates
                  </ThemedText>
                </Pressable>
              </View>

              {/* Gemini AI Trip Assistant Bar */}
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  openAiWithContext({
                    mode: activeSection === 'expenses' ? 'budget' : 'itinerary',
                    tripId: trip.id,
                  });
                  router.push('/(tabs)/assistant');
                }}
                style={({ pressed }) => [
                  styles.aiTripBar,
                  {
                    backgroundColor: `${accentColor}12`,
                    borderColor: `${accentColor}30`,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}>
                <Ionicons name="sparkles" size={15} color={accentColor} />
                <ThemedText
                  numberOfLines={1}
                  style={[styles.aiTripBarText, { color: theme.text }]}>
                  {activeSection === 'expenses'
                    ? 'Ask Gemini AI to optimize this trip budget'
                    : 'Generate AI day-by-day stops for this trip'}
                </ThemedText>
                <Ionicons name="chevron-forward" size={15} color={accentColor} />
              </Pressable>
            </View>

            {/* Primary Trip Workspace Switcher: Itinerary | Expenses */}
            <View
              style={[
                styles.workspaceTabs,
                { backgroundColor: theme.surfaceCard, borderColor: theme.border },
              ]}>
              <Pressable
                accessibilityRole="tab"
                accessibilityState={{ selected: activeSection === 'itinerary' }}
                onPress={() => setActiveSection('itinerary')}
                style={[
                  styles.workspaceTabBtn,
                  {
                    backgroundColor:
                      activeSection === 'itinerary' ? accentColor : 'transparent',
                  },
                ]}>
                <Ionicons
                  name="calendar-outline"
                  size={15}
                  color={activeSection === 'itinerary' ? '#FFFFFF' : theme.textSecondary}
                />
                <ThemedText
                  numberOfLines={1}
                  style={[
                    styles.workspaceTabText,
                    { color: activeSection === 'itinerary' ? '#FFFFFF' : theme.textSecondary },
                  ]}>
                  Itinerary ({stats.totalStops})
                </ThemedText>
              </Pressable>

              <Pressable
                accessibilityRole="tab"
                accessibilityState={{ selected: activeSection === 'expenses' }}
                onPress={() => setActiveSection('expenses')}
                style={[
                  styles.workspaceTabBtn,
                  {
                    backgroundColor:
                      activeSection === 'expenses' ? accentColor : 'transparent',
                  },
                ]}>
                <Ionicons
                  name="wallet-outline"
                  size={15}
                  color={activeSection === 'expenses' ? '#FFFFFF' : theme.textSecondary}
                />
                <ThemedText
                  numberOfLines={1}
                  style={[
                    styles.workspaceTabText,
                    { color: activeSection === 'expenses' ? '#FFFFFF' : theme.textSecondary },
                  ]}>
                  Expenses
                  {budgetOverview.totalSpentCents > 0
                    ? ` · ${formatCents(budgetOverview.totalSpentCents, trip.currency, { compact: true })}`
                    : ''}
                </ThemedText>
              </Pressable>
            </View>

            {/* Horizontal Day Selector Strip (Itinerary Mode Only) */}
            {activeSection === 'itinerary' ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.dayFilterStrip}>
              <Pressable
                accessibilityRole="tab"
                accessibilityState={{ selected: selectedDayFilter === 'all' }}
                onPress={() => setSelectedDayFilter('all')}
                style={[
                  styles.dayTabPill,
                  {
                    backgroundColor: selectedDayFilter === 'all' ? accentColor : theme.surfaceCard,
                    borderColor: selectedDayFilter === 'all' ? accentColor : theme.border,
                  },
                ]}>
                <ThemedText
                  style={[
                    styles.dayTabTitle,
                    { color: selectedDayFilter === 'all' ? '#FFFFFF' : theme.text },
                  ]}>
                  All days ({tripDays.length})
                </ThemedText>
              </Pressable>

              {grouped.days.map((group) => {
                const active = selectedDayFilter === group.day.isoDate;
                return (
                  <Pressable
                    key={group.day.isoDate}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    onPress={() => setSelectedDayFilter(group.day.isoDate)}
                    style={[
                      styles.dayTabPill,
                      {
                        backgroundColor: active ? accentColor : theme.surfaceCard,
                        borderColor: active ? accentColor : theme.border,
                      },
                    ]}>
                    <ThemedText
                      style={[styles.dayTabTitle, { color: active ? '#FFFFFF' : theme.text }]}>
                      Day {group.day.dayNumber}
                    </ThemedText>
                    <ThemedText
                      style={[
                        styles.dayTabSub,
                        { color: active ? 'rgba(255,255,255,0.86)' : theme.textSecondary },
                      ]}>
                      {group.day.shortLabel}
                      {group.items.length > 0 ? ` · ${group.items.length}` : ''}
                    </ThemedText>
                  </Pressable>
                );
              })}

              <Pressable
                accessibilityRole="tab"
                accessibilityState={{ selected: selectedDayFilter === 'unscheduled' }}
                onPress={() => setSelectedDayFilter('unscheduled')}
                style={[
                  styles.dayTabPill,
                  {
                    backgroundColor:
                      selectedDayFilter === 'unscheduled' ? accentColor : theme.surfaceCard,
                    borderColor:
                      selectedDayFilter === 'unscheduled' ? accentColor : theme.border,
                  },
                ]}>
                <ThemedText
                  style={[
                    styles.dayTabTitle,
                    { color: selectedDayFilter === 'unscheduled' ? '#FFFFFF' : theme.text },
                  ]}>
                  Ideas ({grouped.unscheduled.length})
                </ThemedText>
              </Pressable>
            </ScrollView>
            ) : (
              <TripExpensesPanel
                trip={trip}
                tripDaysCount={Math.max(tripDays.length, 1)}
                accentColor={accentColor}
                budgets={budgets}
                participants={participants}
                expenses={expenses}
                settlements={settlements}
                onAddExpense={openAddExpenseModal}
                onEditExpense={openEditExpenseModal}
                onOpenBudgetSetup={() => setBudgetModalVisible(true)}
                onOpenSquadManager={() => {
                  setSquadError(null);
                  setSquadModalVisible(true);
                }}
                onSettleTransfer={handleOpenSettleModal}
                onDeleteSettlement={handleDeleteSettlement}
              />
            )}
          </View>
        }
        ListFooterComponent={
          showUnscheduledSection ? (
            <View
              style={[
                styles.unscheduledCard,
                {
                  backgroundColor: theme.surfaceCard,
                  borderColor: theme.border,
                },
              ]}>
              <View style={styles.unscheduledHeader}>
                <View style={styles.unscheduledTitleRow}>
                  <Ionicons name="bulb-outline" size={18} color={accentColor} />
                  <ThemedText style={[styles.unscheduledTitle, { color: theme.text }]}>
                    Unscheduled ideas
                  </ThemedText>
                </View>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => openAddStopModal(null)}
                  style={[styles.smallAddPill, { backgroundColor: `${accentColor}16` }]}>
                  <Ionicons name="add" size={14} color={accentColor} />
                  <ThemedText style={[styles.smallAddText, { color: accentColor }]}>
                    Add idea
                  </ThemedText>
                </Pressable>
              </View>

              {grouped.unscheduled.length === 0 ? (
                <ThemedText style={[styles.emptyIdeasText, { color: theme.textSecondary }]}>
                  Save restaurants, cafes, or backup activities here before assigning them to a day.
                </ThemedText>
              ) : (
                <View style={styles.unscheduledList}>
                  {grouped.unscheduled.map((item) => (
                    <View
                      key={item.id}
                      style={[
                        styles.ideaRow,
                        { backgroundColor: theme.inputBackground, borderColor: theme.border },
                      ]}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => openEditStopModal(item)}
                        style={styles.ideaMain}>
                        <ThemedText style={[styles.ideaTitle, { color: theme.text }]}>
                          {item.title}
                        </ThemedText>
                        {item.location_name ? (
                          <ThemedText style={[styles.ideaSub, { color: theme.textSecondary }]}>
                            {item.location_name}
                          </ThemedText>
                        ) : null}
                      </Pressable>

                      {tripDays[0] && (
                        <Pressable
                          accessibilityRole="button"
                          onPress={() =>
                            moveStopDayMutation.mutate({
                              itemId: item.id,
                              targetDayDate: tripDays[0].isoDate,
                            })
                          }
                          style={[styles.assignBtn, { backgroundColor: `${accentColor}18` }]}>
                          <ThemedText style={[styles.assignBtnText, { color: accentColor }]}>
                            → Day 1
                          </ThemedText>
                        </Pressable>
                      )}
                    </View>
                  ))}
                </View>
              )}
            </View>
          ) : undefined
        }
      />

      {/* Add/Edit Stop Modal */}
      <ItineraryItemModal
        visible={itemModalVisible}
        tripDays={tripDays}
        currency={trip.currency}
        accentColor={accentColor}
        initialDayDate={modalInitialDay}
        editingItem={editingItem}
        isSaving={createStopMutation.isPending || updateStopMutation.isPending}
        isDeleting={deleteStopMutation.isPending}
        onClose={() => {
          setItemModalVisible(false);
          setEditingItem(null);
        }}
        onSave={handleSaveStop}
        onDelete={handleDeleteStop}
      />

      {/* Travel Dates Manager Modal */}
      <TravelDatesModal
        visible={datesModalVisible}
        trip={trip}
        items={items}
        accentColor={accentColor}
        isSaving={updateDatesMutation.isPending}
        onClose={() => setDatesModalVisible(false)}
        onSave={handleSaveDates}
      />

      {/* Interactive Trip Route Map Modal */}
      <TripMapModal
        visible={mapModalVisible}
        trip={trip}
        items={items}
        onClose={() => setMapModalVisible(false)}
      />

      {/* Sprint 6: Add / Edit Travel Expense Modal */}
      <ExpenseFormModal
        visible={expenseModalVisible}
        tripCurrency={trip.currency}
        tripDays={tripDays}
        participants={participants}
        accentColor={accentColor}
        editingExpense={editingExpense}
        defaultCategory={expenseDefaultCategory}
        isSaving={createExpenseMutation.isPending || updateExpenseMutation.isPending}
        isDeleting={deleteExpenseMutation.isPending}
        onClose={() => {
          setExpenseModalVisible(false);
          setEditingExpense(null);
        }}
        onSave={handleSaveExpense}
        onDelete={handleDeleteExpense}
        onOpenSquadManager={() => {
          setSquadError(null);
          setSquadModalVisible(true);
        }}
      />

      {/* Sprint 6: Trip Budget & Category Caps Modal */}
      <BudgetSetupModal
        visible={budgetModalVisible}
        currency={trip.currency}
        accentColor={accentColor}
        existingBudgets={budgets}
        isSaving={saveBudgetPlanMutation.isPending}
        onClose={() => setBudgetModalVisible(false)}
        onSave={handleSaveBudgetPlan}
      />

      {/* Sprint 6: Travel Squad Roster Modal */}
      <SquadManagerModal
        visible={squadModalVisible}
        participants={participants}
        accentColor={accentColor}
        isSaving={addParticipantMutation.isPending || removeParticipantMutation.isPending}
        errorMessage={squadError}
        onClose={() => setSquadModalVisible(false)}
        onAdd={handleAddParticipant}
        onRemove={handleRemoveParticipant}
      />

      {/* Sprint 6: 1-Tap Settlement Modal */}
      <SettleUpModal
        visible={settleModalVisible}
        currency={trip.currency}
        accentColor={accentColor}
        participants={participants}
        initialTransfer={pendingTransfer}
        isSaving={recordSettlementMutation.isPending}
        onClose={() => {
          setSettleModalVisible(false);
          setPendingTransfer(null);
        }}
        onSave={handleSaveSettlement}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  centerFill: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.four,
  },
  notFoundCard: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 22,
    borderWidth: 1,
    padding: Spacing.four,
    alignItems: 'center',
    gap: Spacing.three,
  },
  notFoundTitle: {
    fontSize: 18,
    fontWeight: '800',
  },
  notFoundSub: {
    fontSize: 14,
    textAlign: 'center',
  },
  listContent: {
    paddingHorizontal: Spacing.three,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  headerStack: {
    gap: Spacing.three,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  topBarRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  iconCircleBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroCard: {
    borderRadius: 24,
    borderWidth: 1,
    padding: Spacing.three,
    gap: Spacing.three,
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOpacity: 0.08,
        shadowRadius: 14,
        shadowOffset: { width: 0, height: 6 },
      },
      android: {
        elevation: 3,
      },
      default: {},
    }),
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroBadgeGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  statusBadgeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
  },
  metaChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  heroEmoji: {
    fontSize: 28,
    lineHeight: 32,
  },
  heroTitleBlock: {
    gap: 3,
  },
  heroTitle: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  destRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  destText: {
    fontSize: 14,
    fontWeight: '600',
  },
  datesBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: Spacing.three,
    paddingVertical: 11,
  },
  datesBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  datesBannerTextCol: {
    flex: 1,
    minWidth: 0,
  },
  datesBannerTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  datesBannerSub: {
    fontSize: 12,
  },
  statsBlock: {
    gap: 6,
  },
  statsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  statsLabel: {
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 1,
  },
  statsBudget: {
    fontSize: 12,
    fontWeight: '800',
    flexShrink: 0,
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
  notesBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderRadius: 12,
    padding: 10,
  },
  notesText: {
    fontSize: 13,
    lineHeight: 18,
    flex: 1,
  },
  quickActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  quickActionPill: {
    flex: 1,
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 999,
  },
  quickActionPrimaryPill: {
    flex: 1.35,
    paddingHorizontal: 14,
  },
  quickActionPrimaryText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  quickActionText: {
    fontSize: 13,
    fontWeight: '700',
  },
  aiTripBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  aiTripBarText: {
    flex: 1,
    minWidth: 0,
    fontSize: 12,
    fontWeight: '700',
  },
  workspaceTabs: {
    flexDirection: 'row',
    borderRadius: 18,
    borderWidth: 1,
    padding: 4,
    gap: 4,
  },
  workspaceTabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 14,
  },
  workspaceTabText: {
    fontSize: 13,
    fontWeight: '800',
  },
  dayFilterStrip: {
    gap: 8,
    paddingVertical: 2,
  },
  dayTabPill: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 74,
  },
  dayTabTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  dayTabSub: {
    fontSize: 11,
    fontWeight: '500',
  },
  unscheduledCard: {
    borderRadius: 22,
    borderWidth: 1,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  unscheduledHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  unscheduledTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  unscheduledTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  smallAddPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  smallAddText: {
    fontSize: 12,
    fontWeight: '700',
  },
  emptyIdeasText: {
    fontSize: 13,
    lineHeight: 18,
  },
  unscheduledList: {
    gap: 8,
  },
  ideaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    padding: 11,
    borderRadius: 14,
    borderWidth: 1,
  },
  ideaMain: {
    flex: 1,
    gap: 2,
  },
  ideaTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  ideaSub: {
    fontSize: 12,
  },
  assignBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  assignBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
});
