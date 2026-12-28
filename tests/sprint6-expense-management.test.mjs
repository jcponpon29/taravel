import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';

import {
  CURRENT_SQLITE_SCHEMA_VERSION,
  runSqliteMigrations,
} from '../src/database/sqlite-migrations.ts';
import {
  POWERSYNC_TABLE_NAMES,
  TaravelPowerSyncSchema,
} from '../src/database/powersync/schema.ts';
import { EXPENSE_CATEGORIES, pickParticipantAvatar } from '../src/features/expenses/constants.ts';
import {
  computeCategoryBudgetBreakdown,
  computeEqualSplits,
  computeExactSplits,
  computeGroupBalances,
  computePercentageSplits,
  computeShareSplits,
  computeSmartCategoryLimits,
  convertToBaseCents,
  describeExpenseSplit,
  formatCents,
  formatShareableExpenseSummary,
  formatSignedCents,
  fromCents,
  groupExpensesByDate,
  serializeExpenseSplits,
  simplifyGroupDebts,
  toCents,
  validateSplitsTotal,
} from '../src/features/expenses/expense-utils.ts';
import {
  budgetLimitSchema,
  expenseFormSchema,
  participantFormSchema,
  settlementFormSchema,
} from '../src/features/expenses/schemas.ts';

function makeParticipant(id, displayName, isOwner = false) {
  return {
    id,
    trip_id: 'trip-1',
    user_id: isOwner ? 'user-1' : null,
    display_name: displayName,
    avatar_emoji: '🧳',
    avatar_color: '#0A7CFF',
    is_trip_owner: isOwner,
    version: 1,
    deleted_at: null,
    created_at: '2026-06-01T00:00:00Z',
    updated_at: '2026-06-01T00:00:00Z',
  };
}

function makeExpense(overrides) {
  return {
    id: 'exp-1',
    trip_id: 'trip-1',
    created_by: 'user-1',
    itinerary_item_id: null,
    title: 'Seafood Dinner',
    category: 'food',
    amount_cents: 10000,
    currency: 'PHP',
    exchange_rate: 1,
    converted_amount_cents: 10000,
    expense_date: '2026-06-10',
    paid_by_participant_id: 'p1',
    split_type: 'equal',
    splits_json: '[]',
    payment_method: 'cash',
    notes: null,
    version: 1,
    deleted_at: null,
    created_at: '2026-06-10T12:00:00Z',
    updated_at: '2026-06-10T12:00:00Z',
    ...overrides,
  };
}

describe('Sprint 6: Integer-Cent Money Math & Exact Expense Splitting', () => {
  it('converts and formats currencies cleanly without floating-point drift', () => {
    assert.equal(toCents(19.99), 1999);
    assert.equal(fromCents(1999), 19.99);
    assert.equal(convertToBaseCents(toCents(45.5), 56.25), 255938);

    assert.equal(formatCents(125000, 'PHP'), '₱1,250');
    assert.equal(formatCents(125050, 'PHP'), '₱1,250.50');
    assert.equal(formatCents(4500, 'USD'), '$45');
    assert.equal(formatCents(1500000, 'PHP', { compact: true }), '₱15.0k');
    assert.equal(formatSignedCents(25000, 'PHP'), '+₱250');
    assert.equal(formatSignedCents(-25000, 'PHP'), '-₱250');
  });

  it('distributes remainder pennies deterministically across equal, exact, percentage, and share splits', () => {
    // 100.00 / 3 = 33.34 + 33.33 + 33.33 (exact 10000 cents)
    const equal3 = computeEqualSplits(10000, ['p1', 'p2', 'p3']);
    assert.deepEqual(
      equal3.map((s) => s.amount_cents),
      [3334, 3333, 3333]
    );
    assert.equal(validateSplitsTotal(10000, equal3).valid, true);

    // 10.00 / 7 = 143*6 + 142? No: floor(1000/7)=142, rem=6 => 143*6 + 142 = 1000
    const equal7 = computeEqualSplits(1000, ['a', 'b', 'c', 'd', 'e', 'f', 'g']);
    assert.equal(validateSplitsTotal(1000, equal7).valid, true);
    assert.equal(
      equal7.reduce((sum, s) => sum + s.amount_cents, 0),
      1000
    );

    // Percentage splits with largest-remainder rounding
    const pctSplits = computePercentageSplits(10001, [
      { participant_id: 'p1', percentage: 33.33 },
      { participant_id: 'p2', percentage: 33.33 },
      { participant_id: 'p3', percentage: 33.34 },
    ]);
    assert.equal(validateSplitsTotal(10001, pctSplits).valid, true);

    // Weighted shares (couple 2x + solo 1x on ₱1,000.00)
    const shareSplits = computeShareSplits(100000, [
      { participant_id: 'p1', shares: 2 },
      { participant_id: 'p2', shares: 1 },
    ]);
    assert.deepEqual(
      shareSplits.map((s) => s.amount_cents),
      [66667, 33333]
    );
    assert.equal(validateSplitsTotal(100000, shareSplits).valid, true);

    // Exact splits validation catches mismatches
    const exactBad = computeExactSplits([
      { participant_id: 'p1', amount_cents: 6000 },
      { participant_id: 'p2', amount_cents: 3500 },
    ]);
    const checkBad = validateSplitsTotal(10000, exactBad);
    assert.equal(checkBad.valid, false);
    assert.equal(checkBad.diffCents, 500);
  });

  it('describes personal vs group split labels accurately', () => {
    assert.equal(
      describeExpenseSplit({
        paid_by_participant_id: 'p1',
        split_type: 'equal',
        splits_json: serializeExpenseSplits([{ participant_id: 'p1', amount_cents: 5000 }]),
      }),
      'Personal'
    );
    assert.equal(
      describeExpenseSplit({
        paid_by_participant_id: 'p1',
        split_type: 'equal',
        splits_json: serializeExpenseSplits(computeEqualSplits(12000, ['p1', 'p2', 'p3'])),
      }),
      'Split 3 ways'
    );
  });
});

describe('Sprint 6: Budget Categories & Smart Auto-Allocation', () => {
  it('computes healthy, warning, over-budget, and uncapped category statuses accurately', () => {
    assert.equal(EXPENSE_CATEGORIES.length, 8);
    assert.equal(
      EXPENSE_CATEGORIES.reduce((sum, c) => sum + c.smartSharePct, 0),
      100
    );

    const smart = computeSmartCategoryLimits(2500000);
    const smartSum = Object.values(smart).reduce((sum, val) => sum + val, 0);
    assert.equal(smartSum, 2500000);

    const budgets = [
      {
        id: 'b-overall',
        trip_id: 'trip-1',
        category: 'overall',
        limit_cents: 1000000,
        currency: 'PHP',
        alert_threshold_pct: 80,
        version: 1,
        deleted_at: null,
        created_at: '2026-06-01T00:00:00Z',
        updated_at: '2026-06-01T00:00:00Z',
      },
      {
        id: 'b-food',
        trip_id: 'trip-1',
        category: 'food',
        limit_cents: 200000,
        currency: 'PHP',
        alert_threshold_pct: 80,
        version: 1,
        deleted_at: null,
        created_at: '2026-06-01T00:00:00Z',
        updated_at: '2026-06-01T00:00:00Z',
      },
      {
        id: 'b-stay',
        trip_id: 'trip-1',
        category: 'stay',
        limit_cents: 300000,
        currency: 'PHP',
        alert_threshold_pct: 80,
        version: 1,
        deleted_at: null,
        created_at: '2026-06-01T00:00:00Z',
        updated_at: '2026-06-01T00:00:00Z',
      },
    ];

    const expenses = [
      makeExpense({ id: 'e1', category: 'food', converted_amount_cents: 250000 }),
      makeExpense({ id: 'e2', category: 'stay', converted_amount_cents: 250000 }),
      makeExpense({ id: 'e3', category: 'activities', converted_amount_cents: 100000 }),
      makeExpense({
        id: 'e-deleted',
        category: 'food',
        converted_amount_cents: 999999,
        deleted_at: '2026-06-11T00:00:00Z',
      }),
    ];

    const overview = computeCategoryBudgetBreakdown(expenses, budgets, {
      tripDaysCount: 4,
      travelersCount: 3,
    });

    assert.equal(overview.totalSpentCents, 600000);
    assert.equal(overview.expenseCount, 3);
    assert.equal(overview.remainingCents, 400000);
    assert.equal(overview.status, 'healthy');
    assert.equal(overview.dailyAverageCents, 150000);
    assert.equal(overview.perPersonAverageCents, 200000);

    const foodRow = overview.categories.find((c) => c.category === 'food');
    const stayRow = overview.categories.find((c) => c.category === 'stay');
    const actRow = overview.categories.find((c) => c.category === 'activities');
    assert.equal(foodRow?.status, 'over');
    assert.equal(foodRow?.remainingCents, -50000);
    assert.equal(stayRow?.status, 'warning');
    assert.equal(actRow?.status, 'uncapped');

    const grouped = groupExpensesByDate(expenses);
    assert.equal(grouped.length, 1);
    assert.equal(grouped[0].totalCents, 600000);
  });
});

describe('Sprint 6: Group Balances, Zero-Sum Conservation & Debt Simplification', () => {
  it('maintains exact zero-sum conservation and simplifies multi-party debts cleanly', () => {
    const participants = [
      makeParticipant('p1', 'Alex', true),
      makeParticipant('p2', 'Maya', false),
      makeParticipant('p3', 'Carlo', false),
      makeParticipant('p4', 'Bea', false),
    ];

    const expenses = [
      // Alex pays ₱4,000 hotel split equally among all 4 (₱1,000 each) -> Alex +3000, others -1000
      makeExpense({
        id: 'e1',
        paid_by_participant_id: 'p1',
        converted_amount_cents: 400000,
        splits_json: serializeExpenseSplits(
          computeEqualSplits(400000, ['p1', 'p2', 'p3', 'p4'])
        ),
      }),
      // Maya pays ₱1,200 dinner split equally among Alex, Maya, Carlo (₱400 each)
      // Running: Alex +2600, Maya -200, Carlo -1400, Bea -1000
      makeExpense({
        id: 'e2',
        paid_by_participant_id: 'p2',
        converted_amount_cents: 120000,
        splits_json: serializeExpenseSplits(computeEqualSplits(120000, ['p1', 'p2', 'p3'])),
      }),
      // Bea pays ₱600 personal shopping (zero net effect)
      makeExpense({
        id: 'e3',
        paid_by_participant_id: 'p4',
        converted_amount_cents: 60000,
        splits_json: serializeExpenseSplits([{ participant_id: 'p4', amount_cents: 60000 }]),
      }),
    ];

    // Partial settlement: Carlo pays Alex ₱400
    // Final net: Alex +2200, Maya -200, Carlo -1000, Bea -1000
    const settlements = [
      {
        id: 's1',
        trip_id: 'trip-1',
        created_by: 'user-1',
        from_participant_id: 'p3',
        to_participant_id: 'p1',
        amount_cents: 40000,
        currency: 'PHP',
        settlement_date: '2026-06-11',
        payment_method: 'ewallet',
        notes: 'GCash partial',
        version: 1,
        deleted_at: null,
        created_at: '2026-06-11T09:00:00Z',
        updated_at: '2026-06-11T09:00:00Z',
      },
    ];

    const balances = computeGroupBalances(participants, expenses, settlements);
    const netSum = balances.reduce((sum, b) => sum + b.netBalanceCents, 0);
    assert.equal(netSum, 0, 'Group net balances must satisfy exact zero-sum conservation');

    const byId = new Map(balances.map((b) => [b.participantId, b]));
    assert.equal(byId.get('p1')?.netBalanceCents, 220000);
    assert.equal(byId.get('p2')?.netBalanceCents, -20000);
    assert.equal(byId.get('p3')?.netBalanceCents, -100000);
    assert.equal(byId.get('p4')?.netBalanceCents, -100000);

    const transfers = simplifyGroupDebts(balances);
    assert.equal(transfers.length, 3);
    assert.equal(
      transfers.reduce((sum, t) => sum + t.amountCents, 0),
      220000
    );
    assert.ok(transfers.every((t) => t.toParticipantId === 'p1'));

    // Applying all suggested transfers settles every balance to 0
    const fullSettlements = [
      ...settlements,
      ...transfers.map((t, idx) => ({
        id: `s-auto-${idx}`,
        trip_id: 'trip-1',
        created_by: 'user-1',
        from_participant_id: t.fromParticipantId,
        to_participant_id: t.toParticipantId,
        amount_cents: t.amountCents,
        currency: 'PHP',
        settlement_date: '2026-06-12',
        payment_method: 'cash',
        notes: null,
        version: 1,
        deleted_at: null,
        created_at: '2026-06-12T09:00:00Z',
        updated_at: '2026-06-12T09:00:00Z',
      })),
    ];
    const settledBalances = computeGroupBalances(participants, expenses, fullSettlements);
    assert.ok(settledBalances.every((b) => b.netBalanceCents === 0));
    assert.equal(simplifyGroupDebts(settledBalances).length, 0);

    const summary = formatShareableExpenseSummary({
      tripTitle: 'El Nido Getaway',
      currency: 'PHP',
      overview: computeCategoryBudgetBreakdown(expenses, []),
      balances,
      transfers,
    });
    assert.match(summary, /El Nido Getaway/);
    assert.match(summary, /Suggested Settlements/);
    assert.ok(pickParticipantAvatar(3).emoji.length > 0);
  });
});

describe('Sprint 6: Zod Validation Schemas', () => {
  it('validates expenses, split-sum parity, budgets, participants, and settlements strictly', () => {
    const validExpense = expenseFormSchema.safeParse({
      title: 'Airport van transfer',
      category: 'transport',
      amount_cents: 150000,
      currency: 'PHP',
      exchange_rate: 1,
      converted_amount_cents: 150000,
      expense_date: '2026-06-10',
      paid_by_participant_id: 'p1',
      split_type: 'equal',
      splits: computeEqualSplits(150000, ['p1', 'p2', 'p3']),
      payment_method: 'cash',
      notes: '',
    });
    assert.equal(validExpense.success, true);

    const mismatchedSplits = expenseFormSchema.safeParse({
      title: 'Mismatch test',
      category: 'food',
      amount_cents: 10000,
      currency: 'PHP',
      exchange_rate: 1,
      converted_amount_cents: 10000,
      expense_date: '2026-06-10',
      paid_by_participant_id: 'p1',
      split_type: 'exact',
      splits: [{ participant_id: 'p1', amount_cents: 9000 }],
      payment_method: 'cash',
    });
    assert.equal(mismatchedSplits.success, false);

    const selfSettlement = settlementFormSchema.safeParse({
      from_participant_id: 'p1',
      to_participant_id: 'p1',
      amount_cents: 50000,
      currency: 'PHP',
      settlement_date: '2026-06-11',
      payment_method: 'ewallet',
    });
    assert.equal(selfSettlement.success, false);

    assert.equal(
      budgetLimitSchema.safeParse({
        category: 'food',
        limit_cents: 500000,
        currency: 'PHP',
        alert_threshold_pct: 80,
      }).success,
      true
    );

    assert.equal(
      participantFormSchema.safeParse({
        display_name: 'Maya',
        avatar_emoji: '🌴',
        avatar_color: '#0F8A7B',
      }).success,
      true
    );
  });
});

describe('Sprint 6: SQLite v4, PowerSync Sync Streams & High-Concurrency Backend Contracts', () => {
  it('migrates SQLite cleanly to v4 with all four expense management tables and idempotent reruns', async () => {
    let userVersion = 0;
    const executedSql = [];

    const fakeDb = {
      async execAsync(sql) {
        executedSql.push(sql);
        const match = /PRAGMA user_version = (\d+)/.exec(sql);
        if (match) {
          userVersion = Number(match[1]);
        }
      },
      async getFirstAsync(sql) {
        if (sql.includes('PRAGMA user_version')) {
          return { user_version: userVersion };
        }
        return null;
      },
      async getAllAsync() {
        return [];
      },
    };

    const finalVersion = await runSqliteMigrations(fakeDb);
    assert.equal(finalVersion, CURRENT_SQLITE_SCHEMA_VERSION);
    assert.ok(finalVersion >= 4);
    assert.ok(executedSql.some((s) => s.includes('CREATE TABLE IF NOT EXISTS local_trip_budgets')));
    assert.ok(
      executedSql.some((s) => s.includes('CREATE TABLE IF NOT EXISTS local_trip_participants'))
    );
    assert.ok(
      executedSql.some((s) => s.includes('CREATE TABLE IF NOT EXISTS local_trip_expenses'))
    );
    assert.ok(
      executedSql.some((s) => s.includes('CREATE TABLE IF NOT EXISTS local_expense_settlements'))
    );

    const countBefore = executedSql.length;
    const rerunVersion = await runSqliteMigrations(fakeDb);
    assert.equal(rerunVersion, CURRENT_SQLITE_SCHEMA_VERSION);
    assert.equal(executedSql.length, countBefore + 1);
  });

  it('registers all four expense tables in PowerSync Schema, Sync Streams edition 3, and Supabase migration', () => {
    const schemaNames = TaravelPowerSyncSchema.tables.map((t) => t.name);
    assert.deepEqual(schemaNames, [...POWERSYNC_TABLE_NAMES]);
    for (const tableName of [
      'trip_budgets',
      'trip_participants',
      'trip_expenses',
      'expense_settlements',
    ]) {
      assert.ok(schemaNames.includes(tableName), `Missing ${tableName} in PowerSync schema`);
    }

    const syncStreams = readFileSync(resolve('powersync/sync-rules.yaml'), 'utf8');
    assert.match(syncStreams, /edition:\s*3/);
    assert.match(syncStreams, /FROM trip_budgets/);
    assert.match(syncStreams, /FROM trip_participants/);
    assert.match(syncStreams, /FROM trip_expenses/);
    assert.match(syncStreams, /FROM expense_settlements/);

    const migrationSql = readFileSync(
      resolve('supabase/migrations/20261223000007_expense_management.sql'),
      'utf8'
    );
    assert.match(migrationSql, /CREATE TABLE IF NOT EXISTS public\.trip_budgets/);
    assert.match(migrationSql, /CREATE TABLE IF NOT EXISTS public\.trip_participants/);
    assert.match(migrationSql, /CREATE TABLE IF NOT EXISTS public\.trip_expenses/);
    assert.match(migrationSql, /CREATE TABLE IF NOT EXISTS public\.expense_settlements/);
    assert.match(migrationSql, /public\.is_trip_member\(trip_id\)/);
    assert.match(migrationSql, /public\.can_edit_trip\(trip_id\)/);
    assert.doesNotMatch(migrationSql, /public\.is_trip_member\([^)]*,/);
    assert.doesNotMatch(migrationSql, /public\.can_edit_trip\([^)]*,/);
    assert.match(migrationSql, /EXECUTE FUNCTION public\.handle_versioned_updated_at\(\)/);
    assert.doesNotMatch(migrationSql, /bump_version_and_updated_at/);
    assert.match(migrationSql, /sync_idempotency_entity_type_check/);
    assert.match(migrationSql, /'trip_expense'/);
    assert.match(migrationSql, /'expense_settlement'/);
    assert.match(migrationSql, /ALTER TABLE public\.trip_expenses REPLICA IDENTITY FULL/);
    assert.match(migrationSql, /enforce_trip_expense_quota/);
    assert.match(migrationSql, /upsert_trip_expense_versioned/);
    assert.match(migrationSql, /upsert_expense_settlement_versioned/);
    assert.match(migrationSql, /sync_idempotency_keys/);

    // Verify all Sprint 6 TanStack Query hooks use networkMode: 'always' so offline saves never hang
    const hooksSrc = readFileSync(resolve('src/features/expenses/hooks/use-expenses.ts'), 'utf8');
    const hookCount = (hooksSrc.match(/use(?:Query|Mutation)(?:<[^>]+>)?\(/g) ?? []).length;
    const alwaysCount = (hooksSrc.match(/networkMode:\s*'always'/g) ?? []).length;
    assert.ok(hookCount >= 10);
    assert.equal(alwaysCount, hookCount);
  });
});
