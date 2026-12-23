import {
  extractItinerarySnapshotJson,
  extractTripSnapshotJson,
  parseSnapshotJson,
  threeWayMergeItineraryItem,
  threeWayMergeTrip,
} from '@/database/conflict-resolver';
import {
  localTravelStore,
  type LocalExpenseSettlementRecord,
  type LocalItineraryItemRecord,
  type LocalTripBudgetRecord,
  type LocalTripExpenseRecord,
  type LocalTripParticipantRecord,
  type LocalTripRecord,
  type LocalVisitedProvinceRecord,
} from '@/database/local-store';
import {
  getPowerSyncRuntimeInfo,
  mirrorPowerSyncSnapshotToLocalStore,
} from '@/database/powersync/powersync-manager';
import {
  computeDeltaCursor,
  computeReconnectJitterMs,
  computeSyncBackoffMs,
  isRetryableSyncError,
  isRpcMissingError,
  SYNC_MAX_RETRIES,
  SYNC_PULL_PAGE_SIZE,
  SYNC_PUSH_BATCH_SIZE,
  type OutboxMutation,
} from '@/database/sync-utils';
import { generateUuid } from '@/database/uuid';
import type { DateOverflowStrategy } from '@/features/trips/date-utils';
import { queryClient } from '@/services/query-client';
import { supabase } from '@/services/supabase';
import { useAuthStore } from '@/stores/auth-store';
import { useSyncStore } from '@/stores/sync-store';
import type {
  ExpenseSettlement,
  ItineraryItem,
  Trip,
  TripBudget,
  TripExpense,
  TripParticipant,
  VisitedProvince,
} from '@/types/database';

const TRIP_COLUMNS =
  'id, owner_id, title, destination, destination_region, destination_country, start_date, end_date, cover_theme, cover_emoji, currency, travelers_count, notes, version, deleted_at, created_at, updated_at' as const;

const ITINERARY_COLUMNS =
  'id, trip_id, created_by, day_date, start_time, title, category, location_name, notes, estimated_cost, booking_ref, is_completed, sort_order, version, deleted_at, created_at, updated_at' as const;

const TRIP_MEMBER_COLUMNS = 'id, trip_id, user_id, role, joined_at' as const;

const VISITED_PROVINCE_COLUMNS =
  'id, user_id, province_code, country_code, province_name, island_group, status, first_visited_at, last_visited_at, visit_count, rating, notes, version, deleted_at, created_at, updated_at' as const;

const TRIP_BUDGET_COLUMNS =
  'id, trip_id, category, limit_cents, currency, alert_threshold_pct, version, deleted_at, created_at, updated_at' as const;

const TRIP_PARTICIPANT_COLUMNS =
  'id, trip_id, user_id, display_name, avatar_emoji, avatar_color, is_trip_owner, version, deleted_at, created_at, updated_at' as const;

const TRIP_EXPENSE_COLUMNS =
  'id, trip_id, created_by, itinerary_item_id, title, category, amount_cents, currency, exchange_rate, converted_amount_cents, expense_date, paid_by_participant_id, split_type, splits_json, payment_method, notes, version, deleted_at, created_at, updated_at' as const;

const EXPENSE_SETTLEMENT_COLUMNS =
  'id, trip_id, created_by, from_participant_id, to_participant_id, amount_cents, currency, settlement_date, payment_method, notes, version, deleted_at, created_at, updated_at' as const;

const OUTBOX_ENTITY_PRIORITY: Record<OutboxMutation['entity_type'], number> = {
  trip: 0,
  trip_participant: 1,
  trip_budget: 2,
  itinerary_item: 3,
  trip_expense: 4,
  expense_settlement: 5,
  visited_province: 6,
};

function isMissingRelationError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const err = error as { code?: string; message?: string };
  if (err.code === '42P01' || err.code === 'PGRST205') {
    return true;
  }
  const msg = (err.message ?? '').toLowerCase();
  return msg.includes('could not find the table') || msg.includes('does not exist');
}

interface ShiftDatesPayload {
  tripId: string;
  startDate: string;
  endDate: string;
  shiftItems: boolean;
  overflowStrategy: DateOverflowStrategy;
}

type PushOutcome = 'applied' | 'auto_merged' | 'conflict';

const activeSyncByUser = new Map<string, Promise<void>>();
let debouncedSyncTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectJitterTimer: ReturnType<typeof setTimeout> | null = null;

function tripsPullCursorKey(userId: string): string {
  return `last_trips_pull:${userId}`;
}

function itineraryPullCursorKey(userId: string): string {
  return `last_itinerary_pull:${userId}`;
}

function visitedProvincesPullCursorKey(userId: string): string {
  return `last_visited_provinces_pull:${userId}`;
}

function budgetsPullCursorKey(userId: string): string {
  return `last_trip_budgets_pull:${userId}`;
}

function participantsPullCursorKey(userId: string): string {
  return `last_trip_participants_pull:${userId}`;
}

function expensesPullCursorKey(userId: string): string {
  return `last_trip_expenses_pull:${userId}`;
}

function settlementsPullCursorKey(userId: string): string {
  return `last_expense_settlements_pull:${userId}`;
}

export async function refreshLocalSyncCounters(userId: string): Promise<void> {
  const runtime = getPowerSyncRuntimeInfo();
  const [pendingCount, conflictCount] = await Promise.all([
    localTravelStore.countPendingOutbox(userId),
    localTravelStore.countConflicts(userId),
  ]);
  const store = useSyncStore.getState();
  store.setPowerSyncRuntime({
    driver: runtime.driver,
    configured: runtime.configured,
    nativeReady: runtime.nativeReady,
  });
  store.setSyncStats({ pendingCount, conflictCount });
}

async function handleTripConflict(
  userId: string,
  localTrip: LocalTripRecord,
  serverTrip: Trip
): Promise<'auto_merged' | 'conflict'> {
  const base = parseSnapshotJson<Trip>(localTrip.base_snapshot_json);
  const merge = threeWayMergeTrip(base, localTrip, serverTrip);
  const now = new Date().toISOString();

  if (!merge.hasConflict) {
    const mergedRecord: LocalTripRecord = {
      ...merge.merged,
      version: serverTrip.version,
      updated_at: now,
      sync_status: 'pending',
      base_snapshot_json: extractTripSnapshotJson(serverTrip),
    };
    await localTravelStore.upsertTrip(mergedRecord);
    await localTravelStore.enqueueOutbox({
      id: generateUuid(),
      user_id: userId,
      entity_type: 'trip',
      entity_id: mergedRecord.id,
      operation: mergedRecord.deleted_at ? 'delete' : 'upsert',
      payload_json: JSON.stringify(mergedRecord),
      idempotency_key: generateUuid(),
      base_version: serverTrip.version,
      override_base_version: true,
      created_at: now,
      updated_at: now,
    });
    return 'auto_merged';
  }

  await localTravelStore.upsertTrip({
    ...localTrip,
    sync_status: 'conflict',
  });
  await localTravelStore.upsertConflict({
    id: generateUuid(),
    user_id: userId,
    entity_type: 'trip',
    entity_id: serverTrip.id,
    trip_id: serverTrip.id,
    entity_title: localTrip.title || serverTrip.title,
    base_json: localTrip.base_snapshot_json ?? null,
    local_json: JSON.stringify(localTrip),
    server_json: JSON.stringify(serverTrip),
    conflicting_fields_json: JSON.stringify(merge.conflicts),
    status: 'open',
    resolution_strategy: null,
    detected_at: now,
    resolved_at: null,
  });
  return 'conflict';
}

async function handleItineraryConflict(
  userId: string,
  localItem: LocalItineraryItemRecord,
  serverItem: ItineraryItem
): Promise<'auto_merged' | 'conflict'> {
  const base = parseSnapshotJson<ItineraryItem>(localItem.base_snapshot_json);
  const merge = threeWayMergeItineraryItem(base, localItem, serverItem);
  const now = new Date().toISOString();

  if (!merge.hasConflict) {
    const mergedRecord: LocalItineraryItemRecord = {
      ...merge.merged,
      version: serverItem.version,
      updated_at: now,
      sync_status: 'pending',
      base_snapshot_json: extractItinerarySnapshotJson(serverItem),
    };
    await localTravelStore.upsertItineraryItem(mergedRecord);
    await localTravelStore.enqueueOutbox({
      id: generateUuid(),
      user_id: userId,
      entity_type: 'itinerary_item',
      entity_id: mergedRecord.id,
      operation: mergedRecord.deleted_at ? 'delete' : 'upsert',
      payload_json: JSON.stringify(mergedRecord),
      idempotency_key: generateUuid(),
      base_version: serverItem.version,
      override_base_version: true,
      created_at: now,
      updated_at: now,
    });
    return 'auto_merged';
  }

  await localTravelStore.upsertItineraryItem({
    ...localItem,
    sync_status: 'conflict',
  });
  await localTravelStore.upsertConflict({
    id: generateUuid(),
    user_id: userId,
    entity_type: 'itinerary_item',
    entity_id: serverItem.id,
    trip_id: serverItem.trip_id,
    entity_title: localItem.title || serverItem.title,
    base_json: localItem.base_snapshot_json ?? null,
    local_json: JSON.stringify(localItem),
    server_json: JSON.stringify(serverItem),
    conflicting_fields_json: JSON.stringify(merge.conflicts),
    status: 'open',
    resolution_strategy: null,
    detected_at: now,
    resolved_at: null,
  });
  return 'conflict';
}

async function pushSingleMutation(userId: string, mutation: OutboxMutation): Promise<PushOutcome> {
  if (mutation.entity_type === 'trip') {
    if (mutation.operation === 'shift_dates') {
      const payload = JSON.parse(mutation.payload_json) as ShiftDatesPayload;
      const { data, error } = await supabase.rpc('shift_trip_dates', {
        p_trip_id: payload.tripId,
        p_new_start_date: payload.startDate,
        p_new_end_date: payload.endDate,
        p_shift_items: payload.shiftItems,
        p_overflow_strategy: payload.overflowStrategy,
      });

      if (error) {
        throw error;
      }

      if (data) {
        await localTravelStore.upsertTrip({
          ...data,
          sync_status: 'synced',
          base_snapshot_json: extractTripSnapshotJson(data),
        });
      }
      return 'applied';
    }

    const trip = JSON.parse(mutation.payload_json) as Trip;
    const tripPayload: Record<string, unknown> = {
      id: trip.id,
      owner_id: trip.owner_id,
      title: trip.title,
      destination: trip.destination,
      destination_region: trip.destination_region,
      destination_country: trip.destination_country,
      start_date: trip.start_date,
      end_date: trip.end_date,
      cover_theme: trip.cover_theme,
      cover_emoji: trip.cover_emoji,
      currency: trip.currency,
      travelers_count: trip.travelers_count,
      notes: trip.notes,
      deleted_at: trip.deleted_at,
    };

    const rpcRes = await supabase.rpc('upsert_trip_versioned', {
      p_payload: tripPayload,
      p_expected_version: mutation.base_version,
      p_idempotency_key: mutation.idempotency_key,
    });

    if (rpcRes.error) {
      if (!isRpcMissingError(rpcRes.error)) {
        throw rpcRes.error;
      }

      // Graceful fallback when migration 000005 hasn't been pushed to remote yet
      const { data, error } = await supabase
        .from('trips')
        .upsert(
          {
            id: trip.id,
            owner_id: trip.owner_id,
            title: trip.title,
            destination: trip.destination,
            destination_region: trip.destination_region,
            destination_country: trip.destination_country,
            start_date: trip.start_date,
            end_date: trip.end_date,
            cover_theme: trip.cover_theme,
            cover_emoji: trip.cover_emoji,
            currency: trip.currency,
            travelers_count: trip.travelers_count,
            notes: trip.notes,
            deleted_at: trip.deleted_at,
          },
          { onConflict: 'id' }
        )
        .select(TRIP_COLUMNS)
        .single();

      if (error) {
        throw error;
      }

      if (data) {
        await localTravelStore.upsertTrip({
          ...data,
          sync_status: 'synced',
          base_snapshot_json: extractTripSnapshotJson(data),
        });
      }
      return 'applied';
    }

    const result = rpcRes.data;
    if (result?.status === 'conflict' && result.trip) {
      const localTrip =
        (await localTravelStore.getTrip(userId, trip.id)) ?? {
          ...trip,
          sync_status: 'pending' as const,
        };
      return handleTripConflict(userId, localTrip, result.trip);
    }

    if (result?.trip) {
      await localTravelStore.upsertTrip({
        ...result.trip,
        sync_status: 'synced',
        base_snapshot_json: extractTripSnapshotJson(result.trip),
      });
    }
    return 'applied';
  }

  if (mutation.entity_type === 'visited_province') {
    const province = JSON.parse(mutation.payload_json) as VisitedProvince;
    const provincePayload: Record<string, unknown> = {
      id: province.id,
      user_id: province.user_id,
      province_code: province.province_code,
      country_code: province.country_code,
      province_name: province.province_name,
      island_group: province.island_group,
      status: province.status,
      first_visited_at: province.first_visited_at,
      last_visited_at: province.last_visited_at,
      visit_count: province.visit_count,
      rating: province.rating,
      notes: province.notes,
      deleted_at: province.deleted_at,
    };

    const rpcRes = await supabase.rpc('upsert_visited_province_versioned', {
      p_payload: provincePayload,
      p_expected_version: mutation.base_version,
      p_idempotency_key: mutation.idempotency_key,
    });

    if (rpcRes.error) {
      if (isMissingRelationError(rpcRes.error)) {
        return 'applied';
      }
      if (!isRpcMissingError(rpcRes.error)) {
        throw rpcRes.error;
      }

      const { data, error } = await supabase
        .from('visited_provinces')
        .upsert(
          {
            id: province.id,
            user_id: province.user_id,
            province_code: province.province_code,
            country_code: province.country_code,
            province_name: province.province_name,
            island_group: province.island_group,
            status: province.status,
            first_visited_at: province.first_visited_at,
            last_visited_at: province.last_visited_at,
            visit_count: province.visit_count,
            rating: province.rating,
            notes: province.notes,
            deleted_at: province.deleted_at,
          },
          { onConflict: 'user_id,province_code' }
        )
        .select(VISITED_PROVINCE_COLUMNS)
        .single();

      if (error) {
        if (isMissingRelationError(error)) {
          return 'applied';
        }
        throw error;
      }

      if (data) {
        await localTravelStore.upsertVisitedProvince({
          ...data,
          sync_status: 'synced',
        });
      }
      return 'applied';
    }

    if (rpcRes.data?.province) {
      await localTravelStore.upsertVisitedProvince({
        ...rpcRes.data.province,
        sync_status: 'synced',
      });
    }
    return 'applied';
  }

  if (mutation.entity_type === 'trip_budget') {
    const budget = JSON.parse(mutation.payload_json) as TripBudget;
    const budgetPayload: Record<string, unknown> = {
      id: budget.id,
      trip_id: budget.trip_id,
      category: budget.category,
      limit_cents: budget.limit_cents,
      currency: budget.currency,
      alert_threshold_pct: budget.alert_threshold_pct,
      deleted_at: budget.deleted_at,
    };

    const rpcRes = await supabase.rpc('upsert_trip_budget_versioned', {
      p_payload: budgetPayload,
      p_expected_version: mutation.base_version,
      p_idempotency_key: mutation.idempotency_key,
    });

    if (rpcRes.error) {
      if (isMissingRelationError(rpcRes.error)) {
        return 'applied';
      }
      if (!isRpcMissingError(rpcRes.error)) {
        throw rpcRes.error;
      }

      const { data, error } = await supabase
        .from('trip_budgets')
        .upsert(
          {
            id: budget.id,
            trip_id: budget.trip_id,
            category: budget.category,
            limit_cents: budget.limit_cents,
            currency: budget.currency,
            alert_threshold_pct: budget.alert_threshold_pct,
            deleted_at: budget.deleted_at,
          },
          { onConflict: 'trip_id,category' }
        )
        .select(TRIP_BUDGET_COLUMNS)
        .single();

      if (error) {
        if (isMissingRelationError(error)) {
          return 'applied';
        }
        throw error;
      }
      if (data) {
        await localTravelStore.upsertTripBudget({ ...data, sync_status: 'synced' });
      }
      return 'applied';
    }

    if (rpcRes.data?.budget) {
      await localTravelStore.upsertTripBudget({ ...rpcRes.data.budget, sync_status: 'synced' });
    }
    return 'applied';
  }

  if (mutation.entity_type === 'trip_participant') {
    const participant = JSON.parse(mutation.payload_json) as TripParticipant;
    const participantPayload: Record<string, unknown> = {
      id: participant.id,
      trip_id: participant.trip_id,
      user_id: participant.user_id,
      display_name: participant.display_name,
      avatar_emoji: participant.avatar_emoji,
      avatar_color: participant.avatar_color,
      is_trip_owner: participant.is_trip_owner,
      deleted_at: participant.deleted_at,
    };

    const rpcRes = await supabase.rpc('upsert_trip_participant_versioned', {
      p_payload: participantPayload,
      p_expected_version: mutation.base_version,
      p_idempotency_key: mutation.idempotency_key,
    });

    if (rpcRes.error) {
      if (isMissingRelationError(rpcRes.error)) {
        return 'applied';
      }
      if (!isRpcMissingError(rpcRes.error)) {
        throw rpcRes.error;
      }

      const { data, error } = await supabase
        .from('trip_participants')
        .upsert(
          {
            id: participant.id,
            trip_id: participant.trip_id,
            user_id: participant.user_id,
            display_name: participant.display_name,
            avatar_emoji: participant.avatar_emoji,
            avatar_color: participant.avatar_color,
            is_trip_owner: participant.is_trip_owner,
            deleted_at: participant.deleted_at,
          },
          { onConflict: 'id' }
        )
        .select(TRIP_PARTICIPANT_COLUMNS)
        .single();

      if (error) {
        if (isMissingRelationError(error)) {
          return 'applied';
        }
        throw error;
      }
      if (data) {
        await localTravelStore.upsertTripParticipant({ ...data, sync_status: 'synced' });
      }
      return 'applied';
    }

    if (rpcRes.data?.participant) {
      await localTravelStore.upsertTripParticipant({
        ...rpcRes.data.participant,
        sync_status: 'synced',
      });
    }
    return 'applied';
  }

  if (mutation.entity_type === 'trip_expense') {
    const expense = JSON.parse(mutation.payload_json) as TripExpense;
    const expensePayload: Record<string, unknown> = {
      id: expense.id,
      trip_id: expense.trip_id,
      created_by: expense.created_by,
      itinerary_item_id: expense.itinerary_item_id,
      title: expense.title,
      category: expense.category,
      amount_cents: expense.amount_cents,
      currency: expense.currency,
      exchange_rate: expense.exchange_rate,
      converted_amount_cents: expense.converted_amount_cents,
      expense_date: expense.expense_date,
      paid_by_participant_id: expense.paid_by_participant_id,
      split_type: expense.split_type,
      splits_json: expense.splits_json,
      payment_method: expense.payment_method,
      notes: expense.notes,
      deleted_at: expense.deleted_at,
    };

    const rpcRes = await supabase.rpc('upsert_trip_expense_versioned', {
      p_payload: expensePayload,
      p_expected_version: mutation.base_version,
      p_idempotency_key: mutation.idempotency_key,
    });

    if (rpcRes.error) {
      if (isMissingRelationError(rpcRes.error)) {
        return 'applied';
      }
      if (!isRpcMissingError(rpcRes.error)) {
        throw rpcRes.error;
      }

      const { data, error } = await supabase
        .from('trip_expenses')
        .upsert(
          {
            id: expense.id,
            trip_id: expense.trip_id,
            created_by: expense.created_by,
            itinerary_item_id: expense.itinerary_item_id,
            title: expense.title,
            category: expense.category,
            amount_cents: expense.amount_cents,
            currency: expense.currency,
            exchange_rate: expense.exchange_rate,
            converted_amount_cents: expense.converted_amount_cents,
            expense_date: expense.expense_date,
            paid_by_participant_id: expense.paid_by_participant_id,
            split_type: expense.split_type,
            splits_json: expense.splits_json,
            payment_method: expense.payment_method,
            notes: expense.notes,
            deleted_at: expense.deleted_at,
          },
          { onConflict: 'id' }
        )
        .select(TRIP_EXPENSE_COLUMNS)
        .single();

      if (error) {
        if (isMissingRelationError(error)) {
          return 'applied';
        }
        throw error;
      }
      if (data) {
        await localTravelStore.upsertTripExpense({ ...data, sync_status: 'synced' });
      }
      return 'applied';
    }

    if (rpcRes.data?.expense) {
      await localTravelStore.upsertTripExpense({ ...rpcRes.data.expense, sync_status: 'synced' });
    }
    return 'applied';
  }

  if (mutation.entity_type === 'expense_settlement') {
    const settlement = JSON.parse(mutation.payload_json) as ExpenseSettlement;
    const settlementPayload: Record<string, unknown> = {
      id: settlement.id,
      trip_id: settlement.trip_id,
      created_by: settlement.created_by,
      from_participant_id: settlement.from_participant_id,
      to_participant_id: settlement.to_participant_id,
      amount_cents: settlement.amount_cents,
      currency: settlement.currency,
      settlement_date: settlement.settlement_date,
      payment_method: settlement.payment_method,
      notes: settlement.notes,
      deleted_at: settlement.deleted_at,
    };

    const rpcRes = await supabase.rpc('upsert_expense_settlement_versioned', {
      p_payload: settlementPayload,
      p_expected_version: mutation.base_version,
      p_idempotency_key: mutation.idempotency_key,
    });

    if (rpcRes.error) {
      if (isMissingRelationError(rpcRes.error)) {
        return 'applied';
      }
      if (!isRpcMissingError(rpcRes.error)) {
        throw rpcRes.error;
      }

      const { data, error } = await supabase
        .from('expense_settlements')
        .upsert(
          {
            id: settlement.id,
            trip_id: settlement.trip_id,
            created_by: settlement.created_by,
            from_participant_id: settlement.from_participant_id,
            to_participant_id: settlement.to_participant_id,
            amount_cents: settlement.amount_cents,
            currency: settlement.currency,
            settlement_date: settlement.settlement_date,
            payment_method: settlement.payment_method,
            notes: settlement.notes,
            deleted_at: settlement.deleted_at,
          },
          { onConflict: 'id' }
        )
        .select(EXPENSE_SETTLEMENT_COLUMNS)
        .single();

      if (error) {
        if (isMissingRelationError(error)) {
          return 'applied';
        }
        throw error;
      }
      if (data) {
        await localTravelStore.upsertExpenseSettlement({ ...data, sync_status: 'synced' });
      }
      return 'applied';
    }

    if (rpcRes.data?.settlement) {
      await localTravelStore.upsertExpenseSettlement({
        ...rpcRes.data.settlement,
        sync_status: 'synced',
      });
    }
    return 'applied';
  }

  // Itinerary item mutation (upsert or soft-delete tombstone)
  const item = JSON.parse(mutation.payload_json) as ItineraryItem;
  const itemPayload: Record<string, unknown> = {
    id: item.id,
    trip_id: item.trip_id,
    created_by: item.created_by,
    day_date: item.day_date,
    start_time: item.start_time,
    title: item.title,
    category: item.category,
    location_name: item.location_name,
    notes: item.notes,
    estimated_cost: item.estimated_cost,
    booking_ref: item.booking_ref,
    is_completed: item.is_completed,
    sort_order: item.sort_order,
    deleted_at: item.deleted_at,
  };

  const rpcRes = await supabase.rpc('upsert_itinerary_item_versioned', {
    p_payload: itemPayload,
    p_expected_version: mutation.base_version,
    p_idempotency_key: mutation.idempotency_key,
  });

  if (rpcRes.error) {
    if (!isRpcMissingError(rpcRes.error)) {
      throw rpcRes.error;
    }

    const { data, error } = await supabase
      .from('itinerary_items')
      .upsert(
        {
          id: item.id,
          trip_id: item.trip_id,
          created_by: item.created_by,
          day_date: item.day_date,
          start_time: item.start_time,
          title: item.title,
          category: item.category,
          location_name: item.location_name,
          notes: item.notes,
          estimated_cost: item.estimated_cost,
          booking_ref: item.booking_ref,
          is_completed: item.is_completed,
          sort_order: item.sort_order,
          deleted_at: item.deleted_at,
        },
        { onConflict: 'id' }
      )
      .select(ITINERARY_COLUMNS)
      .single();

    if (error) {
      throw error;
    }

    if (data) {
      await localTravelStore.upsertItineraryItem({
        ...data,
        sync_status: 'synced',
        base_snapshot_json: extractItinerarySnapshotJson(data),
      });
    }
    return 'applied';
  }

  const result = rpcRes.data;
  if (result?.status === 'conflict' && result.item) {
    const localItem =
      (await localTravelStore.getItineraryItem(item.id)) ?? {
        ...item,
        sync_status: 'pending' as const,
      };
    return handleItineraryConflict(userId, localItem, result.item);
  }

  if (result?.item) {
    await localTravelStore.upsertItineraryItem({
      ...result.item,
      sync_status: 'synced',
      base_snapshot_json: extractItinerarySnapshotJson(result.item),
    });
  }
  return 'applied';
}

async function pushPendingOutbox(
  userId: string
): Promise<{ pushedAny: boolean; needsSecondPass: boolean; lastError: string | null }> {
  const nowMs = Date.now();
  const dueMutations = await localTravelStore.getDueOutboxMutations(
    userId,
    nowMs,
    SYNC_PUSH_BATCH_SIZE
  );

  // Push entities in FK dependency order (`trip` -> `trip_participant` -> `trip_budget` -> `itinerary_item` -> `trip_expense` -> `expense_settlement`)
  const ordered = [...dueMutations].sort((a, b) => {
    const rankA = OUTBOX_ENTITY_PRIORITY[a.entity_type] ?? 10;
    const rankB = OUTBOX_ENTITY_PRIORITY[b.entity_type] ?? 10;
    if (rankA !== rankB) {
      return rankA - rankB;
    }
    return a.created_at.localeCompare(b.created_at);
  });

  let pushedAny = false;
  let needsSecondPass = false;
  let lastError: string | null = null;

  for (const mutation of ordered) {
    try {
      const outcome = await pushSingleMutation(userId, mutation);
      if (outcome === 'applied' || outcome === 'conflict') {
        await localTravelStore.removeOutboxMutation(mutation.id);
      } else if (outcome === 'auto_merged') {
        // Outbox entry was already updated in place with server's version — push it next pass
        needsSecondPass = true;
      }
      pushedAny = true;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Sync push failed';
      lastError = message;
      const nextAttempts = mutation.attempts + 1;

      if (!isRetryableSyncError(error) || nextAttempts >= SYNC_MAX_RETRIES) {
        // Avoid infinite retry loops on non-retryable schema/permission errors
        await localTravelStore.removeOutboxMutation(mutation.id);
      } else {
        const delayMs = computeSyncBackoffMs(nextAttempts);
        await localTravelStore.markOutboxRetry(
          mutation.id,
          nextAttempts,
          Date.now() + delayMs,
          message
        );
      }
    }
  }

  return { pushedAny, needsSecondPass, lastError };
}

async function pullRemoteDeltas(userId: string): Promise<boolean> {
  let receivedChanges = false;
  const maxPages = 5;

  // 0. Pull trip memberships so shared trips are accessible offline
  const memberRes = await supabase
    .from('trip_members')
    .select(TRIP_MEMBER_COLUMNS)
    .eq('user_id', userId)
    .limit(500);
  if (!memberRes.error && memberRes.data && memberRes.data.length > 0) {
    await localTravelStore.upsertTripMembersBatch(memberRes.data);
  }

  // 1. Pull trips delta (bounded pages, explicit columns)
  const lastTripsPull = await localTravelStore.getMetadata(tripsPullCursorKey(userId));
  let tripCursor = computeDeltaCursor(lastTripsPull);
  let latestTripUpdatedAt = lastTripsPull;

  for (let page = 0; page < maxPages; page += 1) {
    let query = supabase
      .from('trips')
      .select(TRIP_COLUMNS)
      .order('updated_at', { ascending: true })
      .order('id', { ascending: true })
      .limit(SYNC_PULL_PAGE_SIZE);

    if (tripCursor) {
      query = query.gte('updated_at', tripCursor);
    }

    const { data, error } = await query;
    if (error) {
      throw error;
    }

    const rows = data ?? [];
    if (rows.length === 0) {
      break;
    }

    const toPersist: LocalTripRecord[] = [];
    for (const remoteTrip of rows) {
      const localTrip = await localTravelStore.getTrip(userId, remoteTrip.id);

      if (!localTrip || localTrip.sync_status === 'synced') {
        toPersist.push({
          ...remoteTrip,
          sync_status: 'synced',
          base_snapshot_json: extractTripSnapshotJson(remoteTrip),
        });
        receivedChanges = true;
      } else if (remoteTrip.version > localTrip.version) {
        await handleTripConflict(userId, localTrip, remoteTrip);
        receivedChanges = true;
      }

      if (!latestTripUpdatedAt || remoteTrip.updated_at > latestTripUpdatedAt) {
        latestTripUpdatedAt = remoteTrip.updated_at;
      }
    }

    await localTravelStore.upsertTripsBatch(toPersist);

    if (rows.length < SYNC_PULL_PAGE_SIZE) {
      break;
    }
    tripCursor = rows[rows.length - 1].updated_at;
  }

  if (latestTripUpdatedAt) {
    await localTravelStore.setMetadata(tripsPullCursorKey(userId), latestTripUpdatedAt);
  }

  // 2. Pull itinerary items delta
  const lastItemsPull = await localTravelStore.getMetadata(itineraryPullCursorKey(userId));
  let itemCursor = computeDeltaCursor(lastItemsPull);
  let latestItemUpdatedAt = lastItemsPull;

  for (let page = 0; page < maxPages; page += 1) {
    let query = supabase
      .from('itinerary_items')
      .select(ITINERARY_COLUMNS)
      .order('updated_at', { ascending: true })
      .order('id', { ascending: true })
      .limit(SYNC_PULL_PAGE_SIZE);

    if (itemCursor) {
      query = query.gte('updated_at', itemCursor);
    }

    const { data, error } = await query;
    if (error) {
      throw error;
    }

    const rows = data ?? [];
    if (rows.length === 0) {
      break;
    }

    const toPersist: LocalItineraryItemRecord[] = [];
    for (const remoteItem of rows) {
      const localItem = await localTravelStore.getItineraryItem(remoteItem.id);

      if (!localItem || localItem.sync_status === 'synced') {
        toPersist.push({
          ...remoteItem,
          sync_status: 'synced',
          base_snapshot_json: extractItinerarySnapshotJson(remoteItem),
        });
        receivedChanges = true;
      } else if (remoteItem.version > localItem.version) {
        await handleItineraryConflict(userId, localItem, remoteItem);
        receivedChanges = true;
      }

      if (!latestItemUpdatedAt || remoteItem.updated_at > latestItemUpdatedAt) {
        latestItemUpdatedAt = remoteItem.updated_at;
      }
    }

    await localTravelStore.upsertItineraryItemsBatch(toPersist);

    if (rows.length < SYNC_PULL_PAGE_SIZE) {
      break;
    }
    itemCursor = rows[rows.length - 1].updated_at;
  }

  if (latestItemUpdatedAt) {
    await localTravelStore.setMetadata(itineraryPullCursorKey(userId), latestItemUpdatedAt);
  }

  // 3. Pull visited provinces deltas (gracefully skipped if remote table not migrated yet)
  const storedProvinceCursor = await localTravelStore.getMetadata(
    visitedProvincesPullCursorKey(userId)
  );
  let provinceCursor = computeDeltaCursor(storedProvinceCursor);
  let latestProvinceUpdatedAt = storedProvinceCursor;

  for (let page = 0; page < maxPages; page += 1) {
    let query = supabase
      .from('visited_provinces')
      .select(VISITED_PROVINCE_COLUMNS)
      .eq('user_id', userId)
      .order('updated_at', { ascending: true })
      .limit(SYNC_PULL_PAGE_SIZE);

    if (provinceCursor) {
      query = query.gte('updated_at', provinceCursor);
    }

    const { data, error } = await query;
    if (error) {
      if (isMissingRelationError(error)) {
        break;
      }
      throw error;
    }

    const rows = data ?? [];
    if (rows.length === 0) {
      break;
    }

    const toPersist: LocalVisitedProvinceRecord[] = [];
    for (const remoteProvince of rows) {
      const localProvince = await localTravelStore.getVisitedProvinceByCode(
        userId,
        remoteProvince.province_code
      );
      if (
        !localProvince ||
        localProvince.sync_status === 'synced' ||
        remoteProvince.version > localProvince.version
      ) {
        toPersist.push({
          ...remoteProvince,
          sync_status: 'synced',
        });
        receivedChanges = true;
      }

      if (!latestProvinceUpdatedAt || remoteProvince.updated_at > latestProvinceUpdatedAt) {
        latestProvinceUpdatedAt = remoteProvince.updated_at;
      }
    }

    await localTravelStore.upsertVisitedProvincesBatch(toPersist);

    if (rows.length < SYNC_PULL_PAGE_SIZE) {
      break;
    }
    provinceCursor = rows[rows.length - 1].updated_at;
  }

  if (latestProvinceUpdatedAt) {
    await localTravelStore.setMetadata(
      visitedProvincesPullCursorKey(userId),
      latestProvinceUpdatedAt
    );
  }

  // 4. Pull trip budgets delta
  const storedBudgetCursor = await localTravelStore.getMetadata(budgetsPullCursorKey(userId));
  let budgetCursor = computeDeltaCursor(storedBudgetCursor);
  let latestBudgetUpdatedAt = storedBudgetCursor;

  for (let page = 0; page < maxPages; page += 1) {
    let query = supabase
      .from('trip_budgets')
      .select(TRIP_BUDGET_COLUMNS)
      .order('updated_at', { ascending: true })
      .limit(SYNC_PULL_PAGE_SIZE);
    if (budgetCursor) {
      query = query.gte('updated_at', budgetCursor);
    }
    const { data, error } = await query;
    if (error) {
      if (isMissingRelationError(error)) break;
      throw error;
    }
    const rows = data ?? [];
    if (rows.length === 0) break;

    const toPersist: LocalTripBudgetRecord[] = [];
    for (const remoteBudget of rows) {
      const localBudget = await localTravelStore.getTripBudgetByCategory(
        remoteBudget.trip_id,
        remoteBudget.category
      );
      if (
        !localBudget ||
        localBudget.sync_status === 'synced' ||
        remoteBudget.version > localBudget.version
      ) {
        toPersist.push({ ...remoteBudget, sync_status: 'synced' });
        receivedChanges = true;
      }
      if (!latestBudgetUpdatedAt || remoteBudget.updated_at > latestBudgetUpdatedAt) {
        latestBudgetUpdatedAt = remoteBudget.updated_at;
      }
    }
    await localTravelStore.upsertTripBudgetsBatch(toPersist);
    if (rows.length < SYNC_PULL_PAGE_SIZE) break;
    budgetCursor = rows[rows.length - 1].updated_at;
  }
  if (latestBudgetUpdatedAt) {
    await localTravelStore.setMetadata(budgetsPullCursorKey(userId), latestBudgetUpdatedAt);
  }

  // 5. Pull trip participants delta
  const storedParticipantCursor = await localTravelStore.getMetadata(
    participantsPullCursorKey(userId)
  );
  let participantCursor = computeDeltaCursor(storedParticipantCursor);
  let latestParticipantUpdatedAt = storedParticipantCursor;

  for (let page = 0; page < maxPages; page += 1) {
    let query = supabase
      .from('trip_participants')
      .select(TRIP_PARTICIPANT_COLUMNS)
      .order('updated_at', { ascending: true })
      .limit(SYNC_PULL_PAGE_SIZE);
    if (participantCursor) {
      query = query.gte('updated_at', participantCursor);
    }
    const { data, error } = await query;
    if (error) {
      if (isMissingRelationError(error)) break;
      throw error;
    }
    const rows = data ?? [];
    if (rows.length === 0) break;

    const toPersist: LocalTripParticipantRecord[] = [];
    for (const remoteParticipant of rows) {
      const localParticipant = await localTravelStore.getTripParticipant(remoteParticipant.id);
      if (
        !localParticipant ||
        localParticipant.sync_status === 'synced' ||
        remoteParticipant.version > localParticipant.version
      ) {
        toPersist.push({ ...remoteParticipant, sync_status: 'synced' });
        receivedChanges = true;
      }
      if (
        !latestParticipantUpdatedAt ||
        remoteParticipant.updated_at > latestParticipantUpdatedAt
      ) {
        latestParticipantUpdatedAt = remoteParticipant.updated_at;
      }
    }
    await localTravelStore.upsertTripParticipantsBatch(toPersist);
    if (rows.length < SYNC_PULL_PAGE_SIZE) break;
    participantCursor = rows[rows.length - 1].updated_at;
  }
  if (latestParticipantUpdatedAt) {
    await localTravelStore.setMetadata(
      participantsPullCursorKey(userId),
      latestParticipantUpdatedAt
    );
  }

  // 6. Pull trip expenses delta
  const storedExpenseCursor = await localTravelStore.getMetadata(expensesPullCursorKey(userId));
  let expenseCursor = computeDeltaCursor(storedExpenseCursor);
  let latestExpenseUpdatedAt = storedExpenseCursor;

  for (let page = 0; page < maxPages; page += 1) {
    let query = supabase
      .from('trip_expenses')
      .select(TRIP_EXPENSE_COLUMNS)
      .order('updated_at', { ascending: true })
      .limit(SYNC_PULL_PAGE_SIZE);
    if (expenseCursor) {
      query = query.gte('updated_at', expenseCursor);
    }
    const { data, error } = await query;
    if (error) {
      if (isMissingRelationError(error)) break;
      throw error;
    }
    const rows = data ?? [];
    if (rows.length === 0) break;

    const toPersist: LocalTripExpenseRecord[] = [];
    for (const remoteExpense of rows) {
      const localExpense = await localTravelStore.getTripExpense(remoteExpense.id);
      if (
        !localExpense ||
        localExpense.sync_status === 'synced' ||
        remoteExpense.version > localExpense.version
      ) {
        toPersist.push({ ...remoteExpense, sync_status: 'synced' });
        receivedChanges = true;
      }
      if (!latestExpenseUpdatedAt || remoteExpense.updated_at > latestExpenseUpdatedAt) {
        latestExpenseUpdatedAt = remoteExpense.updated_at;
      }
    }
    await localTravelStore.upsertTripExpensesBatch(toPersist);
    if (rows.length < SYNC_PULL_PAGE_SIZE) break;
    expenseCursor = rows[rows.length - 1].updated_at;
  }
  if (latestExpenseUpdatedAt) {
    await localTravelStore.setMetadata(expensesPullCursorKey(userId), latestExpenseUpdatedAt);
  }

  // 7. Pull expense settlements delta
  const storedSettlementCursor = await localTravelStore.getMetadata(
    settlementsPullCursorKey(userId)
  );
  let settlementCursor = computeDeltaCursor(storedSettlementCursor);
  let latestSettlementUpdatedAt = storedSettlementCursor;

  for (let page = 0; page < maxPages; page += 1) {
    let query = supabase
      .from('expense_settlements')
      .select(EXPENSE_SETTLEMENT_COLUMNS)
      .order('updated_at', { ascending: true })
      .limit(SYNC_PULL_PAGE_SIZE);
    if (settlementCursor) {
      query = query.gte('updated_at', settlementCursor);
    }
    const { data, error } = await query;
    if (error) {
      if (isMissingRelationError(error)) break;
      throw error;
    }
    const rows = data ?? [];
    if (rows.length === 0) break;

    const toPersist: LocalExpenseSettlementRecord[] = [];
    for (const remoteSettlement of rows) {
      const localSettlement = await localTravelStore.getExpenseSettlement(remoteSettlement.id);
      if (
        !localSettlement ||
        localSettlement.sync_status === 'synced' ||
        remoteSettlement.version > localSettlement.version
      ) {
        toPersist.push({ ...remoteSettlement, sync_status: 'synced' });
        receivedChanges = true;
      }
      if (
        !latestSettlementUpdatedAt ||
        remoteSettlement.updated_at > latestSettlementUpdatedAt
      ) {
        latestSettlementUpdatedAt = remoteSettlement.updated_at;
      }
    }
    await localTravelStore.upsertExpenseSettlementsBatch(toPersist);
    if (rows.length < SYNC_PULL_PAGE_SIZE) break;
    settlementCursor = rows[rows.length - 1].updated_at;
  }
  if (latestSettlementUpdatedAt) {
    await localTravelStore.setMetadata(settlementsPullCursorKey(userId), latestSettlementUpdatedAt);
  }

  return receivedChanges;
}

export async function syncTravelDataNow(userId?: string): Promise<void> {
  const resolvedUserId = userId ?? useAuthStore.getState().user?.id;
  if (!resolvedUserId) {
    return;
  }

  await refreshLocalSyncCounters(resolvedUserId);

  if (!useAuthStore.getState().isOnline) {
    return;
  }

  const inflight = activeSyncByUser.get(resolvedUserId);
  if (inflight) {
    return inflight;
  }

  const run = (async () => {
    useSyncStore.getState().setSyncing(true);
    let errorMessage: string | null = null;
    let shouldInvalidate = false;

    try {
      const pushResult = await pushPendingOutbox(resolvedUserId);
      if (pushResult.lastError) {
        errorMessage = pushResult.lastError;
      }
      if (pushResult.pushedAny) {
        shouldInvalidate = true;
      }

      // Immediately push any auto-merged records so convergence completes in one cycle
      if (pushResult.needsSecondPass) {
        const secondPass = await pushPendingOutbox(resolvedUserId);
        if (secondPass.lastError) {
          errorMessage = secondPass.lastError;
        }
        if (secondPass.pushedAny) {
          shouldInvalidate = true;
        }
      }

      // Mirror live PowerSync snapshot if PowerSync is active, and pull deltas
      const mirrored = await mirrorPowerSyncSnapshotToLocalStore(resolvedUserId);
      if (mirrored) {
        shouldInvalidate = true;
      }

      const pulledAny = await pullRemoteDeltas(resolvedUserId);
      if (pulledAny) {
        shouldInvalidate = true;
      }

      // Keep local SQLite lean by pruning conflicts resolved more than 30 days ago
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
      await localTravelStore.pruneResolvedConflicts(thirtyDaysAgo);
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Unable to sync right now';
    } finally {
      const [pendingCount, conflictCount] = await Promise.all([
        localTravelStore.countPendingOutbox(resolvedUserId),
        localTravelStore.countConflicts(resolvedUserId),
      ]);

      useSyncStore.getState().setSyncStats({
        pendingCount,
        conflictCount,
        lastSyncedAt: errorMessage ? undefined : new Date().toISOString(),
        lastError: errorMessage,
      });
      useSyncStore.getState().setSyncing(false);
      activeSyncByUser.delete(resolvedUserId);

      if (shouldInvalidate) {
        void queryClient.invalidateQueries({ queryKey: ['trips', resolvedUserId] });
        void queryClient.invalidateQueries({ queryKey: ['itinerary'] });
        void queryClient.invalidateQueries({ queryKey: ['expenses'] });
        void queryClient.invalidateQueries({ queryKey: ['visited-provinces', resolvedUserId] });
        void queryClient.invalidateQueries({ queryKey: ['sync'] });
      }
    }
  })();

  activeSyncByUser.set(resolvedUserId, run);
  return run;
}

/**
 * Resets backoff timers on queued mutations and immediately triggers a sync pass.
 */
export async function retryFailedOutboxNow(userId?: string): Promise<void> {
  const resolvedUserId = userId ?? useAuthStore.getState().user?.id;
  if (!resolvedUserId) {
    return;
  }
  await localTravelStore.retryAllOutboxMutations(resolvedUserId);
  await syncTravelDataNow(resolvedUserId);
}

/**
 * Debounces background sync after local mutations so rapid checklist taps or reorders
 * coalesce into a single network roundtrip instead of spamming Supabase.
 */
export function scheduleTravelSync(userId?: string, delayMs = 800): void {
  const resolvedUserId = userId ?? useAuthStore.getState().user?.id;
  if (!resolvedUserId) {
    return;
  }

  void refreshLocalSyncCounters(resolvedUserId);
  void queryClient.invalidateQueries({ queryKey: ['sync'] });

  if (!useAuthStore.getState().isOnline) {
    return;
  }

  if (debouncedSyncTimer) {
    clearTimeout(debouncedSyncTimer);
  }
  debouncedSyncTimer = setTimeout(() => {
    debouncedSyncTimer = null;
    void syncTravelDataNow(resolvedUserId);
  }, delayMs);
}

/**
 * Schedules a reconnect sync with randomized jitter (300ms–1800ms) so tens of thousands
 * of devices regaining connectivity simultaneously do not spike the database.
 */
export function scheduleReconnectSync(userId?: string): void {
  const resolvedUserId = userId ?? useAuthStore.getState().user?.id;
  if (!resolvedUserId) {
    return;
  }

  if (reconnectJitterTimer) {
    clearTimeout(reconnectJitterTimer);
  }

  const jitterMs = computeReconnectJitterMs();
  reconnectJitterTimer = setTimeout(() => {
    reconnectJitterTimer = null;
    void syncTravelDataNow(resolvedUserId);
  }, jitterMs);
}
