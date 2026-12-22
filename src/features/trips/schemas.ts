import { z } from 'zod';

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MAX_TRIP_DURATION_DAYS = 366;

function isValidIsoDateStr(value: string): boolean {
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

function diffIsoDateDays(startIso: string, endIso: string): number {
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  return Math.floor((Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86_400_000);
}

export const tripCoverThemeSchema = z.enum([
  'sky',
  'lagoon',
  'sunset',
  'blossom',
  'sand',
  'forest',
]);

export const isoDateSchema = z
  .string()
  .trim()
  .refine(isValidIsoDateStr, 'Choose a valid travel date (YYYY-MM-DD).');

export const tripFormSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Give your trip a name.')
      .max(120, 'Trip name must be 120 characters or fewer.'),
    destination: z
      .string()
      .trim()
      .min(1, 'Choose where you are going.')
      .max(160, 'Destination must be 160 characters or fewer.'),
    destination_region: z.string().trim().max(120),
    destination_country: z.string().trim().max(120),
    start_date: isoDateSchema,
    end_date: isoDateSchema,
    cover_theme: tripCoverThemeSchema,
    cover_emoji: z.string().trim().min(1).max(16),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, 'Select a 3-letter currency code.'),
    travelers_count: z
      .number()
      .int('Travelers must be a whole number.')
      .min(1, 'At least 1 traveler is required.')
      .max(99, 'Maximum 99 travelers per trip.'),
    notes: z
      .string()
      .trim()
      .max(2000, 'Notes must be 2,000 characters or fewer.'),
  })
  .superRefine((values, ctx) => {
    if (!isValidIsoDateStr(values.start_date) || !isValidIsoDateStr(values.end_date)) {
      return;
    }
    const diff = diffIsoDateDays(values.start_date, values.end_date);
    if (diff < 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['end_date'],
        message: 'Return date must be on or after your departure date.',
      });
    } else if (diff + 1 > MAX_TRIP_DURATION_DAYS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['end_date'],
        message: 'Trips cannot be longer than 365 nights.',
      });
    }
  });

export type TripFormValues = z.infer<typeof tripFormSchema>;

export const travelDatesUpdateSchema = z
  .object({
    start_date: isoDateSchema,
    end_date: isoDateSchema,
    shift_items: z.boolean().default(true),
    overflow_strategy: z.enum(['unschedule', 'clamp']).default('unschedule'),
  })
  .superRefine((values, ctx) => {
    if (!isValidIsoDateStr(values.start_date) || !isValidIsoDateStr(values.end_date)) {
      return;
    }
    const diff = diffIsoDateDays(values.start_date, values.end_date);
    if (diff < 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['end_date'],
        message: 'Return date must be on or after your departure date.',
      });
    } else if (diff + 1 > MAX_TRIP_DURATION_DAYS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['end_date'],
        message: 'Trips cannot be longer than 365 nights.',
      });
    }
  });

export type TravelDatesUpdateValues = z.infer<typeof travelDatesUpdateSchema>;
