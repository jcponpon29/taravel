const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const FULL_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export const MAX_TRIP_DURATION_DAYS = 366;

export interface ParsedIsoDate {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
}

export interface TripDayInfo {
  isoDate: string;
  dayNumber: number;
  monthShort: string;
  monthUpper: string;
  dayOfMonth: number;
  weekdayShort: string;
  shortLabel: string;
  fullLabel: string;
}

export type TripTimingStatus = 'upcoming' | 'ongoing' | 'past';

export interface TripTimingSummary {
  status: TripTimingStatus;
  daysCount: number;
  nightsCount: number;
  /** Positive for upcoming trips, 0 for starting today, negative for past/ongoing start */
  daysUntilStart: number;
  /** 1-based day index while ongoing, null otherwise */
  currentDayNumber: number | null;
  /** Large headline number shown on Mayi taped sticky cards */
  countdownNumber: string;
  /** Secondary caption under headline number */
  countdownCaption: string;
  /** Compact status badge */
  badgeLabel: string;
  /** e.g. "Dec 22 – Dec 27" or "Dec 22 – Jan 2, 2027" */
  shortRangeLabel: string;
}

export type DateOverflowStrategy = 'unschedule' | 'clamp';

export interface DateShiftPlanItem {
  id: string;
  previousDayDate: string | null;
  nextDayDate: string | null;
  isOverflow: boolean;
}

export interface TripDateChangePlan {
  dayDelta: number;
  hasDateChange: boolean;
  overflowCount: number;
  shiftedCount: number;
  affectedItems: DateShiftPlanItem[];
}

export interface CalendarCell {
  isoDate: string;
  dayOfMonth: number;
  inCurrentMonth: boolean;
}

export function isValidIsoDate(value: string): boolean {
  const match = ISO_DATE_RE.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const utc = new Date(Date.UTC(year, month - 1, day));
  return (
    utc.getUTCFullYear() === year &&
    utc.getUTCMonth() === month - 1 &&
    utc.getUTCDate() === day
  );
}

export function parseIsoDate(value: string): ParsedIsoDate {
  if (!isValidIsoDate(value)) {
    throw new Error(`Invalid ISO date string: "${value}"`);
  }
  const [y, m, d] = value.split('-').map(Number);
  return { year: y, month: m, day: d };
}

export function toIsoDate(year: number, month: number, day: number): string {
  const yyyy = String(year).padStart(4, '0');
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function getTodayIsoDate(now: Date = new Date()): string {
  return toIsoDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

function isoToUtcEpochDays(isoDate: string): number {
  const { year, month, day } = parseIsoDate(isoDate);
  return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
}

function utcEpochDaysToIso(epochDays: number): string {
  const d = new Date(epochDays * 86_400_000);
  return toIsoDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  return utcEpochDaysToIso(isoToUtcEpochDays(isoDate) + days);
}

export function diffIsoDays(startIso: string, endIso: string): number {
  return isoToUtcEpochDays(endIso) - isoToUtcEpochDays(startIso);
}

export function compareIsoDates(a: string, b: string): number {
  return isoToUtcEpochDays(a) - isoToUtcEpochDays(b);
}

export function formatShortDate(isoDate: string, includeYear = false): string {
  const { year, month, day } = parseIsoDate(isoDate);
  const monthName = SHORT_MONTHS[month - 1];
  return includeYear ? `${monthName} ${day}, ${year}` : `${monthName} ${day}`;
}

export function formatMonthYear(year: number, monthIndexZeroBased: number): string {
  const normalizedMonth = ((monthIndexZeroBased % 12) + 12) % 12;
  return `${FULL_MONTHS[normalizedMonth]} ${year}`;
}

export function formatTravelDateRange(
  startDate: string,
  endDate: string,
  referenceYear?: number
): string {
  const start = parseIsoDate(startDate);
  const end = parseIsoDate(endDate);
  const refYear = referenceYear ?? new Date().getFullYear();

  if (startDate === endDate) {
    return formatShortDate(startDate, start.year !== refYear);
  }

  const sameYear = start.year === end.year;
  const sameMonth = sameYear && start.month === end.month;
  const showYear = !sameYear || start.year !== refYear;

  if (sameMonth) {
    const base = `${SHORT_MONTHS[start.month - 1]} ${start.day} – ${end.day}`;
    return showYear ? `${base}, ${start.year}` : base;
  }

  if (sameYear) {
    const base = `${SHORT_MONTHS[start.month - 1]} ${start.day} – ${SHORT_MONTHS[end.month - 1]} ${end.day}`;
    return showYear ? `${base}, ${start.year}` : base;
  }

  return `${SHORT_MONTHS[start.month - 1]} ${start.day}, ${start.year} – ${SHORT_MONTHS[end.month - 1]} ${end.day}, ${end.year}`;
}

export function enumerateTripDays(startDate: string, endDate: string): TripDayInfo[] {
  const totalDiff = diffIsoDays(startDate, endDate);
  if (totalDiff < 0) {
    return [];
  }

  const clampedDays = Math.min(totalDiff + 1, MAX_TRIP_DURATION_DAYS);
  const startEpoch = isoToUtcEpochDays(startDate);
  const result: TripDayInfo[] = [];

  for (let i = 0; i < clampedDays; i += 1) {
    const isoDate = utcEpochDaysToIso(startEpoch + i);
    const { year, month, day } = parseIsoDate(isoDate);
    const weekdayIdx = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    const monthShort = SHORT_MONTHS[month - 1];
    const weekdayShort = SHORT_WEEKDAYS[weekdayIdx];

    result.push({
      isoDate,
      dayNumber: i + 1,
      monthShort,
      monthUpper: monthShort.toUpperCase(),
      dayOfMonth: day,
      weekdayShort,
      shortLabel: `${monthShort} ${day}`,
      fullLabel: `${weekdayShort}, ${monthShort} ${day}`,
    });
  }

  return result;
}

export function getTripTimingSummary(
  startDate: string,
  endDate: string,
  todayIso: string = getTodayIsoDate()
): TripTimingSummary {
  const daysCount = Math.max(1, diffIsoDays(startDate, endDate) + 1);
  const nightsCount = Math.max(0, daysCount - 1);
  const daysUntilStart = diffIsoDays(todayIso, startDate);
  const daysUntilEnd = diffIsoDays(todayIso, endDate);
  const refYear = parseIsoDate(todayIso).year;
  const shortRangeLabel = formatTravelDateRange(startDate, endDate, refYear);

  if (daysUntilStart > 0) {
    return {
      status: 'upcoming',
      daysCount,
      nightsCount,
      daysUntilStart,
      currentDayNumber: null,
      countdownNumber: String(daysUntilStart),
      countdownCaption: daysUntilStart === 1 ? 'day to go' : 'days to go',
      badgeLabel: daysUntilStart === 1 ? 'Tomorrow' : `In ${daysUntilStart} days`,
      shortRangeLabel,
    };
  }

  if (daysUntilEnd >= 0) {
    const currentDayNumber = Math.min(daysCount, Math.max(1, Math.abs(daysUntilStart) + 1));
    return {
      status: 'ongoing',
      daysCount,
      nightsCount,
      daysUntilStart,
      currentDayNumber,
      countdownNumber: `D${currentDayNumber}`,
      countdownCaption: `of ${daysCount} ${daysCount === 1 ? 'day' : 'days'}`,
      badgeLabel: `Day ${currentDayNumber} of ${daysCount}`,
      shortRangeLabel,
    };
  }

  const daysAgo = Math.abs(daysUntilEnd);
  return {
    status: 'past',
    daysCount,
    nightsCount,
    daysUntilStart,
    currentDayNumber: null,
    countdownNumber: '✓',
    countdownCaption: daysAgo === 1 ? 'ended yesterday' : `${daysCount}d memories`,
    badgeLabel: 'Completed',
    shortRangeLabel,
  };
}

export function planTripDateChange(params: {
  oldStartDate: string;
  oldEndDate: string;
  newStartDate: string;
  newEndDate: string;
  items: readonly { id: string; day_date: string | null }[];
  shiftItems: boolean;
  overflowStrategy: DateOverflowStrategy;
}): TripDateChangePlan {
  const {
    oldStartDate,
    oldEndDate,
    newStartDate,
    newEndDate,
    items,
    shiftItems,
    overflowStrategy,
  } = params;

  const hasDateChange = oldStartDate !== newStartDate || oldEndDate !== newEndDate;
  const dayDelta = diffIsoDays(oldStartDate, newStartDate);

  if (!hasDateChange) {
    return {
      dayDelta: 0,
      hasDateChange: false,
      overflowCount: 0,
      shiftedCount: 0,
      affectedItems: [],
    };
  }

  let overflowCount = 0;
  let shiftedCount = 0;
  const affectedItems: DateShiftPlanItem[] = [];

  for (const item of items) {
    if (!item.day_date) {
      continue;
    }

    let candidateDate = item.day_date;
    if (shiftItems && dayDelta !== 0) {
      candidateDate = addDaysToIsoDate(candidateDate, dayDelta);
    }

    const beforeStart = compareIsoDates(candidateDate, newStartDate) < 0;
    const afterEnd = compareIsoDates(candidateDate, newEndDate) > 0;
    const isOverflow = beforeStart || afterEnd;

    let nextDayDate: string | null = candidateDate;
    if (isOverflow) {
      overflowCount += 1;
      if (overflowStrategy === 'clamp') {
        nextDayDate = beforeStart ? newStartDate : newEndDate;
      } else {
        nextDayDate = null;
      }
    }

    if (nextDayDate !== item.day_date) {
      if (!isOverflow) {
        shiftedCount += 1;
      }
      affectedItems.push({
        id: item.id,
        previousDayDate: item.day_date,
        nextDayDate,
        isOverflow,
      });
    }
  }

  return {
    dayDelta,
    hasDateChange,
    overflowCount,
    shiftedCount,
    affectedItems,
  };
}

/**
 * Generates a 42-cell (6 weeks x 7 days, Sun-Sat) calendar grid for a given year & 0-based month.
 */
export function buildCalendarMonthGrid(year: number, monthIndexZeroBased: number): CalendarCell[] {
  const firstOfMonth = new Date(Date.UTC(year, monthIndexZeroBased, 1));
  const resolvedYear = firstOfMonth.getUTCFullYear();
  const resolvedMonth = firstOfMonth.getUTCMonth(); // 0-based
  const startWeekday = firstOfMonth.getUTCDay(); // 0=Sun..6=Sat
  const firstEpochDay = Math.floor(firstOfMonth.getTime() / 86_400_000);
  const gridStartEpoch = firstEpochDay - startWeekday;

  const cells: CalendarCell[] = [];
  for (let i = 0; i < 42; i += 1) {
    const isoDate = utcEpochDaysToIso(gridStartEpoch + i);
    const parsed = parseIsoDate(isoDate);
    cells.push({
      isoDate,
      dayOfMonth: parsed.day,
      inCurrentMonth: parsed.year === resolvedYear && parsed.month - 1 === resolvedMonth,
    });
  }

  return cells;
}

export function suggestDefaultTripDates(
  todayIso: string = getTodayIsoDate(),
  durationDays = 5,
  leadDays = 14
): { startDate: string; endDate: string } {
  const safeDuration = Math.max(1, Math.min(durationDays, MAX_TRIP_DURATION_DAYS));
  const startDate = addDaysToIsoDate(todayIso, leadDays);
  const endDate = addDaysToIsoDate(startDate, safeDuration - 1);
  return { startDate, endDate };
}
