export type SyncStatus = 'synced' | 'pending' | 'conflict';

export type SyncEntityType =
  | 'trip'
  | 'itinerary_item'
  | 'visited_province'
  | 'trip_budget'
  | 'trip_participant'
  | 'trip_expense'
  | 'expense_settlement';

export type SyncOperationType = 'upsert' | 'delete' | 'shift_dates';

export interface OutboxMutation {
  id: string;
  user_id: string;
  entity_type: SyncEntityType;
  entity_id: string;
  operation: SyncOperationType;
  payload_json: string;
  idempotency_key: string;
  base_version: number | null;
  attempts: number;
  next_retry_at: number;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

export interface ConflictCheckRecord {
  version: number;
  updated_at: string;
  sync_status: SyncStatus;
}

export interface ServerRecordMeta {
  version: number;
  updated_at: string;
}

export interface ConflictResolutionResult {
  winner: 'server' | 'local';
  hasConflict: boolean;
  nextSyncStatus: SyncStatus;
}

export const SYNC_PUSH_BATCH_SIZE = 25;
export const SYNC_PULL_PAGE_SIZE = 100;
export const SYNC_MAX_RETRIES = 8;
export const SYNC_DELTA_OVERLAP_MS = 5_000;

/**
 * Spreads reconnect sync bursts across a jitter window so tens of thousands of travelers
 * exiting airplane mode or a tunnel don't thundering-herd Supabase simultaneously.
 */
export function computeReconnectJitterMs(
  randomFraction: number = Math.random(),
  minMs = 300,
  maxMs = 1_800
): number {
  const clamped = Math.max(0, Math.min(randomFraction, 1));
  return Math.round(minMs + clamped * Math.max(0, maxMs - minMs));
}

/**
 * Full-jitter exponential backoff prevents thundering-herd spikes when
 * tens of thousands of devices reconnect simultaneously.
 */
export function computeSyncBackoffMs(
  attempts: number,
  randomFraction: number = Math.random(),
  baseDelayMs = 2_000,
  maxDelayMs = 60_000
): number {
  const safeAttempts = Math.max(0, Math.min(attempts, 12));
  const clampedRandom = Math.max(0, Math.min(randomFraction, 1));
  const ceiling = Math.min(maxDelayMs, baseDelayMs * 2 ** safeAttempts);
  const minFloor = Math.min(1_000, ceiling);
  return Math.round(minFloor + clampedRandom * (ceiling - minFloor));
}

export function chunkArray<T>(items: readonly T[], chunkSize: number): T[][] {
  if (chunkSize <= 0) {
    throw new Error('chunkSize must be greater than 0');
  }
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }
  return chunks;
}

/**
 * Coalesces a new mutation against an existing pending outbox mutation for the same entity
 * to minimize write amplification on Supabase under high concurrency.
 * Preserves the original `base_version` ancestor across chained offline edits unless the
 * incoming mutation explicitly resets it (e.g., after conflict resolution).
 */
export function coalesceOutboxMutation(
  existing: OutboxMutation | null,
  incoming: Omit<OutboxMutation, 'attempts' | 'next_retry_at' | 'last_error' | 'base_version'> & {
    base_version?: number | null;
    override_base_version?: boolean;
  }
): OutboxMutation {
  const incomingBaseVersion = incoming.base_version ?? null;

  if (!existing) {
    return {
      id: incoming.id,
      user_id: incoming.user_id,
      entity_type: incoming.entity_type,
      entity_id: incoming.entity_id,
      operation: incoming.operation,
      payload_json: incoming.payload_json,
      idempotency_key: incoming.idempotency_key,
      base_version: incomingBaseVersion,
      attempts: 0,
      next_retry_at: 0,
      last_error: null,
      created_at: incoming.created_at,
      updated_at: incoming.updated_at,
    };
  }

  const preservedBaseVersion = incoming.override_base_version
    ? incomingBaseVersion
    : (existing.base_version ?? incomingBaseVersion);

  // Deleting an entity supersedes any prior queued upsert or date shift
  if (incoming.operation === 'delete') {
    return {
      ...existing,
      operation: 'delete',
      payload_json: incoming.payload_json,
      idempotency_key: incoming.idempotency_key,
      base_version: preservedBaseVersion,
      attempts: 0,
      next_retry_at: 0,
      last_error: null,
      updated_at: incoming.updated_at,
    };
  }

  // Keep the latest payload while resetting backoff so user-driven edits sync promptly
  return {
    ...existing,
    operation: incoming.operation,
    payload_json: incoming.payload_json,
    idempotency_key: incoming.idempotency_key,
    base_version: preservedBaseVersion,
    attempts: 0,
    next_retry_at: 0,
    last_error: null,
    updated_at: incoming.updated_at,
  };
}

/**
 * Deterministic conflict resolution between local SQLite state and incoming server delta.
 * - If local row is already synced, server always wins cleanly (no conflict).
 * - If local row has unsynced edits and server version/timestamp advanced, server wins
 *   only when strictly newer, and we flag a conflict so the UI can surface it explicitly.
 */
export function resolveRecordConflict(
  local: ConflictCheckRecord | null,
  server: ServerRecordMeta
): ConflictResolutionResult {
  if (!local || local.sync_status === 'synced') {
    return {
      winner: 'server',
      hasConflict: false,
      nextSyncStatus: 'synced',
    };
  }

  const localTs = Date.parse(local.updated_at);
  const serverTs = Date.parse(server.updated_at);
  const serverVersionHigher = server.version > local.version;
  const serverTimeNewer = Number.isFinite(serverTs) && Number.isFinite(localTs) && serverTs > localTs;

  if (serverVersionHigher && serverTimeNewer) {
    return {
      winner: 'server',
      hasConflict: true,
      nextSyncStatus: 'conflict',
    };
  }

  // Preserve local unsynced mutation so our outbox push commits it
  return {
    winner: 'local',
    hasConflict: serverVersionHigher,
    nextSyncStatus: serverVersionHigher ? 'conflict' : 'pending',
  };
}

/**
 * Computes an incremental pull cursor with a small safety overlap to tolerate
 * minor clock skew across database replicas.
 */
export function computeDeltaCursor(lastPulledAtIso: string | null): string | null {
  if (!lastPulledAtIso) {
    return null;
  }
  const parsed = Date.parse(lastPulledAtIso);
  if (!Number.isFinite(parsed)) {
    return null;
  }
  return new Date(Math.max(0, parsed - SYNC_DELTA_OVERLAP_MS)).toISOString();
}

export function isRetryableSyncError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return true;
  }

  const maybeStatus = (error as { status?: unknown }).status;
  if (typeof maybeStatus === 'number') {
    if (maybeStatus === 408 || maybeStatus === 429 || maybeStatus >= 500) {
      return true;
    }
    if (maybeStatus >= 400 && maybeStatus < 500) {
      return false;
    }
  }

  const maybeCode = (error as { code?: unknown }).code;
  if (typeof maybeCode === 'string') {
    // PostgreSQL constraint / permission errors should not loop forever
    if (
      maybeCode.startsWith('22') ||
      maybeCode.startsWith('23') ||
      maybeCode === '42501' ||
      maybeCode === 'PGRST116'
    ) {
      return false;
    }
  }

  return true;
}

/**
 * Detects when an optional versioned RPC (`upsert_trip_versioned`, `upsert_itinerary_item_versioned`)
 * has not yet been deployed to the remote Supabase instance so the sync engine can gracefully
 * fall back to standard table upserts without dropping user edits.
 */
export function isRpcMissingError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const code = (error as { code?: unknown }).code;
  const message = String((error as { message?: unknown }).message ?? '').toLowerCase();
  if (code === 'PGRST202' || code === '42883') {
    return true;
  }
  return message.includes('could not find the function') || message.includes('does not exist');
}
