import {
  UpdateType,
  type CommonPowerSyncDatabase,
  type CrudEntry,
  type PowerSyncBackendConnector,
  type PowerSyncCredentials,
} from '@powersync/common';

import {
  isRetryableSyncError,
  isRpcMissingError,
  SYNC_PUSH_BATCH_SIZE,
} from '@/database/sync-utils';
import { supabase } from '@/services/supabase';

const TABLE_UPLOAD_PRIORITY: Record<string, number> = {
  trips: 0,
  trip_members: 1,
  trip_participants: 2,
  trip_budgets: 3,
  itinerary_items: 4,
  trip_expenses: 5,
  expense_settlements: 6,
  visited_provinces: 7,
};

export interface PowerSyncConflictCallbackPayload {
  entityType: 'trip' | 'itinerary_item';
  entityId: string;
  serverRecord: Record<string, unknown>;
  localRecord: Record<string, unknown>;
  baseRecord: Record<string, unknown> | null;
}

export interface TaravelConnectorOptions {
  endpoint: string;
  onServerConflict?: (payload: PowerSyncConflictCallbackPayload) => Promise<void>;
}

/**
 * High-concurrency PowerSync <-> Supabase connector:
 * - Authenticates with Supabase JWTs (verified directly by PowerSync Cloud)
 * - Uses pre-sorted batched uploads (`trips` before `trip_members` & `itinerary_items`)
 * - Routes mutations through optimistic-concurrency RPCs (`upsert_trip_versioned`,
 *   `upsert_itinerary_item_versioned`) with graceful fallback to PostgREST upserts
 * - Never blocks the upload queue on non-retryable Postgres constraint/RLS errors
 */
export class TaravelPowerSyncConnector implements PowerSyncBackendConnector {
  private readonly endpoint: string;
  private readonly onServerConflict?: TaravelConnectorOptions['onServerConflict'];

  constructor(options: TaravelConnectorOptions) {
    this.endpoint = options.endpoint.replace(/\/+$/, '');
    this.onServerConflict = options.onServerConflict;
  }

  async fetchCredentials(): Promise<PowerSyncCredentials | null> {
    const {
      data: { session },
      error,
    } = await supabase.auth.getSession();

    if (error || !session?.access_token) {
      return null;
    }

    let activeSession = session;
    const expiresAtMs = activeSession.expires_at ? activeSession.expires_at * 1000 : null;
    if (expiresAtMs !== null && expiresAtMs - Date.now() < 60_000) {
      try {
        const refreshed = await supabase.auth.refreshSession();
        if (!refreshed.error && refreshed.data.session?.access_token) {
          activeSession = refreshed.data.session;
        }
      } catch {
        // Keep existing token if offline; PowerSync will retry when connectivity returns
      }
    }

    return {
      endpoint: this.endpoint,
      token: activeSession.access_token,
      expiresAt: activeSession.expires_at
        ? new Date(activeSession.expires_at * 1000)
        : undefined,
    };
  }

  async uploadData(database: CommonPowerSyncDatabase): Promise<void> {
    const batch = await database.getCrudBatch(SYNC_PUSH_BATCH_SIZE);
    if (!batch) {
      return;
    }

    // Pre-sort batch by FK dependency order (`trips` -> `trip_members` -> `itinerary_items`)
    const ordered = [...batch.crud].sort((a, b) => {
      const rankA = TABLE_UPLOAD_PRIORITY[a.table] ?? 10;
      const rankB = TABLE_UPLOAD_PRIORITY[b.table] ?? 10;
      if (rankA !== rankB) {
        return rankA - rankB;
      }
      return a.clientId - b.clientId;
    });

    try {
      for (const op of ordered) {
        await this.uploadOperation(op);
      }
      await batch.complete();
    } catch (error) {
      if (!isRetryableSyncError(error)) {
        // Discard non-retryable constraint/RLS violations so they never block valid writes
        await batch.complete();
        return;
      }
      throw error;
    }
  }

  private async uploadOperation(op: CrudEntry): Promise<void> {
    const record: Record<string, unknown> = {
      ...(op.opData ?? {}),
      id: op.id,
    };
    const previous = op.previousValues ?? null;
    const expectedVersion =
      typeof previous?.version === 'number'
        ? previous.version
        : typeof record.version === 'number' && op.op === UpdateType.PATCH
          ? record.version
          : null;
    const idempotencyKey = `ps-${op.table}-${op.id}-${op.clientId}`;

    if (op.table === 'trips') {
      if (op.op === UpdateType.DELETE) {
        const { error } = await supabase
          .from('trips')
          .update({ deleted_at: new Date().toISOString() })
          .eq('id', op.id);
        if (error) {
          throw error;
        }
        return;
      }

      const { data, error } = await supabase.rpc('upsert_trip_versioned', {
        p_payload: record,
        p_expected_version: expectedVersion,
        p_idempotency_key: idempotencyKey,
      });

      if (error) {
        if (isRpcMissingError(error)) {
          const fallback = await supabase
            .from('trips')
            .upsert(record as never, { onConflict: 'id' });
          if (fallback.error) {
            throw fallback.error;
          }
          return;
        }
        throw error;
      }

      if (data?.status === 'conflict' && data.trip && this.onServerConflict) {
        await this.onServerConflict({
          entityType: 'trip',
          entityId: op.id,
          serverRecord: data.trip as unknown as Record<string, unknown>,
          localRecord: record,
          baseRecord: previous,
        });
      }
      return;
    }

    if (op.table === 'itinerary_items') {
      if (op.op === UpdateType.DELETE) {
        const { error } = await supabase
          .from('itinerary_items')
          .update({ deleted_at: new Date().toISOString() })
          .eq('id', op.id);
        if (error) {
          throw error;
        }
        return;
      }

      const normalizedRecord: Record<string, unknown> = {
        ...record,
        ...(typeof record.is_completed === 'number'
          ? { is_completed: Boolean(record.is_completed) }
          : {}),
      };

      const { data, error } = await supabase.rpc('upsert_itinerary_item_versioned', {
        p_payload: normalizedRecord,
        p_expected_version: expectedVersion,
        p_idempotency_key: idempotencyKey,
      });

      if (error) {
        if (isRpcMissingError(error)) {
          const fallback = await supabase
            .from('itinerary_items')
            .upsert(normalizedRecord as never, { onConflict: 'id' });
          if (fallback.error) {
            throw fallback.error;
          }
          return;
        }
        throw error;
      }

      if (data?.status === 'conflict' && data.item && this.onServerConflict) {
        await this.onServerConflict({
          entityType: 'itinerary_item',
          entityId: op.id,
          serverRecord: data.item as unknown as Record<string, unknown>,
          localRecord: normalizedRecord,
          baseRecord: previous,
        });
      }
      return;
    }

    if (op.table === 'visited_provinces') {
      if (op.op === UpdateType.DELETE) {
        const { error } = await supabase
          .from('visited_provinces')
          .update({ deleted_at: new Date().toISOString() })
          .eq('id', op.id);
        if (error) {
          throw error;
        }
        return;
      }

      const { error } = await supabase.rpc('upsert_visited_province_versioned', {
        p_payload: record,
        p_expected_version: expectedVersion,
        p_idempotency_key: idempotencyKey,
      });

      if (error) {
        if (isRpcMissingError(error)) {
          const fallback = await supabase
            .from('visited_provinces')
            .upsert(record as never, { onConflict: 'user_id,province_code' });
          if (fallback.error) {
            throw fallback.error;
          }
          return;
        }
        throw error;
      }
      return;
    }

    if (op.table === 'trip_members') {
      if (op.op === UpdateType.DELETE) {
        const { error } = await supabase.from('trip_members').delete().eq('id', op.id);
        if (error) {
          throw error;
        }
        return;
      }
      const { error } = await supabase
        .from('trip_members')
        .upsert(record as never, { onConflict: 'id' });
      if (error) {
        throw error;
      }
      return;
    }

    if (op.table === 'trip_budgets') {
      if (op.op === UpdateType.DELETE) {
        const { error } = await supabase
          .from('trip_budgets')
          .update({ deleted_at: new Date().toISOString() })
          .eq('id', op.id);
        if (error) {
          throw error;
        }
        return;
      }
      const { error } = await supabase.rpc('upsert_trip_budget_versioned', {
        p_payload: record,
        p_expected_version: expectedVersion,
        p_idempotency_key: idempotencyKey,
      });
      if (error) {
        if (isRpcMissingError(error)) {
          const fallback = await supabase
            .from('trip_budgets')
            .upsert(record as never, { onConflict: 'trip_id,category' });
          if (fallback.error) {
            throw fallback.error;
          }
          return;
        }
        throw error;
      }
      return;
    }

    if (op.table === 'trip_participants') {
      if (op.op === UpdateType.DELETE) {
        const { error } = await supabase
          .from('trip_participants')
          .update({ deleted_at: new Date().toISOString() })
          .eq('id', op.id);
        if (error) {
          throw error;
        }
        return;
      }
      const normalizedRecord: Record<string, unknown> = {
        ...record,
        ...(typeof record.is_trip_owner === 'number'
          ? { is_trip_owner: Boolean(record.is_trip_owner) }
          : {}),
      };
      const { error } = await supabase.rpc('upsert_trip_participant_versioned', {
        p_payload: normalizedRecord,
        p_expected_version: expectedVersion,
        p_idempotency_key: idempotencyKey,
      });
      if (error) {
        if (isRpcMissingError(error)) {
          const fallback = await supabase
            .from('trip_participants')
            .upsert(normalizedRecord as never, { onConflict: 'id' });
          if (fallback.error) {
            throw fallback.error;
          }
          return;
        }
        throw error;
      }
      return;
    }

    if (op.table === 'trip_expenses') {
      if (op.op === UpdateType.DELETE) {
        const { error } = await supabase
          .from('trip_expenses')
          .update({ deleted_at: new Date().toISOString() })
          .eq('id', op.id);
        if (error) {
          throw error;
        }
        return;
      }
      const { error } = await supabase.rpc('upsert_trip_expense_versioned', {
        p_payload: record,
        p_expected_version: expectedVersion,
        p_idempotency_key: idempotencyKey,
      });
      if (error) {
        if (isRpcMissingError(error)) {
          const fallback = await supabase
            .from('trip_expenses')
            .upsert(record as never, { onConflict: 'id' });
          if (fallback.error) {
            throw fallback.error;
          }
          return;
        }
        throw error;
      }
      return;
    }

    if (op.table === 'expense_settlements') {
      if (op.op === UpdateType.DELETE) {
        const { error } = await supabase
          .from('expense_settlements')
          .update({ deleted_at: new Date().toISOString() })
          .eq('id', op.id);
        if (error) {
          throw error;
        }
        return;
      }
      const { error } = await supabase.rpc('upsert_expense_settlement_versioned', {
        p_payload: record,
        p_expected_version: expectedVersion,
        p_idempotency_key: idempotencyKey,
      });
      if (error) {
        if (isRpcMissingError(error)) {
          const fallback = await supabase
            .from('expense_settlements')
            .upsert(record as never, { onConflict: 'id' });
          if (fallback.error) {
            throw fallback.error;
          }
          return;
        }
        throw error;
      }
    }
  }
}
