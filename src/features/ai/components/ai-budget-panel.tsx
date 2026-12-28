import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import type { LocalTripRecord } from '@/database/local-store';
import {
  normalizeAiBudgetAllocations,
  type SanitizedProfileAiContext,
  type SanitizedTripAiContext,
} from '@/features/ai/ai-utils';
import {
  AI_COMFORT_TIERS,
  AI_DAY_PRESETS,
  type AiBudgetFeasibility,
  type AiComfortTier,
} from '@/features/ai/constants';
import {
  useAiSavedPlansQuery,
  useApplyAiBudgetToTripMutation,
  useGenerateAiBudgetMutation,
} from '@/features/ai/hooks/use-ai-assistant';
import type { AiBudgetSuggestions } from '@/features/ai/schemas';
import { getExpenseCategoryMeta } from '@/features/expenses/constants';
import { formatCents, toCents } from '@/features/expenses/expense-utils';
import { enumerateTripDays } from '@/features/trips/date-utils';
import { useTheme } from '@/hooks/use-theme';
import { useAiStore } from '@/stores/ai-store';

interface AiBudgetPanelProps {
  activeTrip: LocalTripRecord | null;
  tripContext: SanitizedTripAiContext | null;
  profileContext: SanitizedProfileAiContext;
}

const FEASIBILITY_META: Record<
  AiBudgetFeasibility,
  { label: string; color: string; icon: keyof typeof Ionicons.glyphMap }
> = {
  comfortable: { label: 'Comfortable fit', color: '#0F8A7B', icon: 'checkmark-circle' },
  tight: { label: 'Doable · Tight', color: '#D97706', icon: 'speedometer-outline' },
  stretch: { label: 'Stretch budget', color: '#EA580C', icon: 'warning-outline' },
  over_budget: { label: 'Over target', color: '#C62828', icon: 'alert-circle' },
};

export function AiBudgetPanel({
  activeTrip,
  tripContext,
  profileContext,
}: AiBudgetPanelProps) {
  const theme = useTheme();
  const openAiWithContext = useAiStore((state) => state.openAiWithContext);
  const initialPrefill = useAiStore((state) => state.prefill);

  const savedPlansQuery = useAiSavedPlansQuery('budget');
  const generateMutation = useGenerateAiBudgetMutation();
  const applyBudgetMutation = useApplyAiBudgetToTripMutation();

  const [destination, setDestination] = useState(
    initialPrefill?.destination || activeTrip?.destination || ''
  );
  const [days, setDays] = useState(
    initialPrefill?.days
      ? Math.min(14, Math.max(1, initialPrefill.days))
      : activeTrip
        ? Math.min(14, Math.max(1, enumerateTripDays(activeTrip.start_date, activeTrip.end_date).length))
        : 4
  );
  const [travelers, setTravelers] = useState(
    initialPrefill?.travelers
      ? Math.min(30, Math.max(1, initialPrefill.travelers))
      : Math.max(1, activeTrip?.travelers_count ?? 2)
  );
  const [budgetText, setBudgetText] = useState(
    initialPrefill?.budgetAmount
      ? String(Math.round(initialPrefill.budgetAmount))
      : tripContext?.overallBudgetCents
        ? String(Math.round(tripContext.overallBudgetCents / 100))
        : ''
  );
  const [comfortTier, setComfortTier] = useState<AiComfortTier>('smart_value');
  const [notes, setNotes] = useState('');
  const [result, setResult] = useState<AiBudgetSuggestions | null>(null);
  const [sourceLabel, setSourceLabel] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const currency =
    initialPrefill?.currency || activeTrip?.currency || profileContext.preferredCurrency || 'PHP';
  const currentSpentAmount = tripContext?.totalSpentCents ? tripContext.totalSpentCents / 100 : 0;
  const savedBudgets = useMemo(() => savedPlansQuery.data ?? [], [savedPlansQuery.data]);

  const normalizedAllocations = useMemo(() => {
    if (!result) return null;
    return normalizeAiBudgetAllocations(result);
  }, [result]);

  const handleAnalyzeBudget = async () => {
    const cleanDest = destination.trim();
    if (cleanDest.length < 2) {
      setErrorMsg('Enter a destination first so the Budget Coach can estimate local prices.');
      return;
    }

    setErrorMsg(null);
    setNotice(null);

    const parsedBudget = Number(budgetText.replace(/[^0-9.]/g, ''));
    const totalBudgetAmount = Number.isFinite(parsedBudget) && parsedBudget > 0 ? parsedBudget : null;

    try {
      const res = await generateMutation.mutateAsync({
        tripId: activeTrip?.id ?? null,
        input: {
          destination: cleanDest,
          days,
          travelers,
          currency,
          totalBudgetAmount,
          comfortTier,
          currentSpentAmount,
          notes: notes.trim(),
        },
        tripContext,
        profileContext,
      });

      setResult(res.data);
      setSourceLabel(
        res.source === 'gemini_live'
          ? 'Gemini Budget Coach'
          : res.source === 'gemini_cached'
            ? 'Gemini AI · Instant Cache'
            : 'Offline Smart Coach'
      );
      setNotice(res.notice);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to generate budget plan.');
    }
  };

  const handleApplyCapsToTrip = () => {
    if (!activeTrip || !result) {
      return;
    }
    void applyBudgetMutation
      .mutateAsync({
        tripId: activeTrip.id,
        currency: activeTrip.currency || result.currency,
        suggestions: result,
      })
      .then(({ overallLimitCents }) => {
        Alert.alert(
          'Budget caps updated!',
          `Applied ${formatCents(overallLimitCents, activeTrip.currency)} across all 8 categories for "${activeTrip.title}".`,
          [
            { text: 'Stay here', style: 'cancel' },
            {
              text: 'View trip expenses',
              onPress: () =>
                router.push({
                  pathname: '/trips/[tripId]',
                  params: { tripId: activeTrip.id },
                }),
            },
          ]
        );
      })
      .catch((err) => {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to apply budget caps.');
      });
  };

  const handleLoadSaved = (payloadJson: string, model: string | null, cached: boolean) => {
    try {
      const parsed = JSON.parse(payloadJson) as AiBudgetSuggestions;
      setResult(parsed);
      setSourceLabel(
        model?.includes('offline')
          ? 'Saved Offline Budget'
          : cached
            ? 'Saved Gemini Budget (Cached)'
            : 'Saved Gemini Budget'
      );
      setNotice(null);
      setErrorMsg(null);
    } catch {
      setErrorMsg('Unable to open that saved budget plan.');
    }
  };

  const feasibilityMeta = result
    ? FEASIBILITY_META[result.feasibilityStatus] ?? FEASIBILITY_META.comfortable
    : null;

  return (
    <View style={styles.container}>
      {/* Input Builder Card */}
      <View
        style={[
          styles.card,
          { backgroundColor: theme.surfaceCard, borderColor: theme.border },
        ]}>
        <View style={styles.cardHeader}>
          <ThemedText style={[styles.cardTitle, { color: theme.text }]}>
            Smart Budget Coach
          </ThemedText>
          <ThemedText style={[styles.cardSub, { color: theme.textSecondary }]}>
            {activeTrip
              ? `Auditing "${activeTrip.title}"${
                  currentSpentAmount > 0
                    ? ` · ${formatCents(toCents(currentSpentAmount), currency)} logged so far`
                    : ''
                }`
              : 'Get category caps, money-saving swaps, and realistic daily costs.'}
          </ThemedText>
        </View>

        <View style={styles.fieldGroup}>
          <ThemedText style={[styles.label, { color: theme.textSecondary }]}>
            Destination
          </ThemedText>
          <View
            style={[
              styles.inputWrap,
              { backgroundColor: theme.inputBackground, borderColor: theme.border },
            ]}>
            <Ionicons name="location-outline" size={16} color={theme.primary} />
            <TextInput
              accessibilityLabel="Budget destination"
              placeholder="e.g., Boracay, Tokyo, Palawan..."
              placeholderTextColor={theme.textSecondary}
              value={destination}
              onChangeText={setDestination}
              style={[styles.textInput, { color: theme.text }]}
            />
          </View>
        </View>

        {/* Days & Squad */}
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

        {/* Target Budget */}
        <View style={styles.fieldGroup}>
          <ThemedText style={[styles.label, { color: theme.textSecondary }]}>
            Target total budget ({currency}, leave blank for AI recommendation)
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
              accessibilityLabel="Total target budget"
              keyboardType="numeric"
              placeholder="e.g., 30000"
              placeholderTextColor={theme.textSecondary}
              value={budgetText}
              onChangeText={setBudgetText}
              style={[styles.textInput, { color: theme.text }]}
            />
          </View>
        </View>

        {/* Comfort Style */}
        <View style={styles.fieldGroup}>
          <ThemedText style={[styles.label, { color: theme.textSecondary }]}>
            Travel style
          </ThemedText>
          <View style={styles.tierGrid}>
            {AI_COMFORT_TIERS.map((tier) => {
              const active = comfortTier === tier.id;
              return (
                <Pressable
                  key={tier.id}
                  onPress={() => setComfortTier(tier.id)}
                  style={[
                    styles.tierCard,
                    {
                      backgroundColor: active ? `${theme.primary}15` : theme.inputBackground,
                      borderColor: active ? theme.primary : theme.border,
                    },
                  ]}>
                  <View style={styles.tierTopRow}>
                    <ThemedText style={styles.tierEmoji}>{tier.emoji}</ThemedText>
                    <ThemedText
                      numberOfLines={1}
                      style={[
                        styles.tierLabel,
                        { color: active ? theme.primary : theme.text },
                      ]}>
                      {tier.label}
                    </ThemedText>
                  </View>
                  <ThemedText
                    numberOfLines={2}
                    style={[styles.tierSub, { color: theme.textSecondary }]}>
                    {tier.subtitle}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.fieldGroup}>
          <ThemedText style={[styles.label, { color: theme.textSecondary }]}>
            Priorities (optional)
          </ThemedText>
          <TextInput
            accessibilityLabel="Budget notes"
            placeholder="e.g., Flights already booked, want to splurge on dining..."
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
          onPress={() => void handleAnalyzeBudget()}
          style={({ pressed }) => [
            styles.primaryBtn,
            { backgroundColor: theme.primary, opacity: pressed || generateMutation.isPending ? 0.85 : 1 },
          ]}>
          {generateMutation.isPending ? (
            <>
              <ActivityIndicator size="small" color="#FFFFFF" />
              <ThemedText style={styles.primaryBtnText}>Analyzing trip budget...</ThemedText>
            </>
          ) : (
            <>
              <Ionicons name="pie-chart-outline" size={17} color="#FFFFFF" />
              <ThemedText style={styles.primaryBtnText}>Get Smart Budget Plan</ThemedText>
            </>
          )}
        </Pressable>
      </View>

      {/* Saved Offline Budget Plans */}
      {savedBudgets.length > 0 && !result && (
        <View
          style={[
            styles.card,
            { backgroundColor: theme.surfaceCard, borderColor: theme.border },
          ]}>
          <ThemedText style={[styles.sectionHeading, { color: theme.text }]}>
            Recent budget blueprints (offline ready)
          </ThemedText>
          <View style={styles.savedList}>
            {savedBudgets.slice(0, 3).map((saved) => (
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
                    {saved.destination || 'Trip budget'} · {saved.currency}
                  </ThemedText>
                </View>
                <Ionicons name="chevron-forward" size={16} color={theme.primary} />
              </Pressable>
            ))}
          </View>
        </View>
      )}

      {/* Budget Result Dashboard */}
      {result && normalizedAllocations && feasibilityMeta && (
        <View style={styles.resultsStack}>
          {notice && (
            <View style={[styles.banner, { backgroundColor: theme.warningBackground }]}>
              <Ionicons name="information-circle-outline" size={15} color={theme.warning} />
              <ThemedText style={[styles.bannerText, { color: theme.warning }]}>{notice}</ThemedText>
            </View>
          )}

          {/* Hero Feasibility & KPI Card */}
          <View
            style={[
              styles.card,
              { backgroundColor: theme.surfaceCard, borderColor: `${feasibilityMeta.color}48` },
            ]}>
            <View style={styles.heroTopRow}>
              <View
                style={[
                  styles.feasibilityBadge,
                  { backgroundColor: `${feasibilityMeta.color}18` },
                ]}>
                <Ionicons name={feasibilityMeta.icon} size={14} color={feasibilityMeta.color} />
                <ThemedText style={[styles.feasibilityText, { color: feasibilityMeta.color }]}>
                  {feasibilityMeta.label}
                </ThemedText>
              </View>

              {sourceLabel && (
                <View style={[styles.sourceTag, { backgroundColor: theme.pillMuted }]}>
                  <ThemedText style={[styles.sourceTagText, { color: theme.textSecondary }]}>
                    {sourceLabel}
                  </ThemedText>
                </View>
              )}
            </View>

            <ThemedText style={[styles.resultHeadline, { color: theme.text }]}>
              {result.headline}
            </ThemedText>

            {result.summary ? (
              <ThemedText style={[styles.resultSummary, { color: theme.textSecondary }]}>
                {result.summary}
              </ThemedText>
            ) : null}

            <View style={styles.kpiRow}>
              <View style={[styles.kpiBox, { backgroundColor: theme.inputBackground }]}>
                <ThemedText style={[styles.kpiLabel, { color: theme.textSecondary }]}>
                  Recommended total
                </ThemedText>
                <ThemedText
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  style={[styles.kpiValue, { color: theme.text }]}>
                  {formatCents(normalizedAllocations.overallLimitCents, result.currency)}
                </ThemedText>
              </View>

              <View style={[styles.kpiBox, { backgroundColor: theme.inputBackground }]}>
                <ThemedText style={[styles.kpiLabel, { color: theme.textSecondary }]}>
                  Per person / day
                </ThemedText>
                <ThemedText
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  style={[styles.kpiValue, { color: theme.primary }]}>
                  {formatCents(toCents(result.perPersonPerDayAmount), result.currency)}
                </ThemedText>
              </View>
            </View>

            {activeTrip && (
              <Pressable
                accessibilityRole="button"
                disabled={applyBudgetMutation.isPending}
                onPress={handleApplyCapsToTrip}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  {
                    backgroundColor: feasibilityMeta.color,
                    opacity: pressed || applyBudgetMutation.isPending ? 0.85 : 1,
                  },
                ]}>
                {applyBudgetMutation.isPending ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Ionicons name="checkmark-done-outline" size={18} color="#FFFFFF" />
                )}
                <ThemedText numberOfLines={1} style={styles.primaryBtnText}>
                  Apply 8 Category Caps to {activeTrip.title}
                </ThemedText>
              </Pressable>
            )}
          </View>

          {/* 8 Category Allocations Card */}
          <View
            style={[
              styles.card,
              { backgroundColor: theme.surfaceCard, borderColor: theme.border },
            ]}>
            <ThemedText style={[styles.sectionHeading, { color: theme.text }]}>
              Suggested category breakdown
            </ThemedText>

            <View style={styles.allocList}>
              {normalizedAllocations.allocations.map((alloc) => {
                const meta = getExpenseCategoryMeta(alloc.category);
                return (
                  <View key={alloc.category} style={styles.allocItem}>
                    <View style={styles.allocTopRow}>
                      <View style={styles.allocLeft}>
                        <ThemedText style={styles.allocEmoji}>{meta.emoji}</ThemedText>
                        <ThemedText
                          numberOfLines={1}
                          style={[styles.allocName, { color: theme.text }]}>
                          {meta.label}
                        </ThemedText>
                      </View>
                      <ThemedText style={[styles.allocAmount, { color: theme.text }]}>
                        {formatCents(toCents(alloc.suggestedAmount), result.currency)} ·{' '}
                        {alloc.sharePct}%
                      </ThemedText>
                    </View>
                    <View style={[styles.barTrack, { backgroundColor: theme.pillMuted }]}>
                      <View
                        style={[
                          styles.barFill,
                          {
                            backgroundColor: meta.accentLight,
                            width: `${Math.max(3, Math.min(100, alloc.sharePct))}%`,
                          },
                        ]}
                      />
                    </View>
                    {alloc.rationale ? (
                      <ThemedText style={[styles.allocRationale, { color: theme.textSecondary }]}>
                        {alloc.rationale}
                      </ThemedText>
                    ) : null}
                  </View>
                );
              })}
            </View>
          </View>

          {/* Money-Saving Tips */}
          {result.moneySavingTips.length > 0 && (
            <View
              style={[
                styles.card,
                { backgroundColor: theme.surfaceCard, borderColor: theme.border },
              ]}>
              <ThemedText style={[styles.sectionHeading, { color: theme.text }]}>
                💡 Money-saving tips
              </ThemedText>
              <View style={styles.tipsList}>
                {result.moneySavingTips.map((tip) => (
                  <View
                    key={tip.title}
                    style={[
                      styles.tipCard,
                      { backgroundColor: theme.inputBackground, borderColor: theme.border },
                    ]}>
                    <View style={styles.tipHeaderRow}>
                      <ThemedText style={[styles.tipTitle, { color: theme.text }]}>
                        {tip.title}
                      </ThemedText>
                      {tip.estimatedSavingsAmount > 0 && (
                        <View
                          style={[styles.saveBadge, { backgroundColor: theme.successBackground }]}>
                          <ThemedText style={[styles.saveBadgeText, { color: theme.success }]}>
                            Save ~{formatCents(toCents(tip.estimatedSavingsAmount), result.currency)}
                          </ThemedText>
                        </View>
                      )}
                    </View>
                    <ThemedText style={[styles.tipAdvice, { color: theme.textSecondary }]}>
                      {tip.advice}
                    </ThemedText>
                  </View>
                ))}
              </View>
            </View>
          )}

          {/* Smart Swaps */}
          {result.smartSwaps.length > 0 && (
            <View
              style={[
                styles.card,
                { backgroundColor: theme.surfaceCard, borderColor: theme.border },
              ]}>
              <ThemedText style={[styles.sectionHeading, { color: theme.text }]}>
                🔄 Smart local swaps
              </ThemedText>
              <View style={styles.tipsList}>
                {result.smartSwaps.map((swap) => (
                  <View
                    key={`${swap.insteadOf}-${swap.tryThis}`}
                    style={[
                      styles.tipCard,
                      { backgroundColor: theme.inputBackground, borderColor: theme.border },
                    ]}>
                    <ThemedText style={[styles.swapStrike, { color: theme.textSecondary }]}>
                      Instead of: {swap.insteadOf}
                    </ThemedText>
                    <ThemedText style={[styles.swapTry, { color: theme.text }]}>
                      Try: {swap.tryThis}
                    </ThemedText>
                    <ThemedText style={[styles.swapNote, { color: theme.primary }]}>
                      {swap.savingsNote}
                    </ThemedText>
                  </View>
                ))}
              </View>
            </View>
          )}

          {/* Budget-Friendly Alternative Destinations */}
          {result.budgetFriendlyAlternatives.length > 0 && (
            <View
              style={[
                styles.card,
                { backgroundColor: theme.surfaceCard, borderColor: theme.border },
              ]}>
              <ThemedText style={[styles.sectionHeading, { color: theme.text }]}>
                🧭 Budget-friendly alternatives
              </ThemedText>
              <View style={styles.tipsList}>
                {result.budgetFriendlyAlternatives.map((alt) => (
                  <Pressable
                    key={alt.destination}
                    accessibilityRole="button"
                    onPress={() =>
                      openAiWithContext({
                        mode: 'itinerary',
                        tripId: null,
                        destination: alt.destination,
                        days,
                        travelers,
                        budgetAmount: alt.estimatedTotalAmount,
                        currency: result.currency,
                      })
                    }
                    style={[
                      styles.tipCard,
                      { backgroundColor: theme.inputBackground, borderColor: theme.border },
                    ]}>
                    <View style={styles.tipHeaderRow}>
                      <ThemedText style={[styles.tipTitle, { color: theme.text }]}>
                        {alt.destination}
                      </ThemedText>
                      <ThemedText style={[styles.altCost, { color: theme.primary }]}>
                        ~{formatCents(toCents(alt.estimatedTotalAmount), result.currency)}
                      </ThemedText>
                    </View>
                    <ThemedText style={[styles.tipAdvice, { color: theme.textSecondary }]}>
                      {alt.whyCheaper}
                    </ThemedText>
                    <ThemedText style={[styles.altLink, { color: theme.primary }]}>
                      Build itinerary for {alt.destination} →
                    </ThemedText>
                  </Pressable>
                ))}
              </View>
            </View>
          )}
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
  tierGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  tierCard: {
    width: '48%',
    flexGrow: 1,
    borderWidth: 1,
    borderRadius: 14,
    padding: 11,
    gap: 4,
  },
  tierTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  tierEmoji: {
    fontSize: 15,
  },
  tierLabel: {
    fontSize: 13,
    fontWeight: '800',
    flexShrink: 1,
  },
  tierSub: {
    fontSize: 11,
    lineHeight: 15,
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
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  feasibilityBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  feasibilityText: {
    fontSize: 12,
    fontWeight: '800',
  },
  sourceTag: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  sourceTagText: {
    fontSize: 11,
    fontWeight: '700',
  },
  resultHeadline: {
    fontSize: 18,
    fontWeight: '800',
    lineHeight: 24,
  },
  resultSummary: {
    fontSize: 13,
    lineHeight: 19,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: 10,
  },
  kpiBox: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 14,
    gap: 3,
  },
  kpiLabel: {
    fontSize: 11,
    fontWeight: '700',
  },
  kpiValue: {
    fontSize: 17,
    fontWeight: '900',
  },
  allocList: {
    gap: 12,
  },
  allocItem: {
    gap: 5,
  },
  allocTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  allocLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  allocEmoji: {
    fontSize: 15,
  },
  allocName: {
    fontSize: 13,
    fontWeight: '700',
    flexShrink: 1,
  },
  allocAmount: {
    fontSize: 12,
    fontWeight: '800',
    flexShrink: 0,
  },
  barTrack: {
    height: 7,
    borderRadius: 999,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 999,
  },
  allocRationale: {
    fontSize: 11,
    lineHeight: 16,
  },
  tipsList: {
    gap: 10,
  },
  tipCard: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    gap: 5,
  },
  tipHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  tipTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    fontWeight: '800',
  },
  saveBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    flexShrink: 0,
  },
  saveBadgeText: {
    fontSize: 11,
    fontWeight: '800',
  },
  tipAdvice: {
    fontSize: 12,
    lineHeight: 18,
  },
  swapStrike: {
    fontSize: 12,
    fontWeight: '600',
  },
  swapTry: {
    fontSize: 14,
    fontWeight: '800',
  },
  swapNote: {
    fontSize: 12,
    fontWeight: '700',
  },
  altCost: {
    fontSize: 13,
    fontWeight: '800',
    flexShrink: 0,
  },
  altLink: {
    fontSize: 12,
    fontWeight: '800',
    marginTop: 2,
  },
});
