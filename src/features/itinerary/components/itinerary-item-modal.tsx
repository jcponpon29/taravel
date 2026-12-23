import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { Spacing } from '@/constants/theme';
import { generateUuid } from '@/database/uuid';
import { usePlaceAutocompleteQuery } from '@/features/explore/hooks/use-explore';
import {
  fetchPlaceDetails,
  type PlaceAutocompleteSuggestion,
} from '@/features/explore/places-service';
import {
  ITINERARY_CATEGORIES,
  QUICK_TIME_PRESETS,
} from '@/features/itinerary/constants';
import {
  itineraryItemFormSchema,
  type ItineraryItemFormInput,
} from '@/features/itinerary/schemas';
import type { TripDayInfo } from '@/features/trips/date-utils';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';
import type { ItineraryCategory, ItineraryItem } from '@/types/database';

const MINUTE_OPTIONS = ['00', '15', '30', '45'] as const;

function parseTimeParts(time24: string | null): {
  isAnytime: boolean;
  hour12: number;
  minute: string;
  period: 'AM' | 'PM';
} {
  if (!time24 || !/^([01][0-9]|2[0-3]):([0-5][0-9])$/.test(time24)) {
    return { isAnytime: true, hour12: 9, minute: '00', period: 'AM' };
  }
  const [hStr, mStr] = time24.split(':');
  const h24 = Number(hStr);
  const period: 'AM' | 'PM' = h24 >= 12 ? 'PM' : 'AM';
  const hour12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return { isAnytime: false, hour12, minute: mStr, period };
}

function buildTime24(hour12: number, minute: string, period: 'AM' | 'PM'): string {
  let h24 = hour12 % 12;
  if (period === 'PM') {
    h24 += 12;
  }
  return `${String(h24).padStart(2, '0')}:${minute}`;
}

export interface ItineraryItemModalProps {
  visible: boolean;
  tripDays: readonly TripDayInfo[];
  currency: string;
  accentColor: string;
  initialDayDate: string | null;
  editingItem: ItineraryItem | null;
  isSaving?: boolean;
  isDeleting?: boolean;
  onClose: () => void;
  onSave: (values: ItineraryItemFormInput) => void;
  onDelete?: (itemId: string) => void;
}

function ItineraryItemModalContent({
  tripDays,
  currency,
  accentColor,
  initialDayDate,
  editingItem,
  isSaving = false,
  isDeleting = false,
  onClose,
  onSave,
  onDelete,
}: Omit<ItineraryItemModalProps, 'visible'>) {
  const theme = useTheme();
  const scheme = useColorScheme();
  const isDark = scheme === 'dark';

  const initialParsedTime = parseTimeParts(editingItem ? editingItem.start_time : '09:00');

  const [title, setTitle] = useState(editingItem?.title ?? '');
  const [category, setCategory] = useState<ItineraryCategory>(editingItem?.category ?? 'activity');
  const [dayDate, setDayDate] = useState<string | null>(
    editingItem ? editingItem.day_date : initialDayDate
  );
  const [isAnytime, setIsAnytime] = useState(editingItem ? initialParsedTime.isAnytime : false);
  const [hour12, setHour12] = useState(initialParsedTime.hour12);
  const [minute, setMinute] = useState(initialParsedTime.minute);
  const [period, setPeriod] = useState<'AM' | 'PM'>(initialParsedTime.period);
  const [locationName, setLocationName] = useState(editingItem?.location_name ?? '');
  const [latitude, setLatitude] = useState<number | null>(editingItem?.latitude ?? null);
  const [longitude, setLongitude] = useState<number | null>(editingItem?.longitude ?? null);
  const [googlePlaceId, setGooglePlaceId] = useState<string | null>(
    editingItem?.google_place_id ?? null
  );
  const [showPlaceSuggestions, setShowPlaceSuggestions] = useState(false);
  const [sessionToken] = useState(() => generateUuid());
  const [estimatedCost, setEstimatedCost] = useState(
    editingItem && editingItem.estimated_cost !== null ? String(editingItem.estimated_cost) : ''
  );
  const [bookingRef, setBookingRef] = useState(editingItem?.booking_ref ?? '');
  const [notes, setNotes] = useState(editingItem?.notes ?? '');
  const [formError, setFormError] = useState<string | null>(null);

  const placeAutocomplete = usePlaceAutocompleteQuery({
    query: locationName,
    sessionToken,
    enabled: showPlaceSuggestions && locationName.trim().length >= 2,
  });

  const handlePickPlaceSuggestion = async (suggestion: PlaceAutocompleteSuggestion) => {
    setLocationName(suggestion.fullText || suggestion.mainText);
    setShowPlaceSuggestions(false);
    const immediatePlace = suggestion.curatedPlace ?? suggestion.resolvedPlace;
    if (immediatePlace) {
      setLatitude(immediatePlace.latitude);
      setLongitude(immediatePlace.longitude);
      setGooglePlaceId(immediatePlace.googlePlaceId);
      return;
    }
    const details = await fetchPlaceDetails(suggestion.placeId, sessionToken);
    if (details) {
      setLocationName(details.shortAddress || details.name);
      setLatitude(details.latitude);
      setLongitude(details.longitude);
      setGooglePlaceId(details.googlePlaceId);
    }
  };

  const handleSave = () => {
    const startTime = isAnytime ? null : buildTime24(hour12, minute, period);
    const candidate: ItineraryItemFormInput = {
      title,
      category,
      day_date: dayDate,
      start_time: startTime,
      location_name: locationName,
      latitude,
      longitude,
      google_place_id: googlePlaceId,
      estimated_cost: estimatedCost,
      booking_ref: bookingRef,
      notes,
    };

    const parsed = itineraryItemFormSchema.safeParse(candidate);
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Please check the stop details.');
      return;
    }

    setFormError(null);
    onSave(candidate);
  };

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: theme.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {/* Header */}
        <View style={[styles.header, { borderBottomColor: theme.border }]}>
          <ThemedText style={[styles.headerTitle, { color: theme.text }]}>
            {editingItem ? 'Edit stop' : 'Add itinerary stop'}
          </ThemedText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close stop editor"
            hitSlop={10}
            onPress={onClose}
            style={[styles.closeBtn, { backgroundColor: theme.pillMuted }]}>
            <Ionicons name="close" size={20} color={theme.text} />
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <TextField
            label="What's the plan?"
            placeholder="e.g. Sunset at Cloud 9, Flight PR 2971, Ramen dinner"
            value={title}
            onChangeText={setTitle}
            autoFocus={!editingItem}
          />

          {/* Category chips */}
          <View style={styles.section}>
            <ThemedText type="smallBold">Category</ThemedText>
            <View style={styles.categoryWrap}>
              {ITINERARY_CATEGORIES.map((cat) => {
                const active = category === cat.id;
                const catAccent = isDark ? cat.accentDark : cat.accentLight;
                const catBg = isDark ? cat.pillBgDark : cat.pillBgLight;
                return (
                  <Pressable
                    key={cat.id}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active }}
                    onPress={() => setCategory(cat.id)}
                    style={[
                      styles.categoryChip,
                      {
                        backgroundColor: active ? catAccent : catBg,
                        borderColor: active ? catAccent : 'transparent',
                      },
                    ]}>
                    <Ionicons
                      name={cat.icon}
                      size={14}
                      color={active ? '#FFFFFF' : catAccent}
                    />
                    <ThemedText
                      style={[
                        styles.categoryChipText,
                        { color: active ? '#FFFFFF' : catAccent },
                      ]}>
                      {cat.label}
                    </ThemedText>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* Day assignment strip */}
          <View style={styles.section}>
            <ThemedText type="smallBold">Day</ThemedText>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.dayStrip}>
              {tripDays.map((day) => {
                const active = dayDate === day.isoDate;
                return (
                  <Pressable
                    key={day.isoDate}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active }}
                    onPress={() => setDayDate(day.isoDate)}
                    style={[
                      styles.dayChip,
                      {
                        backgroundColor: active ? accentColor : theme.surfaceCard,
                        borderColor: active ? accentColor : theme.border,
                      },
                    ]}>
                    <ThemedText
                      style={[
                        styles.dayChipTitle,
                        { color: active ? '#FFFFFF' : theme.text },
                      ]}>
                      Day {day.dayNumber}
                    </ThemedText>
                    <ThemedText
                      style={[
                        styles.dayChipSub,
                        { color: active ? 'rgba(255,255,255,0.88)' : theme.textSecondary },
                      ]}>
                      {day.shortLabel}
                    </ThemedText>
                  </Pressable>
                );
              })}

              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ selected: dayDate === null }}
                onPress={() => setDayDate(null)}
                style={[
                  styles.dayChip,
                  {
                    backgroundColor: dayDate === null ? accentColor : theme.surfaceCard,
                    borderColor: dayDate === null ? accentColor : theme.border,
                  },
                ]}>
                <ThemedText
                  style={[
                    styles.dayChipTitle,
                    { color: dayDate === null ? '#FFFFFF' : theme.text },
                  ]}>
                  Ideas
                </ThemedText>
                <ThemedText
                  style={[
                    styles.dayChipSub,
                    {
                      color:
                        dayDate === null ? 'rgba(255,255,255,0.88)' : theme.textSecondary,
                    },
                  ]}>
                  Unscheduled
                </ThemedText>
              </Pressable>
            </ScrollView>
          </View>

          {/* Time picker (cross-platform structured controls + presets + Anytime) */}
          <View style={styles.section}>
            <View style={styles.timeHeaderRow}>
              <ThemedText type="smallBold">Time</ThemedText>
              <Pressable
                accessibilityRole="switch"
                accessibilityState={{ checked: isAnytime }}
                onPress={() => setIsAnytime((prev) => !prev)}
                style={[
                  styles.anytimeChip,
                  { backgroundColor: isAnytime ? accentColor : theme.pillMuted },
                ]}>
                <ThemedText
                  style={[
                    styles.anytimeText,
                    { color: isAnytime ? '#FFFFFF' : theme.textSecondary },
                  ]}>
                  {isAnytime ? 'Anytime ✓' : 'Set Anytime'}
                </ThemedText>
              </Pressable>
            </View>

            {!isAnytime && (
              <View
                style={[
                  styles.timeCard,
                  {
                    backgroundColor: theme.surfaceCard,
                    borderColor: theme.border,
                  },
                ]}>
                {/* Quick time presets */}
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.timePresetRow}>
                  {QUICK_TIME_PRESETS.map((preset) => {
                    const current24 = buildTime24(hour12, minute, period);
                    const active = current24 === preset.value;
                    return (
                      <Pressable
                        key={preset.value}
                        accessibilityRole="button"
                        onPress={() => {
                          const parsed = parseTimeParts(preset.value);
                          setHour12(parsed.hour12);
                          setMinute(parsed.minute);
                          setPeriod(parsed.period);
                        }}
                        style={[
                          styles.timePresetChip,
                          {
                            backgroundColor: active ? accentColor : theme.pillMuted,
                          },
                        ]}>
                        <ThemedText
                          style={[
                            styles.timePresetText,
                            { color: active ? '#FFFFFF' : theme.textSecondary },
                          ]}>
                          {preset.label}
                        </ThemedText>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                {/* Fine-grained Hour / Minute / AM-PM controls */}
                <View style={styles.timeControlRow}>
                  <View style={styles.hourStepper}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Previous hour"
                      onPress={() => setHour12((h) => (h === 1 ? 12 : h - 1))}
                      style={[styles.stepBtn, { backgroundColor: theme.pillMuted }]}>
                      <Ionicons name="remove" size={16} color={theme.text} />
                    </Pressable>
                    <ThemedText style={[styles.hourDisplay, { color: theme.text }]}>
                      {hour12}:{minute}
                    </ThemedText>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Next hour"
                      onPress={() => setHour12((h) => (h === 12 ? 1 : h + 1))}
                      style={[styles.stepBtn, { backgroundColor: theme.pillMuted }]}>
                      <Ionicons name="add" size={16} color={theme.text} />
                    </Pressable>
                  </View>

                  <View style={styles.periodToggle}>
                    {(['AM', 'PM'] as const).map((p) => (
                      <Pressable
                        key={p}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: period === p }}
                        onPress={() => setPeriod(p)}
                        style={[
                          styles.periodBtn,
                          {
                            backgroundColor: period === p ? accentColor : theme.pillMuted,
                          },
                        ]}>
                        <ThemedText
                          style={[
                            styles.periodBtnText,
                            { color: period === p ? '#FFFFFF' : theme.textSecondary },
                          ]}>
                          {p}
                        </ThemedText>
                      </Pressable>
                    ))}
                  </View>
                </View>

                <View style={styles.minuteRow}>
                  {MINUTE_OPTIONS.map((m) => (
                    <Pressable
                      key={m}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: minute === m }}
                      onPress={() => setMinute(m)}
                      style={[
                        styles.minuteChip,
                        {
                          backgroundColor: minute === m ? `${accentColor}20` : theme.pillMuted,
                          borderColor: minute === m ? accentColor : 'transparent',
                        },
                      ]}>
                      <ThemedText
                        style={[
                          styles.minuteChipText,
                          { color: minute === m ? accentColor : theme.textSecondary },
                        ]}>
                        :{m}
                      </ThemedText>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}
          </View>

          <View style={styles.section}>
            <TextField
              label="Location / place (optional)"
              placeholder="e.g. Cloud 9 Boardwalk, NAIA Terminal 3"
              value={locationName}
              onFocus={() => setShowPlaceSuggestions(true)}
              onChangeText={(text) => {
                setLocationName(text);
                setShowPlaceSuggestions(true);
                if (!text.trim()) {
                  setLatitude(null);
                  setLongitude(null);
                  setGooglePlaceId(null);
                }
              }}
            />
            {latitude !== null && longitude !== null && (
              <View style={[styles.pinnedBadge, { backgroundColor: theme.successBackground }]}>
                <Ionicons name="location" size={12} color={theme.success} />
                <ThemedText style={[styles.pinnedBadgeText, { color: theme.success }]}>
                  Pinned on trip map ({latitude.toFixed(3)}, {longitude.toFixed(3)})
                </ThemedText>
              </View>
            )}
            {showPlaceSuggestions &&
              (placeAutocomplete.data?.suggestions.length ?? 0) > 0 && (
                <View
                  style={[
                    styles.suggestionsBox,
                    { backgroundColor: theme.surfaceCard, borderColor: theme.border },
                  ]}>
                  {placeAutocomplete.data?.suggestions.slice(0, 4).map((suggestion) => (
                    <Pressable
                      key={suggestion.placeId}
                      onPress={() => void handlePickPlaceSuggestion(suggestion)}
                      style={[styles.suggestionItem, { borderBottomColor: theme.border }]}>
                      <Ionicons name="pin-outline" size={14} color={accentColor} />
                      <View style={styles.suggestionTextWrap}>
                        <ThemedText style={[styles.suggestionMainText, { color: theme.text }]}>
                          {suggestion.mainText}
                        </ThemedText>
                        {suggestion.secondaryText ? (
                          <ThemedText
                            numberOfLines={1}
                            style={[styles.suggestionSubText, { color: theme.textSecondary }]}>
                            {suggestion.secondaryText}
                          </ThemedText>
                        ) : null}
                      </View>
                    </Pressable>
                  ))}
                </View>
              )}
          </View>

          <View style={styles.twoCol}>
            <View style={styles.colHalf}>
              <TextField
                label={`Est. cost (${currency})`}
                placeholder="0"
                keyboardType="decimal-pad"
                value={estimatedCost}
                onChangeText={setEstimatedCost}
              />
            </View>
            <View style={styles.colHalf}>
              <TextField
                label="Booking ref"
                placeholder="PNR / code"
                autoCapitalize="characters"
                value={bookingRef}
                onChangeText={setBookingRef}
              />
            </View>
          </View>

          <TextField
            label="Notes (optional)"
            placeholder="Gate info, reservation name, dress code..."
            value={notes}
            onChangeText={setNotes}
            multiline
            numberOfLines={3}
            textAlignVertical="top"
            style={styles.notesInput}
          />

          {formError ? (
            <View style={[styles.errorBox, { backgroundColor: theme.errorBackground }]}>
              <Ionicons name="alert-circle-outline" size={16} color={theme.error} />
              <ThemedText style={[styles.errorText, { color: theme.error }]}>
                {formError}
              </ThemedText>
            </View>
          ) : null}
        </ScrollView>

        <View style={[styles.footer, { borderTopColor: theme.border }]}>
          <Button
            label={editingItem ? 'Save stop' : 'Add stop to itinerary'}
            pill
            loading={isSaving}
            onPress={handleSave}
          />
          {editingItem && onDelete && (
            <Button
              label="Remove stop"
              variant="danger"
              pill
              loading={isDeleting}
              onPress={() => onDelete(editingItem.id)}
            />
          )}
        </View>
      </KeyboardAvoidingView>
  );
}

export function ItineraryItemModal({ visible, ...rest }: ItineraryItemModalProps) {
  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={rest.onClose}>
      {visible ? (
        <ItineraryItemModalContent
          key={`${rest.editingItem?.id ?? 'new'}:${rest.initialDayDate ?? 'unscheduled'}`}
          {...rest}
        />
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.four,
    paddingBottom: Spacing.three,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '800',
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    padding: Spacing.four,
    gap: Spacing.three,
  },
  section: {
    gap: Spacing.two,
  },
  categoryWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  categoryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  categoryChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  dayStrip: {
    gap: 8,
  },
  dayChip: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    minWidth: 74,
  },
  dayChipTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  dayChipSub: {
    fontSize: 11,
    fontWeight: '500',
  },
  timeHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  anytimeChip: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
  },
  anytimeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  timeCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  timePresetRow: {
    gap: 6,
  },
  timePresetChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  timePresetText: {
    fontSize: 12,
    fontWeight: '700',
  },
  timeControlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  hourStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  stepBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hourDisplay: {
    fontSize: 20,
    fontWeight: '800',
    minWidth: 58,
    textAlign: 'center',
  },
  periodToggle: {
    flexDirection: 'row',
    gap: 6,
  },
  periodBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  periodBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  minuteRow: {
    flexDirection: 'row',
    gap: 8,
  },
  minuteChip: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
  },
  minuteChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  twoCol: {
    flexDirection: 'row',
    gap: Spacing.three,
  },
  colHalf: {
    flex: 1,
  },
  notesInput: {
    minHeight: 74,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: 12,
  },
  errorText: {
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  footer: {
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: Spacing.two,
  },
  pinnedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  pinnedBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  suggestionsBox: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  suggestionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  suggestionTextWrap: {
    flex: 1,
    gap: 1,
  },
  suggestionMainText: {
    fontSize: 13,
    fontWeight: '700',
  },
  suggestionSubText: {
    fontSize: 11,
  },
});
