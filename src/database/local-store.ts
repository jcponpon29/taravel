import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

import type {
  ConflictEntityType,
  ConflictResolutionStrategy,
  SyncConflictRecord,
} from '@/database/conflict-resolver';
import {
  CURRENT_SQLITE_SCHEMA_VERSION,
  runSqliteMigrations,
  type SqliteMigratorDb,
} from '@/database/sqlite-migrations';
import { createAsyncWriteQueue } from '@/database/sqlite-write-queue';
import {
  coalesceOutboxMutation,
  type OutboxMutation,
  type SyncEntityType,
  type SyncOperationType,
  type SyncStatus,
} from '@/database/sync-utils';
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

export interface LocalTripRecord extends Trip {
  sync_status: SyncStatus;
  base_snapshot_json?: string | null;
}

export interface LocalItineraryItemRecord extends ItineraryItem {
  sync_status: SyncStatus;
  base_snapshot_json?: string | null;
}

export interface LocalVisitedProvinceRecord extends VisitedProvince {
  sync_status: SyncStatus;
}

export interface LocalTripBudgetRecord extends TripBudget {
  sync_status: SyncStatus;
}

export interface LocalTripParticipantRecord extends TripParticipant {
  sync_status: SyncStatus;
}

export interface LocalTripExpenseRecord extends TripExpense {
  sync_status: SyncStatus;
}

export interface LocalExpenseSettlementRecord extends ExpenseSettlement {
  sync_status: SyncStatus;
}

export type OfflineMapPackStatus = 'downloading' | 'ready' | 'error';
export type OfflineMapPackEngine = 'mapbox-tiles' | 'offline-guide';

export interface LocalOfflineMapPackRecord {
  id: string;
  user_id: string;
  region_id: string;
  name: string;
  subtitle: string;
  style_url: string;
  ne_lat: number;
  ne_lng: number;
  sw_lat: number;
  sw_lng: number;
  min_zoom: number;
  max_zoom: number;
  status: OfflineMapPackStatus;
  progress: number;
  size_bytes: number;
  tile_count: number;
  engine: OfflineMapPackEngine;
  trip_id: string | null;
  last_error: string | null;
  downloaded_at: string | null;
  updated_at: string;
}

export type LocalAiPlanType = 'itinerary' | 'destinations' | 'budget';

export interface LocalAiConversationRecord {
  id: string;
  user_id: string;
  trip_id: string | null;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface LocalAiMessageRecord {
  id: string;
  conversation_id: string;
  user_id: string;
  role: 'user' | 'assistant';
  content: string;
  quick_replies_json: string | null;
  suggested_action_json: string | null;
  model: string | null;
  cached: boolean;
  created_at: string;
}

export interface LocalAiSavedPlanRecord {
  id: string;
  user_id: string;
  trip_id: string | null;
  plan_type: LocalAiPlanType;
  title: string;
  destination: string | null;
  currency: string;
  payload_json: string;
  model: string | null;
  cached: boolean;
  created_at: string;
  updated_at: string;
}

export interface EnqueueOutboxInput {
  id: string;
  user_id: string;
  entity_type: SyncEntityType;
  entity_id: string;
  operation: SyncOperationType;
  payload_json: string;
  idempotency_key: string;
  base_version?: number | null;
  override_base_version?: boolean;
  created_at: string;
  updated_at: string;
}

export interface LocalStorageDiagnostics {
  engine: 'expo-sqlite' | 'web-storage';
  walEnabled: boolean;
  schemaVersion: number;
  cachedTripsCount: number;
  cachedStopsCount: number;
  pendingMutationsCount: number;
  failedMutationsCount: number;
  openConflictsCount: number;
  visitedProvincesCount: number;
  offlineMapPacksCount: number;
  offlineMapBytes: number;
  cachedExpensesCount: number;
  cachedAiPlansCount: number;
}

interface SqliteDbLike extends SqliteMigratorDb {
  runAsync(source: string, ...params: (string | number | null)[]): Promise<unknown>;
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
}

interface LocalTripRow {
  id: string;
  owner_id: string;
  title: string;
  destination: string;
  destination_region: string | null;
  destination_country: string | null;
  start_date: string;
  end_date: string;
  cover_theme: Trip['cover_theme'];
  cover_emoji: string;
  currency: string;
  travelers_count: number;
  notes: string | null;
  latitude: number | null;
  longitude: number | null;
  google_place_id: string | null;
  province_code: string | null;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
  sync_status: SyncStatus;
  base_snapshot_json: string | null;
}

interface LocalItineraryRow {
  id: string;
  trip_id: string;
  created_by: string;
  day_date: string | null;
  start_time: string | null;
  title: string;
  category: ItineraryItem['category'];
  location_name: string | null;
  latitude: number | null;
  longitude: number | null;
  google_place_id: string | null;
  notes: string | null;
  estimated_cost: number | null;
  booking_ref: string | null;
  is_completed: number;
  sort_order: number;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
  sync_status: SyncStatus;
  base_snapshot_json: string | null;
}

interface OutboxRow extends Omit<OutboxMutation, 'base_version'> {
  base_version: number | null | undefined;
}

export interface LocalTravelStore {
  listTrips(userId: string): Promise<LocalTripRecord[]>;
  getTrip(userId: string, tripId: string): Promise<LocalTripRecord | null>;
  upsertTrip(record: LocalTripRecord): Promise<void>;
  upsertTripsBatch(records: readonly LocalTripRecord[]): Promise<void>;
  listTripMembers(tripId: string): Promise<TripMember[]>;
  upsertTripMembersBatch(members: readonly TripMember[]): Promise<void>;
  listItineraryItems(tripId: string): Promise<LocalItineraryItemRecord[]>;
  listAllItineraryItemsForUser(userId: string): Promise<LocalItineraryItemRecord[]>;
  getItineraryItem(itemId: string): Promise<LocalItineraryItemRecord | null>;
  upsertItineraryItem(record: LocalItineraryItemRecord): Promise<void>;
  upsertItineraryItemsBatch(records: readonly LocalItineraryItemRecord[]): Promise<void>;
  enqueueOutbox(input: EnqueueOutboxInput): Promise<void>;
  getDueOutboxMutations(userId: string, nowMs: number, limit: number): Promise<OutboxMutation[]>;
  listOutboxMutations(userId: string, limit?: number): Promise<OutboxMutation[]>;
  retryAllOutboxMutations(userId: string): Promise<number>;
  countPendingOutbox(userId: string): Promise<number>;
  countConflicts(userId: string): Promise<number>;
  removeOutboxMutation(id: string): Promise<void>;
  removeOutboxByEntity(
    userId: string,
    entityType: SyncEntityType,
    entityId: string
  ): Promise<void>;
  markOutboxRetry(id: string, attempts: number, nextRetryAt: number, lastError: string): Promise<void>;
  listConflicts(userId: string, status?: 'open' | 'resolved' | 'all'): Promise<SyncConflictRecord[]>;
  getConflict(conflictId: string): Promise<SyncConflictRecord | null>;
  upsertConflict(record: SyncConflictRecord): Promise<void>;
  markConflictResolved(
    conflictId: string,
    strategy: ConflictResolutionStrategy,
    resolvedAt: string
  ): Promise<void>;
  resolveOpenConflictsForEntity(
    userId: string,
    entityType: ConflictEntityType,
    entityId: string,
    strategy: ConflictResolutionStrategy,
    resolvedAt: string
  ): Promise<void>;
  pruneResolvedConflicts(olderThanIso: string): Promise<void>;
  getMetadata(key: string): Promise<string | null>;
  setMetadata(key: string, value: string): Promise<void>;
  listVisitedProvinces(userId: string): Promise<LocalVisitedProvinceRecord[]>;
  getVisitedProvinceByCode(
    userId: string,
    provinceCode: string
  ): Promise<LocalVisitedProvinceRecord | null>;
  upsertVisitedProvince(record: LocalVisitedProvinceRecord): Promise<void>;
  upsertVisitedProvincesBatch(records: readonly LocalVisitedProvinceRecord[]): Promise<void>;
  getCachedPlacesPayload(cacheKey: string, nowMs?: number): Promise<string | null>;
  setCachedPlacesPayload(cacheKey: string, payloadJson: string, expiresAtMs: number): Promise<void>;
  pruneExpiredPlacesCache(nowMs?: number): Promise<void>;
  listOfflineMapPacks(userId: string): Promise<LocalOfflineMapPackRecord[]>;
  upsertOfflineMapPack(record: LocalOfflineMapPackRecord): Promise<void>;
  deleteOfflineMapPack(userId: string, packId: string): Promise<void>;
  listTripBudgets(tripId: string): Promise<LocalTripBudgetRecord[]>;
  getTripBudgetByCategory(tripId: string, category: string): Promise<LocalTripBudgetRecord | null>;
  upsertTripBudget(record: LocalTripBudgetRecord): Promise<void>;
  upsertTripBudgetsBatch(records: readonly LocalTripBudgetRecord[]): Promise<void>;
  listTripParticipants(tripId: string): Promise<LocalTripParticipantRecord[]>;
  getTripParticipant(participantId: string): Promise<LocalTripParticipantRecord | null>;
  upsertTripParticipant(record: LocalTripParticipantRecord): Promise<void>;
  upsertTripParticipantsBatch(records: readonly LocalTripParticipantRecord[]): Promise<void>;
  listTripExpenses(tripId: string): Promise<LocalTripExpenseRecord[]>;
  getTripExpense(expenseId: string): Promise<LocalTripExpenseRecord | null>;
  upsertTripExpense(record: LocalTripExpenseRecord): Promise<void>;
  upsertTripExpensesBatch(records: readonly LocalTripExpenseRecord[]): Promise<void>;
  listExpenseSettlements(tripId: string): Promise<LocalExpenseSettlementRecord[]>;
  getExpenseSettlement(settlementId: string): Promise<LocalExpenseSettlementRecord | null>;
  upsertExpenseSettlement(record: LocalExpenseSettlementRecord): Promise<void>;
  upsertExpenseSettlementsBatch(records: readonly LocalExpenseSettlementRecord[]): Promise<void>;
  listAiConversations(userId: string): Promise<LocalAiConversationRecord[]>;
  upsertAiConversation(record: LocalAiConversationRecord): Promise<void>;
  deleteAiConversation(userId: string, conversationId: string): Promise<void>;
  listAiMessages(conversationId: string): Promise<LocalAiMessageRecord[]>;
  appendAiMessage(record: LocalAiMessageRecord): Promise<void>;
  listAiSavedPlans(userId: string, planType?: LocalAiPlanType): Promise<LocalAiSavedPlanRecord[]>;
  upsertAiSavedPlan(record: LocalAiSavedPlanRecord): Promise<void>;
  deleteAiSavedPlan(userId: string, planId: string): Promise<void>;
  getStorageDiagnostics(userId: string): Promise<LocalStorageDiagnostics>;
}

const DB_NAME = 'taravel_offline_v1.db';
const WEB_STORAGE_KEY = 'taravel.offline_store.v2';
const LEGACY_WEB_STORAGE_KEY = 'taravel.offline_store.v1';

function rowToTrip(row: LocalTripRow): LocalTripRecord {
  return {
    ...row,
    travelers_count: Number(row.travelers_count) || 1,
    latitude: row.latitude === null || row.latitude === undefined ? null : Number(row.latitude),
    longitude: row.longitude === null || row.longitude === undefined ? null : Number(row.longitude),
    google_place_id: row.google_place_id ?? null,
    province_code: row.province_code ?? null,
    version: Number(row.version) || 1,
    base_snapshot_json: row.base_snapshot_json ?? null,
  };
}

function rowToItinerary(row: LocalItineraryRow): LocalItineraryItemRecord {
  return {
    ...row,
    latitude: row.latitude === null || row.latitude === undefined ? null : Number(row.latitude),
    longitude: row.longitude === null || row.longitude === undefined ? null : Number(row.longitude),
    google_place_id: row.google_place_id ?? null,
    is_completed: Boolean(row.is_completed),
    sort_order: Number(row.sort_order) || 0,
    version: Number(row.version) || 1,
    estimated_cost: row.estimated_cost === null ? null : Number(row.estimated_cost),
    base_snapshot_json: row.base_snapshot_json ?? null,
  };
}

function rowToVisitedProvince(row: LocalVisitedProvinceRecord): LocalVisitedProvinceRecord {
  return {
    ...row,
    visit_count: Number(row.visit_count) || 0,
    rating: row.rating === null || row.rating === undefined ? null : Number(row.rating),
    version: Number(row.version) || 1,
  };
}

function rowToOfflineMapPack(row: LocalOfflineMapPackRecord): LocalOfflineMapPackRecord {
  return {
    ...row,
    ne_lat: Number(row.ne_lat),
    ne_lng: Number(row.ne_lng),
    sw_lat: Number(row.sw_lat),
    sw_lng: Number(row.sw_lng),
    min_zoom: Number(row.min_zoom) || 8,
    max_zoom: Number(row.max_zoom) || 14,
    progress: Number(row.progress) || 0,
    size_bytes: Number(row.size_bytes) || 0,
    tile_count: Number(row.tile_count) || 0,
  };
}

function rowToTripBudget(row: LocalTripBudgetRecord): LocalTripBudgetRecord {
  return {
    ...row,
    limit_cents: Number(row.limit_cents) || 0,
    alert_threshold_pct: Number(row.alert_threshold_pct) || 80,
    version: Number(row.version) || 1,
  };
}

function rowToTripParticipant(row: LocalTripParticipantRecord): LocalTripParticipantRecord {
  return {
    ...row,
    user_id: row.user_id ?? null,
    is_trip_owner: Boolean(row.is_trip_owner),
    version: Number(row.version) || 1,
  };
}

function rowToTripExpense(row: LocalTripExpenseRecord): LocalTripExpenseRecord {
  return {
    ...row,
    itinerary_item_id: row.itinerary_item_id ?? null,
    amount_cents: Number(row.amount_cents) || 0,
    exchange_rate: Number(row.exchange_rate) || 1,
    converted_amount_cents: Number(row.converted_amount_cents) || 0,
    splits_json: typeof row.splits_json === 'string' ? row.splits_json : '[]',
    notes: row.notes ?? null,
    version: Number(row.version) || 1,
  };
}

function rowToExpenseSettlement(row: LocalExpenseSettlementRecord): LocalExpenseSettlementRecord {
  return {
    ...row,
    amount_cents: Number(row.amount_cents) || 0,
    notes: row.notes ?? null,
    version: Number(row.version) || 1,
  };
}

function rowToOutbox(row: OutboxRow): OutboxMutation {
  return {
    ...row,
    base_version:
      row.base_version === null || row.base_version === undefined
        ? null
        : Number(row.base_version),
    attempts: Number(row.attempts) || 0,
    next_retry_at: Number(row.next_retry_at) || 0,
  };
}

let sqliteDbPromise: Promise<SqliteDbLike> | null = null;
let detectedSchemaVersion = CURRENT_SQLITE_SCHEMA_VERSION;
const sqliteWriteQueue = createAsyncWriteQueue();

async function getSqliteDb(): Promise<SqliteDbLike> {
  if (!sqliteDbPromise) {
    sqliteDbPromise = (async () => {
      const SQLite = await import('expo-sqlite');
      const db = (await SQLite.openDatabaseAsync(DB_NAME)) as unknown as SqliteDbLike;
      detectedSchemaVersion = await runSqliteMigrations(db);
      return db;
    })().catch((error) => {
      sqliteDbPromise = null;
      throw error;
    });
  }

  return sqliteDbPromise;
}

class SqliteLocalTravelStore implements LocalTravelStore {
  async listTrips(userId: string): Promise<LocalTripRecord[]> {
    const db = await getSqliteDb();
    const rows = await db.getAllAsync<LocalTripRow>(
      `SELECT DISTINCT t.* FROM local_trips t
       LEFT JOIN local_trip_members m ON m.trip_id = t.id AND m.user_id = ?
       WHERE (t.owner_id = ? OR m.user_id = ?) AND t.deleted_at IS NULL
       ORDER BY t.start_date ASC, t.created_at DESC`,
      userId,
      userId,
      userId
    );
    return rows.map(rowToTrip);
  }

  async getTrip(userId: string, tripId: string): Promise<LocalTripRecord | null> {
    const db = await getSqliteDb();
    const row = await db.getFirstAsync<LocalTripRow>(
      `SELECT t.* FROM local_trips t
       LEFT JOIN local_trip_members m ON m.trip_id = t.id AND m.user_id = ?
       WHERE t.id = ? AND (t.owner_id = ? OR m.user_id = ?)
       LIMIT 1`,
      userId,
      tripId,
      userId,
      userId
    );
    return row ? rowToTrip(row) : null;
  }

  private async upsertTripRaw(db: SqliteDbLike, record: LocalTripRecord): Promise<void> {
    await db.runAsync(
      `INSERT INTO local_trips (
        id, owner_id, title, destination, destination_region, destination_country,
        start_date, end_date, cover_theme, cover_emoji, currency, travelers_count,
        notes, latitude, longitude, google_place_id, province_code,
        version, deleted_at, created_at, updated_at, sync_status, base_snapshot_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        destination = excluded.destination,
        destination_region = excluded.destination_region,
        destination_country = excluded.destination_country,
        start_date = excluded.start_date,
        end_date = excluded.end_date,
        cover_theme = excluded.cover_theme,
        cover_emoji = excluded.cover_emoji,
        currency = excluded.currency,
        travelers_count = excluded.travelers_count,
        notes = excluded.notes,
        latitude = excluded.latitude,
        longitude = excluded.longitude,
        google_place_id = excluded.google_place_id,
        province_code = excluded.province_code,
        version = excluded.version,
        deleted_at = excluded.deleted_at,
        updated_at = excluded.updated_at,
        sync_status = excluded.sync_status,
        base_snapshot_json = excluded.base_snapshot_json`,
      record.id,
      record.owner_id,
      record.title,
      record.destination,
      record.destination_region,
      record.destination_country,
      record.start_date,
      record.end_date,
      record.cover_theme,
      record.cover_emoji,
      record.currency,
      record.travelers_count,
      record.notes,
      record.latitude ?? null,
      record.longitude ?? null,
      record.google_place_id ?? null,
      record.province_code ?? null,
      record.version,
      record.deleted_at,
      record.created_at,
      record.updated_at,
      record.sync_status,
      record.base_snapshot_json ?? null
    );
  }

  async upsertTrip(record: LocalTripRecord): Promise<void> {
    const db = await getSqliteDb();
    await sqliteWriteQueue.run(() => this.upsertTripRaw(db, record));
  }

  async upsertTripsBatch(records: readonly LocalTripRecord[]): Promise<void> {
    if (records.length === 0) {
      return;
    }
    const db = await getSqliteDb();
    await sqliteWriteQueue.runTransaction(db, async () => {
      for (const record of records) {
        await this.upsertTripRaw(db, record);
      }
    });
  }

  async listTripMembers(tripId: string): Promise<TripMember[]> {
    const db = await getSqliteDb();
    return db.getAllAsync<TripMember>(
      `SELECT id, trip_id, user_id, role, joined_at
       FROM local_trip_members
       WHERE trip_id = ?
       ORDER BY joined_at ASC`,
      tripId
    );
  }

  async upsertTripMembersBatch(members: readonly TripMember[]): Promise<void> {
    if (members.length === 0) {
      return;
    }
    const db = await getSqliteDb();
    await sqliteWriteQueue.runTransaction(db, async () => {
      for (const member of members) {
        await db.runAsync(
          `INSERT INTO local_trip_members (id, trip_id, user_id, role, joined_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             role = excluded.role,
             joined_at = excluded.joined_at`,
          member.id,
          member.trip_id,
          member.user_id,
          member.role,
          member.joined_at
        );
      }
    });
  }

  async listItineraryItems(tripId: string): Promise<LocalItineraryItemRecord[]> {
    const db = await getSqliteDb();
    const rows = await db.getAllAsync<LocalItineraryRow>(
      `SELECT * FROM local_itinerary_items
       WHERE trip_id = ? AND deleted_at IS NULL
       ORDER BY CASE WHEN day_date IS NULL THEN 1 ELSE 0 END, day_date ASC, sort_order ASC, start_time ASC`,
      tripId
    );
    return rows.map(rowToItinerary);
  }

  async listAllItineraryItemsForUser(userId: string): Promise<LocalItineraryItemRecord[]> {
    const db = await getSqliteDb();
    const rows = await db.getAllAsync<LocalItineraryRow>(
      `SELECT DISTINCT i.* FROM local_itinerary_items i
       INNER JOIN local_trips t ON t.id = i.trip_id
       LEFT JOIN local_trip_members m ON m.trip_id = t.id AND m.user_id = ?
       WHERE (t.owner_id = ? OR m.user_id = ?) AND t.deleted_at IS NULL AND i.deleted_at IS NULL`,
      userId,
      userId,
      userId
    );
    return rows.map(rowToItinerary);
  }

  async getItineraryItem(itemId: string): Promise<LocalItineraryItemRecord | null> {
    const db = await getSqliteDb();
    const row = await db.getFirstAsync<LocalItineraryRow>(
      `SELECT * FROM local_itinerary_items WHERE id = ?`,
      itemId
    );
    return row ? rowToItinerary(row) : null;
  }

  private async upsertItineraryItemRaw(
    db: SqliteDbLike,
    record: LocalItineraryItemRecord
  ): Promise<void> {
    await db.runAsync(
      `INSERT INTO local_itinerary_items (
        id, trip_id, created_by, day_date, start_time, title, category,
        location_name, latitude, longitude, google_place_id, notes, estimated_cost,
        booking_ref, is_completed, sort_order, version, deleted_at, created_at,
        updated_at, sync_status, base_snapshot_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        day_date = excluded.day_date,
        start_time = excluded.start_time,
        title = excluded.title,
        category = excluded.category,
        location_name = excluded.location_name,
        latitude = excluded.latitude,
        longitude = excluded.longitude,
        google_place_id = excluded.google_place_id,
        notes = excluded.notes,
        estimated_cost = excluded.estimated_cost,
        booking_ref = excluded.booking_ref,
        is_completed = excluded.is_completed,
        sort_order = excluded.sort_order,
        version = excluded.version,
        deleted_at = excluded.deleted_at,
        updated_at = excluded.updated_at,
        sync_status = excluded.sync_status,
        base_snapshot_json = excluded.base_snapshot_json`,
      record.id,
      record.trip_id,
      record.created_by,
      record.day_date,
      record.start_time,
      record.title,
      record.category,
      record.location_name,
      record.latitude ?? null,
      record.longitude ?? null,
      record.google_place_id ?? null,
      record.notes,
      record.estimated_cost,
      record.booking_ref,
      record.is_completed ? 1 : 0,
      record.sort_order,
      record.version,
      record.deleted_at,
      record.created_at,
      record.updated_at,
      record.sync_status,
      record.base_snapshot_json ?? null
    );
  }

  async upsertItineraryItem(record: LocalItineraryItemRecord): Promise<void> {
    const db = await getSqliteDb();
    await sqliteWriteQueue.run(() => this.upsertItineraryItemRaw(db, record));
  }

  async upsertItineraryItemsBatch(records: readonly LocalItineraryItemRecord[]): Promise<void> {
    if (records.length === 0) {
      return;
    }
    const db = await getSqliteDb();
    await sqliteWriteQueue.runTransaction(db, async () => {
      for (const record of records) {
        await this.upsertItineraryItemRaw(db, record);
      }
    });
  }

  async enqueueOutbox(input: EnqueueOutboxInput): Promise<void> {
    const db = await getSqliteDb();
    await sqliteWriteQueue.run(async () => {
      const existingRow = await db.getFirstAsync<OutboxRow>(
        `SELECT * FROM sync_outbox
         WHERE user_id = ? AND entity_type = ? AND entity_id = ?`,
        input.user_id,
        input.entity_type,
        input.entity_id
      );

      const existing = existingRow ? rowToOutbox(existingRow) : null;
      const coalesced = coalesceOutboxMutation(existing, input);

      await db.runAsync(
        `INSERT INTO sync_outbox (
          id, user_id, entity_type, entity_id, operation, payload_json,
          idempotency_key, base_version, attempts, next_retry_at, last_error, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id, entity_type, entity_id) DO UPDATE SET
          operation = excluded.operation,
          payload_json = excluded.payload_json,
          idempotency_key = excluded.idempotency_key,
          base_version = excluded.base_version,
          attempts = excluded.attempts,
          next_retry_at = excluded.next_retry_at,
          last_error = excluded.last_error,
          updated_at = excluded.updated_at`,
        coalesced.id,
        coalesced.user_id,
        coalesced.entity_type,
        coalesced.entity_id,
        coalesced.operation,
        coalesced.payload_json,
        coalesced.idempotency_key,
        coalesced.base_version,
        coalesced.attempts,
        coalesced.next_retry_at,
        coalesced.last_error,
        coalesced.created_at,
        coalesced.updated_at
      );
    });
  }

  async getDueOutboxMutations(
    userId: string,
    nowMs: number,
    limit: number
  ): Promise<OutboxMutation[]> {
    const db = await getSqliteDb();
    const rows = await db.getAllAsync<OutboxRow>(
      `SELECT * FROM sync_outbox
       WHERE user_id = ? AND next_retry_at <= ?
       ORDER BY created_at ASC
       LIMIT ?`,
      userId,
      nowMs,
      limit
    );
    return rows.map(rowToOutbox);
  }

  async listOutboxMutations(userId: string, limit = 50): Promise<OutboxMutation[]> {
    const db = await getSqliteDb();
    const rows = await db.getAllAsync<OutboxRow>(
      `SELECT * FROM sync_outbox
       WHERE user_id = ?
       ORDER BY updated_at DESC
       LIMIT ?`,
      userId,
      limit
    );
    return rows.map(rowToOutbox);
  }

  async retryAllOutboxMutations(userId: string): Promise<number> {
    const db = await getSqliteDb();
    return sqliteWriteQueue.run(async () => {
      const countRow = await db.getFirstAsync<{ cnt: number }>(
        `SELECT count(*) AS cnt FROM sync_outbox WHERE user_id = ?`,
        userId
      );
      await db.runAsync(
        `UPDATE sync_outbox
         SET next_retry_at = 0, attempts = 0, last_error = NULL, updated_at = ?
         WHERE user_id = ?`,
        new Date().toISOString(),
        userId
      );
      return Number(countRow?.cnt ?? 0);
    });
  }

  async countPendingOutbox(userId: string): Promise<number> {
    const db = await getSqliteDb();
    const row = await db.getFirstAsync<{ cnt: number }>(
      `SELECT count(*) AS cnt FROM sync_outbox WHERE user_id = ?`,
      userId
    );
    return Number(row?.cnt ?? 0);
  }

  async countConflicts(userId: string): Promise<number> {
    const db = await getSqliteDb();
    const row = await db.getFirstAsync<{ cnt: number }>(
      `SELECT count(*) AS cnt FROM sync_conflicts WHERE user_id = ? AND status = 'open'`,
      userId
    );
    const conflictTableCount = Number(row?.cnt ?? 0);
    if (conflictTableCount > 0) {
      return conflictTableCount;
    }

    const tripRow = await db.getFirstAsync<{ cnt: number }>(
      `SELECT count(*) AS cnt FROM local_trips WHERE owner_id = ? AND sync_status = 'conflict'`,
      userId
    );
    const itemRow = await db.getFirstAsync<{ cnt: number }>(
      `SELECT count(*) AS cnt FROM local_itinerary_items i
       INNER JOIN local_trips t ON t.id = i.trip_id
       WHERE t.owner_id = ? AND i.sync_status = 'conflict'`,
      userId
    );
    return Number(tripRow?.cnt ?? 0) + Number(itemRow?.cnt ?? 0);
  }

  async removeOutboxMutation(id: string): Promise<void> {
    const db = await getSqliteDb();
    await sqliteWriteQueue.run(() => db.runAsync(`DELETE FROM sync_outbox WHERE id = ?`, id));
  }

  async removeOutboxByEntity(
    userId: string,
    entityType: SyncEntityType,
    entityId: string
  ): Promise<void> {
    const db = await getSqliteDb();
    await sqliteWriteQueue.run(() =>
      db.runAsync(
        `DELETE FROM sync_outbox WHERE user_id = ? AND entity_type = ? AND entity_id = ?`,
        userId,
        entityType,
        entityId
      )
    );
  }

  async markOutboxRetry(
    id: string,
    attempts: number,
    nextRetryAt: number,
    lastError: string
  ): Promise<void> {
    const db = await getSqliteDb();
    await sqliteWriteQueue.run(() =>
      db.runAsync(
        `UPDATE sync_outbox
         SET attempts = ?, next_retry_at = ?, last_error = ?, updated_at = ?
         WHERE id = ?`,
        attempts,
        nextRetryAt,
        lastError.slice(0, 500),
        new Date().toISOString(),
        id
      )
    );
  }

  async listConflicts(
    userId: string,
    status: 'open' | 'resolved' | 'all' = 'open'
  ): Promise<SyncConflictRecord[]> {
    const db = await getSqliteDb();
    if (status === 'all') {
      return db.getAllAsync<SyncConflictRecord>(
        `SELECT * FROM sync_conflicts
         WHERE user_id = ?
         ORDER BY CASE WHEN status = 'open' THEN 0 ELSE 1 END, detected_at DESC
         LIMIT 50`,
        userId
      );
    }
    return db.getAllAsync<SyncConflictRecord>(
      `SELECT * FROM sync_conflicts
       WHERE user_id = ? AND status = ?
       ORDER BY detected_at DESC
       LIMIT 50`,
      userId,
      status
    );
  }

  async getConflict(conflictId: string): Promise<SyncConflictRecord | null> {
    const db = await getSqliteDb();
    return db.getFirstAsync<SyncConflictRecord>(
      `SELECT * FROM sync_conflicts WHERE id = ?`,
      conflictId
    );
  }

  async upsertConflict(record: SyncConflictRecord): Promise<void> {
    const db = await getSqliteDb();
    await sqliteWriteQueue.run(async () => {
      const existingOpen = await db.getFirstAsync<{ id: string }>(
        `SELECT id FROM sync_conflicts
         WHERE user_id = ? AND entity_type = ? AND entity_id = ? AND status = 'open'`,
        record.user_id,
        record.entity_type,
        record.entity_id
      );

      if (existingOpen) {
        await db.runAsync(
          `UPDATE sync_conflicts
           SET trip_id = ?, entity_title = ?, base_json = ?, local_json = ?, server_json = ?,
               conflicting_fields_json = ?, detected_at = ?
           WHERE id = ?`,
          record.trip_id,
          record.entity_title,
          record.base_json,
          record.local_json,
          record.server_json,
          record.conflicting_fields_json,
          record.detected_at,
          existingOpen.id
        );
        return;
      }

      await db.runAsync(
        `INSERT INTO sync_conflicts (
          id, user_id, entity_type, entity_id, trip_id, entity_title,
          base_json, local_json, server_json, conflicting_fields_json,
          status, resolution_strategy, detected_at, resolved_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        record.id,
        record.user_id,
        record.entity_type,
        record.entity_id,
        record.trip_id,
        record.entity_title,
        record.base_json,
        record.local_json,
        record.server_json,
        record.conflicting_fields_json,
        record.status,
        record.resolution_strategy,
        record.detected_at,
        record.resolved_at
      );
    });
  }

  async markConflictResolved(
    conflictId: string,
    strategy: ConflictResolutionStrategy,
    resolvedAt: string
  ): Promise<void> {
    const db = await getSqliteDb();
    await sqliteWriteQueue.run(() =>
      db.runAsync(
        `UPDATE sync_conflicts
         SET status = 'resolved', resolution_strategy = ?, resolved_at = ?
         WHERE id = ?`,
        strategy,
        resolvedAt,
        conflictId
      )
    );
  }

  async resolveOpenConflictsForEntity(
    userId: string,
    entityType: ConflictEntityType,
    entityId: string,
    strategy: ConflictResolutionStrategy,
    resolvedAt: string
  ): Promise<void> {
    const db = await getSqliteDb();
    await sqliteWriteQueue.run(() =>
      db.runAsync(
        `UPDATE sync_conflicts
         SET status = 'resolved', resolution_strategy = ?, resolved_at = ?
         WHERE user_id = ? AND entity_type = ? AND entity_id = ? AND status = 'open'`,
        strategy,
        resolvedAt,
        userId,
        entityType,
        entityId
      )
    );
  }

  async pruneResolvedConflicts(olderThanIso: string): Promise<void> {
    const db = await getSqliteDb();
    await sqliteWriteQueue.run(() =>
      db.runAsync(
        `DELETE FROM sync_conflicts
         WHERE status = 'resolved' AND resolved_at IS NOT NULL AND resolved_at < ?`,
        olderThanIso
      )
    );
  }

  async getMetadata(key: string): Promise<string | null> {
    const db = await getSqliteDb();
    const row = await db.getFirstAsync<{ value: string }>(
      `SELECT value FROM sync_metadata WHERE key = ?`,
      key
    );
    return row?.value ?? null;
  }

  async setMetadata(key: string, value: string): Promise<void> {
    const db = await getSqliteDb();
    await sqliteWriteQueue.run(() =>
      db.runAsync(
        `INSERT INTO sync_metadata (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        key,
        value
      )
    );
  }

  async listVisitedProvinces(userId: string): Promise<LocalVisitedProvinceRecord[]> {
    const db = await getSqliteDb();
    const rows = await db.getAllAsync<LocalVisitedProvinceRecord>(
      `SELECT * FROM local_visited_provinces
       WHERE user_id = ? AND deleted_at IS NULL
       ORDER BY status ASC, updated_at DESC`,
      userId
    );
    return rows.map(rowToVisitedProvince);
  }

  async getVisitedProvinceByCode(
    userId: string,
    provinceCode: string
  ): Promise<LocalVisitedProvinceRecord | null> {
    const db = await getSqliteDb();
    const row = await db.getFirstAsync<LocalVisitedProvinceRecord>(
      `SELECT * FROM local_visited_provinces
       WHERE user_id = ? AND province_code = ?
       LIMIT 1`,
      userId,
      provinceCode.toUpperCase()
    );
    return row ? rowToVisitedProvince(row) : null;
  }

  private async upsertVisitedProvinceRaw(
    db: SqliteDbLike,
    record: LocalVisitedProvinceRecord
  ): Promise<void> {
    await db.runAsync(
      `INSERT INTO local_visited_provinces (
        id, user_id, province_code, country_code, province_name, island_group,
        status, first_visited_at, last_visited_at, visit_count, rating, notes,
        version, deleted_at, created_at, updated_at, sync_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, province_code) DO UPDATE SET
        id = excluded.id,
        province_name = excluded.province_name,
        island_group = excluded.island_group,
        status = excluded.status,
        first_visited_at = excluded.first_visited_at,
        last_visited_at = excluded.last_visited_at,
        visit_count = excluded.visit_count,
        rating = excluded.rating,
        notes = excluded.notes,
        version = excluded.version,
        deleted_at = excluded.deleted_at,
        updated_at = excluded.updated_at,
        sync_status = excluded.sync_status`,
      record.id,
      record.user_id,
      record.province_code.toUpperCase(),
      record.country_code,
      record.province_name,
      record.island_group,
      record.status,
      record.first_visited_at,
      record.last_visited_at,
      record.visit_count,
      record.rating,
      record.notes,
      record.version,
      record.deleted_at,
      record.created_at,
      record.updated_at,
      record.sync_status
    );
  }

  async upsertVisitedProvince(record: LocalVisitedProvinceRecord): Promise<void> {
    const db = await getSqliteDb();
    await sqliteWriteQueue.run(() => this.upsertVisitedProvinceRaw(db, record));
  }

  async upsertVisitedProvincesBatch(records: readonly LocalVisitedProvinceRecord[]): Promise<void> {
    if (records.length === 0) {
      return;
    }
    const db = await getSqliteDb();
    await sqliteWriteQueue.runTransaction(db, async () => {
      for (const record of records) {
        await this.upsertVisitedProvinceRaw(db, record);
      }
    });
  }

  async getCachedPlacesPayload(cacheKey: string, nowMs = Date.now()): Promise<string | null> {
    const db = await getSqliteDb();
    const row = await db.getFirstAsync<{ payload_json: string; expires_at: number }>(
      `SELECT payload_json, expires_at FROM local_places_cache WHERE cache_key = ?`,
      cacheKey
    );
    if (!row || Number(row.expires_at) <= nowMs) {
      return null;
    }
    return row.payload_json;
  }

  async setCachedPlacesPayload(
    cacheKey: string,
    payloadJson: string,
    expiresAtMs: number
  ): Promise<void> {
    const db = await getSqliteDb();
    await sqliteWriteQueue.run(() =>
      db.runAsync(
        `INSERT INTO local_places_cache (cache_key, payload_json, expires_at, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(cache_key) DO UPDATE SET
           payload_json = excluded.payload_json,
           expires_at = excluded.expires_at,
           updated_at = excluded.updated_at`,
        cacheKey,
        payloadJson,
        expiresAtMs,
        new Date().toISOString()
      )
    );
  }

  async pruneExpiredPlacesCache(nowMs = Date.now()): Promise<void> {
    const db = await getSqliteDb();
    await sqliteWriteQueue.run(() =>
      db.runAsync(`DELETE FROM local_places_cache WHERE expires_at <= ?`, nowMs)
    );
  }

  async listOfflineMapPacks(userId: string): Promise<LocalOfflineMapPackRecord[]> {
    const db = await getSqliteDb();
    const rows = await db.getAllAsync<LocalOfflineMapPackRecord>(
      `SELECT * FROM local_offline_map_packs
       WHERE user_id = ?
       ORDER BY updated_at DESC`,
      userId
    );
    return rows.map(rowToOfflineMapPack);
  }

  async upsertOfflineMapPack(record: LocalOfflineMapPackRecord): Promise<void> {
    const db = await getSqliteDb();
    await sqliteWriteQueue.run(() =>
      db.runAsync(
        `INSERT INTO local_offline_map_packs (
          id, user_id, region_id, name, subtitle, style_url,
          ne_lat, ne_lng, sw_lat, sw_lng, min_zoom, max_zoom,
          status, progress, size_bytes, tile_count, engine, trip_id,
          last_error, downloaded_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          subtitle = excluded.subtitle,
          style_url = excluded.style_url,
          ne_lat = excluded.ne_lat,
          ne_lng = excluded.ne_lng,
          sw_lat = excluded.sw_lat,
          sw_lng = excluded.sw_lng,
          min_zoom = excluded.min_zoom,
          max_zoom = excluded.max_zoom,
          status = excluded.status,
          progress = excluded.progress,
          size_bytes = excluded.size_bytes,
          tile_count = excluded.tile_count,
          engine = excluded.engine,
          trip_id = excluded.trip_id,
          last_error = excluded.last_error,
          downloaded_at = excluded.downloaded_at,
          updated_at = excluded.updated_at`,
        record.id,
        record.user_id,
        record.region_id,
        record.name,
        record.subtitle,
        record.style_url,
        record.ne_lat,
        record.ne_lng,
        record.sw_lat,
        record.sw_lng,
        record.min_zoom,
        record.max_zoom,
        record.status,
        record.progress,
        record.size_bytes,
        record.tile_count,
        record.engine,
        record.trip_id,
        record.last_error,
        record.downloaded_at,
        record.updated_at
      )
    );
  }

  async deleteOfflineMapPack(userId: string, packId: string): Promise<void> {
    const db = await getSqliteDb();
    await sqliteWriteQueue.run(() =>
      db.runAsync(
        `DELETE FROM local_offline_map_packs WHERE user_id = ? AND id = ?`,
        userId,
        packId
      )
    );
  }

  async listTripBudgets(tripId: string): Promise<LocalTripBudgetRecord[]> {
    const db = await getSqliteDb();
    const rows = await db.getAllAsync<LocalTripBudgetRecord>(
      `SELECT * FROM local_trip_budgets
       WHERE trip_id = ? AND deleted_at IS NULL
       ORDER BY CASE WHEN category = 'overall' THEN 0 ELSE 1 END, category ASC`,
      tripId
    );
    return rows.map(rowToTripBudget);
  }

  async getTripBudgetByCategory(
    tripId: string,
    category: string
  ): Promise<LocalTripBudgetRecord | null> {
    const db = await getSqliteDb();
    const row = await db.getFirstAsync<LocalTripBudgetRecord>(
      `SELECT * FROM local_trip_budgets
       WHERE trip_id = ? AND category = ?
       LIMIT 1`,
      tripId,
      category
    );
    return row ? rowToTripBudget(row) : null;
  }

  private async upsertTripBudgetRaw(
    db: SqliteDbLike,
    record: LocalTripBudgetRecord
  ): Promise<void> {
    await db.runAsync(
      `INSERT INTO local_trip_budgets (
        id, trip_id, category, limit_cents, currency, alert_threshold_pct,
        version, deleted_at, created_at, updated_at, sync_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(trip_id, category) DO UPDATE SET
        id = excluded.id,
        limit_cents = excluded.limit_cents,
        currency = excluded.currency,
        alert_threshold_pct = excluded.alert_threshold_pct,
        version = excluded.version,
        deleted_at = excluded.deleted_at,
        updated_at = excluded.updated_at,
        sync_status = excluded.sync_status`,
      record.id,
      record.trip_id,
      record.category,
      record.limit_cents,
      record.currency,
      record.alert_threshold_pct,
      record.version,
      record.deleted_at,
      record.created_at,
      record.updated_at,
      record.sync_status
    );
  }

  async upsertTripBudget(record: LocalTripBudgetRecord): Promise<void> {
    const db = await getSqliteDb();
    await sqliteWriteQueue.run(() => this.upsertTripBudgetRaw(db, record));
  }

  async upsertTripBudgetsBatch(records: readonly LocalTripBudgetRecord[]): Promise<void> {
    if (records.length === 0) {
      return;
    }
    const db = await getSqliteDb();
    await sqliteWriteQueue.runTransaction(db, async () => {
      for (const record of records) {
        await this.upsertTripBudgetRaw(db, record);
      }
    });
  }

  async listTripParticipants(tripId: string): Promise<LocalTripParticipantRecord[]> {
    const db = await getSqliteDb();
    const rows = await db.getAllAsync<LocalTripParticipantRecord>(
      `SELECT * FROM local_trip_participants
       WHERE trip_id = ? AND deleted_at IS NULL
       ORDER BY is_trip_owner DESC, created_at ASC`,
      tripId
    );
    return rows.map(rowToTripParticipant);
  }

  async getTripParticipant(participantId: string): Promise<LocalTripParticipantRecord | null> {
    const db = await getSqliteDb();
    const row = await db.getFirstAsync<LocalTripParticipantRecord>(
      `SELECT * FROM local_trip_participants WHERE id = ? LIMIT 1`,
      participantId
    );
    return row ? rowToTripParticipant(row) : null;
  }

  private async upsertTripParticipantRaw(
    db: SqliteDbLike,
    record: LocalTripParticipantRecord
  ): Promise<void> {
    await db.runAsync(
      `INSERT INTO local_trip_participants (
        id, trip_id, user_id, display_name, avatar_emoji, avatar_color,
        is_trip_owner, version, deleted_at, created_at, updated_at, sync_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        user_id = excluded.user_id,
        display_name = excluded.display_name,
        avatar_emoji = excluded.avatar_emoji,
        avatar_color = excluded.avatar_color,
        is_trip_owner = excluded.is_trip_owner,
        version = excluded.version,
        deleted_at = excluded.deleted_at,
        updated_at = excluded.updated_at,
        sync_status = excluded.sync_status`,
      record.id,
      record.trip_id,
      record.user_id,
      record.display_name,
      record.avatar_emoji,
      record.avatar_color,
      record.is_trip_owner ? 1 : 0,
      record.version,
      record.deleted_at,
      record.created_at,
      record.updated_at,
      record.sync_status
    );
  }

  async upsertTripParticipant(record: LocalTripParticipantRecord): Promise<void> {
    const db = await getSqliteDb();
    await sqliteWriteQueue.run(() => this.upsertTripParticipantRaw(db, record));
  }

  async upsertTripParticipantsBatch(records: readonly LocalTripParticipantRecord[]): Promise<void> {
    if (records.length === 0) {
      return;
    }
    const db = await getSqliteDb();
    await sqliteWriteQueue.runTransaction(db, async () => {
      for (const record of records) {
        await this.upsertTripParticipantRaw(db, record);
      }
    });
  }

  async listTripExpenses(tripId: string): Promise<LocalTripExpenseRecord[]> {
    const db = await getSqliteDb();
    const rows = await db.getAllAsync<LocalTripExpenseRecord>(
      `SELECT * FROM local_trip_expenses
       WHERE trip_id = ? AND deleted_at IS NULL
       ORDER BY expense_date DESC, created_at DESC`,
      tripId
    );
    return rows.map(rowToTripExpense);
  }

  async getTripExpense(expenseId: string): Promise<LocalTripExpenseRecord | null> {
    const db = await getSqliteDb();
    const row = await db.getFirstAsync<LocalTripExpenseRecord>(
      `SELECT * FROM local_trip_expenses WHERE id = ? LIMIT 1`,
      expenseId
    );
    return row ? rowToTripExpense(row) : null;
  }

  private async upsertTripExpenseRaw(
    db: SqliteDbLike,
    record: LocalTripExpenseRecord
  ): Promise<void> {
    await db.runAsync(
      `INSERT INTO local_trip_expenses (
        id, trip_id, created_by, itinerary_item_id, title, category,
        amount_cents, currency, exchange_rate, converted_amount_cents,
        expense_date, paid_by_participant_id, split_type, splits_json,
        payment_method, notes, version, deleted_at, created_at, updated_at, sync_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        itinerary_item_id = excluded.itinerary_item_id,
        title = excluded.title,
        category = excluded.category,
        amount_cents = excluded.amount_cents,
        currency = excluded.currency,
        exchange_rate = excluded.exchange_rate,
        converted_amount_cents = excluded.converted_amount_cents,
        expense_date = excluded.expense_date,
        paid_by_participant_id = excluded.paid_by_participant_id,
        split_type = excluded.split_type,
        splits_json = excluded.splits_json,
        payment_method = excluded.payment_method,
        notes = excluded.notes,
        version = excluded.version,
        deleted_at = excluded.deleted_at,
        updated_at = excluded.updated_at,
        sync_status = excluded.sync_status`,
      record.id,
      record.trip_id,
      record.created_by,
      record.itinerary_item_id,
      record.title,
      record.category,
      record.amount_cents,
      record.currency,
      record.exchange_rate,
      record.converted_amount_cents,
      record.expense_date,
      record.paid_by_participant_id,
      record.split_type,
      record.splits_json,
      record.payment_method,
      record.notes,
      record.version,
      record.deleted_at,
      record.created_at,
      record.updated_at,
      record.sync_status
    );
  }

  async upsertTripExpense(record: LocalTripExpenseRecord): Promise<void> {
    const db = await getSqliteDb();
    await sqliteWriteQueue.run(() => this.upsertTripExpenseRaw(db, record));
  }

  async upsertTripExpensesBatch(records: readonly LocalTripExpenseRecord[]): Promise<void> {
    if (records.length === 0) {
      return;
    }
    const db = await getSqliteDb();
    await sqliteWriteQueue.runTransaction(db, async () => {
      for (const record of records) {
        await this.upsertTripExpenseRaw(db, record);
      }
    });
  }

  async listExpenseSettlements(tripId: string): Promise<LocalExpenseSettlementRecord[]> {
    const db = await getSqliteDb();
    const rows = await db.getAllAsync<LocalExpenseSettlementRecord>(
      `SELECT * FROM local_expense_settlements
       WHERE trip_id = ? AND deleted_at IS NULL
       ORDER BY settlement_date DESC, created_at DESC`,
      tripId
    );
    return rows.map(rowToExpenseSettlement);
  }

  async getExpenseSettlement(settlementId: string): Promise<LocalExpenseSettlementRecord | null> {
    const db = await getSqliteDb();
    const row = await db.getFirstAsync<LocalExpenseSettlementRecord>(
      `SELECT * FROM local_expense_settlements WHERE id = ? LIMIT 1`,
      settlementId
    );
    return row ? rowToExpenseSettlement(row) : null;
  }

  private async upsertExpenseSettlementRaw(
    db: SqliteDbLike,
    record: LocalExpenseSettlementRecord
  ): Promise<void> {
    await db.runAsync(
      `INSERT INTO local_expense_settlements (
        id, trip_id, created_by, from_participant_id, to_participant_id,
        amount_cents, currency, settlement_date, payment_method, notes,
        version, deleted_at, created_at, updated_at, sync_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        from_participant_id = excluded.from_participant_id,
        to_participant_id = excluded.to_participant_id,
        amount_cents = excluded.amount_cents,
        currency = excluded.currency,
        settlement_date = excluded.settlement_date,
        payment_method = excluded.payment_method,
        notes = excluded.notes,
        version = excluded.version,
        deleted_at = excluded.deleted_at,
        updated_at = excluded.updated_at,
        sync_status = excluded.sync_status`,
      record.id,
      record.trip_id,
      record.created_by,
      record.from_participant_id,
      record.to_participant_id,
      record.amount_cents,
      record.currency,
      record.settlement_date,
      record.payment_method,
      record.notes,
      record.version,
      record.deleted_at,
      record.created_at,
      record.updated_at,
      record.sync_status
    );
  }

  async upsertExpenseSettlement(record: LocalExpenseSettlementRecord): Promise<void> {
    const db = await getSqliteDb();
    await sqliteWriteQueue.run(() => this.upsertExpenseSettlementRaw(db, record));
  }

  async upsertExpenseSettlementsBatch(
    records: readonly LocalExpenseSettlementRecord[]
  ): Promise<void> {
    if (records.length === 0) {
      return;
    }
    const db = await getSqliteDb();
    await sqliteWriteQueue.runTransaction(db, async () => {
      for (const record of records) {
        await this.upsertExpenseSettlementRaw(db, record);
      }
    });
  }

  async listAiConversations(userId: string): Promise<LocalAiConversationRecord[]> {
    const db = await getSqliteDb();
    const rows = await db.getAllAsync<LocalAiConversationRecord>(
      `SELECT * FROM local_ai_conversations
       WHERE user_id = ?
       ORDER BY updated_at DESC
       LIMIT 40`,
      userId
    );
    return rows.map((row) => ({
      ...row,
      trip_id: row.trip_id ?? null,
    }));
  }

  async upsertAiConversation(record: LocalAiConversationRecord): Promise<void> {
    const db = await getSqliteDb();
    await sqliteWriteQueue.run(() =>
      db.runAsync(
        `INSERT INTO local_ai_conversations (
          id, user_id, trip_id, title, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          trip_id = excluded.trip_id,
          title = excluded.title,
          updated_at = excluded.updated_at`,
        record.id,
        record.user_id,
        record.trip_id,
        record.title,
        record.created_at,
        record.updated_at
      )
    );
  }

  async deleteAiConversation(userId: string, conversationId: string): Promise<void> {
    const db = await getSqliteDb();
    await sqliteWriteQueue.runTransaction(db, async () => {
      await db.runAsync(
        `DELETE FROM local_ai_messages WHERE conversation_id = ? AND user_id = ?`,
        conversationId,
        userId
      );
      await db.runAsync(
        `DELETE FROM local_ai_conversations WHERE id = ? AND user_id = ?`,
        conversationId,
        userId
      );
    });
  }

  async listAiMessages(conversationId: string): Promise<LocalAiMessageRecord[]> {
    const db = await getSqliteDb();
    const rows = await db.getAllAsync<Omit<LocalAiMessageRecord, 'cached'> & { cached: number }>(
      `SELECT * FROM local_ai_messages
       WHERE conversation_id = ?
       ORDER BY created_at ASC
       LIMIT 120`,
      conversationId
    );
    return rows.map((row) => ({
      ...row,
      quick_replies_json: row.quick_replies_json ?? null,
      suggested_action_json: row.suggested_action_json ?? null,
      model: row.model ?? null,
      cached: Boolean(row.cached),
    }));
  }

  async appendAiMessage(record: LocalAiMessageRecord): Promise<void> {
    const db = await getSqliteDb();
    await sqliteWriteQueue.run(() =>
      db.runAsync(
        `INSERT INTO local_ai_messages (
          id, conversation_id, user_id, role, content,
          quick_replies_json, suggested_action_json, model, cached, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          content = excluded.content,
          quick_replies_json = excluded.quick_replies_json,
          suggested_action_json = excluded.suggested_action_json,
          model = excluded.model,
          cached = excluded.cached`,
        record.id,
        record.conversation_id,
        record.user_id,
        record.role,
        record.content,
        record.quick_replies_json,
        record.suggested_action_json,
        record.model,
        record.cached ? 1 : 0,
        record.created_at
      )
    );
  }

  async listAiSavedPlans(
    userId: string,
    planType?: LocalAiPlanType
  ): Promise<LocalAiSavedPlanRecord[]> {
    const db = await getSqliteDb();
    const rows = planType
      ? await db.getAllAsync<Omit<LocalAiSavedPlanRecord, 'cached'> & { cached: number }>(
          `SELECT * FROM local_ai_saved_plans
           WHERE user_id = ? AND plan_type = ?
           ORDER BY updated_at DESC
           LIMIT 30`,
          userId,
          planType
        )
      : await db.getAllAsync<Omit<LocalAiSavedPlanRecord, 'cached'> & { cached: number }>(
          `SELECT * FROM local_ai_saved_plans
           WHERE user_id = ?
           ORDER BY updated_at DESC
           LIMIT 50`,
          userId
        );
    return rows.map((row) => ({
      ...row,
      trip_id: row.trip_id ?? null,
      destination: row.destination ?? null,
      model: row.model ?? null,
      cached: Boolean(row.cached),
    }));
  }

  async upsertAiSavedPlan(record: LocalAiSavedPlanRecord): Promise<void> {
    const db = await getSqliteDb();
    await sqliteWriteQueue.run(() =>
      db.runAsync(
        `INSERT INTO local_ai_saved_plans (
          id, user_id, trip_id, plan_type, title, destination,
          currency, payload_json, model, cached, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          trip_id = excluded.trip_id,
          title = excluded.title,
          destination = excluded.destination,
          currency = excluded.currency,
          payload_json = excluded.payload_json,
          model = excluded.model,
          cached = excluded.cached,
          updated_at = excluded.updated_at`,
        record.id,
        record.user_id,
        record.trip_id,
        record.plan_type,
        record.title,
        record.destination,
        record.currency,
        record.payload_json,
        record.model,
        record.cached ? 1 : 0,
        record.created_at,
        record.updated_at
      )
    );
  }

  async deleteAiSavedPlan(userId: string, planId: string): Promise<void> {
    const db = await getSqliteDb();
    await sqliteWriteQueue.run(() =>
      db.runAsync(`DELETE FROM local_ai_saved_plans WHERE id = ? AND user_id = ?`, planId, userId)
    );
  }

  async getStorageDiagnostics(userId: string): Promise<LocalStorageDiagnostics> {
    const db = await getSqliteDb();
    const [
      tripsRow,
      stopsRow,
      pendingRow,
      failedRow,
      conflictsRow,
      provincesRow,
      mapPacksRow,
      expensesRow,
      aiPlansRow,
      journalRow,
    ] = await Promise.all([
      db.getFirstAsync<{ cnt: number }>(
        `SELECT count(DISTINCT t.id) AS cnt FROM local_trips t
         LEFT JOIN local_trip_members m ON m.trip_id = t.id AND m.user_id = ?
         WHERE (t.owner_id = ? OR m.user_id = ?) AND t.deleted_at IS NULL`,
        userId,
        userId,
        userId
      ),
      db.getFirstAsync<{ cnt: number }>(
        `SELECT count(DISTINCT i.id) AS cnt FROM local_itinerary_items i
         INNER JOIN local_trips t ON t.id = i.trip_id
         LEFT JOIN local_trip_members m ON m.trip_id = t.id AND m.user_id = ?
         WHERE (t.owner_id = ? OR m.user_id = ?) AND t.deleted_at IS NULL AND i.deleted_at IS NULL`,
        userId,
        userId,
        userId
      ),
      db.getFirstAsync<{ cnt: number }>(
        `SELECT count(*) AS cnt FROM sync_outbox WHERE user_id = ?`,
        userId
      ),
      db.getFirstAsync<{ cnt: number }>(
        `SELECT count(*) AS cnt FROM sync_outbox WHERE user_id = ? AND attempts > 0`,
        userId
      ),
      db.getFirstAsync<{ cnt: number }>(
        `SELECT count(*) AS cnt FROM sync_conflicts WHERE user_id = ? AND status = 'open'`,
        userId
      ),
      db.getFirstAsync<{ cnt: number }>(
        `SELECT count(*) AS cnt FROM local_visited_provinces
         WHERE user_id = ? AND status = 'visited' AND deleted_at IS NULL`,
        userId
      ),
      db.getFirstAsync<{ cnt: number; total_bytes: number | null }>(
        `SELECT count(*) AS cnt, COALESCE(sum(size_bytes), 0) AS total_bytes
         FROM local_offline_map_packs
         WHERE user_id = ? AND status = 'ready'`,
        userId
      ),
      db.getFirstAsync<{ cnt: number }>(
        `SELECT count(DISTINCT e.id) AS cnt FROM local_trip_expenses e
         INNER JOIN local_trips t ON t.id = e.trip_id
         LEFT JOIN local_trip_members m ON m.trip_id = t.id AND m.user_id = ?
         WHERE (t.owner_id = ? OR m.user_id = ?) AND t.deleted_at IS NULL AND e.deleted_at IS NULL`,
        userId,
        userId,
        userId
      ),
      db.getFirstAsync<{ cnt: number }>(
        `SELECT count(*) AS cnt FROM local_ai_saved_plans WHERE user_id = ?`,
        userId
      ),
      db.getFirstAsync<{ journal_mode: string }>('PRAGMA journal_mode;'),
    ]);

    return {
      engine: 'expo-sqlite',
      walEnabled: String(journalRow?.journal_mode ?? '').toLowerCase() === 'wal',
      schemaVersion: detectedSchemaVersion,
      cachedTripsCount: Number(tripsRow?.cnt ?? 0),
      cachedStopsCount: Number(stopsRow?.cnt ?? 0),
      pendingMutationsCount: Number(pendingRow?.cnt ?? 0),
      failedMutationsCount: Number(failedRow?.cnt ?? 0),
      openConflictsCount: Number(conflictsRow?.cnt ?? 0),
      visitedProvincesCount: Number(provincesRow?.cnt ?? 0),
      offlineMapPacksCount: Number(mapPacksRow?.cnt ?? 0),
      offlineMapBytes: Number(mapPacksRow?.total_bytes ?? 0),
      cachedExpensesCount: Number(expensesRow?.cnt ?? 0),
      cachedAiPlansCount: Number(aiPlansRow?.cnt ?? 0),
    };
  }
}

interface WebPlacesCacheEntry {
  payload_json: string;
  expires_at: number;
  updated_at: string;
}

interface WebStoreSnapshot {
  trips: Record<string, LocalTripRecord>;
  tripMembers: Record<string, TripMember>;
  items: Record<string, LocalItineraryItemRecord>;
  outbox: Record<string, OutboxMutation>;
  conflicts: Record<string, SyncConflictRecord>;
  visitedProvinces: Record<string, LocalVisitedProvinceRecord>;
  placesCache: Record<string, WebPlacesCacheEntry>;
  offlineMapPacks: Record<string, LocalOfflineMapPackRecord>;
  tripBudgets: Record<string, LocalTripBudgetRecord>;
  tripParticipants: Record<string, LocalTripParticipantRecord>;
  tripExpenses: Record<string, LocalTripExpenseRecord>;
  expenseSettlements: Record<string, LocalExpenseSettlementRecord>;
  aiConversations: Record<string, LocalAiConversationRecord>;
  aiMessages: Record<string, LocalAiMessageRecord>;
  aiSavedPlans: Record<string, LocalAiSavedPlanRecord>;
  metadata: Record<string, string>;
}

function emptyWebSnapshot(): WebStoreSnapshot {
  return {
    trips: {},
    tripMembers: {},
    items: {},
    outbox: {},
    conflicts: {},
    visitedProvinces: {},
    placesCache: {},
    offlineMapPacks: {},
    tripBudgets: {},
    tripParticipants: {},
    tripExpenses: {},
    expenseSettlements: {},
    aiConversations: {},
    aiMessages: {},
    aiSavedPlans: {},
    metadata: {},
  };
}

class WebLocalTravelStore implements LocalTravelStore {
  private memory: WebStoreSnapshot | null = null;

  private load(): WebStoreSnapshot {
    if (this.memory) {
      return this.memory;
    }
    try {
      if (typeof globalThis.localStorage !== 'undefined') {
        const raw =
          globalThis.localStorage.getItem(WEB_STORAGE_KEY) ??
          globalThis.localStorage.getItem(LEGACY_WEB_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<WebStoreSnapshot>;
          this.memory = {
            trips: parsed.trips ?? {},
            tripMembers: parsed.tripMembers ?? {},
            items: parsed.items ?? {},
            outbox: parsed.outbox ?? {},
            conflicts: parsed.conflicts ?? {},
            visitedProvinces: parsed.visitedProvinces ?? {},
            placesCache: parsed.placesCache ?? {},
            offlineMapPacks: parsed.offlineMapPacks ?? {},
            tripBudgets: parsed.tripBudgets ?? {},
            tripParticipants: parsed.tripParticipants ?? {},
            tripExpenses: parsed.tripExpenses ?? {},
            expenseSettlements: parsed.expenseSettlements ?? {},
            aiConversations: parsed.aiConversations ?? {},
            aiMessages: parsed.aiMessages ?? {},
            aiSavedPlans: parsed.aiSavedPlans ?? {},
            metadata: parsed.metadata ?? {},
          };
          return this.memory;
        }
      }
    } catch {
      // Fallback to in-memory storage if web storage is blocked
    }
    this.memory = emptyWebSnapshot();
    return this.memory;
  }

  private persist(): void {
    if (!this.memory) {
      return;
    }
    try {
      if (typeof globalThis.localStorage !== 'undefined') {
        globalThis.localStorage.setItem(WEB_STORAGE_KEY, JSON.stringify(this.memory));
      }
    } catch {
      // Ignore quota errors on restricted web browsers
    }
  }

  private getAccessibleTripIds(snap: WebStoreSnapshot, userId: string): Set<string> {
    const ids = new Set<string>();
    for (const trip of Object.values(snap.trips)) {
      if (trip.owner_id === userId) {
        ids.add(trip.id);
      }
    }
    for (const member of Object.values(snap.tripMembers)) {
      if (member.user_id === userId) {
        ids.add(member.trip_id);
      }
    }
    return ids;
  }

  async listTrips(userId: string): Promise<LocalTripRecord[]> {
    const snap = this.load();
    const accessible = this.getAccessibleTripIds(snap, userId);
    return Object.values(snap.trips)
      .filter((trip) => accessible.has(trip.id) && !trip.deleted_at)
      .sort(
        (a, b) =>
          a.start_date.localeCompare(b.start_date) || b.created_at.localeCompare(a.created_at)
      );
  }

  async getTrip(userId: string, tripId: string): Promise<LocalTripRecord | null> {
    const snap = this.load();
    const accessible = this.getAccessibleTripIds(snap, userId);
    const found = snap.trips[tripId];
    return found && accessible.has(found.id) ? found : null;
  }

  async upsertTrip(record: LocalTripRecord): Promise<void> {
    const snap = this.load();
    snap.trips[record.id] = {
      ...record,
      base_snapshot_json: record.base_snapshot_json ?? null,
    };
    this.persist();
  }

  async upsertTripsBatch(records: readonly LocalTripRecord[]): Promise<void> {
    if (records.length === 0) {
      return;
    }
    const snap = this.load();
    for (const record of records) {
      snap.trips[record.id] = {
        ...record,
        base_snapshot_json: record.base_snapshot_json ?? null,
      };
    }
    this.persist();
  }

  async listTripMembers(tripId: string): Promise<TripMember[]> {
    const snap = this.load();
    return Object.values(snap.tripMembers)
      .filter((member) => member.trip_id === tripId)
      .sort((a, b) => a.joined_at.localeCompare(b.joined_at));
  }

  async upsertTripMembersBatch(members: readonly TripMember[]): Promise<void> {
    if (members.length === 0) {
      return;
    }
    const snap = this.load();
    for (const member of members) {
      snap.tripMembers[member.id] = member;
    }
    this.persist();
  }

  async listItineraryItems(tripId: string): Promise<LocalItineraryItemRecord[]> {
    const snap = this.load();
    return Object.values(snap.items)
      .filter((item) => item.trip_id === tripId && !item.deleted_at)
      .sort((a, b) => {
        if (a.day_date && !b.day_date) return -1;
        if (!a.day_date && b.day_date) return 1;
        if (a.day_date && b.day_date && a.day_date !== b.day_date) {
          return a.day_date.localeCompare(b.day_date);
        }
        return a.sort_order - b.sort_order;
      });
  }

  async listAllItineraryItemsForUser(userId: string): Promise<LocalItineraryItemRecord[]> {
    const snap = this.load();
    const accessible = this.getAccessibleTripIds(snap, userId);
    const activeTripIds = new Set(
      Object.values(snap.trips)
        .filter((trip) => accessible.has(trip.id) && !trip.deleted_at)
        .map((trip) => trip.id)
    );
    return Object.values(snap.items).filter(
      (item) => activeTripIds.has(item.trip_id) && !item.deleted_at
    );
  }

  async getItineraryItem(itemId: string): Promise<LocalItineraryItemRecord | null> {
    const snap = this.load();
    return snap.items[itemId] ?? null;
  }

  async upsertItineraryItem(record: LocalItineraryItemRecord): Promise<void> {
    const snap = this.load();
    snap.items[record.id] = {
      ...record,
      base_snapshot_json: record.base_snapshot_json ?? null,
    };
    this.persist();
  }

  async upsertItineraryItemsBatch(records: readonly LocalItineraryItemRecord[]): Promise<void> {
    if (records.length === 0) {
      return;
    }
    const snap = this.load();
    for (const record of records) {
      snap.items[record.id] = {
        ...record,
        base_snapshot_json: record.base_snapshot_json ?? null,
      };
    }
    this.persist();
  }

  async enqueueOutbox(input: EnqueueOutboxInput): Promise<void> {
    const snap = this.load();
    const compositeKey = `${input.user_id}:${input.entity_type}:${input.entity_id}`;
    const existing = snap.outbox[compositeKey] ?? null;
    snap.outbox[compositeKey] = coalesceOutboxMutation(existing, input);
    this.persist();
  }

  async getDueOutboxMutations(
    userId: string,
    nowMs: number,
    limit: number
  ): Promise<OutboxMutation[]> {
    const snap = this.load();
    return Object.values(snap.outbox)
      .filter((entry) => entry.user_id === userId && entry.next_retry_at <= nowMs)
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .slice(0, limit);
  }

  async listOutboxMutations(userId: string, limit = 50): Promise<OutboxMutation[]> {
    const snap = this.load();
    return Object.values(snap.outbox)
      .filter((entry) => entry.user_id === userId)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .slice(0, limit);
  }

  async retryAllOutboxMutations(userId: string): Promise<number> {
    const snap = this.load();
    let count = 0;
    const now = new Date().toISOString();
    for (const entry of Object.values(snap.outbox)) {
      if (entry.user_id === userId) {
        entry.next_retry_at = 0;
        entry.attempts = 0;
        entry.last_error = null;
        entry.updated_at = now;
        count += 1;
      }
    }
    this.persist();
    return count;
  }

  async countPendingOutbox(userId: string): Promise<number> {
    const snap = this.load();
    return Object.values(snap.outbox).filter((entry) => entry.user_id === userId).length;
  }

  async countConflicts(userId: string): Promise<number> {
    const snap = this.load();
    const openRecords = Object.values(snap.conflicts).filter(
      (entry) => entry.user_id === userId && entry.status === 'open'
    ).length;
    if (openRecords > 0) {
      return openRecords;
    }

    const accessible = this.getAccessibleTripIds(snap, userId);
    const tripConflicts = Object.values(snap.trips).filter(
      (trip) => accessible.has(trip.id) && trip.sync_status === 'conflict'
    ).length;
    const itemConflicts = Object.values(snap.items).filter(
      (item) => accessible.has(item.trip_id) && item.sync_status === 'conflict'
    ).length;
    return tripConflicts + itemConflicts;
  }

  async removeOutboxMutation(id: string): Promise<void> {
    const snap = this.load();
    for (const [key, entry] of Object.entries(snap.outbox)) {
      if (entry.id === id) {
        delete snap.outbox[key];
      }
    }
    this.persist();
  }

  async removeOutboxByEntity(
    userId: string,
    entityType: SyncEntityType,
    entityId: string
  ): Promise<void> {
    const snap = this.load();
    const compositeKey = `${userId}:${entityType}:${entityId}`;
    delete snap.outbox[compositeKey];
    this.persist();
  }

  async markOutboxRetry(
    id: string,
    attempts: number,
    nextRetryAt: number,
    lastError: string
  ): Promise<void> {
    const snap = this.load();
    for (const entry of Object.values(snap.outbox)) {
      if (entry.id === id) {
        entry.attempts = attempts;
        entry.next_retry_at = nextRetryAt;
        entry.last_error = lastError.slice(0, 500);
        entry.updated_at = new Date().toISOString();
      }
    }
    this.persist();
  }

  async listConflicts(
    userId: string,
    status: 'open' | 'resolved' | 'all' = 'open'
  ): Promise<SyncConflictRecord[]> {
    const snap = this.load();
    return Object.values(snap.conflicts)
      .filter((entry) => entry.user_id === userId && (status === 'all' || entry.status === status))
      .sort((a, b) => b.detected_at.localeCompare(a.detected_at))
      .slice(0, 50);
  }

  async getConflict(conflictId: string): Promise<SyncConflictRecord | null> {
    return this.load().conflicts[conflictId] ?? null;
  }

  async upsertConflict(record: SyncConflictRecord): Promise<void> {
    const snap = this.load();
    const existingOpen = Object.values(snap.conflicts).find(
      (entry) =>
        entry.user_id === record.user_id &&
        entry.entity_type === record.entity_type &&
        entry.entity_id === record.entity_id &&
        entry.status === 'open'
    );

    if (existingOpen) {
      snap.conflicts[existingOpen.id] = {
        ...existingOpen,
        trip_id: record.trip_id,
        entity_title: record.entity_title,
        base_json: record.base_json,
        local_json: record.local_json,
        server_json: record.server_json,
        conflicting_fields_json: record.conflicting_fields_json,
        detected_at: record.detected_at,
      };
    } else {
      snap.conflicts[record.id] = record;
    }
    this.persist();
  }

  async markConflictResolved(
    conflictId: string,
    strategy: ConflictResolutionStrategy,
    resolvedAt: string
  ): Promise<void> {
    const snap = this.load();
    const found = snap.conflicts[conflictId];
    if (found) {
      snap.conflicts[conflictId] = {
        ...found,
        status: 'resolved',
        resolution_strategy: strategy,
        resolved_at: resolvedAt,
      };
      this.persist();
    }
  }

  async resolveOpenConflictsForEntity(
    userId: string,
    entityType: ConflictEntityType,
    entityId: string,
    strategy: ConflictResolutionStrategy,
    resolvedAt: string
  ): Promise<void> {
    const snap = this.load();
    let changed = false;
    for (const [id, entry] of Object.entries(snap.conflicts)) {
      if (
        entry.user_id === userId &&
        entry.entity_type === entityType &&
        entry.entity_id === entityId &&
        entry.status === 'open'
      ) {
        snap.conflicts[id] = {
          ...entry,
          status: 'resolved',
          resolution_strategy: strategy,
          resolved_at: resolvedAt,
        };
        changed = true;
      }
    }
    if (changed) {
      this.persist();
    }
  }

  async pruneResolvedConflicts(olderThanIso: string): Promise<void> {
    const snap = this.load();
    let changed = false;
    for (const [id, entry] of Object.entries(snap.conflicts)) {
      if (entry.status === 'resolved' && entry.resolved_at && entry.resolved_at < olderThanIso) {
        delete snap.conflicts[id];
        changed = true;
      }
    }
    if (changed) {
      this.persist();
    }
  }

  async getMetadata(key: string): Promise<string | null> {
    return this.load().metadata[key] ?? null;
  }

  async setMetadata(key: string, value: string): Promise<void> {
    const snap = this.load();
    snap.metadata[key] = value;
    this.persist();
  }

  async listVisitedProvinces(userId: string): Promise<LocalVisitedProvinceRecord[]> {
    const snap = this.load();
    return Object.values(snap.visitedProvinces)
      .filter((entry) => entry.user_id === userId && !entry.deleted_at)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  }

  async getVisitedProvinceByCode(
    userId: string,
    provinceCode: string
  ): Promise<LocalVisitedProvinceRecord | null> {
    const snap = this.load();
    const upper = provinceCode.toUpperCase();
    return snap.visitedProvinces[`${userId}:${upper}`] ?? null;
  }

  async upsertVisitedProvince(record: LocalVisitedProvinceRecord): Promise<void> {
    const snap = this.load();
    const normalized: LocalVisitedProvinceRecord = {
      ...record,
      province_code: record.province_code.toUpperCase(),
    };
    snap.visitedProvinces[`${normalized.user_id}:${normalized.province_code}`] = normalized;
    this.persist();
  }

  async upsertVisitedProvincesBatch(records: readonly LocalVisitedProvinceRecord[]): Promise<void> {
    const snap = this.load();
    for (const record of records) {
      const normalized: LocalVisitedProvinceRecord = {
        ...record,
        province_code: record.province_code.toUpperCase(),
      };
      snap.visitedProvinces[`${normalized.user_id}:${normalized.province_code}`] = normalized;
    }
    this.persist();
  }

  async getCachedPlacesPayload(cacheKey: string, nowMs = Date.now()): Promise<string | null> {
    const entry = this.load().placesCache[cacheKey];
    if (!entry || entry.expires_at <= nowMs) {
      return null;
    }
    return entry.payload_json;
  }

  async setCachedPlacesPayload(
    cacheKey: string,
    payloadJson: string,
    expiresAtMs: number
  ): Promise<void> {
    const snap = this.load();
    snap.placesCache[cacheKey] = {
      payload_json: payloadJson,
      expires_at: expiresAtMs,
      updated_at: new Date().toISOString(),
    };
    this.persist();
  }

  async pruneExpiredPlacesCache(nowMs = Date.now()): Promise<void> {
    const snap = this.load();
    let changed = false;
    for (const [key, entry] of Object.entries(snap.placesCache)) {
      if (entry.expires_at <= nowMs) {
        delete snap.placesCache[key];
        changed = true;
      }
    }
    if (changed) {
      this.persist();
    }
  }

  async listOfflineMapPacks(userId: string): Promise<LocalOfflineMapPackRecord[]> {
    const snap = this.load();
    return Object.values(snap.offlineMapPacks)
      .filter((entry) => entry.user_id === userId)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  }

  async upsertOfflineMapPack(record: LocalOfflineMapPackRecord): Promise<void> {
    const snap = this.load();
    snap.offlineMapPacks[record.id] = record;
    this.persist();
  }

  async deleteOfflineMapPack(userId: string, packId: string): Promise<void> {
    const snap = this.load();
    const existing = snap.offlineMapPacks[packId];
    if (existing && existing.user_id === userId) {
      delete snap.offlineMapPacks[packId];
      this.persist();
    }
  }

  async listTripBudgets(tripId: string): Promise<LocalTripBudgetRecord[]> {
    const snap = this.load();
    return Object.values(snap.tripBudgets)
      .filter((entry) => entry.trip_id === tripId && !entry.deleted_at)
      .sort((a, b) => {
        if (a.category === 'overall' && b.category !== 'overall') return -1;
        if (b.category === 'overall' && a.category !== 'overall') return 1;
        return a.category.localeCompare(b.category);
      });
  }

  async getTripBudgetByCategory(
    tripId: string,
    category: string
  ): Promise<LocalTripBudgetRecord | null> {
    return this.load().tripBudgets[`${tripId}:${category}`] ?? null;
  }

  async upsertTripBudget(record: LocalTripBudgetRecord): Promise<void> {
    const snap = this.load();
    snap.tripBudgets[`${record.trip_id}:${record.category}`] = record;
    this.persist();
  }

  async upsertTripBudgetsBatch(records: readonly LocalTripBudgetRecord[]): Promise<void> {
    const snap = this.load();
    for (const record of records) {
      snap.tripBudgets[`${record.trip_id}:${record.category}`] = record;
    }
    this.persist();
  }

  async listTripParticipants(tripId: string): Promise<LocalTripParticipantRecord[]> {
    const snap = this.load();
    return Object.values(snap.tripParticipants)
      .filter((entry) => entry.trip_id === tripId && !entry.deleted_at)
      .sort(
        (a, b) =>
          Number(b.is_trip_owner) - Number(a.is_trip_owner) ||
          a.created_at.localeCompare(b.created_at)
      );
  }

  async getTripParticipant(participantId: string): Promise<LocalTripParticipantRecord | null> {
    return this.load().tripParticipants[participantId] ?? null;
  }

  async upsertTripParticipant(record: LocalTripParticipantRecord): Promise<void> {
    const snap = this.load();
    snap.tripParticipants[record.id] = record;
    this.persist();
  }

  async upsertTripParticipantsBatch(records: readonly LocalTripParticipantRecord[]): Promise<void> {
    const snap = this.load();
    for (const record of records) {
      snap.tripParticipants[record.id] = record;
    }
    this.persist();
  }

  async listTripExpenses(tripId: string): Promise<LocalTripExpenseRecord[]> {
    const snap = this.load();
    return Object.values(snap.tripExpenses)
      .filter((entry) => entry.trip_id === tripId && !entry.deleted_at)
      .sort(
        (a, b) =>
          b.expense_date.localeCompare(a.expense_date) || b.created_at.localeCompare(a.created_at)
      );
  }

  async getTripExpense(expenseId: string): Promise<LocalTripExpenseRecord | null> {
    return this.load().tripExpenses[expenseId] ?? null;
  }

  async upsertTripExpense(record: LocalTripExpenseRecord): Promise<void> {
    const snap = this.load();
    snap.tripExpenses[record.id] = record;
    this.persist();
  }

  async upsertTripExpensesBatch(records: readonly LocalTripExpenseRecord[]): Promise<void> {
    const snap = this.load();
    for (const record of records) {
      snap.tripExpenses[record.id] = record;
    }
    this.persist();
  }

  async listExpenseSettlements(tripId: string): Promise<LocalExpenseSettlementRecord[]> {
    const snap = this.load();
    return Object.values(snap.expenseSettlements)
      .filter((entry) => entry.trip_id === tripId && !entry.deleted_at)
      .sort(
        (a, b) =>
          b.settlement_date.localeCompare(a.settlement_date) ||
          b.created_at.localeCompare(a.created_at)
      );
  }

  async getExpenseSettlement(settlementId: string): Promise<LocalExpenseSettlementRecord | null> {
    return this.load().expenseSettlements[settlementId] ?? null;
  }

  async upsertExpenseSettlement(record: LocalExpenseSettlementRecord): Promise<void> {
    const snap = this.load();
    snap.expenseSettlements[record.id] = record;
    this.persist();
  }

  async upsertExpenseSettlementsBatch(
    records: readonly LocalExpenseSettlementRecord[]
  ): Promise<void> {
    const snap = this.load();
    for (const record of records) {
      snap.expenseSettlements[record.id] = record;
    }
    this.persist();
  }

  async listAiConversations(userId: string): Promise<LocalAiConversationRecord[]> {
    const snap = this.load();
    return Object.values(snap.aiConversations)
      .filter((entry) => entry.user_id === userId)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .slice(0, 40);
  }

  async upsertAiConversation(record: LocalAiConversationRecord): Promise<void> {
    const snap = this.load();
    snap.aiConversations[record.id] = record;
    this.persist();
  }

  async deleteAiConversation(userId: string, conversationId: string): Promise<void> {
    const snap = this.load();
    if (snap.aiConversations[conversationId]?.user_id === userId) {
      delete snap.aiConversations[conversationId];
    }
    for (const [id, msg] of Object.entries(snap.aiMessages)) {
      if (msg.conversation_id === conversationId && msg.user_id === userId) {
        delete snap.aiMessages[id];
      }
    }
    this.persist();
  }

  async listAiMessages(conversationId: string): Promise<LocalAiMessageRecord[]> {
    const snap = this.load();
    return Object.values(snap.aiMessages)
      .filter((entry) => entry.conversation_id === conversationId)
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .slice(-120);
  }

  async appendAiMessage(record: LocalAiMessageRecord): Promise<void> {
    const snap = this.load();
    snap.aiMessages[record.id] = record;
    this.persist();
  }

  async listAiSavedPlans(
    userId: string,
    planType?: LocalAiPlanType
  ): Promise<LocalAiSavedPlanRecord[]> {
    const snap = this.load();
    return Object.values(snap.aiSavedPlans)
      .filter((entry) => entry.user_id === userId && (!planType || entry.plan_type === planType))
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .slice(0, 50);
  }

  async upsertAiSavedPlan(record: LocalAiSavedPlanRecord): Promise<void> {
    const snap = this.load();
    snap.aiSavedPlans[record.id] = record;
    this.persist();
  }

  async deleteAiSavedPlan(userId: string, planId: string): Promise<void> {
    const snap = this.load();
    if (snap.aiSavedPlans[planId]?.user_id === userId) {
      delete snap.aiSavedPlans[planId];
      this.persist();
    }
  }

  async getStorageDiagnostics(userId: string): Promise<LocalStorageDiagnostics> {
    const snap = this.load();
    const trips = await this.listTrips(userId);
    const activeTripIds = new Set(trips.map((t) => t.id));
    const stops = await this.listAllItineraryItemsForUser(userId);
    const outbox = Object.values(snap.outbox).filter((entry) => entry.user_id === userId);
    const openConflicts = Object.values(snap.conflicts).filter(
      (entry) => entry.user_id === userId && entry.status === 'open'
    );
    const visitedProvinces = Object.values(snap.visitedProvinces).filter(
      (entry) => entry.user_id === userId && entry.status === 'visited' && !entry.deleted_at
    );
    const readyMapPacks = Object.values(snap.offlineMapPacks).filter(
      (entry) => entry.user_id === userId && entry.status === 'ready'
    );
    const expenses = Object.values(snap.tripExpenses).filter(
      (entry) => activeTripIds.has(entry.trip_id) && !entry.deleted_at
    );
    const aiPlans = Object.values(snap.aiSavedPlans).filter((entry) => entry.user_id === userId);

    return {
      engine: 'web-storage',
      walEnabled: false,
      schemaVersion: CURRENT_SQLITE_SCHEMA_VERSION,
      cachedTripsCount: trips.length,
      cachedStopsCount: stops.length,
      pendingMutationsCount: outbox.length,
      failedMutationsCount: outbox.filter((entry) => entry.attempts > 0).length,
      openConflictsCount: openConflicts.length,
      visitedProvincesCount: visitedProvinces.length,
      offlineMapPacksCount: readyMapPacks.length,
      offlineMapBytes: readyMapPacks.reduce((sum, pack) => sum + (pack.size_bytes || 0), 0),
      cachedExpensesCount: expenses.length,
      cachedAiPlansCount: aiPlans.length,
    };
  }
}

function isNativeSqliteAvailable(): boolean {
  if (Platform.OS === 'web') {
    return false;
  }
  try {
    return Boolean(requireOptionalNativeModule('ExpoSQLite'));
  } catch {
    return false;
  }
}

export const localTravelStore: LocalTravelStore = isNativeSqliteAvailable()
  ? new SqliteLocalTravelStore()
  : new WebLocalTravelStore();
