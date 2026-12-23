import {
  extractItinerarySnapshotJson,
  extractTripSnapshotJson,
} from '@/database/conflict-resolver';
import {
  localTravelStore,
  type LocalItineraryItemRecord,
  type LocalTripRecord,
} from '@/database/local-store';
import { scheduleTravelSync } from '@/database/sync-engine';
import { generateUuid } from '@/database/uuid';
import {
  planTripDateChange,
  type DateOverflowStrategy,
} from '@/features/trips/date-utils';
import {
  travelDatesUpdateSchema,
  tripFormSchema,
  type TravelDatesUpdateValues,
  type TripFormValues,
} from '@/features/trips/schemas';

export interface TripWithProgress extends LocalTripRecord {
  totalStops: number;
  completedStops: number;
}

export async function listTripsWithProgressLocal(userId: string): Promise<TripWithProgress[]> {
  const [trips, allItems] = await Promise.all([
    localTravelStore.listTrips(userId),
    localTravelStore.listAllItineraryItemsForUser(userId),
  ]);

  const statsByTrip = new Map<string, { total: number; completed: number }>();
  for (const item of allItems) {
    if (item.deleted_at) {
      continue;
    }
    const existing = statsByTrip.get(item.trip_id);
    if (existing) {
      existing.total += 1;
      if (item.is_completed) {
        existing.completed += 1;
      }
    } else {
      statsByTrip.set(item.trip_id, {
        total: 1,
        completed: item.is_completed ? 1 : 0,
      });
    }
  }

  return trips.map((trip) => {
    const stat = statsByTrip.get(trip.id);
    return {
      ...trip,
      totalStops: stat?.total ?? 0,
      completedStops: stat?.completed ?? 0,
    };
  });
}

export async function getTripLocal(
  userId: string,
  tripId: string
): Promise<LocalTripRecord | null> {
  const trip = await localTravelStore.getTrip(userId, tripId);
  if (!trip || trip.deleted_at) {
    return null;
  }
  return trip;
}

export interface TripGeoInput {
  latitude?: number | null;
  longitude?: number | null;
  google_place_id?: string | null;
  province_code?: string | null;
}

export async function createTripOfflineFirst(
  userId: string,
  rawValues: TripFormValues,
  geo?: TripGeoInput
): Promise<LocalTripRecord> {
  const values = tripFormSchema.parse(rawValues);
  const now = new Date().toISOString();
  const id = generateUuid();

  const record: LocalTripRecord = {
    id,
    owner_id: userId,
    title: values.title,
    destination: values.destination,
    destination_region: values.destination_region || null,
    destination_country: values.destination_country || null,
    start_date: values.start_date,
    end_date: values.end_date,
    cover_theme: values.cover_theme,
    cover_emoji: values.cover_emoji,
    currency: values.currency,
    travelers_count: values.travelers_count,
    notes: values.notes || null,
    latitude: geo?.latitude ?? null,
    longitude: geo?.longitude ?? null,
    google_place_id: geo?.google_place_id ?? null,
    province_code: geo?.province_code ?? null,
    version: 1,
    deleted_at: null,
    created_at: now,
    updated_at: now,
    sync_status: 'pending',
  };

  await localTravelStore.upsertTrip(record);
  await localTravelStore.enqueueOutbox({
    id: generateUuid(),
    user_id: userId,
    entity_type: 'trip',
    entity_id: record.id,
    operation: 'upsert',
    payload_json: JSON.stringify(record),
    idempotency_key: generateUuid(),
    created_at: now,
    updated_at: now,
  });

  scheduleTravelSync(userId, 500);
  return record;
}

export async function updateTripOfflineFirst(
  userId: string,
  tripId: string,
  rawValues: TripFormValues,
  dateOptions?: {
    shiftItems?: boolean;
    overflowStrategy?: DateOverflowStrategy;
  }
): Promise<LocalTripRecord> {
  const existing = await localTravelStore.getTrip(userId, tripId);
  if (!existing || existing.deleted_at) {
    throw new Error('Trip not found.');
  }

  const values = tripFormSchema.parse(rawValues);
  const now = new Date().toISOString();

  const baseSnapshot =
    existing.base_snapshot_json ??
    (existing.sync_status === 'synced' ? extractTripSnapshotJson(existing) : null);

  const updated: LocalTripRecord = {
    ...existing,
    title: values.title,
    destination: values.destination,
    destination_region: values.destination_region || null,
    destination_country: values.destination_country || null,
    start_date: values.start_date,
    end_date: values.end_date,
    cover_theme: values.cover_theme,
    cover_emoji: values.cover_emoji,
    currency: values.currency,
    travelers_count: values.travelers_count,
    notes: values.notes || null,
    version: existing.version + 1,
    updated_at: now,
    sync_status: 'pending',
    base_snapshot_json: baseSnapshot,
  };

  const datesChanged =
    existing.start_date !== values.start_date || existing.end_date !== values.end_date;

  await localTravelStore.upsertTrip(updated);
  await localTravelStore.enqueueOutbox({
    id: generateUuid(),
    user_id: userId,
    entity_type: 'trip',
    entity_id: updated.id,
    operation: 'upsert',
    payload_json: JSON.stringify(updated),
    idempotency_key: generateUuid(),
    base_version: existing.sync_status === 'synced' ? existing.version : null,
    created_at: now,
    updated_at: now,
  });

  if (datesChanged) {
    const existingItems = await localTravelStore.listItineraryItems(tripId);
    const plan = planTripDateChange({
      oldStartDate: existing.start_date,
      oldEndDate: existing.end_date,
      newStartDate: values.start_date,
      newEndDate: values.end_date,
      items: existingItems,
      shiftItems: dateOptions?.shiftItems ?? true,
      overflowStrategy: dateOptions?.overflowStrategy ?? 'unschedule',
    });

    if (plan.affectedItems.length > 0) {
      const nextById = new Map(plan.affectedItems.map((entry) => [entry.id, entry.nextDayDate]));
      const updatedItems: LocalItineraryItemRecord[] = [];
      const baseVersionsByItemId = new Map<string, number | null>();

      for (const item of existingItems) {
        if (!nextById.has(item.id)) {
          continue;
        }
        baseVersionsByItemId.set(item.id, item.sync_status === 'synced' ? item.version : null);
        const nextItem: LocalItineraryItemRecord = {
          ...item,
          day_date: nextById.get(item.id) ?? null,
          version: item.version + 1,
          updated_at: now,
          sync_status: 'pending',
          base_snapshot_json:
            item.base_snapshot_json ??
            (item.sync_status === 'synced' ? extractItinerarySnapshotJson(item) : null),
        };
        updatedItems.push(nextItem);
      }

      await localTravelStore.upsertItineraryItemsBatch(updatedItems);
      for (const nextItem of updatedItems) {
        await localTravelStore.enqueueOutbox({
          id: generateUuid(),
          user_id: userId,
          entity_type: 'itinerary_item',
          entity_id: nextItem.id,
          operation: 'upsert',
          payload_json: JSON.stringify(nextItem),
          idempotency_key: generateUuid(),
          base_version: baseVersionsByItemId.get(nextItem.id) ?? null,
          created_at: now,
          updated_at: now,
        });
      }
    }
  }

  scheduleTravelSync(userId, 500);
  return updated;
}

export async function updateTripDatesOfflineFirst(
  userId: string,
  tripId: string,
  rawValues: TravelDatesUpdateValues
): Promise<{ trip: LocalTripRecord; affectedCount: number }> {
  const existing = await localTravelStore.getTrip(userId, tripId);
  if (!existing || existing.deleted_at) {
    throw new Error('Trip not found.');
  }

  const values = travelDatesUpdateSchema.parse(rawValues);
  const now = new Date().toISOString();
  const existingItems = await localTravelStore.listItineraryItems(tripId);

  const plan = planTripDateChange({
    oldStartDate: existing.start_date,
    oldEndDate: existing.end_date,
    newStartDate: values.start_date,
    newEndDate: values.end_date,
    items: existingItems,
    shiftItems: values.shift_items,
    overflowStrategy: values.overflow_strategy,
  });

  const baseSnapshot =
    existing.base_snapshot_json ??
    (existing.sync_status === 'synced' ? extractTripSnapshotJson(existing) : null);

  const updatedTrip: LocalTripRecord = {
    ...existing,
    start_date: values.start_date,
    end_date: values.end_date,
    version: existing.version + 1,
    updated_at: now,
    sync_status: 'pending',
    base_snapshot_json: baseSnapshot,
  };

  await localTravelStore.upsertTrip(updatedTrip);

  const updatedItems: LocalItineraryItemRecord[] = [];
  const itemBaseVersions = new Map<string, number | null>();
  if (plan.affectedItems.length > 0) {
    const nextById = new Map(plan.affectedItems.map((entry) => [entry.id, entry.nextDayDate]));
    for (const item of existingItems) {
      if (!nextById.has(item.id)) {
        continue;
      }
      itemBaseVersions.set(item.id, item.sync_status === 'synced' ? item.version : null);
      updatedItems.push({
        ...item,
        day_date: nextById.get(item.id) ?? null,
        version: item.version + 1,
        updated_at: now,
        sync_status: 'pending',
        base_snapshot_json:
          item.base_snapshot_json ??
          (item.sync_status === 'synced' ? extractItinerarySnapshotJson(item) : null),
      });
    }
    await localTravelStore.upsertItineraryItemsBatch(updatedItems);
  }

  // Use atomic server RPC when the trip already exists remotely; otherwise enqueue full upserts
  if (existing.sync_status === 'synced') {
    await localTravelStore.enqueueOutbox({
      id: generateUuid(),
      user_id: userId,
      entity_type: 'trip',
      entity_id: updatedTrip.id,
      operation: 'shift_dates',
      payload_json: JSON.stringify({
        tripId: updatedTrip.id,
        startDate: values.start_date,
        endDate: values.end_date,
        shiftItems: values.shift_items,
        overflowStrategy: values.overflow_strategy,
      }),
      idempotency_key: generateUuid(),
      base_version: existing.version,
      created_at: now,
      updated_at: now,
    });
  } else {
    await localTravelStore.enqueueOutbox({
      id: generateUuid(),
      user_id: userId,
      entity_type: 'trip',
      entity_id: updatedTrip.id,
      operation: 'upsert',
      payload_json: JSON.stringify(updatedTrip),
      idempotency_key: generateUuid(),
      base_version: null,
      created_at: now,
      updated_at: now,
    });
    for (const nextItem of updatedItems) {
      await localTravelStore.enqueueOutbox({
        id: generateUuid(),
        user_id: userId,
        entity_type: 'itinerary_item',
        entity_id: nextItem.id,
        operation: 'upsert',
        payload_json: JSON.stringify(nextItem),
        idempotency_key: generateUuid(),
        base_version: itemBaseVersions.get(nextItem.id) ?? null,
        created_at: now,
        updated_at: now,
      });
    }
  }

  scheduleTravelSync(userId, 500);
  return { trip: updatedTrip, affectedCount: updatedItems.length };
}

export async function deleteTripOfflineFirst(userId: string, tripId: string): Promise<void> {
  const existing = await localTravelStore.getTrip(userId, tripId);
  if (!existing) {
    return;
  }

  const now = new Date().toISOString();
  const tombstone: LocalTripRecord = {
    ...existing,
    deleted_at: now,
    version: existing.version + 1,
    updated_at: now,
    sync_status: 'pending',
    base_snapshot_json:
      existing.base_snapshot_json ??
      (existing.sync_status === 'synced' ? extractTripSnapshotJson(existing) : null),
  };

  await localTravelStore.upsertTrip(tombstone);
  await localTravelStore.resolveOpenConflictsForEntity(
    userId,
    'trip',
    tombstone.id,
    'keep_local',
    now
  );
  await localTravelStore.enqueueOutbox({
    id: generateUuid(),
    user_id: userId,
    entity_type: 'trip',
    entity_id: tombstone.id,
    operation: 'delete',
    payload_json: JSON.stringify(tombstone),
    idempotency_key: generateUuid(),
    base_version: existing.sync_status === 'synced' ? existing.version : null,
    created_at: now,
    updated_at: now,
  });

  scheduleTravelSync(userId, 500);
}
