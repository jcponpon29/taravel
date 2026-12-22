import { column, Schema, Table } from '@powersync/common';

export const POWERSYNC_TABLE_NAMES = ['trips', 'trip_members', 'itinerary_items'] as const;
export type PowerSyncTableName = (typeof POWERSYNC_TABLE_NAMES)[number];

/**
 * Official PowerSync local SQLite schema mirroring Supabase `public.trips`,
 * `public.trip_members`, and `public.itinerary_items`.
 *
 * `trackPrevious: { onlyWhenChanged: true }` captures pre-edit column values in the
 * PowerSync upload queue so our Supabase connector can detect and 3-way merge
 * concurrent offline edits deterministically.
 */
const tripsTable = new Table(
  {
    owner_id: column.text,
    title: column.text,
    destination: column.text,
    destination_region: column.text,
    destination_country: column.text,
    start_date: column.text,
    end_date: column.text,
    cover_theme: column.text,
    cover_emoji: column.text,
    currency: column.text,
    travelers_count: column.integer,
    notes: column.text,
    version: column.integer,
    deleted_at: column.text,
    created_at: column.text,
    updated_at: column.text,
  },
  {
    indexes: {
      owner_start: ['owner_id', 'start_date'],
      updated: ['updated_at'],
    },
    trackPrevious: { onlyWhenChanged: true },
  }
);

const tripMembersTable = new Table(
  {
    trip_id: column.text,
    user_id: column.text,
    role: column.text,
    joined_at: column.text,
  },
  {
    indexes: {
      user_trip: ['user_id', 'trip_id'],
      trip: ['trip_id'],
    },
  }
);

const itineraryItemsTable = new Table(
  {
    trip_id: column.text,
    created_by: column.text,
    day_date: column.text,
    start_time: column.text,
    title: column.text,
    category: column.text,
    location_name: column.text,
    notes: column.text,
    estimated_cost: column.real,
    booking_ref: column.text,
    is_completed: column.integer,
    sort_order: column.integer,
    version: column.integer,
    deleted_at: column.text,
    created_at: column.text,
    updated_at: column.text,
  },
  {
    indexes: {
      trip_day_order: ['trip_id', 'day_date', 'sort_order'],
      updated: ['updated_at'],
    },
    trackPrevious: { onlyWhenChanged: true },
  }
);

export const TaravelPowerSyncSchema = new Schema({
  trips: tripsTable,
  trip_members: tripMembersTable,
  itinerary_items: itineraryItemsTable,
});

export type PowerSyncDatabaseSchema = (typeof TaravelPowerSyncSchema)['types'];
export type PowerSyncTripRow = PowerSyncDatabaseSchema['trips'];
export type PowerSyncTripMemberRow = PowerSyncDatabaseSchema['trip_members'];
export type PowerSyncItineraryRow = PowerSyncDatabaseSchema['itinerary_items'];
