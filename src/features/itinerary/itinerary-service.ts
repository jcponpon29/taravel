import { extractItinerarySnapshotJson } from '@/database/conflict-resolver';
import {
  localTravelStore,
  type LocalItineraryItemRecord,
} from '@/database/local-store';
import { scheduleTravelSync } from '@/database/sync-engine';
import { generateUuid } from '@/database/uuid';
import { computeNextSortOrder } from '@/features/itinerary/itinerary-utils';
import {
  itineraryItemFormSchema,
  type ItineraryItemFormInput,
} from '@/features/itinerary/schemas';

export async function listTripItineraryLocal(tripId: string): Promise<LocalItineraryItemRecord[]> {
  return localTravelStore.listItineraryItems(tripId);
}

export async function createItineraryItemOfflineFirst(
  userId: string,
  tripId: string,
  rawValues: ItineraryItemFormInput
): Promise<LocalItineraryItemRecord> {
  const values = itineraryItemFormSchema.parse(rawValues);
  const existing = await localTravelStore.listItineraryItems(tripId);
  const sortOrder = computeNextSortOrder(existing, values.day_date);
  const now = new Date().toISOString();

  const record: LocalItineraryItemRecord = {
    id: generateUuid(),
    trip_id: tripId,
    created_by: userId,
    day_date: values.day_date,
    start_time: values.start_time,
    title: values.title,
    category: values.category,
    location_name: values.location_name || null,
    latitude: values.latitude ?? null,
    longitude: values.longitude ?? null,
    google_place_id: values.google_place_id ?? null,
    notes: values.notes || null,
    estimated_cost: values.estimated_cost,
    booking_ref: values.booking_ref || null,
    is_completed: false,
    sort_order: sortOrder,
    version: 1,
    deleted_at: null,
    created_at: now,
    updated_at: now,
    sync_status: 'pending',
  };

  await localTravelStore.upsertItineraryItem(record);
  await localTravelStore.enqueueOutbox({
    id: generateUuid(),
    user_id: userId,
    entity_type: 'itinerary_item',
    entity_id: record.id,
    operation: 'upsert',
    payload_json: JSON.stringify(record),
    idempotency_key: generateUuid(),
    created_at: now,
    updated_at: now,
  });

  scheduleTravelSync(userId, 800);
  return record;
}

export async function updateItineraryItemOfflineFirst(
  userId: string,
  itemId: string,
  rawValues: ItineraryItemFormInput
): Promise<LocalItineraryItemRecord> {
  const existing = await localTravelStore.getItineraryItem(itemId);
  if (!existing || existing.deleted_at) {
    throw new Error('Itinerary stop not found.');
  }

  const values = itineraryItemFormSchema.parse(rawValues);
  const now = new Date().toISOString();

  let sortOrder = existing.sort_order;
  if ((existing.day_date ?? null) !== (values.day_date ?? null)) {
    const tripItems = await localTravelStore.listItineraryItems(existing.trip_id);
    sortOrder = computeNextSortOrder(tripItems, values.day_date);
  }

  const updated: LocalItineraryItemRecord = {
    ...existing,
    day_date: values.day_date,
    start_time: values.start_time,
    title: values.title,
    category: values.category,
    location_name: values.location_name || null,
    latitude: values.latitude !== undefined ? values.latitude : (existing.latitude ?? null),
    longitude: values.longitude !== undefined ? values.longitude : (existing.longitude ?? null),
    google_place_id:
      values.google_place_id !== undefined
        ? values.google_place_id
        : (existing.google_place_id ?? null),
    notes: values.notes || null,
    estimated_cost: values.estimated_cost,
    booking_ref: values.booking_ref || null,
    sort_order: sortOrder,
    version: existing.version + 1,
    updated_at: now,
    sync_status: 'pending',
    base_snapshot_json:
      existing.base_snapshot_json ??
      (existing.sync_status === 'synced' ? extractItinerarySnapshotJson(existing) : null),
  };

  await localTravelStore.upsertItineraryItem(updated);
  await localTravelStore.enqueueOutbox({
    id: generateUuid(),
    user_id: userId,
    entity_type: 'itinerary_item',
    entity_id: updated.id,
    operation: 'upsert',
    payload_json: JSON.stringify(updated),
    idempotency_key: generateUuid(),
    base_version: existing.sync_status === 'synced' ? existing.version : null,
    created_at: now,
    updated_at: now,
  });

  scheduleTravelSync(userId, 800);
  return updated;
}

export async function toggleItineraryItemOfflineFirst(
  userId: string,
  itemId: string
): Promise<LocalItineraryItemRecord> {
  const existing = await localTravelStore.getItineraryItem(itemId);
  if (!existing || existing.deleted_at) {
    throw new Error('Itinerary stop not found.');
  }

  const now = new Date().toISOString();
  const updated: LocalItineraryItemRecord = {
    ...existing,
    is_completed: !existing.is_completed,
    version: existing.version + 1,
    updated_at: now,
    sync_status: 'pending',
    base_snapshot_json:
      existing.base_snapshot_json ??
      (existing.sync_status === 'synced' ? extractItinerarySnapshotJson(existing) : null),
  };

  await localTravelStore.upsertItineraryItem(updated);
  await localTravelStore.enqueueOutbox({
    id: generateUuid(),
    user_id: userId,
    entity_type: 'itinerary_item',
    entity_id: updated.id,
    operation: 'upsert',
    payload_json: JSON.stringify(updated),
    idempotency_key: generateUuid(),
    base_version: existing.sync_status === 'synced' ? existing.version : null,
    created_at: now,
    updated_at: now,
  });

  scheduleTravelSync(userId, 900);
  return updated;
}

export async function moveItineraryItemDayOfflineFirst(
  userId: string,
  itemId: string,
  targetDayDate: string | null
): Promise<LocalItineraryItemRecord> {
  const existing = await localTravelStore.getItineraryItem(itemId);
  if (!existing || existing.deleted_at) {
    throw new Error('Itinerary stop not found.');
  }

  const tripItems = await localTravelStore.listItineraryItems(existing.trip_id);
  const sortOrder = computeNextSortOrder(tripItems, targetDayDate);
  const now = new Date().toISOString();

  const updated: LocalItineraryItemRecord = {
    ...existing,
    day_date: targetDayDate,
    sort_order: sortOrder,
    version: existing.version + 1,
    updated_at: now,
    sync_status: 'pending',
    base_snapshot_json:
      existing.base_snapshot_json ??
      (existing.sync_status === 'synced' ? extractItinerarySnapshotJson(existing) : null),
  };

  await localTravelStore.upsertItineraryItem(updated);
  await localTravelStore.enqueueOutbox({
    id: generateUuid(),
    user_id: userId,
    entity_type: 'itinerary_item',
    entity_id: updated.id,
    operation: 'upsert',
    payload_json: JSON.stringify(updated),
    idempotency_key: generateUuid(),
    base_version: existing.sync_status === 'synced' ? existing.version : null,
    created_at: now,
    updated_at: now,
  });

  scheduleTravelSync(userId, 800);
  return updated;
}

export async function reorderItineraryItemsOfflineFirst(
  userId: string,
  tripId: string,
  updates: readonly { id: string; sort_order: number }[]
): Promise<LocalItineraryItemRecord[]> {
  if (updates.length === 0) {
    return [];
  }

  const existing = await localTravelStore.listItineraryItems(tripId);
  const orderMap = new Map(updates.map((u) => [u.id, u.sort_order]));
  const now = new Date().toISOString();

  const changed: LocalItineraryItemRecord[] = [];
  const baseVersions = new Map<string, number | null>();
  for (const item of existing) {
    const nextOrder = orderMap.get(item.id);
    if (nextOrder === undefined || nextOrder === item.sort_order) {
      continue;
    }
    baseVersions.set(item.id, item.sync_status === 'synced' ? item.version : null);
    changed.push({
      ...item,
      sort_order: nextOrder,
      version: item.version + 1,
      updated_at: now,
      sync_status: 'pending',
      base_snapshot_json:
        item.base_snapshot_json ??
        (item.sync_status === 'synced' ? extractItinerarySnapshotJson(item) : null),
    });
  }

  if (changed.length === 0) {
    return [];
  }

  await localTravelStore.upsertItineraryItemsBatch(changed);
  for (const record of changed) {
    await localTravelStore.enqueueOutbox({
      id: generateUuid(),
      user_id: userId,
      entity_type: 'itinerary_item',
      entity_id: record.id,
      operation: 'upsert',
      payload_json: JSON.stringify(record),
      idempotency_key: generateUuid(),
      base_version: baseVersions.get(record.id) ?? null,
      created_at: now,
      updated_at: now,
    });
  }

  scheduleTravelSync(userId, 900);
  return changed;
}

export async function deleteItineraryItemOfflineFirst(
  userId: string,
  itemId: string
): Promise<void> {
  const existing = await localTravelStore.getItineraryItem(itemId);
  if (!existing) {
    return;
  }

  const now = new Date().toISOString();
  const tombstone: LocalItineraryItemRecord = {
    ...existing,
    deleted_at: now,
    version: existing.version + 1,
    updated_at: now,
    sync_status: 'pending',
    base_snapshot_json:
      existing.base_snapshot_json ??
      (existing.sync_status === 'synced' ? extractItinerarySnapshotJson(existing) : null),
  };

  await localTravelStore.upsertItineraryItem(tombstone);
  await localTravelStore.resolveOpenConflictsForEntity(
    userId,
    'itinerary_item',
    tombstone.id,
    'keep_local',
    now
  );
  await localTravelStore.enqueueOutbox({
    id: generateUuid(),
    user_id: userId,
    entity_type: 'itinerary_item',
    entity_id: tombstone.id,
    operation: 'delete',
    payload_json: JSON.stringify(tombstone),
    idempotency_key: generateUuid(),
    base_version: existing.sync_status === 'synced' ? existing.version : null,
    created_at: now,
    updated_at: now,
  });

  scheduleTravelSync(userId, 800);
}
