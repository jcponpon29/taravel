import {
  SyncStreamConnectionMethod,
  type CommonPowerSyncDatabase,
  type SyncOptions,
  type SyncStatus,
} from '@powersync/common';
import { Platform, TurboModuleRegistry } from 'react-native';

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
  DEFAULT_POWERSYNC_TRANSPORT,
  createPowerSyncLogger,
  extractErrorMessage,
  formatPowerSyncErrorMessage,
  isFatalPowerSyncAuthConfigError,
  parseConfiguredPowerSyncTransport,
  shouldFailoverPowerSyncTransport,
  type PowerSyncTransportMode,
} from '@/database/powersync/powersync-errors';
import {
  POWERSYNC_TABLE_NAMES,
  TaravelPowerSyncSchema,
  type PowerSyncExpenseSettlementRow,
  type PowerSyncItineraryRow,
  type PowerSyncTripBudgetRow,
  type PowerSyncTripExpenseRow,
  type PowerSyncTripMemberRow,
  type PowerSyncTripParticipantRow,
  type PowerSyncTripRow,
  type PowerSyncVisitedProvinceRow,
} from '@/database/powersync/schema';
import { TaravelPowerSyncConnector } from '@/database/powersync/supabase-connector';
import { generateUuid } from '@/database/uuid';
import { queryClient } from '@/services/query-client';
import { useAuthStore } from '@/stores/auth-store';
import { useSyncStore } from '@/stores/sync-store';
import type {
  ExpenseSettlement,
  ItineraryItem,
  Trip,
  TripBudget,
  TripExpense,
  TripMember,
  TripParticipant,
  VisitedProvince,
} from '@/types/database';

export interface PowerSyncRuntimeInfo {
  configured: boolean;
  nativeReady: boolean;
  endpoint: string | null;
  driver: 'powersync' | 'sqlite-outbox';
}

const POWERSYNC_DB_FILENAME = 'taravel_powersync_v1.db';
const HTTP_STREAM_CONNECT_TIMEOUT_MS = 10_000;

let powerSyncDb: CommonPowerSyncDatabase | null = null;
let activeConnector: TaravelPowerSyncConnector | null = null;
let activeUserId: string | null = null;
let statusUnsubscribe: (() => void) | null = null;
let watchAbortController: AbortController | null = null;
let mirrorDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let mirrorInFlightPromise: Promise<boolean> | null = null;
let mirrorPendingUserId: string | null = null;
let powerSyncCircuitBrokenReason: string | null = null;
let preferredTransport: PowerSyncTransportMode = DEFAULT_POWERSYNC_TRANSPORT;
let activeTransport: PowerSyncTransportMode = DEFAULT_POWERSYNC_TRANSPORT;
let isSwitchingTransport = false;
let hasTriedAlternateTransport = false;
let isPausedOffline = false;

function resolveInitialTransport(): PowerSyncTransportMode {
  const configured = parseConfiguredPowerSyncTransport(
    process.env.EXPO_PUBLIC_POWERSYNC_CONNECTION_METHOD
  );
  if (configured !== 'auto') {
    return configured;
  }
  return preferredTransport;
}

function buildPowerSyncConnectOptions(transport: PowerSyncTransportMode): SyncOptions {
  if (transport === 'web-socket') {
    return {
      connectionMethod: SyncStreamConnectionMethod.WEB_SOCKET,
    };
  }
  return {
    connectionMethod: SyncStreamConnectionMethod.HTTP,
    connectTimeoutMs: HTTP_STREAM_CONNECT_TIMEOUT_MS,
  };
}

export function getConfiguredPowerSyncUrl(): string | null {
  const raw = process.env.EXPO_PUBLIC_POWERSYNC_URL?.trim();
  if (!raw) {
    return null;
  }
  if (!/^https?:\/\/.+/i.test(raw)) {
    return null;
  }
  return raw;
}

/**
 * Checks whether the native OP-SQLite TurboModule required by `@powersync/react-native`
 * is compiled into the current mobile binary without eagerly importing it (which would
 * crash older Expo dev-client APKs or Expo Go).
 */
export function isNativeOpSqliteAvailable(): boolean {
  if (Platform.OS === 'web') {
    return false;
  }
  try {
    return Boolean(TurboModuleRegistry.get('OPSQLite'));
  } catch {
    return false;
  }
}

export function getPowerSyncRuntimeInfo(): PowerSyncRuntimeInfo {
  const endpoint = getConfiguredPowerSyncUrl();
  const configured = Boolean(endpoint);
  const nativeReady = isNativeOpSqliteAvailable();
  return {
    configured,
    nativeReady,
    endpoint,
    driver:
      configured && nativeReady && !powerSyncCircuitBrokenReason
        ? 'powersync'
        : 'sqlite-outbox',
  };
}

function powerSyncRowToTrip(row: PowerSyncTripRow): Trip {
  return {
    id: row.id,
    owner_id: row.owner_id ?? '',
    title: row.title ?? 'Untitled trip',
    destination: row.destination ?? '',
    destination_region: row.destination_region ?? null,
    destination_country: row.destination_country ?? null,
    start_date: row.start_date ?? '',
    end_date: row.end_date ?? '',
    cover_theme: (row.cover_theme as Trip['cover_theme']) || 'sky',
    cover_emoji: row.cover_emoji ?? '✈️',
    currency: row.currency ?? 'PHP',
    travelers_count: Number(row.travelers_count) || 1,
    notes: row.notes ?? null,
    version: Number(row.version) || 1,
    deleted_at: row.deleted_at ?? null,
    created_at: row.created_at ?? new Date().toISOString(),
    updated_at: row.updated_at ?? new Date().toISOString(),
  };
}

function powerSyncRowToItinerary(row: PowerSyncItineraryRow): ItineraryItem {
  return {
    id: row.id,
    trip_id: row.trip_id ?? '',
    created_by: row.created_by ?? '',
    day_date: row.day_date ?? null,
    start_time: row.start_time ?? null,
    title: row.title ?? 'Untitled stop',
    category: (row.category as ItineraryItem['category']) || 'activity',
    location_name: row.location_name ?? null,
    notes: row.notes ?? null,
    estimated_cost: row.estimated_cost === null || row.estimated_cost === undefined
      ? null
      : Number(row.estimated_cost),
    booking_ref: row.booking_ref ?? null,
    is_completed: Boolean(row.is_completed),
    sort_order: Number(row.sort_order) || 0,
    version: Number(row.version) || 1,
    deleted_at: row.deleted_at ?? null,
    created_at: row.created_at ?? new Date().toISOString(),
    updated_at: row.updated_at ?? new Date().toISOString(),
  };
}

function powerSyncRowToMember(row: PowerSyncTripMemberRow): TripMember {
  return {
    id: row.id,
    trip_id: row.trip_id ?? '',
    user_id: row.user_id ?? '',
    role: (row.role as TripMember['role']) || 'editor',
    joined_at: row.joined_at ?? new Date().toISOString(),
  };
}

function powerSyncRowToVisitedProvince(row: PowerSyncVisitedProvinceRow): VisitedProvince {
  return {
    id: row.id,
    user_id: row.user_id ?? '',
    province_code: (row.province_code ?? '').toUpperCase(),
    country_code: row.country_code ?? 'PH',
    province_name: row.province_name ?? '',
    island_group: (row.island_group as VisitedProvince['island_group']) || 'luzon',
    status: (row.status as VisitedProvince['status']) || 'visited',
    first_visited_at: row.first_visited_at ?? null,
    last_visited_at: row.last_visited_at ?? null,
    visit_count: Number(row.visit_count) || 1,
    rating: row.rating === null || row.rating === undefined ? null : Number(row.rating),
    notes: row.notes ?? null,
    version: Number(row.version) || 1,
    deleted_at: row.deleted_at ?? null,
    created_at: row.created_at ?? new Date().toISOString(),
    updated_at: row.updated_at ?? new Date().toISOString(),
  };
}

function powerSyncRowToTripBudget(row: PowerSyncTripBudgetRow): TripBudget {
  return {
    id: row.id,
    trip_id: row.trip_id ?? '',
    category: (row.category as TripBudget['category']) || 'overall',
    limit_cents: Number(row.limit_cents) || 0,
    currency: row.currency ?? 'PHP',
    alert_threshold_pct: Number(row.alert_threshold_pct) || 80,
    version: Number(row.version) || 1,
    deleted_at: row.deleted_at ?? null,
    created_at: row.created_at ?? new Date().toISOString(),
    updated_at: row.updated_at ?? new Date().toISOString(),
  };
}

function powerSyncRowToTripParticipant(row: PowerSyncTripParticipantRow): TripParticipant {
  return {
    id: row.id,
    trip_id: row.trip_id ?? '',
    user_id: row.user_id ?? null,
    display_name: row.display_name ?? 'Traveler',
    avatar_emoji: row.avatar_emoji ?? '🧳',
    avatar_color: row.avatar_color ?? '#0A7CFF',
    is_trip_owner: Boolean(row.is_trip_owner),
    version: Number(row.version) || 1,
    deleted_at: row.deleted_at ?? null,
    created_at: row.created_at ?? new Date().toISOString(),
    updated_at: row.updated_at ?? new Date().toISOString(),
  };
}

function powerSyncRowToTripExpense(row: PowerSyncTripExpenseRow): TripExpense {
  return {
    id: row.id,
    trip_id: row.trip_id ?? '',
    created_by: row.created_by ?? '',
    itinerary_item_id: row.itinerary_item_id ?? null,
    title: row.title ?? 'Expense',
    category: (row.category as TripExpense['category']) || 'food',
    amount_cents: Number(row.amount_cents) || 0,
    currency: row.currency ?? 'PHP',
    exchange_rate: Number(row.exchange_rate) || 1,
    converted_amount_cents: Number(row.converted_amount_cents) || Number(row.amount_cents) || 0,
    expense_date: row.expense_date ?? new Date().toISOString().slice(0, 10),
    paid_by_participant_id: row.paid_by_participant_id ?? '',
    split_type: (row.split_type as TripExpense['split_type']) || 'equal',
    splits_json: row.splits_json ?? '[]',
    payment_method: (row.payment_method as TripExpense['payment_method']) || 'cash',
    notes: row.notes ?? null,
    version: Number(row.version) || 1,
    deleted_at: row.deleted_at ?? null,
    created_at: row.created_at ?? new Date().toISOString(),
    updated_at: row.updated_at ?? new Date().toISOString(),
  };
}

function powerSyncRowToExpenseSettlement(row: PowerSyncExpenseSettlementRow): ExpenseSettlement {
  return {
    id: row.id,
    trip_id: row.trip_id ?? '',
    created_by: row.created_by ?? '',
    from_participant_id: row.from_participant_id ?? '',
    to_participant_id: row.to_participant_id ?? '',
    amount_cents: Number(row.amount_cents) || 0,
    currency: row.currency ?? 'PHP',
    settlement_date: row.settlement_date ?? new Date().toISOString().slice(0, 10),
    payment_method: (row.payment_method as ExpenseSettlement['payment_method']) || 'cash',
    notes: row.notes ?? null,
    version: Number(row.version) || 1,
    deleted_at: row.deleted_at ?? null,
    created_at: row.created_at ?? new Date().toISOString(),
    updated_at: row.updated_at ?? new Date().toISOString(),
  };
}

/**
 * Reconciles live PowerSync SQLite rows into the unified `localTravelStore` using
 * deterministic 3-way conflict detection so real-time PowerSync updates never clobber
 * pending offline edits. Coalesced to a single in-flight pass to avoid redundant I/O.
 */
export async function mirrorPowerSyncSnapshotToLocalStore(userId: string): Promise<boolean> {
  if (!powerSyncDb) {
    return false;
  }

  if (mirrorInFlightPromise) {
    mirrorPendingUserId = userId;
    return mirrorInFlightPromise;
  }

  const runLoop = async (): Promise<boolean> => {
    let anyChanged = false;
    let currentUserId: string | null = userId;

    while (currentUserId && powerSyncDb && activeUserId === currentUserId) {
      mirrorPendingUserId = null;
      const passChanged = await runPowerSyncMirrorPass(currentUserId);
      if (passChanged) {
        anyChanged = true;
      }
      currentUserId = mirrorPendingUserId;
    }

    return anyChanged;
  };

  mirrorInFlightPromise = runLoop().finally(() => {
    mirrorInFlightPromise = null;
  });

  return mirrorInFlightPromise;
}

async function runPowerSyncMirrorPass(userId: string): Promise<boolean> {
  if (!powerSyncDb) {
    return false;
  }

  let changed = false;

  const [
    psTrips,
    psMembers,
    psItems,
    psProvinces,
    psBudgets,
    psParticipants,
    psExpenses,
    psSettlements,
  ] = await Promise.all([
    powerSyncDb.getAll<PowerSyncTripRow>('SELECT * FROM trips'),
    powerSyncDb.getAll<PowerSyncTripMemberRow>('SELECT * FROM trip_members'),
    powerSyncDb.getAll<PowerSyncItineraryRow>('SELECT * FROM itinerary_items'),
    powerSyncDb
      .getAll<PowerSyncVisitedProvinceRow>('SELECT * FROM visited_provinces')
      .catch(() => [] as PowerSyncVisitedProvinceRow[]),
    powerSyncDb
      .getAll<PowerSyncTripBudgetRow>('SELECT * FROM trip_budgets')
      .catch(() => [] as PowerSyncTripBudgetRow[]),
    powerSyncDb
      .getAll<PowerSyncTripParticipantRow>('SELECT * FROM trip_participants')
      .catch(() => [] as PowerSyncTripParticipantRow[]),
    powerSyncDb
      .getAll<PowerSyncTripExpenseRow>('SELECT * FROM trip_expenses')
      .catch(() => [] as PowerSyncTripExpenseRow[]),
    powerSyncDb
      .getAll<PowerSyncExpenseSettlementRow>('SELECT * FROM expense_settlements')
      .catch(() => [] as PowerSyncExpenseSettlementRow[]),
  ]);

  if (psMembers.length > 0) {
    await localTravelStore.upsertTripMembersBatch(psMembers.map(powerSyncRowToMember));
  }

  const tripsToSave: LocalTripRecord[] = [];
  for (const psRow of psTrips) {
    const serverTrip = powerSyncRowToTrip(psRow);
    const localTrip = await localTravelStore.getTrip(userId, serverTrip.id);

    if (!localTrip || localTrip.sync_status === 'synced') {
      if (
        !localTrip ||
        localTrip.version !== serverTrip.version ||
        localTrip.updated_at !== serverTrip.updated_at ||
        localTrip.deleted_at !== serverTrip.deleted_at
      ) {
        tripsToSave.push({
          ...serverTrip,
          sync_status: 'synced',
          base_snapshot_json: extractTripSnapshotJson(serverTrip),
        });
        changed = true;
      }
      continue;
    }

    // Local has pending/conflict edits — perform 3-way merge when server version advanced
    if (serverTrip.version > localTrip.version) {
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
        tripsToSave.push(mergedRecord);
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
        changed = true;
      } else {
        tripsToSave.push({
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
        changed = true;
      }
    }
  }

  if (tripsToSave.length > 0) {
    await localTravelStore.upsertTripsBatch(tripsToSave);
  }

  const itemsToSave: LocalItineraryItemRecord[] = [];
  for (const psRow of psItems) {
    const serverItem = powerSyncRowToItinerary(psRow);
    const localItem = await localTravelStore.getItineraryItem(serverItem.id);

    if (!localItem || localItem.sync_status === 'synced') {
      if (
        !localItem ||
        localItem.version !== serverItem.version ||
        localItem.updated_at !== serverItem.updated_at ||
        localItem.deleted_at !== serverItem.deleted_at
      ) {
        itemsToSave.push({
          ...serverItem,
          sync_status: 'synced',
          base_snapshot_json: extractItinerarySnapshotJson(serverItem),
        });
        changed = true;
      }
      continue;
    }

    if (serverItem.version > localItem.version) {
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
        itemsToSave.push(mergedRecord);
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
        changed = true;
      } else {
        itemsToSave.push({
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
        changed = true;
      }
    }
  }

  if (itemsToSave.length > 0) {
    await localTravelStore.upsertItineraryItemsBatch(itemsToSave);
  }

  const provincesToSave: LocalVisitedProvinceRecord[] = [];
  for (const psRow of psProvinces) {
    const serverProvince = powerSyncRowToVisitedProvince(psRow);
    if (!serverProvince.province_code) {
      continue;
    }
    const localProvince = await localTravelStore.getVisitedProvinceByCode(
      userId,
      serverProvince.province_code
    );
    if (
      !localProvince ||
      localProvince.sync_status === 'synced' ||
      serverProvince.version > localProvince.version
    ) {
      if (
        !localProvince ||
        localProvince.version !== serverProvince.version ||
        localProvince.updated_at !== serverProvince.updated_at ||
        localProvince.deleted_at !== serverProvince.deleted_at
      ) {
        provincesToSave.push({
          ...serverProvince,
          sync_status: 'synced',
        });
        changed = true;
      }
    }
  }

  if (provincesToSave.length > 0) {
    await localTravelStore.upsertVisitedProvincesBatch(provincesToSave);
  }

  const budgetsToSave: LocalTripBudgetRecord[] = [];
  for (const psRow of psBudgets) {
    const serverBudget = powerSyncRowToTripBudget(psRow);
    if (!serverBudget.trip_id) continue;
    const localBudget = await localTravelStore.getTripBudgetByCategory(
      serverBudget.trip_id,
      serverBudget.category
    );
    if (
      !localBudget ||
      localBudget.sync_status === 'synced' ||
      serverBudget.version > localBudget.version
    ) {
      if (
        !localBudget ||
        localBudget.version !== serverBudget.version ||
        localBudget.updated_at !== serverBudget.updated_at ||
        localBudget.deleted_at !== serverBudget.deleted_at
      ) {
        budgetsToSave.push({ ...serverBudget, sync_status: 'synced' });
        changed = true;
      }
    }
  }
  if (budgetsToSave.length > 0) {
    await localTravelStore.upsertTripBudgetsBatch(budgetsToSave);
  }

  const participantsToSave: LocalTripParticipantRecord[] = [];
  for (const psRow of psParticipants) {
    const serverParticipant = powerSyncRowToTripParticipant(psRow);
    if (!serverParticipant.trip_id) continue;
    const localParticipant = await localTravelStore.getTripParticipant(serverParticipant.id);
    if (
      !localParticipant ||
      localParticipant.sync_status === 'synced' ||
      serverParticipant.version > localParticipant.version
    ) {
      if (
        !localParticipant ||
        localParticipant.version !== serverParticipant.version ||
        localParticipant.updated_at !== serverParticipant.updated_at ||
        localParticipant.deleted_at !== serverParticipant.deleted_at
      ) {
        participantsToSave.push({ ...serverParticipant, sync_status: 'synced' });
        changed = true;
      }
    }
  }
  if (participantsToSave.length > 0) {
    await localTravelStore.upsertTripParticipantsBatch(participantsToSave);
  }

  const expensesToSave: LocalTripExpenseRecord[] = [];
  for (const psRow of psExpenses) {
    const serverExpense = powerSyncRowToTripExpense(psRow);
    if (!serverExpense.trip_id) continue;
    const localExpense = await localTravelStore.getTripExpense(serverExpense.id);
    if (
      !localExpense ||
      localExpense.sync_status === 'synced' ||
      serverExpense.version > localExpense.version
    ) {
      if (
        !localExpense ||
        localExpense.version !== serverExpense.version ||
        localExpense.updated_at !== serverExpense.updated_at ||
        localExpense.deleted_at !== serverExpense.deleted_at
      ) {
        expensesToSave.push({ ...serverExpense, sync_status: 'synced' });
        changed = true;
      }
    }
  }
  if (expensesToSave.length > 0) {
    await localTravelStore.upsertTripExpensesBatch(expensesToSave);
  }

  const settlementsToSave: LocalExpenseSettlementRecord[] = [];
  for (const psRow of psSettlements) {
    const serverSettlement = powerSyncRowToExpenseSettlement(psRow);
    if (!serverSettlement.trip_id) continue;
    const localSettlement = await localTravelStore.getExpenseSettlement(serverSettlement.id);
    if (
      !localSettlement ||
      localSettlement.sync_status === 'synced' ||
      serverSettlement.version > localSettlement.version
    ) {
      if (
        !localSettlement ||
        localSettlement.version !== serverSettlement.version ||
        localSettlement.updated_at !== serverSettlement.updated_at ||
        localSettlement.deleted_at !== serverSettlement.deleted_at
      ) {
        settlementsToSave.push({ ...serverSettlement, sync_status: 'synced' });
        changed = true;
      }
    }
  }
  if (settlementsToSave.length > 0) {
    await localTravelStore.upsertExpenseSettlementsBatch(settlementsToSave);
  }

  if (changed) {
    const [pendingCount, conflictCount] = await Promise.all([
      localTravelStore.countPendingOutbox(userId),
      localTravelStore.countConflicts(userId),
    ]);
    useSyncStore.getState().setSyncStats({ pendingCount, conflictCount });
    void queryClient.invalidateQueries({ queryKey: ['trips', userId] });
    void queryClient.invalidateQueries({ queryKey: ['itinerary'] });
    void queryClient.invalidateQueries({ queryKey: ['expenses'] });
    void queryClient.invalidateQueries({ queryKey: ['visited-provinces', userId] });
    void queryClient.invalidateQueries({ queryKey: ['sync'] });
  }

  return changed;
}

function applyPowerSyncStatusToStore(status: SyncStatus): void {
  const isOnline = useAuthStore.getState().isOnline;
  const rawError = status.downloadError ?? status.uploadError ?? null;

  if (rawError && isFatalPowerSyncAuthConfigError(rawError)) {
    const reason =
      formatPowerSyncErrorMessage(rawError, { transport: activeTransport, isOnline }) ??
      'PowerSync authentication configuration error. Using SQLite offline sync meanwhile.';
    powerSyncCircuitBrokenReason = reason;

    const runtime = getPowerSyncRuntimeInfo();
    useSyncStore.getState().setPowerSyncRuntime({
      driver: 'sqlite-outbox',
      configured: runtime.configured,
      nativeReady: runtime.nativeReady,
    });
    useSyncStore.getState().setPowerSyncStatus({
      connected: false,
      downloading: false,
      uploading: false,
      lastError: reason,
    });

    // Disconnect immediately so the SDK stops hammering /sync/stream with repeated 401s
    void stopPowerSync({ preserveCircuitBreaker: true });
    return;
  }

  // While offline (or intentionally paused for offline mode), never poison transport failover
  // or display transient socket/timeout errors in the UI.
  if (!isOnline || isPausedOffline) {
    useSyncStore.getState().setPowerSyncStatus({
      connected: false,
      downloading: false,
      uploading: false,
      lastError: null,
    });
    return;
  }

  if (status.connected && !rawError) {
    hasTriedAlternateTransport = false;
    preferredTransport = activeTransport;
  }

  // Bidirectional automatic transport failover in `auto` mode:
  // Defaults to WebSocket (`wss://`) to avoid HTTP chunk-buffering stalls on Expo Android /
  // proxies, and automatically falls back to HTTP streaming if a firewall blocks WebSockets
  // (or switches HTTP -> WebSocket if HTTP times out).
  const configuredTransport = parseConfiguredPowerSyncTransport(
    process.env.EXPO_PUBLIC_POWERSYNC_CONNECTION_METHOD
  );
  const nextTransport =
    rawError && configuredTransport === 'auto' && !isSwitchingTransport && !hasTriedAlternateTransport
      ? shouldFailoverPowerSyncTransport(rawError, activeTransport, { isOnline })
      : null;

  if (nextTransport && powerSyncDb && activeConnector) {
    isSwitchingTransport = true;
    hasTriedAlternateTransport = true;
    activeTransport = nextTransport;
    useSyncStore.getState().setPowerSyncStatus({
      connected: false,
      downloading: false,
      uploading: false,
      lastError: null,
    });

    const db = powerSyncDb;
    const connector = activeConnector;
    void db
      .connect(connector, buildPowerSyncConnectOptions(nextTransport))
      .catch((err) => {
        if (powerSyncDb !== db || isPausedOffline || !useAuthStore.getState().isOnline) {
          return;
        }
        console.warn(
          `[PowerSync] Fallback ${nextTransport} transport reconnect failed: ${extractErrorMessage(err)}`
        );
        useSyncStore.getState().setPowerSyncStatus({
          connected: false,
          downloading: false,
          uploading: false,
          lastError: formatPowerSyncErrorMessage(err, {
            transport: nextTransport,
            isOnline: useAuthStore.getState().isOnline,
            willFailover: false,
          }),
        });
      })
      .finally(() => {
        isSwitchingTransport = false;
      });
    return;
  }

  if (isSwitchingTransport && !status.connected) {
    // Suppress stale callbacks emitted while disconnecting the previous stream transport
    return;
  }

  const formattedError = formatPowerSyncErrorMessage(rawError, {
    transport: activeTransport,
    isOnline,
    willFailover: false,
  });

  useSyncStore.getState().setPowerSyncStatus({
    connected: status.connected,
    downloading: status.downloading,
    uploading: status.uploading,
    lastSyncedAt: status.lastSyncedAt ? status.lastSyncedAt.toISOString() : undefined,
    lastError: status.connected && !rawError ? null : formattedError,
  });
}

/**
 * Cleanly pauses the live PowerSync stream while offline without clearing local data,
 * preventing unnecessary retry loops, radio wakeups, and false transport failovers.
 */
export async function pausePowerSyncForOffline(): Promise<void> {
  isPausedOffline = true;
  isSwitchingTransport = false;
  hasTriedAlternateTransport = false;

  useSyncStore.getState().setPowerSyncStatus({
    connected: false,
    downloading: false,
    uploading: false,
    lastError: powerSyncCircuitBrokenReason,
  });

  if (!powerSyncDb) {
    return;
  }

  try {
    await powerSyncDb.disconnect();
  } catch {
    // Best-effort pause when network drops
  }
}

/**
 * Starts native PowerSync real-time SQLite sync if `EXPO_PUBLIC_POWERSYNC_URL` is configured
 * AND the native `OPSQLite` module is compiled into the running binary. Otherwise leaves
 * the app cleanly on the `sqlite-outbox` driver with zero errors.
 */
export async function startPowerSync(
  userId: string,
  options?: { forceRetry?: boolean }
): Promise<boolean> {
  if (options?.forceRetry) {
    powerSyncCircuitBrokenReason = null;
  }

  const isOnline = useAuthStore.getState().isOnline;
  const runtime = getPowerSyncRuntimeInfo();
  useSyncStore.getState().setPowerSyncRuntime({
    driver: runtime.driver,
    configured: runtime.configured,
    nativeReady: runtime.nativeReady,
  });

  if (runtime.driver !== 'powersync' || !runtime.endpoint) {
    return false;
  }

  if (powerSyncDb && activeUserId === userId) {
    if (!isOnline) {
      isPausedOffline = true;
      return true;
    }

    const shouldReconnect =
      Boolean(options?.forceRetry || isPausedOffline || !powerSyncDb.connected) &&
      Boolean(activeConnector) &&
      !isSwitchingTransport;

    if (shouldReconnect && activeConnector) {
      isPausedOffline = false;
      hasTriedAlternateTransport = false;
      activeTransport = resolveInitialTransport();
      useSyncStore.getState().setPowerSyncStatus({
        connected: false,
        downloading: false,
        uploading: false,
        lastError: null,
      });
      try {
        await powerSyncDb.connect(activeConnector, buildPowerSyncConnectOptions(activeTransport));
      } catch {
        // Status listener reports any connection error cleanly
      }
    }
    return true;
  }

  if (powerSyncDb && activeUserId && activeUserId !== userId) {
    await stopPowerSync({ clearLocal: true });
  }

  try {
    // Lazy dynamic import prevents Metro/native crashes when OP-SQLite isn't compiled in
    const { PowerSyncDatabase } = await import('@powersync/react-native');

    const db = new PowerSyncDatabase({
      schema: TaravelPowerSyncSchema,
      database: {
        dbFilename: POWERSYNC_DB_FILENAME,
      },
      logger: createPowerSyncLogger(),
    });

    await db.init();
    powerSyncDb = db;
    activeUserId = userId;

    statusUnsubscribe = db.registerListener({
      statusChanged: (status) => {
        applyPowerSyncStatusToStore(status);
      },
    });

    watchAbortController = new AbortController();
    db.onChange(
      {
        onChange: () => {
          if (mirrorDebounceTimer) {
            clearTimeout(mirrorDebounceTimer);
          }
          mirrorDebounceTimer = setTimeout(() => {
            mirrorDebounceTimer = null;
            if (activeUserId) {
              void mirrorPowerSyncSnapshotToLocalStore(activeUserId).catch((mirrorError) => {
                console.warn(
                  '[PowerSync] Background local mirror failed:',
                  extractErrorMessage(mirrorError)
                );
              });
            }
          }, 250);
        },
      },
      {
        tables: [...POWERSYNC_TABLE_NAMES],
        throttleMs: 300,
        signal: watchAbortController.signal,
      }
    );

    const connector = new TaravelPowerSyncConnector({
      endpoint: runtime.endpoint,
    });
    activeConnector = connector;
    hasTriedAlternateTransport = false;
    activeTransport = resolveInitialTransport();

    if (!useAuthStore.getState().isOnline) {
      isPausedOffline = true;
      await mirrorPowerSyncSnapshotToLocalStore(userId);
      return true;
    }

    isPausedOffline = false;
    await db.connect(connector, buildPowerSyncConnectOptions(activeTransport));

    if (powerSyncDb !== db || powerSyncCircuitBrokenReason) {
      return false;
    }

    await mirrorPowerSyncSnapshotToLocalStore(userId);
    return true;
  } catch (error) {
    // Gracefully fall back to SQLite outbox sync if PowerSync initialization fails at runtime
    useSyncStore.getState().setPowerSyncRuntime({
      driver: 'sqlite-outbox',
      configured: runtime.configured,
      nativeReady: runtime.nativeReady,
    });
    useSyncStore.getState().setSyncStats({
      pendingCount: useSyncStore.getState().pendingCount,
      conflictCount: useSyncStore.getState().conflictCount,
      lastError: error instanceof Error ? error.message : 'PowerSync fallback active',
    });
    powerSyncDb = null;
    activeConnector = null;
    activeUserId = null;
    isSwitchingTransport = false;
    hasTriedAlternateTransport = false;
    isPausedOffline = false;
    return false;
  }
}

export async function stopPowerSync(options?: {
  clearLocal?: boolean;
  preserveCircuitBreaker?: boolean;
}): Promise<void> {
  if (!options?.preserveCircuitBreaker) {
    powerSyncCircuitBrokenReason = null;
  }
  if (mirrorDebounceTimer) {
    clearTimeout(mirrorDebounceTimer);
    mirrorDebounceTimer = null;
  }
  mirrorPendingUserId = null;
  if (watchAbortController) {
    watchAbortController.abort();
    watchAbortController = null;
  }
  if (statusUnsubscribe) {
    statusUnsubscribe();
    statusUnsubscribe = null;
  }

  const db = powerSyncDb;
  powerSyncDb = null;
  activeConnector = null;
  activeUserId = null;
  isSwitchingTransport = false;
  hasTriedAlternateTransport = false;
  isPausedOffline = false;
  if (options?.clearLocal) {
    preferredTransport = DEFAULT_POWERSYNC_TRANSPORT;
    activeTransport = DEFAULT_POWERSYNC_TRANSPORT;
  }

  useSyncStore.getState().setPowerSyncStatus({
    connected: false,
    downloading: false,
    uploading: false,
  });

  if (!db) {
    return;
  }

  try {
    if (options?.clearLocal) {
      await db.disconnectAndClear({ soft: true });
    } else {
      await db.disconnect();
    }
    await db.close();
  } catch {
    // Best-effort cleanup on sign-out
  }
}
