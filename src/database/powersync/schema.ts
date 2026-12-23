import { column, Schema, Table } from '@powersync/common';

export const POWERSYNC_TABLE_NAMES = [
  'trips',
  'trip_members',
  'itinerary_items',
  'visited_provinces',
  'trip_budgets',
  'trip_participants',
  'trip_expenses',
  'expense_settlements',
] as const;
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
    latitude: column.real,
    longitude: column.real,
    google_place_id: column.text,
    province_code: column.text,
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
    latitude: column.real,
    longitude: column.real,
    google_place_id: column.text,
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

const visitedProvincesTable = new Table(
  {
    user_id: column.text,
    province_code: column.text,
    country_code: column.text,
    province_name: column.text,
    island_group: column.text,
    status: column.text,
    first_visited_at: column.text,
    last_visited_at: column.text,
    visit_count: column.integer,
    rating: column.integer,
    notes: column.text,
    version: column.integer,
    deleted_at: column.text,
    created_at: column.text,
    updated_at: column.text,
  },
  {
    indexes: {
      user_code: ['user_id', 'province_code'],
      user_status: ['user_id', 'status'],
    },
  }
);

const tripBudgetsTable = new Table(
  {
    trip_id: column.text,
    category: column.text,
    limit_cents: column.integer,
    currency: column.text,
    alert_threshold_pct: column.integer,
    version: column.integer,
    deleted_at: column.text,
    created_at: column.text,
    updated_at: column.text,
  },
  {
    indexes: {
      trip_category: ['trip_id', 'category'],
    },
  }
);

const tripParticipantsTable = new Table(
  {
    trip_id: column.text,
    user_id: column.text,
    display_name: column.text,
    avatar_emoji: column.text,
    avatar_color: column.text,
    is_trip_owner: column.integer,
    version: column.integer,
    deleted_at: column.text,
    created_at: column.text,
    updated_at: column.text,
  },
  {
    indexes: {
      trip: ['trip_id'],
    },
  }
);

const tripExpensesTable = new Table(
  {
    trip_id: column.text,
    created_by: column.text,
    itinerary_item_id: column.text,
    title: column.text,
    category: column.text,
    amount_cents: column.integer,
    currency: column.text,
    exchange_rate: column.real,
    converted_amount_cents: column.integer,
    expense_date: column.text,
    paid_by_participant_id: column.text,
    split_type: column.text,
    splits_json: column.text,
    payment_method: column.text,
    notes: column.text,
    version: column.integer,
    deleted_at: column.text,
    created_at: column.text,
    updated_at: column.text,
  },
  {
    indexes: {
      trip_date: ['trip_id', 'expense_date'],
      trip_category: ['trip_id', 'category'],
    },
  }
);

const expenseSettlementsTable = new Table(
  {
    trip_id: column.text,
    created_by: column.text,
    from_participant_id: column.text,
    to_participant_id: column.text,
    amount_cents: column.integer,
    currency: column.text,
    settlement_date: column.text,
    payment_method: column.text,
    notes: column.text,
    version: column.integer,
    deleted_at: column.text,
    created_at: column.text,
    updated_at: column.text,
  },
  {
    indexes: {
      trip_date: ['trip_id', 'settlement_date'],
    },
  }
);

export const TaravelPowerSyncSchema = new Schema({
  trips: tripsTable,
  trip_members: tripMembersTable,
  itinerary_items: itineraryItemsTable,
  visited_provinces: visitedProvincesTable,
  trip_budgets: tripBudgetsTable,
  trip_participants: tripParticipantsTable,
  trip_expenses: tripExpensesTable,
  expense_settlements: expenseSettlementsTable,
});

export type PowerSyncDatabaseSchema = (typeof TaravelPowerSyncSchema)['types'];
export type PowerSyncTripRow = PowerSyncDatabaseSchema['trips'];
export type PowerSyncTripMemberRow = PowerSyncDatabaseSchema['trip_members'];
export type PowerSyncItineraryRow = PowerSyncDatabaseSchema['itinerary_items'];
export type PowerSyncVisitedProvinceRow = PowerSyncDatabaseSchema['visited_provinces'];
export type PowerSyncTripBudgetRow = PowerSyncDatabaseSchema['trip_budgets'];
export type PowerSyncTripParticipantRow = PowerSyncDatabaseSchema['trip_participants'];
export type PowerSyncTripExpenseRow = PowerSyncDatabaseSchema['trip_expenses'];
export type PowerSyncExpenseSettlementRow = PowerSyncDatabaseSchema['expense_settlements'];
