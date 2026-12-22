import {
  localTravelStore,
  type LocalItineraryItemRecord,
  type LocalTripRecord,
} from '@/database/local-store';
import {
  computeDeltaCursor,
  computeSyncBackoffMs,
  isRetryableSyncError,
  resolveRecordConflict,
  SYNC_MAX_RETRIES,
  SYNC_PULL_PAGE_SIZE,
  SYNC_PUSH_BATCH_SIZE,
  type OutboxMutation,
} from '@/database/sync-utils';
import type { DateOverflowStrategy } from '@/features/trips/date-utils';
import { queryClient } from '@/services/query-client';
import { supabase } from '@/services/supabase';
import { useAuthStore } from '@/stores/auth-store';
import { useSyncStore } from '@/stores/sync-store';
import type { ItineraryItem, Trip } from '@/types/database';

const TRIP_COLUMNS =
  'id, owner_id, title, destination, destination_region, destination_country, start_date, end_date, cover_theme, cover_emoji, currency, travelers_count, notes, version, deleted_at, created_at, updated_at' as const;

const ITINERARY_COLUMNS =
  'id, trip_id, created_by, day_date, start_time, title, category, location_name, notes, estimated_cost, booking_ref, is_completed, sort_order, version, deleted_at, created_at, updated_at' as const;

interface ShiftDatesPayload {
  tripId: string;
  startDate: string;
  endDate: string;
  shiftItems: boolean;
  overflowStrategy: DateOverflowStrategy;
}

const activeSyncByUser = new Map<string, Promise<void>>();
let debouncedSyncTimer: ReturnType<typeof setTimeout> | null = null;

function tripsPullCursorKey(userId: string): string {
  return `last_trips_pull:${userId}`;
}

function itineraryPullCursorKey(userId: string): string {
  return `last_itinerary_pull:${userId}`;
}

export async function refreshLocalSyncCounters(userId: string): Promise<void> {
  const [pendingCount, conflictCount] = await Promise.all([
    localTravelStore.countPendingOutbox(userId),
    localTravelStore.countConflicts(userId),
  ]);
  useSyncStore.getState().setSyncStats({ pendingCount, conflictCount });
}

async function pushSingleMutation(mutation: OutboxMutation): Promise<void> {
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
        });
      }
      return;
    }

    const trip = JSON.parse(mutation.payload_json) as Trip;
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
      });
    }
    return;
  }

  // Itinerary item mutation (upsert or soft-delete tombstone)
  const item = JSON.parse(mutation.payload_json) as ItineraryItem;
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
    });
  }
}

async function pushPendingOutbox(userId: string): Promise<{ pushedAny: boolean; lastError: string | null }> {
  const nowMs = Date.now();
  const dueMutations = await localTravelStore.getDueOutboxMutations(
    userId,
    nowMs,
    SYNC_PUSH_BATCH_SIZE
  );

  // Push trips before itinerary items so foreign keys always exist on the server
  const ordered = [...dueMutations].sort((a, b) => {
    if (a.entity_type !== b.entity_type) {
      return a.entity_type === 'trip' ? -1 : 1;
    }
    return a.created_at.localeCompare(b.created_at);
  });

  let pushedAny = false;
  let lastError: string | null = null;

  for (const mutation of ordered) {
    try {
      await pushSingleMutation(mutation);
      await localTravelStore.removeOutboxMutation(mutation.id);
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

  return { pushedAny, lastError };
}

async function pullRemoteDeltas(userId: string): Promise<boolean> {
  let receivedChanges = false;
  const maxPages = 5;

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
      const resolution = resolveRecordConflict(localTrip, {
        version: remoteTrip.version,
        updated_at: remoteTrip.updated_at,
      });

      if (resolution.winner === 'server') {
        toPersist.push({
          ...remoteTrip,
          sync_status: resolution.nextSyncStatus,
        });
        receivedChanges = true;
      } else if (localTrip && resolution.hasConflict) {
        toPersist.push({
          ...localTrip,
          sync_status: 'conflict',
        });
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
      const resolution = resolveRecordConflict(localItem, {
        version: remoteItem.version,
        updated_at: remoteItem.updated_at,
      });

      if (resolution.winner === 'server') {
        toPersist.push({
          ...remoteItem,
          sync_status: resolution.nextSyncStatus,
        });
        receivedChanges = true;
      } else if (localItem && resolution.hasConflict) {
        toPersist.push({
          ...localItem,
          sync_status: 'conflict',
        });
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

      const pulledAny = await pullRemoteDeltas(resolvedUserId);
      if (pulledAny) {
        shouldInvalidate = true;
      }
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
      }
    }
  })();

  activeSyncByUser.set(resolvedUserId, run);
  return run;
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
