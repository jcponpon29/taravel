import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  View,
} from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import type { SanitizedProfileAiContext } from '@/features/ai/ai-utils';
import {
  AI_DAY_PRESETS,
  AI_DESTINATION_SCOPES,
  AI_TRAVEL_MONTHS,
  AI_TRAVEL_VIBES,
  type AiDestinationScope,
} from '@/features/ai/constants';
import {
  useAiSavedPlansQuery,
  useGenerateAiDestinationsMutation,
} from '@/features/ai/hooks/use-ai-assistant';
import type {
  AiDestinationRecommendation,
  AiDestinationRecommendations,
} from '@/features/ai/schemas';
import { formatCents, toCents } from '@/features/expenses/expense-utils';
import { getProvinceByCode } from '@/features/maps/provinces-data';
import { getTripThemeSwatch } from '@/features/trips/constants';
import { useTheme } from '@/hooks/use-theme';
import { useAiStore } from '@/stores/ai-store';
import { useExploreStore } from '@/stores/explore-store';

interface AiDestinationsPanelProps {
  profileContext: SanitizedProfileAiContext;
  visitedProvinceCodes: readonly string[];
}

const BUDGET_TIER_LABELS: Record<AiDestinationRecommendation['budgetTier'], string> = {
  shoestring: 'Budget-friendly',
  mid_range: 'Mid-range',
  comfort: 'Comfort',
  splurge: 'Splurge',
};

export function AiDestinationsPanel({
  profileContext,
  visitedProvinceCodes,
}: AiDestinationsPanelProps) {
  const theme = useTheme();
  const openAiWithContext = useAiStore((state) => state.openAiWithContext);
  const setPendingTripSeedPlace = useExploreStore((state) => state.setPendingTripSeedPlace);

  const savedPlansQuery = useAiSavedPlansQuery('destinations');
  const generateMutation = useGenerateAiDestinationsMutation();

  const [scope, setScope] = useState<AiDestinationScope>('philippines');
  const [vibes, setVibes] = useState<string[]>(['beach', 'food']);
  const [days, setDays] = useState(4);
  const [travelers, setTravelers] = useState(2);
  const [budgetText, setBudgetText] = useState('');
  const [travelMonth, setTravelMonth] = useState('Flexible');
  const [excludeVisited, setExcludeVisited] = useState(true);
  const [notes, setNotes] = useState('');
  const [recommendations, setRecommendations] = useState<AiDestinationRecommendations | null>(null);
  const [sourceLabel, setSourceLabel] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const currency = profileContext.preferredCurrency || 'PHP';
  const savedLists = useMemo(() => savedPlansQuery.data ?? [], [savedPlansQuery.data]);

  const toggleVibe = (id: string) => {
    setVibes((prev) =>
      prev.includes(id)
        ? prev.filter((item) => item !== id)
        : prev.length < 5
          ? [...prev, id]
          : prev
    );
  };

  const handleScout = async () => {
    setErrorMsg(null);
    setNotice(null);

    const parsedBudget = Number(budgetText.replace(/[^0-9.]/g, ''));
    const budgetAmount = Number.isFinite(parsedBudget) && parsedBudget > 0 ? parsedBudget : null;

    try {
      const res = await generateMutation.mutateAsync({
        input: {
          scope,
          vibes,
          days,
          travelers,
          currency,
          budgetAmount,
          travelMonth,
          excludeVisited,
          notes: notes.trim(),
        },
        visitedProvinceCodes,
        profileContext,
      });

      setRecommendations(res.data);
      setSourceLabel(
        res.source === 'gemini_live'
          ? 'Gemini AI Scout'
          : res.source === 'gemini_cached'
            ? 'Gemini AI · Instant Cache'
            : 'Offline Smart Scout'
      );
      setNotice(res.notice);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not fetch destination picks.');
    }
  };

  const handleLoadSaved = (payloadJson: string, model: string | null, cached: boolean) => {
    try {
      const parsed = JSON.parse(payloadJson) as AiDestinationRecommendations;
      setRecommendations(parsed);
      setSourceLabel(
        model?.includes('offline')
          ? 'Saved Offline Picks'
          : cached
            ? 'Saved Gemini Picks (Cached)'
            : 'Saved Gemini Picks'
      );
      setNotice(null);
      setErrorMsg(null);
    } catch {
      setErrorMsg('Unable to open that saved destination list.');
    }
  };

  const handleBuildItineraryForPick = (pick: AiDestinationRecommendation) => {
    const destLabel = [pick.name, pick.region].filter(Boolean).join(', ');
    openAiWithContext({
      mode: 'itinerary',
      tripId: null,
      destination: destLabel,
      days: pick.idealDays || days,
      travelers,
      budgetAmount: pick.estimatedTotalCost > 0 ? pick.estimatedTotalCost : null,
      currency: recommendations?.currency || currency,
    });
  };

  const handlePlanTripForPick = (pick: AiDestinationRecommendation) => {
    const province = pick.provinceCode ? getProvinceByCode(pick.provinceCode) : null;
    setPendingTripSeedPlace({
      id: `ai-dest:${pick.name.toLowerCase().replace(/\s+/g, '-')}`,
      googlePlaceId: null,
      name: pick.name,
      formattedAddress: [pick.name, pick.region, pick.country].filter(Boolean).join(', '),
      shortAddress: [pick.name, pick.region].filter(Boolean).join(', '),
      latitude: province?.lat ?? 12.2,
      longitude: province?.lng ?? 122.4,
      category: vibes.includes('beach') ? 'beach' : vibes.includes('food') ? 'food' : 'sightseeing',
      provinceCode: pick.provinceCode ?? null,
      provinceName: pick.region || province?.name || pick.name,
      country: pick.country || 'Philippines',
      rating: Number((pick.matchScore / 20).toFixed(1)),
      userRatingCount: null,
      priceLevel: null,
      openNow: null,
      summary: pick.tagline || pick.whyItFits,
      source: 'curated_offline',
    });

    router.push({
      pathname: '/trips/create',
      params: { fromPlace: '1' },
    });
  };

  return (
    <View style={styles.container}>
      {/* Preference Builder Card */}
      <View
        style={[
          styles.card,
          { backgroundColor: theme.surfaceCard, borderColor: theme.border },
        ]}>
        <View style={styles.cardHeader}>
          <ThemedText style={[styles.cardTitle, { color: theme.text }]}>
            Where should you go next?
          </ThemedText>
          <ThemedText style={[styles.cardSub, { color: theme.textSecondary }]}>
            Tell Gemini AI your mood, budget, and timeline — we’ll rank your best matches.
          </ThemedText>
        </View>

        {/* Region Scope */}
        <View style={styles.fieldGroup}>
          <ThemedText style={[styles.label, { color: theme.textSecondary }]}>Region</ThemedText>
          <View style={styles.scopeRow}>
            {AI_DESTINATION_SCOPES.map((option) => {
              const active = scope === option.id;
              return (
                <Pressable
                  key={option.id}
                  onPress={() => setScope(option.id)}
                  style={[
                    styles.scopePill,
                    {
                      backgroundColor: active ? theme.primary : theme.inputBackground,
                      borderColor: active ? theme.primary : theme.border,
                    },
                  ]}>
                  <ThemedText style={styles.miniEmoji}>{option.emoji}</ThemedText>
                  <ThemedText
                    numberOfLines={1}
                    style={[
                      styles.scopeText,
                      { color: active ? '#FFFFFF' : theme.text },
                    ]}>
                    {option.label}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Vibes */}
        <View style={styles.fieldGroup}>
          <ThemedText style={[styles.label, { color: theme.textSecondary }]}>Travel vibe</ThemedText>
          <View style={styles.vibesWrap}>
            {AI_TRAVEL_VIBES.map((vibe) => {
              const active = vibes.includes(vibe.id);
              return (
                <Pressable
                  key={vibe.id}
                  onPress={() => toggleVibe(vibe.id)}
                  style={[
                    styles.vibeChip,
                    {
                      backgroundColor: active ? theme.primary : theme.inputBackground,
                      borderColor: active ? theme.primary : theme.border,
                    },
                  ]}>
                  <ThemedText style={styles.miniEmoji}>{vibe.emoji}</ThemedText>
                  <ThemedText
                    style={[
                      styles.vibeText,
                      { color: active ? '#FFFFFF' : theme.text },
                    ]}>
                    {vibe.label}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Days & Travelers */}
        <View style={styles.dualRow}>
          <View style={styles.fieldGroupFlex}>
            <ThemedText style={[styles.label, { color: theme.textSecondary }]}>Days</ThemedText>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.daysRow}>
              {AI_DAY_PRESETS.map((d) => {
                const active = days === d;
                return (
                  <Pressable
                    key={d}
                    onPress={() => setDays(d)}
                    style={[
                      styles.dayPill,
                      {
                        backgroundColor: active ? theme.primary : theme.inputBackground,
                        borderColor: active ? theme.primary : theme.border,
                      },
                    ]}>
                    <ThemedText
                      style={[
                        styles.dayPillText,
                        { color: active ? '#FFFFFF' : theme.text },
                      ]}>
                      {d}d
                    </ThemedText>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          <View style={styles.stepperCol}>
            <ThemedText style={[styles.label, { color: theme.textSecondary }]}>Squad</ThemedText>
            <View
              style={[
                styles.stepperWrap,
                { backgroundColor: theme.inputBackground, borderColor: theme.border },
              ]}>
              <Pressable
                onPress={() => setTravelers((n) => Math.max(1, n - 1))}
                style={styles.stepperBtn}>
                <Ionicons name="remove" size={16} color={theme.text} />
              </Pressable>
              <ThemedText style={[styles.stepperValue, { color: theme.text }]}>
                {travelers}
              </ThemedText>
              <Pressable
                onPress={() => setTravelers((n) => Math.min(30, n + 1))}
                style={styles.stepperBtn}>
                <Ionicons name="add" size={16} color={theme.text} />
              </Pressable>
            </View>
          </View>
        </View>

        {/* Budget & Month */}
        <View style={styles.fieldGroup}>
          <ThemedText style={[styles.label, { color: theme.textSecondary }]}>
            Group budget ({currency}, optional)
          </ThemedText>
          <View
            style={[
              styles.inputWrap,
              { backgroundColor: theme.inputBackground, borderColor: theme.border },
            ]}>
            <ThemedText style={[styles.currencyPrefix, { color: theme.primary }]}>
              {currency}
            </ThemedText>
            <TextInput
              accessibilityLabel="Destination recommendation target budget"
              keyboardType="numeric"
              placeholder="e.g., 20000"
              placeholderTextColor={theme.textSecondary}
              value={budgetText}
              onChangeText={setBudgetText}
              style={[styles.textInput, { color: theme.text }]}
            />
          </View>
        </View>

        <View style={styles.fieldGroup}>
          <ThemedText style={[styles.label, { color: theme.textSecondary }]}>
            Travel month
          </ThemedText>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.monthRow}>
            {AI_TRAVEL_MONTHS.map((m) => {
              const active = travelMonth === m;
              return (
                <Pressable
                  key={m}
                  onPress={() => setTravelMonth(m)}
                  style={[
                    styles.monthPill,
                    {
                      backgroundColor: active ? `${theme.primary}1A` : theme.inputBackground,
                      borderColor: active ? theme.primary : theme.border,
                    },
                  ]}>
                  <ThemedText
                    style={[
                      styles.monthText,
                      { color: active ? theme.primary : theme.text },
                    ]}>
                    {m}
                  </ThemedText>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        {/* Exclude Visited Provinces Switch */}
        {(scope === 'philippines' || scope === 'anywhere') && (
          <View
            style={[
              styles.switchRow,
              { backgroundColor: theme.inputBackground, borderColor: theme.border },
            ]}>
            <View style={styles.switchTextCol}>
              <ThemedText style={[styles.switchTitle, { color: theme.text }]}>
                Exclude provinces I’ve visited
              </ThemedText>
              <ThemedText style={[styles.switchSub, { color: theme.textSecondary }]}>
                Uses your Visited PH passport ({visitedProvinceCodes.length} marked) to discover new places
              </ThemedText>
            </View>
            <Switch
              value={excludeVisited}
              onValueChange={setExcludeVisited}
              trackColor={{ false: theme.border, true: `${theme.primary}80` }}
              thumbColor={excludeVisited ? theme.primary : '#F8FAFC'}
            />
          </View>
        )}

        <View style={styles.fieldGroup}>
          <ThemedText style={[styles.label, { color: theme.textSecondary }]}>
            Anything specific? (optional)
          </ThemedText>
          <TextInput
            accessibilityLabel="Destination recommendation notes"
            placeholder="e.g., Direct flight from Manila, calm waters, great cafés..."
            placeholderTextColor={theme.textSecondary}
            value={notes}
            onChangeText={setNotes}
            maxLength={400}
            style={[
              styles.notesInput,
              {
                backgroundColor: theme.inputBackground,
                borderColor: theme.border,
                color: theme.text,
              },
            ]}
          />
        </View>

        {errorMsg && (
          <View style={[styles.banner, { backgroundColor: theme.errorBackground }]}>
            <Ionicons name="alert-circle-outline" size={15} color={theme.error} />
            <ThemedText style={[styles.bannerText, { color: theme.error }]}>{errorMsg}</ThemedText>
          </View>
        )}

        <Pressable
          accessibilityRole="button"
          disabled={generateMutation.isPending}
          onPress={() => void handleScout()}
          style={({ pressed }) => [
            styles.primaryBtn,
            { backgroundColor: theme.primary, opacity: pressed || generateMutation.isPending ? 0.85 : 1 },
          ]}>
          {generateMutation.isPending ? (
            <>
              <ActivityIndicator size="small" color="#FFFFFF" />
              <ThemedText style={styles.primaryBtnText}>Scouting destinations...</ThemedText>
            </>
          ) : (
            <>
              <Ionicons name="compass-outline" size={18} color="#FFFFFF" />
              <ThemedText style={styles.primaryBtnText}>Get AI Destination Picks</ThemedText>
            </>
          )}
        </Pressable>
      </View>

      {/* Saved Offline Recommendations */}
      {savedLists.length > 0 && !recommendations && (
        <View
          style={[
            styles.card,
            { backgroundColor: theme.surfaceCard, borderColor: theme.border },
          ]}>
          <ThemedText style={[styles.sectionHeading, { color: theme.text }]}>
            Recent destination scouts (offline ready)
          </ThemedText>
          <View style={styles.savedList}>
            {savedLists.slice(0, 3).map((saved) => (
              <Pressable
                key={saved.id}
                onPress={() => handleLoadSaved(saved.payload_json, saved.model, saved.cached)}
                style={[
                  styles.savedRow,
                  { backgroundColor: theme.inputBackground, borderColor: theme.border },
                ]}>
                <View style={styles.savedTextCol}>
                  <ThemedText numberOfLines={1} style={[styles.savedTitle, { color: theme.text }]}>
                    {saved.title}
                  </ThemedText>
                  <ThemedText numberOfLines={1} style={[styles.savedMeta, { color: theme.textSecondary }]}>
                    Top pick: {saved.destination || 'Curated matches'} · {saved.currency}
                  </ThemedText>
                </View>
                <Ionicons name="chevron-forward" size={16} color={theme.primary} />
              </Pressable>
            ))}
          </View>
        </View>
      )}

      {/* Results List */}
      {recommendations && (
        <View style={styles.resultsStack}>
          {notice && (
            <View style={[styles.banner, { backgroundColor: theme.warningBackground }]}>
              <Ionicons name="information-circle-outline" size={15} color={theme.warning} />
              <ThemedText style={[styles.bannerText, { color: theme.warning }]}>{notice}</ThemedText>
            </View>
          )}

          <View style={styles.resultsSummaryHeader}>
            <ThemedText style={[styles.resultsTitle, { color: theme.text }]}>
              Your top {recommendations.recommendations.length} matches
            </ThemedText>
            {sourceLabel && (
              <View style={[styles.sourceTag, { backgroundColor: theme.pillMuted }]}>
                <Ionicons name="sparkles-outline" size={11} color={theme.primary} />
                <ThemedText style={[styles.sourceTagText, { color: theme.textSecondary }]}>
                  {sourceLabel}
                </ThemedText>
              </View>
            )}
          </View>

          {recommendations.summary ? (
            <ThemedText style={[styles.resultsSummary, { color: theme.textSecondary }]}>
              {recommendations.summary}
            </ThemedText>
          ) : null}

          {recommendations.recommendations.map((pick) => {
            const swatch = getTripThemeSwatch(pick.coverTheme);
            const accent = swatch.accentLight;

            return (
              <View
                key={`${pick.name}-${pick.region}`}
                style={[
                  styles.pickCard,
                  { backgroundColor: theme.surfaceCard, borderColor: `${accent}42` },
                ]}>
                <View style={styles.pickTopRow}>
                  <View style={[styles.pickEmojiBox, { backgroundColor: `${accent}16` }]}>
                    <ThemedText style={styles.pickEmoji}>{pick.emoji}</ThemedText>
                  </View>
                  <View style={styles.pickTitleCol}>
                    <ThemedText numberOfLines={1} style={[styles.pickName, { color: theme.text }]}>
                      {pick.name}
                    </ThemedText>
                    <ThemedText
                      numberOfLines={1}
                      style={[styles.pickRegion, { color: theme.textSecondary }]}>
                      {[pick.region, pick.country].filter(Boolean).join(', ')}
                    </ThemedText>
                  </View>
                  <View style={[styles.matchBadge, { backgroundColor: `${accent}1A` }]}>
                    <ThemedText style={[styles.matchBadgeText, { color: accent }]}>
                      {pick.matchScore}% match
                    </ThemedText>
                  </View>
                </View>

                {pick.tagline ? (
                  <ThemedText style={[styles.pickTagline, { color: theme.text }]}>
                    {pick.tagline}
                  </ThemedText>
                ) : null}

                {pick.whyItFits ? (
                  <ThemedText style={[styles.pickWhy, { color: theme.textSecondary }]}>
                    {pick.whyItFits}
                  </ThemedText>
                ) : null}

                {/* Key Metrics Strip */}
                <View style={styles.pickMetricsRow}>
                  <View style={[styles.pickMetricPill, { backgroundColor: theme.inputBackground }]}>
                    <ThemedText style={[styles.pickMetricLabel, { color: theme.textSecondary }]}>
                      Est. total
                    </ThemedText>
                    <ThemedText
                      numberOfLines={1}
                      style={[styles.pickMetricValue, { color: theme.text }]}>
                      {formatCents(toCents(pick.estimatedTotalCost), recommendations.currency)}
                    </ThemedText>
                  </View>

                  <View style={[styles.pickMetricPill, { backgroundColor: theme.inputBackground }]}>
                    <ThemedText style={[styles.pickMetricLabel, { color: theme.textSecondary }]}>
                      Best season
                    </ThemedText>
                    <ThemedText
                      numberOfLines={1}
                      style={[styles.pickMetricValue, { color: theme.text }]}>
                      {pick.bestTimeToVisit}
                    </ThemedText>
                  </View>

                  <View style={[styles.pickMetricPill, { backgroundColor: theme.inputBackground }]}>
                    <ThemedText style={[styles.pickMetricLabel, { color: theme.textSecondary }]}>
                      Tier
                    </ThemedText>
                    <ThemedText
                      numberOfLines={1}
                      style={[styles.pickMetricValue, { color: accent }]}>
                      {BUDGET_TIER_LABELS[pick.budgetTier]}
                    </ThemedText>
                  </View>
                </View>

                {/* Highlights */}
                {pick.highlights.length > 0 && (
                  <View style={styles.highlightsWrap}>
                    {pick.highlights.map((hl) => (
                      <View
                        key={hl}
                        style={[styles.highlightChip, { backgroundColor: theme.pillMuted }]}>
                        <ThemedText style={[styles.highlightText, { color: theme.text }]}>
                          ✦ {hl}
                        </ThemedText>
                      </View>
                    ))}
                  </View>
                )}

                {pick.mustTryFood ? (
                  <ThemedText style={[styles.foodLine, { color: theme.textSecondary }]}>
                    🍜 Must-try: {pick.mustTryFood}
                  </ThemedText>
                ) : null}

                {/* Direct Actions */}
                <View style={styles.pickActionsRow}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => handleBuildItineraryForPick(pick)}
                    style={({ pressed }) => [
                      styles.pickPrimaryBtn,
                      { backgroundColor: accent, opacity: pressed ? 0.88 : 1 },
                    ]}>
                    <Ionicons name="sparkles" size={14} color="#FFFFFF" />
                    <ThemedText numberOfLines={1} style={styles.pickPrimaryText}>
                      Build Itinerary
                    </ThemedText>
                  </Pressable>

                  <Pressable
                    accessibilityRole="button"
                    onPress={() => handlePlanTripForPick(pick)}
                    style={({ pressed }) => [
                      styles.pickSecondaryBtn,
                      { backgroundColor: theme.pillMuted, opacity: pressed ? 0.85 : 1 },
                    ]}>
                    <Ionicons name="add-circle-outline" size={15} color={theme.text} />
                    <ThemedText
                      numberOfLines={1}
                      style={[styles.pickSecondaryText, { color: theme.text }]}>
                      Plan Trip
                    </ThemedText>
                  </Pressable>
                </View>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.three,
  },
  card: {
    borderWidth: 1,
    borderRadius: 22,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  cardHeader: {
    gap: 4,
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
  cardSub: {
    fontSize: 13,
    lineHeight: 18,
  },
  fieldGroup: {
    gap: 8,
  },
  fieldGroupFlex: {
    flex: 1,
    minWidth: 0,
    gap: 8,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  scopeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  scopePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  miniEmoji: {
    fontSize: 13,
  },
  scopeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  vibesWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  vibeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  vibeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  dualRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  daysRow: {
    gap: 6,
  },
  dayPill: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
  },
  dayPillText: {
    fontSize: 13,
    fontWeight: '700',
  },
  stepperCol: {
    gap: 8,
    flexShrink: 0,
  },
  stepperWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    height: 38,
  },
  stepperBtn: {
    width: 34,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperValue: {
    minWidth: 24,
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '800',
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    minHeight: 44,
  },
  currencyPrefix: {
    fontSize: 13,
    fontWeight: '800',
  },
  textInput: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 10,
  },
  monthRow: {
    gap: 6,
  },
  monthPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  monthText: {
    fontSize: 12,
    fontWeight: '700',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
  },
  switchTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  switchTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  switchSub: {
    fontSize: 11,
    lineHeight: 16,
  },
  notesInput: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    minHeight: 44,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
  },
  bannerText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '600',
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    paddingHorizontal: 16,
    borderRadius: 999,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  sectionHeading: {
    fontSize: 15,
    fontWeight: '800',
  },
  savedList: {
    gap: 8,
  },
  savedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: 1,
  },
  savedTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  savedTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  savedMeta: {
    fontSize: 12,
  },
  resultsStack: {
    gap: Spacing.three,
  },
  resultsSummaryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  resultsTitle: {
    fontSize: 17,
    fontWeight: '800',
    flex: 1,
    minWidth: 0,
  },
  sourceTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    flexShrink: 0,
  },
  sourceTagText: {
    fontSize: 11,
    fontWeight: '700',
  },
  resultsSummary: {
    fontSize: 13,
    lineHeight: 19,
  },
  pickCard: {
    borderWidth: 1,
    borderRadius: 22,
    padding: Spacing.three,
    gap: 12,
  },
  pickTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  pickEmojiBox: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  pickEmoji: {
    fontSize: 22,
  },
  pickTitleCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  pickName: {
    fontSize: 17,
    fontWeight: '800',
  },
  pickRegion: {
    fontSize: 12,
    fontWeight: '600',
  },
  matchBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    flexShrink: 0,
  },
  matchBadgeText: {
    fontSize: 11,
    fontWeight: '800',
  },
  pickTagline: {
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 20,
  },
  pickWhy: {
    fontSize: 13,
    lineHeight: 18,
  },
  pickMetricsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  pickMetricPill: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 12,
    gap: 2,
  },
  pickMetricLabel: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  pickMetricValue: {
    fontSize: 12,
    fontWeight: '800',
  },
  highlightsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  highlightChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  highlightText: {
    fontSize: 11,
    fontWeight: '700',
  },
  foodLine: {
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 17,
  },
  pickActionsRow: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 2,
  },
  pickPrimaryBtn: {
    flex: 1.25,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 999,
  },
  pickPrimaryText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  pickSecondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 999,
  },
  pickSecondaryText: {
    fontSize: 13,
    fontWeight: '700',
  },
});
