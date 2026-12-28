import { GoogleGenAI, Type } from 'npm:@google/genai';
import { createClient } from 'npm:@supabase/supabase-js@2';

/**
 * Taravel Gemini AI Assistant Edge Function (Sprint 7)
 * Engineered for tens of thousands of concurrent travelers:
 * - Strictly keeps GEMINI_API_KEY server-side (never exposed to mobile clients)
 * - Authenticates every caller via Supabase Auth (`auth.getUser()`)
 * - Enforces distributed atomic per-user sliding-window rate limits via Postgres
 *   `check_and_increment_rate_limit` (both 10-min burst and 24-hour daily caps)
 * - Serves cacheable structured responses (itineraries, destinations, generic budget
 *   blueprints) from shared Postgres `ai_response_cache` to eliminate redundant API
 *   calls under heavy traffic; personal chats & trip spend audits bypass shared cache
 * - Uses strict Gemini JSON Structured Outputs (`responseMimeType` + `responseSchema`)
 *   for itinerary generation, destination recommendations, and budget suggestions
 * - Automatic model fallback chain (`gemini-3.5-flash-lite` -> `gemini-3.8-flash`)
 *   with minimal thinking on Gemini 3 models (cutting structured JSON latency 5-10x),
 *   per-attempt & total wall-clock timeout failover, and lightweight `ai_usage_logs` telemetry (zero PII)
 */

type AiAction =
  | 'chat'
  | 'generate_itinerary'
  | 'recommend_destinations'
  | 'budget_suggestions';

const DEFAULT_PRIMARY_MODEL = 'gemini-3.5-flash-lite';
const FALLBACK_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'] as const;

const TOTAL_UPSTREAM_BUDGET_MS = 45_000;
const PRIMARY_TIMEOUT_MS = 16_000;
const LONG_ITINERARY_PRIMARY_TIMEOUT_MS = 22_000;
const FALLBACK_TIMEOUT_MS = 18_000;
const MIN_REMAINING_FOR_FALLBACK_MS = 4_000;
const MAX_MESSAGE_LENGTH = 1_500;
const MAX_NOTES_LENGTH = 500;
const MAX_HISTORY_TURNS = 10;
const MAX_DAYS = 14;
const MAX_TRAVELERS = 30;
const MAX_VISITED_CODES = 100;

const RATE_LIMIT_CONFIG: Record<
  AiAction,
  { bucket: string; limit: number; windowSeconds: number }
> = {
  chat: { bucket: 'ai_chat', limit: 30, windowSeconds: 600 },
  generate_itinerary: { bucket: 'ai_itinerary', limit: 10, windowSeconds: 600 },
  recommend_destinations: { bucket: 'ai_destinations', limit: 15, windowSeconds: 600 },
  budget_suggestions: { bucket: 'ai_budget', limit: 15, windowSeconds: 600 },
};

const DAILY_RATE_LIMIT = {
  bucket: 'ai_daily',
  limit: 120,
  windowSeconds: 86_400,
};

const CACHE_TTL_MS: Record<Exclude<AiAction, 'chat'>, number> = {
  generate_itinerary: 12 * 60 * 60 * 1000, // 12 hours
  recommend_destinations: 24 * 60 * 60 * 1000, // 24 hours
  budget_suggestions: 12 * 60 * 60 * 1000, // 12 hours
};

interface RateLimitResult {
  allowed: boolean;
  count: number;
  limit: number;
  remaining: number;
  retry_after_seconds: number;
}

interface SanitizedTripContext {
  title?: string;
  destination?: string;
  region?: string | null;
  country?: string | null;
  startDate?: string;
  endDate?: string;
  daysCount?: number;
  travelersCount?: number;
  currency?: string;
  totalStops?: number;
  completedStops?: number;
  totalSpentCents?: number;
  overallBudgetCents?: number | null;
  categorySpendSummary?: string;
  existingStopTitles?: string[];
}

interface SanitizedProfileContext {
  homeBase?: string | null;
  preferredCurrency?: string | null;
  travelStyles?: string[];
  visitedProvincesCount?: number;
}

function getCorsHeaders(req: Request): Record<string, string> {
  const allowedOriginsEnv = Deno.env.get('ALLOWED_ORIGINS');
  const requestOrigin = req.headers.get('Origin');

  let allowOrigin = '*';
  if (allowedOriginsEnv) {
    const allowedOrigins = allowedOriginsEnv
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean);
    if (requestOrigin && allowedOrigins.includes(requestOrigin)) {
      allowOrigin = requestOrigin;
    } else if (allowedOrigins.length > 0) {
      allowOrigin = allowedOrigins[0];
    }
  }

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

function jsonResponse(
  body: Record<string, unknown>,
  corsHeaders: Record<string, string>,
  status = 200
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function clampString(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') {
    return '';
  }
  const normalized = value.replace(/\s+/g, ' ').trim();
  return normalized.length <= maxLength ? normalized : normalized.slice(0, maxLength).trim();
}

function clampMultilineString(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') {
    return '';
  }
  const normalized = value.trim();
  return normalized.length <= maxLength ? normalized : normalized.slice(0, maxLength).trim();
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, Math.round(n)));
}

function clampOptionalNumber(value: unknown, min: number, max: number): number | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) {
    return null;
  }
  return Math.max(min, Math.min(max, n));
}

function sanitizeStringArray(value: unknown, maxItems: number, maxItemLen: number): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const out: string[] = [];
  for (const entry of value) {
    const clean = clampString(entry, maxItemLen);
    if (clean) {
      out.push(clean);
    }
    if (out.length >= maxItems) {
      break;
    }
  }
  return out;
}

function sanitizeCurrency(value: unknown): string {
  const clean = clampString(value, 6).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
  return clean.length === 3 ? clean : 'PHP';
}

function sanitizeTripContext(raw: unknown): SanitizedTripContext | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const destination = clampString(obj.destination, 120);
  const title = clampString(obj.title, 120);
  if (!destination && !title) {
    return null;
  }
  return {
    title: title || undefined,
    destination: destination || undefined,
    region: clampString(obj.region, 80) || null,
    country: clampString(obj.country, 80) || null,
    startDate: clampString(obj.startDate, 20) || undefined,
    endDate: clampString(obj.endDate, 20) || undefined,
    daysCount: clampInt(obj.daysCount, 1, 60, 4),
    travelersCount: clampInt(obj.travelersCount, 1, MAX_TRAVELERS, 1),
    currency: sanitizeCurrency(obj.currency),
    totalStops: clampInt(obj.totalStops, 0, 500, 0),
    completedStops: clampInt(obj.completedStops, 0, 500, 0),
    totalSpentCents: clampInt(obj.totalSpentCents, 0, 500_000_000_00, 0),
    overallBudgetCents:
      obj.overallBudgetCents === null || obj.overallBudgetCents === undefined
        ? null
        : clampInt(obj.overallBudgetCents, 0, 500_000_000_00, 0),
    categorySpendSummary: clampString(obj.categorySpendSummary, 350) || undefined,
    existingStopTitles: sanitizeStringArray(obj.existingStopTitles, 20, 80),
  };
}

function sanitizeProfileContext(raw: unknown): SanitizedProfileContext | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  return {
    homeBase: clampString(obj.homeBase, 80) || null,
    preferredCurrency: sanitizeCurrency(obj.preferredCurrency),
    travelStyles: sanitizeStringArray(obj.travelStyles, 6, 32),
    visitedProvincesCount: clampInt(obj.visitedProvincesCount, 0, 120, 0),
  };
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function buildModelCandidates(): string[] {
  const configured = (Deno.env.get('GEMINI_MODEL') || '').trim();
  const ordered: string[] = [];
  if (configured) {
    ordered.push(configured);
  }
  for (const fallback of FALLBACK_MODELS) {
    if (!ordered.includes(fallback)) {
      ordered.push(fallback);
    }
  }
  return ordered.length > 0 ? ordered : [DEFAULT_PRIMARY_MODEL];
}

function getThinkingConfigsForModel(
  model: string
): Array<{ thinkingLevel?: string; thinkingBudget?: number } | undefined> {
  const lower = model.toLowerCase();
  // Flash-Lite models support `thinkingLevel: 'MINIMAL'` for fastest structured JSON.
  if (lower.startsWith('gemini-3') && lower.includes('lite')) {
    return [{ thinkingLevel: 'MINIMAL' }, { thinkingBudget: 0 }, undefined];
  }
  // Full Gemini 3 Flash models may accept `thinkingLevel: 'LOW'` or `thinkingBudget: 0`
  // depending on release; try fast configs first and gracefully omit if unsupported.
  if (lower.startsWith('gemini-3')) {
    return [{ thinkingLevel: 'LOW' }, { thinkingBudget: 0 }, undefined];
  }
  // Gemini 2.5 Flash models use `thinkingBudget: 0` to disable thinking.
  if (lower.startsWith('gemini-2.5-flash')) {
    return [{ thinkingBudget: 0 }, undefined];
  }
  // Gemini 2.5 Pro requires a minimum thinkingBudget of 128 if manually configured.
  if (lower.startsWith('gemini-2.5-pro')) {
    return [{ thinkingBudget: 128 }, undefined];
  }
  return [undefined];
}

function isThinkingConfigInvalidError(err: unknown): boolean {
  const message = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    (message.includes('400') || message.includes('invalid_argument')) &&
    message.includes('thinking')
  );
}

function isUpstreamOverloadedError(err: unknown): boolean {
  const message = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    message.includes('503') ||
    message.includes('unavailable') ||
    message.includes('overloaded') ||
    message.includes('high demand') ||
    message.includes('429') ||
    message.includes('resource_exhausted')
  );
}

function isAbortError(err: unknown): boolean {
  if (err instanceof DOMException && err.name === 'AbortError') {
    return true;
  }
  if (err instanceof Error) {
    const name = err.name.toLowerCase();
    const message = err.message.toLowerCase();
    return (
      name === 'aborterror' ||
      message.includes('aborted') ||
      message.includes('timed out') ||
      message.includes('timeout')
    );
  }
  return false;
}

function isRetryableModelError(err: unknown): boolean {
  if (err instanceof SyntaxError) {
    return true;
  }
  const message = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    message.includes('404') ||
    message.includes('not found') ||
    message.includes('429') ||
    message.includes('resource_exhausted') ||
    message.includes('500') ||
    message.includes('502') ||
    message.includes('503') ||
    message.includes('504') ||
    message.includes('internal') ||
    message.includes('unavailable') ||
    message.includes('overloaded') ||
    message.includes('deadline') ||
    message.includes('fetch failed') ||
    message.includes('empty response') ||
    message.includes('valid json')
  );
}

function parseJsonFromModelText(rawText: string): Record<string, unknown> {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Model returned empty response');
  }
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object') {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Strip markdown code fences if present
    const cleaned = trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed === 'object') {
      return parsed as Record<string, unknown>;
    }
  }
  throw new Error('Model response was not a valid JSON object');
}

const CHAT_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    reply: { type: Type.STRING },
    quickReplies: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    suggestedAction: {
      type: Type.OBJECT,
      nullable: true,
      properties: {
        type: { type: Type.STRING },
        label: { type: Type.STRING },
        destination: { type: Type.STRING, nullable: true },
        days: { type: Type.INTEGER, nullable: true },
        budgetAmount: { type: Type.NUMBER, nullable: true },
      },
      required: ['type', 'label'],
    },
  },
  required: ['reply', 'quickReplies'],
};

const ITINERARY_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    tripTitle: { type: Type.STRING },
    destination: { type: Type.STRING },
    region: { type: Type.STRING },
    country: { type: Type.STRING },
    coverEmoji: { type: Type.STRING },
    coverTheme: { type: Type.STRING },
    summary: { type: Type.STRING },
    currency: { type: Type.STRING },
    estimatedTotalCost: { type: Type.NUMBER },
    days: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          dayNumber: { type: Type.INTEGER },
          theme: { type: Type.STRING },
          stops: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                startTime: { type: Type.STRING },
                title: { type: Type.STRING },
                category: { type: Type.STRING },
                locationName: { type: Type.STRING },
                notes: { type: Type.STRING },
                estimatedCost: { type: Type.NUMBER },
                tip: { type: Type.STRING },
              },
              required: [
                'startTime',
                'title',
                'category',
                'locationName',
                'notes',
                'estimatedCost',
              ],
            },
          },
        },
        required: ['dayNumber', 'theme', 'stops'],
      },
    },
    packingTips: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    localTips: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
  },
  required: [
    'tripTitle',
    'destination',
    'region',
    'country',
    'coverEmoji',
    'coverTheme',
    'summary',
    'currency',
    'estimatedTotalCost',
    'days',
    'packingTips',
    'localTips',
  ],
};

const DESTINATIONS_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    summary: { type: Type.STRING },
    currency: { type: Type.STRING },
    recommendations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          region: { type: Type.STRING },
          country: { type: Type.STRING },
          provinceCode: { type: Type.STRING, nullable: true },
          emoji: { type: Type.STRING },
          coverTheme: { type: Type.STRING },
          matchScore: { type: Type.INTEGER },
          tagline: { type: Type.STRING },
          whyItFits: { type: Type.STRING },
          bestTimeToVisit: { type: Type.STRING },
          idealDays: { type: Type.INTEGER },
          estimatedDailyCost: { type: Type.NUMBER },
          estimatedTotalCost: { type: Type.NUMBER },
          budgetTier: { type: Type.STRING },
          highlights: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          mustTryFood: { type: Type.STRING },
        },
        required: [
          'name',
          'region',
          'country',
          'emoji',
          'coverTheme',
          'matchScore',
          'tagline',
          'whyItFits',
          'bestTimeToVisit',
          'idealDays',
          'estimatedDailyCost',
          'estimatedTotalCost',
          'budgetTier',
          'highlights',
          'mustTryFood',
        ],
      },
    },
  },
  required: ['summary', 'currency', 'recommendations'],
};

const BUDGET_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    destination: { type: Type.STRING },
    currency: { type: Type.STRING },
    feasibilityStatus: { type: Type.STRING },
    headline: { type: Type.STRING },
    summary: { type: Type.STRING },
    recommendedTotalAmount: { type: Type.NUMBER },
    perPersonPerDayAmount: { type: Type.NUMBER },
    categoryAllocations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          category: { type: Type.STRING },
          suggestedAmount: { type: Type.NUMBER },
          sharePct: { type: Type.INTEGER },
          rationale: { type: Type.STRING },
        },
        required: ['category', 'suggestedAmount', 'sharePct', 'rationale'],
      },
    },
    moneySavingTips: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          category: { type: Type.STRING },
          estimatedSavingsAmount: { type: Type.NUMBER },
          advice: { type: Type.STRING },
        },
        required: ['title', 'category', 'estimatedSavingsAmount', 'advice'],
      },
    },
    smartSwaps: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          insteadOf: { type: Type.STRING },
          tryThis: { type: Type.STRING },
          savingsNote: { type: Type.STRING },
        },
        required: ['insteadOf', 'tryThis', 'savingsNote'],
      },
    },
    budgetFriendlyAlternatives: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          destination: { type: Type.STRING },
          estimatedTotalAmount: { type: Type.NUMBER },
          whyCheaper: { type: Type.STRING },
        },
        required: ['destination', 'estimatedTotalAmount', 'whyCheaper'],
      },
    },
  },
  required: [
    'destination',
    'currency',
    'feasibilityStatus',
    'headline',
    'summary',
    'recommendedTotalAmount',
    'perPersonPerDayAmount',
    'categoryAllocations',
    'moneySavingTips',
    'smartSwaps',
    'budgetFriendlyAlternatives',
  ],
};

function formatContextBlock(
  tripContext: SanitizedTripContext | null,
  profileContext: SanitizedProfileContext | null
): string {
  const lines: string[] = [];

  if (profileContext) {
    const profileParts: string[] = [];
    if (profileContext.homeBase) {
      profileParts.push(`Home base: ${profileContext.homeBase}`);
    }
    if (profileContext.preferredCurrency) {
      profileParts.push(`Preferred currency: ${profileContext.preferredCurrency}`);
    }
    if (profileContext.travelStyles && profileContext.travelStyles.length > 0) {
      profileParts.push(`Travel styles: ${profileContext.travelStyles.join(', ')}`);
    }
    if (typeof profileContext.visitedProvincesCount === 'number' && profileContext.visitedProvincesCount > 0) {
      profileParts.push(`Philippine provinces visited: ${profileContext.visitedProvincesCount}/83`);
    }
    if (profileParts.length > 0) {
      lines.push(`Traveler profile: ${profileParts.join(' | ')}`);
    }
  }

  if (tripContext) {
    const tripParts: string[] = [];
    if (tripContext.title) tripParts.push(`Title: ${tripContext.title}`);
    if (tripContext.destination) {
      const placeLabel = [tripContext.destination, tripContext.region, tripContext.country]
        .filter(Boolean)
        .join(', ');
      tripParts.push(`Destination: ${placeLabel}`);
    }
    if (tripContext.startDate && tripContext.endDate) {
      tripParts.push(`Dates: ${tripContext.startDate} to ${tripContext.endDate} (${tripContext.daysCount ?? 1} days)`);
    }
    if (tripContext.travelersCount) {
      tripParts.push(`Travelers: ${tripContext.travelersCount}`);
    }
    if (tripContext.currency) {
      tripParts.push(`Currency: ${tripContext.currency}`);
    }
    if (typeof tripContext.totalStops === 'number') {
      tripParts.push(`Planned stops: ${tripContext.totalStops} (${tripContext.completedStops ?? 0} done)`);
    }
    if (typeof tripContext.totalSpentCents === 'number' && tripContext.totalSpentCents > 0) {
      const spent = (tripContext.totalSpentCents / 100).toFixed(0);
      const cap =
        tripContext.overallBudgetCents && tripContext.overallBudgetCents > 0
          ? ` / ${(tripContext.overallBudgetCents / 100).toFixed(0)} budget`
          : '';
      tripParts.push(`Expenses logged: ${tripContext.currency ?? 'PHP'} ${spent}${cap}`);
    }
    if (tripContext.categorySpendSummary) {
      tripParts.push(`Category breakdown: ${tripContext.categorySpendSummary}`);
    }
    if (tripContext.existingStopTitles && tripContext.existingStopTitles.length > 0) {
      tripParts.push(`Existing stops: ${tripContext.existingStopTitles.join('; ')}`);
    }
    lines.push(`Active trip context: ${tripParts.join(' | ')}`);
  }

  return lines.join('\n');
}

async function checkRateLimit(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  adminClient: any,
  userId: string,
  action: AiAction
): Promise<{
  allowed: boolean;
  rateLimit: RateLimitResult | null;
  limitType?: 'burst' | 'daily';
}> {
  if (!adminClient) {
    return { allowed: true, rateLimit: null };
  }

  try {
    const burst = RATE_LIMIT_CONFIG[action];
    const [burstRes, dailyRes] = await Promise.all([
      adminClient.rpc('check_and_increment_rate_limit', {
        p_user_id: userId,
        p_bucket: burst.bucket,
        p_limit: burst.limit,
        p_window_seconds: burst.windowSeconds,
      }),
      adminClient.rpc('check_and_increment_rate_limit', {
        p_user_id: userId,
        p_bucket: DAILY_RATE_LIMIT.bucket,
        p_limit: DAILY_RATE_LIMIT.limit,
        p_window_seconds: DAILY_RATE_LIMIT.windowSeconds,
      }),
    ]);

    const burstData = (burstRes.data ?? null) as RateLimitResult | null;
    const dailyData = (dailyRes.data ?? null) as RateLimitResult | null;

    if (burstData && !burstData.allowed) {
      return { allowed: false, rateLimit: burstData, limitType: 'burst' };
    }
    if (dailyData && !dailyData.allowed) {
      return { allowed: false, rateLimit: dailyData, limitType: 'daily' };
    }

    return { allowed: true, rateLimit: burstData };
  } catch (err) {
    // Fail open on transient rate-limit DB read errors so valid users aren't blocked
    console.warn('Rate limit RPC skipped:', err);
    return { allowed: true, rateLimit: null };
  }
}

async function readSharedAiCache(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  adminClient: any,
  cacheKey: string
): Promise<{ payload: Record<string, unknown>; model: string } | null> {
  if (!adminClient) {
    return null;
  }
  try {
    const nowIso = new Date().toISOString();
    const { data, error } = await adminClient
      .from('ai_response_cache')
      .select('payload_json, model, hit_count, expires_at')
      .eq('cache_key', cacheKey)
      .gt('expires_at', nowIso)
      .maybeSingle();

    if (error || !data || !data.payload_json) {
      return null;
    }

    // Best-effort hit count increment (non-blocking)
    void adminClient
      .from('ai_response_cache')
      .update({
        hit_count: Number(data.hit_count ?? 1) + 1,
        updated_at: nowIso,
      })
      .eq('cache_key', cacheKey);

    return {
      payload: data.payload_json as Record<string, unknown>,
      model: String(data.model || DEFAULT_PRIMARY_MODEL),
    };
  } catch {
    return null;
  }
}

async function writeSharedAiCache(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  adminClient: any,
  params: {
    cacheKey: string;
    action: Exclude<AiAction, 'chat'>;
    model: string;
    payload: Record<string, unknown>;
  }
): Promise<void> {
  if (!adminClient) {
    return;
  }
  try {
    const now = Date.now();
    const expiresAt = new Date(now + CACHE_TTL_MS[params.action]).toISOString();
    const nowIso = new Date(now).toISOString();

    await adminClient.from('ai_response_cache').upsert(
      {
        cache_key: params.cacheKey,
        action: params.action,
        model: params.model,
        payload_json: params.payload,
        hit_count: 1,
        expires_at: expiresAt,
        updated_at: nowIso,
      },
      { onConflict: 'cache_key' }
    );
  } catch (err) {
    console.warn('ai_response_cache write skipped:', err);
  }
}

async function logAiUsage(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  adminClient: any,
  entry: {
    userId: string;
    action: AiAction;
    model: string;
    cacheHit: boolean;
    promptTokens: number;
    outputTokens: number;
    latencyMs: number;
    status: 'ok' | 'cached' | 'rate_limited' | 'error' | 'timeout' | 'unconfigured';
  }
): Promise<void> {
  if (!adminClient) {
    return;
  }
  try {
    await adminClient.from('ai_usage_logs').insert({
      user_id: entry.userId,
      action: entry.action,
      model: entry.model,
      cache_hit: entry.cacheHit,
      prompt_tokens: Math.max(0, Math.round(entry.promptTokens)),
      output_tokens: Math.max(0, Math.round(entry.outputTokens)),
      latency_ms: Math.max(0, Math.round(entry.latencyMs)),
      status: entry.status,
    });
  } catch {
    // Non-fatal telemetry failure
  }
}

async function generateWithFallback(params: {
  ai: GoogleGenAI;
  contents: string | Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }>;
  systemInstruction: string;
  responseSchema?: Record<string, unknown>;
  temperature: number;
  maxOutputTokens: number;
  primaryTimeoutMs?: number;
  expectJson?: boolean;
}): Promise<{
  text: string;
  parsedData?: Record<string, unknown>;
  model: string;
  promptTokens: number;
  outputTokens: number;
}> {
  const models = buildModelCandidates();
  // Prefer retrying the fast primary model once on transient 503/429 spikes before
  // paying the latency of a heavier fallback model, bounded by TOTAL_UPSTREAM_BUDGET_MS.
  const [primaryModel, ...secondaryModels] = models;
  const attemptPlan: Array<{ model: string; pass: number }> = [
    { model: primaryModel, pass: 1 },
    { model: primaryModel, pass: 2 },
    ...secondaryModels.map((model) => ({ model, pass: 1 })),
  ];
  const unavailableModels = new Set<string>();
  const deadline = Date.now() + TOTAL_UPSTREAM_BUDGET_MS;
  let lastError: unknown = null;

  for (let i = 0; i < attemptPlan.length; i += 1) {
    const { model, pass } = attemptPlan[i];
    if (unavailableModels.has(model)) {
      continue;
    }

    const remainingBudgetMs = deadline - Date.now();
    if (i > 0 && remainingBudgetMs < MIN_REMAINING_FOR_FALLBACK_MS) {
      break;
    }

    if (pass > 1) {
      const backoffMs = 800 + Math.floor(Math.random() * 700);
      if (remainingBudgetMs - backoffMs < MIN_REMAINING_FOR_FALLBACK_MS) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, backoffMs));
    }

    const baseAttemptTimeout =
      i === 0 ? (params.primaryTimeoutMs ?? PRIMARY_TIMEOUT_MS) : FALLBACK_TIMEOUT_MS;
    const attemptTimeoutMs = Math.max(
      MIN_REMAINING_FOR_FALLBACK_MS,
      Math.min(baseAttemptTimeout, deadline - Date.now())
    );

    const attemptStartedAt = Date.now();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), attemptTimeoutMs);

    const runGenerate = async (
      thinkingConfig: { thinkingLevel?: string; thinkingBudget?: number } | undefined
    ) => {
      const config: Record<string, unknown> = {
        abortSignal: controller.signal,
        systemInstruction: params.systemInstruction,
        temperature: params.temperature,
        maxOutputTokens: params.maxOutputTokens,
      };
      if (thinkingConfig) {
        config.thinkingConfig = thinkingConfig;
      }
      if (params.responseSchema) {
        config.responseMimeType = 'application/json';
        config.responseSchema = params.responseSchema;
      }

      const response = await params.ai.models.generateContent({
        model,
        contents: params.contents,
        config,
      });

      const text = response.text ?? '';
      const parsedData = params.expectJson ? parseJsonFromModelText(text) : undefined;

      const usage = response.usageMetadata as
        | { promptTokenCount?: number; candidatesTokenCount?: number }
        | undefined;

      console.log(
        `[gemini-assistant] ${model} (pass ${pass}) succeeded in ${Date.now() - attemptStartedAt}ms (out=${usage?.candidatesTokenCount ?? 0})`
      );

      return {
        text,
        parsedData,
        model,
        promptTokens: usage?.promptTokenCount ?? 0,
        outputTokens: usage?.candidatesTokenCount ?? 0,
      };
    };

    try {
      const thinkingVariants = getThinkingConfigsForModel(model);
      for (let v = 0; v < thinkingVariants.length; v += 1) {
        try {
          return await runGenerate(thinkingVariants[v]);
        } catch (innerErr) {
          if (v < thinkingVariants.length - 1 && isThinkingConfigInvalidError(innerErr)) {
            console.warn(
              `[gemini-assistant] ${model} rejected thinkingConfig ${JSON.stringify(thinkingVariants[v])}: ${innerErr instanceof Error ? innerErr.message : String(innerErr)}`
            );
            continue;
          }
          throw innerErr;
        }
      }
    } catch (err) {
      lastError = err;
      const errMsg = err instanceof Error ? err.message : String(err);
      const isNotFound = errMsg.toLowerCase().includes('404') || errMsg.toLowerCase().includes('not found');
      const aborted = isAbortError(err);
      if (isNotFound || aborted) {
        unavailableModels.add(model);
      }
      const hasMoreAttempts = i < attemptPlan.length - 1;
      const timeLeftMs = deadline - Date.now();

      if (hasMoreAttempts && timeLeftMs >= MIN_REMAINING_FOR_FALLBACK_MS) {
        if (aborted) {
          console.warn(
            `[gemini-assistant] ${model} (pass ${pass}) timed out after ${attemptTimeoutMs}ms; trying next candidate`
          );
          continue;
        }
        if (isRetryableModelError(err)) {
          console.warn(
            `[gemini-assistant] ${model} (pass ${pass}) failed (${errMsg}); trying next candidate`
          );
          await new Promise((resolve) =>
            setTimeout(resolve, 150 + Math.floor(Math.random() * 200))
          );
          continue;
        }
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  throw lastError ?? new Error('All Gemini models failed');
}

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);
  const startedAt = Date.now();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let currentAdminClient: any = null;
  let currentUserId: string | null = null;
  let currentAction: AiAction = 'chat';

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, corsHeaders, 405);
  }

  try {
    // 1. Authenticate caller via Supabase Auth JWT
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return jsonResponse({ error: 'Missing Authorization header' }, corsHeaders, 401);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const supabaseServiceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

    if (!supabaseUrl || !supabaseAnonKey) {
      return jsonResponse({ error: 'Server configuration error' }, corsHeaders, 500);
    }

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const {
      data: { user },
      error: authError,
    } = await userClient.auth.getUser();

    if (authError || !user) {
      return jsonResponse({ error: 'Unauthorized' }, corsHeaders, 401);
    }
    currentUserId = user.id;

    const adminClient = supabaseServiceRoleKey
      ? createClient(supabaseUrl, supabaseServiceRoleKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        })
      : null;
    currentAdminClient = adminClient;

    // 2. Parse & route request action
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      return jsonResponse({ error: 'Invalid JSON request body' }, corsHeaders, 400);
    }

    const rawAction = typeof body.action === 'string' ? body.action.trim() : '';
    const legacyPrompt = clampMultilineString(body.prompt, MAX_MESSAGE_LENGTH);

    // Backwards-compatible legacy `{ prompt }` caller support
    if (!rawAction && legacyPrompt) {
      const apiKey = Deno.env.get('GEMINI_API_KEY');
      if (!apiKey) {
        return jsonResponse(
          {
            configured: false,
            error: 'Gemini AI service is not configured yet.',
          },
          corsHeaders,
          200
        );
      }

      const rl = await checkRateLimit(adminClient, user.id, 'chat');
      if (!rl.allowed) {
        return jsonResponse(
          {
            error: 'Rate limit reached. Please wait a moment before asking again.',
            rateLimited: true,
            retryAfterSeconds: rl.rateLimit?.retry_after_seconds ?? 60,
          },
          corsHeaders,
          429
        );
      }

      const ai = new GoogleGenAI({ apiKey });
      const result = await generateWithFallback({
        ai,
        contents: legacyPrompt,
        systemInstruction:
          'You are Taravel AI, a warm, practical travel companion modeled after Mayi Travel Buddy. Give concise, accurate, friendly travel advice.',
        temperature: 0.7,
        maxOutputTokens: 1024,
      });

      return jsonResponse(
        {
          configured: true,
          cached: false,
          text: result.text,
          model: result.model,
        },
        corsHeaders
      );
    }

    const action: AiAction =
      rawAction === 'chat' ||
      rawAction === 'generate_itinerary' ||
      rawAction === 'recommend_destinations' ||
      rawAction === 'budget_suggestions'
        ? rawAction
        : 'chat';
    currentAction = action;

    const tripContext = sanitizeTripContext(body.tripContext);
    const profileContext = sanitizeProfileContext(body.profileContext);
    const contextBlock = formatContextBlock(tripContext, profileContext);

    // 3. Enforce distributed per-user rate limit
    const rateCheck = await checkRateLimit(adminClient, user.id, action);
    if (!rateCheck.allowed) {
      const retryAfterSeconds = rateCheck.rateLimit?.retry_after_seconds ?? 60;
      void logAiUsage(adminClient, {
        userId: user.id,
        action,
        model: DEFAULT_PRIMARY_MODEL,
        cacheHit: false,
        promptTokens: 0,
        outputTokens: 0,
        latencyMs: Date.now() - startedAt,
        status: 'rate_limited',
      });
      return jsonResponse(
        {
          error:
            rateCheck.limitType === 'daily'
              ? 'Daily AI assistant limit reached. Your quota resets soon.'
              : 'You are sending requests quickly. Please pause briefly and try again.',
          rateLimited: true,
          retryAfterSeconds,
          rateLimit: rateCheck.rateLimit,
        },
        corsHeaders,
        429
      );
    }

    // 4. Build normalized cache key (only for generic shareable structured queries)
    let sharedCacheKey: string | null = null;
    let promptToSend = '';
    let chatContents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> | null =
      null;
    let systemInstruction = '';
    let responseSchema: Record<string, unknown> = CHAT_RESPONSE_SCHEMA;
    let temperature = 0.7;
    let maxOutputTokens = 1400;
    let primaryTimeoutMs = PRIMARY_TIMEOUT_MS;

    if (action === 'chat') {
      const message = clampMultilineString(body.message, MAX_MESSAGE_LENGTH);
      if (!message) {
        return jsonResponse({ error: 'Message is required' }, corsHeaders, 400);
      }

      const rawHistory = Array.isArray(body.history) ? body.history : [];
      const historyTurns: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];
      for (const entry of rawHistory.slice(-MAX_HISTORY_TURNS)) {
        if (!entry || typeof entry !== 'object') continue;
        const turn = entry as Record<string, unknown>;
        const role = turn.role === 'assistant' || turn.role === 'model' ? 'model' : 'user';
        const content = clampMultilineString(turn.content, 1000);
        if (content) {
          historyTurns.push({ role, parts: [{ text: content }] });
        }
      }
      historyTurns.push({ role: 'user', parts: [{ text: message }] });
      chatContents = historyTurns;

      systemInstruction = [
        'You are Taravel AI, a warm, upbeat, ultra-practical travel buddy (in the playful, clear style of Mayi Travel Buddy).',
        'Specialize in Philippines domestic travel (all 82 provinces + NCR) as well as Asia and global destinations.',
        'Always give concrete, realistic logistics (travel times, best time of day, local transport, approximate prices in the traveler currency).',
        'Never invent fake booking confirmation numbers or claim you booked flights/hotels.',
        'Keep replies scannable with short paragraphs or clean bullets (max ~220 words unless asked for detail).',
        'Return valid JSON matching the schema: `reply` (your helpful message), `quickReplies` (3 short natural follow-up prompts under 42 chars each), and optional `suggestedAction` (type one of "generate_itinerary", "recommend_destinations", "budget_suggestions" only when clearly helpful).',
        contextBlock ? `\n${contextBlock}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      responseSchema = CHAT_RESPONSE_SCHEMA;
      temperature = 0.7;
      maxOutputTokens = 1200;
      primaryTimeoutMs = 14_000;
    } else if (action === 'generate_itinerary') {
      const destination = clampString(body.destination ?? tripContext?.destination, 120);
      if (!destination) {
        return jsonResponse({ error: 'Destination is required for itinerary generation' }, corsHeaders, 400);
      }
      const days = clampInt(body.days ?? tripContext?.daysCount, 1, MAX_DAYS, 4);
      const travelers = clampInt(body.travelers ?? tripContext?.travelersCount, 1, MAX_TRAVELERS, 2);
      const currency = sanitizeCurrency(body.currency ?? tripContext?.currency ?? profileContext?.preferredCurrency);
      const budgetAmount = clampOptionalNumber(body.budgetAmount, 100, 100_000_000);
      const pace = ['relaxed', 'balanced', 'packed'].includes(String(body.pace))
        ? String(body.pace)
        : 'balanced';
      const interests = sanitizeStringArray(body.interests, 6, 32).sort();
      const notes = clampString(body.notes, MAX_NOTES_LENGTH);

      if (!notes && (!tripContext?.existingStopTitles || tripContext.existingStopTitles.length === 0)) {
        const roundedBudget = budgetAmount ? Math.round(budgetAmount / 500) * 500 : 0;
        const normalizedKey = `itin:v1:${destination.toLowerCase()}:d${days}:t${travelers}:${currency}:b${roundedBudget}:${pace}:${interests.join(',')}`;
        sharedCacheKey = `itin_${await sha256Hex(normalizedKey)}`;
      }

      systemInstruction = [
        'You are Taravel AI Itinerary Architect.',
        'Create realistic, geographically logical day-by-day travel itineraries without impossible transit jumps.',
        'Use ONLY these exact stop categories: "activity", "flight", "stay", "food", "sightseeing", "transport", "shopping", "other".',
        'Use ONLY these cover themes: "sky", "lagoon", "sunset", "blossom", "sand", "forest".',
        'Every `startTime` MUST be 24-hour `HH:MM` format (e.g. "08:30", "12:00", "17:30") sorted chronologically within each day.',
        'Provide 3 to 5 high-value stops per day depending on pace (relaxed=3, balanced=4, packed=5).',
        'Every `estimatedCost` is a realistic number in the requested currency for the full group (or 0 if free).',
        'Be crisp and mobile-friendly: keep each stop `notes` to 1 short sentence (max 18 words), `tip` to max 12 words, `summary` to 2 short sentences, and `packingTips` / `localTips` to 3 concise bullets each.',
      ].join('\n');

      promptToSend = [
        `Build a ${days}-day ${pace} itinerary for ${destination} for ${travelers} traveler(s).`,
        `Currency: ${currency}.`,
        budgetAmount ? `Target total budget: ${currency} ${budgetAmount}.` : 'Provide realistic mid-range cost estimates.',
        interests.length > 0 ? `Preferred vibes/interests: ${interests.join(', ')}.` : '',
        notes ? `Special traveler preferences: ${notes}` : '',
        contextBlock ? `\n${contextBlock}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      responseSchema = ITINERARY_RESPONSE_SCHEMA;
      temperature = 0.65;
      maxOutputTokens = Math.min(6144, 1000 + days * 460);
      primaryTimeoutMs = days >= 7 ? LONG_ITINERARY_PRIMARY_TIMEOUT_MS : PRIMARY_TIMEOUT_MS;
    } else if (action === 'recommend_destinations') {
      const vibes = sanitizeStringArray(body.vibes, 6, 32).sort();
      const scope = ['philippines', 'southeast_asia', 'east_asia', 'anywhere'].includes(
        String(body.scope)
      )
        ? String(body.scope)
        : 'philippines';
      const days = clampInt(body.days, 1, MAX_DAYS, 4);
      const travelers = clampInt(body.travelers, 1, MAX_TRAVELERS, 2);
      const currency = sanitizeCurrency(body.currency ?? profileContext?.preferredCurrency);
      const budgetAmount = clampOptionalNumber(body.budgetAmount, 500, 100_000_000);
      const travelMonth = clampString(body.travelMonth, 24);
      const excludeVisited = Boolean(body.excludeVisited);
      const visitedCodes = excludeVisited
        ? sanitizeStringArray(body.visitedProvinceCodes, MAX_VISITED_CODES, 16).sort()
        : [];
      const notes = clampString(body.notes, MAX_NOTES_LENGTH);

      if (!notes && visitedCodes.length === 0) {
        const roundedBudget = budgetAmount ? Math.round(budgetAmount / 1000) * 1000 : 0;
        const normalizedKey = `dest:v1:${scope}:d${days}:t${travelers}:${currency}:b${roundedBudget}:${travelMonth.toLowerCase()}:${vibes.join(',')}`;
        sharedCacheKey = `dest_${await sha256Hex(normalizedKey)}`;
      }

      systemInstruction = [
        'You are Taravel AI Destination Scout, specializing in Philippine provinces and global getaways.',
        'Return 4 distinct, well-matched destination recommendations ranked highest `matchScore` (80-99) first.',
        'For Philippine destinations, populate `provinceCode` using ISO 3166-2:PH format (e.g., "PH-PLW", "PH-SUN", "PH-CEB", "PH-AKL", "PH-BOH", "PH-BEN", "PH-ALB", "PH-00" for Metro Manila); otherwise null.',
        'Use ONLY these `coverTheme` values: "sky", "lagoon", "sunset", "blossom", "sand", "forest".',
        'Use ONLY these `budgetTier` values: "shoestring", "mid_range", "comfort", "splurge".',
        'Keep `highlights` to 3 concise must-do items each, `tagline` under 10 words, and `whyItFits` to 1-2 crisp sentences.',
      ].join('\n');

      promptToSend = [
        `Recommend 4 travel destinations within scope "${scope}" for ${days} days and ${travelers} traveler(s).`,
        `Currency: ${currency}.`,
        budgetAmount ? `Target total group budget: ${currency} ${budgetAmount}.` : '',
        vibes.length > 0 ? `Desired vibes: ${vibes.join(', ')}.` : 'Include a balanced mix of iconic and hidden gem spots.',
        travelMonth ? `Planned travel month/season: ${travelMonth}.` : '',
        visitedCodes.length > 0
          ? `Exclude these already-visited province codes: ${visitedCodes.join(', ')}.`
          : '',
        notes ? `Extra request: ${notes}` : '',
        contextBlock ? `\n${contextBlock}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      responseSchema = DESTINATIONS_RESPONSE_SCHEMA;
      temperature = 0.7;
      maxOutputTokens = 2200;
    } else {
      // budget_suggestions
      const destination = clampString(body.destination ?? tripContext?.destination, 120);
      if (!destination) {
        return jsonResponse({ error: 'Destination is required for budget suggestions' }, corsHeaders, 400);
      }
      const days = clampInt(body.days ?? tripContext?.daysCount, 1, MAX_DAYS, 4);
      const travelers = clampInt(body.travelers ?? tripContext?.travelersCount, 1, MAX_TRAVELERS, 2);
      const currency = sanitizeCurrency(body.currency ?? tripContext?.currency ?? profileContext?.preferredCurrency);
      const totalBudgetAmount = clampOptionalNumber(body.totalBudgetAmount, 100, 100_000_000);
      const comfortTier = ['backpacker', 'smart_value', 'comfort', 'luxury'].includes(
        String(body.comfortTier)
      )
        ? String(body.comfortTier)
        : 'smart_value';
      const currentSpentAmount = clampOptionalNumber(body.currentSpentAmount, 0, 100_000_000) ?? 0;
      const notes = clampString(body.notes, MAX_NOTES_LENGTH);

      // Only cache generic pre-trip budget blueprints (never personalized live spend audits)
      if (!notes && currentSpentAmount === 0 && !tripContext?.categorySpendSummary) {
        const roundedBudget = totalBudgetAmount ? Math.round(totalBudgetAmount / 500) * 500 : 0;
        const normalizedKey = `budget:v1:${destination.toLowerCase()}:d${days}:t${travelers}:${currency}:b${roundedBudget}:${comfortTier}`;
        sharedCacheKey = `budg_${await sha256Hex(normalizedKey)}`;
      }

      systemInstruction = [
        'You are Taravel AI Budget Coach.',
        'Provide realistic, grounded travel budget breakdowns and actionable money-saving tips.',
        'Use ONLY these `feasibilityStatus` values: "comfortable", "tight", "stretch", "over_budget".',
        'Include ALL 8 Taravel expense categories in `categoryAllocations`: "food", "stay", "transport", "flights", "activities", "shopping", "essentials", "other".',
        'Make `sharePct` values across the 8 categories sum to 100, and `suggestedAmount` values sum cleanly to `recommendedTotalAmount`.',
        'Give 4 concrete `moneySavingTips`, 3 `smartSwaps`, and 2-3 `budgetFriendlyAlternatives`. Keep every rationale, advice, and whyCheaper to 1 concise sentence.',
      ].join('\n');

      promptToSend = [
        `Create a smart budget plan for ${destination} (${days} days, ${travelers} traveler(s), comfort style: ${comfortTier}).`,
        `Currency: ${currency}.`,
        totalBudgetAmount
          ? `User target budget: ${currency} ${totalBudgetAmount}.`
          : 'Recommend a realistic total budget for this comfort tier.',
        currentSpentAmount > 0
          ? `Already spent on this trip: ${currency} ${currentSpentAmount}.`
          : '',
        notes ? `Special notes: ${notes}` : '',
        contextBlock ? `\n${contextBlock}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      responseSchema = BUDGET_RESPONSE_SCHEMA;
      temperature = 0.5;
      maxOutputTokens = 2200;
    }

    // 5. Try shared Postgres cache before invoking Gemini
    if (sharedCacheKey) {
      const cachedHit = await readSharedAiCache(adminClient, sharedCacheKey);
      if (cachedHit) {
        void logAiUsage(adminClient, {
          userId: user.id,
          action,
          model: cachedHit.model,
          cacheHit: true,
          promptTokens: 0,
          outputTokens: 0,
          latencyMs: Date.now() - startedAt,
          status: 'cached',
        });

        return jsonResponse(
          {
            action,
            configured: true,
            cached: true,
            model: cachedHit.model,
            data: cachedHit.payload,
            rateLimit: rateCheck.rateLimit,
          },
          corsHeaders
        );
      }
    }

    // 6. Verify GEMINI_API_KEY is configured server-side
    const apiKey = Deno.env.get('GEMINI_API_KEY');
    if (!apiKey) {
      void logAiUsage(adminClient, {
        userId: user.id,
        action,
        model: DEFAULT_PRIMARY_MODEL,
        cacheHit: false,
        promptTokens: 0,
        outputTokens: 0,
        latencyMs: Date.now() - startedAt,
        status: 'unconfigured',
      });

      return jsonResponse(
        {
          action,
          configured: false,
          cached: false,
          error:
            'Gemini AI key is not yet configured on Supabase Edge Functions (GEMINI_API_KEY).',
        },
        corsHeaders,
        200
      );
    }

    // 7. Call Gemini API server-side with automatic fallback & timeout
    const ai = new GoogleGenAI({ apiKey });
    const generation = await generateWithFallback({
      ai,
      contents: chatContents ?? promptToSend,
      systemInstruction,
      responseSchema,
      temperature,
      maxOutputTokens,
      primaryTimeoutMs,
      expectJson: true,
    });

    const parsedData = generation.parsedData ?? parseJsonFromModelText(generation.text);

    if (sharedCacheKey && action !== 'chat') {
      await writeSharedAiCache(adminClient, {
        cacheKey: sharedCacheKey,
        action,
        model: generation.model,
        payload: parsedData,
      });
    }

    await logAiUsage(adminClient, {
      userId: user.id,
      action,
      model: generation.model,
      cacheHit: false,
      promptTokens: generation.promptTokens,
      outputTokens: generation.outputTokens,
      latencyMs: Date.now() - startedAt,
      status: 'ok',
    });

    return jsonResponse(
      {
        action,
        configured: true,
        cached: false,
        model: generation.model,
        data: parsedData,
        rateLimit: rateCheck.rateLimit,
      },
      corsHeaders
    );
  } catch (err) {
    if (isAbortError(err)) {
      if (currentUserId) {
        void logAiUsage(currentAdminClient, {
          userId: currentUserId,
          action: currentAction,
          model: DEFAULT_PRIMARY_MODEL,
          cacheHit: false,
          promptTokens: 0,
          outputTokens: 0,
          latencyMs: Date.now() - startedAt,
          status: 'timeout',
        });
      }
      return jsonResponse(
        { error: 'Gemini AI took too long to respond. Please try again.' },
        corsHeaders,
        504
      );
    }
    if (isUpstreamOverloadedError(err)) {
      if (currentUserId) {
        void logAiUsage(currentAdminClient, {
          userId: currentUserId,
          action: currentAction,
          model: DEFAULT_PRIMARY_MODEL,
          cacheHit: false,
          promptTokens: 0,
          outputTokens: 0,
          latencyMs: Date.now() - startedAt,
          status: 'error',
        });
      }
      return jsonResponse(
        {
          error: 'Gemini AI is temporarily experiencing high demand. Please try again in a few seconds.',
          overloaded: true,
        },
        corsHeaders,
        503
      );
    }
    if (currentUserId) {
      void logAiUsage(currentAdminClient, {
        userId: currentUserId,
        action: currentAction,
        model: DEFAULT_PRIMARY_MODEL,
        cacheHit: false,
        promptTokens: 0,
        outputTokens: 0,
        latencyMs: Date.now() - startedAt,
        status: 'error',
      });
    }
    console.error('gemini-assistant error:', err);
    return jsonResponse({ error: 'Failed to generate AI response. Please try again.' }, corsHeaders, 502);
  }
});
