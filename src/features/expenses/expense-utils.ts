import type {
  ExpenseCategory,
  ExpenseSettlement,
  ExpenseSplitEntry,
  ExpenseSplitType,
  TripBudget,
  TripExpense,
  TripParticipant,
} from '../../types/database';

const CATEGORY_SUMMARY_META: readonly {
  id: ExpenseCategory;
  label: string;
  shortLabel: string;
  emoji: string;
  smartSharePct: number;
}[] = [
  { id: 'food', label: 'Food & Dining', shortLabel: 'Food', emoji: '🍜', smartSharePct: 25 },
  { id: 'stay', label: 'Accommodation', shortLabel: 'Stay', emoji: '🏨', smartSharePct: 28 },
  { id: 'transport', label: 'Transport', shortLabel: 'Transit', emoji: '🚐', smartSharePct: 12 },
  { id: 'flights', label: 'Flights & Ferries', shortLabel: 'Flights', emoji: '✈️', smartSharePct: 15 },
  { id: 'activities', label: 'Tours & Activities', shortLabel: 'Tours', emoji: '🏝️', smartSharePct: 10 },
  { id: 'shopping', label: 'Pasalubong & Shop', shortLabel: 'Shop', emoji: '🛍️', smartSharePct: 5 },
  { id: 'essentials', label: 'Essentials & Fees', shortLabel: 'Fees', emoji: '🧴', smartSharePct: 3 },
  { id: 'other', label: 'Other', shortLabel: 'Other', emoji: '🧾', smartSharePct: 2 },
] as const;

function getCategorySummaryMeta(category: ExpenseCategory) {
  return CATEGORY_SUMMARY_META.find((entry) => entry.id === category) ?? CATEGORY_SUMMARY_META[0];
}

const CURRENCY_SYMBOLS: Record<string, string> = {
  PHP: '₱',
  USD: '$',
  EUR: '€',
  JPY: '¥',
  GBP: '£',
  KRW: '₩',
  SGD: 'S$',
  AUD: 'A$',
  THB: '฿',
  VND: '₫',
};

const ZERO_DECIMAL_DISPLAY_CURRENCIES = new Set(['JPY', 'KRW', 'VND']);

export function toCents(amount: number): number {
  if (!Number.isFinite(amount)) {
    return 0;
  }
  return Math.round(amount * 100);
}

export function fromCents(cents: number): number {
  if (!Number.isFinite(cents)) {
    return 0;
  }
  return Math.round(cents) / 100;
}

export function convertToBaseCents(amountCents: number, exchangeRate: number): number {
  if (!Number.isFinite(amountCents) || amountCents <= 0) {
    return 0;
  }
  const safeRate = Number.isFinite(exchangeRate) && exchangeRate > 0 ? exchangeRate : 1;
  return Math.max(1, Math.round(amountCents * safeRate));
}

export function formatCents(
  cents: number,
  currency: string,
  options?: { compact?: boolean; useSymbol?: boolean }
): string {
  const code = (currency || 'PHP').toUpperCase();
  const absCents = Math.abs(Math.round(cents));
  const value = absCents / 100;
  const sign = cents < 0 ? '-' : '';
  const zeroDec = ZERO_DECIMAL_DISPLAY_CURRENCIES.has(code);
  const isWhole = absCents % 100 === 0;

  let formattedNumber: string;
  if (options?.compact && value >= 1_000_000) {
    formattedNumber = `${(value / 1_000_000).toFixed(1)}M`;
  } else if (options?.compact && value >= 10_000) {
    formattedNumber = `${(value / 1_000).toFixed(1)}k`;
  } else {
    formattedNumber = value.toLocaleString('en-US', {
      minimumFractionDigits: zeroDec || isWhole ? 0 : 2,
      maximumFractionDigits: zeroDec ? 0 : 2,
    });
  }

  if (options?.useSymbol !== false && CURRENCY_SYMBOLS[code]) {
    return `${sign}${CURRENCY_SYMBOLS[code]}${formattedNumber}`;
  }
  return `${sign}${code} ${formattedNumber}`;
}

export function formatSignedCents(cents: number, currency: string): string {
  if (cents === 0) {
    return formatCents(0, currency);
  }
  const prefix = cents > 0 ? '+' : '';
  return `${prefix}${formatCents(cents, currency)}`;
}

/**
 * Splits `totalCents` equally across unique participant IDs.
 * Remainder cents are distributed deterministically (+1 cent to the first `remainder`
 * participants in stable input order) so `sum(splits) === totalCents` ALWAYS holds.
 */
export function computeEqualSplits(
  totalCents: number,
  participantIds: readonly string[]
): ExpenseSplitEntry[] {
  const uniqueIds = Array.from(new Set(participantIds.filter(Boolean)));
  const safeTotal = Math.max(0, Math.round(totalCents));
  if (uniqueIds.length === 0 || safeTotal === 0) {
    return [];
  }

  const baseShare = Math.floor(safeTotal / uniqueIds.length);
  const remainder = safeTotal - baseShare * uniqueIds.length;

  return uniqueIds.map((participantId, idx) => ({
    participant_id: participantId,
    amount_cents: baseShare + (idx < remainder ? 1 : 0),
  }));
}

/**
 * Builds exact splits from explicit integer-cent amounts.
 */
export function computeExactSplits(
  entries: readonly { participant_id: string; amount_cents: number }[]
): ExpenseSplitEntry[] {
  return entries
    .filter((entry) => Boolean(entry.participant_id) && Number.isFinite(entry.amount_cents))
    .map((entry) => ({
      participant_id: entry.participant_id,
      amount_cents: Math.max(0, Math.round(entry.amount_cents)),
    }))
    .filter((entry) => entry.amount_cents > 0);
}

/**
 * Splits `totalCents` by percentages using largest-remainder (Hamilton) rounding
 * so `sum(splits) === totalCents` ALWAYS holds with zero penny leaks.
 */
export function computePercentageSplits(
  totalCents: number,
  entries: readonly { participant_id: string; percentage: number }[]
): ExpenseSplitEntry[] {
  const safeTotal = Math.max(0, Math.round(totalCents));
  const valid = entries.filter(
    (entry) => Boolean(entry.participant_id) && Number.isFinite(entry.percentage) && entry.percentage > 0
  );
  if (valid.length === 0 || safeTotal === 0) {
    return [];
  }

  const totalPct = valid.reduce((sum, entry) => sum + entry.percentage, 0);
  if (totalPct <= 0) {
    return [];
  }

  const rawAllocations = valid.map((entry, index) => {
    const exact = (safeTotal * entry.percentage) / totalPct;
    const floored = Math.floor(exact);
    return {
      participant_id: entry.participant_id,
      percentage: Math.round(entry.percentage * 100) / 100,
      floored,
      fraction: exact - floored,
      index,
    };
  });

  let remainder = safeTotal - rawAllocations.reduce((sum, item) => sum + item.floored, 0);
  const byRemainder = [...rawAllocations].sort(
    (a, b) => b.fraction - a.fraction || a.index - b.index
  );

  for (let i = 0; i < byRemainder.length && remainder > 0; i += 1) {
    byRemainder[i].floored += 1;
    remainder -= 1;
  }

  return rawAllocations.map((item) => ({
    participant_id: item.participant_id,
    amount_cents: item.floored,
    percentage: item.percentage,
  }));
}

/**
 * Splits `totalCents` by proportional weights/shares (e.g., 2x for a couple, 1x for solo)
 * using largest-remainder integer rounding so `sum(splits) === totalCents` ALWAYS holds.
 */
export function computeShareSplits(
  totalCents: number,
  entries: readonly { participant_id: string; shares: number }[]
): ExpenseSplitEntry[] {
  const safeTotal = Math.max(0, Math.round(totalCents));
  const valid = entries.filter(
    (entry) => Boolean(entry.participant_id) && Number.isFinite(entry.shares) && entry.shares > 0
  );
  if (valid.length === 0 || safeTotal === 0) {
    return [];
  }

  const totalShares = valid.reduce((sum, entry) => sum + entry.shares, 0);
  if (totalShares <= 0) {
    return [];
  }

  const rawAllocations = valid.map((entry, index) => {
    const exact = (safeTotal * entry.shares) / totalShares;
    const floored = Math.floor(exact);
    return {
      participant_id: entry.participant_id,
      shares: Math.round(entry.shares * 100) / 100,
      floored,
      fraction: exact - floored,
      index,
    };
  });

  let remainder = safeTotal - rawAllocations.reduce((sum, item) => sum + item.floored, 0);
  const byRemainder = [...rawAllocations].sort(
    (a, b) => b.fraction - a.fraction || a.index - b.index
  );

  for (let i = 0; i < byRemainder.length && remainder > 0; i += 1) {
    byRemainder[i].floored += 1;
    remainder -= 1;
  }

  return rawAllocations.map((item) => ({
    participant_id: item.participant_id,
    amount_cents: item.floored,
    shares: item.shares,
  }));
}

export function validateSplitsTotal(
  totalCents: number,
  splits: readonly ExpenseSplitEntry[]
): { valid: boolean; sumCents: number; diffCents: number } {
  const sumCents = splits.reduce((sum, entry) => sum + Math.round(entry.amount_cents || 0), 0);
  const diffCents = Math.round(totalCents) - sumCents;
  return {
    valid: splits.length > 0 && diffCents === 0,
    sumCents,
    diffCents,
  };
}

export function parseExpenseSplits(splitsJson: string | null | undefined): ExpenseSplitEntry[] {
  if (!splitsJson) {
    return [];
  }
  try {
    const parsed = JSON.parse(splitsJson) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    const result: ExpenseSplitEntry[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') {
        continue;
      }
      const raw = item as Record<string, unknown>;
      const participantId = typeof raw.participant_id === 'string' ? raw.participant_id : '';
      const amountCents = Number(raw.amount_cents);
      if (!participantId || !Number.isFinite(amountCents) || amountCents < 0) {
        continue;
      }
      result.push({
        participant_id: participantId,
        amount_cents: Math.round(amountCents),
        ...(raw.percentage !== undefined && raw.percentage !== null
          ? { percentage: Number(raw.percentage) }
          : {}),
        ...(raw.shares !== undefined && raw.shares !== null ? { shares: Number(raw.shares) } : {}),
      });
    }
    return result;
  } catch {
    return [];
  }
}

export function serializeExpenseSplits(splits: readonly ExpenseSplitEntry[]): string {
  return JSON.stringify(
    splits.map((entry) => ({
      participant_id: entry.participant_id,
      amount_cents: Math.round(entry.amount_cents),
      ...(entry.percentage !== undefined && entry.percentage !== null
        ? { percentage: entry.percentage }
        : {}),
      ...(entry.shares !== undefined && entry.shares !== null ? { shares: entry.shares } : {}),
    }))
  );
}

export function describeExpenseSplit(
  expense: Pick<TripExpense, 'paid_by_participant_id' | 'split_type' | 'splits_json'>
): string {
  const splits = parseExpenseSplits(expense.splits_json);
  if (
    splits.length === 0 ||
    (splits.length === 1 && splits[0].participant_id === expense.paid_by_participant_id)
  ) {
    return 'Personal';
  }
  if (expense.split_type === 'equal') {
    return `Split ${splits.length} ways`;
  }
  if (expense.split_type === 'exact') {
    return `Exact (${splits.length})`;
  }
  if (expense.split_type === 'percentage') {
    return `% split (${splits.length})`;
  }
  return `Shares (${splits.length})`;
}

export type BudgetHealthStatus = 'uncapped' | 'healthy' | 'warning' | 'over';

export interface CategoryBudgetRow {
  category: ExpenseCategory;
  label: string;
  shortLabel: string;
  emoji: string;
  spentCents: number;
  expenseCount: number;
  limitCents: number | null;
  alertThresholdPct: number;
  shareOfTotalSpend: number;
  utilizationRatio: number;
  remainingCents: number | null;
  status: BudgetHealthStatus;
}

export interface TripBudgetOverview {
  totalSpentCents: number;
  expenseCount: number;
  overallLimitCents: number | null;
  overallAlertThresholdPct: number;
  remainingCents: number | null;
  utilizationRatio: number;
  status: BudgetHealthStatus;
  dailyAverageCents: number;
  perPersonAverageCents: number;
  categories: CategoryBudgetRow[];
}

export function computeBudgetHealth(
  spentCents: number,
  limitCents: number | null,
  alertThresholdPct = 80
): BudgetHealthStatus {
  if (limitCents === null || limitCents <= 0) {
    return 'uncapped';
  }
  if (spentCents > limitCents) {
    return 'over';
  }
  const pct = (spentCents / limitCents) * 100;
  if (pct >= alertThresholdPct) {
    return 'warning';
  }
  return 'healthy';
}

export function computeCategoryBudgetBreakdown(
  expenses: readonly TripExpense[],
  budgets: readonly TripBudget[],
  options?: { tripDaysCount?: number; travelersCount?: number }
): TripBudgetOverview {
  const activeExpenses = expenses.filter((entry) => !entry.deleted_at);
  const activeBudgets = budgets.filter((entry) => !entry.deleted_at);

  const budgetByCategory = new Map<string, TripBudget>();
  for (const budget of activeBudgets) {
    budgetByCategory.set(budget.category, budget);
  }

  const spentByCategory = new Map<ExpenseCategory, { spentCents: number; count: number }>();
  let totalSpentCents = 0;

  for (const expense of activeExpenses) {
    const amount = Math.round(expense.converted_amount_cents || 0);
    totalSpentCents += amount;
    const prev = spentByCategory.get(expense.category);
    if (prev) {
      prev.spentCents += amount;
      prev.count += 1;
    } else {
      spentByCategory.set(expense.category, { spentCents: amount, count: 1 });
    }
  }

  const overallBudget = budgetByCategory.get('overall');
  const sumCategoryCaps = CATEGORY_SUMMARY_META.reduce((sum, cat) => {
    const cap = budgetByCategory.get(cat.id)?.limit_cents ?? 0;
    return sum + (cap > 0 ? cap : 0);
  }, 0);

  const overallLimitCents =
    overallBudget && overallBudget.limit_cents > 0
      ? overallBudget.limit_cents
      : sumCategoryCaps > 0
        ? sumCategoryCaps
        : null;
  const overallAlertThresholdPct = overallBudget?.alert_threshold_pct ?? 80;

  const categories: CategoryBudgetRow[] = CATEGORY_SUMMARY_META.map((meta) => {
    const spent = spentByCategory.get(meta.id)?.spentCents ?? 0;
    const count = spentByCategory.get(meta.id)?.count ?? 0;
    const budget = budgetByCategory.get(meta.id);
    const limitCents = budget && budget.limit_cents > 0 ? budget.limit_cents : null;
    const alertThresholdPct = budget?.alert_threshold_pct ?? 80;

    return {
      category: meta.id,
      label: meta.label,
      shortLabel: meta.shortLabel,
      emoji: meta.emoji,
      spentCents: spent,
      expenseCount: count,
      limitCents,
      alertThresholdPct,
      shareOfTotalSpend: totalSpentCents > 0 ? spent / totalSpentCents : 0,
      utilizationRatio: limitCents ? spent / limitCents : 0,
      remainingCents: limitCents !== null ? limitCents - spent : null,
      status: computeBudgetHealth(spent, limitCents, alertThresholdPct),
    };
  });

  const safeDays = Math.max(1, options?.tripDaysCount ?? 1);
  const safeTravelers = Math.max(1, options?.travelersCount ?? 1);

  return {
    totalSpentCents,
    expenseCount: activeExpenses.length,
    overallLimitCents,
    overallAlertThresholdPct,
    remainingCents: overallLimitCents !== null ? overallLimitCents - totalSpentCents : null,
    utilizationRatio: overallLimitCents ? totalSpentCents / overallLimitCents : 0,
    status: computeBudgetHealth(totalSpentCents, overallLimitCents, overallAlertThresholdPct),
    dailyAverageCents: Math.round(totalSpentCents / safeDays),
    perPersonAverageCents: Math.round(totalSpentCents / safeTravelers),
    categories,
  };
}

/**
 * Allocates an overall trip budget across all 8 travel categories using Mayi's
 * Philippine travel proportions while guaranteeing exact sum === totalLimitCents.
 */
export function computeSmartCategoryLimits(
  totalLimitCents: number
): Record<ExpenseCategory, number> {
  const safeTotal = Math.max(0, Math.round(totalLimitCents));
  const raw = CATEGORY_SUMMARY_META.map((cat, index) => {
    const exact = (safeTotal * cat.smartSharePct) / 100;
    // Round to nearest whole currency unit (100 cents) when total >= 10000 cents for cleaner caps
    const step = safeTotal >= 10_000 ? 100 : 1;
    const floored = Math.floor(exact / step) * step;
    return {
      id: cat.id,
      floored,
      fraction: exact - floored,
      step,
      index,
    };
  });

  let remainder = safeTotal - raw.reduce((sum, item) => sum + item.floored, 0);
  const ordered = [...raw].sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (let i = 0; i < ordered.length && remainder > 0; i += 1) {
    const add = Math.min(remainder, ordered[i].step);
    ordered[i].floored += add;
    remainder -= add;
  }
  if (remainder > 0 && ordered.length > 0) {
    ordered[0].floored += remainder;
  }

  const result = {} as Record<ExpenseCategory, number>;
  for (const item of raw) {
    result[item.id] = item.floored;
  }
  return result;
}

export interface ParticipantBalance {
  participantId: string;
  displayName: string;
  avatarEmoji: string;
  avatarColor: string;
  isTripOwner: boolean;
  paidCents: number;
  owedCents: number;
  settlementsPaidCents: number;
  settlementsReceivedCents: number;
  /**
   * Positive = others owe this traveler money (creditor).
   * Negative = this traveler owes the group money (debtor).
   * Exact conservation invariant: sum(netBalanceCents) === 0.
   */
  netBalanceCents: number;
}

export interface SuggestedSettlementTransfer {
  fromParticipantId: string;
  fromName: string;
  toParticipantId: string;
  toName: string;
  amountCents: number;
}

export function computeGroupBalances(
  participants: readonly TripParticipant[],
  expenses: readonly TripExpense[],
  settlements: readonly ExpenseSettlement[]
): ParticipantBalance[] {
  const activeParticipants = participants.filter((p) => !p.deleted_at);
  const balanceMap = new Map<string, ParticipantBalance>();

  for (const participant of activeParticipants) {
    balanceMap.set(participant.id, {
      participantId: participant.id,
      displayName: participant.display_name,
      avatarEmoji: participant.avatar_emoji || '🧳',
      avatarColor: participant.avatar_color || '#0A7CFF',
      isTripOwner: participant.is_trip_owner,
      paidCents: 0,
      owedCents: 0,
      settlementsPaidCents: 0,
      settlementsReceivedCents: 0,
      netBalanceCents: 0,
    });
  }

  const ensureEntry = (participantId: string): ParticipantBalance => {
    const existing = balanceMap.get(participantId);
    if (existing) {
      return existing;
    }
    const fallback: ParticipantBalance = {
      participantId,
      displayName: 'Traveler',
      avatarEmoji: '🧳',
      avatarColor: '#64748B',
      isTripOwner: false,
      paidCents: 0,
      owedCents: 0,
      settlementsPaidCents: 0,
      settlementsReceivedCents: 0,
      netBalanceCents: 0,
    };
    balanceMap.set(participantId, fallback);
    return fallback;
  };

  for (const expense of expenses) {
    if (expense.deleted_at) {
      continue;
    }
    const total = Math.round(expense.converted_amount_cents || 0);
    if (total <= 0) {
      continue;
    }

    const payer = ensureEntry(expense.paid_by_participant_id);
    payer.paidCents += total;

    const splits = parseExpenseSplits(expense.splits_json);
    if (splits.length === 0) {
      // Fallback: treat unsplit expense as personal expense by payer
      payer.owedCents += total;
      continue;
    }

    let splitSum = 0;
    for (const split of splits) {
      const share = Math.round(split.amount_cents || 0);
      if (share <= 0) {
        continue;
      }
      const member = ensureEntry(split.participant_id);
      member.owedCents += share;
      splitSum += share;
    }

    // Preserve exact zero-sum invariant even if a legacy record had a 1-cent mismatch
    if (splitSum !== total) {
      payer.owedCents += total - splitSum;
    }
  }

  for (const settlement of settlements) {
    if (settlement.deleted_at) {
      continue;
    }
    const amount = Math.round(settlement.amount_cents || 0);
    if (amount <= 0 || settlement.from_participant_id === settlement.to_participant_id) {
      continue;
    }
    const fromEntry = ensureEntry(settlement.from_participant_id);
    const toEntry = ensureEntry(settlement.to_participant_id);
    fromEntry.settlementsPaidCents += amount;
    toEntry.settlementsReceivedCents += amount;
  }

  const results: ParticipantBalance[] = [];
  for (const entry of balanceMap.values()) {
    entry.netBalanceCents =
      entry.paidCents - entry.owedCents + entry.settlementsPaidCents - entry.settlementsReceivedCents;
    results.push(entry);
  }

  return results.sort(
    (a, b) =>
      b.netBalanceCents - a.netBalanceCents ||
      Number(b.isTripOwner) - Number(a.isTripOwner) ||
      a.displayName.localeCompare(b.displayName)
  );
}

/**
 * Greedy minimum-transactions debt simplification algorithm.
 * Matches largest debtor with largest creditor iteratively until all balances settle to 0.
 * Deterministic ordering ensures every device offline computes the exact same transfer plan.
 */
export function simplifyGroupDebts(
  balances: readonly ParticipantBalance[]
): SuggestedSettlementTransfer[] {
  const creditors = balances
    .filter((entry) => entry.netBalanceCents > 0)
    .map((entry) => ({
      id: entry.participantId,
      name: entry.displayName,
      amount: entry.netBalanceCents,
    }));

  const debtors = balances
    .filter((entry) => entry.netBalanceCents < 0)
    .map((entry) => ({
      id: entry.participantId,
      name: entry.displayName,
      amount: Math.abs(entry.netBalanceCents),
    }));

  const transfers: SuggestedSettlementTransfer[] = [];

  while (creditors.length > 0 && debtors.length > 0) {
    creditors.sort((a, b) => b.amount - a.amount || a.id.localeCompare(b.id));
    debtors.sort((a, b) => b.amount - a.amount || a.id.localeCompare(b.id));

    const creditor = creditors[0];
    const debtor = debtors[0];
    const transferAmount = Math.min(creditor.amount, debtor.amount);

    if (transferAmount > 0) {
      transfers.push({
        fromParticipantId: debtor.id,
        fromName: debtor.name,
        toParticipantId: creditor.id,
        toName: creditor.name,
        amountCents: transferAmount,
      });
    }

    creditor.amount -= transferAmount;
    debtor.amount -= transferAmount;

    if (creditor.amount <= 0) {
      creditors.shift();
    }
    if (debtor.amount <= 0) {
      debtors.shift();
    }
  }

  return transfers;
}

export interface ExpenseDateGroup {
  dateIso: string;
  totalCents: number;
  expenses: TripExpense[];
}

export function groupExpensesByDate(expenses: readonly TripExpense[]): ExpenseDateGroup[] {
  const active = expenses
    .filter((e) => !e.deleted_at)
    .sort(
      (a, b) =>
        b.expense_date.localeCompare(a.expense_date) || b.created_at.localeCompare(a.created_at)
    );

  const byDate = new Map<string, ExpenseDateGroup>();
  for (const expense of active) {
    const existing = byDate.get(expense.expense_date);
    if (existing) {
      existing.expenses.push(expense);
      existing.totalCents += Math.round(expense.converted_amount_cents || 0);
    } else {
      byDate.set(expense.expense_date, {
        dateIso: expense.expense_date,
        totalCents: Math.round(expense.converted_amount_cents || 0),
        expenses: [expense],
      });
    }
  }

  return Array.from(byDate.values()).sort((a, b) => b.dateIso.localeCompare(a.dateIso));
}

export function formatShareableExpenseSummary(params: {
  tripTitle: string;
  currency: string;
  overview: TripBudgetOverview;
  balances: readonly ParticipantBalance[];
  transfers: readonly SuggestedSettlementTransfer[];
}): string {
  const { tripTitle, currency, overview, balances, transfers } = params;
  const lines: string[] = [
    `✈️ ${tripTitle} — Travel Budget Summary`,
    `Total Spent: ${formatCents(overview.totalSpentCents, currency)} (${overview.expenseCount} ${overview.expenseCount === 1 ? 'expense' : 'expenses'})`,
  ];

  if (overview.overallLimitCents) {
    const statusText =
      overview.remainingCents !== null && overview.remainingCents < 0
        ? `Over by ${formatCents(Math.abs(overview.remainingCents), currency)}`
        : `${formatCents(overview.remainingCents ?? 0, currency)} remaining`;
    lines.push(
      `Budget: ${formatCents(overview.overallLimitCents, currency)} (${statusText})`
    );
  }

  const spentCategories = overview.categories
    .filter((c) => c.spentCents > 0)
    .sort((a, b) => b.spentCents - a.spentCents);

  if (spentCategories.length > 0) {
    lines.push('', '📊 By Category:');
    for (const cat of spentCategories) {
      const meta = getCategorySummaryMeta(cat.category);
      lines.push(`• ${meta.emoji} ${cat.label}: ${formatCents(cat.spentCents, currency)}`);
    }
  }

  if (balances.length > 1) {
    lines.push('', '👥 Group Balances:');
    for (const bal of balances) {
      const status =
        bal.netBalanceCents > 0
          ? `gets back ${formatCents(bal.netBalanceCents, currency)}`
          : bal.netBalanceCents < 0
            ? `owes ${formatCents(Math.abs(bal.netBalanceCents), currency)}`
            : 'settled up';
      lines.push(`• ${bal.displayName}: ${status}`);
    }

    if (transfers.length > 0) {
      lines.push('', '💸 Suggested Settlements:');
      for (const transfer of transfers) {
        lines.push(
          `• ${transfer.fromName} → ${transfer.toName}: ${formatCents(transfer.amountCents, currency)}`
        );
      }
    } else {
      lines.push('', '✅ Everyone is all settled up!');
    }
  }

  lines.push('', 'Tracked with Taravel');
  return lines.join('\n');
}

export function isValidSplitType(value: string): value is ExpenseSplitType {
  return value === 'equal' || value === 'exact' || value === 'percentage' || value === 'shares';
}
