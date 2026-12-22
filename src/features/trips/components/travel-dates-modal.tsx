import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Spacing } from '@/constants/theme';
import { CalendarRangePicker } from '@/features/trips/components/calendar-range-picker';
import {
  diffIsoDays,
  formatTravelDateRange,
  planTripDateChange,
  type DateOverflowStrategy,
} from '@/features/trips/date-utils';
import { useTheme } from '@/hooks/use-theme';
import type { ItineraryItem, Trip } from '@/types/database';

export interface TravelDatesModalProps {
  visible: boolean;
  trip: Trip;
  items: readonly ItineraryItem[];
  accentColor: string;
  isSaving?: boolean;
  onClose: () => void;
  onSave: (payload: {
    start_date: string;
    end_date: string;
    shift_items: boolean;
    overflow_strategy: DateOverflowStrategy;
  }) => void;
}

function TravelDatesModalContent({
  trip,
  items,
  accentColor,
  isSaving = false,
  onClose,
  onSave,
}: Omit<TravelDatesModalProps, 'visible'>) {
  const theme = useTheme();
  const [startDate, setStartDate] = useState(trip.start_date);
  const [endDate, setEndDate] = useState(trip.end_date);
  const [shiftItems, setShiftItems] = useState(true);
  const [overflowStrategy, setOverflowStrategy] = useState<DateOverflowStrategy>('unschedule');

  const oldDays = Math.max(1, diffIsoDays(trip.start_date, trip.end_date) + 1);
  const newDays = Math.max(1, diffIsoDays(startDate, endDate) + 1);

  const plan = useMemo(
    () =>
      planTripDateChange({
        oldStartDate: trip.start_date,
        oldEndDate: trip.end_date,
        newStartDate: startDate,
        newEndDate: endDate,
        items,
        shiftItems,
        overflowStrategy,
      }),
    [trip.start_date, trip.end_date, startDate, endDate, items, shiftItems, overflowStrategy]
  );

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
        {/* Header */}
        <View style={[styles.header, { borderBottomColor: theme.border }]}>
          <View style={styles.headerTextCol}>
            <ThemedText style={[styles.headerTitle, { color: theme.text }]}>
              Travel dates
            </ThemedText>
            <ThemedText style={[styles.headerSubtitle, { color: theme.textSecondary }]}>
              {trip.title} · {oldDays} {oldDays === 1 ? 'day' : 'days'} currently
            </ThemedText>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close travel dates modal"
            hitSlop={10}
            onPress={onClose}
            style={[styles.closeBtn, { backgroundColor: theme.pillMuted }]}>
            <Ionicons name="close" size={20} color={theme.text} />
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}>
          {/* Live comparison banner */}
          <View
            style={[
              styles.compareCard,
              {
                backgroundColor: theme.surfaceCard,
                borderColor: theme.border,
              },
            ]}>
            <View style={styles.compareCol}>
              <ThemedText style={[styles.compareLabel, { color: theme.textSecondary }]}>
                Current
              </ThemedText>
              <ThemedText style={[styles.compareValue, { color: theme.text }]}>
                {formatTravelDateRange(trip.start_date, trip.end_date)}
              </ThemedText>
            </View>
            <Ionicons name="arrow-forward" size={16} color={accentColor} />
            <View style={styles.compareCol}>
              <ThemedText style={[styles.compareLabel, { color: accentColor }]}>
                Updated ({newDays}d)
              </ThemedText>
              <ThemedText style={[styles.compareValue, { color: accentColor }]}>
                {formatTravelDateRange(startDate, endDate)}
              </ThemedText>
            </View>
          </View>

          <CalendarRangePicker
            startDate={startDate}
            endDate={endDate}
            accentColor={accentColor}
            onChangeRange={(nextStart, nextEnd) => {
              setStartDate(nextStart);
              setEndDate(nextEnd);
            }}
          />

          {/* Smart itinerary shift & overflow controls */}
          {plan.hasDateChange && items.some((i) => !i.deleted_at && i.day_date) && (
            <View
              style={[
                styles.planCard,
                {
                  backgroundColor: theme.surfaceCard,
                  borderColor: theme.border,
                },
              ]}>
              <View style={styles.planTitleRow}>
                <Ionicons name="sparkles-outline" size={16} color={accentColor} />
                <ThemedText style={[styles.planTitle, { color: theme.text }]}>
                  Smart itinerary adjustment
                </ThemedText>
              </View>

              {plan.dayDelta !== 0 && (
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: shiftItems }}
                  onPress={() => setShiftItems((prev) => !prev)}
                  style={styles.checkboxRow}>
                  <View
                    style={[
                      styles.checkboxBox,
                      {
                        backgroundColor: shiftItems ? accentColor : 'transparent',
                        borderColor: accentColor,
                      },
                    ]}>
                    {shiftItems && <Ionicons name="checkmark" size={13} color="#FFFFFF" />}
                  </View>
                  <View style={styles.checkboxTextCol}>
                    <ThemedText style={[styles.checkboxTitle, { color: theme.text }]}>
                      Shift all scheduled stops by{' '}
                      {plan.dayDelta > 0 ? `+${plan.dayDelta}` : plan.dayDelta}{' '}
                      {Math.abs(plan.dayDelta) === 1 ? 'day' : 'days'}
                    </ThemedText>
                    <ThemedText style={[styles.checkboxSub, { color: theme.textSecondary }]}>
                      Keeps Day 1, Day 2, and onward aligned with your new departure date.
                    </ThemedText>
                  </View>
                </Pressable>
              )}

              {plan.overflowCount > 0 && (
                <View style={[styles.overflowBox, { backgroundColor: theme.warningBackground }]}>
                  <ThemedText style={[styles.overflowTitle, { color: theme.warning }]}>
                    {plan.overflowCount}{' '}
                    {plan.overflowCount === 1 ? 'stop falls' : 'stops fall'} outside the new
                    travel dates
                  </ThemedText>

                  <View style={styles.overflowOptions}>
                    <Pressable
                      accessibilityRole="radio"
                      accessibilityState={{ selected: overflowStrategy === 'unschedule' }}
                      onPress={() => setOverflowStrategy('unschedule')}
                      style={[
                        styles.overflowBtn,
                        {
                          backgroundColor:
                            overflowStrategy === 'unschedule' ? accentColor : theme.surfaceCard,
                        },
                      ]}>
                      <ThemedText
                        style={[
                          styles.overflowBtnText,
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
                        styles.overflowBtn,
                        {
                          backgroundColor:
                            overflowStrategy === 'clamp' ? accentColor : theme.surfaceCard,
                        },
                      ]}>
                      <ThemedText
                        style={[
                          styles.overflowBtnText,
                          { color: overflowStrategy === 'clamp' ? '#FFFFFF' : theme.text },
                        ]}>
                        Move to nearest day
                      </ThemedText>
                    </Pressable>
                  </View>
                </View>
              )}
            </View>
          )}
        </ScrollView>

        <View style={[styles.footer, { borderTopColor: theme.border }]}>
          <Button
            label={plan.hasDateChange ? 'Update travel dates' : 'Keep current dates'}
            pill
            loading={isSaving}
            onPress={() => {
              if (!plan.hasDateChange) {
                onClose();
                return;
              }
              onSave({
                start_date: startDate,
                end_date: endDate,
                shift_items: shiftItems,
                overflow_strategy: overflowStrategy,
              });
            }}
          />
        </View>
      </View>
  );
}

export function TravelDatesModal({ visible, ...rest }: TravelDatesModalProps) {
  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={rest.onClose}>
      {visible ? (
        <TravelDatesModalContent
          key={`${rest.trip.id}:${rest.trip.start_date}:${rest.trip.end_date}`}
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
  headerTextCol: {
    flex: 1,
    gap: 2,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '800',
  },
  headerSubtitle: {
    fontSize: 13,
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
  compareCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: 16,
    padding: Spacing.three,
  },
  compareCol: {
    flex: 1,
    gap: 2,
  },
  compareLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  compareValue: {
    fontSize: 14,
    fontWeight: '700',
  },
  planCard: {
    borderWidth: 1,
    borderRadius: 18,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  planTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  planTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  checkboxBox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.75,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  checkboxTextCol: {
    flex: 1,
    gap: 2,
  },
  checkboxTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  checkboxSub: {
    fontSize: 12,
    lineHeight: 17,
  },
  overflowBox: {
    borderRadius: 14,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  overflowTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  overflowOptions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  overflowBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
  },
  overflowBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  footer: {
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
