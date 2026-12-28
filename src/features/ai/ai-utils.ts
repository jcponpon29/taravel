import type { ExpenseCategory, ItineraryItem, Trip } from '../../types/database';
import type { ItineraryItemFormInput } from '../itinerary/schemas';
import type { AiComfortTier, AiDestinationScope, AiTravelPace } from './constants';
import type {
  AiBudgetCategoryAllocation,
  AiBudgetSuggestions,
  AiChatResponse,
  AiDestinationRecommendation,
  AiDestinationRecommendations,
  AiItineraryPlan,
} from './schemas';

const EXPENSE_CATEGORY_META: readonly {
  id: ExpenseCategory;
  label: string;
  shortLabel: string;
  smartSharePct: number;
}[] = [
  { id: 'food', label: 'Food & Dining', shortLabel: 'Food', smartSharePct: 25 },
  { id: 'stay', label: 'Accommodation', shortLabel: 'Stay', smartSharePct: 28 },
  { id: 'transport', label: 'Transport', shortLabel: 'Transit', smartSharePct: 12 },
  { id: 'flights', label: 'Flights & Ferries', shortLabel: 'Flights', smartSharePct: 15 },
  { id: 'activities', label: 'Tours & Activities', shortLabel: 'Tours', smartSharePct: 10 },
  { id: 'shopping', label: 'Pasalubong & Shop', shortLabel: 'Shop', smartSharePct: 5 },
  { id: 'essentials', label: 'Essentials & Fees', shortLabel: 'Fees', smartSharePct: 3 },
  { id: 'other', label: 'Other', shortLabel: 'Other', smartSharePct: 2 },
] as const;

const COMFORT_TIER_BENCHMARKS: Record<AiComfortTier, { label: string; dailyPhpPerPerson: number }> = {
  backpacker: { label: 'Backpacker', dailyPhpPerPerson: 1800 },
  smart_value: { label: 'Smart Value', dailyPhpPerPerson: 3600 },
  comfort: { label: 'Comfort', dailyPhpPerPerson: 6800 },
  luxury: { label: 'Luxury', dailyPhpPerPerson: 13500 },
};

function toMinorCents(amount: number): number {
  if (!Number.isFinite(amount)) {
    return 0;
  }
  return Math.round(amount * 100);
}

function addDaysToIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + days));
  const year = utc.getUTCFullYear();
  const month = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const day = String(utc.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function countTripDaysInclusive(startDate: string, endDate: string): number {
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  if (!sy || !sm || !sd || !ey || !em || !ed) {
    return 1;
  }
  const startUtc = Date.UTC(sy, sm - 1, sd);
  const endUtc = Date.UTC(ey, em - 1, ed);
  return Math.max(1, Math.min(366, Math.round((endUtc - startUtc) / 86_400_000) + 1));
}

function computeSmartFallbackLimitsCents(totalLimitCents: number): Record<ExpenseCategory, number> {
  const safeTotal = Math.max(0, Math.round(totalLimitCents));
  const raw = EXPENSE_CATEGORY_META.map((cat, index) => {
    const exact = (safeTotal * cat.smartSharePct) / 100;
    const floored = Math.floor(exact);
    return { id: cat.id, floored, fraction: exact - floored, index };
  });
  let remainder = safeTotal - raw.reduce((sum, item) => sum + item.floored, 0);
  const ordered = [...raw].sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (let i = 0; i < ordered.length && remainder > 0; i += 1) {
    ordered[i].floored += 1;
    remainder -= 1;
  }
  const result = {} as Record<ExpenseCategory, number>;
  for (const item of raw) {
    result[item.id] = item.floored;
  }
  return result;
}

export interface SanitizedTripAiContext {
  title: string;
  destination: string;
  region: string | null;
  country: string | null;
  startDate: string;
  endDate: string;
  daysCount: number;
  travelersCount: number;
  currency: string;
  totalStops: number;
  completedStops: number;
  totalSpentCents: number;
  overallBudgetCents: number | null;
  categorySpendSummary?: string;
  existingStopTitles: string[];
}

export interface SanitizedProfileAiContext {
  homeBase: string | null;
  preferredCurrency: string;
  travelStyles: string[];
  visitedProvincesCount: number;
}

/**
 * Builds a compact, PII-free summary of a trip for Gemini context injection.
 * Never includes emails, user IDs, phone numbers, or booking confirmation codes.
 */
export function buildSanitizedTripContext(params: {
  trip: Pick<
    Trip,
    | 'title'
    | 'destination'
    | 'destination_region'
    | 'destination_country'
    | 'start_date'
    | 'end_date'
    | 'travelers_count'
    | 'currency'
  >;
  stops?: readonly Pick<ItineraryItem, 'title' | 'is_completed' | 'deleted_at'>[];
  totalSpentCents?: number;
  overallBudgetCents?: number | null;
  categorySpendCents?: Partial<Record<ExpenseCategory, number>>;
}): SanitizedTripAiContext {
  const { trip } = params;
  const activeStops = (params.stops ?? []).filter((item) => !item.deleted_at);
  const daysCount = countTripDaysInclusive(trip.start_date, trip.end_date);

  const categoryParts: string[] = [];
  if (params.categorySpendCents) {
    for (const meta of EXPENSE_CATEGORY_META) {
      const cents = params.categorySpendCents[meta.id] ?? 0;
      if (cents > 0) {
        categoryParts.push(`${meta.shortLabel}: ${Math.round(cents / 100)}`);
      }
    }
  }

  return {
    title: trip.title.trim().slice(0, 120),
    destination: trip.destination.trim().slice(0, 120),
    region: trip.destination_region ? trip.destination_region.trim().slice(0, 80) : null,
    country: trip.destination_country ? trip.destination_country.trim().slice(0, 80) : null,
    startDate: trip.start_date,
    endDate: trip.end_date,
    daysCount,
    travelersCount: Math.max(1, Math.min(30, trip.travelers_count || 1)),
    currency: (trip.currency || 'PHP').trim().toUpperCase().slice(0, 3) || 'PHP',
    totalStops: activeStops.length,
    completedStops: activeStops.filter((item) => item.is_completed).length,
    totalSpentCents: Math.max(0, Math.round(params.totalSpentCents ?? 0)),
    overallBudgetCents:
      params.overallBudgetCents && params.overallBudgetCents > 0
        ? Math.round(params.overallBudgetCents)
        : null,
    categorySpendSummary: categoryParts.length > 0 ? categoryParts.join(', ') : undefined,
    existingStopTitles: activeStops.slice(0, 16).map((item) => item.title.trim().slice(0, 72)),
  };
}

/**
 * Builds a PII-free traveler profile context for personalization.
 */
export function buildSanitizedProfileContext(params: {
  homeBase?: string | null;
  homeCity?: string | null;
  homeCountry?: string | null;
  preferredCurrency?: string | null;
  travelStyles?: readonly string[] | null;
  visitedProvincesCount?: number;
}): SanitizedProfileAiContext {
  const directBase = params.homeBase?.trim();
  const homeParts = [params.homeCity?.trim(), params.homeCountry?.trim()].filter(Boolean);
  const resolvedBase = directBase || (homeParts.length > 0 ? homeParts.join(', ') : null);
  return {
    homeBase: resolvedBase ? resolvedBase.slice(0, 80) : null,
    preferredCurrency: (params.preferredCurrency || 'PHP').trim().toUpperCase().slice(0, 3) || 'PHP',
    travelStyles: (params.travelStyles ?? [])
      .map((s) => s.trim().slice(0, 32))
      .filter(Boolean)
      .slice(0, 6),
    visitedProvincesCount: Math.max(0, Math.min(120, Math.round(params.visitedProvincesCount ?? 0))),
  };
}

export function buildAiStopSelectionKey(dayNumber: number, stopIndex: number): string {
  return `d${dayNumber}-s${stopIndex}`;
}

/**
 * Maps an AI-generated day-by-day itinerary plan into exact Taravel `ItineraryItemFormInput`
 * objects anchored to `tripStartDate`..`tripEndDate`.
 * If the generated plan has more days than the target trip, overflow days become unscheduled (`null`)
 * ideas so nothing is lost.
 */
export function mapGeneratedItineraryToStopInputs(
  plan: AiItineraryPlan,
  options: {
    tripStartDate: string;
    tripEndDate: string;
    selectedKeys?: ReadonlySet<string> | null;
  }
): ItineraryItemFormInput[] {
  const results: ItineraryItemFormInput[] = [];
  const sortedDays = [...plan.days].sort((a, b) => a.dayNumber - b.dayNumber);

  for (const day of sortedDays) {
    const candidateIso = addDaysToIso(options.tripStartDate, Math.max(0, day.dayNumber - 1));
    const dayDate = candidateIso <= options.tripEndDate ? candidateIso : null;

    day.stops.forEach((stop, stopIdx) => {
      const key = buildAiStopSelectionKey(day.dayNumber, stopIdx);
      if (options.selectedKeys && !options.selectedKeys.has(key)) {
        return;
      }

      const noteSegments = [stop.notes?.trim(), stop.tip ? `Tip: ${stop.tip.trim()}` : ''].filter(
        Boolean
      );

      results.push({
        title: stop.title.trim().slice(0, 160),
        category: stop.category,
        day_date: dayDate,
        start_time: stop.startTime || null,
        location_name: stop.locationName?.trim().slice(0, 200) || plan.destination.slice(0, 200),
        latitude: null,
        longitude: null,
        google_place_id: null,
        notes: noteSegments.join(' • ').slice(0, 2000),
        estimated_cost:
          stop.estimatedCost > 0 ? Math.round(stop.estimatedCost * 100) / 100 : null,
        booking_ref: '',
      });
    });
  }

  return results;
}

export interface NormalizedBudgetPlanForTrip {
  overallLimitCents: number;
  categoryLimitsCents: Partial<Record<ExpenseCategory, number>>;
  allocations: AiBudgetCategoryAllocation[];
}

/**
 * Ensures all 8 Taravel ExpenseCategory entries exist and converts AI suggested amounts into
 * exact integer minor units (`*_cents`) whose sum equals `overallLimitCents`.
 */
export function normalizeAiBudgetAllocations(
  suggestions: AiBudgetSuggestions
): NormalizedBudgetPlanForTrip {
  const byCategory = new Map<ExpenseCategory, AiBudgetCategoryAllocation>();
  for (const item of suggestions.categoryAllocations) {
    const existing = byCategory.get(item.category);
    if (existing) {
      existing.suggestedAmount += item.suggestedAmount;
      existing.sharePct += item.sharePct;
    } else {
      byCategory.set(item.category, { ...item });
    }
  }

  const targetTotalCents = Math.max(
    100,
    toMinorCents(
      suggestions.recommendedTotalAmount > 0
        ? suggestions.recommendedTotalAmount
        : Array.from(byCategory.values()).reduce((sum, item) => sum + item.suggestedAmount, 0)
    )
  );

  const fallbackLimits = computeSmartFallbackLimitsCents(targetTotalCents);
  const rawCents = new Map<ExpenseCategory, number>();
  let rawSum = 0;

  for (const meta of EXPENSE_CATEGORY_META) {
    const entry = byCategory.get(meta.id);
    const cents =
      entry && entry.suggestedAmount > 0
        ? toMinorCents(entry.suggestedAmount)
        : byCategory.size === 0
          ? fallbackLimits[meta.id]
          : 0;
    rawCents.set(meta.id, cents);
    rawSum += cents;
  }

  const categoryLimitsCents: Partial<Record<ExpenseCategory, number>> = {};
  const allocations: AiBudgetCategoryAllocation[] = [];

  if (rawSum <= 0) {
    for (const meta of EXPENSE_CATEGORY_META) {
      const cents = fallbackLimits[meta.id];
      categoryLimitsCents[meta.id] = cents;
      allocations.push({
        category: meta.id,
        suggestedAmount: cents / 100,
        sharePct: meta.smartSharePct,
        rationale: `Balanced ${meta.shortLabel.toLowerCase()} reserve for ${suggestions.destination}.`,
      });
    }
    return {
      overallLimitCents: targetTotalCents,
      categoryLimitsCents,
      allocations,
    };
  }

  // Scale proportionally if sum differs from targetTotalCents by more than 1 cent, using largest-remainder
  let allocatedSum = 0;
  const scaled: { category: ExpenseCategory; floor: number; remainder: number }[] = [];
  for (const meta of EXPENSE_CATEGORY_META) {
    const exact = ((rawCents.get(meta.id) ?? 0) / rawSum) * targetTotalCents;
    const floor = Math.floor(exact);
    allocatedSum += floor;
    scaled.push({ category: meta.id, floor, remainder: exact - floor });
  }

  let diff = targetTotalCents - allocatedSum;
  scaled.sort((a, b) => b.remainder - a.remainder);
  for (let i = 0; i < scaled.length && diff > 0; i += 1) {
    scaled[i].floor += 1;
    diff -= 1;
  }

  const finalMap = new Map(scaled.map((item) => [item.category, item.floor]));
  for (const meta of EXPENSE_CATEGORY_META) {
    const cents = finalMap.get(meta.id) ?? 0;
    categoryLimitsCents[meta.id] = cents;
    const original = byCategory.get(meta.id);
    allocations.push({
      category: meta.id,
      suggestedAmount: cents / 100,
      sharePct: Math.round((cents / targetTotalCents) * 100),
      rationale:
        original?.rationale?.trim() ||
        `Suggested ${meta.label.toLowerCase()} allocation for ${suggestions.destination}.`,
    });
  }

  return {
    overallLimitCents: targetTotalCents,
    categoryLimitsCents,
    allocations,
  };
}

// --- Deterministic Offline / Unconfigured Smart Fallbacks ---

interface OfflineDestinationSeed {
  name: string;
  region: string;
  country: string;
  scope: AiDestinationScope;
  provinceCode: string | null;
  emoji: string;
  coverTheme: AiDestinationRecommendation['coverTheme'];
  vibes: readonly string[];
  dailyPhpPerPerson: number;
  idealDays: number;
  bestTimeToVisit: string;
  tagline: string;
  highlights: readonly string[];
  mustTryFood: string;
}

const OFFLINE_DESTINATION_CATALOG: readonly OfflineDestinationSeed[] = [
  {
    name: 'Siargao',
    region: 'Surigao del Norte',
    country: 'Philippines',
    scope: 'philippines',
    provinceCode: 'PH-SUN',
    emoji: '🌊',
    coverTheme: 'lagoon',
    vibes: ['beach', 'adventure', 'food', 'hidden_gems'],
    dailyPhpPerPerson: 3200,
    idealDays: 5,
    bestTimeToVisit: 'Mar – Oct',
    tagline: 'Palm-fringed surf capital with glassy lagoons and island cafés',
    highlights: ['Cloud 9 sunset boardwalk', 'Sugba Lagoon paddle', 'Tri-Island hop (Naked, Daku, Guyam)'],
    mustTryFood: 'Pan de surf, kinilaw & General Luna smoothie bowls',
  },
  {
    name: 'El Nido',
    region: 'Palawan',
    country: 'Philippines',
    scope: 'philippines',
    provinceCode: 'PH-PLW',
    emoji: '🏝️',
    coverTheme: 'sky',
    vibes: ['beach', 'nature', 'adventure', 'hidden_gems'],
    dailyPhpPerPerson: 3800,
    idealDays: 4,
    bestTimeToVisit: 'Nov – May',
    tagline: 'Towering limestone cliffs cradling emerald secret lagoons',
    highlights: ['Big Lagoon kayak (Tour A)', 'Nacpan Beach golden hour', 'Las Cabañas zipline sunset'],
    mustTryFood: 'Grilled seafood platter by Corong-Corong bay',
  },
  {
    name: 'Baguio',
    region: 'Benguet',
    country: 'Philippines',
    scope: 'philippines',
    provinceCode: 'PH-BEN',
    emoji: '🏔️',
    coverTheme: 'forest',
    vibes: ['nature', 'food', 'culture', 'family'],
    dailyPhpPerPerson: 2100,
    idealDays: 3,
    bestTimeToVisit: 'Nov – Apr',
    tagline: 'Crisp pine-scented mountain air, artisan cafés, and highland art',
    highlights: ['BenCab Museum valley view', 'Camp John Hay pine trails', 'Session Road & Night Market'],
    mustTryFood: 'Strawberry taho, Cordillera brewed coffee & ube jam',
  },
  {
    name: 'Siquijor',
    region: 'Negros Island Region',
    country: 'Philippines',
    scope: 'philippines',
    provinceCode: 'PH-SIG',
    emoji: '💎',
    coverTheme: 'lagoon',
    vibes: ['hidden_gems', 'beach', 'nature', 'adventure'],
    dailyPhpPerPerson: 2200,
    idealDays: 3,
    bestTimeToVisit: 'Dec – May',
    tagline: 'Slow-paced mystical island with turquoise waterfalls and coral reefs',
    highlights: ['Cambugahay Falls rope swing', 'Salagdoong Beach cliff jump', 'Paliton Beach sunset'],
    mustTryFood: 'Fresh grilled fish & Siquijor native tablea hot chocolate',
  },
  {
    name: 'Iloilo & Guimaras',
    region: 'Western Visayas',
    country: 'Philippines',
    scope: 'philippines',
    provinceCode: 'PH-ILI',
    emoji: '🍜',
    coverTheme: 'sunset',
    vibes: ['food', 'culture', 'family', 'hidden_gems'],
    dailyPhpPerPerson: 2300,
    idealDays: 4,
    bestTimeToVisit: 'Dec – May',
    tagline: 'UNESCO Gastronomy city paired with sweet-mango island coves',
    highlights: ['Iloilo River Esplanade walk', 'Miagao Heritage Church', 'Guimaras island hopping'],
    mustTryFood: 'La Paz Batchoy, Pancit Molo & Guimaras mango pizza',
  },
  {
    name: 'Bohol',
    region: 'Central Visayas',
    country: 'Philippines',
    scope: 'philippines',
    provinceCode: 'PH-BOH',
    emoji: '🌿',
    coverTheme: 'forest',
    vibes: ['nature', 'beach', 'family', 'culture'],
    dailyPhpPerPerson: 3100,
    idealDays: 4,
    bestTimeToVisit: 'Dec – May',
    tagline: 'Chocolate Hills, tiny tarsiers, river cruises, and Panglao reefs',
    highlights: ['Chocolate Hills deck', 'Tarsier Sanctuary', 'Balicasag Island turtle snorkel'],
    mustTryFood: 'Calamay in coconut shell & Loboc river buffet',
  },
  {
    name: 'Hanoi & Ha Long',
    region: 'Northern Vietnam',
    country: 'Vietnam',
    scope: 'southeast_asia',
    provinceCode: null,
    emoji: '🥢',
    coverTheme: 'sand',
    vibes: ['food', 'culture', 'nature', 'city'],
    dailyPhpPerPerson: 3400,
    idealDays: 5,
    bestTimeToVisit: 'Oct – Apr',
    tagline: 'Bustling Old Quarter street food meets dramatic emerald bay karsts',
    highlights: ['Old Quarter egg coffee crawl', 'Ha Long Bay day cruise', 'Train Street & Hoan Kiem'],
    mustTryFood: 'Pho Bo, Bun Cha & Vietnamese egg coffee',
  },
  {
    name: 'Bangkok & Chiang Mai',
    region: 'Thailand',
    country: 'Thailand',
    scope: 'southeast_asia',
    provinceCode: null,
    emoji: '🛕',
    coverTheme: 'sunset',
    vibes: ['food', 'city', 'culture', 'shopping'],
    dailyPhpPerPerson: 3600,
    idealDays: 5,
    bestTimeToVisit: 'Nov – Feb',
    tagline: 'Golden temples, world-class night markets, and cool northern cafés',
    highlights: ['Wat Arun riverside sunset', 'Chatuchak & Jodd Fairs', 'Chao Phraya boat ride'],
    mustTryFood: 'Pad Thai, Mango Sticky Rice & Boat Noodles',
  },
  {
    name: 'Tokyo',
    region: 'Kanto',
    country: 'Japan',
    scope: 'east_asia',
    provinceCode: null,
    emoji: '🌸',
    coverTheme: 'blossom',
    vibes: ['city', 'food', 'culture', 'shopping'],
    dailyPhpPerPerson: 7200,
    idealDays: 6,
    bestTimeToVisit: 'Mar – May & Oct – Nov',
    tagline: 'Neon skylines, serene shrines, and unforgettable neighborhood eats',
    highlights: ['Senso-ji & Asakusa lanes', 'Shibuya Sky sunset', 'Tsukiji outer market tasting'],
    mustTryFood: 'Tonkotsu ramen, fresh sushi & matcha soft serve',
  },
  {
    name: 'Seoul',
    region: 'Capital Area',
    country: 'South Korea',
    scope: 'east_asia',
    provinceCode: null,
    emoji: '✨',
    coverTheme: 'blossom',
    vibes: ['city', 'food', 'culture', 'shopping'],
    dailyPhpPerPerson: 5900,
    idealDays: 5,
    bestTimeToVisit: 'Apr – Jun & Sep – Nov',
    tagline: 'Hanok heritage villages, trendy Seongsu cafés, and midnight street food',
    highlights: ['Bukchon Hanok & Gyeongbokgung', 'Seongsu-dong café hop', 'Myeongdong & Namsan Tower'],
    mustTryFood: 'Samgyeopsal, Tteokbokki & hotteok pancakes',
  },
];

const PHP_PER_UNIT_APPROX: Record<string, number> = {
  PHP: 1,
  USD: 57,
  EUR: 62,
  GBP: 72,
  SGD: 42,
  AUD: 37,
  JPY: 0.37,
  KRW: 0.041,
  THB: 1.65,
  VND: 0.0023,
};

function convertFromPhpApprox(phpAmount: number, currency: string): number {
  const rate = PHP_PER_UNIT_APPROX[currency.toUpperCase()] ?? 1;
  return Math.max(1, Math.round(phpAmount / rate));
}

export function buildOfflineFallbackDestinations(params: {
  scope: AiDestinationScope;
  vibes: readonly string[];
  days: number;
  travelers: number;
  currency: string;
  budgetAmount?: number | null;
  excludeVisited?: boolean;
  visitedProvinceCodes?: readonly string[];
}): AiDestinationRecommendations {
  const visitedSet = new Set(
    params.excludeVisited ? (params.visitedProvinceCodes ?? []).map((c) => c.toUpperCase()) : []
  );

  const scoped = OFFLINE_DESTINATION_CATALOG.filter((item) => {
    if (params.scope !== 'anywhere' && item.scope !== params.scope) {
      return false;
    }
    if (item.provinceCode && visitedSet.has(item.provinceCode.toUpperCase())) {
      return false;
    }
    return true;
  });

  const pool = scoped.length >= 2 ? scoped : OFFLINE_DESTINATION_CATALOG;

  const ranked = pool
    .map((seed) => {
      const vibeMatches =
        params.vibes.length === 0
          ? 2
          : seed.vibes.filter((v) => params.vibes.includes(v)).length;
      const estimatedDaily = convertFromPhpApprox(
        seed.dailyPhpPerPerson * params.travelers,
        params.currency
      );
      const estimatedTotal = estimatedDaily * params.days;

      let budgetBonus = 0;
      if (params.budgetAmount && params.budgetAmount > 0) {
        budgetBonus = estimatedTotal <= params.budgetAmount * 1.1 ? 8 : -6;
      }

      const matchScore = Math.max(76, Math.min(98, 80 + vibeMatches * 6 + budgetBonus));
      const budgetTier: AiDestinationRecommendation['budgetTier'] =
        seed.dailyPhpPerPerson <= 2300
          ? 'shoestring'
          : seed.dailyPhpPerPerson <= 3900
            ? 'mid_range'
            : seed.dailyPhpPerPerson <= 6500
              ? 'comfort'
              : 'splurge';

      return {
        name: seed.name,
        region: seed.region,
        country: seed.country,
        provinceCode: seed.provinceCode,
        emoji: seed.emoji,
        coverTheme: seed.coverTheme,
        matchScore,
        tagline: seed.tagline,
        whyItFits:
          params.vibes.length > 0
            ? `Matches your ${params.vibes.slice(0, 2).join(' & ')} vibe for a ${params.days}-day getaway.`
            : `Great all-around ${params.days}-day pick with balanced costs and iconic highlights.`,
        bestTimeToVisit: seed.bestTimeToVisit,
        idealDays: seed.idealDays,
        estimatedDailyCost: estimatedDaily,
        estimatedTotalCost: estimatedTotal,
        budgetTier,
        highlights: [...seed.highlights],
        mustTryFood: seed.mustTryFood,
      };
    })
    .sort((a, b) => b.matchScore - a.matchScore)
    .slice(0, 4);

  return {
    summary: `Offline Smart Picks for ${params.days} days (${params.travelers} ${
      params.travelers === 1 ? 'traveler' : 'travelers'
    }). Reconnect or enable Gemini AI for live personalized scouting.`,
    currency: params.currency,
    recommendations: ranked,
  };
}

export function buildOfflineFallbackItinerary(params: {
  destination: string;
  days: number;
  travelers: number;
  currency: string;
  budgetAmount?: number | null;
  pace: AiTravelPace;
  interests?: readonly string[];
}): AiItineraryPlan {
  const safeDays = Math.max(1, Math.min(14, params.days));
  const dest = params.destination.trim();
  const baseDailyPhp = 3000 * params.travelers;
  const targetTotal =
    params.budgetAmount && params.budgetAmount > 0
      ? params.budgetAmount
      : convertFromPhpApprox(baseDailyPhp * safeDays, params.currency);
  const perDayBudget = Math.max(100, Math.round(targetTotal / safeDays));

  const matchedSeed = OFFLINE_DESTINATION_CATALOG.find(
    (item) =>
      dest.toLowerCase().includes(item.name.toLowerCase()) ||
      dest.toLowerCase().includes(item.region.toLowerCase())
  );

  const days = Array.from({ length: safeDays }, (_, index) => {
    const dayNumber = index + 1;
    const isFirst = dayNumber === 1;
    const isLast = dayNumber === safeDays && safeDays > 1;
    const highlight = matchedSeed?.highlights[index % (matchedSeed?.highlights.length || 1)];

    const stops: AiItineraryPlan['days'][number]['stops'] = isFirst
      ? [
          {
            startTime: '10:00',
            title: `Arrive in ${dest}`,
            category: 'transport',
            locationName: dest,
            notes: 'Airport or port transfer into town and quick orientation.',
            estimatedCost: Math.round(perDayBudget * 0.2),
            tip: 'Confirm local transfer rates before boarding.',
          },
          {
            startTime: '12:30',
            title: matchedSeed ? `Lunch: ${matchedSeed.mustTryFood.split('&')[0].trim()}` : `Local welcome lunch in ${dest}`,
            category: 'food',
            locationName: `${dest} town center`,
            notes: 'Kick off the trip with regional signature dishes.',
            estimatedCost: Math.round(perDayBudget * 0.2),
            tip: 'Ask locals for their favorite neighborhood eatery.',
          },
          {
            startTime: '15:00',
            title: 'Check-in & freshen up',
            category: 'stay',
            locationName: `${dest} accommodation`,
            notes: 'Drop bags, review tomorrow’s start time, and pack a daypack.',
            estimatedCost: Math.round(perDayBudget * 0.35),
            tip: 'Keep a digital + offline screenshot of your booking.',
          },
          {
            startTime: '17:15',
            title: highlight || `Golden hour walk around ${dest}`,
            category: 'sightseeing',
            locationName: dest,
            notes: 'Catch sunset views and explore nearby evening stalls.',
            estimatedCost: Math.round(perDayBudget * 0.15),
            tip: 'Arrive 30 minutes before sunset for the best light.',
          },
        ]
      : isLast
        ? [
            {
              startTime: '08:30',
              title: 'Morning coffee & slow breakfast',
              category: 'food',
              locationName: dest,
              notes: 'Enjoy a relaxed final morning at a local café.',
              estimatedCost: Math.round(perDayBudget * 0.2),
              tip: 'Pack dry clothes separately before checkout.',
            },
            {
              startTime: '10:30',
              title: 'Pasalubong & local crafts market',
              category: 'shopping',
              locationName: `${dest} public market`,
              notes: 'Pick up local snacks, crafts, and gifts for home.',
              estimatedCost: Math.round(perDayBudget * 0.35),
              tip: 'Bring small bills for local market stalls.',
            },
            {
              startTime: '14:00',
              title: `Departure transfer from ${dest}`,
              category: 'transport',
              locationName: dest,
              notes: 'Head to the airport or port with comfortable buffer time.',
              estimatedCost: Math.round(perDayBudget * 0.25),
              tip: 'Allow at least 2 hours buffer before departure.',
            },
          ]
        : [
            {
              startTime: '08:00',
              title: highlight || `Morning signature experience in ${dest}`,
              category: 'activity',
              locationName: dest,
              notes: 'Start early to beat midday heat and tour crowds.',
              estimatedCost: Math.round(perDayBudget * 0.35),
              tip: 'Bring water, sunscreen, and a dry bag.',
            },
            {
              startTime: '12:30',
              title: `Local lunch stop in ${dest}`,
              category: 'food',
              locationName: dest,
              notes: 'Refuel with fresh local specialties.',
              estimatedCost: Math.round(perDayBudget * 0.2),
              tip: 'Great time to log expenses in Taravel offline.',
            },
            {
              startTime: '15:00',
              title: `Afternoon scenic spot & café break`,
              category: 'sightseeing',
              locationName: dest,
              notes: 'Explore viewpoints, heritage corners, or a coastal café.',
              estimatedCost: Math.round(perDayBudget * 0.2),
              tip: 'Save offline map tiles before heading out.',
            },
            ...(params.pace === 'packed'
              ? [
                  {
                    startTime: '19:00',
                    title: 'Evening food crawl & night stroll',
                    category: 'food' as const,
                    locationName: `${dest} night strip`,
                    notes: 'Sample street food and live local atmosphere.',
                    estimatedCost: Math.round(perDayBudget * 0.2),
                    tip: 'Carry cash as smaller stalls may not take cards.',
                  },
                ]
              : []),
          ];

    return {
      dayNumber,
      theme: isFirst
        ? 'Arrival & First Taste'
        : isLast
          ? 'Pasalubong & Departure'
          : `Explore ${dest} Highlights`,
      stops: params.pace === 'relaxed' ? stops.slice(0, 3) : stops,
    };
  });

  return {
    tripTitle: `${dest.split(',')[0]} ${safeDays}D Escape`,
    destination: dest,
    region: matchedSeed?.region ?? '',
    country: matchedSeed?.country ?? 'Philippines',
    coverEmoji: matchedSeed?.emoji ?? '✈️',
    coverTheme: matchedSeed?.coverTheme ?? 'sky',
    summary: `Smart offline starter itinerary for ${dest} (${safeDays} days, ${params.pace} pace). Customize stops below or regenerate with live Gemini AI when online.`,
    currency: params.currency,
    estimatedTotalCost: targetTotal,
    days,
    packingTips: [
      'Powerbank & offline downloaded map pack in Taravel',
      'Small cash bills for local tricycles, boats, and markets',
      'Light breathable clothes, reef-safe sunscreen & rain layer',
    ],
    localTips: [
      'Start major outdoor tours before 8:30 AM for calmer weather and fewer crowds.',
      'Check local ferry/flight schedules a day ahead during rainy months.',
    ],
  };
}

export function buildOfflineFallbackBudget(params: {
  destination: string;
  days: number;
  travelers: number;
  currency: string;
  totalBudgetAmount?: number | null;
  comfortTier: AiComfortTier;
  currentSpentAmount?: number;
}): AiBudgetSuggestions {
  const tierMeta = COMFORT_TIER_BENCHMARKS[params.comfortTier] ?? COMFORT_TIER_BENCHMARKS.smart_value;
  const recommendedPhpTotal = tierMeta.dailyPhpPerPerson * params.days * params.travelers;
  const benchmarkTotal = convertFromPhpApprox(recommendedPhpTotal, params.currency);

  const userBudget =
    params.totalBudgetAmount && params.totalBudgetAmount > 0 ? params.totalBudgetAmount : null;
  const effectiveTotal = userBudget ?? benchmarkTotal;
  const spent = params.currentSpentAmount ?? 0;

  let feasibilityStatus: AiBudgetSuggestions['feasibilityStatus'] = 'comfortable';
  if (spent > effectiveTotal) {
    feasibilityStatus = 'over_budget';
  } else if (userBudget && userBudget < benchmarkTotal * 0.65) {
    feasibilityStatus = 'stretch';
  } else if (userBudget && userBudget < benchmarkTotal * 0.9) {
    feasibilityStatus = 'tight';
  }

  const limitsCents = computeSmartFallbackLimitsCents(toMinorCents(effectiveTotal));
  const categoryAllocations: AiBudgetCategoryAllocation[] = EXPENSE_CATEGORY_META.map((meta) => ({
    category: meta.id,
    suggestedAmount: (limitsCents[meta.id] ?? 0) / 100,
    sharePct: meta.smartSharePct,
    rationale: `Recommended ${meta.smartSharePct}% ${meta.label.toLowerCase()} reserve for ${params.destination}.`,
  }));

  const perPersonPerDay = Math.max(
    1,
    Math.round(effectiveTotal / Math.max(1, params.days * params.travelers))
  );

  return {
    destination: params.destination,
    currency: params.currency,
    feasibilityStatus,
    headline:
      feasibilityStatus === 'comfortable'
        ? `Solid ${tierMeta.label} budget for ${params.destination}`
        : feasibilityStatus === 'tight'
          ? `Doable with smart stays & local eats`
          : feasibilityStatus === 'over_budget'
            ? `Currently above target — time to trim discretionary spend`
            : `Tight target — prioritize shared tours & value stays`,
    summary: `Offline Smart Budget Plan based on ${tierMeta.label} travel averages for ${params.days} days and ${params.travelers} traveler(s). Apply caps directly to your trip or connect to Gemini AI for live local pricing tips.`,
    recommendedTotalAmount: effectiveTotal,
    perPersonPerDayAmount: perPersonPerDay,
    categoryAllocations,
    moneySavingTips: [
      {
        title: 'Book stays 1 block off the main strip',
        category: 'stay',
        estimatedSavingsAmount: Math.round(effectiveTotal * 0.08),
        advice: 'Boutique inns a 5-minute walk from the waterfront often cost 25–35% less with quieter nights.',
      },
      {
        title: 'Join shared island/day tours instead of private charters',
        category: 'activities',
        estimatedSavingsAmount: Math.round(effectiveTotal * 0.06),
        advice: 'Joiner tours cover identical lagoons and viewpoints while splitting boat and guide fees.',
      },
      {
        title: 'Mix local eateries with 1–2 splurge dinners',
        category: 'food',
        estimatedSavingsAmount: Math.round(effectiveTotal * 0.05),
        advice: 'Eat breakfast & lunch at neighborhood favorites and save your food budget for a sunset dinner.',
      },
    ],
    smartSwaps: [
      {
        insteadOf: 'Private airport van transfer',
        tryThis: 'Shared shuttle or official airport bus',
        savingsNote: 'Saves ~40–60% on arrival transit',
      },
      {
        insteadOf: 'Beachfront tourist cafés every meal',
        tryThis: 'Local carinderias & public market grill',
        savingsNote: 'Cuts daily meal costs in half',
      },
    ],
    budgetFriendlyAlternatives: [
      {
        destination: 'Siquijor, Philippines',
        estimatedTotalAmount: convertFromPhpApprox(2200 * params.days * params.travelers, params.currency),
        whyCheaper: 'Affordable motorbike rentals, free beaches, and low waterfall entrance fees.',
      },
      {
        destination: 'Iloilo & Guimaras, Philippines',
        estimatedTotalAmount: convertFromPhpApprox(2300 * params.days * params.travelers, params.currency),
        whyCheaper: 'Budget-friendly heritage city hotels, short ferry hops, and unbeatable value food.',
      },
    ],
  };
}

export function buildOfflineFallbackChatReply(params: {
  message: string;
  tripContext?: SanitizedTripAiContext | null;
  reason: 'offline' | 'unconfigured';
}): AiChatResponse {
  const tripLabel = params.tripContext?.destination
    ? ` for your ${params.tripContext.destination} trip`
    : '';
  const intro =
    params.reason === 'offline'
      ? `You're currently offline, so live Gemini AI replies pause until you're back on Wi-Fi or mobile data.`
      : `Live Gemini AI isn't configured on the server yet (GEMINI_API_KEY).`;

  return {
    reply: `${intro}\n\nGood news: you can still use Taravel's **Offline Smart Planner** right now${tripLabel} — switch to **Itinerary**, **Destinations**, or **Budget** above to generate instant offline starter plans, edit trips, and save budget caps to SQLite.`,
    quickReplies: [
      'Generate starter itinerary',
      'Show offline destination picks',
      'Plan trip budget caps',
    ],
    suggestedAction: {
      type: 'generate_itinerary',
      label: params.tripContext?.destination
        ? `Build ${params.tripContext.destination} starter itinerary`
        : 'Open Itinerary Generator',
      destination: params.tripContext?.destination ?? null,
      days: params.tripContext?.daysCount ?? 4,
    },
  };
}
