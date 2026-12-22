import type { ItineraryItem } from '../../types/database';
import type { TripDayInfo } from '../trips/date-utils';

const TIME_24H_RE = /^([01][0-9]|2[0-3]):([0-5][0-9])$/;

export const SORT_ORDER_STEP = 1000;

export interface FormattedStopTime {
  time: string;
  period: 'AM' | 'PM' | '';
  isAnytime: boolean;
}

export interface ItineraryDayGroup {
  day: TripDayInfo;
  items: ItineraryItem[];
  completedCount: number;
  totalEstimatedCost: number;
}

export interface GroupedItinerary {
  days: ItineraryDayGroup[];
  unscheduled: ItineraryItem[];
}

export interface ItineraryStats {
  totalStops: number;
  completedStops: number;
  completionRatio: number;
  totalEstimatedCost: number;
  scheduledStops: number;
  unscheduledStops: number;
}

export function isValidTime24h(value: string): boolean {
  return TIME_24H_RE.test(value);
}

export function parseTimeToMinutes(value: string | null | undefined): number | null {
  if (!value) {
    return null;
  }
  const match = TIME_24H_RE.exec(value);
  if (!match) {
    return null;
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

export function formatStopTime(value: string | null | undefined): FormattedStopTime {
  const match = value ? TIME_24H_RE.exec(value) : null;
  if (!match) {
    return { time: 'Any', period: '', isAnytime: true };
  }
  const hour24 = Number(match[1]);
  const minute = match[2];
  const period: 'AM' | 'PM' = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return {
    time: `${hour12}:${minute}`,
    period,
    isAnytime: false,
  };
}

export function formatCurrencyAmount(amount: number, currency: string): string {
  const rounded = Math.round(amount * 100) / 100;
  const formatted = rounded.toLocaleString('en-US', {
    minimumFractionDigits: Number.isInteger(rounded) ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${currency.toUpperCase()} ${formatted}`;
}

export function sortItineraryItems(items: readonly ItineraryItem[]): ItineraryItem[] {
  return [...items].sort((a, b) => {
    if (a.sort_order !== b.sort_order) {
      return a.sort_order - b.sort_order;
    }
    const aMin = parseTimeToMinutes(a.start_time);
    const bMin = parseTimeToMinutes(b.start_time);
    if (aMin !== null && bMin !== null && aMin !== bMin) {
      return aMin - bMin;
    }
    if (aMin !== null && bMin === null) {
      return -1;
    }
    if (aMin === null && bMin !== null) {
      return 1;
    }
    if (a.created_at !== b.created_at) {
      return a.created_at.localeCompare(b.created_at);
    }
    return a.id.localeCompare(b.id);
  });
}

export function computeNextSortOrder(
  existingItems: readonly Pick<ItineraryItem, 'day_date' | 'sort_order'>[],
  targetDayDate: string | null
): number {
  let maxOrder = 0;
  for (const item of existingItems) {
    if ((item.day_date ?? null) === targetDayDate && item.sort_order > maxOrder) {
      maxOrder = item.sort_order;
    }
  }
  return maxOrder + SORT_ORDER_STEP;
}

export function computeReorderedItems(
  dayItems: readonly ItineraryItem[],
  itemId: string,
  direction: 'up' | 'down'
): { id: string; sort_order: number }[] {
  const sorted = sortItineraryItems(dayItems);
  const currentIndex = sorted.findIndex((item) => item.id === itemId);
  if (currentIndex === -1) {
    return [];
  }

  const targetIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
  if (targetIndex < 0 || targetIndex >= sorted.length) {
    return [];
  }

  const reordered = [...sorted];
  const [moved] = reordered.splice(currentIndex, 1);
  reordered.splice(targetIndex, 0, moved);

  return reordered.map((item, idx) => ({
    id: item.id,
    sort_order: (idx + 1) * SORT_ORDER_STEP,
  }));
}

export function computeTimeSortedOrder(
  dayItems: readonly ItineraryItem[]
): { id: string; sort_order: number }[] {
  const sorted = [...dayItems].sort((a, b) => {
    const aMin = parseTimeToMinutes(a.start_time);
    const bMin = parseTimeToMinutes(b.start_time);
    if (aMin !== null && bMin !== null && aMin !== bMin) {
      return aMin - bMin;
    }
    if (aMin !== null && bMin === null) {
      return -1;
    }
    if (aMin === null && bMin !== null) {
      return 1;
    }
    return a.sort_order - b.sort_order;
  });

  return sorted.map((item, idx) => ({
    id: item.id,
    sort_order: (idx + 1) * SORT_ORDER_STEP,
  }));
}

export function groupItineraryByDays(
  tripDays: readonly TripDayInfo[],
  items: readonly ItineraryItem[]
): GroupedItinerary {
  const activeItems = items.filter((item) => !item.deleted_at);
  const validDaySet = new Set(tripDays.map((d) => d.isoDate));
  const byDay = new Map<string, ItineraryItem[]>();
  const unscheduled: ItineraryItem[] = [];

  for (const item of activeItems) {
    if (item.day_date && validDaySet.has(item.day_date)) {
      const bucket = byDay.get(item.day_date);
      if (bucket) {
        bucket.push(item);
      } else {
        byDay.set(item.day_date, [item]);
      }
    } else {
      unscheduled.push(item);
    }
  }

  const days: ItineraryDayGroup[] = tripDays.map((day) => {
    const dayItems = sortItineraryItems(byDay.get(day.isoDate) ?? []);
    let completedCount = 0;
    let totalEstimatedCost = 0;

    for (const item of dayItems) {
      if (item.is_completed) {
        completedCount += 1;
      }
      if (typeof item.estimated_cost === 'number' && Number.isFinite(item.estimated_cost)) {
        totalEstimatedCost += item.estimated_cost;
      }
    }

    return {
      day,
      items: dayItems,
      completedCount,
      totalEstimatedCost,
    };
  });

  return {
    days,
    unscheduled: sortItineraryItems(unscheduled),
  };
}

export function computeItineraryStats(items: readonly ItineraryItem[]): ItineraryStats {
  const active = items.filter((item) => !item.deleted_at);
  let completedStops = 0;
  let totalEstimatedCost = 0;
  let scheduledStops = 0;

  for (const item of active) {
    if (item.is_completed) {
      completedStops += 1;
    }
    if (item.day_date) {
      scheduledStops += 1;
    }
    if (typeof item.estimated_cost === 'number' && Number.isFinite(item.estimated_cost)) {
      totalEstimatedCost += item.estimated_cost;
    }
  }

  const totalStops = active.length;
  return {
    totalStops,
    completedStops,
    completionRatio: totalStops > 0 ? completedStops / totalStops : 0,
    totalEstimatedCost,
    scheduledStops,
    unscheduledStops: totalStops - scheduledStops,
  };
}
