import {
  localTravelStore,
  type LocalAiConversationRecord,
  type LocalAiMessageRecord,
  type LocalAiPlanType,
  type LocalAiSavedPlanRecord,
  type LocalTripRecord,
} from '@/database/local-store';
import { generateUuid } from '@/database/uuid';
import {
  buildOfflineFallbackBudget,
  buildOfflineFallbackChatReply,
  buildOfflineFallbackDestinations,
  buildOfflineFallbackItinerary,
  mapGeneratedItineraryToStopInputs,
  normalizeAiBudgetAllocations,
  type SanitizedProfileAiContext,
  type SanitizedTripAiContext,
} from '@/features/ai/ai-utils';
import {
  aiBudgetInputSchema,
  aiBudgetSuggestionsSchema,
  aiChatInputSchema,
  aiChatResponseSchema,
  aiDestinationInputSchema,
  aiDestinationRecommendationsSchema,
  aiItineraryInputSchema,
  aiItineraryPlanSchema,
  type AiBudgetInput,
  type AiBudgetSuggestions,
  type AiChatResponse,
  type AiDestinationInput,
  type AiDestinationRecommendations,
  type AiItineraryInput,
  type AiItineraryPlan,
  type AiSuggestedAction,
} from '@/features/ai/schemas';
import { saveTripBudgetPlanOfflineFirst } from '@/features/expenses/expense-service';
import {
  createItineraryItemOfflineFirst,
  deleteItineraryItemOfflineFirst,
} from '@/features/itinerary/itinerary-service';
import { suggestDefaultTripDates } from '@/features/trips/date-utils';
import { createTripOfflineFirst } from '@/features/trips/trip-service';
import { supabase } from '@/services/supabase';
import { useAiStore } from '@/stores/ai-store';
import { useAuthStore } from '@/stores/auth-store';

export type AiExecutionSource = 'gemini_live' | 'gemini_cached' | 'offline_smart';

export interface AiServiceResult<T> {
  data: T;
  source: AiExecutionSource;
  model: string;
  configured: boolean;
  rateLimited: boolean;
  retryAfterSeconds: number | null;
  notice: string | null;
  savedPlanId?: string;
}

interface EdgeEnvelope {
  configured?: boolean;
  cached?: boolean;
  model?: string;
  data?: unknown;
  error?: string;
  rateLimited?: boolean;
  retryAfterSeconds?: number;
  rateLimit?: {
    remaining?: number;
    limit?: number;
    retry_after_seconds?: number;
  } | null;
}

interface ParsedChatMessage extends LocalAiMessageRecord {
  quickReplies: string[];
  suggestedAction: AiSuggestedAction | null;
}

export type HydratedAiMessage = ParsedChatMessage;

const CLIENT_EDGE_TIMEOUT_MS = 52_000;

async function invokeGeminiEdge(body: Record<string, unknown>): Promise<{
  ok: boolean;
  envelope: EdgeEnvelope | null;
  statusCode: number;
  errorMessage: string | null;
}> {
  const isOnline = useAuthStore.getState().isOnline;
  if (!isOnline) {
    return {
      ok: false,
      envelope: null,
      statusCode: 0,
      errorMessage: 'You are currently offline.',
    };
  }

  try {
    const { data, error } = await supabase.functions.invoke<EdgeEnvelope>('gemini-assistant', {
      body,
      timeout: CLIENT_EDGE_TIMEOUT_MS,
    });

    if (error) {
      // Extract HTTP status and body if FunctionsHttpError carries a response
      let statusCode = 502;
      let parsedError: EdgeEnvelope | null = null;
      const errWithContext = error as {
        name?: string;
        message?: string;
        context?: { status?: number; json?: () => Promise<EdgeEnvelope> };
      };
      if (errWithContext.context?.status) {
        statusCode = errWithContext.context.status;
      }
      if (errWithContext.context?.json) {
        try {
          parsedError = await errWithContext.context.json();
        } catch {
          parsedError = null;
        }
      }
      const rawMessage = parsedError?.error || errWithContext.message || '';
      const isTimeout =
        statusCode === 504 ||
        errWithContext.name === 'AbortError' ||
        /abort|timed out|timeout/i.test(rawMessage);
      return {
        ok: false,
        envelope: parsedError,
        statusCode: isTimeout ? 504 : statusCode,
        errorMessage: isTimeout
          ? 'Gemini AI took too long to respond. Please try again.'
          : rawMessage || 'Gemini AI could not be reached right now.',
      };
    }

    const envelope = (data ?? null) as EdgeEnvelope | null;
    if (envelope?.rateLimit?.remaining !== undefined) {
      useAiStore.getState().setRateLimitStatus(null, envelope.rateLimit.remaining);
    }

    return {
      ok: true,
      envelope,
      statusCode: 200,
      errorMessage: envelope?.error ?? null,
    };
  } catch (err) {
    const rawMessage = err instanceof Error ? err.message : '';
    const isTimeout =
      (err instanceof Error && err.name === 'AbortError') ||
      /abort|timed out|timeout/i.test(rawMessage);
    return {
      ok: false,
      envelope: null,
      statusCode: isTimeout ? 504 : 0,
      errorMessage: isTimeout
        ? 'Gemini AI took too long to respond. Please try again.'
        : rawMessage || 'Network error calling Gemini AI.',
    };
  }
}

export function hydrateAiMessage(record: LocalAiMessageRecord): HydratedAiMessage {
  let quickReplies: string[] = [];
  let suggestedAction: AiSuggestedAction | null = null;

  if (record.quick_replies_json) {
    try {
      const parsed = JSON.parse(record.quick_replies_json);
      if (Array.isArray(parsed)) {
        quickReplies = parsed.filter((item): item is string => typeof item === 'string');
      }
    } catch {
      quickReplies = [];
    }
  }

  if (record.suggested_action_json) {
    try {
      const parsed = JSON.parse(record.suggested_action_json);
      if (parsed && typeof parsed === 'object' && typeof parsed.label === 'string') {
        suggestedAction = parsed as AiSuggestedAction;
      }
    } catch {
      suggestedAction = null;
    }
  }

  return {
    ...record,
    quickReplies,
    suggestedAction,
  };
}

export async function listAiConversationsLocal(
  userId: string
): Promise<LocalAiConversationRecord[]> {
  return localTravelStore.listAiConversations(userId);
}

export async function listAiMessagesLocal(conversationId: string): Promise<HydratedAiMessage[]> {
  const rows = await localTravelStore.listAiMessages(conversationId);
  return rows.map(hydrateAiMessage);
}

export async function deleteAiConversationLocal(
  userId: string,
  conversationId: string
): Promise<void> {
  await localTravelStore.deleteAiConversation(userId, conversationId);
}

export async function listAiSavedPlansLocal(
  userId: string,
  planType?: LocalAiPlanType
): Promise<LocalAiSavedPlanRecord[]> {
  return localTravelStore.listAiSavedPlans(userId, planType);
}

export async function deleteAiSavedPlanLocal(userId: string, planId: string): Promise<void> {
  await localTravelStore.deleteAiSavedPlan(userId, planId);
}

/**
 * Sends a multi-turn message to the Gemini AI travel chatbot, persisting both the user
 * prompt and assistant reply locally in SQLite v5 for offline viewing.
 */
export async function sendAiChatMessage(params: {
  userId: string;
  conversationId: string | null;
  tripId: string | null;
  message: string;
  tripContext?: SanitizedTripAiContext | null;
  profileContext?: SanitizedProfileAiContext | null;
}): Promise<{
  conversation: LocalAiConversationRecord;
  userMessage: HydratedAiMessage;
  assistantMessage: HydratedAiMessage;
  result: AiServiceResult<AiChatResponse>;
}> {
  const validated = aiChatInputSchema.parse({ message: params.message });
  const now = new Date().toISOString();
  const conversationId = params.conversationId || generateUuid();

  const existingConversations = await localTravelStore.listAiConversations(params.userId);
  const existingConv = existingConversations.find((c) => c.id === conversationId);

  const conversation: LocalAiConversationRecord = existingConv
    ? {
        ...existingConv,
        trip_id: params.tripId ?? existingConv.trip_id,
        updated_at: now,
      }
    : {
        id: conversationId,
        user_id: params.userId,
        trip_id: params.tripId,
        title:
          validated.message.length > 48
            ? `${validated.message.slice(0, 46).trim()}…`
            : validated.message,
        created_at: now,
        updated_at: now,
      };

  const priorMessages = existingConv
    ? await localTravelStore.listAiMessages(conversationId)
    : [];

  const userRecord: LocalAiMessageRecord = {
    id: generateUuid(),
    conversation_id: conversationId,
    user_id: params.userId,
    role: 'user',
    content: validated.message,
    quick_replies_json: null,
    suggested_action_json: null,
    model: null,
    cached: false,
    created_at: now,
  };

  await localTravelStore.upsertAiConversation(conversation);
  await localTravelStore.appendAiMessage(userRecord);

  const isOnline = useAuthStore.getState().isOnline;
  let result: AiServiceResult<AiChatResponse>;

  if (!isOnline) {
    const fallback = buildOfflineFallbackChatReply({
      message: validated.message,
      tripContext: params.tripContext,
      reason: 'offline',
    });
    result = {
      data: fallback,
      source: 'offline_smart',
      model: 'offline-smart-guide',
      configured: true,
      rateLimited: false,
      retryAfterSeconds: null,
      notice: 'You are offline — showing offline guide options until connection returns.',
    };
  } else {
    const history = priorMessages.slice(-10).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    const call = await invokeGeminiEdge({
      action: 'chat',
      message: validated.message,
      history,
      tripContext: params.tripContext ?? undefined,
      profileContext: params.profileContext ?? undefined,
    });

    if (call.statusCode === 429 || call.envelope?.rateLimited) {
      const retryAfter = call.envelope?.retryAfterSeconds ?? 60;
      useAiStore.getState().setRateLimitStatus(retryAfter, 0);
      const replyData: AiChatResponse = {
        reply: `Whoa, fast explorer! You've hit the short-term AI rate limit. Give me about ${retryAfter}s to cool down, and we'll continue right where we left off.`,
        quickReplies: ['Try again in a moment', 'Open offline itinerary starter'],
        suggestedAction: null,
      };
      result = {
        data: replyData,
        source: 'offline_smart',
        model: 'rate-limit-guard',
        configured: true,
        rateLimited: true,
        retryAfterSeconds: retryAfter,
        notice: call.errorMessage || `Rate limit reached. Retry in ${retryAfter}s.`,
      };
    } else if (call.ok && call.envelope?.configured === false) {
      const fallback = buildOfflineFallbackChatReply({
        message: validated.message,
        tripContext: params.tripContext,
        reason: 'unconfigured',
      });
      result = {
        data: fallback,
        source: 'offline_smart',
        model: 'offline-smart-guide',
        configured: false,
        rateLimited: false,
        retryAfterSeconds: null,
        notice:
          'Add GEMINI_API_KEY in Supabase Edge Function Secrets to unlock live Gemini AI responses.',
      };
    } else if (call.ok && call.envelope?.data) {
      const parsed = aiChatResponseSchema.parse(call.envelope.data);
      result = {
        data: parsed,
        source: call.envelope.cached ? 'gemini_cached' : 'gemini_live',
        model: call.envelope.model || 'gemini-3.5-flash-lite',
        configured: true,
        rateLimited: false,
        retryAfterSeconds: null,
        notice: null,
      };
    } else {
      throw new Error(call.errorMessage || 'Unable to get a reply from Gemini AI right now.');
    }
  }

  const replyTimestamp = new Date(Date.now() + 1).toISOString();
  const assistantRecord: LocalAiMessageRecord = {
    id: generateUuid(),
    conversation_id: conversationId,
    user_id: params.userId,
    role: 'assistant',
    content: result.data.reply,
    quick_replies_json:
      result.data.quickReplies.length > 0 ? JSON.stringify(result.data.quickReplies) : null,
    suggested_action_json: result.data.suggestedAction
      ? JSON.stringify(result.data.suggestedAction)
      : null,
    model: result.model,
    cached: result.source === 'gemini_cached',
    created_at: replyTimestamp,
  };

  await localTravelStore.appendAiMessage(assistantRecord);
  const updatedConversation: LocalAiConversationRecord = {
    ...conversation,
    updated_at: replyTimestamp,
  };
  await localTravelStore.upsertAiConversation(updatedConversation);

  return {
    conversation: updatedConversation,
    userMessage: hydrateAiMessage(userRecord),
    assistantMessage: hydrateAiMessage(assistantRecord),
    result,
  };
}

/**
 * Generates a structured day-by-day itinerary via Gemini AI (or Offline Smart Planner when
 * offline / unconfigured) and saves it locally in SQLite v5 for offline review.
 */
export async function generateAiItinerary(params: {
  userId: string;
  tripId?: string | null;
  input: AiItineraryInput;
  tripContext?: SanitizedTripAiContext | null;
  profileContext?: SanitizedProfileAiContext | null;
}): Promise<AiServiceResult<AiItineraryPlan>> {
  const validated = aiItineraryInputSchema.parse(params.input);
  const isOnline = useAuthStore.getState().isOnline;

  let result: AiServiceResult<AiItineraryPlan>;

  if (!isOnline) {
    const fallback = buildOfflineFallbackItinerary({
      destination: validated.destination,
      days: validated.days,
      travelers: validated.travelers,
      currency: validated.currency,
      budgetAmount: validated.budgetAmount,
      pace: validated.pace,
      interests: validated.interests,
    });
    result = {
      data: fallback,
      source: 'offline_smart',
      model: 'offline-smart-planner',
      configured: true,
      rateLimited: false,
      retryAfterSeconds: null,
      notice: 'Generated with Offline Smart Planner. Reconnect for live Gemini AI customization.',
    };
  } else {
    const call = await invokeGeminiEdge({
      action: 'generate_itinerary',
      ...validated,
      tripContext: params.tripContext ?? undefined,
      profileContext: params.profileContext ?? undefined,
    });

    if (call.statusCode === 429 || call.envelope?.rateLimited) {
      const retryAfter = call.envelope?.retryAfterSeconds ?? 60;
      useAiStore.getState().setRateLimitStatus(retryAfter, 0);
      throw new Error(
        `AI itinerary limit reached. Please wait ${retryAfter}s before generating another plan.`
      );
    }

    if (call.ok && call.envelope?.configured === false) {
      const fallback = buildOfflineFallbackItinerary({
        destination: validated.destination,
        days: validated.days,
        travelers: validated.travelers,
        currency: validated.currency,
        budgetAmount: validated.budgetAmount,
        pace: validated.pace,
        interests: validated.interests,
      });
      result = {
        data: fallback,
        source: 'offline_smart',
        model: 'offline-smart-planner',
        configured: false,
        rateLimited: false,
        retryAfterSeconds: null,
        notice:
          'Using Smart Starter Planner — set GEMINI_API_KEY in Supabase Edge Function Secrets for live Gemini AI itineraries.',
      };
    } else if (call.ok && call.envelope?.data) {
      const parsed = aiItineraryPlanSchema.parse(call.envelope.data);
      result = {
        data: parsed,
        source: call.envelope.cached ? 'gemini_cached' : 'gemini_live',
        model: call.envelope.model || 'gemini-3.5-flash-lite',
        configured: true,
        rateLimited: false,
        retryAfterSeconds: null,
        notice: call.envelope.cached ? 'Loaded instantly from shared Taravel AI cache.' : null,
      };
    } else {
      throw new Error(call.errorMessage || 'Could not generate itinerary right now.');
    }
  }

  const now = new Date().toISOString();
  const savedPlanId = generateUuid();
  await localTravelStore.upsertAiSavedPlan({
    id: savedPlanId,
    user_id: params.userId,
    trip_id: params.tripId ?? null,
    plan_type: 'itinerary',
    title: result.data.tripTitle,
    destination: result.data.destination,
    currency: result.data.currency,
    payload_json: JSON.stringify(result.data),
    model: result.model,
    cached: result.source === 'gemini_cached',
    created_at: now,
    updated_at: now,
  });

  return { ...result, savedPlanId };
}

/**
 * Generates personalized destination recommendations via Gemini AI (respecting Visited PH
 * passport exclusions) with shared Postgres caching and offline smart fallback.
 */
export async function generateAiDestinationRecommendations(params: {
  userId: string;
  input: AiDestinationInput;
  visitedProvinceCodes?: readonly string[];
  profileContext?: SanitizedProfileAiContext | null;
}): Promise<AiServiceResult<AiDestinationRecommendations>> {
  const validated = aiDestinationInputSchema.parse(params.input);
  const isOnline = useAuthStore.getState().isOnline;

  let result: AiServiceResult<AiDestinationRecommendations>;

  if (!isOnline) {
    const fallback = buildOfflineFallbackDestinations({
      scope: validated.scope,
      vibes: validated.vibes,
      days: validated.days,
      travelers: validated.travelers,
      currency: validated.currency,
      budgetAmount: validated.budgetAmount,
      excludeVisited: validated.excludeVisited,
      visitedProvinceCodes: params.visitedProvinceCodes,
    });
    result = {
      data: fallback,
      source: 'offline_smart',
      model: 'offline-smart-scout',
      configured: true,
      rateLimited: false,
      retryAfterSeconds: null,
      notice: 'Showing Offline Smart Destination Picks. Reconnect for live Gemini scouting.',
    };
  } else {
    const call = await invokeGeminiEdge({
      action: 'recommend_destinations',
      ...validated,
      visitedProvinceCodes: validated.excludeVisited ? (params.visitedProvinceCodes ?? []) : [],
      profileContext: params.profileContext ?? undefined,
    });

    if (call.statusCode === 429 || call.envelope?.rateLimited) {
      const retryAfter = call.envelope?.retryAfterSeconds ?? 60;
      useAiStore.getState().setRateLimitStatus(retryAfter, 0);
      throw new Error(`Destination scout rate limit reached. Please wait ${retryAfter}s.`);
    }

    if (call.ok && call.envelope?.configured === false) {
      const fallback = buildOfflineFallbackDestinations({
        scope: validated.scope,
        vibes: validated.vibes,
        days: validated.days,
        travelers: validated.travelers,
        currency: validated.currency,
        budgetAmount: validated.budgetAmount,
        excludeVisited: validated.excludeVisited,
        visitedProvinceCodes: params.visitedProvinceCodes,
      });
      result = {
        data: fallback,
        source: 'offline_smart',
        model: 'offline-smart-scout',
        configured: false,
        rateLimited: false,
        retryAfterSeconds: null,
        notice:
          'Showing Curated Smart Picks — set GEMINI_API_KEY in Supabase Secrets for live Gemini AI scouting.',
      };
    } else if (call.ok && call.envelope?.data) {
      const parsed = aiDestinationRecommendationsSchema.parse(call.envelope.data);
      result = {
        data: parsed,
        source: call.envelope.cached ? 'gemini_cached' : 'gemini_live',
        model: call.envelope.model || 'gemini-3.5-flash-lite',
        configured: true,
        rateLimited: false,
        retryAfterSeconds: null,
        notice: call.envelope.cached ? 'Served instantly from shared Taravel AI cache.' : null,
      };
    } else {
      throw new Error(call.errorMessage || 'Could not fetch destination recommendations.');
    }
  }

  const now = new Date().toISOString();
  const savedPlanId = generateUuid();
  await localTravelStore.upsertAiSavedPlan({
    id: savedPlanId,
    user_id: params.userId,
    trip_id: null,
    plan_type: 'destinations',
    title: `${validated.scope.replace('_', ' ')} picks · ${validated.days}d`,
    destination: result.data.recommendations[0]?.name ?? null,
    currency: result.data.currency,
    payload_json: JSON.stringify(result.data),
    model: result.model,
    cached: result.source === 'gemini_cached',
    created_at: now,
    updated_at: now,
  });

  return { ...result, savedPlanId };
}

/**
 * Generates structured budget allocations, feasibility assessment, money-saving tips,
 * and smart swaps via Gemini AI with instant offline smart fallback.
 */
export async function generateAiBudgetSuggestions(params: {
  userId: string;
  tripId?: string | null;
  input: AiBudgetInput;
  tripContext?: SanitizedTripAiContext | null;
  profileContext?: SanitizedProfileAiContext | null;
}): Promise<AiServiceResult<AiBudgetSuggestions>> {
  const validated = aiBudgetInputSchema.parse(params.input);
  const isOnline = useAuthStore.getState().isOnline;

  let result: AiServiceResult<AiBudgetSuggestions>;

  if (!isOnline) {
    const fallback = buildOfflineFallbackBudget({
      destination: validated.destination,
      days: validated.days,
      travelers: validated.travelers,
      currency: validated.currency,
      totalBudgetAmount: validated.totalBudgetAmount,
      comfortTier: validated.comfortTier,
      currentSpentAmount: validated.currentSpentAmount,
    });
    result = {
      data: fallback,
      source: 'offline_smart',
      model: 'offline-budget-coach',
      configured: true,
      rateLimited: false,
      retryAfterSeconds: null,
      notice: 'Built with Offline Smart Budget Coach. Reconnect for live Gemini pricing advice.',
    };
  } else {
    const call = await invokeGeminiEdge({
      action: 'budget_suggestions',
      ...validated,
      tripContext: params.tripContext ?? undefined,
      profileContext: params.profileContext ?? undefined,
    });

    if (call.statusCode === 429 || call.envelope?.rateLimited) {
      const retryAfter = call.envelope?.retryAfterSeconds ?? 60;
      useAiStore.getState().setRateLimitStatus(retryAfter, 0);
      throw new Error(`Budget coach rate limit reached. Please wait ${retryAfter}s.`);
    }

    if (call.ok && call.envelope?.configured === false) {
      const fallback = buildOfflineFallbackBudget({
        destination: validated.destination,
        days: validated.days,
        travelers: validated.travelers,
        currency: validated.currency,
        totalBudgetAmount: validated.totalBudgetAmount,
        comfortTier: validated.comfortTier,
        currentSpentAmount: validated.currentSpentAmount,
      });
      result = {
        data: fallback,
        source: 'offline_smart',
        model: 'offline-budget-coach',
        configured: false,
        rateLimited: false,
        retryAfterSeconds: null,
        notice:
          'Showing Smart Budget Blueprint — set GEMINI_API_KEY in Supabase Secrets for live Gemini AI tips.',
      };
    } else if (call.ok && call.envelope?.data) {
      const parsed = aiBudgetSuggestionsSchema.parse(call.envelope.data);
      result = {
        data: parsed,
        source: call.envelope.cached ? 'gemini_cached' : 'gemini_live',
        model: call.envelope.model || 'gemini-3.5-flash-lite',
        configured: true,
        rateLimited: false,
        retryAfterSeconds: null,
        notice: call.envelope.cached ? 'Served instantly from shared Taravel AI cache.' : null,
      };
    } else {
      throw new Error(call.errorMessage || 'Could not generate budget suggestions.');
    }
  }

  const now = new Date().toISOString();
  const savedPlanId = generateUuid();
  await localTravelStore.upsertAiSavedPlan({
    id: savedPlanId,
    user_id: params.userId,
    trip_id: params.tripId ?? null,
    plan_type: 'budget',
    title: `${result.data.destination} Budget Plan`,
    destination: result.data.destination,
    currency: result.data.currency,
    payload_json: JSON.stringify(result.data),
    model: result.model,
    cached: result.source === 'gemini_cached',
    created_at: now,
    updated_at: now,
  });

  return { ...result, savedPlanId };
}

/**
 * Applies selected stops from an AI-generated itinerary directly into an existing trip
 * offline-first (persisting to SQLite + queueing for PowerSync/Supabase sync).
 */
export async function applyGeneratedItineraryToTripOfflineFirst(params: {
  userId: string;
  trip: LocalTripRecord;
  plan: AiItineraryPlan;
  selectedStopKeys?: ReadonlySet<string> | null;
  mode: 'append' | 'replace_uncompleted';
}): Promise<{ addedCount: number; removedCount: number }> {
  let removedCount = 0;

  if (params.mode === 'replace_uncompleted') {
    const existing = await localTravelStore.listItineraryItems(params.trip.id);
    for (const item of existing) {
      if (!item.is_completed && !item.deleted_at) {
        await deleteItineraryItemOfflineFirst(params.userId, item.id);
        removedCount += 1;
      }
    }
  }

  const stopInputs = mapGeneratedItineraryToStopInputs(params.plan, {
    tripStartDate: params.trip.start_date,
    tripEndDate: params.trip.end_date,
    selectedKeys: params.selectedStopKeys,
  });

  for (const input of stopInputs) {
    await createItineraryItemOfflineFirst(params.userId, params.trip.id, input);
  }

  return { addedCount: stopInputs.length, removedCount };
}

/**
 * Creates a brand-new trip pre-populated with all selected stops from an AI-generated itinerary,
 * offline-first.
 */
export async function createTripWithAiItineraryOfflineFirst(params: {
  userId: string;
  plan: AiItineraryPlan;
  travelersCount: number;
  selectedStopKeys?: ReadonlySet<string> | null;
}): Promise<{ trip: LocalTripRecord; addedCount: number }> {
  const daysCount = Math.max(1, params.plan.days.length);
  const { startDate, endDate } = suggestDefaultTripDates(undefined, daysCount, 14);

  const trip = await createTripOfflineFirst(params.userId, {
    title: params.plan.tripTitle.slice(0, 120),
    destination: params.plan.destination.slice(0, 160),
    destination_region: params.plan.region.slice(0, 120),
    destination_country: params.plan.country.slice(0, 120) || 'Philippines',
    start_date: startDate,
    end_date: endDate,
    cover_theme: params.plan.coverTheme,
    cover_emoji: params.plan.coverEmoji,
    currency: params.plan.currency,
    travelers_count: Math.max(1, Math.min(30, params.travelersCount || 2)),
    notes: params.plan.summary.slice(0, 1200),
  });

  const { addedCount } = await applyGeneratedItineraryToTripOfflineFirst({
    userId: params.userId,
    trip,
    plan: params.plan,
    selectedStopKeys: params.selectedStopKeys,
    mode: 'append',
  });

  return { trip, addedCount };
}

/**
 * Applies AI budget suggestions directly to an existing trip's Sprint 6 budget caps offline-first.
 */
export async function applyAiBudgetToTripOfflineFirst(params: {
  userId: string;
  tripId: string;
  currency: string;
  suggestions: AiBudgetSuggestions;
}): Promise<{ overallLimitCents: number }> {
  const normalized = normalizeAiBudgetAllocations(params.suggestions);
  await saveTripBudgetPlanOfflineFirst(
    params.userId,
    params.tripId,
    params.currency,
    {
      overallLimitCents: normalized.overallLimitCents,
      alertThresholdPct: 80,
      categoryLimits: normalized.categoryLimitsCents,
    }
  );
  return { overallLimitCents: normalized.overallLimitCents };
}
