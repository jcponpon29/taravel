import {
  applyItineraryConflictResolution,
  applyTripConflictResolution,
  extractItinerarySnapshotJson,
  extractTripSnapshotJson,
  type ConflictFieldChoice,
  type ConflictResolutionStrategy,
  type SyncConflictRecord,
} from '@/database/conflict-resolver';
import {
  localTravelStore,
  type LocalStorageDiagnostics,
} from '@/database/local-store';
import { refreshLocalSyncCounters, scheduleTravelSync } from '@/database/sync-engine';
import type { OutboxMutation } from '@/database/sync-utils';
import { generateUuid } from '@/database/uuid';
import { queryClient } from '@/services/query-client';
import type { ItineraryItem, Trip } from '@/types/database';

export async function listActiveConflictsLocal(userId: string): Promise<SyncConflictRecord[]> {
  return localTravelStore.listConflicts(userId, 'open');
}

export async function listPendingMutationsLocal(userId: string): Promise<OutboxMutation[]> {
  return localTravelStore.listOutboxMutations(userId, 50);
}

export async function getStorageDiagnosticsLocal(
  userId: string
): Promise<LocalStorageDiagnostics> {
  return localTravelStore.getStorageDiagnostics(userId);
}

/**
 * Resolves a synchronization conflict locally in SQLite (works 100% offline or online):
 * - `keep_server`: adopts the cloud record cleanly and clears any queued local push.
 * - `keep_local`: applies local edits on top of the server's version and queues a push.
 * - `custom_merge`: applies field-by-field selections on top of the server's version and queues a push.
 */
export async function resolveConflictOfflineFirst(params: {
  userId: string;
  conflictId: string;
  strategy: ConflictResolutionStrategy;
  fieldChoices?: Record<string, ConflictFieldChoice>;
}): Promise<SyncConflictRecord> {
  const { userId, conflictId, strategy, fieldChoices } = params;
  const conflict = await localTravelStore.getConflict(conflictId);

  if (!conflict || conflict.user_id !== userId) {
    throw new Error('Conflict record not found.');
  }

  const now = new Date().toISOString();

  if (conflict.entity_type === 'trip') {
    const localTrip = JSON.parse(conflict.local_json) as Trip;
    const serverTrip = JSON.parse(conflict.server_json) as Trip;

    const resolvedTrip = applyTripConflictResolution({
      local: localTrip,
      server: serverTrip,
      strategy,
      fieldChoices,
      nowIso: now,
    });

    const isServerAdopted = strategy === 'keep_server';

    await localTravelStore.upsertTrip({
      ...resolvedTrip,
      sync_status: isServerAdopted ? 'synced' : 'pending',
      base_snapshot_json: extractTripSnapshotJson(serverTrip),
    });

    if (isServerAdopted) {
      await localTravelStore.removeOutboxByEntity(userId, 'trip', serverTrip.id);
    } else {
      await localTravelStore.enqueueOutbox({
        id: generateUuid(),
        user_id: userId,
        entity_type: 'trip',
        entity_id: resolvedTrip.id,
        operation: resolvedTrip.deleted_at ? 'delete' : 'upsert',
        payload_json: JSON.stringify(resolvedTrip),
        idempotency_key: generateUuid(),
        base_version: serverTrip.version,
        override_base_version: true,
        created_at: now,
        updated_at: now,
      });
    }
  } else {
    const localItem = JSON.parse(conflict.local_json) as ItineraryItem;
    const serverItem = JSON.parse(conflict.server_json) as ItineraryItem;

    const resolvedItem = applyItineraryConflictResolution({
      local: localItem,
      server: serverItem,
      strategy,
      fieldChoices,
      nowIso: now,
    });

    const isServerAdopted = strategy === 'keep_server';

    await localTravelStore.upsertItineraryItem({
      ...resolvedItem,
      sync_status: isServerAdopted ? 'synced' : 'pending',
      base_snapshot_json: extractItinerarySnapshotJson(serverItem),
    });

    if (isServerAdopted) {
      await localTravelStore.removeOutboxByEntity(userId, 'itinerary_item', serverItem.id);
    } else {
      await localTravelStore.enqueueOutbox({
        id: generateUuid(),
        user_id: userId,
        entity_type: 'itinerary_item',
        entity_id: resolvedItem.id,
        operation: resolvedItem.deleted_at ? 'delete' : 'upsert',
        payload_json: JSON.stringify(resolvedItem),
        idempotency_key: generateUuid(),
        base_version: serverItem.version,
        override_base_version: true,
        created_at: now,
        updated_at: now,
      });
    }
  }

  await localTravelStore.markConflictResolved(conflictId, strategy, now);
  await refreshLocalSyncCounters(userId);

  void queryClient.invalidateQueries({ queryKey: ['trips', userId] });
  void queryClient.invalidateQueries({ queryKey: ['itinerary'] });
  void queryClient.invalidateQueries({ queryKey: ['sync'] });

  if (strategy !== 'keep_server') {
    scheduleTravelSync(userId, 400);
  }

  return {
    ...conflict,
    status: 'resolved',
    resolution_strategy: strategy,
    resolved_at: now,
  };
}
