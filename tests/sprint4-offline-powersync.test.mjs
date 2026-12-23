import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';

import {
  applyItineraryConflictResolution,
  applyTripConflictResolution,
  extractItinerarySnapshotJson,
  extractTripSnapshotJson,
  parseConflictFieldDiffs,
  threeWayMergeItineraryItem,
  threeWayMergeTrip,
} from '../src/database/conflict-resolver.ts';
import {
  DEFAULT_POWERSYNC_TRANSPORT,
  createPowerSyncLogger,
  formatPowerSyncErrorMessage,
  isBenignPowerSyncAbortLog,
  isFatalPowerSyncAuthConfigError,
  isPowerSyncNetworkOfflineError,
  isPowerSyncStreamTimeoutError,
  isPowerSyncWebSocketConnectError,
  parseConfiguredPowerSyncTransport,
  parsePowerSyncErrorCode,
  shouldFailoverPowerSyncTransport,
} from '../src/database/powersync/powersync-errors.ts';
import {
  POWERSYNC_TABLE_NAMES,
  TaravelPowerSyncSchema,
} from '../src/database/powersync/schema.ts';
import {
  CURRENT_SQLITE_SCHEMA_VERSION,
  runSqliteMigrations,
} from '../src/database/sqlite-migrations.ts';
import {
  coalesceOutboxMutation,
  computeReconnectJitterMs,
  isRpcMissingError,
} from '../src/database/sync-utils.ts';

function makeTrip(overrides = {}) {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    owner_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    title: 'Tokyo Spring',
    destination: 'Tokyo',
    destination_region: 'Kanto',
    destination_country: 'Japan',
    start_date: '2026-04-10',
    end_date: '2026-04-15',
    cover_theme: 'sky',
    cover_emoji: '🌸',
    currency: 'JPY',
    travelers_count: 2,
    notes: 'Bring IC card',
    version: 3,
    deleted_at: null,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-02-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeItem(overrides = {}) {
  return {
    id: '22222222-2222-4222-8222-222222222222',
    trip_id: '11111111-1111-4111-8111-111111111111',
    created_by: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    day_date: '2026-04-10',
    start_time: '09:30',
    title: 'Senso-ji Temple',
    category: 'sightseeing',
    location_name: 'Asakusa',
    notes: 'Go early',
    estimated_cost: 1500,
    booking_ref: null,
    is_completed: false,
    sort_order: 1000,
    version: 2,
    deleted_at: null,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-02-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('Sprint 4: 3-Way Field-Level Conflict Resolution', () => {
  it('auto-merges non-overlapping offline trip edits cleanly without flagging conflict', () => {
    const base = makeTrip();
    const local = makeTrip({
      notes: 'Bring Suica and umbrella',
      cover_emoji: '🗼',
      version: 4,
    });
    const server = makeTrip({
      title: 'Tokyo Cherry Blossoms',
      travelers_count: 4,
      version: 4,
    });

    const result = threeWayMergeTrip(JSON.parse(extractTripSnapshotJson(base)), local, server);
    assert.equal(result.hasConflict, false);
    assert.equal(result.conflicts.length, 0);
    assert.equal(result.merged.title, 'Tokyo Cherry Blossoms');
    assert.equal(result.merged.travelers_count, 4);
    assert.equal(result.merged.notes, 'Bring Suica and umbrella');
    assert.equal(result.merged.cover_emoji, '🗼');
    assert.ok(result.autoMergedFields.includes('notes'));
    assert.ok(result.autoMergedFields.includes('title'));
  });

  it('converges cleanly when both devices make the exact same edit', () => {
    const base = makeTrip();
    const local = makeTrip({ title: 'Kyoto & Tokyo', version: 4 });
    const server = makeTrip({ title: 'Kyoto & Tokyo', version: 4 });

    const result = threeWayMergeTrip(base, local, server);
    assert.equal(result.hasConflict, false);
    assert.equal(result.merged.title, 'Kyoto & Tokyo');
  });

  it('detects overlapping field conflicts with human-readable local and server displays', () => {
    const base = makeTrip();
    const local = makeTrip({
      title: 'Tokyo Food Run',
      travelers_count: 3,
      version: 4,
    });
    const server = makeTrip({
      title: 'Tokyo Art Tour',
      travelers_count: 5,
      version: 5,
    });

    const result = threeWayMergeTrip(base, local, server);
    assert.equal(result.hasConflict, true);
    assert.equal(result.conflicts.length, 2);

    const byField = new Map(result.conflicts.map((c) => [c.field, c]));
    assert.equal(byField.get('title')?.localDisplay, 'Tokyo Food Run');
    assert.equal(byField.get('title')?.serverDisplay, 'Tokyo Art Tour');
    assert.equal(byField.get('travelers_count')?.localDisplay, '3 travelers');
    assert.equal(byField.get('travelers_count')?.serverDisplay, '5 travelers');

    const roundTripped = parseConflictFieldDiffs(JSON.stringify(result.conflicts));
    assert.equal(roundTripped.length, 2);
  });

  it('guards date order invariant when non-overlapping start/end edits invert the range', () => {
    const base = makeTrip({ start_date: '2026-04-10', end_date: '2026-04-15' });
    const local = makeTrip({ start_date: '2026-04-18', end_date: '2026-04-15', version: 4 });
    const server = makeTrip({ start_date: '2026-04-10', end_date: '2026-04-12', version: 4 });

    const result = threeWayMergeTrip(base, local, server);
    assert.equal(result.hasConflict, true);
    assert.ok(result.conflicts.some((c) => c.field === 'end_date'));
  });

  it('auto-merges non-overlapping itinerary stop edits and flags delete-vs-edit conflicts', () => {
    const base = makeItem();
    const local = makeItem({ is_completed: true, version: 3 });
    const server = makeItem({ notes: 'Meet at Kaminarimon Gate', estimated_cost: 2000, version: 3 });

    const merged = threeWayMergeItineraryItem(
      JSON.parse(extractItinerarySnapshotJson(base)),
      local,
      server
    );
    assert.equal(merged.hasConflict, false);
    assert.equal(merged.merged.is_completed, true);
    assert.equal(merged.merged.notes, 'Meet at Kaminarimon Gate');
    assert.equal(merged.merged.estimated_cost, 2000);

    const serverDeleted = makeItem({
      deleted_at: '2026-03-01T10:00:00.000Z',
      title: 'Senso-ji Temple',
      version: 4,
    });
    const localRenamed = makeItem({
      title: 'Senso-ji Morning Visit',
      deleted_at: '2026-03-01T09:00:00.000Z',
      version: 3,
    });
    const deleteConflict = threeWayMergeItineraryItem(base, localRenamed, serverDeleted);
    assert.equal(deleteConflict.hasConflict, true);
    assert.ok(deleteConflict.conflicts.some((c) => c.field === 'deleted_at'));
  });

  it('applies keep_local, keep_server, and custom_merge conflict resolutions cleanly', () => {
    const local = makeTrip({
      title: 'Local Title',
      notes: 'Local Notes',
      start_date: '2026-04-12',
      end_date: '2026-04-18',
      version: 4,
    });
    const server = makeTrip({
      title: 'Cloud Title',
      notes: 'Cloud Notes',
      start_date: '2026-04-10',
      end_date: '2026-04-11',
      version: 7,
    });

    const keepServer = applyTripConflictResolution({
      local,
      server,
      strategy: 'keep_server',
    });
    assert.equal(keepServer.title, 'Cloud Title');
    assert.equal(keepServer.version, 7);

    const keepLocal = applyTripConflictResolution({
      local,
      server,
      strategy: 'keep_local',
      nowIso: '2026-03-10T00:00:00.000Z',
    });
    assert.equal(keepLocal.title, 'Local Title');
    assert.equal(keepLocal.version, 7);

    const custom = applyTripConflictResolution({
      local,
      server,
      strategy: 'custom_merge',
      fieldChoices: {
        title: 'local',
        notes: 'server',
        start_date: 'local',
        end_date: 'server', // 2026-04-11 < 2026-04-12 should clamp to start_date
      },
      nowIso: '2026-03-10T00:00:00.000Z',
    });
    assert.equal(custom.title, 'Local Title');
    assert.equal(custom.notes, 'Cloud Notes');
    assert.equal(custom.start_date, '2026-04-12');
    assert.equal(custom.end_date, '2026-04-12');
    assert.equal(custom.version, 7);

    const itemCustom = applyItineraryConflictResolution({
      local: makeItem({ title: 'Local Stop', is_completed: true, version: 3 }),
      server: makeItem({ title: 'Cloud Stop', is_completed: false, version: 6 }),
      strategy: 'custom_merge',
      fieldChoices: { title: 'server', is_completed: 'local' },
    });
    assert.equal(itemCustom.title, 'Cloud Stop');
    assert.equal(itemCustom.is_completed, true);
    assert.equal(itemCustom.version, 6);
  });
});

describe('Sprint 4: SQLite Versioned Migrations & Sync Utilities', () => {
  it('runs fresh v0 -> v2 migrations and idempotently upgrades v1 -> v2 databases', async () => {
    let userVersion = 0;
    const executedSql = [];
    const tableColumns = {
      local_trips: [],
      local_itinerary_items: [],
      sync_outbox: [],
    };

    const fakeDb = {
      async execAsync(sql) {
        executedSql.push(sql);
        const versionMatch = /PRAGMA user_version = (\d+)/.exec(sql);
        if (versionMatch) {
          userVersion = Number(versionMatch[1]);
        }
      },
      async getFirstAsync(sql) {
        if (sql.includes('PRAGMA user_version')) {
          return { user_version: userVersion };
        }
        return null;
      },
      async getAllAsync(sql) {
        for (const [table, cols] of Object.entries(tableColumns)) {
          if (sql.includes(`PRAGMA table_info(${table})`)) {
            return cols.map((name) => ({ name }));
          }
        }
        return [];
      },
    };

    const versionAfterFresh = await runSqliteMigrations(fakeDb);
    assert.equal(versionAfterFresh, CURRENT_SQLITE_SCHEMA_VERSION);
    assert.ok(executedSql.some((s) => s.includes('PRAGMA journal_mode = WAL')));
    assert.ok(executedSql.some((s) => s.includes('PRAGMA busy_timeout = 5000')));
    assert.ok(executedSql.some((s) => s.includes('CREATE TABLE IF NOT EXISTS sync_conflicts')));
    assert.ok(executedSql.some((s) => s.includes('CREATE TABLE IF NOT EXISTS local_trip_members')));

    // Re-running on v2 only applies connection pragmas and performs no duplicate ALTERs
    const countBefore = executedSql.length;
    const versionAfterRerun = await runSqliteMigrations(fakeDb);
    assert.equal(versionAfterRerun, CURRENT_SQLITE_SCHEMA_VERSION);
    assert.equal(executedSql.length, countBefore + 1);
  });

  it('preserves ancestor base_version across coalesced offline edits unless overridden', () => {
    const first = coalesceOutboxMutation(null, {
      id: 'm1',
      user_id: 'u1',
      entity_type: 'trip',
      entity_id: 't1',
      operation: 'upsert',
      payload_json: '{"title":"Edit 1"}',
      idempotency_key: 'k1',
      base_version: 5,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    });
    assert.equal(first.base_version, 5);

    const second = coalesceOutboxMutation(first, {
      id: 'm2',
      user_id: 'u1',
      entity_type: 'trip',
      entity_id: 't1',
      operation: 'upsert',
      payload_json: '{"title":"Edit 2"}',
      idempotency_key: 'k2',
      base_version: null,
      created_at: '2026-01-01T00:01:00Z',
      updated_at: '2026-01-01T00:01:00Z',
    });
    assert.equal(second.base_version, 5);
    assert.equal(second.payload_json, '{"title":"Edit 2"}');

    const resolved = coalesceOutboxMutation(second, {
      id: 'm3',
      user_id: 'u1',
      entity_type: 'trip',
      entity_id: 't1',
      operation: 'upsert',
      payload_json: '{"title":"Resolved"}',
      idempotency_key: 'k3',
      base_version: 9,
      override_base_version: true,
      created_at: '2026-01-01T00:02:00Z',
      updated_at: '2026-01-01T00:02:00Z',
    });
    assert.equal(resolved.base_version, 9);
  });

  it('bounds reconnect jitter and classifies missing RPC errors accurately', () => {
    assert.equal(computeReconnectJitterMs(0), 300);
    assert.equal(computeReconnectJitterMs(1), 1800);
    assert.equal(computeReconnectJitterMs(0.5), 1050);

    assert.equal(isRpcMissingError({ code: 'PGRST202', message: 'Not found' }), true);
    assert.equal(isRpcMissingError({ code: '42883', message: 'function does not exist' }), true);
    assert.equal(isRpcMissingError({ code: '42501', message: 'permission denied' }), false);
    assert.equal(isRpcMissingError({ status: 503, message: 'Service unavailable' }), false);
  });
});

describe('Sprint 4: PowerSync Schema, Sync Rules & High-Concurrency Backend Contracts', () => {
  it('defines PowerSync schema tables, composite indexes, and previous-value tracking', () => {
    const names = TaravelPowerSyncSchema.tables.map((t) => t.name);
    assert.deepEqual(names, [...POWERSYNC_TABLE_NAMES]);

    const tripsTable = TaravelPowerSyncSchema.tables.find((t) => t.name === 'trips');
    const itemsTable = TaravelPowerSyncSchema.tables.find((t) => t.name === 'itinerary_items');
    assert.ok(tripsTable);
    assert.ok(itemsTable);
    assert.ok(tripsTable.trackPrevious);
    assert.ok(itemsTable.trackPrevious);
    assert.ok(tripsTable.indexes.some((idx) => idx.name === 'owner_start'));
    assert.ok(itemsTable.indexes.some((idx) => idx.name === 'trip_day_order'));
  });

  it('uses PowerSync Sync Streams edition 3 partitioned by auth.user_id() and keeps native OP-SQLite lazy', () => {
    const syncStreams = readFileSync(resolve('powersync/sync-rules.yaml'), 'utf8');
    assert.match(syncStreams, /edition:\s*3/);
    assert.match(syncStreams, /^streams:/m);
    assert.match(syncStreams, /auto_subscribe:\s*true/);
    assert.match(syncStreams, /auth\.user_id\(\)/);
    assert.doesNotMatch(syncStreams, /^bucket_definitions:/m);
    assert.match(syncStreams, /FROM trips/);
    assert.match(syncStreams, /FROM trip_members/);
    assert.match(syncStreams, /FROM itinerary_items/);

    const managerSrc = readFileSync(
      resolve('src/database/powersync/powersync-manager.ts'),
      'utf8'
    );
    assert.doesNotMatch(managerSrc, /^import\s+.*from\s+['"]@powersync\/react-native['"]/m);
    assert.doesNotMatch(managerSrc, /^import\s+.*from\s+['"]@op-engineering\/op-sqlite['"]/m);
    assert.match(managerSrc, /TurboModuleRegistry\.get\('OPSQLite'\)/);
    assert.match(managerSrc, /createPowerSyncLogger\(\)/);
    assert.match(managerSrc, /isFatalPowerSyncAuthConfigError/);
    assert.match(managerSrc, /DEFAULT_POWERSYNC_TRANSPORT/);
    assert.match(managerSrc, /shouldFailoverPowerSyncTransport/);
    assert.match(managerSrc, /pausePowerSyncForOffline/);
    assert.match(managerSrc, /SyncStreamConnectionMethod\.WEB_SOCKET/);

    const bootstrapSrc = readFileSync(
      resolve('src/features/auth/hooks/use-auth-bootstrap.ts'),
      'utf8'
    );
    assert.match(bootstrapSrc, /pausePowerSyncForOffline/);
    assert.match(bootstrapSrc, /startPowerSync\(userId,\s*\{\s*forceRetry:\s*true\s*\}\)/);
  });

  it('configures offline-first SQLite queries and mutations with networkMode always so offline edits never hang', () => {
    const hookFiles = [
      { path: 'src/features/trips/hooks/use-trips.ts', expectedCount: 6 },
      { path: 'src/features/itinerary/hooks/use-itinerary.ts', expectedCount: 7 },
      { path: 'src/features/sync/hooks/use-sync-data.ts', expectedCount: 4 },
      { path: 'src/features/auth/hooks/use-auth-mutations.ts', expectedCount: 6 },
    ];

    for (const { path: filePath, expectedCount } of hookFiles) {
      const source = readFileSync(resolve(filePath), 'utf8');
      const matches = source.match(/networkMode:\s*'always'/g) ?? [];
      assert.equal(
        matches.length,
        expectedCount,
        `Expected ${expectedCount} networkMode: 'always' entries in ${filePath}, found ${matches.length}`
      );
    }
  });

  it('classifies fatal PowerSync auth errors, stream timeouts, transport config, and deduplicates logger warnings', () => {
    const audError = new Error(
      'HTTP : {"error":{"code":"PSYNC_S2105","status":401,"description":"Unexpected \\"aud\\" claim value: \\"authenticated\\"","name":"AuthorizationError"}}'
    );
    assert.equal(parsePowerSyncErrorCode(audError), 'PSYNC_S2105');
    assert.equal(isFatalPowerSyncAuthConfigError(audError), true);
    assert.match(formatPowerSyncErrorMessage(audError) ?? '', /Use Supabase Auth/i);

    // Other config mismatches are fatal, while expired token (PSYNC_S2103) and network errors remain retryable
    assert.equal(isFatalPowerSyncAuthConfigError('PSYNC_S2101 signing key mismatch'), true);
    assert.equal(isFatalPowerSyncAuthConfigError('PSYNC_S2102 invalid signature'), true);
    assert.equal(isFatalPowerSyncAuthConfigError('PSYNC_S2103 token expired'), false);
    assert.equal(isFatalPowerSyncAuthConfigError('Sync stream connection timed out'), false);

    // Stream timeout detection & transport parsing
    assert.equal(
      isPowerSyncStreamTimeoutError(new Error('Sync stream connection timed out after 30000ms')),
      true
    );
    assert.equal(
      isPowerSyncStreamTimeoutError('No data received on WebSocket in 30000ms, closing connection.'),
      true
    );
    assert.equal(isPowerSyncStreamTimeoutError(audError), false);
    assert.match(
      formatPowerSyncErrorMessage('Sync stream connection timed out after 10000ms', {
        transport: 'http',
        willFailover: true,
      }) ?? '',
      /WebSocket/i
    );
    assert.match(
      formatPowerSyncErrorMessage('Sync stream connection timed out after 10000ms', {
        transport: 'http',
        willFailover: false,
      }) ?? '',
      /SQLite/i
    );
    assert.equal(
      formatPowerSyncErrorMessage('Sync stream connection timed out after 10000ms', {
        transport: 'web-socket',
        isOnline: false,
      }),
      null
    );
    assert.match(
      formatPowerSyncErrorMessage('Sync stream connection timed out after 30000ms', {
        transport: 'web-socket',
      }) ?? '',
      /SQLite/i
    );
    assert.equal(DEFAULT_POWERSYNC_TRANSPORT, 'web-socket');
    assert.equal(parseConfiguredPowerSyncTransport(undefined), 'auto');
    assert.equal(parseConfiguredPowerSyncTransport('http'), 'http');
    assert.equal(parseConfiguredPowerSyncTransport('web-socket'), 'web-socket');
    assert.equal(parseConfiguredPowerSyncTransport('ws'), 'web-socket');
    assert.equal(
      isPowerSyncNetworkOfflineError(
        new Error('Failed to create websocket connection: Unable to resolve host "example.powersync.journeyapps.com"')
      ),
      true
    );
    assert.equal(
      isPowerSyncWebSocketConnectError(new Error('Failed to create websocket connection: refused')),
      true
    );
    // Offline/DNS errors must never poison preferred transport from WebSocket to HTTP
    assert.equal(
      shouldFailoverPowerSyncTransport(
        new Error('Failed to create websocket connection: Unable to resolve host "example.powersync.journeyapps.com"'),
        'web-socket',
        { isOnline: true }
      ),
      null
    );
    assert.equal(
      shouldFailoverPowerSyncTransport(
        new Error('Failed to create websocket connection: refused'),
        'web-socket',
        { isOnline: false }
      ),
      null
    );
    assert.equal(
      shouldFailoverPowerSyncTransport(
        new Error('Failed to create websocket connection: refused'),
        'web-socket',
        { isOnline: true }
      ),
      'http'
    );
    assert.equal(
      shouldFailoverPowerSyncTransport(
        new Error('Sync stream connection timed out after 10000ms'),
        'http'
      ),
      'web-socket'
    );
    assert.equal(shouldFailoverPowerSyncTransport(audError, 'web-socket'), null);
    assert.equal(isBenignPowerSyncAbortLog({ level: 40, message: 'Sync aborted' }), true);
    assert.equal(isBenignPowerSyncAbortLog({ level: 50, message: 'Sync error' }), false);

    // Custom logger routes errors to warn, includes error detail, suppresses benign intentional aborts, and deduplicates spam
    let fakeNow = 1000;
    const warnings = [];
    const logger = createPowerSyncLogger({
      dedupeWindowMs: 30_000,
      now: () => fakeNow,
      sink: {
        warn: (msg) => warnings.push(msg),
      },
    });
    logger.log({
      level: 40,
      message: 'Sync aborted',
      error: new Error('Sync stream connection timed out after 10000ms'),
    });
    assert.equal(warnings.length, 0);
    logger.log({
      level: 50,
      message: 'Sync error',
      error: new Error('Sync stream connection timed out after 10000ms'),
    });
    logger.log({
      level: 50,
      message: 'Sync error',
      error: new Error('Sync stream connection timed out after 10000ms'),
    });
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /Sync stream connection timed out after 10000ms/);

    fakeNow += 31_000;
    logger.log({
      level: 50,
      message: 'Sync error',
      error: new Error('Sync stream connection timed out after 10000ms'),
    });
    assert.equal(warnings.length, 2);
  });

  it('enforces publication, replica identity, idempotency, and optimistic-concurrency RPCs in SQL', () => {
    const sql = readFileSync(
      resolve('supabase/migrations/20261222000005_powersync_and_conflict_handling.sql'),
      'utf8'
    );
    assert.match(sql, /ALTER TABLE public\.trips REPLICA IDENTITY FULL/);
    assert.match(sql, /ALTER TABLE public\.trip_members REPLICA IDENTITY FULL/);
    assert.match(sql, /ALTER TABLE public\.itinerary_items REPLICA IDENTITY FULL/);
    assert.match(sql, /CREATE PUBLICATION powersync FOR TABLE/);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.sync_idempotency_keys/);
    assert.match(sql, /CREATE OR REPLACE FUNCTION public\.upsert_trip_versioned/);
    assert.match(sql, /CREATE OR REPLACE FUNCTION public\.upsert_itinerary_item_versioned/);
    assert.match(sql, /FOR UPDATE/);
    assert.match(sql, /REVOKE ALL ON FUNCTION public\.upsert_trip_versioned/);
    assert.match(sql, /REVOKE ALL ON FUNCTION public\.upsert_itinerary_item_versioned/);
  });
});
