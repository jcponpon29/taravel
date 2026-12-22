export const CURRENT_SQLITE_SCHEMA_VERSION = 2;

export interface SqliteMigratorDb {
  execAsync(source: string): Promise<void>;
  getFirstAsync<T>(source: string, ...params: (string | number | null)[]): Promise<T | null>;
  getAllAsync<T>(source: string, ...params: (string | number | null)[]): Promise<T[]>;
}

async function hasColumn(db: SqliteMigratorDb, table: string, column: string): Promise<boolean> {
  const columns = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table});`);
  return columns.some((entry) => entry.name === column);
}

/**
 * Applies high-concurrency SQLite pragmas and idempotent versioned schema migrations
 * using SQLite's built-in `PRAGMA user_version`.
 */
export async function runSqliteMigrations(db: SqliteMigratorDb): Promise<number> {
  // WAL mode + 5s busy_timeout + 16MB page cache prevent UI jank & lock errors under heavy sync
  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    PRAGMA temp_store = MEMORY;
    PRAGMA cache_size = -16000;
  `);

  const versionRow = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version;');
  let currentVersion = Number(versionRow?.user_version ?? 0);

  if (currentVersion < 1) {
    await db.execAsync(`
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
        sync_status TEXT NOT NULL DEFAULT 'synced',
        base_snapshot_json TEXT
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
        sync_status TEXT NOT NULL DEFAULT 'synced',
        base_snapshot_json TEXT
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
        base_version INTEGER,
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

      PRAGMA user_version = 1;
    `);
    currentVersion = 1;
  }

  if (currentVersion < 2) {
    // Safely add v2 columns for devices upgrading from Sprint 3's initial SQLite database
    if (!(await hasColumn(db, 'local_trips', 'base_snapshot_json'))) {
      await db.execAsync('ALTER TABLE local_trips ADD COLUMN base_snapshot_json TEXT;');
    }
    if (!(await hasColumn(db, 'local_itinerary_items', 'base_snapshot_json'))) {
      await db.execAsync('ALTER TABLE local_itinerary_items ADD COLUMN base_snapshot_json TEXT;');
    }
    if (!(await hasColumn(db, 'sync_outbox', 'base_version'))) {
      await db.execAsync('ALTER TABLE sync_outbox ADD COLUMN base_version INTEGER;');
    }

    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS local_trip_members (
        id TEXT PRIMARY KEY NOT NULL,
        trip_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'editor',
        joined_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS local_trip_members_user_trip_idx
        ON local_trip_members (user_id, trip_id);

      CREATE TABLE IF NOT EXISTS sync_conflicts (
        id TEXT PRIMARY KEY NOT NULL,
        user_id TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        trip_id TEXT NOT NULL,
        entity_title TEXT NOT NULL,
        base_json TEXT,
        local_json TEXT NOT NULL,
        server_json TEXT NOT NULL,
        conflicting_fields_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        resolution_strategy TEXT,
        detected_at TEXT NOT NULL,
        resolved_at TEXT
      );

      CREATE UNIQUE INDEX IF NOT EXISTS sync_conflicts_open_entity_idx
        ON sync_conflicts (user_id, entity_type, entity_id)
        WHERE status = 'open';

      CREATE INDEX IF NOT EXISTS sync_conflicts_user_status_idx
        ON sync_conflicts (user_id, status, detected_at DESC);

      PRAGMA user_version = 2;
    `);
    currentVersion = 2;
  }

  return currentVersion;
}
