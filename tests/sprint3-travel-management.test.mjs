import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import {
  chunkArray,
  coalesceOutboxMutation,
  computeDeltaCursor,
  computeSyncBackoffMs,
  isRetryableSyncError,
  resolveRecordConflict,
} from '../src/database/sync-utils.ts';
import {
  computeItineraryStats,
  computeNextSortOrder,
  computeReorderedItems,
  computeTimeSortedOrder,
  formatCurrencyAmount,
  formatStopTime,
  groupItineraryByDays,
  SORT_ORDER_STEP,
} from '../src/features/itinerary/itinerary-utils.ts';
import { itineraryItemFormSchema } from '../src/features/itinerary/schemas.ts';
import {
  addDaysToIsoDate,
  buildCalendarMonthGrid,
  diffIsoDays,
  enumerateTripDays,
  formatTravelDateRange,
  getTripTimingSummary,
  isValidIsoDate,
  planTripDateChange,
  suggestDefaultTripDates,
} from '../src/features/trips/date-utils.ts';
import { travelDatesUpdateSchema, tripFormSchema } from '../src/features/trips/schemas.ts';

function makeStop(overrides) {
  return {
    id: 'stop-1',
    trip_id: 'trip-1',
    created_by: 'user-1',
    day_date: '2026-12-22',
    start_time: '09:00',
    title: 'Sample stop',
    category: 'activity',
    location_name: null,
    notes: null,
    estimated_cost: null,
    booking_ref: null,
    is_completed: false,
    sort_order: 1000,
    version: 1,
    deleted_at: null,
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('travel date utilities (timezone-safe ISO calendar math)', () => {
  it('validates leap years and rejects impossible calendar dates', () => {
    assert.equal(isValidIsoDate('2028-02-29'), true);
    assert.equal(isValidIsoDate('2026-02-29'), false);
    assert.equal(isValidIsoDate('2026-13-01'), false);
    assert.equal(isValidIsoDate('2026-04-31'), false);
    assert.equal(isValidIsoDate('not-a-date'), false);
  });

  it('adds days cleanly across month and year boundaries without UTC drift', () => {
    assert.equal(addDaysToIsoDate('2026-12-29', 5), '2027-01-03');
    assert.equal(addDaysToIsoDate('2028-02-28', 1), '2028-02-29');
    assert.equal(diffIsoDays('2026-12-22', '2026-12-27'), 5);
  });

  it('enumerates trip days with accurate day numbers, month labels, and weekdays', () => {
    const days = enumerateTripDays('2026-12-22', '2026-12-24');
    assert.equal(days.length, 3);
    assert.equal(days[0].dayNumber, 1);
    assert.equal(days[0].monthUpper, 'DEC');
    assert.equal(days[0].dayOfMonth, 22);
    assert.equal(days[0].weekdayShort, 'Tue');
    assert.equal(days[2].isoDate, '2026-12-24');
    assert.equal(days[2].dayNumber, 3);
  });

  it('formats travel date ranges cleanly for single day, same month, cross month, and cross year', () => {
    assert.equal(formatTravelDateRange('2026-12-22', '2026-12-22', 2026), 'Dec 22');
    assert.equal(formatTravelDateRange('2026-12-22', '2026-12-27', 2026), 'Dec 22 – 27');
    assert.equal(formatTravelDateRange('2026-12-29', '2027-01-03', 2026), 'Dec 29, 2026 – Jan 3, 2027');
    assert.equal(formatTravelDateRange('2027-03-28', '2027-04-03', 2026), 'Mar 28 – Apr 3, 2027');
  });

  it('computes upcoming, ongoing, and past timing summaries for Mayi sticky cards', () => {
    const upcoming = getTripTimingSummary('2026-12-29', '2027-01-02', '2026-12-21');
    assert.equal(upcoming.status, 'upcoming');
    assert.equal(upcoming.countdownNumber, '8');
    assert.equal(upcoming.countdownCaption, 'days to go');
    assert.equal(upcoming.daysCount, 5);
    assert.equal(upcoming.nightsCount, 4);

    const ongoing = getTripTimingSummary('2026-12-20', '2026-12-25', '2026-12-21');
    assert.equal(ongoing.status, 'ongoing');
    assert.equal(ongoing.currentDayNumber, 2);
    assert.equal(ongoing.countdownNumber, 'D2');
    assert.equal(ongoing.badgeLabel, 'Day 2 of 6');

    const past = getTripTimingSummary('2026-12-10', '2026-12-15', '2026-12-21');
    assert.equal(past.status, 'past');
    assert.equal(past.countdownNumber, '✓');
    assert.equal(past.badgeLabel, 'Completed');
  });

  it('builds a 42-cell Sunday-through-Saturday calendar grid for any month', () => {
    const grid = buildCalendarMonthGrid(2026, 11); // December 2026
    assert.equal(grid.length, 42);
    const inMonthDays = grid.filter((c) => c.inCurrentMonth);
    assert.equal(inMonthDays.length, 31);
    assert.equal(inMonthDays[0].isoDate, '2026-12-01');
    assert.equal(inMonthDays[30].isoDate, '2026-12-31');
  });

  it('suggests valid default travel dates', () => {
    const { startDate, endDate } = suggestDefaultTripDates('2026-12-21', 5, 14);
    assert.equal(startDate, '2027-01-04');
    assert.equal(endDate, '2027-01-08');
  });
});

describe('smart travel date shifting & overflow handling', () => {
  const sampleItems = [
    { id: 's1', day_date: '2026-12-22' },
    { id: 's2', day_date: '2026-12-24' },
    { id: 's3', day_date: '2026-12-26' },
    { id: 's4', day_date: null },
  ];

  it('shifts all scheduled stops by +N days when trip moves forward', () => {
    const plan = planTripDateChange({
      oldStartDate: '2026-12-22',
      oldEndDate: '2026-12-26',
      newStartDate: '2027-01-01',
      newEndDate: '2027-01-05',
      items: sampleItems,
      shiftItems: true,
      overflowStrategy: 'unschedule',
    });

    assert.equal(plan.hasDateChange, true);
    assert.equal(plan.dayDelta, 10);
    assert.equal(plan.overflowCount, 0);
    assert.equal(plan.shiftedCount, 3);
    assert.deepEqual(
      plan.affectedItems.map((i) => [i.id, i.nextDayDate]),
      [
        ['s1', '2027-01-01'],
        ['s2', '2027-01-03'],
        ['s3', '2027-01-05'],
      ]
    );
  });

  it('moves overflow stops to unscheduled when trip is shortened with unschedule strategy', () => {
    const plan = planTripDateChange({
      oldStartDate: '2026-12-22',
      oldEndDate: '2026-12-26',
      newStartDate: '2026-12-22',
      newEndDate: '2026-12-24',
      items: sampleItems,
      shiftItems: false,
      overflowStrategy: 'unschedule',
    });

    assert.equal(plan.overflowCount, 1);
    assert.deepEqual(plan.affectedItems, [
      {
        id: 's3',
        previousDayDate: '2026-12-26',
        nextDayDate: null,
        isOverflow: true,
      },
    ]);
  });

  it('clamps overflow stops onto the nearest valid day when clamp strategy is chosen', () => {
    const plan = planTripDateChange({
      oldStartDate: '2026-12-22',
      oldEndDate: '2026-12-26',
      newStartDate: '2026-12-22',
      newEndDate: '2026-12-24',
      items: sampleItems,
      shiftItems: false,
      overflowStrategy: 'clamp',
    });

    assert.equal(plan.overflowCount, 1);
    assert.deepEqual(plan.affectedItems, [
      {
        id: 's3',
        previousDayDate: '2026-12-26',
        nextDayDate: '2026-12-24',
        isOverflow: true,
      },
    ]);
  });
});

describe('trip & itinerary Zod validation schemas', () => {
  it('accepts valid trip input and rejects inverted or overly long date ranges', () => {
    const valid = tripFormSchema.safeParse({
      title: 'Siargao surf week',
      destination: 'Siargao',
      destination_region: 'Surigao del Norte',
      destination_country: 'Philippines',
      start_date: '2026-12-22',
      end_date: '2026-12-27',
      cover_theme: 'lagoon',
      cover_emoji: '🌊',
      currency: 'php',
      travelers_count: 3,
      notes: 'Bring reef-safe sunscreen',
    });
    assert.equal(valid.success, true);
    if (valid.success) {
      assert.equal(valid.data.currency, 'PHP');
    }

    const inverted = tripFormSchema.safeParse({
      title: 'Invalid dates',
      destination: 'Tokyo',
      destination_region: '',
      destination_country: '',
      start_date: '2026-12-27',
      end_date: '2026-12-22',
      cover_theme: 'sky',
      cover_emoji: '✈️',
      currency: 'PHP',
      travelers_count: 1,
      notes: '',
    });
    assert.equal(inverted.success, false);

    const tooLong = travelDatesUpdateSchema.safeParse({
      start_date: '2026-01-01',
      end_date: '2027-06-01',
    });
    assert.equal(tooLong.success, false);
  });

  it('validates itinerary items including comma-formatted costs and rejects bad times or negative amounts', () => {
    const valid = itineraryItemFormSchema.safeParse({
      title: 'Sunset at Cloud 9',
      category: 'sightseeing',
      day_date: '2026-12-22',
      start_time: '17:30',
      location_name: 'Cloud 9 Boardwalk',
      estimated_cost: '1,250.50',
      booking_ref: 'SURF-99',
    });
    assert.equal(valid.success, true);
    if (valid.success) {
      assert.equal(valid.data.estimated_cost, 1250.5);
    }

    const badTime = itineraryItemFormSchema.safeParse({
      title: 'Bad time',
      category: 'food',
      day_date: '2026-12-22',
      start_time: '25:99',
    });
    assert.equal(badTime.success, false);

    const negativeCost = itineraryItemFormSchema.safeParse({
      title: 'Negative cost',
      category: 'food',
      day_date: null,
      start_time: null,
      estimated_cost: '-50',
    });
    assert.equal(negativeCost.success, false);
  });
});

describe('itinerary grouping, ordering, formatting, and stats', () => {
  it('formats 24h times into Mayi AM/PM columns and Anytime fallback', () => {
    assert.deepEqual(formatStopTime('09:00'), { time: '9:00', period: 'AM', isAnytime: false });
    assert.deepEqual(formatStopTime('00:15'), { time: '12:15', period: 'AM', isAnytime: false });
    assert.deepEqual(formatStopTime('12:00'), { time: '12:00', period: 'PM', isAnytime: false });
    assert.deepEqual(formatStopTime('18:45'), { time: '6:45', period: 'PM', isAnytime: false });
    assert.deepEqual(formatStopTime(null), { time: 'Any', period: '', isAnytime: true });
    assert.equal(formatCurrencyAmount(4250, 'php'), 'PHP 4,250');
  });

  it('groups stops by day, places out-of-range/null stops in unscheduled, and computes stats', () => {
    const days = enumerateTripDays('2026-12-22', '2026-12-23');
    const items = [
      makeStop({ id: 'a', day_date: '2026-12-22', start_time: '15:00', sort_order: 2000, estimated_cost: 2000, is_completed: true }),
      makeStop({ id: 'b', day_date: '2026-12-22', start_time: '09:00', sort_order: 1000, estimated_cost: 500, is_completed: false }),
      makeStop({ id: 'c', day_date: null, start_time: null, sort_order: 1000, estimated_cost: null }),
      makeStop({ id: 'deleted', day_date: '2026-12-22', deleted_at: '2026-12-02T00:00:00.000Z', estimated_cost: 9999 }),
    ];

    const grouped = groupItineraryByDays(days, items);
    assert.equal(grouped.days[0].items.map((i) => i.id).join(','), 'b,a');
    assert.equal(grouped.days[0].completedCount, 1);
    assert.equal(grouped.days[0].totalEstimatedCost, 2500);
    assert.equal(grouped.days[1].items.length, 0);
    assert.equal(grouped.unscheduled.length, 1);
    assert.equal(grouped.unscheduled[0].id, 'c');

    const stats = computeItineraryStats(items);
    assert.equal(stats.totalStops, 3);
    assert.equal(stats.completedStops, 1);
    assert.equal(stats.totalEstimatedCost, 2500);
    assert.equal(stats.scheduledStops, 2);
    assert.equal(stats.unscheduledStops, 1);
  });

  it('computes sparse next sort_order, directional reorder, and chronological time sort', () => {
    const dayItems = [
      makeStop({ id: 'late', start_time: '18:00', sort_order: 1000 }),
      makeStop({ id: 'early', start_time: '08:30', sort_order: 2000 }),
      makeStop({ id: 'any', start_time: null, sort_order: 3000 }),
    ];

    assert.equal(computeNextSortOrder(dayItems, '2026-12-22'), 3000 + SORT_ORDER_STEP);

    const movedUp = computeReorderedItems(dayItems, 'early', 'up');
    assert.deepEqual(
      movedUp.map((u) => u.id),
      ['early', 'late', 'any']
    );

    const byTime = computeTimeSortedOrder(dayItems);
    assert.deepEqual(
      byTime.map((u) => u.id),
      ['early', 'late', 'any']
    );
  });
});

describe('high-concurrency sync engine primitives', () => {
  it('computes bounded full-jitter exponential backoff delays', () => {
    const low = computeSyncBackoffMs(0, 0, 2000, 60000);
    const high = computeSyncBackoffMs(0, 1, 2000, 60000);
    assert.equal(low, 1000);
    assert.equal(high, 2000);

    const capped = computeSyncBackoffMs(10, 1, 2000, 60000);
    assert.equal(capped, 60000);
  });

  it('coalesces rapid outbox edits to the same entity and upgrades deletes', () => {
    const first = coalesceOutboxMutation(null, {
      id: 'out-1',
      user_id: 'u1',
      entity_type: 'trip',
      entity_id: 't1',
      operation: 'upsert',
      payload_json: '{"title":"Draft 1"}',
      idempotency_key: 'k1',
      created_at: '2026-12-21T00:00:00.000Z',
      updated_at: '2026-12-21T00:00:00.000Z',
    });

    const edited = coalesceOutboxMutation(
      { ...first, attempts: 3, next_retry_at: 999999, last_error: 'timeout' },
      {
        id: 'out-2',
        user_id: 'u1',
        entity_type: 'trip',
        entity_id: 't1',
        operation: 'upsert',
        payload_json: '{"title":"Draft 2"}',
        idempotency_key: 'k2',
        created_at: '2026-12-21T00:01:00.000Z',
        updated_at: '2026-12-21T00:01:00.000Z',
      }
    );

    assert.equal(edited.id, 'out-1');
    assert.equal(edited.payload_json, '{"title":"Draft 2"}');
    assert.equal(edited.attempts, 0);
    assert.equal(edited.next_retry_at, 0);

    const deleted = coalesceOutboxMutation(edited, {
      id: 'out-3',
      user_id: 'u1',
      entity_type: 'trip',
      entity_id: 't1',
      operation: 'delete',
      payload_json: '{"deleted_at":"2026-12-21T00:02:00.000Z"}',
      idempotency_key: 'k3',
      created_at: '2026-12-21T00:02:00.000Z',
      updated_at: '2026-12-21T00:02:00.000Z',
    });
    assert.equal(deleted.operation, 'delete');
  });

  it('resolves sync conflicts deterministically while flagging concurrent edits', () => {
    const cleanPull = resolveRecordConflict(
      { version: 1, updated_at: '2026-12-21T01:00:00.000Z', sync_status: 'synced' },
      { version: 2, updated_at: '2026-12-21T02:00:00.000Z' }
    );
    assert.deepEqual(cleanPull, { winner: 'server', hasConflict: false, nextSyncStatus: 'synced' });

    const serverNewerConflict = resolveRecordConflict(
      { version: 2, updated_at: '2026-12-21T01:00:00.000Z', sync_status: 'pending' },
      { version: 3, updated_at: '2026-12-21T02:00:00.000Z' }
    );
    assert.deepEqual(serverNewerConflict, {
      winner: 'server',
      hasConflict: true,
      nextSyncStatus: 'conflict',
    });

    const localNewer = resolveRecordConflict(
      { version: 2, updated_at: '2026-12-21T03:00:00.000Z', sync_status: 'pending' },
      { version: 2, updated_at: '2026-12-21T02:00:00.000Z' }
    );
    assert.deepEqual(localNewer, {
      winner: 'local',
      hasConflict: false,
      nextSyncStatus: 'pending',
    });
  });

  it('applies clock-skew overlap on delta cursors, chunks batches, and classifies retryable errors', () => {
    assert.equal(
      computeDeltaCursor('2026-12-21T10:00:10.000Z'),
      '2026-12-21T10:00:05.000Z'
    );
    assert.equal(computeDeltaCursor(null), null);
    assert.deepEqual(chunkArray([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);

    assert.equal(isRetryableSyncError({ status: 429 }), true);
    assert.equal(isRetryableSyncError({ status: 503 }), true);
    assert.equal(isRetryableSyncError({ status: 400 }), false);
    assert.equal(isRetryableSyncError({ code: '23514' }), false);
    assert.equal(isRetryableSyncError({ code: '42501' }), false);
  });
});

describe('native module & route safety guards', () => {
  it('loads ExpoCrypto and ExpoSQLite optionally so older dev-client binaries never crash on import', () => {
    const uuidSource = readFileSync(new URL('../src/database/uuid.ts', import.meta.url), 'utf8');
    assert.equal(/from\s+['"]expo-crypto['"]/.test(uuidSource), false);
    assert.equal(uuidSource.includes("requireOptionalNativeModule"), true);

    const localStoreSource = readFileSync(
      new URL('../src/database/local-store.ts', import.meta.url),
      'utf8'
    );
    assert.equal(localStoreSource.includes("requireOptionalNativeModule('ExpoSQLite')"), true);
  });

  it('uses canonical Expo Router pathnames without trailing /index segments', () => {
    const routeFiles = [
      '../src/app/(tabs)/index.tsx',
      '../src/app/trips/create.tsx',
      '../src/app/trips/[tripId]/index.tsx',
      '../src/app/trips/[tripId]/edit.tsx',
    ];
    for (const relPath of routeFiles) {
      const source = readFileSync(new URL(relPath, import.meta.url), 'utf8');
      assert.equal(source.includes("'/trips/[tripId]/index'"), false, relPath);
      assert.equal(source.includes("'/(tabs)/index'"), false, relPath);
    }
  });
});
