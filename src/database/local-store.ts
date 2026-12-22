import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

import {
  coalesceOutboxMutation,
  type OutboxMutation,
  type SyncEntityType,
  type SyncOperationType,
  type SyncStatus,
} from '@/database/sync-utils';
import type { ItineraryItem, Trip } from '@/types/database';

export interface LocalTripRecord extends Trip {
  sync_status: SyncStatus;
}

export interface LocalItineraryItemRecord extends ItineraryItem {
  sync_status: SyncStatus;
}

export interface EnqueueOutboxInput {
  id: string;
  user_id: string;
  entity_type: SyncEntityType;
  entity_id: string;
  operation: SyncOperationType;
  payload_json: string;
  idempotency_key: string;
  created_at: string;
  updated_at: string;
}

interface SqliteDbLike {
  execAsync(source: string): Promise<void>;
  runAsync(source: string, ...params: (string | number | null)[]): Promise<unknown>;
  getFirstAsync<T>(source: string, ...params: (string | number | null)[]): Promise<T | null>;
  getAllAsync<T>(source: string, ...params: (string | number | null)[]): Promise<T[]>;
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
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
  sync_status: SyncStatus;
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
}

export interface LocalTravelStore {
  listTrips(userId: string): Promise<LocalTripRecord[]>;
  getTrip(userId: string, tripId: string): Promise<LocalTripRecord | null>;
  upsertTrip(record: LocalTripRecord): Promise<void>;
  upsertTripsBatch(records: readonly LocalTripRecord[]): Promise<void>;
  listItineraryItems(tripId: string): Promise<LocalItineraryItemRecord[]>;
  listAllItineraryItemsForUser(userId: string): Promise<LocalItineraryItemRecord[]>;
  getItineraryItem(itemId: string): Promise<LocalItineraryItemRecord | null>;
  upsertItineraryItem(record: LocalItineraryItemRecord): Promise<void>;
  upsertItineraryItemsBatch(records: readonly LocalItineraryItemRecord[]): Promise<void>;
  enqueueOutbox(input: EnqueueOutboxInput): Promise<void>;
  getDueOutboxMutations(userId: string, nowMs: number, limit: number): Promise<OutboxMutation[]>;
  countPendingOutbox(userId: string): Promise<number>;
  countConflicts(userId: string): Promise<number>;
  removeOutboxMutation(id: string): Promise<void>;
  markOutboxRetry(id: string, attempts: number, nextRetryAt: number, lastError: string): Promise<void>;
  getMetadata(key: string): Promise<string | null>;
  setMetadata(key: string, value: string): Promise<void>;
}

const DB_NAME = 'taravel_offline_v1.db';
const WEB_STORAGE_KEY = 'taravel.offline_store.v1';

function rowToTrip(row: LocalTripRow): LocalTripRecord {
  return {
    ...row,
    travelers_count: Number(row.travelers_count) || 1,
    version: Number(row.version) || 1,
  };
}

function rowToItinerary(row: LocalItineraryRow): LocalItineraryItemRecord {
  return {
    ...row,
    is_completed: Boolean(row.is_completed),
    sort_order: Number(row.sort_order) || 0,
    version: Number(row.version) || 1,
    estimated_cost: row.estimated_cost === null ? null : Number(row.estimated_cost),
  };
}

let sqliteDbPromise: Promise<SqliteDbLike> | null = null;

async function getSqliteDb(): Promise<SqliteDbLike> {
  if (!sqliteDbPromise) {
    sqliteDbPromise = (async () => {
      const SQLite = await import('expo-sqlite');
      const db = await SQLite.openDatabaseAsync(DB_NAME);

      // WAL mode allows concurrent reads while background sync writes without UI jank
      await db.execAsync(`
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        PRAGMA foreign_keys = ON;

        CREATE TABLE IF NOT EXISTS local_trips (
          id TEXT PRIMARY KEY NOT NULL,
          owner_id TEXT NOT NULL,
          title TEXT NOT NULL,
          destination TEXT NOT NULL,
          destination_region TEXT,
          destination_country TEXT,
          start_date TEXT NOT NULL,
          end_date TEXT NOT NULL,
          cover_theme TEXT NOT NULL DEFAULT 'sky',
          cover_emoji TEXT NOT NULL DEFAULT '✈️',
          currency TEXT NOT NULL DEFAULT 'PHP',
          travelers_count INTEGER NOT NULL DEFAULT 1,
          notes TEXT,
          version INTEGER NOT NULL DEFAULT 1,
          deleted_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          sync_status TEXT NOT NULL DEFAULT 'synced'
        );

        CREATE INDEX IF NOT EXISTS local_trips_owner_start_idx
          ON local_trips (owner_id, start_date DESC, id DESC);

        CREATE TABLE IF NOT EXISTS local_itinerary_items (
          id TEXT PRIMARY KEY NOT NULL,
          trip_id TEXT NOT NULL,
          created_by TEXT NOT NULL,
          day_date TEXT,
          start_time TEXT,
          title TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'activity',
          location_name TEXT,
          notes TEXT,
          estimated_cost REAL,
          booking_ref TEXT,
          is_completed INTEGER NOT NULL DEFAULT 0,
          sort_order INTEGER NOT NULL DEFAULT 0,
          version INTEGER NOT NULL DEFAULT 1,
          deleted_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          sync_status TEXT NOT NULL DEFAULT 'synced'
        );

        CREATE INDEX IF NOT EXISTS local_itinerary_trip_day_idx
          ON local_itinerary_items (trip_id, day_date ASC, sort_order ASC);

        CREATE TABLE IF NOT EXISTS sync_outbox (
          id TEXT PRIMARY KEY NOT NULL,
          user_id TEXT NOT NULL,
          entity_type TEXT NOT NULL,
          entity_id TEXT NOT NULL,
          operation TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          idempotency_key TEXT NOT NULL,
          attempts INTEGER NOT NULL DEFAULT 0,
          next_retry_at INTEGER NOT NULL DEFAULT 0,
          last_error TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE UNIQUE INDEX IF NOT EXISTS sync_outbox_entity_unique_idx
          ON sync_outbox (user_id, entity_type, entity_id);

        CREATE INDEX IF NOT EXISTS sync_outbox_due_idx
          ON sync_outbox (user_id, next_retry_at ASC, created_at ASC);

        CREATE TABLE IF NOT EXISTS sync_metadata (
          key TEXT PRIMARY KEY NOT NULL,
          value TEXT NOT NULL
        );
      `);

      return db as unknown as SqliteDbLike;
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
      `SELECT * FROM local_trips
       WHERE owner_id = ? AND deleted_at IS NULL
       ORDER BY start_date ASC, created_at DESC`,
      userId
    );
    return rows.map(rowToTrip);
  }

  async getTrip(userId: string, tripId: string): Promise<LocalTripRecord | null> {
    const db = await getSqliteDb();
    const row = await db.getFirstAsync<LocalTripRow>(
      `SELECT * FROM local_trips WHERE id = ? AND owner_id = ?`,
      tripId,
      userId
    );
    return row ? rowToTrip(row) : null;
  }

  async upsertTrip(record: LocalTripRecord): Promise<void> {
    const db = await getSqliteDb();
    await db.runAsync(
      `INSERT INTO local_trips (
        id, owner_id, title, destination, destination_region, destination_country,
        start_date, end_date, cover_theme, cover_emoji, currency, travelers_count,
        notes, version, deleted_at, created_at, updated_at, sync_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
        version = excluded.version,
        deleted_at = excluded.deleted_at,
        updated_at = excluded.updated_at,
        sync_status = excluded.sync_status`,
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
      record.version,
      record.deleted_at,
      record.created_at,
      record.updated_at,
      record.sync_status
    );
  }

  async upsertTripsBatch(records: readonly LocalTripRecord[]): Promise<void> {
    if (records.length === 0) {
      return;
    }
    const db = await getSqliteDb();
    await db.withTransactionAsync(async () => {
      for (const record of records) {
        await this.upsertTrip(record);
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
      `SELECT i.* FROM local_itinerary_items i
       INNER JOIN local_trips t ON t.id = i.trip_id
       WHERE t.owner_id = ? AND t.deleted_at IS NULL AND i.deleted_at IS NULL`,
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

  async upsertItineraryItem(record: LocalItineraryItemRecord): Promise<void> {
    const db = await getSqliteDb();
    await db.runAsync(
      `INSERT INTO local_itinerary_items (
        id, trip_id, created_by, day_date, start_time, title, category,
        location_name, notes, estimated_cost, booking_ref, is_completed,
        sort_order, version, deleted_at, created_at, updated_at, sync_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        day_date = excluded.day_date,
        start_time = excluded.start_time,
        title = excluded.title,
        category = excluded.category,
        location_name = excluded.location_name,
        notes = excluded.notes,
        estimated_cost = excluded.estimated_cost,
        booking_ref = excluded.booking_ref,
        is_completed = excluded.is_completed,
        sort_order = excluded.sort_order,
        version = excluded.version,
        deleted_at = excluded.deleted_at,
        updated_at = excluded.updated_at,
        sync_status = excluded.sync_status`,
      record.id,
      record.trip_id,
      record.created_by,
      record.day_date,
      record.start_time,
      record.title,
      record.category,
      record.location_name,
      record.notes,
      record.estimated_cost,
      record.booking_ref,
      record.is_completed ? 1 : 0,
      record.sort_order,
      record.version,
      record.deleted_at,
      record.created_at,
      record.updated_at,
      record.sync_status
    );
  }

  async upsertItineraryItemsBatch(records: readonly LocalItineraryItemRecord[]): Promise<void> {
    if (records.length === 0) {
      return;
    }
    const db = await getSqliteDb();
    await db.withTransactionAsync(async () => {
      for (const record of records) {
        await this.upsertItineraryItem(record);
      }
    });
  }

  async enqueueOutbox(input: EnqueueOutboxInput): Promise<void> {
    const db = await getSqliteDb();
    const existing = await db.getFirstAsync<OutboxMutation>(
      `SELECT * FROM sync_outbox
       WHERE user_id = ? AND entity_type = ? AND entity_id = ?`,
      input.user_id,
      input.entity_type,
      input.entity_id
    );

    const coalesced = coalesceOutboxMutation(existing, input);
    await db.runAsync(
      `INSERT INTO sync_outbox (
        id, user_id, entity_type, entity_id, operation, payload_json,
        idempotency_key, attempts, next_retry_at, last_error, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, entity_type, entity_id) DO UPDATE SET
        operation = excluded.operation,
        payload_json = excluded.payload_json,
        idempotency_key = excluded.idempotency_key,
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
      coalesced.attempts,
      coalesced.next_retry_at,
      coalesced.last_error,
      coalesced.created_at,
      coalesced.updated_at
    );
  }

  async getDueOutboxMutations(
    userId: string,
    nowMs: number,
    limit: number
  ): Promise<OutboxMutation[]> {
    const db = await getSqliteDb();
    return db.getAllAsync<OutboxMutation>(
      `SELECT * FROM sync_outbox
       WHERE user_id = ? AND next_retry_at <= ?
       ORDER BY created_at ASC
       LIMIT ?`,
      userId,
      nowMs,
      limit
    );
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
    await db.runAsync(`DELETE FROM sync_outbox WHERE id = ?`, id);
  }

  async markOutboxRetry(
    id: string,
    attempts: number,
    nextRetryAt: number,
    lastError: string
  ): Promise<void> {
    const db = await getSqliteDb();
    await db.runAsync(
      `UPDATE sync_outbox
       SET attempts = ?, next_retry_at = ?, last_error = ?, updated_at = ?
       WHERE id = ?`,
      attempts,
      nextRetryAt,
      lastError.slice(0, 500),
      new Date().toISOString(),
      id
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
    await db.runAsync(
      `INSERT INTO sync_metadata (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      key,
      value
    );
  }
}

interface WebStoreSnapshot {
  trips: Record<string, LocalTripRecord>;
  items: Record<string, LocalItineraryItemRecord>;
  outbox: Record<string, OutboxMutation>;
  metadata: Record<string, string>;
}

function emptyWebSnapshot(): WebStoreSnapshot {
  return { trips: {}, items: {}, outbox: {}, metadata: {} };
}

class WebLocalTravelStore implements LocalTravelStore {
  private memory: WebStoreSnapshot | null = null;

  private load(): WebStoreSnapshot {
    if (this.memory) {
      return this.memory;
    }
    try {
      if (typeof globalThis.localStorage !== 'undefined') {
        const raw = globalThis.localStorage.getItem(WEB_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<WebStoreSnapshot>;
          this.memory = {
            trips: parsed.trips ?? {},
            items: parsed.items ?? {},
            outbox: parsed.outbox ?? {},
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

  async listTrips(userId: string): Promise<LocalTripRecord[]> {
    const snap = this.load();
    return Object.values(snap.trips)
      .filter((trip) => trip.owner_id === userId && !trip.deleted_at)
      .sort((a, b) => a.start_date.localeCompare(b.start_date) || b.created_at.localeCompare(a.created_at));
  }

  async getTrip(userId: string, tripId: string): Promise<LocalTripRecord | null> {
    const snap = this.load();
    const found = snap.trips[tripId];
    return found && found.owner_id === userId ? found : null;
  }

  async upsertTrip(record: LocalTripRecord): Promise<void> {
    const snap = this.load();
    snap.trips[record.id] = record;
    this.persist();
  }

  async upsertTripsBatch(records: readonly LocalTripRecord[]): Promise<void> {
    if (records.length === 0) {
      return;
    }
    const snap = this.load();
    for (const record of records) {
      snap.trips[record.id] = record;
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
    const ownedTripIds = new Set(
      Object.values(snap.trips)
        .filter((trip) => trip.owner_id === userId && !trip.deleted_at)
        .map((trip) => trip.id)
    );
    return Object.values(snap.items).filter(
      (item) => ownedTripIds.has(item.trip_id) && !item.deleted_at
    );
  }

  async getItineraryItem(itemId: string): Promise<LocalItineraryItemRecord | null> {
    const snap = this.load();
    return snap.items[itemId] ?? null;
  }

  async upsertItineraryItem(record: LocalItineraryItemRecord): Promise<void> {
    const snap = this.load();
    snap.items[record.id] = record;
    this.persist();
  }

  async upsertItineraryItemsBatch(records: readonly LocalItineraryItemRecord[]): Promise<void> {
    if (records.length === 0) {
      return;
    }
    const snap = this.load();
    for (const record of records) {
      snap.items[record.id] = record;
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

  async countPendingOutbox(userId: string): Promise<number> {
    const snap = this.load();
    return Object.values(snap.outbox).filter((entry) => entry.user_id === userId).length;
  }

  async countConflicts(userId: string): Promise<number> {
    const snap = this.load();
    const tripConflicts = Object.values(snap.trips).filter(
      (trip) => trip.owner_id === userId && trip.sync_status === 'conflict'
    ).length;
    const ownedTripIds = new Set(
      Object.values(snap.trips)
        .filter((trip) => trip.owner_id === userId)
        .map((trip) => trip.id)
    );
    const itemConflicts = Object.values(snap.items).filter(
      (item) => ownedTripIds.has(item.trip_id) && item.sync_status === 'conflict'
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

  async getMetadata(key: string): Promise<string | null> {
    return this.load().metadata[key] ?? null;
  }

  async setMetadata(key: string, value: string): Promise<void> {
    const snap = this.load();
    snap.metadata[key] = value;
    this.persist();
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
