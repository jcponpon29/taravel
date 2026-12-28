export const CURRENT_SQLITE_SCHEMA_VERSION = 5;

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

  if (currentVersion < 3) {
    // Sprint 5: Optional coordinates/place metadata + visited provinces + local places cache + offline map packs
    if (!(await hasColumn(db, 'local_trips', 'latitude'))) {
      await db.execAsync('ALTER TABLE local_trips ADD COLUMN latitude REAL;');
    }
    if (!(await hasColumn(db, 'local_trips', 'longitude'))) {
      await db.execAsync('ALTER TABLE local_trips ADD COLUMN longitude REAL;');
    }
    if (!(await hasColumn(db, 'local_trips', 'google_place_id'))) {
      await db.execAsync('ALTER TABLE local_trips ADD COLUMN google_place_id TEXT;');
    }
    if (!(await hasColumn(db, 'local_trips', 'province_code'))) {
      await db.execAsync('ALTER TABLE local_trips ADD COLUMN province_code TEXT;');
    }
    if (!(await hasColumn(db, 'local_itinerary_items', 'latitude'))) {
      await db.execAsync('ALTER TABLE local_itinerary_items ADD COLUMN latitude REAL;');
    }
    if (!(await hasColumn(db, 'local_itinerary_items', 'longitude'))) {
      await db.execAsync('ALTER TABLE local_itinerary_items ADD COLUMN longitude REAL;');
    }
    if (!(await hasColumn(db, 'local_itinerary_items', 'google_place_id'))) {
      await db.execAsync('ALTER TABLE local_itinerary_items ADD COLUMN google_place_id TEXT;');
    }

    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS local_visited_provinces (
        id TEXT PRIMARY KEY NOT NULL,
        user_id TEXT NOT NULL,
        province_code TEXT NOT NULL,
        country_code TEXT NOT NULL DEFAULT 'PH',
        province_name TEXT NOT NULL,
        island_group TEXT NOT NULL DEFAULT 'luzon',
        status TEXT NOT NULL DEFAULT 'visited',
        first_visited_at TEXT,
        last_visited_at TEXT,
        visit_count INTEGER NOT NULL DEFAULT 1,
        rating INTEGER,
        notes TEXT,
        version INTEGER NOT NULL DEFAULT 1,
        deleted_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        sync_status TEXT NOT NULL DEFAULT 'synced'
      );

      CREATE UNIQUE INDEX IF NOT EXISTS local_visited_provinces_user_code_idx
        ON local_visited_provinces (user_id, province_code);

      CREATE INDEX IF NOT EXISTS local_visited_provinces_user_status_idx
        ON local_visited_provinces (user_id, status, updated_at DESC);

      CREATE TABLE IF NOT EXISTS local_places_cache (
        cache_key TEXT PRIMARY KEY NOT NULL,
        payload_json TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS local_places_cache_expires_idx
        ON local_places_cache (expires_at ASC);

      CREATE TABLE IF NOT EXISTS local_offline_map_packs (
        id TEXT PRIMARY KEY NOT NULL,
        user_id TEXT NOT NULL,
        region_id TEXT NOT NULL,
        name TEXT NOT NULL,
        subtitle TEXT NOT NULL,
        style_url TEXT NOT NULL,
        ne_lat REAL NOT NULL,
        ne_lng REAL NOT NULL,
        sw_lat REAL NOT NULL,
        sw_lng REAL NOT NULL,
        min_zoom INTEGER NOT NULL DEFAULT 8,
        max_zoom INTEGER NOT NULL DEFAULT 14,
        status TEXT NOT NULL DEFAULT 'ready',
        progress REAL NOT NULL DEFAULT 0,
        size_bytes INTEGER NOT NULL DEFAULT 0,
        tile_count INTEGER NOT NULL DEFAULT 0,
        engine TEXT NOT NULL DEFAULT 'offline-guide',
        trip_id TEXT,
        last_error TEXT,
        downloaded_at TEXT,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS local_offline_map_packs_user_idx
        ON local_offline_map_packs (user_id, updated_at DESC);

      PRAGMA user_version = 3;
    `);
    currentVersion = 3;
  }

  if (currentVersion < 4) {
    // Sprint 6: Offline-first Expense Management (budgets, travel squad participants, expenses, settlements)
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS local_trip_budgets (
        id TEXT PRIMARY KEY NOT NULL,
        trip_id TEXT NOT NULL,
        category TEXT NOT NULL,
        limit_cents INTEGER NOT NULL DEFAULT 0,
        currency TEXT NOT NULL DEFAULT 'PHP',
        alert_threshold_pct INTEGER NOT NULL DEFAULT 80,
        version INTEGER NOT NULL DEFAULT 1,
        deleted_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        sync_status TEXT NOT NULL DEFAULT 'synced'
      );

      CREATE UNIQUE INDEX IF NOT EXISTS local_trip_budgets_trip_category_idx
        ON local_trip_budgets (trip_id, category);

      CREATE TABLE IF NOT EXISTS local_trip_participants (
        id TEXT PRIMARY KEY NOT NULL,
        trip_id TEXT NOT NULL,
        user_id TEXT,
        display_name TEXT NOT NULL,
        avatar_emoji TEXT NOT NULL DEFAULT '🧳',
        avatar_color TEXT NOT NULL DEFAULT '#0A7CFF',
        is_trip_owner INTEGER NOT NULL DEFAULT 0,
        version INTEGER NOT NULL DEFAULT 1,
        deleted_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        sync_status TEXT NOT NULL DEFAULT 'synced'
      );

      CREATE INDEX IF NOT EXISTS local_trip_participants_trip_idx
        ON local_trip_participants (trip_id, is_trip_owner DESC, created_at ASC);

      CREATE TABLE IF NOT EXISTS local_trip_expenses (
        id TEXT PRIMARY KEY NOT NULL,
        trip_id TEXT NOT NULL,
        created_by TEXT NOT NULL,
        itinerary_item_id TEXT,
        title TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'food',
        amount_cents INTEGER NOT NULL,
        currency TEXT NOT NULL DEFAULT 'PHP',
        exchange_rate REAL NOT NULL DEFAULT 1.0,
        converted_amount_cents INTEGER NOT NULL,
        expense_date TEXT NOT NULL,
        paid_by_participant_id TEXT NOT NULL,
        split_type TEXT NOT NULL DEFAULT 'equal',
        splits_json TEXT NOT NULL DEFAULT '[]',
        payment_method TEXT NOT NULL DEFAULT 'cash',
        notes TEXT,
        version INTEGER NOT NULL DEFAULT 1,
        deleted_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        sync_status TEXT NOT NULL DEFAULT 'synced'
      );

      CREATE INDEX IF NOT EXISTS local_trip_expenses_trip_date_idx
        ON local_trip_expenses (trip_id, expense_date DESC, created_at DESC);

      CREATE INDEX IF NOT EXISTS local_trip_expenses_trip_category_idx
        ON local_trip_expenses (trip_id, category);

      CREATE TABLE IF NOT EXISTS local_expense_settlements (
        id TEXT PRIMARY KEY NOT NULL,
        trip_id TEXT NOT NULL,
        created_by TEXT NOT NULL,
        from_participant_id TEXT NOT NULL,
        to_participant_id TEXT NOT NULL,
        amount_cents INTEGER NOT NULL,
        currency TEXT NOT NULL DEFAULT 'PHP',
        settlement_date TEXT NOT NULL,
        payment_method TEXT NOT NULL DEFAULT 'cash',
        notes TEXT,
        version INTEGER NOT NULL DEFAULT 1,
        deleted_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        sync_status TEXT NOT NULL DEFAULT 'synced'
      );

      CREATE INDEX IF NOT EXISTS local_expense_settlements_trip_date_idx
        ON local_expense_settlements (trip_id, settlement_date DESC, created_at DESC);

      PRAGMA user_version = 4;
    `);
    currentVersion = 4;
  }

  if (currentVersion < 5) {
    // Sprint 7: Offline-readable Gemini AI chat history & saved AI itineraries/recommendations/budgets
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS local_ai_conversations (
        id TEXT PRIMARY KEY NOT NULL,
        user_id TEXT NOT NULL,
        trip_id TEXT,
        title TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS local_ai_conversations_user_updated_idx
        ON local_ai_conversations (user_id, updated_at DESC);

      CREATE TABLE IF NOT EXISTS local_ai_messages (
        id TEXT PRIMARY KEY NOT NULL,
        conversation_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        quick_replies_json TEXT,
        suggested_action_json TEXT,
        model TEXT,
        cached INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS local_ai_messages_conv_created_idx
        ON local_ai_messages (conversation_id, created_at ASC);

      CREATE TABLE IF NOT EXISTS local_ai_saved_plans (
        id TEXT PRIMARY KEY NOT NULL,
        user_id TEXT NOT NULL,
        trip_id TEXT,
        plan_type TEXT NOT NULL,
        title TEXT NOT NULL,
        destination TEXT,
        currency TEXT NOT NULL DEFAULT 'PHP',
        payload_json TEXT NOT NULL,
        model TEXT,
        cached INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS local_ai_saved_plans_user_type_idx
        ON local_ai_saved_plans (user_id, plan_type, updated_at DESC);

      PRAGMA user_version = 5;
    `);
    currentVersion = 5;
  }

  return currentVersion;
}
