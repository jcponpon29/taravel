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
  buildAiStopSelectionKey,
  type SanitizedProfileAiContext,
  type SanitizedTripAiContext,
} from '@/features/ai/ai-utils';
import {
  AI_DAY_PRESETS,
  AI_PACE_OPTIONS,
  AI_QUICK_DESTINATIONS,
  AI_TRAVEL_VIBES,
  type AiTravelPace,
} from '@/features/ai/constants';
import {
  useAiSavedPlansQuery,
  useApplyAiItineraryToTripMutation,
  useCreateTripWithAiItineraryMutation,
  useGenerateAiItineraryMutation,
} from '@/features/ai/hooks/use-ai-assistant';
import type { AiItineraryPlan } from '@/features/ai/schemas';
import { formatCents, toCents } from '@/features/expenses/expense-utils';
import { getItineraryCategoryMeta } from '@/features/itinerary/constants';
import { getTripThemeSwatch } from '@/features/trips/constants';
import { enumerateTripDays } from '@/features/trips/date-utils';
import { useTheme } from '@/hooks/use-theme';
import { useAiStore } from '@/stores/ai-store';

interface AiItineraryPanelProps {
  activeTrip: LocalTripRecord | null;
  tripContext: SanitizedTripAiContext | null;
  profileContext: SanitizedProfileAiContext;
}

function collectAllStopKeys(plan: AiItineraryPlan): Set<string> {
  const keys = new Set<string>();
  for (const day of plan.days) {
    day.stops.forEach((_stop, idx) => {
      keys.add(buildAiStopSelectionKey(day.dayNumber, idx));
    });
  }
  return keys;
}

export function AiItineraryPanel({
  activeTrip,
  tripContext,
  profileContext,
}: AiItineraryPanelProps) {
  const theme = useTheme();
  const initialPrefill = useAiStore((state) => state.prefill);

  const savedPlansQuery = useAiSavedPlansQuery('itinerary');
  const generateMutation = useGenerateAiItineraryMutation();
  const applyToTripMutation = useApplyAiItineraryToTripMutation();
  const createTripMutation = useCreateTripWithAiItineraryMutation();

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
    initialPrefill?.budgetAmount ? String(Math.round(initialPrefill.budgetAmount)) : ''
  );
  const [pace, setPace] = useState<AiTravelPace>('balanced');
  const [interests, setInterests] = useState<string[]>(['beach', 'food']);
  const [notes, setNotes] = useState('');
  const [generatedPlan, setGeneratedPlan] = useState<AiItineraryPlan | null>(null);
  const [sourceLabel, setSourceLabel] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedStopKeys, setSelectedStopKeys] = useState<Set<string>>(new Set());

  const currency =
    initialPrefill?.currency || activeTrip?.currency || profileContext.preferredCurrency || 'PHP';

  const savedItineraries = useMemo(() => savedPlansQuery.data ?? [], [savedPlansQuery.data]);

  const totalStopsCount = useMemo(() => {
    if (!generatedPlan) return 0;
    return generatedPlan.days.reduce((sum, day) => sum + day.stops.length, 0);
  }, [generatedPlan]);

  const toggleInterest = (id: string) => {
    setInterests((prev) =>
      prev.includes(id)
        ? prev.filter((item) => item !== id)
        : prev.length < 5
          ? [...prev, id]
          : prev
    );
  };

  const toggleStopKey = (key: string) => {
    setSelectedStopKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const handleGenerate = async () => {
    const cleanDest = destination.trim();
    if (cleanDest.length < 2) {
      setErrorMsg('Choose or type a destination first (e.g., Siargao, El Nido, Tokyo).');
      return;
    }

    setErrorMsg(null);
    setNotice(null);

    const parsedBudget = Number(budgetText.replace(/[^0-9.]/g, ''));
    const budgetAmount = Number.isFinite(parsedBudget) && parsedBudget > 0 ? parsedBudget : null;

    try {
      const res = await generateMutation.mutateAsync({
        tripId: activeTrip?.id ?? null,
        input: {
          destination: cleanDest,
          days,
          travelers,
          currency,
          budgetAmount,
          pace,
          interests,
          notes: notes.trim(),
        },
        tripContext,
        profileContext,
      });

      setGeneratedPlan(res.data);
      setSelectedStopKeys(collectAllStopKeys(res.data));
      setSourceLabel(
        res.source === 'gemini_live'
          ? 'Gemini AI Live'
          : res.source === 'gemini_cached'
            ? 'Gemini AI · Instant Cache'
            : 'Offline Smart Starter'
      );
      setNotice(res.notice);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to generate itinerary.');
    }
  };

  const handleLoadSavedPlan = (payloadJson: string, model: string | null, cached: boolean) => {
    try {
      const parsed = JSON.parse(payloadJson) as AiItineraryPlan;
      setGeneratedPlan(parsed);
      setSelectedStopKeys(collectAllStopKeys(parsed));
      setSourceLabel(
        model?.includes('offline')
          ? 'Saved Offline Starter'
          : cached
            ? 'Saved Gemini Plan (Cached)'
            : 'Saved Gemini Plan'
      );
      setNotice(null);
      setErrorMsg(null);
    } catch {
      setErrorMsg('Could not open that saved plan.');
    }
  };

  const handleApplyToActiveTrip = (mode: 'append' | 'replace_uncompleted') => {
    if (!activeTrip || !generatedPlan || selectedStopKeys.size === 0) {
      return;
    }

    void applyToTripMutation
      .mutateAsync({
        trip: activeTrip,
        plan: generatedPlan,
        selectedStopKeys,
        mode,
      })
      .then(({ addedCount }) => {
        Alert.alert(
          'Itinerary added!',
          `Saved ${addedCount} stops into "${activeTrip.title}" (ready offline & queued for sync).`,
          [
            { text: 'Stay here', style: 'cancel' },
            {
              text: 'Open trip',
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
        setErrorMsg(err instanceof Error ? err.message : 'Could not save stops into trip.');
      });
  };

  const handleCreateNewTrip = () => {
    if (!generatedPlan || selectedStopKeys.size === 0) {
      return;
    }

    void createTripMutation
      .mutateAsync({
        plan: generatedPlan,
        travelersCount: travelers,
        selectedStopKeys,
      })
      .then(({ trip, addedCount }) => {
        Alert.alert(
          'Trip created!',
          `Created "${trip.title}" with ${addedCount} stops saved offline.`,
          [
            {
              text: 'Open trip',
              onPress: () =>
                router.push({
                  pathname: '/trips/[tripId]',
                  params: { tripId: trip.id },
                }),
            },
          ]
        );
      })
      .catch((err) => {
        setErrorMsg(err instanceof Error ? err.message : 'Could not create trip.');
      });
  };

  const planSwatch = generatedPlan ? getTripThemeSwatch(generatedPlan.coverTheme) : null;
  const planAccent = planSwatch ? planSwatch.accentLight : theme.primary;

  return (
    <View style={styles.container}>
      {/* Builder Card */}
      <View
        style={[
          styles.card,
          { backgroundColor: theme.surfaceCard, borderColor: theme.border },
        ]}>
        <View style={styles.cardHeader}>
          <ThemedText style={[styles.cardTitle, { color: theme.text }]}>
            Build a day-by-day itinerary
          </ThemedText>
          <ThemedText style={[styles.cardSub, { color: theme.textSecondary }]}>
            {activeTrip
              ? `Tailored to "${activeTrip.title}" (${days}d · ${currency}) — or enter any destination`
              : 'Pick a destination, pace, and vibes to generate ready-to-save stops.'}
          </ThemedText>
        </View>

        {/* Destination Input */}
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
              accessibilityLabel="Itinerary destination"
              placeholder="e.g., El Nido, Siargao, Kyoto..."
              placeholderTextColor={theme.textSecondary}
              value={destination}
              onChangeText={setDestination}
              style={[styles.textInput, { color: theme.text }]}
            />
            {destination.length > 0 && (
              <Pressable hitSlop={8} onPress={() => setDestination('')}>
                <Ionicons name="close-circle" size={16} color={theme.textSecondary} />
              </Pressable>
            )}
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipScrollRow}>
            {AI_QUICK_DESTINATIONS.map((item) => {
              const active = destination.toLowerCase().includes(item.label.toLowerCase());
              return (
                <Pressable
                  key={item.label}
                  onPress={() => setDestination(item.destination)}
                  style={[
                    styles.miniChip,
                    {
                      backgroundColor: active ? `${theme.primary}18` : theme.inputBackground,
                      borderColor: active ? theme.primary : theme.border,
                    },
                  ]}>
                  <ThemedText style={styles.miniChipEmoji}>{item.emoji}</ThemedText>
                  <ThemedText
                    style={[
                      styles.miniChipText,
                      { color: active ? theme.primary : theme.text },
                    ]}>
                    {item.label}
                  </ThemedText>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        {/* Duration & Travelers Row */}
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
                accessibilityLabel="Decrease travelers"
                onPress={() => setTravelers((n) => Math.max(1, n - 1))}
                style={styles.stepperBtn}>
                <Ionicons name="remove" size={16} color={theme.text} />
              </Pressable>
              <ThemedText style={[styles.stepperValue, { color: theme.text }]}>
                {travelers}
              </ThemedText>
              <Pressable
                accessibilityLabel="Increase travelers"
                onPress={() => setTravelers((n) => Math.min(30, n + 1))}
                style={styles.stepperBtn}>
                <Ionicons name="add" size={16} color={theme.text} />
              </Pressable>
            </View>
          </View>
        </View>

        {/* Optional Budget */}
        <View style={styles.fieldGroup}>
          <ThemedText style={[styles.label, { color: theme.textSecondary }]}>
            Target total budget ({currency}, optional)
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
              accessibilityLabel="Target total budget"
              keyboardType="numeric"
              placeholder="e.g., 25000"
              placeholderTextColor={theme.textSecondary}
              value={budgetText}
              onChangeText={setBudgetText}
              style={[styles.textInput, { color: theme.text }]}
            />
          </View>
        </View>

        {/* Pace Selector */}
        <View style={styles.fieldGroup}>
          <ThemedText style={[styles.label, { color: theme.textSecondary }]}>Pace</ThemedText>
          <View style={styles.paceRow}>
            {AI_PACE_OPTIONS.map((option) => {
              const active = pace === option.id;
              return (
                <Pressable
                  key={option.id}
                  onPress={() => setPace(option.id)}
                  style={[
                    styles.paceCard,
                    {
                      backgroundColor: active ? `${theme.primary}15` : theme.inputBackground,
                      borderColor: active ? theme.primary : theme.border,
                    },
                  ]}>
                  <ThemedText
                    numberOfLines={1}
                    style={[
                      styles.paceLabel,
                      { color: active ? theme.primary : theme.text },
                    ]}>
                    {option.label}
                  </ThemedText>
                  <ThemedText
                    numberOfLines={1}
                    style={[styles.paceMeta, { color: theme.textSecondary }]}>
                    {option.stopsPerDay}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Travel Vibes */}
        <View style={styles.fieldGroup}>
          <ThemedText style={[styles.label, { color: theme.textSecondary }]}>
            Vibes (pick up to 5)
          </ThemedText>
          <View style={styles.vibesWrap}>
            {AI_TRAVEL_VIBES.map((vibe) => {
              const active = interests.includes(vibe.id);
              return (
                <Pressable
                  key={vibe.id}
                  onPress={() => toggleInterest(vibe.id)}
                  style={[
                    styles.vibeChip,
                    {
                      backgroundColor: active ? theme.primary : theme.inputBackground,
                      borderColor: active ? theme.primary : theme.border,
                    },
                  ]}>
                  <ThemedText style={styles.miniChipEmoji}>{vibe.emoji}</ThemedText>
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

        {/* Special Notes */}
        <View style={styles.fieldGroup}>
          <ThemedText style={[styles.label, { color: theme.textSecondary }]}>
            Special requests (optional)
          </ThemedText>
          <TextInput
            accessibilityLabel="Special itinerary notes"
            placeholder="e.g., Vegetarian food, sunrise hike, kid-friendly..."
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
          onPress={() => void handleGenerate()}
          style={({ pressed }) => [
            styles.primaryBtn,
            { backgroundColor: theme.primary, opacity: pressed || generateMutation.isPending ? 0.85 : 1 },
          ]}>
          {generateMutation.isPending ? (
            <>
              <ActivityIndicator size="small" color="#FFFFFF" />
              <ThemedText style={styles.primaryBtnText}>Crafting your itinerary...</ThemedText>
            </>
          ) : (
            <>
              <Ionicons name="sparkles" size={17} color="#FFFFFF" />
              <ThemedText style={styles.primaryBtnText}>Generate AI Itinerary</ThemedText>
            </>
          )}
        </Pressable>
      </View>

      {/* Recently Saved Offline Plans */}
      {savedItineraries.length > 0 && !generatedPlan && (
        <View
          style={[
            styles.card,
            { backgroundColor: theme.surfaceCard, borderColor: theme.border },
          ]}>
          <ThemedText style={[styles.sectionHeading, { color: theme.text }]}>
            Recent saved plans (offline ready)
          </ThemedText>
          <View style={styles.savedList}>
            {savedItineraries.slice(0, 4).map((saved) => (
              <Pressable
                key={saved.id}
                onPress={() => handleLoadSavedPlan(saved.payload_json, saved.model, saved.cached)}
                style={[
                  styles.savedRow,
                  { backgroundColor: theme.inputBackground, borderColor: theme.border },
                ]}>
                <View style={styles.savedTextCol}>
                  <ThemedText numberOfLines={1} style={[styles.savedTitle, { color: theme.text }]}>
                    {saved.title}
                  </ThemedText>
                  <ThemedText numberOfLines={1} style={[styles.savedMeta, { color: theme.textSecondary }]}>
                    {saved.destination || 'Travel plan'} · {saved.currency}
                  </ThemedText>
                </View>
                <Ionicons name="chevron-forward" size={16} color={theme.primary} />
              </Pressable>
            ))}
          </View>
        </View>
      )}

      {/* Generated Itinerary Interactive Preview */}
      {generatedPlan && (
        <View style={styles.resultStack}>
          {notice && (
            <View style={[styles.banner, { backgroundColor: theme.warningBackground }]}>
              <Ionicons name="information-circle-outline" size={15} color={theme.warning} />
              <ThemedText style={[styles.bannerText, { color: theme.warning }]}>{notice}</ThemedText>
            </View>
          )}

          <View
            style={[
              styles.card,
              { backgroundColor: theme.surfaceCard, borderColor: `${planAccent}45` },
            ]}>
            <View style={styles.planHeroTop}>
              <View style={[styles.planEmojiBox, { backgroundColor: `${planAccent}16` }]}>
                <ThemedText style={styles.planEmoji}>{generatedPlan.coverEmoji}</ThemedText>
              </View>
              <View style={styles.planHeroTextCol}>
                <ThemedText style={[styles.planTitle, { color: theme.text }]}>
                  {generatedPlan.tripTitle}
                </ThemedText>
                <ThemedText style={[styles.planSub, { color: theme.textSecondary }]}>
                  {generatedPlan.destination} · {generatedPlan.days.length} days · Est.{' '}
                  {formatCents(toCents(generatedPlan.estimatedTotalCost), generatedPlan.currency)}
                </ThemedText>
              </View>
            </View>

            {sourceLabel && (
              <View style={[styles.sourceTag, { backgroundColor: theme.pillMuted }]}>
                <Ionicons name="sparkles-outline" size={12} color={planAccent} />
                <ThemedText style={[styles.sourceTagText, { color: theme.textSecondary }]}>
                  {sourceLabel}
                </ThemedText>
              </View>
            )}

            {generatedPlan.summary ? (
              <ThemedText style={[styles.planSummary, { color: theme.textSecondary }]}>
                {generatedPlan.summary}
              </ThemedText>
            ) : null}

            {/* Selection Controls */}
            <View style={styles.selectRow}>
              <ThemedText style={[styles.selectCount, { color: theme.text }]}>
                {selectedStopKeys.size} of {totalStopsCount} stops selected
              </ThemedText>
              <Pressable
                onPress={() =>
                  setSelectedStopKeys(
                    selectedStopKeys.size === totalStopsCount
                      ? new Set()
                      : collectAllStopKeys(generatedPlan)
                  )
                }>
                <ThemedText style={[styles.selectToggleText, { color: theme.primary }]}>
                  {selectedStopKeys.size === totalStopsCount ? 'Clear all' : 'Select all'}
                </ThemedText>
              </Pressable>
            </View>

            {/* Apply Action Buttons */}
            <View style={styles.applyStack}>
              {activeTrip ? (
                <>
                  <Pressable
                    accessibilityRole="button"
                    disabled={selectedStopKeys.size === 0 || applyToTripMutation.isPending}
                    onPress={() => handleApplyToActiveTrip('append')}
                    style={({ pressed }) => [
                      styles.primaryBtn,
                      {
                        backgroundColor: planAccent,
                        opacity:
                          selectedStopKeys.size === 0 || applyToTripMutation.isPending
                            ? 0.55
                            : pressed
                              ? 0.88
                              : 1,
                      },
                    ]}>
                    {applyToTripMutation.isPending ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Ionicons name="checkmark-circle-outline" size={17} color="#FFFFFF" />
                    )}
                    <ThemedText numberOfLines={1} style={styles.primaryBtnText}>
                      Add {selectedStopKeys.size} stops to {activeTrip.title}
                    </ThemedText>
                  </Pressable>

                  <View style={styles.secondaryApplyRow}>
                    <Pressable
                      accessibilityRole="button"
                      disabled={selectedStopKeys.size === 0 || applyToTripMutation.isPending}
                      onPress={() => handleApplyToActiveTrip('replace_uncompleted')}
                      style={[styles.secondaryBtn, { backgroundColor: theme.pillMuted }]}>
                      <ThemedText
                        numberOfLines={1}
                        style={[styles.secondaryBtnText, { color: theme.text }]}>
                        Replace uncompleted
                      </ThemedText>
                    </Pressable>

                    <Pressable
                      accessibilityRole="button"
                      disabled={selectedStopKeys.size === 0 || createTripMutation.isPending}
                      onPress={handleCreateNewTrip}
                      style={[styles.secondaryBtn, { backgroundColor: theme.pillMuted }]}>
                      <ThemedText
                        numberOfLines={1}
                        style={[styles.secondaryBtnText, { color: theme.text }]}>
                        Save as new trip
                      </ThemedText>
                    </Pressable>
                  </View>
                </>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  disabled={selectedStopKeys.size === 0 || createTripMutation.isPending}
                  onPress={handleCreateNewTrip}
                  style={({ pressed }) => [
                    styles.primaryBtn,
                    {
                      backgroundColor: planAccent,
                      opacity:
                        selectedStopKeys.size === 0 || createTripMutation.isPending
                          ? 0.55
                          : pressed
                            ? 0.88
                            : 1,
                    },
                  ]}>
                  {createTripMutation.isPending ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Ionicons name="airplane-outline" size={17} color="#FFFFFF" />
                  )}
                  <ThemedText numberOfLines={1} style={styles.primaryBtnText}>
                    Create New Trip with {selectedStopKeys.size} Stops
                  </ThemedText>
                </Pressable>
              )}
            </View>
          </View>

          {/* Day Cards */}
          {generatedPlan.days.map((day) => (
            <View
              key={day.dayNumber}
              style={[
                styles.dayCard,
                { backgroundColor: theme.surfaceCard, borderColor: theme.border },
              ]}>
              <View style={styles.dayHeaderRow}>
                <View style={[styles.dayBadge, { backgroundColor: `${planAccent}18` }]}>
                  <ThemedText style={[styles.dayBadgeText, { color: planAccent }]}>
                    Day {day.dayNumber}
                  </ThemedText>
                </View>
                <ThemedText numberOfLines={1} style={[styles.dayThemeText, { color: theme.text }]}>
                  {day.theme}
                </ThemedText>
              </View>

              <View style={styles.stopsList}>
                {day.stops.map((stop, idx) => {
                  const key = buildAiStopSelectionKey(day.dayNumber, idx);
                  const checked = selectedStopKeys.has(key);
                  const catMeta = getItineraryCategoryMeta(stop.category);

                  return (
                    <Pressable
                      key={key}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked }}
                      onPress={() => toggleStopKey(key)}
                      style={[
                        styles.stopRow,
                        {
                          backgroundColor: checked ? theme.inputBackground : 'transparent',
                          borderColor: checked ? `${planAccent}40` : theme.border,
                        },
                      ]}>
                      <Ionicons
                        name={checked ? 'checkbox' : 'square-outline'}
                        size={20}
                        color={checked ? planAccent : theme.textSecondary}
                      />

                      <View style={styles.stopBody}>
                        <View style={styles.stopTopLine}>
                          <ThemedText style={[styles.stopTime, { color: planAccent }]}>
                            {stop.startTime}
                          </ThemedText>
                          <View
                            style={[
                              styles.stopCatPill,
                              { backgroundColor: `${catMeta.accentLight}18` },
                            ]}>
                            <ThemedText
                              style={[styles.stopCatText, { color: catMeta.accentLight }]}>
                              {catMeta.label}
                            </ThemedText>
                          </View>
                          {stop.estimatedCost > 0 && (
                            <ThemedText style={[styles.stopCost, { color: theme.textSecondary }]}>
                              {formatCents(toCents(stop.estimatedCost), generatedPlan.currency)}
                            </ThemedText>
                          )}
                        </View>

                        <ThemedText style={[styles.stopTitle, { color: theme.text }]}>
                          {stop.title}
                        </ThemedText>

                        {stop.locationName ? (
                          <ThemedText
                            numberOfLines={1}
                            style={[styles.stopLocation, { color: theme.textSecondary }]}>
                            📍 {stop.locationName}
                          </ThemedText>
                        ) : null}

                        {stop.notes ? (
                          <ThemedText style={[styles.stopNotes, { color: theme.textSecondary }]}>
                            {stop.notes}
                          </ThemedText>
                        ) : null}

                        {stop.tip ? (
                          <ThemedText style={[styles.stopTip, { color: planAccent }]}>
                            💡 {stop.tip}
                          </ThemedText>
                        ) : null}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ))}

          {/* Packing & Local Tips */}
          {(generatedPlan.packingTips.length > 0 || generatedPlan.localTips.length > 0) && (
            <View
              style={[
                styles.card,
                { backgroundColor: theme.surfaceCard, borderColor: theme.border },
              ]}>
              {generatedPlan.packingTips.length > 0 && (
                <View style={styles.tipsGroup}>
                  <ThemedText style={[styles.tipsHeading, { color: theme.text }]}>
                    🎒 Smart packing tips
                  </ThemedText>
                  {generatedPlan.packingTips.map((tip) => (
                    <ThemedText key={tip} style={[styles.tipLine, { color: theme.textSecondary }]}>
                      • {tip}
                    </ThemedText>
                  ))}
                </View>
              )}

              {generatedPlan.localTips.length > 0 && (
                <View style={styles.tipsGroup}>
                  <ThemedText style={[styles.tipsHeading, { color: theme.text }]}>
                    🧭 Local insider tips
                  </ThemedText>
                  {generatedPlan.localTips.map((tip) => (
                    <ThemedText key={tip} style={[styles.tipLine, { color: theme.textSecondary }]}>
                      • {tip}
                    </ThemedText>
                  ))}
                </View>
              )}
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
  textInput: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 10,
  },
  currencyPrefix: {
    fontSize: 13,
    fontWeight: '800',
  },
  chipScrollRow: {
    gap: 6,
    paddingVertical: 2,
  },
  miniChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  miniChipEmoji: {
    fontSize: 13,
  },
  miniChipText: {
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
  paceRow: {
    flexDirection: 'row',
    gap: 8,
  },
  paceCard: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 10,
    alignItems: 'center',
    gap: 2,
  },
  paceLabel: {
    fontSize: 13,
    fontWeight: '800',
  },
  paceMeta: {
    fontSize: 11,
    fontWeight: '600',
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
  notesInput: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    minHeight: 44,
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
  resultStack: {
    gap: Spacing.three,
  },
  planHeroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  planEmojiBox: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  planEmoji: {
    fontSize: 24,
  },
  planHeroTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  planTitle: {
    fontSize: 18,
    fontWeight: '800',
  },
  planSub: {
    fontSize: 13,
    fontWeight: '600',
  },
  sourceTag: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  sourceTagText: {
    fontSize: 11,
    fontWeight: '700',
  },
  planSummary: {
    fontSize: 13,
    lineHeight: 19,
  },
  selectRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  selectCount: {
    fontSize: 13,
    fontWeight: '700',
  },
  selectToggleText: {
    fontSize: 13,
    fontWeight: '800',
  },
  applyStack: {
    gap: 8,
  },
  secondaryApplyRow: {
    flexDirection: 'row',
    gap: 8,
  },
  secondaryBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11,
    paddingHorizontal: 10,
    borderRadius: 999,
  },
  secondaryBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  dayCard: {
    borderWidth: 1,
    borderRadius: 20,
    padding: Spacing.three,
    gap: 12,
  },
  dayHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  dayBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    flexShrink: 0,
  },
  dayBadgeText: {
    fontSize: 12,
    fontWeight: '800',
  },
  dayThemeText: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    fontWeight: '800',
  },
  stopsList: {
    gap: 10,
  },
  stopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  stopBody: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  stopTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  stopTime: {
    fontSize: 12,
    fontWeight: '800',
  },
  stopCatPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  stopCatText: {
    fontSize: 11,
    fontWeight: '700',
  },
  stopCost: {
    fontSize: 11,
    fontWeight: '700',
    marginLeft: 'auto',
  },
  stopTitle: {
    fontSize: 14,
    fontWeight: '800',
  },
  stopLocation: {
    fontSize: 12,
  },
  stopNotes: {
    fontSize: 12,
    lineHeight: 17,
  },
  stopTip: {
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 17,
  },
  tipsGroup: {
    gap: 6,
  },
  tipsHeading: {
    fontSize: 14,
    fontWeight: '800',
  },
  tipLine: {
    fontSize: 13,
    lineHeight: 19,
  },
});
