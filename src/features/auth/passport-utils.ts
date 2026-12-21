import { z } from 'zod';

export const SUPPORTED_CURRENCIES = [
  'USD',
  'EUR',
  'GBP',
  'JPY',
  'PHP',
  'SGD',
  'AUD',
  'CAD',
] as const;

export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];

export const TRAVEL_STYLES = [
  'Up for anything',
  'Slow traveler',
  'Food hunter',
  'Adventure seeker',
  'Budget explorer',
  'City hopper',
] as const;

export type TravelStyle = (typeof TRAVEL_STYLES)[number];

export interface TravelStyleOption {
  value: TravelStyle;
  travelerClass: string;
  tagline: string;
}

export const TRAVEL_STYLE_OPTIONS: readonly TravelStyleOption[] = [
  {
    value: 'Up for anything',
    travelerClass: 'Globetrotter',
    tagline: 'Spontaneous detours & bucket-list icons',
  },
  {
    value: 'Slow traveler',
    travelerClass: 'Wanderer',
    tagline: 'Long coffees, hidden neighborhoods & zero rush',
  },
  {
    value: 'Food hunter',
    travelerClass: 'Culinary Nomad',
    tagline: 'Night markets, street stalls & local favorites',
  },
  {
    value: 'Adventure seeker',
    travelerClass: 'Trailblazer',
    tagline: 'Sunrise hikes, island hops & outdoor thrills',
  },
  {
    value: 'Budget explorer',
    travelerClass: 'Smart Backpacker',
    tagline: 'Big experiences with smart expense splits',
  },
  {
    value: 'City hopper',
    travelerClass: 'Urban Explorer',
    tagline: 'Museums, rail passes & skyline rooftops',
  },
];

export const POPULAR_HOME_BASES = [
  'Manila',
  'Quezon City',
  'Cebu City',
  'Tokyo',
  'Singapore',
  'New York',
] as const;

export const travelStylesFieldSchema = z
  .array(z.enum(TRAVEL_STYLES))
  .min(1, 'Pick at least one travel style')
  .max(TRAVEL_STYLES.length)
  .transform((styles) => Array.from(new Set(styles)));

export const onboardingDraftSchema = z.object({
  fullName: z.string().trim().max(80, 'Name must be 80 characters or fewer'),
  username: z
    .string()
    .trim()
    .refine(
      (value) => value === '' || /^[a-zA-Z0-9_]{3,30}$/.test(value),
      'Handle must be 3–30 letters, numbers, or underscores'
    ),
  homeBase: z
    .string()
    .trim()
    .refine(
      (value) => value === '' || (value.length >= 2 && value.length <= 80),
      'Home base must be 2–80 characters'
    ),
  travelStyles: travelStylesFieldSchema,
  preferredCurrency: z.enum(SUPPORTED_CURRENCIES),
});

export type OnboardingDraft = z.infer<typeof onboardingDraftSchema>;

export const DEFAULT_ONBOARDING_DRAFT: OnboardingDraft = {
  fullName: '',
  username: '',
  homeBase: '',
  travelStyles: ['Up for anything'],
  preferredCurrency: 'PHP',
};

export function isTravelStyle(value: string | null | undefined): value is TravelStyle {
  return Boolean(value && (TRAVEL_STYLES as readonly string[]).includes(value));
}

export function normalizeTravelStyles(
  input: unknown,
  fallback: readonly TravelStyle[] = ['Up for anything']
): TravelStyle[] {
  const candidates: string[] = [];

  if (Array.isArray(input)) {
    for (const item of input) {
      if (typeof item === 'string') {
        candidates.push(item.trim());
      }
    }
  } else if (typeof input === 'string' && input.trim().length > 0) {
    for (const part of input.split(',')) {
      candidates.push(part.trim());
    }
  }

  const valid = Array.from(new Set(candidates.filter((item): item is TravelStyle => isTravelStyle(item))));
  return valid.length > 0 ? valid : [...fallback];
}

export function toggleTravelStyle(
  current: readonly TravelStyle[],
  target: TravelStyle
): TravelStyle[] {
  const normalized = normalizeTravelStyles(current);
  if (normalized.includes(target)) {
    if (normalized.length <= 1) {
      return normalized;
    }
    return normalized.filter((style) => style !== target);
  }
  return [...normalized, target];
}

export function formatTravelStylesSummary(
  stylesInput: string | readonly string[] | null | undefined,
  maxVisible = 2
): string {
  const styles = normalizeTravelStyles(stylesInput);
  if (styles.length <= maxVisible) {
    return styles.join(' · ');
  }
  const visible = styles.slice(0, maxVisible).join(' · ');
  return `${visible} +${styles.length - maxVisible}`;
}

export function isSupportedCurrency(value: string | null | undefined): value is SupportedCurrency {
  return Boolean(value && (SUPPORTED_CURRENCIES as readonly string[]).includes(value));
}

export function getTravelerClass(
  travelStyles: string | readonly string[] | null | undefined
): string {
  const styles = Array.isArray(travelStyles)
    ? travelStyles.filter((item): item is TravelStyle => isTravelStyle(item))
    : typeof travelStyles === 'string'
      ? travelStyles
          .split(',')
          .map((item) => item.trim())
          .filter((item): item is TravelStyle => isTravelStyle(item))
      : [];

  if (styles.length === 0) {
    return 'Globetrotter';
  }
  if (styles.length === TRAVEL_STYLES.length) {
    return 'All-In Globetrotter';
  }
  if (styles.length > 1) {
    return 'Multi-Style Nomad';
  }
  const match = TRAVEL_STYLE_OPTIONS.find((item) => item.value === styles[0]);
  return match?.travelerClass ?? 'Globetrotter';
}

export function sanitizeUsernameInput(raw: string): string {
  return raw
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9_]/g, '')
    .toLowerCase()
    .slice(0, 30);
}

export function generatePassportPreviewNumber(seed: string): string {
  const cleaned = seed.trim().toLowerCase();
  if (!cleaned) {
    return 'TRV261221';
  }
  let hash = 2166136261;
  for (let i = 0; i < cleaned.length; i += 1) {
    hash ^= cleaned.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const numeric = 100000 + (Math.abs(hash) % 899999);
  return `TRV${numeric}`;
}

function toMrzToken(value: string, fallback: string): string {
  const normalized = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, '')
    .trim()
    .replace(/\s+/g, '<');

  return normalized || fallback;
}

function padMrzLine(raw: string, length = 42): string {
  if (raw.length >= length) {
    return raw.slice(0, length);
  }
  return raw.padEnd(length, '<');
}

export function formatPassportMrzLines(params: {
  fullName: string;
  homeBase: string;
  passportNumber: string;
  issuedDate?: Date;
}): [string, string] {
  const nameParts = params.fullName.trim().split(/\s+/).filter(Boolean);
  const surname =
    nameParts.length > 1
      ? toMrzToken(nameParts[nameParts.length - 1], 'TRAVELER')
      : toMrzToken(nameParts[0] ?? '', 'TRAVELER');
  const givenNames =
    nameParts.length > 1
      ? toMrzToken(nameParts.slice(0, -1).join(' '), 'TARAVEL')
      : 'EXPLORER';

  const date = params.issuedDate ?? new Date();
  const yy = String(date.getUTCFullYear()).slice(-2);
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');

  const passportToken = toMrzToken(params.passportNumber, 'TRV261221');
  const baseToken = toMrzToken(params.homeBase, 'WORLDWIDE');

  const line1 = padMrzLine(`P<TRV${surname}<<${givenNames}`);
  const line2 = padMrzLine(`${passportToken}<8TRV${yy}${mm}${dd}<${baseToken}<<LAKBAY`);

  return [line1, line2];
}

const SHORT_MONTHS = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC',
] as const;

export function formatIssuedDate(dateInput?: string | Date | null): string {
  const date = dateInput ? new Date(dateInput) : new Date();
  if (Number.isNaN(date.getTime())) {
    return formatIssuedDate(new Date());
  }
  const day = String(date.getUTCDate()).padStart(2, '0');
  const month = SHORT_MONTHS[date.getUTCMonth()] ?? 'JAN';
  const year = date.getUTCFullYear();
  return `${day} ${month} ${year}`;
}

export function getPassportInitials(name: string | null | undefined, fallback = 'TR'): string {
  const cleaned = name?.trim();
  if (!cleaned) {
    return fallback;
  }
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}
