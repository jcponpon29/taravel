import { z } from 'zod';

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_24H_RE = /^([01][0-9]|2[0-3]):([0-5][0-9])$/;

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

export const itineraryCategorySchema = z.enum([
  'flight',
  'stay',
  'food',
  'activity',
  'transport',
  'sightseeing',
  'shopping',
  'other',
]);

export const itineraryItemFormSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Enter a stop title.')
    .max(160, 'Stop title must be 160 characters or fewer.'),
  category: itineraryCategorySchema.default('activity'),
  day_date: z
    .string()
    .trim()
    .nullable()
    .refine((value) => value === null || value === '' || isValidIsoDateStr(value), {
      message: 'Select a valid day for this stop.',
    })
    .transform((value) => (value === '' ? null : value)),
  start_time: z
    .string()
    .trim()
    .nullable()
    .refine((value) => value === null || value === '' || TIME_24H_RE.test(value), {
      message: 'Use a valid time (HH:MM).',
    })
    .transform((value) => (value === '' ? null : value)),
  location_name: z
    .string()
    .trim()
    .max(180, 'Location must be 180 characters or fewer.')
    .optional()
    .default(''),
  latitude: z.number().min(-90).max(90).nullable().optional().default(null),
  longitude: z.number().min(-180).max(180).nullable().optional().default(null),
  google_place_id: z.string().trim().max(320).nullable().optional().default(null),
  notes: z
    .string()
    .trim()
    .max(2000, 'Notes must be 2,000 characters or fewer.')
    .optional()
    .default(''),
  estimated_cost: z
    .union([z.string(), z.number(), z.null(), z.undefined()])
    .transform((value) => {
      if (value === null || value === undefined) {
        return null;
      }
      if (typeof value === 'number') {
        return Number.isFinite(value) ? value : Number.NaN;
      }
      const trimmed = value.trim().replace(/,/g, '');
      if (trimmed === '') {
        return null;
      }
      return Number(trimmed);
    })
    .refine(
      (value) => value === null || (!Number.isNaN(value) && value >= 0 && value <= 999_999_999),
      {
        message: 'Enter a valid non-negative amount.',
      }
    ),
  booking_ref: z
    .string()
    .trim()
    .max(80, 'Booking reference must be 80 characters or fewer.')
    .optional()
    .default(''),
});

export type ItineraryItemFormInput = z.input<typeof itineraryItemFormSchema>;
export type ItineraryItemFormValues = z.output<typeof itineraryItemFormSchema>;
