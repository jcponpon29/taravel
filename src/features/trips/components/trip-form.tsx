import { Ionicons } from '@expo/vector-icons';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMemo, useRef, useState, type ComponentRef } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { Spacing } from '@/constants/theme';
import {
  searchHomeBaseLocations,
  type HomeBaseSuggestion,
} from '@/features/auth/location-suggestions';
import { SUPPORTED_CURRENCIES } from '@/features/auth/passport-utils';
import { CalendarRangePicker } from '@/features/trips/components/calendar-range-picker';
import {
  getTripThemeSwatch,
  QUICK_START_DESTINATIONS,
  TRIP_COVER_EMOJIS,
  TRIP_COVER_THEMES,
} from '@/features/trips/constants';
import {
  addDaysToIsoDate,
  diffIsoDays,
  formatShortDate,
  getTodayIsoDate,
  planTripDateChange,
  type DateOverflowStrategy,
} from '@/features/trips/date-utils';
import { tripFormSchema, type TripFormValues } from '@/features/trips/schemas';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';
import type { ItineraryItem } from '@/types/database';

export interface TripFormSubmitPayload {
  values: TripFormValues;
  shiftItems: boolean;
  overflowStrategy: DateOverflowStrategy;
}

export interface TripFormProps {
  mode: 'create' | 'edit';
  initialValues: TripFormValues;
  existingItineraryItems?: readonly ItineraryItem[];
  isSubmitting?: boolean;
  submitError?: string | null;
  onSubmit: (payload: TripFormSubmitPayload) => void;
  onDelete?: () => void;
  isDeleting?: boolean;
}

export function TripForm({
  mode,
  initialValues,
  existingItineraryItems = [],
  isSubmitting = false,
  submitError,
  onSubmit,
  onDelete,
  isDeleting = false,
}: TripFormProps) {
  const theme = useTheme();
  const scheme = useColorScheme();
  const isDark = scheme === 'dark';

  const [showCalendar, setShowCalendar] = useState(mode === 'create');
  const [showDestSuggestions, setShowDestSuggestions] = useState(false);
  const [hasCustomTitle, setHasCustomTitle] = useState(
    mode === 'edit' || initialValues.title.trim().length > 0
  );
  const [shiftItems, setShiftItems] = useState(true);
  const [overflowStrategy, setOverflowStrategy] = useState<DateOverflowStrategy>('unschedule');
  const destinationInputRef = useRef<ComponentRef<typeof TextInput>>(null);

  const {
    control,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<TripFormValues>({
    resolver: zodResolver(tripFormSchema),
    defaultValues: initialValues,
  });

  const watchedDestination = useWatch({ control, name: 'destination' });
  const watchedStartDate = useWatch({ control, name: 'start_date' });
  const watchedEndDate = useWatch({ control, name: 'end_date' });
  const watchedTheme = useWatch({ control, name: 'cover_theme' });
  const watchedEmoji = useWatch({ control, name: 'cover_emoji' });
  const watchedTravelers = useWatch({ control, name: 'travelers_count' });
  const watchedCurrency = useWatch({ control, name: 'currency' });

  const activeSwatch = getTripThemeSwatch(watchedTheme);
  const activeAccent = isDark ? activeSwatch.accentDark : activeSwatch.accentLight;

  const destinationSuggestions = useMemo(
    () => searchHomeBaseLocations(watchedDestination, 6),
    [watchedDestination]
  );

  const totalDays = useMemo(
    () => Math.max(1, diffIsoDays(watchedStartDate, watchedEndDate) + 1),
    [watchedStartDate, watchedEndDate]
  );

  const dateChangePlan = useMemo(() => {
    if (mode !== 'edit' || existingItineraryItems.length === 0) {
      return null;
    }
    return planTripDateChange({
      oldStartDate: initialValues.start_date,
      oldEndDate: initialValues.end_date,
      newStartDate: watchedStartDate,
      newEndDate: watchedEndDate,
      items: existingItineraryItems,
      shiftItems,
      overflowStrategy,
    });
  }, [
    mode,
    existingItineraryItems,
    initialValues.start_date,
    initialValues.end_date,
    watchedStartDate,
    watchedEndDate,
    shiftItems,
    overflowStrategy,
  ]);

  const handleSelectSuggestion = (item: HomeBaseSuggestion) => {
    setValue('destination', item.name, { shouldValidate: true });
    setValue('destination_region', item.region);
    setValue('destination_country', item.country);
    if (!hasCustomTitle) {
      setValue('title', `${item.name} trip`, { shouldValidate: true });
    }
    setShowDestSuggestions(false);
  };

  const handleQuickStart = (preset: (typeof QUICK_START_DESTINATIONS)[number]) => {
    const start = addDaysToIsoDate(getTodayIsoDate(), 14);
    const end = addDaysToIsoDate(start, preset.defaultDays - 1);
    setValue('title', preset.title, { shouldValidate: true });
    setValue('destination', preset.destination, { shouldValidate: true });
    setValue('destination_region', preset.region);
    setValue('destination_country', preset.country);
    setValue('cover_theme', preset.theme);
    setValue('cover_emoji', preset.emoji);
    setValue('start_date', start, { shouldValidate: true });
    setValue('end_date', end, { shouldValidate: true });
    setHasCustomTitle(true);
    setShowDestSuggestions(false);
  };

  const submitHandler = handleSubmit((values) => {
    onSubmit({
      values,
      shiftItems,
      overflowStrategy,
    });
  });

  return (
    <View style={styles.formRoot}>
      {/* Mayi signature natural-language interactive sentence builder */}
      <View
        style={[
          styles.sentenceCard,
          {
            backgroundColor: isDark ? activeSwatch.cardBgDark : activeSwatch.cardBgLight,
            borderColor: `${activeAccent}45`,
          },
        ]}>
        <View style={styles.sentenceHeader}>
          <ThemedText style={styles.sentenceEmoji}>{watchedEmoji}</ThemedText>
          <ThemedText style={[styles.sentenceBadge, { color: activeAccent }]}>
            {totalDays} {totalDays === 1 ? 'day' : 'days'} · {Math.max(0, totalDays - 1)}{' '}
            {totalDays - 1 === 1 ? 'night' : 'nights'}
          </ThemedText>
        </View>

        <View style={styles.sentenceWrap}>
          <ThemedText style={[styles.sentenceText, { color: theme.text }]}>
            You&apos;re going to
          </ThemedText>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Edit trip destination"
            onPress={() => {
              setShowDestSuggestions(true);
              destinationInputRef.current?.focus();
            }}
            style={[
              styles.inlineChip,
              {
                backgroundColor: theme.surfaceCard,
                borderColor: `${activeAccent}55`,
              },
            ]}>
            <Ionicons name="briefcase-outline" size={14} color={activeAccent} />
            <ThemedText style={[styles.inlineChipText, { color: activeAccent }]} numberOfLines={1}>
              {watchedDestination.trim() || 'pick a destination'}
            </ThemedText>
          </Pressable>

          <ThemedText style={[styles.sentenceText, { color: theme.text }]}>from</ThemedText>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Pick departure date"
            onPress={() => setShowCalendar((prev) => !prev)}
            style={[
              styles.inlineChip,
              {
                backgroundColor: theme.surfaceCard,
                borderColor: showCalendar ? activeAccent : theme.border,
              },
            ]}>
            <Ionicons name="airplane-outline" size={14} color={activeAccent} />
            <ThemedText style={[styles.inlineChipText, { color: activeAccent }]}>
              {formatShortDate(watchedStartDate)}
            </ThemedText>
          </Pressable>

          <ThemedText style={[styles.sentenceText, { color: theme.text }]}>to</ThemedText>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Pick return date"
            onPress={() => setShowCalendar((prev) => !prev)}
            style={[
              styles.inlineChip,
              {
                backgroundColor: theme.surfaceCard,
                borderColor: showCalendar ? activeAccent : theme.border,
              },
            ]}>
            <Ionicons name="airplane-outline" size={14} color={activeAccent} />
            <ThemedText style={[styles.inlineChipText, { color: activeAccent }]}>
              {formatShortDate(watchedEndDate)}
            </ThemedText>
          </Pressable>
        </View>
      </View>

      {/* Quick-start destination ideas when creating a trip */}
      {mode === 'create' && (
        <View style={styles.section}>
          <ThemedText type="smallBold" themeColor="textSecondary">
            Popular quick starts
          </ThemedText>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.quickStartRow}>
            {QUICK_START_DESTINATIONS.map((preset) => (
              <Pressable
                key={preset.destination}
                accessibilityRole="button"
                onPress={() => handleQuickStart(preset)}
                style={[
                  styles.quickStartChip,
                  {
                    backgroundColor: theme.surfaceCard,
                    borderColor: theme.border,
                  },
                ]}>
                <ThemedText style={styles.quickStartEmoji}>{preset.emoji}</ThemedText>
                <ThemedText style={[styles.quickStartText, { color: theme.text }]}>
                  {preset.destination}
                </ThemedText>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      )}

      {/* Destination input with offline-instant autocomplete */}
      <View style={styles.section}>
        <Controller
          control={control}
          name="destination"
          render={({ field: { onChange, onBlur, value } }) => (
            <View style={styles.fieldGap}>
              <ThemedText type="smallBold">Where to?</ThemedText>
              <View
                style={[
                  styles.destInputWrap,
                  {
                    backgroundColor: theme.inputBackground,
                    borderColor: errors.destination
                      ? theme.error
                      : showDestSuggestions
                        ? activeAccent
                        : theme.border,
                  },
                ]}>
                <Ionicons name="search-outline" size={18} color={theme.textSecondary} />
                <TextInput
                  ref={destinationInputRef}
                  accessibilityLabel="Trip destination"
                  placeholder="Siargao, Tokyo, El Nido, Seoul..."
                  placeholderTextColor={theme.textSecondary}
                  value={value}
                  onFocus={() => setShowDestSuggestions(true)}
                  onBlur={() => {
                    onBlur();
                    setTimeout(() => setShowDestSuggestions(false), 180);
                  }}
                  onChangeText={(text) => {
                    onChange(text);
                    setShowDestSuggestions(true);
                    if (!hasCustomTitle && text.trim()) {
                      setValue('title', `${text.trim()} trip`);
                    }
                  }}
                  style={[styles.destInput, { color: theme.text }]}
                />
                {value.length > 0 && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Clear destination"
                    hitSlop={8}
                    onPress={() => {
                      onChange('');
                      setValue('destination_region', '');
                      setValue('destination_country', '');
                    }}>
                    <Ionicons name="close-circle" size={18} color={theme.textSecondary} />
                  </Pressable>
                )}
              </View>
              {errors.destination?.message ? (
                <ThemedText type="small" style={{ color: theme.error }}>
                  {errors.destination.message}
                </ThemedText>
              ) : null}
            </View>
          )}
        />

        {showDestSuggestions && destinationSuggestions.length > 0 && (
          <View
            style={[
              styles.dropdown,
              {
                backgroundColor: theme.surfaceCard,
                borderColor: theme.border,
              },
            ]}>
            {destinationSuggestions.map((item) => (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                onPress={() => handleSelectSuggestion(item)}
                style={({ pressed }) => [
                  styles.suggestionRow,
                  { borderBottomColor: theme.border },
                  pressed && { backgroundColor: theme.pillMuted },
                ]}>
                <Ionicons name="location-outline" size={16} color={activeAccent} />
                <View style={styles.suggestionTextCol}>
                  <ThemedText style={[styles.suggestionTitle, { color: theme.text }]}>
                    {item.name}
                  </ThemedText>
                  <ThemedText style={[styles.suggestionSub, { color: theme.textSecondary }]}>
                    {item.subtitle}
                  </ThemedText>
                </View>
              </Pressable>
            ))}
          </View>
        )}
      </View>

      {/* Visual Travel Dates Calendar Range Picker */}
      <View style={styles.section}>
        <Pressable
          accessibilityRole="button"
          onPress={() => setShowCalendar((prev) => !prev)}
          style={styles.sectionToggleHeader}>
          <View style={styles.sectionTitleRow}>
            <Ionicons name="calendar-outline" size={18} color={activeAccent} />
            <ThemedText type="smallBold">Travel dates</ThemedText>
          </View>
          <ThemedText style={[styles.toggleLink, { color: activeAccent }]}>
            {showCalendar ? 'Hide calendar' : 'Change dates'}
          </ThemedText>
        </Pressable>

        {showCalendar && (
          <CalendarRangePicker
            startDate={watchedStartDate}
            endDate={watchedEndDate}
            accentColor={activeAccent}
            onChangeRange={(nextStart, nextEnd) => {
              setValue('start_date', nextStart, { shouldValidate: true });
              setValue('end_date', nextEnd, { shouldValidate: true });
            }}
          />
        )}

        {(errors.start_date?.message || errors.end_date?.message) && (
          <ThemedText type="small" style={{ color: theme.error }}>
            {errors.start_date?.message || errors.end_date?.message}
          </ThemedText>
        )}

        {/* Smart date shift & overflow warning in Edit Mode */}
        {dateChangePlan?.hasDateChange && (dateChangePlan.shiftedCount > 0 || dateChangePlan.overflowCount > 0) && (
          <View
            style={[
              styles.shiftCard,
              {
                backgroundColor: theme.warningBackground,
                borderColor: `${theme.warning}45`,
              },
            ]}>
            <View style={styles.shiftHeaderRow}>
              <Ionicons name="calendar-clear-outline" size={16} color={theme.warning} />
              <ThemedText style={[styles.shiftTitle, { color: theme.warning }]}>
                Itinerary stops on changed dates
              </ThemedText>
            </View>

            {dateChangePlan.dayDelta !== 0 && (
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: shiftItems }}
                onPress={() => setShiftItems((prev) => !prev)}
                style={styles.shiftToggleRow}>
                <View
                  style={[
                    styles.miniCheck,
                    {
                      backgroundColor: shiftItems ? theme.primary : 'transparent',
                      borderColor: theme.primary,
                    },
                  ]}>
                  {shiftItems && <Ionicons name="checkmark" size={12} color="#FFFFFF" />}
                </View>
                <ThemedText style={[styles.shiftBody, { color: theme.text }]}>
                  Shift scheduled stops by {dateChangePlan.dayDelta > 0 ? `+${dateChangePlan.dayDelta}` : dateChangePlan.dayDelta}{' '}
                  {Math.abs(dateChangePlan.dayDelta) === 1 ? 'day' : 'days'}
                </ThemedText>
              </Pressable>
            )}

            {dateChangePlan.overflowCount > 0 && (
              <View style={styles.overflowSection}>
                <ThemedText style={[styles.shiftBody, { color: theme.text }]}>
                  {dateChangePlan.overflowCount} {dateChangePlan.overflowCount === 1 ? 'stop falls' : 'stops fall'} outside the new range:
                </ThemedText>
                <View style={styles.overflowPills}>
                  <Pressable
                    accessibilityRole="radio"
                    accessibilityState={{ selected: overflowStrategy === 'unschedule' }}
                    onPress={() => setOverflowStrategy('unschedule')}
                    style={[
                      styles.overflowPill,
                      {
                        backgroundColor:
                          overflowStrategy === 'unschedule' ? theme.primary : theme.surfaceCard,
                      },
                    ]}>
                    <ThemedText
                      style={[
                        styles.overflowPillText,
                        { color: overflowStrategy === 'unschedule' ? '#FFFFFF' : theme.text },
                      ]}>
                      Move to Unscheduled
                    </ThemedText>
                  </Pressable>

                  <Pressable
                    accessibilityRole="radio"
                    accessibilityState={{ selected: overflowStrategy === 'clamp' }}
                    onPress={() => setOverflowStrategy('clamp')}
                    style={[
                      styles.overflowPill,
                      {
                        backgroundColor:
                          overflowStrategy === 'clamp' ? theme.primary : theme.surfaceCard,
                      },
                    ]}>
                    <ThemedText
                      style={[
                        styles.overflowPillText,
                        { color: overflowStrategy === 'clamp' ? '#FFFFFF' : theme.text },
                      ]}>
                      Keep on nearest day
                    </ThemedText>
                  </Pressable>
                </View>
              </View>
            )}
          </View>
        )}
      </View>

      {/* Trip Title */}
      <Controller
        control={control}
        name="title"
        render={({ field: { onChange, onBlur, value } }) => (
          <TextField
            label="Trip name"
            placeholder="e.g. Siargao surf week"
            value={value}
            onBlur={onBlur}
            onChangeText={(text) => {
              setHasCustomTitle(text.trim().length > 0);
              onChange(text);
            }}
            error={errors.title?.message}
          />
        )}
      />

      {/* Sticky-note Cover Theme & Emoji */}
      <View style={styles.section}>
        <ThemedText type="smallBold">Sticky-note vibe</ThemedText>
        <View style={styles.swatchRow}>
          {TRIP_COVER_THEMES.map((swatch) => {
            const active = watchedTheme === swatch.id;
            const color = isDark ? swatch.accentDark : swatch.accentLight;
            return (
              <Pressable
                key={swatch.id}
                accessibilityRole="radio"
                accessibilityLabel={`${swatch.label} theme`}
                accessibilityState={{ selected: active }}
                onPress={() => setValue('cover_theme', swatch.id)}
                style={[
                  styles.swatchPill,
                  {
                    backgroundColor: isDark ? swatch.cardBgDark : swatch.cardBgLight,
                    borderColor: active ? color : theme.border,
                    borderWidth: active ? 2 : 1,
                  },
                ]}>
                <View style={[styles.swatchDot, { backgroundColor: color }]} />
                <ThemedText style={[styles.swatchLabel, { color: theme.text }]}>
                  {swatch.label}
                </ThemedText>
              </Pressable>
            );
          })}
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.emojiRow}>
          {TRIP_COVER_EMOJIS.map((emoji) => {
            const active = watchedEmoji === emoji;
            return (
              <Pressable
                key={emoji}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                onPress={() => setValue('cover_emoji', emoji)}
                style={[
                  styles.emojiBtn,
                  {
                    backgroundColor: active ? `${activeAccent}20` : theme.surfaceCard,
                    borderColor: active ? activeAccent : theme.border,
                  },
                ]}>
                <ThemedText style={styles.emojiBtnText}>{emoji}</ThemedText>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {/* Travelers & Currency Row */}
      <View style={styles.rowTwoCol}>
        <View style={[styles.compactCard, { backgroundColor: theme.surfaceCard, borderColor: theme.border }]}>
          <ThemedText type="smallBold">Travelers</ThemedText>
          <View style={styles.stepperRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Decrease travelers"
              onPress={() =>
                setValue('travelers_count', Math.max(1, Number(watchedTravelers) - 1), {
                  shouldValidate: true,
                })
              }
              style={[styles.stepperBtn, { backgroundColor: theme.pillMuted }]}>
              <Ionicons name="remove" size={16} color={theme.text} />
            </Pressable>
            <ThemedText style={[styles.stepperValue, { color: theme.text }]}>
              {watchedTravelers}
            </ThemedText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Increase travelers"
              onPress={() =>
                setValue('travelers_count', Math.min(99, Number(watchedTravelers) + 1), {
                  shouldValidate: true,
                })
              }
              style={[styles.stepperBtn, { backgroundColor: theme.pillMuted }]}>
              <Ionicons name="add" size={16} color={theme.text} />
            </Pressable>
          </View>
        </View>

        <View style={[styles.compactCard, { backgroundColor: theme.surfaceCard, borderColor: theme.border }]}>
          <ThemedText type="smallBold">Currency</ThemedText>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.currencyRow}>
            {SUPPORTED_CURRENCIES.map((code) => {
              const active = watchedCurrency === code;
              return (
                <Pressable
                  key={code}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                  onPress={() => setValue('currency', code, { shouldValidate: true })}
                  style={[
                    styles.currencyChip,
                    {
                      backgroundColor: active ? activeAccent : theme.pillMuted,
                    },
                  ]}>
                  <ThemedText
                    style={[
                      styles.currencyText,
                      { color: active ? '#FFFFFF' : theme.textSecondary },
                    ]}>
                    {code}
                  </ThemedText>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      </View>

      {/* Optional Trip Notes */}
      <Controller
        control={control}
        name="notes"
        render={({ field: { onChange, onBlur, value } }) => (
          <TextField
            label="Trip notes (optional)"
            placeholder="Flight numbers, surf gear reminders, packing ideas..."
            value={value}
            onBlur={onBlur}
            onChangeText={onChange}
            multiline
            numberOfLines={3}
            textAlignVertical="top"
            style={styles.notesInput}
            error={errors.notes?.message}
          />
        )}
      />

      {submitError ? (
        <View style={[styles.errorBox, { backgroundColor: theme.errorBackground }]}>
          <Ionicons name="alert-circle-outline" size={16} color={theme.error} />
          <ThemedText style={[styles.errorText, { color: theme.error }]}>{submitError}</ThemedText>
        </View>
      ) : null}

      <View style={styles.actionsCol}>
        <Button
          label={mode === 'create' ? 'Create trip' : 'Save trip changes'}
          pill
          loading={isSubmitting}
          onPress={() => {
            void submitHandler();
          }}
        />

        {mode === 'edit' && onDelete && (
          <Button
            label="Delete trip"
            variant="danger"
            pill
            loading={isDeleting}
            onPress={onDelete}
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  formRoot: {
    gap: Spacing.four,
  },
  sentenceCard: {
    borderRadius: 22,
    borderWidth: 1.25,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  sentenceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sentenceEmoji: {
    fontSize: 24,
    lineHeight: 28,
  },
  sentenceBadge: {
    fontSize: 12,
    fontWeight: '700',
  },
  sentenceWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  sentenceText: {
    fontSize: 18,
    lineHeight: 28,
    fontWeight: '600',
  },
  inlineChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: '100%',
  },
  inlineChipText: {
    fontSize: 15,
    fontWeight: '700',
  },
  section: {
    gap: Spacing.two,
  },
  fieldGap: {
    gap: Spacing.one,
  },
  quickStartRow: {
    gap: Spacing.two,
    paddingVertical: 2,
  },
  quickStartChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  quickStartEmoji: {
    fontSize: 14,
  },
  quickStartText: {
    fontSize: 13,
    fontWeight: '600',
  },
  destInputWrap: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    gap: Spacing.two,
  },
  destInput: {
    flex: 1,
    fontSize: 16,
    paddingVertical: Spacing.two,
  },
  dropdown: {
    borderWidth: 1,
    borderRadius: 14,
    overflow: 'hidden',
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  suggestionTextCol: {
    flex: 1,
  },
  suggestionTitle: {
    fontSize: 15,
    fontWeight: '600',
  },
  suggestionSub: {
    fontSize: 12,
  },
  sectionToggleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  toggleLink: {
    fontSize: 13,
    fontWeight: '700',
  },
  shiftCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  shiftHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  shiftTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  shiftToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  miniCheck: {
    width: 19,
    height: 19,
    borderRadius: 5,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shiftBody: {
    fontSize: 13,
    flex: 1,
  },
  overflowSection: {
    gap: Spacing.two,
    marginTop: 2,
  },
  overflowPills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  overflowPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  overflowPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  swatchRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  swatchPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
  },
  swatchDot: {
    width: 11,
    height: 11,
    borderRadius: 6,
  },
  swatchLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  emojiRow: {
    gap: Spacing.two,
    paddingVertical: 2,
  },
  emojiBtn: {
    width: 42,
    height: 42,
    borderRadius: 14,
    borderWidth: 1.25,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiBtnText: {
    fontSize: 20,
    lineHeight: 24,
  },
  rowTwoCol: {
    flexDirection: 'row',
    gap: Spacing.three,
  },
  compactCard: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stepperBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperValue: {
    fontSize: 17,
    fontWeight: '800',
  },
  currencyRow: {
    gap: 6,
    alignItems: 'center',
  },
  currencyChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  currencyText: {
    fontSize: 12,
    fontWeight: '700',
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
  actionsCol: {
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
});
