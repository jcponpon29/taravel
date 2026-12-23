import {
  localTravelStore,
  type LocalExpenseSettlementRecord,
  type LocalTripBudgetRecord,
  type LocalTripExpenseRecord,
  type LocalTripParticipantRecord,
} from '@/database/local-store';
import { scheduleTravelSync } from '@/database/sync-engine';
import { generateUuid } from '@/database/uuid';
import { EXPENSE_CATEGORIES, pickParticipantAvatar } from '@/features/expenses/constants';
import {
  computeSmartCategoryLimits,
  parseExpenseSplits,
  serializeExpenseSplits,
} from '@/features/expenses/expense-utils';
import {
  budgetLimitSchema,
  expenseFormSchema,
  participantFormSchema,
  settlementFormSchema,
  type BudgetLimitValues,
  type ExpenseFormInput,
  type ParticipantFormValues,
  type SettlementFormInput,
} from '@/features/expenses/schemas';
import type { BudgetCategoryKey, ExpenseCategory } from '@/types/database';

export interface TripExpenseBundle {
  budgets: LocalTripBudgetRecord[];
  participants: LocalTripParticipantRecord[];
  expenses: LocalTripExpenseRecord[];
  settlements: LocalExpenseSettlementRecord[];
}

export async function listTripExpenseBundleLocal(
  userId: string,
  tripId: string,
  ownerDisplayName?: string | null
): Promise<TripExpenseBundle> {
  const [budgets, existingParticipants, expenses, settlements] = await Promise.all([
    localTravelStore.listTripBudgets(tripId),
    localTravelStore.listTripParticipants(tripId),
    localTravelStore.listTripExpenses(tripId),
    localTravelStore.listExpenseSettlements(tripId),
  ]);

  let participants = existingParticipants;
  if (participants.length === 0) {
    const ownerParticipant = await ensureOwnerParticipantOfflineFirst(
      userId,
      tripId,
      ownerDisplayName
    );
    participants = [ownerParticipant];
  }

  return {
    budgets,
    participants,
    expenses,
    settlements,
  };
}

export async function ensureOwnerParticipantOfflineFirst(
  userId: string,
  tripId: string,
  ownerDisplayName?: string | null
): Promise<LocalTripParticipantRecord> {
  const existing = await localTravelStore.listTripParticipants(tripId);
  const owned = existing.find((p) => p.user_id === userId || p.is_trip_owner);
  if (owned) {
    return owned;
  }

  const now = new Date().toISOString();
  const cleanName = ownerDisplayName?.trim()
    ? ownerDisplayName.trim().split(/\s+/)[0].slice(0, 40)
    : 'You';
  const avatar = pickParticipantAvatar(0);

  const record: LocalTripParticipantRecord = {
    id: generateUuid(),
    trip_id: tripId,
    user_id: userId,
    display_name: cleanName,
    avatar_emoji: avatar.emoji,
    avatar_color: avatar.color,
    is_trip_owner: true,
    version: 1,
    deleted_at: null,
    created_at: now,
    updated_at: now,
    sync_status: 'pending',
  };

  await localTravelStore.upsertTripParticipant(record);
  await localTravelStore.enqueueOutbox({
    id: generateUuid(),
    user_id: userId,
    entity_type: 'trip_participant',
    entity_id: record.id,
    operation: 'upsert',
    payload_json: JSON.stringify(record),
    idempotency_key: generateUuid(),
    base_version: null,
    created_at: now,
    updated_at: now,
  });

  scheduleTravelSync(userId);
  return record;
}

export async function addTripParticipantOfflineFirst(
  userId: string,
  tripId: string,
  rawValues: ParticipantFormValues
): Promise<LocalTripParticipantRecord> {
  const values = participantFormSchema.parse(rawValues);
  const existing = await localTravelStore.listTripParticipants(tripId);
  if (existing.length >= 50) {
    throw new Error('Maximum 50 travelers per trip reached.');
  }

  const now = new Date().toISOString();
  const record: LocalTripParticipantRecord = {
    id: generateUuid(),
    trip_id: tripId,
    user_id: null,
    display_name: values.display_name,
    avatar_emoji: values.avatar_emoji,
    avatar_color: values.avatar_color,
    is_trip_owner: false,
    version: 1,
    deleted_at: null,
    created_at: now,
    updated_at: now,
    sync_status: 'pending',
  };

  await localTravelStore.upsertTripParticipant(record);
  await localTravelStore.enqueueOutbox({
    id: generateUuid(),
    user_id: userId,
    entity_type: 'trip_participant',
    entity_id: record.id,
    operation: 'upsert',
    payload_json: JSON.stringify(record),
    idempotency_key: generateUuid(),
    base_version: null,
    created_at: now,
    updated_at: now,
  });

  scheduleTravelSync(userId);
  return record;
}

export async function updateTripParticipantOfflineFirst(
  userId: string,
  participantId: string,
  rawValues: ParticipantFormValues
): Promise<LocalTripParticipantRecord> {
  const values = participantFormSchema.parse(rawValues);
  const existing = await localTravelStore.getTripParticipant(participantId);
  if (!existing || existing.deleted_at) {
    throw new Error('Traveler not found.');
  }

  const now = new Date().toISOString();
  const updated: LocalTripParticipantRecord = {
    ...existing,
    display_name: values.display_name,
    avatar_emoji: values.avatar_emoji,
    avatar_color: values.avatar_color,
    updated_at: now,
    sync_status: 'pending',
  };

  await localTravelStore.upsertTripParticipant(updated);
  await localTravelStore.enqueueOutbox({
    id: generateUuid(),
    user_id: userId,
    entity_type: 'trip_participant',
    entity_id: updated.id,
    operation: 'upsert',
    payload_json: JSON.stringify(updated),
    idempotency_key: generateUuid(),
    base_version: existing.version,
    created_at: now,
    updated_at: now,
  });

  scheduleTravelSync(userId);
  return updated;
}

export async function removeTripParticipantOfflineFirst(
  userId: string,
  tripId: string,
  participantId: string
): Promise<void> {
  const [participants, expenses, settlements] = await Promise.all([
    localTravelStore.listTripParticipants(tripId),
    localTravelStore.listTripExpenses(tripId),
    localTravelStore.listExpenseSettlements(tripId),
  ]);

  const target = participants.find((p) => p.id === participantId);
  if (!target) {
    return;
  }
  if (target.is_trip_owner || participants.length <= 1) {
    throw new Error('You cannot remove the trip owner from the squad.');
  }

  const usedInExpense = expenses.some(
    (expense) =>
      expense.paid_by_participant_id === participantId ||
      parseExpenseSplits(expense.splits_json).some((split) => split.participant_id === participantId)
  );
  const usedInSettlement = settlements.some(
    (s) => s.from_participant_id === participantId || s.to_participant_id === participantId
  );

  if (usedInExpense || usedInSettlement) {
    throw new Error(
      `${target.display_name} is linked to existing expenses or settlements. Reassign or remove those first.`
    );
  }

  const now = new Date().toISOString();
  const deleted: LocalTripParticipantRecord = {
    ...target,
    deleted_at: now,
    updated_at: now,
    sync_status: 'pending',
  };

  await localTravelStore.upsertTripParticipant(deleted);
  await localTravelStore.enqueueOutbox({
    id: generateUuid(),
    user_id: userId,
    entity_type: 'trip_participant',
    entity_id: deleted.id,
    operation: 'delete',
    payload_json: JSON.stringify(deleted),
    idempotency_key: generateUuid(),
    base_version: target.version,
    created_at: now,
    updated_at: now,
  });

  scheduleTravelSync(userId);
}

export async function createExpenseOfflineFirst(
  userId: string,
  tripId: string,
  rawInput: ExpenseFormInput
): Promise<LocalTripExpenseRecord> {
  const values = expenseFormSchema.parse(rawInput);
  const existing = await localTravelStore.listTripExpenses(tripId);
  if (existing.length >= 1000) {
    throw new Error('Maximum 1,000 expenses per trip reached.');
  }

  const now = new Date().toISOString();
  const record: LocalTripExpenseRecord = {
    id: generateUuid(),
    trip_id: tripId,
    created_by: userId,
    itinerary_item_id: values.itinerary_item_id || null,
    title: values.title,
    category: values.category,
    amount_cents: values.amount_cents,
    currency: values.currency,
    exchange_rate: values.exchange_rate,
    converted_amount_cents: values.converted_amount_cents,
    expense_date: values.expense_date,
    paid_by_participant_id: values.paid_by_participant_id,
    split_type: values.split_type,
    splits_json: serializeExpenseSplits(values.splits),
    payment_method: values.payment_method,
    notes: values.notes || null,
    version: 1,
    deleted_at: null,
    created_at: now,
    updated_at: now,
    sync_status: 'pending',
  };

  await localTravelStore.upsertTripExpense(record);
  await localTravelStore.enqueueOutbox({
    id: generateUuid(),
    user_id: userId,
    entity_type: 'trip_expense',
    entity_id: record.id,
    operation: 'upsert',
    payload_json: JSON.stringify(record),
    idempotency_key: generateUuid(),
    base_version: null,
    created_at: now,
    updated_at: now,
  });

  scheduleTravelSync(userId);
  return record;
}

export async function updateExpenseOfflineFirst(
  userId: string,
  expenseId: string,
  rawInput: ExpenseFormInput
): Promise<LocalTripExpenseRecord> {
  const values = expenseFormSchema.parse(rawInput);
  const existing = await localTravelStore.getTripExpense(expenseId);
  if (!existing || existing.deleted_at) {
    throw new Error('Expense not found.');
  }

  const now = new Date().toISOString();
  const updated: LocalTripExpenseRecord = {
    ...existing,
    itinerary_item_id: values.itinerary_item_id ?? existing.itinerary_item_id,
    title: values.title,
    category: values.category,
    amount_cents: values.amount_cents,
    currency: values.currency,
    exchange_rate: values.exchange_rate,
    converted_amount_cents: values.converted_amount_cents,
    expense_date: values.expense_date,
    paid_by_participant_id: values.paid_by_participant_id,
    split_type: values.split_type,
    splits_json: serializeExpenseSplits(values.splits),
    payment_method: values.payment_method,
    notes: values.notes || null,
    updated_at: now,
    sync_status: 'pending',
  };

  await localTravelStore.upsertTripExpense(updated);
  await localTravelStore.enqueueOutbox({
    id: generateUuid(),
    user_id: userId,
    entity_type: 'trip_expense',
    entity_id: updated.id,
    operation: 'upsert',
    payload_json: JSON.stringify(updated),
    idempotency_key: generateUuid(),
    base_version: existing.version,
    created_at: now,
    updated_at: now,
  });

  scheduleTravelSync(userId);
  return updated;
}

export async function deleteExpenseOfflineFirst(
  userId: string,
  expenseId: string
): Promise<void> {
  const existing = await localTravelStore.getTripExpense(expenseId);
  if (!existing || existing.deleted_at) {
    return;
  }

  const now = new Date().toISOString();
  const deleted: LocalTripExpenseRecord = {
    ...existing,
    deleted_at: now,
    updated_at: now,
    sync_status: 'pending',
  };

  await localTravelStore.upsertTripExpense(deleted);
  await localTravelStore.enqueueOutbox({
    id: generateUuid(),
    user_id: userId,
    entity_type: 'trip_expense',
    entity_id: deleted.id,
    operation: 'delete',
    payload_json: JSON.stringify(deleted),
    idempotency_key: generateUuid(),
    base_version: existing.version,
    created_at: now,
    updated_at: now,
  });

  scheduleTravelSync(userId);
}

export async function upsertTripBudgetOfflineFirst(
  userId: string,
  tripId: string,
  rawValues: BudgetLimitValues
): Promise<LocalTripBudgetRecord> {
  const values = budgetLimitSchema.parse(rawValues);
  const existing = await localTravelStore.getTripBudgetByCategory(tripId, values.category);
  const now = new Date().toISOString();

  const record: LocalTripBudgetRecord = {
    id: existing?.id ?? generateUuid(),
    trip_id: tripId,
    category: values.category,
    limit_cents: values.limit_cents,
    currency: values.currency,
    alert_threshold_pct: values.alert_threshold_pct,
    version: existing?.version ?? 1,
    deleted_at: values.limit_cents <= 0 ? now : null,
    created_at: existing?.created_at ?? now,
    updated_at: now,
    sync_status: 'pending',
  };

  await localTravelStore.upsertTripBudget(record);
  await localTravelStore.enqueueOutbox({
    id: generateUuid(),
    user_id: userId,
    entity_type: 'trip_budget',
    entity_id: record.id,
    operation: record.deleted_at ? 'delete' : 'upsert',
    payload_json: JSON.stringify(record),
    idempotency_key: generateUuid(),
    base_version: existing ? existing.version : null,
    created_at: now,
    updated_at: now,
  });

  scheduleTravelSync(userId);
  return record;
}

export async function saveTripBudgetPlanOfflineFirst(
  userId: string,
  tripId: string,
  currency: string,
  plan: {
    overallLimitCents: number;
    alertThresholdPct: number;
    categoryLimits: Partial<Record<ExpenseCategory, number>>;
    autoAllocateSmart?: boolean;
  }
): Promise<LocalTripBudgetRecord[]> {
  const normalizedCurrency = currency.toUpperCase();
  const threshold = Math.max(10, Math.min(100, Math.round(plan.alertThresholdPct || 80)));

  const categoryCaps: Partial<Record<ExpenseCategory, number>> =
    plan.autoAllocateSmart && plan.overallLimitCents > 0
      ? computeSmartCategoryLimits(plan.overallLimitCents)
      : plan.categoryLimits;

  const keys: BudgetCategoryKey[] = ['overall', ...EXPENSE_CATEGORIES.map((c) => c.id)];
  const saved: LocalTripBudgetRecord[] = [];

  for (const key of keys) {
    const limitCents =
      key === 'overall'
        ? Math.max(0, Math.round(plan.overallLimitCents))
        : Math.max(0, Math.round(categoryCaps[key] ?? 0));

    const existing = await localTravelStore.getTripBudgetByCategory(tripId, key);
    if (!existing && limitCents <= 0) {
      continue;
    }

    const updated = await upsertTripBudgetOfflineFirst(userId, tripId, {
      category: key,
      limit_cents: limitCents,
      currency: normalizedCurrency,
      alert_threshold_pct: threshold,
    });
    saved.push(updated);
  }

  return saved;
}

export async function recordSettlementOfflineFirst(
  userId: string,
  tripId: string,
  rawInput: SettlementFormInput
): Promise<LocalExpenseSettlementRecord> {
  const values = settlementFormSchema.parse(rawInput);
  const existing = await localTravelStore.listExpenseSettlements(tripId);
  if (existing.length >= 500) {
    throw new Error('Maximum 500 settlements per trip reached.');
  }

  const now = new Date().toISOString();
  const record: LocalExpenseSettlementRecord = {
    id: generateUuid(),
    trip_id: tripId,
    created_by: userId,
    from_participant_id: values.from_participant_id,
    to_participant_id: values.to_participant_id,
    amount_cents: values.amount_cents,
    currency: values.currency,
    settlement_date: values.settlement_date,
    payment_method: values.payment_method,
    notes: values.notes || null,
    version: 1,
    deleted_at: null,
    created_at: now,
    updated_at: now,
    sync_status: 'pending',
  };

  await localTravelStore.upsertExpenseSettlement(record);
  await localTravelStore.enqueueOutbox({
    id: generateUuid(),
    user_id: userId,
    entity_type: 'expense_settlement',
    entity_id: record.id,
    operation: 'upsert',
    payload_json: JSON.stringify(record),
    idempotency_key: generateUuid(),
    base_version: null,
    created_at: now,
    updated_at: now,
  });

  scheduleTravelSync(userId);
  return record;
}

export async function deleteSettlementOfflineFirst(
  userId: string,
  settlementId: string
): Promise<void> {
  const existing = await localTravelStore.getExpenseSettlement(settlementId);
  if (!existing || existing.deleted_at) {
    return;
  }

  const now = new Date().toISOString();
  const deleted: LocalExpenseSettlementRecord = {
    ...existing,
    deleted_at: now,
    updated_at: now,
    sync_status: 'pending',
  };

  await localTravelStore.upsertExpenseSettlement(deleted);
  await localTravelStore.enqueueOutbox({
    id: generateUuid(),
    user_id: userId,
    entity_type: 'expense_settlement',
    entity_id: deleted.id,
    operation: 'delete',
    payload_json: JSON.stringify(deleted),
    idempotency_key: generateUuid(),
    base_version: existing.version,
    created_at: now,
    updated_at: now,
  });

  scheduleTravelSync(userId);
}
