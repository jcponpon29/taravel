import { z } from 'zod';

import type { ExpenseCategory, ItineraryCategory, TripCoverTheme } from '../../types/database';

const VALID_ITINERARY_CATEGORIES: readonly ItineraryCategory[] = [
  'activity',
  'flight',
  'stay',
  'food',
  'sightseeing',
  'transport',
  'shopping',
  'other',
];

const VALID_COVER_THEMES: readonly TripCoverTheme[] = [
  'sky',
  'lagoon',
  'sunset',
  'blossom',
  'sand',
  'forest',
];

const VALID_EXPENSE_CATEGORIES: readonly ExpenseCategory[] = [
  'food',
  'stay',
  'transport',
  'flights',
  'activities',
  'shopping',
  'essentials',
  'other',
];

const VALID_FEASIBILITY = ['comfortable', 'tight', 'stretch', 'over_budget'] as const;
const VALID_BUDGET_TIERS = ['shoestring', 'mid_range', 'comfort', 'splurge'] as const;

function coerceItineraryCategory(raw: unknown): ItineraryCategory {
  const s = String(raw ?? '').trim().toLowerCase();
  if ((VALID_ITINERARY_CATEGORIES as readonly string[]).includes(s)) {
    return s as ItineraryCategory;
  }
  if (s.includes('eat') || s.includes('cafe') || s.includes('dining') || s.includes('restaurant')) {
    return 'food';
  }
  if (s.includes('hotel') || s.includes('resort') || s.includes('check')) {
    return 'stay';
  }
  if (s.includes('ferry') || s.includes('bus') || s.includes('van') || s.includes('transfer')) {
    return 'transport';
  }
  if (s.includes('air') || s.includes('plane')) {
    return 'flight';
  }
  if (s.includes('sight') || s.includes('view') || s.includes('museum') || s.includes('temple')) {
    return 'sightseeing';
  }
  if (s.includes('shop') || s.includes('market') || s.includes('mall')) {
    return 'shopping';
  }
  return 'activity';
}

function coerceCoverTheme(raw: unknown): TripCoverTheme {
  const s = String(raw ?? '').trim().toLowerCase();
  if ((VALID_COVER_THEMES as readonly string[]).includes(s)) {
    return s as TripCoverTheme;
  }
  return 'sky';
}

function coerceExpenseCategory(raw: unknown): ExpenseCategory {
  const s = String(raw ?? '').trim().toLowerCase();
  if ((VALID_EXPENSE_CATEGORIES as readonly string[]).includes(s)) {
    return s as ExpenseCategory;
  }
  if (s.includes('lodg') || s.includes('hotel') || s.includes('accomm')) return 'stay';
  if (s.includes('flight') || s.includes('ferry') || s.includes('air')) return 'flights';
  if (s.includes('tour') || s.includes('act')) return 'activities';
  if (s.includes('shop') || s.includes('souvenir')) return 'shopping';
  if (s.includes('fee') || s.includes('essen')) return 'essentials';
  if (s.includes('trans') || s.includes('commute')) return 'transport';
  if (s.includes('food') || s.includes('din')) return 'food';
  return 'other';
}

function coerceTimeHHMM(raw: unknown): string {
  const s = String(raw ?? '').trim();
  const match = /^(\d{1,2}):(\d{2})/.exec(s);
  if (match) {
    const h = Math.max(0, Math.min(23, Number(match[1])));
    const m = Math.max(0, Math.min(59, Number(match[2])));
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
  return '09:00';
}

function coerceNonNegativeNumber(raw: unknown, fallback = 0): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n) || n < 0) {
    return fallback;
  }
  return Math.round(n * 100) / 100;
}

// --- Request Validation Schemas ---

export const aiChatInputSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, 'Type a travel question first.')
    .max(1500, 'Please keep your message under 1,500 characters.'),
});

export const aiItineraryInputSchema = z.object({
  destination: z
    .string()
    .trim()
    .min(2, 'Enter a destination to plan.')
    .max(120, 'Destination name is too long.'),
  days: z.number().int().min(1).max(14),
  travelers: z.number().int().min(1).max(30),
  currency: z.string().trim().length(3).default('PHP'),
  budgetAmount: z.number().positive().max(100_000_000).nullable().optional(),
  pace: z.enum(['relaxed', 'balanced', 'packed']).default('balanced'),
  interests: z.array(z.string().trim().min(1).max(32)).max(6).default([]),
  notes: z.string().trim().max(500).optional().default(''),
});

export const aiDestinationInputSchema = z.object({
  scope: z.enum(['philippines', 'southeast_asia', 'east_asia', 'anywhere']).default('philippines'),
  vibes: z.array(z.string().trim().min(1).max(32)).max(6).default([]),
  days: z.number().int().min(1).max(14).default(4),
  travelers: z.number().int().min(1).max(30).default(2),
  currency: z.string().trim().length(3).default('PHP'),
  budgetAmount: z.number().positive().max(100_000_000).nullable().optional(),
  travelMonth: z.string().trim().max(24).optional().default('Flexible'),
  excludeVisited: z.boolean().default(true),
  notes: z.string().trim().max(500).optional().default(''),
});

export const aiBudgetInputSchema = z.object({
  destination: z
    .string()
    .trim()
    .min(2, 'Enter a destination for budget advice.')
    .max(120, 'Destination name is too long.'),
  days: z.number().int().min(1).max(14).default(4),
  travelers: z.number().int().min(1).max(30).default(2),
  currency: z.string().trim().length(3).default('PHP'),
  totalBudgetAmount: z.number().positive().max(100_000_000).nullable().optional(),
  comfortTier: z.enum(['backpacker', 'smart_value', 'comfort', 'luxury']).default('smart_value'),
  currentSpentAmount: z.number().min(0).max(100_000_000).optional().default(0),
  notes: z.string().trim().max(500).optional().default(''),
});

// --- Structured Response Schemas ---

export const aiSuggestedActionSchema = z.object({
  type: z
    .string()
    .transform((v) =>
      v === 'generate_itinerary' || v === 'recommend_destinations' || v === 'budget_suggestions'
        ? v
        : 'generate_itinerary'
    ),
  label: z.string().trim().min(1).max(80),
  destination: z.string().trim().max(120).nullable().optional(),
  days: z.number().int().min(1).max(14).nullable().optional(),
  budgetAmount: z.number().positive().nullable().optional(),
});

export const aiChatResponseSchema = z.object({
  reply: z.string().trim().min(1),
  quickReplies: z
    .array(z.string().trim().min(1).max(80))
    .max(4)
    .catch(['Suggest hidden gems', 'Estimate daily budget', 'Build an itinerary']),
  suggestedAction: aiSuggestedActionSchema.nullable().optional().catch(null),
});

export const aiItineraryStopSchema = z.object({
  startTime: z.unknown().transform(coerceTimeHHMM),
  title: z.string().trim().min(1).max(160),
  category: z.unknown().transform(coerceItineraryCategory),
  locationName: z.string().trim().max(200).catch(''),
  notes: z.string().trim().max(600).catch(''),
  estimatedCost: z.unknown().transform((v) => coerceNonNegativeNumber(v, 0)),
  tip: z.string().trim().max(240).optional().catch(''),
});

export const aiItineraryDaySchema = z.object({
  dayNumber: z.number().int().min(1).max(14),
  theme: z.string().trim().min(1).max(120),
  stops: z.array(aiItineraryStopSchema).min(1).max(10),
});

export const aiItineraryPlanSchema = z.object({
  tripTitle: z.string().trim().min(1).max(120),
  destination: z.string().trim().min(1).max(160),
  region: z.string().trim().max(120).catch(''),
  country: z.string().trim().max(120).catch('Philippines'),
  coverEmoji: z.string().trim().min(1).max(8).catch('✈️'),
  coverTheme: z.unknown().transform(coerceCoverTheme),
  summary: z.string().trim().max(600).catch(''),
  currency: z.string().trim().length(3).catch('PHP'),
  estimatedTotalCost: z.unknown().transform((v) => coerceNonNegativeNumber(v, 0)),
  days: z.array(aiItineraryDaySchema).min(1).max(14),
  packingTips: z.array(z.string().trim().min(1).max(140)).max(8).catch([]),
  localTips: z.array(z.string().trim().min(1).max(180)).max(8).catch([]),
});

export const aiDestinationRecommendationItemSchema = z.object({
  name: z.string().trim().min(1).max(120),
  region: z.string().trim().max(120).catch(''),
  country: z.string().trim().max(120).catch('Philippines'),
  provinceCode: z.string().trim().max(24).nullable().optional().catch(null),
  emoji: z.string().trim().min(1).max(8).catch('🧭'),
  coverTheme: z.unknown().transform(coerceCoverTheme),
  matchScore: z.number().min(50).max(100).catch(90).transform((n) => Math.round(n)),
  tagline: z.string().trim().max(180).catch(''),
  whyItFits: z.string().trim().max(320).catch(''),
  bestTimeToVisit: z.string().trim().max(80).catch('Year-round'),
  idealDays: z.number().int().min(1).max(14).catch(4),
  estimatedDailyCost: z.unknown().transform((v) => coerceNonNegativeNumber(v, 0)),
  estimatedTotalCost: z.unknown().transform((v) => coerceNonNegativeNumber(v, 0)),
  budgetTier: z
    .string()
    .transform((v) =>
      (VALID_BUDGET_TIERS as readonly string[]).includes(v)
        ? (v as (typeof VALID_BUDGET_TIERS)[number])
        : 'mid_range'
    ),
  highlights: z.array(z.string().trim().min(1).max(120)).max(5).catch([]),
  mustTryFood: z.string().trim().max(160).catch(''),
});

export const aiDestinationRecommendationsSchema = z.object({
  summary: z.string().trim().max(400).catch(''),
  currency: z.string().trim().length(3).catch('PHP'),
  recommendations: z.array(aiDestinationRecommendationItemSchema).min(1).max(6),
});

export const aiBudgetCategoryAllocationSchema = z.object({
  category: z.unknown().transform(coerceExpenseCategory),
  suggestedAmount: z.unknown().transform((v) => coerceNonNegativeNumber(v, 0)),
  sharePct: z.number().min(0).max(100).catch(0).transform((n) => Math.round(n)),
  rationale: z.string().trim().max(240).catch(''),
});

export const aiMoneySavingTipSchema = z.object({
  title: z.string().trim().min(1).max(100),
  category: z.unknown().transform(coerceExpenseCategory),
  estimatedSavingsAmount: z.unknown().transform((v) => coerceNonNegativeNumber(v, 0)),
  advice: z.string().trim().max(280),
});

export const aiSmartSwapSchema = z.object({
  insteadOf: z.string().trim().min(1).max(120),
  tryThis: z.string().trim().min(1).max(120),
  savingsNote: z.string().trim().max(160),
});

export const aiBudgetAlternativeSchema = z.object({
  destination: z.string().trim().min(1).max(120),
  estimatedTotalAmount: z.unknown().transform((v) => coerceNonNegativeNumber(v, 0)),
  whyCheaper: z.string().trim().max(200),
});

export const aiBudgetSuggestionsSchema = z.object({
  destination: z.string().trim().min(1).max(120),
  currency: z.string().trim().length(3).catch('PHP'),
  feasibilityStatus: z
    .string()
    .transform((v) =>
      (VALID_FEASIBILITY as readonly string[]).includes(v)
        ? (v as (typeof VALID_FEASIBILITY)[number])
        : 'comfortable'
    ),
  headline: z.string().trim().min(1).max(160),
  summary: z.string().trim().max(500).catch(''),
  recommendedTotalAmount: z.unknown().transform((v) => coerceNonNegativeNumber(v, 0)),
  perPersonPerDayAmount: z.unknown().transform((v) => coerceNonNegativeNumber(v, 0)),
  categoryAllocations: z.array(aiBudgetCategoryAllocationSchema).min(1).max(12),
  moneySavingTips: z.array(aiMoneySavingTipSchema).max(6).catch([]),
  smartSwaps: z.array(aiSmartSwapSchema).max(5).catch([]),
  budgetFriendlyAlternatives: z.array(aiBudgetAlternativeSchema).max(4).catch([]),
});

export type AiChatInput = z.infer<typeof aiChatInputSchema>;
export type AiItineraryInput = z.infer<typeof aiItineraryInputSchema>;
export type AiDestinationInput = z.infer<typeof aiDestinationInputSchema>;
export type AiBudgetInput = z.infer<typeof aiBudgetInputSchema>;

export type AiSuggestedAction = z.infer<typeof aiSuggestedActionSchema>;
export type AiChatResponse = z.infer<typeof aiChatResponseSchema>;
export type AiItineraryStop = z.infer<typeof aiItineraryStopSchema>;
export type AiItineraryDay = z.infer<typeof aiItineraryDaySchema>;
export type AiItineraryPlan = z.infer<typeof aiItineraryPlanSchema>;
export type AiDestinationRecommendation = z.infer<typeof aiDestinationRecommendationItemSchema>;
export type AiDestinationRecommendations = z.infer<typeof aiDestinationRecommendationsSchema>;
export type AiBudgetCategoryAllocation = z.infer<typeof aiBudgetCategoryAllocationSchema>;
export type AiBudgetSuggestions = z.infer<typeof aiBudgetSuggestionsSchema>;
