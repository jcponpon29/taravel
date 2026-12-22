import type { ItineraryItem, Trip } from '@/types/database';

export type ConflictEntityType = 'trip' | 'itinerary_item';
export type ConflictResolutionStrategy = 'keep_local' | 'keep_server' | 'custom_merge';
export type ConflictFieldChoice = 'local' | 'server';
export type ConflictRecordStatus = 'open' | 'resolved';

export interface ConflictFieldDiff {
  field: string;
  label: string;
  baseValue: unknown;
  localValue: unknown;
  serverValue: unknown;
  localDisplay: string;
  serverDisplay: string;
}

export interface SyncConflictRecord {
  id: string;
  user_id: string;
  entity_type: ConflictEntityType;
  entity_id: string;
  trip_id: string;
  entity_title: string;
  base_json: string | null;
  local_json: string;
  server_json: string;
  conflicting_fields_json: string;
  status: ConflictRecordStatus;
  resolution_strategy: ConflictResolutionStrategy | null;
  detected_at: string;
  resolved_at: string | null;
}

export interface ThreeWayMergeResult<T> {
  merged: T;
  conflicts: ConflictFieldDiff[];
  autoMergedFields: string[];
  hasConflict: boolean;
}

interface FieldSpec<T> {
  key: keyof T & string;
  label: string;
  format?: (value: unknown) => string;
}

function normalizeComparable(value: unknown): unknown {
  if (value === undefined || value === '') {
    return null;
  }
  if (typeof value === 'number' && Number.isNaN(value)) {
    return null;
  }
  return value;
}

export function valuesAreEqual(a: unknown, b: unknown): boolean {
  const normA = normalizeComparable(a);
  const normB = normalizeComparable(b);
  if (normA === normB) {
    return true;
  }
  if (typeof normA === 'number' && typeof normB === 'number') {
    return Math.abs(normA - normB) < 0.0001;
  }
  return false;
}

function formatDefaultValue(value: unknown): string {
  const normalized = normalizeComparable(value);
  if (normalized === null) {
    return 'Empty';
  }
  if (typeof normalized === 'boolean') {
    return normalized ? 'Completed' : 'Not completed';
  }
  return String(normalized);
}

function formatDeletedAt(value: unknown): string {
  return normalizeComparable(value) ? 'Deleted' : 'Active';
}

function formatTravelers(value: unknown): string {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) {
    return '1 traveler';
  }
  return `${n} ${n === 1 ? 'traveler' : 'travelers'}`;
}

function formatCost(value: unknown): string {
  const normalized = normalizeComparable(value);
  if (normalized === null) {
    return 'No budget set';
  }
  const num = Number(normalized);
  if (!Number.isFinite(num)) {
    return String(normalized);
  }
  return num.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function formatDayDate(value: unknown): string {
  const normalized = normalizeComparable(value);
  return normalized ? String(normalized) : 'Unscheduled idea';
}

function formatStartTime(value: unknown): string {
  const normalized = normalizeComparable(value);
  return normalized ? String(normalized) : 'Anytime';
}

export const TRIP_MERGE_FIELDS: readonly FieldSpec<Trip>[] = [
  { key: 'title', label: 'Trip title' },
  { key: 'destination', label: 'Destination' },
  { key: 'destination_region', label: 'Region' },
  { key: 'destination_country', label: 'Country' },
  { key: 'start_date', label: 'Start date' },
  { key: 'end_date', label: 'End date' },
  { key: 'cover_theme', label: 'Board color' },
  { key: 'cover_emoji', label: 'Cover icon' },
  { key: 'currency', label: 'Currency' },
  { key: 'travelers_count', label: 'Travelers', format: formatTravelers },
  { key: 'notes', label: 'Trip notes' },
  { key: 'deleted_at', label: 'Trip status', format: formatDeletedAt },
] as const;

export const ITINERARY_MERGE_FIELDS: readonly FieldSpec<ItineraryItem>[] = [
  { key: 'title', label: 'Stop title' },
  { key: 'day_date', label: 'Scheduled day', format: formatDayDate },
  { key: 'start_time', label: 'Start time', format: formatStartTime },
  { key: 'category', label: 'Category' },
  { key: 'location_name', label: 'Location' },
  { key: 'notes', label: 'Notes' },
  { key: 'estimated_cost', label: 'Estimated cost', format: formatCost },
  { key: 'booking_ref', label: 'Booking ref' },
  { key: 'is_completed', label: 'Checklist status' },
  { key: 'sort_order', label: 'Day order' },
  { key: 'deleted_at', label: 'Stop status', format: formatDeletedAt },
] as const;

/**
 * Performs a deterministic 3-way merge across tracked fields:
 * - Only local changed from base -> keep local edit (auto-merged)
 * - Only server changed from base -> keep server edit (auto-merged)
 * - Both changed to the exact same value -> converged (no conflict)
 * - Both changed to different values (or base is missing and values differ) -> true field conflict
 */
function runThreeWayMerge<T extends { version: number; updated_at: string }>(
  fields: readonly FieldSpec<T>[],
  base: Partial<T> | null,
  local: T,
  server: T
): ThreeWayMergeResult<T> {
  const merged: Record<string, unknown> = { ...server };
  const conflicts: ConflictFieldDiff[] = [];
  const autoMergedFields: string[] = [];

  for (const spec of fields) {
    const field = spec.key;
    const localVal = local[field];
    const serverVal = server[field];
    const format = spec.format ?? formatDefaultValue;

    if (valuesAreEqual(localVal, serverVal)) {
      merged[field] = serverVal;
      continue;
    }

    if (base && Object.prototype.hasOwnProperty.call(base, field)) {
      const baseVal = base[field];
      const localChanged = !valuesAreEqual(localVal, baseVal);
      const serverChanged = !valuesAreEqual(serverVal, baseVal);

      if (localChanged && !serverChanged) {
        merged[field] = localVal;
        autoMergedFields.push(field);
        continue;
      }

      if (!localChanged && serverChanged) {
        merged[field] = serverVal;
        autoMergedFields.push(field);
        continue;
      }
    }

    // Both modified the same field to different values (or no base ancestor exists)
    conflicts.push({
      field,
      label: spec.label,
      baseValue: base ? (base[field] ?? null) : null,
      localValue: localVal ?? null,
      serverValue: serverVal ?? null,
      localDisplay: format(localVal),
      serverDisplay: format(serverVal),
    });

    // Preserve local value in the working draft until the user explicitly chooses
    merged[field] = localVal;
  }

  return {
    merged: merged as T,
    conflicts,
    autoMergedFields,
    hasConflict: conflicts.length > 0,
  };
}

export function threeWayMergeTrip(
  base: Partial<Trip> | null,
  local: Trip,
  server: Trip
): ThreeWayMergeResult<Trip> {
  const result = runThreeWayMerge(TRIP_MERGE_FIELDS, base, local, server);

  // Guard date invariant after non-overlapping merge (start_date must never exceed end_date)
  if (result.merged.start_date > result.merged.end_date) {
    const hasDateConflict = result.conflicts.some(
      (diff) => diff.field === 'start_date' || diff.field === 'end_date'
    );
    if (!hasDateConflict) {
      result.conflicts.push({
        field: 'end_date',
        label: 'End date',
        baseValue: base?.end_date ?? null,
        localValue: local.end_date,
        serverValue: server.end_date,
        localDisplay: local.end_date,
        serverDisplay: server.end_date,
      });
      result.hasConflict = true;
    }
  }

  return result;
}

export function threeWayMergeItineraryItem(
  base: Partial<ItineraryItem> | null,
  local: ItineraryItem,
  server: ItineraryItem
): ThreeWayMergeResult<ItineraryItem> {
  return runThreeWayMerge(ITINERARY_MERGE_FIELDS, base, local, server);
}

/**
 * Applies a user's explicit conflict resolution strategy to produce the next canonical record
 * aligned on top of `server.version` so the subsequent sync push succeeds cleanly.
 */
export function applyTripConflictResolution(params: {
  local: Trip;
  server: Trip;
  strategy: ConflictResolutionStrategy;
  fieldChoices?: Record<string, ConflictFieldChoice>;
  nowIso?: string;
}): Trip {
  const { local, server, strategy, fieldChoices, nowIso = new Date().toISOString() } = params;

  if (strategy === 'keep_server') {
    return { ...server };
  }

  if (strategy === 'keep_local') {
    return {
      ...local,
      version: server.version,
      updated_at: nowIso,
    };
  }

  // Custom field-by-field merge: start from server and apply user-picked local fields
  const merged: Record<string, unknown> = { ...server };
  for (const spec of TRIP_MERGE_FIELDS) {
    const choice = fieldChoices?.[spec.key];
    if (choice === 'local') {
      merged[spec.key] = local[spec.key];
    } else if (choice === 'server') {
      merged[spec.key] = server[spec.key];
    }
  }

  // Guarantee valid date order if user picked mismatched start/end dates
  const candidate = merged as unknown as Trip;
  if (candidate.start_date > candidate.end_date) {
    candidate.end_date = candidate.start_date;
  }

  return {
    ...candidate,
    version: server.version,
    updated_at: nowIso,
  };
}

export function applyItineraryConflictResolution(params: {
  local: ItineraryItem;
  server: ItineraryItem;
  strategy: ConflictResolutionStrategy;
  fieldChoices?: Record<string, ConflictFieldChoice>;
  nowIso?: string;
}): ItineraryItem {
  const { local, server, strategy, fieldChoices, nowIso = new Date().toISOString() } = params;

  if (strategy === 'keep_server') {
    return { ...server };
  }

  if (strategy === 'keep_local') {
    return {
      ...local,
      version: server.version,
      updated_at: nowIso,
    };
  }

  const merged: Record<string, unknown> = { ...server };
  for (const spec of ITINERARY_MERGE_FIELDS) {
    const choice = fieldChoices?.[spec.key];
    if (choice === 'local') {
      merged[spec.key] = local[spec.key];
    } else if (choice === 'server') {
      merged[spec.key] = server[spec.key];
    }
  }

  return {
    ...(merged as unknown as ItineraryItem),
    version: server.version,
    updated_at: nowIso,
  };
}

export function parseConflictFieldDiffs(conflictingFieldsJson: string): ConflictFieldDiff[] {
  try {
    const parsed = JSON.parse(conflictingFieldsJson) as unknown;
    return Array.isArray(parsed) ? (parsed as ConflictFieldDiff[]) : [];
  } catch {
    return [];
  }
}

export function extractTripSnapshotJson(trip: Trip): string {
  const snapshot: Partial<Trip> = {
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
    version: trip.version,
  };
  return JSON.stringify(snapshot);
}

export function extractItinerarySnapshotJson(item: ItineraryItem): string {
  const snapshot: Partial<ItineraryItem> = {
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
    version: item.version,
  };
  return JSON.stringify(snapshot);
}

export function parseSnapshotJson<T>(snapshotJson: string | null | undefined): Partial<T> | null {
  if (!snapshotJson) {
    return null;
  }
  try {
    const parsed = JSON.parse(snapshotJson) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Partial<T>;
    }
    return null;
  } catch {
    return null;
  }
}
