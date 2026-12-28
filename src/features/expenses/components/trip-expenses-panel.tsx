import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import type {
  LocalExpenseSettlementRecord,
  LocalTripBudgetRecord,
  LocalTripExpenseRecord,
  LocalTripParticipantRecord,
} from '@/database/local-store';
import {
  EXPENSE_CATEGORIES,
  getExpenseCategoryMeta,
  getPaymentMethodMeta,
} from '@/features/expenses/constants';
import {
  computeCategoryBudgetBreakdown,
  computeGroupBalances,
  describeExpenseSplit,
  formatCents,
  formatShareableExpenseSummary,
  formatSignedCents,
  groupExpensesByDate,
  simplifyGroupDebts,
  type BudgetHealthStatus,
  type SuggestedSettlementTransfer,
} from '@/features/expenses/expense-utils';
import { formatShortDate } from '@/features/trips/date-utils';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';
import { useAiStore } from '@/stores/ai-store';
import type { ExpenseCategory, Trip } from '@/types/database';

type ExpenseSubTab = 'ledger' | 'categories' | 'balances';

export interface TripExpensesPanelProps {
  trip: Trip;
  tripDaysCount: number;
  accentColor: string;
  budgets: readonly LocalTripBudgetRecord[];
  participants: readonly LocalTripParticipantRecord[];
  expenses: readonly LocalTripExpenseRecord[];
  settlements: readonly LocalExpenseSettlementRecord[];
  onAddExpense: (defaultCategory?: ExpenseCategory) => void;
  onEditExpense: (expense: LocalTripExpenseRecord) => void;
  onOpenBudgetSetup: () => void;
  onOpenSquadManager: () => void;
  onSettleTransfer: (transfer: SuggestedSettlementTransfer | null) => void;
  onDeleteSettlement: (settlementId: string) => void;
}

function getHealthBarColor(
  status: BudgetHealthStatus,
  accentColor: string,
  errorColor: string,
  warningColor: string
): string {
  if (status === 'over') return errorColor;
  if (status === 'warning') return warningColor;
  return accentColor;
}

export function TripExpensesPanel({
  trip,
  tripDaysCount,
  accentColor,
  budgets,
  participants,
  expenses,
  settlements,
  onAddExpense,
  onEditExpense,
  onOpenBudgetSetup,
  onOpenSquadManager,
  onSettleTransfer,
  onDeleteSettlement,
}: TripExpensesPanelProps) {
  const theme = useTheme();
  const scheme = useColorScheme();
  const isDark = scheme === 'dark';
  const openAiWithContext = useAiStore((state) => state.openAiWithContext);

  const [subTab, setSubTab] = useState<ExpenseSubTab>('ledger');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<ExpenseCategory | 'all'>('all');

  const participantById = useMemo(() => {
    const map = new Map<string, LocalTripParticipantRecord>();
    for (const p of participants) {
      map.set(p.id, p);
    }
    return map;
  }, [participants]);

  const overview = useMemo(
    () =>
      computeCategoryBudgetBreakdown(expenses, budgets, {
        tripDaysCount,
        travelersCount: Math.max(participants.length, trip.travelers_count, 1),
      }),
    [expenses, budgets, tripDaysCount, participants.length, trip.travelers_count]
  );

  const balances = useMemo(
    () => computeGroupBalances(participants, expenses, settlements),
    [participants, expenses, settlements]
  );

  const suggestedTransfers = useMemo(() => simplifyGroupDebts(balances), [balances]);

  const filteredExpenses = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return expenses.filter((expense) => {
      if (categoryFilter !== 'all' && expense.category !== categoryFilter) {
        return false;
      }
      if (!needle) {
        return true;
      }
      const payerName = participantById.get(expense.paid_by_participant_id)?.display_name ?? '';
      return (
        expense.title.toLowerCase().includes(needle) ||
        (expense.notes ?? '').toLowerCase().includes(needle) ||
        payerName.toLowerCase().includes(needle)
      );
    });
  }, [expenses, categoryFilter, searchQuery, participantById]);

  const groupedExpenses = useMemo(
    () => groupExpensesByDate(filteredExpenses),
    [filteredExpenses]
  );

  const spentCategories = useMemo(
    () => overview.categories.filter((c) => c.spentCents > 0),
    [overview.categories]
  );

  const handleShareSummary = async () => {
    const message = formatShareableExpenseSummary({
      tripTitle: trip.title,
      currency: trip.currency,
      overview,
      balances,
      transfers: suggestedTransfers,
    });

    try {
      await Share.share({
        title: `${trip.title} Budget Summary`,
        message,
      });
    } catch {
      // Ignore user cancellation
    }
  };

  const confirmUndoSettlement = (settlementId: string) => {
    if (Platform.OS === 'web') {
      const ok =
        typeof globalThis.confirm === 'function'
          ? globalThis.confirm('Remove this recorded settlement?')
          : true;
      if (ok) {
        onDeleteSettlement(settlementId);
      }
      return;
    }

    Alert.alert('Remove settlement?', 'Balances will recalculate automatically.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => onDeleteSettlement(settlementId),
      },
    ]);
  };

  const overallBarColor = getHealthBarColor(
    overview.status,
    accentColor,
    theme.error,
    theme.warning
  );

  return (
    <View style={styles.container}>
      {/* Mayi Budget Command Card */}
      <View
        style={[
          styles.overviewCard,
          { backgroundColor: theme.surfaceCard, borderColor: theme.border },
        ]}>
        <View style={styles.overviewTopRow}>
          <View style={styles.overviewHeadlineCol}>
            <ThemedText style={[styles.eyebrow, { color: theme.textSecondary }]}>
              Total trip spend
            </ThemedText>
            <ThemedText style={[styles.totalSpentValue, { color: theme.text }]}>
              {formatCents(overview.totalSpentCents, trip.currency)}
            </ThemedText>
            <ThemedText style={[styles.totalSpentSub, { color: theme.textSecondary }]}>
              {overview.overallLimitCents
                ? overview.remainingCents !== null && overview.remainingCents < 0
                  ? `Over ${formatCents(overview.overallLimitCents, trip.currency)} cap by ${formatCents(Math.abs(overview.remainingCents), trip.currency)}`
                  : `${formatCents(overview.remainingCents ?? 0, trip.currency)} left of ${formatCents(overview.overallLimitCents, trip.currency)}`
                : `${overview.expenseCount} ${overview.expenseCount === 1 ? 'expense' : 'expenses'} · Set a trip budget cap`}
            </ThemedText>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Share expense summary"
            onPress={() => {
              void handleShareSummary();
            }}
            style={[
              styles.iconPillBtn,
              { backgroundColor: theme.inputBackground, borderColor: theme.border },
            ]}>
            <Ionicons name="share-outline" size={16} color={theme.text} />
          </Pressable>
        </View>

        {/* Budget Progress Bar (or Stacked Category Distribution Bar) */}
        {overview.overallLimitCents ? (
          <View style={styles.progressSection}>
            <View style={[styles.progressTrack, { backgroundColor: theme.pillMuted }]}>
              <View
                style={[
                  styles.progressFill,
                  {
                    backgroundColor: overallBarColor,
                    width: `${Math.min(100, Math.round(overview.utilizationRatio * 100))}%`,
                  },
                ]}
              />
            </View>
            <View style={styles.progressMetaRow}>
              <ThemedText style={[styles.progressPctText, { color: overallBarColor }]}>
                {Math.round(overview.utilizationRatio * 100)}% used
              </ThemedText>
              <ThemedText style={[styles.progressPctText, { color: theme.textSecondary }]}>
                {overview.status === 'over'
                  ? 'Over budget'
                  : overview.status === 'warning'
                    ? 'Approaching cap'
                    : 'On track'}
              </ThemedText>
            </View>
          </View>
        ) : null}

        {/* Stacked Category Distribution Strip */}
        {spentCategories.length > 0 && (
          <View style={styles.stackedSection}>
            <View style={[styles.stackedTrack, { backgroundColor: theme.pillMuted }]}>
              {spentCategories.map((cat) => {
                const meta = getExpenseCategoryMeta(cat.category);
                const flexWeight = Math.max(cat.spentCents, 1);
                return (
                  <View
                    key={cat.category}
                    style={{
                      flex: flexWeight,
                      height: '100%',
                      backgroundColor: isDark ? meta.accentDark : meta.accentLight,
                    }}
                  />
                );
              })}
            </View>
            <View style={styles.legendRow}>
              {spentCategories.slice(0, 4).map((cat) => {
                const meta = getExpenseCategoryMeta(cat.category);
                return (
                  <View key={cat.category} style={styles.legendItem}>
                    <View
                      style={[
                        styles.legendDot,
                        { backgroundColor: isDark ? meta.accentDark : meta.accentLight },
                      ]}
                    />
                    <ThemedText style={[styles.legendText, { color: theme.textSecondary }]}>
                      {cat.shortLabel} {Math.round(cat.shareOfTotalSpend * 100)}%
                    </ThemedText>
                  </View>
                );
              })}
            </View>
          </View>
        )}

        {/* Daily & Per-Person Stat Chips */}
        <View style={styles.metricsRow}>
          <View style={[styles.metricBox, { backgroundColor: theme.inputBackground }]}>
            <ThemedText numberOfLines={1} style={[styles.metricLabel, { color: theme.textSecondary }]}>
              Daily avg
            </ThemedText>
            <ThemedText
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              style={[styles.metricValue, { color: theme.text }]}>
              {formatCents(overview.dailyAverageCents, trip.currency)}
            </ThemedText>
          </View>

          <View style={[styles.metricBox, { backgroundColor: theme.inputBackground }]}>
            <ThemedText numberOfLines={1} style={[styles.metricLabel, { color: theme.textSecondary }]}>
              Per traveler
            </ThemedText>
            <ThemedText
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              style={[styles.metricValue, { color: theme.text }]}>
              {formatCents(overview.perPersonAverageCents, trip.currency)}
            </ThemedText>
          </View>

          <View style={[styles.metricBox, { backgroundColor: theme.inputBackground }]}>
            <ThemedText numberOfLines={1} style={[styles.metricLabel, { color: theme.textSecondary }]}>
              To settle
            </ThemedText>
            <ThemedText
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              style={[
                styles.metricValue,
                { color: suggestedTransfers.length > 0 ? accentColor : theme.success },
              ]}>
              {suggestedTransfers.length === 0
                ? 'All clear'
                : `${suggestedTransfers.length} ${suggestedTransfers.length === 1 ? 'transfer' : 'transfers'}`}
            </ThemedText>
          </View>
        </View>

        {/* Quick Actions */}
        <View style={styles.actionsStack}>
          <Pressable
            accessibilityRole="button"
            onPress={() => onAddExpense()}
            style={({ pressed }) => [
              styles.primaryActionBtn,
              { backgroundColor: accentColor, opacity: pressed ? 0.88 : 1 },
            ]}>
            <Ionicons name="add" size={17} color="#FFFFFF" />
            <ThemedText numberOfLines={1} style={styles.actionPrimaryText}>
              Add expense
            </ThemedText>
          </Pressable>

          <View style={styles.actionsRow}>
            <Pressable
              accessibilityRole="button"
              onPress={onOpenBudgetSetup}
              style={({ pressed }) => [
                styles.actionPill,
                { backgroundColor: theme.pillMuted, opacity: pressed ? 0.85 : 1 },
              ]}>
              <Ionicons name="pie-chart-outline" size={14} color={theme.text} />
              <ThemedText
                numberOfLines={1}
                style={[styles.actionSecondaryText, { color: theme.text }]}>
                Budgets
              </ThemedText>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={onOpenSquadManager}
              style={({ pressed }) => [
                styles.actionPill,
                { backgroundColor: theme.pillMuted, opacity: pressed ? 0.85 : 1 },
              ]}>
              <Ionicons name="people-outline" size={14} color={theme.text} />
              <ThemedText
                numberOfLines={1}
                style={[styles.actionSecondaryText, { color: theme.text }]}>
                Squad ({participants.length})
              </ThemedText>
            </Pressable>
          </View>

          <Pressable
            accessibilityRole="button"
            onPress={() => {
              openAiWithContext({
                mode: 'budget',
                tripId: trip.id,
              });
              router.push('/(tabs)/assistant');
            }}
            style={({ pressed }) => [
              styles.aiCoachBtn,
              {
                backgroundColor: `${accentColor}12`,
                borderColor: `${accentColor}30`,
                opacity: pressed ? 0.85 : 1,
              },
            ]}>
            <Ionicons name="sparkles" size={14} color={accentColor} />
            <ThemedText
              numberOfLines={1}
              style={[styles.aiCoachBtnText, { color: accentColor }]}>
              AI Budget Coach & Smart Caps
            </ThemedText>
            <Ionicons name="chevron-forward" size={14} color={accentColor} />
          </Pressable>
        </View>
      </View>

      {/* Sub-Tabs Switcher */}
      <View
        style={[
          styles.subTabBar,
          { backgroundColor: theme.surfaceCard, borderColor: theme.border },
        ]}>
        {(
          [
            { id: 'ledger', label: `Expenses (${expenses.length})` },
            { id: 'categories', label: 'Categories' },
            {
              id: 'balances',
              label:
                suggestedTransfers.length > 0
                  ? `Balances (${suggestedTransfers.length})`
                  : 'Balances',
            },
          ] as const
        ).map((tab) => {
          const active = subTab === tab.id;
          return (
            <Pressable
              key={tab.id}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setSubTab(tab.id)}
              style={[
                styles.subTabBtn,
                { backgroundColor: active ? accentColor : 'transparent' },
              ]}>
              <ThemedText
                numberOfLines={1}
                style={[styles.subTabText, { color: active ? '#FFFFFF' : theme.textSecondary }]}>
                {tab.label}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>

      {/* SUB-TAB 1: EXPENSE LEDGER */}
      {subTab === 'ledger' && (
        <View style={styles.sectionStack}>
          {/* Search + Category Filter */}
          <View style={styles.filterBlock}>
            <View
              style={[
                styles.searchWrap,
                { backgroundColor: theme.surfaceCard, borderColor: theme.border },
              ]}>
              <Ionicons name="search-outline" size={16} color={theme.textSecondary} />
              <TextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search expenses, payer, or notes..."
                placeholderTextColor={theme.textSecondary}
                style={[styles.searchInput, { color: theme.text }]}
              />
              {searchQuery.length > 0 && (
                <Pressable onPress={() => setSearchQuery('')} hitSlop={8}>
                  <Ionicons name="close-circle" size={16} color={theme.textSecondary} />
                </Pressable>
              )}
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterChipsRow}>
              <Pressable
                onPress={() => setCategoryFilter('all')}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: categoryFilter === 'all' ? accentColor : theme.surfaceCard,
                    borderColor: categoryFilter === 'all' ? accentColor : theme.border,
                  },
                ]}>
                <ThemedText
                  style={[
                    styles.filterChipText,
                    { color: categoryFilter === 'all' ? '#FFFFFF' : theme.text },
                  ]}>
                  All
                </ThemedText>
              </Pressable>
              {EXPENSE_CATEGORIES.map((cat) => {
                const active = categoryFilter === cat.id;
                return (
                  <Pressable
                    key={cat.id}
                    onPress={() => setCategoryFilter(active ? 'all' : cat.id)}
                    style={[
                      styles.filterChip,
                      {
                        backgroundColor: active ? accentColor : theme.surfaceCard,
                        borderColor: active ? accentColor : theme.border,
                      },
                    ]}>
                    <ThemedText style={styles.filterChipEmoji}>{cat.emoji}</ThemedText>
                    <ThemedText
                      style={[
                        styles.filterChipText,
                        { color: active ? '#FFFFFF' : theme.text },
                      ]}>
                      {cat.shortLabel}
                    </ThemedText>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          {groupedExpenses.length === 0 ? (
            <View
              style={[
                styles.emptyCard,
                { backgroundColor: theme.surfaceCard, borderColor: theme.border },
              ]}>
              <ThemedText style={styles.emptyEmoji}>💸</ThemedText>
              <ThemedText style={[styles.emptyTitle, { color: theme.text }]}>
                {expenses.length === 0 ? 'No expenses tracked yet' : 'No matching expenses'}
              </ThemedText>
              <ThemedText style={[styles.emptySub, { color: theme.textSecondary }]}>
                {expenses.length === 0
                  ? 'Log meals, hotels, boat tours, or pasalubong — split effortlessly with your squad even without internet.'
                  : 'Try clearing your search or choosing a different category.'}
              </ThemedText>
              <Pressable
                onPress={() =>
                  expenses.length === 0
                    ? onAddExpense()
                    : (setSearchQuery(''), setCategoryFilter('all'))
                }
                style={[styles.emptyCta, { backgroundColor: accentColor }]}>
                <ThemedText style={styles.emptyCtaText}>
                  {expenses.length === 0 ? '+ Log first expense' : 'Reset filters'}
                </ThemedText>
              </Pressable>
            </View>
          ) : (
            groupedExpenses.map((group) => (
              <View
                key={group.dateIso}
                style={[
                  styles.dateGroupCard,
                  { backgroundColor: theme.surfaceCard, borderColor: theme.border },
                ]}>
                <View style={styles.dateGroupHeader}>
                  <ThemedText style={[styles.dateGroupLabel, { color: theme.text }]}>
                    {formatShortDate(group.dateIso)}
                  </ThemedText>
                  <ThemedText style={[styles.dateGroupTotal, { color: accentColor }]}>
                    {formatCents(group.totalCents, trip.currency)}
                  </ThemedText>
                </View>

                <View style={styles.expenseRowsList}>
                  {group.expenses.map((expense) => {
                    const localExpense = expense as LocalTripExpenseRecord;
                    const catMeta = getExpenseCategoryMeta(expense.category);
                    const methodMeta = getPaymentMethodMeta(expense.payment_method);
                    const payer = participantById.get(expense.paid_by_participant_id);
                    const catAccent = isDark ? catMeta.accentDark : catMeta.accentLight;
                    const catBg = isDark ? catMeta.pillBgDark : catMeta.pillBgLight;
                    const showFx =
                      expense.currency.toUpperCase() !== trip.currency.toUpperCase();

                    return (
                      <Pressable
                        key={expense.id}
                        accessibilityRole="button"
                        onPress={() => onEditExpense(localExpense)}
                        style={({ pressed }) => [
                          styles.expenseRow,
                          {
                            backgroundColor: theme.inputBackground,
                            borderColor: theme.border,
                            opacity: pressed ? 0.86 : 1,
                          },
                        ]}>
                        <View style={[styles.expenseIconBox, { backgroundColor: catBg }]}>
                          <Ionicons name={catMeta.icon} size={18} color={catAccent} />
                        </View>

                        <View style={styles.expenseMainCol}>
                          <View style={styles.expenseTitleLine}>
                            <ThemedText
                              numberOfLines={1}
                              style={[styles.expenseTitle, { color: theme.text }]}>
                              {expense.title}
                            </ThemedText>
                            {localExpense.sync_status === 'pending' && (
                              <Ionicons
                                name="cloud-upload-outline"
                                size={12}
                                color={theme.warning}
                              />
                            )}
                          </View>

                          <View style={styles.expenseMetaLine}>
                            <ThemedText
                              numberOfLines={1}
                              style={[styles.expenseMetaText, { color: theme.textSecondary }]}>
                              Paid by {payer?.display_name ?? 'Traveler'} · {methodMeta.shortLabel}
                            </ThemedText>
                            <View
                              style={[styles.splitTag, { backgroundColor: `${accentColor}16` }]}>
                              <ThemedText style={[styles.splitTagText, { color: accentColor }]}>
                                {describeExpenseSplit(expense)}
                              </ThemedText>
                            </View>
                          </View>
                        </View>

                        <View style={styles.expenseAmtCol}>
                          <ThemedText style={[styles.expenseAmount, { color: theme.text }]}>
                            {formatCents(expense.converted_amount_cents, trip.currency)}
                          </ThemedText>
                          {showFx && (
                            <ThemedText
                              style={[styles.expenseFxSub, { color: theme.textSecondary }]}>
                              {formatCents(expense.amount_cents, expense.currency)}
                            </ThemedText>
                          )}
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ))
          )}
        </View>
      )}

      {/* SUB-TAB 2: BUDGET CATEGORIES */}
      {subTab === 'categories' && (
        <View style={styles.sectionStack}>
          <View
            style={[
              styles.cardBox,
              { backgroundColor: theme.surfaceCard, borderColor: theme.border },
            ]}>
            <View style={styles.cardHeaderRow}>
              <View style={styles.cardHeaderTextCol}>
                <ThemedText style={[styles.cardTitle, { color: theme.text }]}>
                  Budget categories
                </ThemedText>
                <ThemedText style={[styles.cardSub, { color: theme.textSecondary }]}>
                  Tap any category to log an expense or adjust limits
                </ThemedText>
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={onOpenBudgetSetup}
                style={({ pressed }) => [
                  styles.smallBtn,
                  { backgroundColor: `${accentColor}18`, opacity: pressed ? 0.8 : 1 },
                ]}>
                <ThemedText numberOfLines={1} style={[styles.smallBtnText, { color: accentColor }]}>
                  Edit caps
                </ThemedText>
              </Pressable>
            </View>

            <View style={styles.categoryList}>
              {overview.categories.map((row) => {
                const meta = getExpenseCategoryMeta(row.category);
                const catAccent = isDark ? meta.accentDark : meta.accentLight;
                const catBg = isDark ? meta.pillBgDark : meta.pillBgLight;
                const barColor = getHealthBarColor(
                  row.status,
                  catAccent,
                  theme.error,
                  theme.warning
                );
                const barWidthPct = row.limitCents
                  ? Math.min(100, Math.round(row.utilizationRatio * 100))
                  : Math.min(100, Math.round(row.shareOfTotalSpend * 100));

                return (
                  <Pressable
                    key={row.category}
                    accessibilityRole="button"
                    onPress={() => onAddExpense(row.category)}
                    style={({ pressed }) => [
                      styles.categoryCard,
                      {
                        backgroundColor: theme.inputBackground,
                        borderColor:
                          row.status === 'over' ? `${theme.error}55` : theme.border,
                        opacity: pressed ? 0.88 : 1,
                      },
                    ]}>
                    <View style={styles.categoryTopRow}>
                      <View style={styles.categoryLeft}>
                        <View style={[styles.catBadgeIcon, { backgroundColor: catBg }]}>
                          <Ionicons name={meta.icon} size={17} color={catAccent} />
                        </View>
                        <View style={styles.categoryTextCol}>
                          <ThemedText
                            numberOfLines={1}
                            style={[styles.categoryName, { color: theme.text }]}>
                            {row.label}
                          </ThemedText>
                          <ThemedText
                            numberOfLines={1}
                            style={[styles.categoryMeta, { color: theme.textSecondary }]}>
                            {row.expenseCount}{' '}
                            {row.expenseCount === 1 ? 'entry' : 'entries'}
                            {row.limitCents
                              ? ` · Cap ${formatCents(row.limitCents, trip.currency)}`
                              : overview.totalSpentCents > 0
                                ? ` · ${Math.round(row.shareOfTotalSpend * 100)}% of spend`
                                : ' · No cap set'}
                          </ThemedText>
                        </View>
                      </View>

                      <View style={styles.categoryRight}>
                        <ThemedText style={[styles.categorySpent, { color: theme.text }]}>
                          {formatCents(row.spentCents, trip.currency)}
                        </ThemedText>
                        {row.remainingCents !== null && (
                          <ThemedText
                            style={[
                              styles.categoryStatusText,
                              {
                                color:
                                  row.status === 'over'
                                    ? theme.error
                                    : row.status === 'warning'
                                      ? theme.warning
                                      : theme.success,
                              },
                            ]}>
                            {row.remainingCents < 0
                              ? `Over ${formatCents(Math.abs(row.remainingCents), trip.currency)}`
                              : `${formatCents(row.remainingCents, trip.currency)} left`}
                          </ThemedText>
                        )}
                      </View>
                    </View>

                    <View style={[styles.miniBarTrack, { backgroundColor: theme.pillMuted }]}>
                      <View
                        style={[
                          styles.miniBarFill,
                          { backgroundColor: barColor, width: `${barWidthPct}%` },
                        ]}
                      />
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>
      )}

      {/* SUB-TAB 3: GROUP BALANCES & SETTLEMENTS */}
      {subTab === 'balances' && (
        <View style={styles.sectionStack}>
          {/* Suggested Minimum-Transactions Settlements */}
          <View
            style={[
              styles.cardBox,
              { backgroundColor: theme.surfaceCard, borderColor: theme.border },
            ]}>
            <View style={styles.cardHeaderRow}>
              <View style={styles.cardHeaderTextCol}>
                <ThemedText style={[styles.cardTitle, { color: theme.text }]}>
                  Smart settlement plan
                </ThemedText>
                <ThemedText style={[styles.cardSub, { color: theme.textSecondary }]}>
                  Simplified to the fewest transfers possible
                </ThemedText>
              </View>
              {participants.length > 1 && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => onSettleTransfer(null)}
                  style={({ pressed }) => [
                    styles.smallBtn,
                    { backgroundColor: `${accentColor}18`, opacity: pressed ? 0.8 : 1 },
                  ]}>
                  <ThemedText numberOfLines={1} style={[styles.smallBtnText, { color: accentColor }]}>
                    + Custom
                  </ThemedText>
                </Pressable>
              )}
            </View>

            {participants.length <= 1 ? (
              <View style={[styles.infoBanner, { backgroundColor: theme.inputBackground }]}>
                <Ionicons name="people-outline" size={18} color={accentColor} />
                <View style={{ flex: 1, gap: 3 }}>
                  <ThemedText style={[styles.infoTitle, { color: theme.text }]}>
                    Traveling with friends or family?
                  </ThemedText>
                  <ThemedText style={[styles.infoSub, { color: theme.textSecondary }]}>
                    Add your travel squad to split bills evenly, by exact amount, percentage, or
                    shares.
                  </ThemedText>
                </View>
                <Pressable
                  onPress={onOpenSquadManager}
                  style={[styles.smallBtn, { backgroundColor: accentColor }]}>
                  <ThemedText style={styles.smallBtnWhiteText}>Add squad</ThemedText>
                </Pressable>
              </View>
            ) : suggestedTransfers.length === 0 ? (
              <View style={[styles.settledBanner, { backgroundColor: theme.successBackground }]}>
                <Ionicons name="checkmark-circle" size={20} color={theme.success} />
                <View style={{ flex: 1 }}>
                  <ThemedText style={[styles.settledTitle, { color: theme.success }]}>
                    Everyone is all settled up!
                  </ThemedText>
                  <ThemedText style={[styles.settledSub, { color: theme.success }]}>
                    Zero outstanding balances across your {participants.length}-person squad.
                  </ThemedText>
                </View>
              </View>
            ) : (
              <View style={styles.transferList}>
                {suggestedTransfers.map((transfer) => (
                  <View
                    key={`${transfer.fromParticipantId}-${transfer.toParticipantId}`}
                    style={[
                      styles.transferRow,
                      { backgroundColor: theme.inputBackground, borderColor: theme.border },
                    ]}>
                    <View style={styles.transferInfo}>
                      <ThemedText style={[styles.transferText, { color: theme.text }]}>
                        <ThemedText style={styles.transferBold}>{transfer.fromName}</ThemedText> pays{' '}
                        <ThemedText style={styles.transferBold}>{transfer.toName}</ThemedText>
                      </ThemedText>
                      <ThemedText style={[styles.transferAmt, { color: accentColor }]}>
                        {formatCents(transfer.amountCents, trip.currency)}
                      </ThemedText>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => onSettleTransfer(transfer)}
                      style={[styles.settleBtn, { backgroundColor: accentColor }]}>
                      <ThemedText style={styles.settleBtnText}>Settle up</ThemedText>
                    </Pressable>
                  </View>
                ))}
              </View>
            )}
          </View>

          {/* Per-Traveler Net Balances */}
          <View
            style={[
              styles.cardBox,
              { backgroundColor: theme.surfaceCard, borderColor: theme.border },
            ]}>
            <View style={styles.cardHeaderRow}>
              <View style={styles.cardHeaderTextCol}>
                <ThemedText style={[styles.cardTitle, { color: theme.text }]}>
                  Squad net balances
                </ThemedText>
                <ThemedText style={[styles.cardSub, { color: theme.textSecondary }]}>
                  Paid minus fair share plus settlements
                </ThemedText>
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={onOpenSquadManager}
                style={({ pressed }) => [
                  styles.smallBtn,
                  { backgroundColor: theme.pillMuted, opacity: pressed ? 0.8 : 1 },
                ]}>
                <ThemedText numberOfLines={1} style={[styles.smallBtnText, { color: theme.text }]}>
                  Manage
                </ThemedText>
              </Pressable>
            </View>

            <View style={styles.balanceList}>
              {balances.map((bal) => {
                const isCreditor = bal.netBalanceCents > 0;
                const isDebtor = bal.netBalanceCents < 0;
                const badgeColor = isCreditor
                  ? theme.success
                  : isDebtor
                    ? theme.error
                    : theme.textSecondary;
                const badgeBg = isCreditor
                  ? theme.successBackground
                  : isDebtor
                    ? theme.errorBackground
                    : theme.pillMuted;

                return (
                  <View
                    key={bal.participantId}
                    style={[
                      styles.balanceCard,
                      { backgroundColor: theme.inputBackground, borderColor: theme.border },
                    ]}>
                    <View style={[styles.avatarCircle, { backgroundColor: bal.avatarColor }]}>
                      <ThemedText style={styles.avatarEmoji}>{bal.avatarEmoji}</ThemedText>
                    </View>

                    <View style={styles.balanceMetaCol}>
                      <ThemedText style={[styles.balanceName, { color: theme.text }]}>
                        {bal.displayName}
                      </ThemedText>
                      <ThemedText style={[styles.balanceSub, { color: theme.textSecondary }]}>
                        Paid {formatCents(bal.paidCents, trip.currency)} · Share{' '}
                        {formatCents(bal.owedCents, trip.currency)}
                      </ThemedText>
                    </View>

                    <View style={[styles.netPill, { backgroundColor: badgeBg }]}>
                      <ThemedText style={[styles.netPillAmt, { color: badgeColor }]}>
                        {bal.netBalanceCents === 0
                          ? 'Settled'
                          : formatSignedCents(bal.netBalanceCents, trip.currency)}
                      </ThemedText>
                      <ThemedText style={[styles.netPillLabel, { color: badgeColor }]}>
                        {isCreditor ? 'gets back' : isDebtor ? 'owes' : 'even'}
                      </ThemedText>
                    </View>
                  </View>
                );
              })}
            </View>
          </View>

          {/* Settlement History */}
          {settlements.length > 0 && (
            <View
              style={[
                styles.cardBox,
                { backgroundColor: theme.surfaceCard, borderColor: theme.border },
              ]}>
              <ThemedText style={[styles.cardTitle, { color: theme.text }]}>
                Settlement history ({settlements.length})
              </ThemedText>

              <View style={styles.historyList}>
                {settlements.map((settlement) => {
                  const fromName =
                    participantById.get(settlement.from_participant_id)?.display_name ?? 'Traveler';
                  const toName =
                    participantById.get(settlement.to_participant_id)?.display_name ?? 'Traveler';
                  const method = getPaymentMethodMeta(settlement.payment_method);

                  return (
                    <View
                      key={settlement.id}
                      style={[
                        styles.historyRow,
                        { backgroundColor: theme.inputBackground, borderColor: theme.border },
                      ]}>
                      <View
                        style={[
                          styles.historyIcon,
                          { backgroundColor: theme.successBackground },
                        ]}>
                        <Ionicons name="swap-horizontal" size={16} color={theme.success} />
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <ThemedText style={[styles.historyTitle, { color: theme.text }]}>
                          {fromName} → {toName}
                        </ThemedText>
                        <ThemedText
                          style={[styles.historySub, { color: theme.textSecondary }]}>
                          {formatShortDate(settlement.settlement_date)} · {method.shortLabel}
                          {settlement.notes ? ` · ${settlement.notes}` : ''}
                        </ThemedText>
                      </View>
                      <View style={styles.historyRight}>
                        <ThemedText style={[styles.historyAmt, { color: theme.success }]}>
                          {formatCents(settlement.amount_cents, settlement.currency)}
                        </ThemedText>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Remove settlement"
                          hitSlop={8}
                          onPress={() => confirmUndoSettlement(settlement.id)}>
                          <ThemedText style={[styles.undoText, { color: theme.error }]}>
                            Undo
                          </ThemedText>
                        </Pressable>
                      </View>
                    </View>
                  );
                })}
              </View>
            </View>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.three,
  },
  overviewCard: {
    borderRadius: 24,
    borderWidth: 1,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  overviewTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  overviewHeadlineCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  eyebrow: {
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  totalSpentValue: {
    fontSize: 30,
    lineHeight: 36,
    fontWeight: '800',
    letterSpacing: -0.6,
  },
  totalSpentSub: {
    fontSize: 13,
    fontWeight: '600',
  },
  iconPillBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  progressSection: {
    gap: 6,
  },
  progressTrack: {
    height: 9,
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  progressMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  progressPctText: {
    fontSize: 12,
    fontWeight: '700',
  },
  stackedSection: {
    gap: 6,
  },
  stackedTrack: {
    height: 8,
    borderRadius: 999,
    overflow: 'hidden',
    flexDirection: 'row',
  },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendText: {
    fontSize: 11,
    fontWeight: '600',
  },
  metricsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  metricBox: {
    flex: 1,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 9,
    gap: 2,
  },
  metricLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  metricValue: {
    fontSize: 13,
    fontWeight: '800',
  },
  actionsStack: {
    gap: 8,
  },
  primaryActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 42,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 999,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  actionPill: {
    flex: 1,
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 999,
  },
  actionPrimaryText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  actionSecondaryText: {
    fontSize: 13,
    fontWeight: '700',
  },
  aiCoachBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  aiCoachBtnText: {
    fontSize: 13,
    fontWeight: '800',
    flexShrink: 1,
  },
  subTabBar: {
    flexDirection: 'row',
    borderRadius: 18,
    borderWidth: 1,
    padding: 4,
    gap: 4,
  },
  subTabBtn: {
    flex: 1,
    paddingHorizontal: 6,
    paddingVertical: 9,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subTabText: {
    fontSize: 12,
    fontWeight: '800',
  },
  sectionStack: {
    gap: Spacing.three,
  },
  filterBlock: {
    gap: 10,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 0,
  },
  filterChipsRow: {
    gap: 8,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  filterChipEmoji: {
    fontSize: 12,
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  emptyCard: {
    borderRadius: 22,
    borderWidth: 1,
    padding: Spacing.four,
    alignItems: 'center',
    gap: 8,
  },
  emptyEmoji: {
    fontSize: 34,
    lineHeight: 38,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  emptySub: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  emptyCta: {
    marginTop: 6,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 999,
  },
  emptyCtaText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  dateGroupCard: {
    borderRadius: 22,
    borderWidth: 1,
    padding: Spacing.three,
    gap: 10,
  },
  dateGroupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dateGroupLabel: {
    fontSize: 14,
    fontWeight: '800',
  },
  dateGroupTotal: {
    fontSize: 13,
    fontWeight: '800',
  },
  expenseRowsList: {
    gap: 8,
  },
  expenseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 11,
    borderRadius: 16,
    borderWidth: 1,
  },
  expenseIconBox: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  expenseMainCol: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  expenseTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  expenseTitle: {
    fontSize: 14,
    fontWeight: '700',
    flexShrink: 1,
  },
  expenseMetaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  expenseMetaText: {
    fontSize: 11,
    fontWeight: '500',
  },
  splitTag: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  splitTagText: {
    fontSize: 10,
    fontWeight: '700',
  },
  expenseAmtCol: {
    alignItems: 'flex-end',
    flexShrink: 0,
    gap: 1,
  },
  expenseAmount: {
    fontSize: 14,
    fontWeight: '800',
  },
  expenseFxSub: {
    fontSize: 11,
    fontWeight: '600',
  },
  cardBox: {
    borderRadius: 22,
    borderWidth: 1,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  cardHeaderTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  cardSub: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '500',
  },
  smallBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    flexShrink: 0,
    alignSelf: 'flex-start',
  },
  smallBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  smallBtnWhiteText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  categoryList: {
    gap: 10,
  },
  categoryCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    gap: 9,
  },
  categoryTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  categoryLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  categoryTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  catBadgeIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  categoryName: {
    fontSize: 14,
    fontWeight: '700',
  },
  categoryMeta: {
    fontSize: 11,
    fontWeight: '500',
  },
  categoryRight: {
    alignItems: 'flex-end',
    flexShrink: 0,
    gap: 1,
  },
  categorySpent: {
    fontSize: 14,
    fontWeight: '800',
  },
  categoryStatusText: {
    fontSize: 11,
    fontWeight: '700',
  },
  miniBarTrack: {
    height: 6,
    borderRadius: 999,
    overflow: 'hidden',
  },
  miniBarFill: {
    height: '100%',
    borderRadius: 999,
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 16,
  },
  infoTitle: {
    fontSize: 13,
    fontWeight: '800',
  },
  infoSub: {
    fontSize: 12,
    lineHeight: 16,
  },
  settledBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 16,
  },
  settledTitle: {
    fontSize: 14,
    fontWeight: '800',
  },
  settledSub: {
    fontSize: 12,
    fontWeight: '500',
  },
  transferList: {
    gap: 8,
  },
  transferRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
  },
  transferInfo: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  transferText: {
    fontSize: 13,
  },
  transferBold: {
    fontWeight: '800',
  },
  transferAmt: {
    fontSize: 16,
    fontWeight: '800',
  },
  settleBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    flexShrink: 0,
  },
  settleBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  balanceList: {
    gap: 8,
  },
  balanceCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 11,
    borderRadius: 16,
    borderWidth: 1,
  },
  avatarCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarEmoji: {
    fontSize: 18,
  },
  balanceMetaCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  balanceName: {
    fontSize: 14,
    fontWeight: '700',
  },
  balanceSub: {
    fontSize: 11,
    fontWeight: '500',
  },
  netPill: {
    alignItems: 'flex-end',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    flexShrink: 0,
  },
  netPillAmt: {
    fontSize: 13,
    fontWeight: '800',
  },
  netPillLabel: {
    fontSize: 10,
    fontWeight: '700',
  },
  historyList: {
    gap: 8,
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 11,
    borderRadius: 15,
    borderWidth: 1,
  },
  historyIcon: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  historySub: {
    fontSize: 11,
  },
  historyRight: {
    alignItems: 'flex-end',
    gap: 2,
  },
  historyAmt: {
    fontSize: 13,
    fontWeight: '800',
  },
  undoText: {
    fontSize: 11,
    fontWeight: '700',
  },
});
