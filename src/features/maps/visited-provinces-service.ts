import { z } from 'zod';

import {
  localTravelStore,
  type LocalVisitedProvinceRecord,
} from '@/database/local-store';
import { scheduleTravelSync } from '@/database/sync-engine';
import { generateUuid } from '@/database/uuid';
import {
  detectProvincesFromTrips,
  getProvinceByCode,
} from '@/features/maps/provinces-data';
import type { Trip, VisitedProvinceStatus } from '@/types/database';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const visitedProvinceInputSchema = z.object({
  provinceCode: z
    .string()
    .trim()
    .min(2, 'Province code is required.')
    .max(24)
    .transform((v) => v.toUpperCase()),
  status: z.enum(['visited', 'wishlist']),
  visitCount: z.number().int().min(0).max(999).default(1),
  rating: z.number().int().min(1).max(5).nullable().optional().default(null),
  firstVisitedAt: z
    .string()
    .trim()
    .nullable()
    .optional()
    .refine((v) => !v || ISO_DATE_RE.test(v), { message: 'Use YYYY-MM-DD date format.' })
    .transform((v) => (v && v.length > 0 ? v : null)),
  notes: z
    .string()
    .trim()
    .max(1000, 'Notes must be 1,000 characters or fewer.')
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

export type VisitedProvinceFormInput = z.input<typeof visitedProvinceInputSchema>;

export async function listVisitedProvincesLocal(
  userId: string
): Promise<LocalVisitedProvinceRecord[]> {
  return localTravelStore.listVisitedProvinces(userId);
}

/**
 * Creates or updates a visited/wishlist province stamp offline-first in SQLite
 * and enqueues a coalesced outbox mutation for background synchronization.
 */
export async function upsertVisitedProvinceOfflineFirst(
  userId: string,
  rawInput: VisitedProvinceFormInput
): Promise<LocalVisitedProvinceRecord> {
  const input = visitedProvinceInputSchema.parse(rawInput);
  const catalogProvince = getProvinceByCode(input.provinceCode);
  if (!catalogProvince) {
    throw new Error(`Unknown province code: ${input.provinceCode}`);
  }

  const existing = await localTravelStore.getVisitedProvinceByCode(userId, catalogProvince.code);
  const now = new Date().toISOString();
  const todayIso = now.slice(0, 10);

  const normalizedVisitCount =
    input.status === 'wishlist' ? 0 : Math.max(1, input.visitCount || 1);

  const record: LocalVisitedProvinceRecord = {
    id: existing?.id ?? generateUuid(),
    user_id: userId,
    province_code: catalogProvince.code,
    country_code: 'PH',
    province_name: catalogProvince.name,
    island_group: catalogProvince.islandGroup,
    status: input.status,
    first_visited_at:
      input.status === 'visited'
        ? input.firstVisitedAt ?? existing?.first_visited_at ?? todayIso
        : null,
    last_visited_at: input.status === 'visited' ? todayIso : null,
    visit_count: normalizedVisitCount,
    rating: input.rating ?? null,
    notes: input.notes ?? null,
    version: existing ? existing.version + 1 : 1,
    deleted_at: null,
    created_at: existing?.created_at ?? now,
    updated_at: now,
    sync_status: 'pending',
  };

  await localTravelStore.upsertVisitedProvince(record);
  await localTravelStore.enqueueOutbox({
    id: generateUuid(),
    user_id: userId,
    entity_type: 'visited_province',
    entity_id: record.id,
    operation: 'upsert',
    payload_json: JSON.stringify(record),
    idempotency_key: generateUuid(),
    base_version: existing?.version ?? null,
    created_at: now,
    updated_at: now,
  });

  scheduleTravelSync(userId, 800);
  return record;
}

/**
 * Soft-removes a visited/wishlist stamp so the tombstone syncs cleanly across devices.
 */
export async function removeVisitedProvinceOfflineFirst(
  userId: string,
  provinceCode: string
): Promise<void> {
  const existing = await localTravelStore.getVisitedProvinceByCode(userId, provinceCode);
  if (!existing || existing.deleted_at) {
    return;
  }

  const now = new Date().toISOString();
  const deletedRecord: LocalVisitedProvinceRecord = {
    ...existing,
    version: existing.version + 1,
    deleted_at: now,
    updated_at: now,
    sync_status: 'pending',
  };

  await localTravelStore.upsertVisitedProvince(deletedRecord);
  await localTravelStore.enqueueOutbox({
    id: generateUuid(),
    user_id: userId,
    entity_type: 'visited_province',
    entity_id: deletedRecord.id,
    operation: 'delete',
    payload_json: JSON.stringify(deletedRecord),
    idempotency_key: generateUuid(),
    base_version: existing.version,
    created_at: now,
    updated_at: now,
  });

  scheduleTravelSync(userId, 800);
}

/**
 * Scans the user's trips and automatically stamps matching Philippine provinces:
 * - Past/ongoing trips → `visited`
 * - Future trips → `wishlist` (unless already `visited`)
 */
export async function syncVisitedProvincesFromTrips(
  userId: string,
  trips: readonly Trip[],
  todayIso: string = new Date().toISOString().slice(0, 10)
): Promise<{ addedCount: number; updatedCount: number }> {
  const matches = detectProvincesFromTrips(trips);
  let addedCount = 0;
  let updatedCount = 0;

  for (const match of matches) {
    const existing = await localTravelStore.getVisitedProvinceByCode(userId, match.province.code);
    const hasCompletedOrStartedTrip = match.latestTripDate <= todayIso;
    const targetStatus: VisitedProvinceStatus = hasCompletedOrStartedTrip
      ? 'visited'
      : 'wishlist';

    if (existing && !existing.deleted_at) {
      // Never downgrade an already visited province to wishlist
      if (existing.status === 'visited') {
        if (match.tripIds.length > existing.visit_count) {
          await upsertVisitedProvinceOfflineFirst(userId, {
            provinceCode: match.province.code,
            status: 'visited',
            visitCount: match.tripIds.length,
            rating: existing.rating,
            firstVisitedAt: existing.first_visited_at ?? match.latestTripDate,
            notes: existing.notes,
          });
          updatedCount += 1;
        }
        continue;
      }

      if (targetStatus === 'visited') {
        await upsertVisitedProvinceOfflineFirst(userId, {
          provinceCode: match.province.code,
          status: 'visited',
          visitCount: Math.max(1, match.tripIds.length),
          rating: existing.rating,
          firstVisitedAt: match.latestTripDate,
          notes: existing.notes,
        });
        updatedCount += 1;
      }
      continue;
    }

    await upsertVisitedProvinceOfflineFirst(userId, {
      provinceCode: match.province.code,
      status: targetStatus,
      visitCount: targetStatus === 'visited' ? Math.max(1, match.tripIds.length) : 0,
      firstVisitedAt: targetStatus === 'visited' ? match.latestTripDate : null,
      notes: null,
    });
    addedCount += 1;
  }

  return { addedCount, updatedCount };
}
