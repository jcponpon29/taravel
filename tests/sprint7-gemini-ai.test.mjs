import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import {
  CURRENT_SQLITE_SCHEMA_VERSION,
  runSqliteMigrations,
} from '../src/database/sqlite-migrations.ts';
import {
  buildAiStopSelectionKey,
  buildOfflineFallbackBudget,
  buildOfflineFallbackChatReply,
  buildOfflineFallbackDestinations,
  buildOfflineFallbackItinerary,
  buildSanitizedProfileContext,
  buildSanitizedTripContext,
  mapGeneratedItineraryToStopInputs,
  normalizeAiBudgetAllocations,
} from '../src/features/ai/ai-utils.ts';
import {
  aiBudgetInputSchema,
  aiBudgetSuggestionsSchema,
  aiChatInputSchema,
  aiChatResponseSchema,
  aiDestinationInputSchema,
  aiDestinationRecommendationsSchema,
  aiItineraryInputSchema,
  aiItineraryPlanSchema,
} from '../src/features/ai/schemas.ts';

const REPO_ROOT = process.cwd();

function collectTsFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTsFiles(full));
    } else if (entry.isFile() && /\.(ts|tsx|js|jsx)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

describe('Sprint 7 — Gemini AI Zod schemas & coercion', () => {
  it('validates chat, itinerary, destination, and budget request inputs', () => {
    assert.equal(aiChatInputSchema.safeParse({ message: '   ' }).success, false);
    assert.equal(aiChatInputSchema.safeParse({ message: 'Best Siargao cafés?' }).success, true);

    assert.equal(
      aiItineraryInputSchema.safeParse({
        destination: 'El Nido, Palawan',
        days: 4,
        travelers: 2,
        currency: 'PHP',
        budgetAmount: 28000,
        pace: 'balanced',
        interests: ['beach', 'food'],
      }).success,
      true
    );
    assert.equal(
      aiItineraryInputSchema.safeParse({
        destination: 'X',
        days: 20,
        travelers: 1,
      }).success,
      false
    );

    assert.equal(
      aiDestinationInputSchema.safeParse({
        scope: 'philippines',
        vibes: ['beach', 'hidden_gems'],
        days: 4,
        travelers: 2,
        currency: 'PHP',
        excludeVisited: true,
      }).success,
      true
    );

    assert.equal(
      aiBudgetInputSchema.safeParse({
        destination: 'Boracay',
        days: 4,
        travelers: 3,
        currency: 'PHP',
        totalBudgetAmount: 35000,
        comfortTier: 'smart_value',
      }).success,
      true
    );
  });

  it('coerces structured Gemini outputs cleanly into strict Taravel domain values', () => {
    const chat = aiChatResponseSchema.parse({
      reply: 'Try Sugba Lagoon early at 7:30 AM before boats arrive.',
      quickReplies: ['Build a 4-day Siargao plan', 'Estimate daily budget'],
      suggestedAction: {
        type: 'generate_itinerary',
        label: 'Build Siargao itinerary',
        destination: 'Siargao',
        days: 4,
      },
    });
    assert.equal(chat.suggestedAction?.type, 'generate_itinerary');
    assert.equal(chat.quickReplies.length, 2);

    const itinerary = aiItineraryPlanSchema.parse({
      tripTitle: 'Siargao Surf & Lagoons',
      destination: 'Siargao',
      region: 'Surigao del Norte',
      country: 'Philippines',
      coverEmoji: '🌊',
      coverTheme: 'lagoon',
      summary: 'Laid-back island itinerary.',
      currency: 'PHP',
      estimatedTotalCost: 24000,
      days: [
        {
          dayNumber: 1,
          theme: 'Arrival & Cloud 9',
          stops: [
            {
              startTime: '9:5',
              title: 'Morning Coffee',
              category: 'cafe',
              locationName: 'General Luna',
              notes: 'Great espresso',
              estimatedCost: 450,
            },
            {
              startTime: '17:00',
              title: 'Cloud 9 Boardwalk',
              category: 'viewpoint',
              locationName: 'Cloud 9',
              notes: 'Sunset surf watch',
              estimatedCost: 100,
            },
          ],
        },
      ],
      packingTips: ['Reef-safe sunscreen'],
      localTips: ['Rent a scooter with helmet'],
    });
    assert.equal(itinerary.days[0].stops[0].category, 'food');
    assert.equal(itinerary.days[0].stops[0].startTime, '09:00');
    assert.equal(itinerary.days[0].stops[1].category, 'sightseeing');

    const destinations = aiDestinationRecommendationsSchema.parse({
      summary: 'Top picks for beach lovers.',
      currency: 'PHP',
      recommendations: [
        {
          name: 'Siquijor',
          region: 'Negros Island Region',
          country: 'Philippines',
          provinceCode: 'PH-SIG',
          emoji: '💎',
          coverTheme: 'lagoon',
          matchScore: 95,
          tagline: 'Mystical island waterfalls and calm reefs',
          whyItFits: 'Fits budget and avoids visited provinces.',
          bestTimeToVisit: 'Dec – May',
          idealDays: 4,
          estimatedDailyCost: 4400,
          estimatedTotalCost: 17600,
          budgetTier: 'shoestring',
          highlights: ['Cambugahay Falls', 'Paliton Beach', 'Salagdoong Cliff'],
          mustTryFood: 'Native tablea & fresh grilled fish',
        },
      ],
    });
    assert.equal(destinations.recommendations[0].provinceCode, 'PH-SIG');

    const budget = aiBudgetSuggestionsSchema.parse({
      destination: 'El Nido',
      currency: 'PHP',
      feasibilityStatus: 'tight',
      headline: 'Doable with joiner tours',
      summary: 'Prioritize shared Tour A/C and boutique inns.',
      recommendedTotalAmount: 25000,
      perPersonPerDayAmount: 3125,
      categoryAllocations: [
        { category: 'accommodation', suggestedAmount: 8000, sharePct: 32, rationale: 'Town inn' },
        { category: 'food', suggestedAmount: 6000, sharePct: 24, rationale: 'Local eateries' },
      ],
      moneySavingTips: [
        {
          title: 'Join shared island tours',
          category: 'tours',
          estimatedSavingsAmount: 3500,
          advice: 'Book standard joiner boats.',
        },
      ],
      smartSwaps: [],
      budgetFriendlyAlternatives: [],
    });
    assert.equal(budget.categoryAllocations[0].category, 'stay');
    assert.equal(budget.moneySavingTips[0].category, 'activities');
  });
});

describe('Sprint 7 — Context sanitization, itinerary mapping & budget normalization', () => {
  it('builds compact PII-free trip and profile contexts', () => {
    const tripCtx = buildSanitizedTripContext({
      trip: {
        title: 'Palawan Escape',
        destination: 'El Nido',
        destination_region: 'Palawan',
        destination_country: 'Philippines',
        start_date: '2026-12-25',
        end_date: '2026-12-28',
        travelers_count: 3,
        currency: 'php',
      },
      stops: [
        { title: 'Big Lagoon Tour', is_completed: true, deleted_at: null },
        { title: 'Deleted Stop', is_completed: false, deleted_at: '2026-12-22T00:00:00Z' },
      ],
      totalSpentCents: 450000,
      overallBudgetCents: 3000000,
      categorySpendCents: { food: 150000, activities: 300000 },
    });

    assert.equal(tripCtx.daysCount, 4);
    assert.equal(tripCtx.currency, 'PHP');
    assert.equal(tripCtx.totalStops, 1);
    assert.equal(tripCtx.completedStops, 1);
    assert.deepEqual(tripCtx.existingStopTitles, ['Big Lagoon Tour']);
    assert.ok(tripCtx.categorySpendSummary?.includes('Food: 1500'));
    assert.equal('owner_id' in tripCtx, false);

    const profileCtx = buildSanitizedProfileContext({
      homeCity: 'Quezon City',
      homeCountry: 'Philippines',
      preferredCurrency: 'php',
      travelStyles: ['beach', 'foodie'],
      visitedProvincesCount: 14,
    });
    assert.equal(profileCtx.homeBase, 'Quezon City, Philippines');
    assert.equal(profileCtx.preferredCurrency, 'PHP');
    assert.equal(profileCtx.visitedProvincesCount, 14);
  });

  it('maps generated itinerary days to exact trip dates, filters unselected stops, and unschedules overflow days', () => {
    const plan = buildOfflineFallbackItinerary({
      destination: 'Siargao',
      days: 4,
      travelers: 2,
      currency: 'PHP',
      budgetAmount: 24000,
      pace: 'balanced',
    });

    const selected = new Set([
      buildAiStopSelectionKey(1, 0),
      buildAiStopSelectionKey(2, 0),
      buildAiStopSelectionKey(4, 0),
    ]);

    // Target trip is only 2 days long -> Day 4 overflows to unscheduled (null)
    const inputs = mapGeneratedItineraryToStopInputs(plan, {
      tripStartDate: '2027-01-10',
      tripEndDate: '2027-01-11',
      selectedKeys: selected,
    });

    assert.equal(inputs.length, 3);
    assert.equal(inputs[0].day_date, '2027-01-10');
    assert.equal(inputs[1].day_date, '2027-01-11');
    assert.equal(inputs[2].day_date, null);
    assert.ok(inputs[0].notes.includes('Tip:'));
  });

  it('normalizes AI budget allocations across all 8 expense categories with exact integer-cent conservation', () => {
    const budget = aiBudgetSuggestionsSchema.parse({
      destination: 'Boracay',
      currency: 'PHP',
      feasibilityStatus: 'comfortable',
      headline: 'Great fit',
      summary: 'Balanced plan',
      recommendedTotalAmount: 25000.33,
      perPersonPerDayAmount: 3125,
      categoryAllocations: [
        { category: 'food', suggestedAmount: 7000, sharePct: 28, rationale: 'Dining' },
        { category: 'stay', suggestedAmount: 10000, sharePct: 40, rationale: 'Station 2 hotel' },
        { category: 'activities', suggestedAmount: 3000, sharePct: 12, rationale: 'Sailing' },
      ],
      moneySavingTips: [],
      smartSwaps: [],
      budgetFriendlyAlternatives: [],
    });

    const normalized = normalizeAiBudgetAllocations(budget);
    assert.equal(normalized.allocations.length, 8);
    const sumCents = Object.values(normalized.categoryLimitsCents).reduce(
      (sum, val) => sum + (val ?? 0),
      0
    );
    assert.equal(sumCents, normalized.overallLimitCents);
    assert.equal(normalized.overallLimitCents, 2500033);
  });
});

describe('Sprint 7 — Offline smart fallbacks', () => {
  it('excludes already-visited Philippine provinces in offline destination recommendations', () => {
    const result = buildOfflineFallbackDestinations({
      scope: 'philippines',
      vibes: ['beach', 'nature'],
      days: 4,
      travelers: 2,
      currency: 'PHP',
      budgetAmount: 25000,
      excludeVisited: true,
      visitedProvinceCodes: ['PH-SUN', 'PH-PLW'],
    });

    assert.equal(result.recommendations.length, 4);
    assert.ok(result.recommendations.every((r) => r.provinceCode !== 'PH-SUN'));
    assert.ok(result.recommendations.every((r) => r.provinceCode !== 'PH-PLW'));
  });

  it('generates valid offline fallback itinerary, budget plan, and chat guidance', () => {
    const itin = buildOfflineFallbackItinerary({
      destination: 'Baguio',
      days: 3,
      travelers: 2,
      currency: 'PHP',
      pace: 'relaxed',
    });
    assert.equal(itin.days.length, 3);
    assert.ok(itin.days.every((d) => d.stops.length >= 3));

    const tightBudget = buildOfflineFallbackBudget({
      destination: 'Tokyo',
      days: 5,
      travelers: 2,
      currency: 'PHP',
      totalBudgetAmount: 30000,
      comfortTier: 'smart_value',
    });
    assert.equal(tightBudget.feasibilityStatus, 'tight');
    assert.equal(tightBudget.categoryAllocations.length, 8);

    const stretchBudget = buildOfflineFallbackBudget({
      destination: 'Tokyo',
      days: 5,
      travelers: 2,
      currency: 'PHP',
      totalBudgetAmount: 20000,
      comfortTier: 'smart_value',
    });
    assert.equal(stretchBudget.feasibilityStatus, 'stretch');

    const reply = buildOfflineFallbackChatReply({
      message: 'Where should I eat?',
      reason: 'offline',
    });
    assert.ok(reply.reply.toLowerCase().includes('offline'));
    assert.ok(reply.quickReplies.length > 0);
  });
});

describe('Sprint 7 — SQLite v5 migrations, security & architecture contracts', () => {
  it('migrates SQLite cleanly from v0 to v5 with AI offline tables and idempotent rerun', async () => {
    let userVersion = 0;
    const executedSql = [];
    const fakeDb = {
      async execAsync(sql) {
        executedSql.push(sql);
        const match = /PRAGMA user_version = (\d+)/.exec(sql);
        if (match) {
          userVersion = Number(match[1]);
        }
      },
      async getFirstAsync(sql) {
        if (sql.includes('PRAGMA user_version')) {
          return { user_version: userVersion };
        }
        return null;
      },
      async getAllAsync() {
        return [];
      },
    };

    const finalVersion = await runSqliteMigrations(fakeDb);
    assert.equal(finalVersion, CURRENT_SQLITE_SCHEMA_VERSION);
    assert.equal(finalVersion, 5);
    assert.ok(executedSql.some((s) => s.includes('CREATE TABLE IF NOT EXISTS local_ai_conversations')));
    assert.ok(executedSql.some((s) => s.includes('CREATE TABLE IF NOT EXISTS local_ai_messages')));
    assert.ok(executedSql.some((s) => s.includes('CREATE TABLE IF NOT EXISTS local_ai_saved_plans')));

    const countBefore = executedSql.length;
    const rerunVersion = await runSqliteMigrations(fakeDb);
    assert.equal(rerunVersion, 5);
    assert.equal(executedSql.length, countBefore + 1);
  });

  it('enforces backend-only GEMINI_API_KEY security, rate limiting, caching, and model fallback', () => {
    const srcFiles = collectTsFiles(path.join(REPO_ROOT, 'src'));
    for (const file of srcFiles) {
      const content = fs.readFileSync(file, 'utf8');
      assert.equal(
        content.includes('EXPO_PUBLIC_GEMINI_API_KEY'),
        false,
        `Client file ${file} must never reference EXPO_PUBLIC_GEMINI_API_KEY`
      );
      assert.equal(
        content.includes('generativelanguage.googleapis.com'),
        false,
        `Client file ${file} must never call Gemini directly; must use gemini-assistant Edge Function`
      );
    }

    const edgeFn = fs.readFileSync(
      path.join(REPO_ROOT, 'supabase/functions/gemini-assistant/index.ts'),
      'utf8'
    );
    assert.ok(edgeFn.includes("Deno.env.get('GEMINI_API_KEY')"));
    assert.ok(edgeFn.includes('userClient.auth.getUser()'));
    assert.ok(edgeFn.includes('check_and_increment_rate_limit'));
    assert.ok(edgeFn.includes('ai_response_cache'));
    assert.ok(edgeFn.includes('ai_usage_logs'));
    assert.ok(edgeFn.includes("'gemini-3.8-flash'"));
    assert.ok(edgeFn.includes("'gemini-3.5-flash-lite'"));
    assert.ok(edgeFn.includes("thinkingLevel: 'MINIMAL'"));
    assert.ok(edgeFn.includes('getThinkingConfigsForModel'));
    assert.ok(edgeFn.includes('isUpstreamOverloadedError'));
    assert.ok(edgeFn.includes('isAbortError'));
    assert.ok(edgeFn.includes('TOTAL_UPSTREAM_BUDGET_MS'));
    assert.ok(edgeFn.includes('generate_itinerary'));
    assert.ok(edgeFn.includes('recommend_destinations'));
    assert.ok(edgeFn.includes('budget_suggestions'));

    const aiServiceSrc = fs.readFileSync(
      path.join(REPO_ROOT, 'src/features/ai/ai-service.ts'),
      'utf8'
    );
    assert.ok(aiServiceSrc.includes('CLIENT_EDGE_TIMEOUT_MS'));
    assert.ok(aiServiceSrc.includes('timeout: CLIENT_EDGE_TIMEOUT_MS'));

    const migrationSql = fs.readFileSync(
      path.join(REPO_ROOT, 'supabase/migrations/20261223000008_gemini_ai_assistant.sql'),
      'utf8'
    );
    assert.ok(migrationSql.includes('CREATE TABLE IF NOT EXISTS public.ai_response_cache'));
    assert.ok(migrationSql.includes('CREATE TABLE IF NOT EXISTS public.ai_usage_logs'));
    assert.ok(migrationSql.includes('REVOKE ALL ON public.ai_response_cache FROM anon'));
    assert.ok(migrationSql.includes('REVOKE ALL ON public.ai_response_cache FROM authenticated'));
    assert.ok(migrationSql.includes('REVOKE ALL ON public.ai_usage_logs FROM authenticated'));
    assert.ok(migrationSql.includes('prune_expired_ai_cache'));
  });

  it('uses networkMode: always on all AI hooks and registers the Ask AI tab on native & web', () => {
    const hooksSource = fs.readFileSync(
      path.join(REPO_ROOT, 'src/features/ai/hooks/use-ai-assistant.ts'),
      'utf8'
    );
    const queryAndMutationCount = (hooksSource.match(/use(?:Query|Mutation)(?:<[^>]+>)?\(/g) ?? [])
      .length;
    const alwaysCount = (hooksSource.match(/networkMode:\s*'always'/g) ?? []).length;
    assert.ok(queryAndMutationCount >= 10);
    assert.equal(alwaysCount, queryAndMutationCount);

    const nativeTabs = fs.readFileSync(path.join(REPO_ROOT, 'src/components/app-tabs.tsx'), 'utf8');
    const webTabs = fs.readFileSync(path.join(REPO_ROOT, 'src/components/app-tabs.web.tsx'), 'utf8');
    assert.ok(nativeTabs.includes('name="assistant"'));
    assert.ok(webTabs.includes('name="assistant"'));
  });
});
