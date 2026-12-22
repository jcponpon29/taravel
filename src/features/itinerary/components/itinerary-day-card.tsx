import { Ionicons } from '@expo/vector-icons';
import { memo } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import {
  getItineraryCategoryMeta,
  QUICK_STOP_TEMPLATES,
  type QuickStopTemplate,
} from '@/features/itinerary/constants';
import {
  formatCurrencyAmount,
  formatStopTime,
  type ItineraryDayGroup,
} from '@/features/itinerary/itinerary-utils';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';
import type { SyncStatus } from '@/database/sync-utils';
import type { ItineraryItem } from '@/types/database';

export interface ItineraryDayCardProps {
  group: ItineraryDayGroup;
  currency: string;
  accentColor: string;
  isToday?: boolean;
  onToggleItem: (itemId: string) => void;
  onEditItem: (item: ItineraryItem) => void;
  onAddStop: (dayIsoDate: string) => void;
  onQuickAddTemplate: (dayIsoDate: string, template: QuickStopTemplate) => void;
  onMoveItemOrder: (dayItems: readonly ItineraryItem[], itemId: string, direction: 'up' | 'down') => void;
  onSortDayByTime: (dayItems: readonly ItineraryItem[]) => void;
}

export const ItineraryDayCard = memo(function ItineraryDayCard({
  group,
  currency,
  accentColor,
  isToday = false,
  onToggleItem,
  onEditItem,
  onAddStop,
  onQuickAddTemplate,
  onMoveItemOrder,
  onSortDayByTime,
}: ItineraryDayCardProps) {
  const theme = useTheme();
  const scheme = useColorScheme();
  const isDark = scheme === 'dark';

  const { day, items, completedCount, totalEstimatedCost } = group;
  const timedCount = items.filter((item) => Boolean(item.start_time)).length;

  return (
    <View
      style={[
        styles.dayCard,
        {
          backgroundColor: theme.surfaceCard,
          borderColor: isToday ? `${accentColor}70` : theme.border,
        },
      ]}>
      {/* Mayi Day Header: blue square date badge + Day X + completion counter */}
      <View style={styles.dayHeaderRow}>
        <View style={styles.dayBadgeRow}>
          <View style={[styles.dateSquare, { backgroundColor: accentColor }]}>
            <ThemedText style={styles.dateMonth}>{day.monthUpper}</ThemedText>
            <ThemedText style={styles.dateNum}>{day.dayOfMonth}</ThemedText>
          </View>
          <View style={styles.dayTitleCol}>
            <View style={styles.dayTitleLine}>
              <ThemedText style={[styles.dayTitle, { color: theme.text }]}>
                Day {day.dayNumber}
              </ThemedText>
              {isToday && (
                <View style={[styles.todayPill, { backgroundColor: `${accentColor}1C` }]}>
                  <ThemedText style={[styles.todayPillText, { color: accentColor }]}>
                    Today
                  </ThemedText>
                </View>
              )}
            </View>
            <ThemedText style={[styles.daySubtitle, { color: theme.textSecondary }]}>
              {day.fullLabel}
            </ThemedText>
          </View>
        </View>

        <View style={styles.headerRightCol}>
          {items.length > 0 && (
            <ThemedText style={[styles.doneCounter, { color: accentColor }]}>
              {completedCount} of {items.length} done
            </ThemedText>
          )}
          {timedCount >= 2 && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Sort Day ${day.dayNumber} stops by time`}
              hitSlop={6}
              onPress={() => onSortDayByTime(items)}
              style={[styles.sortPill, { backgroundColor: theme.pillMuted }]}>
              <Ionicons name="time-outline" size={11} color={theme.textSecondary} />
              <ThemedText style={[styles.sortPillText, { color: theme.textSecondary }]}>
                Sort time
              </ThemedText>
            </Pressable>
          )}
        </View>
      </View>

      {/* Stop list or friendly empty day quick-add prompts */}
      {items.length === 0 ? (
        <View style={[styles.emptyDayBox, { backgroundColor: theme.inputBackground }]}>
          <ThemedText style={[styles.emptyDayText, { color: theme.textSecondary }]}>
            No stops planned for Day {day.dayNumber} yet. Tap a quick idea or add your own:
          </ThemedText>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.templateRow}>
            {QUICK_STOP_TEMPLATES.map((template) => (
              <Pressable
                key={template.label}
                accessibilityRole="button"
                onPress={() => onQuickAddTemplate(day.isoDate, template)}
                style={[
                  styles.templateChip,
                  {
                    backgroundColor: theme.surfaceCard,
                    borderColor: theme.border,
                  },
                ]}>
                <ThemedText style={[styles.templateChipText, { color: theme.text }]}>
                  {template.label}
                </ThemedText>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : (
        <View style={styles.stopList}>
          {items.map((item, idx) => {
            const formattedTime = formatStopTime(item.start_time);
            const catMeta = getItineraryCategoryMeta(item.category);
            const catAccent = isDark ? catMeta.accentDark : catMeta.accentLight;
            const catBg = isDark ? catMeta.pillBgDark : catMeta.pillBgLight;
            const syncStatus = (item as ItineraryItem & { sync_status?: SyncStatus }).sync_status;

            return (
              <View
                key={item.id}
                style={[
                  styles.stopRow,
                  idx < items.length - 1 && {
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: theme.border,
                    paddingBottom: 12,
                  },
                ]}>
                {/* Left Time Column */}
                <View style={styles.timeCol}>
                  <ThemedText
                    style={[
                      styles.timeText,
                      { color: formattedTime.isAnytime ? theme.textSecondary : theme.text },
                    ]}>
                    {formattedTime.time}
                  </ThemedText>
                  {formattedTime.period ? (
                    <ThemedText style={[styles.periodText, { color: theme.textSecondary }]}>
                      {formattedTime.period}
                    </ThemedText>
                  ) : null}
                </View>

                {/* Circular Mayi tick-off checkbox */}
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityLabel={`Mark ${item.title} as ${item.is_completed ? 'not done' : 'done'}`}
                  accessibilityState={{ checked: item.is_completed }}
                  hitSlop={8}
                  onPress={() => onToggleItem(item.id)}
                  style={[
                    styles.checkCircle,
                    {
                      backgroundColor: item.is_completed ? accentColor : 'transparent',
                      borderColor: accentColor,
                    },
                  ]}>
                  {item.is_completed && <Ionicons name="checkmark" size={13} color="#FFFFFF" />}
                </Pressable>

                {/* Main tappable stop body (opens edit sheet) */}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Edit stop ${item.title}`}
                  onPress={() => onEditItem(item)}
                  style={({ pressed }) => [styles.stopInfo, pressed && { opacity: 0.72 }]}>
                  <View style={styles.stopTitleRow}>
                    <ThemedText
                      style={[
                        styles.stopTitle,
                        { color: item.is_completed ? theme.textSecondary : theme.text },
                        item.is_completed && styles.stopTitleDone,
                      ]}
                      numberOfLines={2}>
                      {item.title}
                    </ThemedText>
                  </View>

                  <View style={styles.badgesRow}>
                    <View style={[styles.catPill, { backgroundColor: catBg }]}>
                      <Ionicons name={catMeta.icon} size={11} color={catAccent} />
                      <ThemedText style={[styles.catPillText, { color: catAccent }]}>
                        {catMeta.label}
                      </ThemedText>
                    </View>

                    {item.estimated_cost !== null && item.estimated_cost > 0 && (
                      <View style={[styles.costPill, { backgroundColor: theme.pillMuted }]}>
                        <ThemedText style={[styles.costPillText, { color: theme.textSecondary }]}>
                          {formatCurrencyAmount(item.estimated_cost, currency)}
                        </ThemedText>
                      </View>
                    )}

                    {item.booking_ref ? (
                      <View style={[styles.costPill, { backgroundColor: theme.pillMuted }]}>
                        <Ionicons name="ticket-outline" size={10} color={theme.textSecondary} />
                        <ThemedText style={[styles.costPillText, { color: theme.textSecondary }]}>
                          {item.booking_ref}
                        </ThemedText>
                      </View>
                    ) : null}

                    {syncStatus === 'pending' && (
                      <View style={[styles.costPill, { backgroundColor: theme.warningBackground }]}>
                        <Ionicons name="cloud-upload-outline" size={10} color={theme.warning} />
                        <ThemedText style={[styles.costPillText, { color: theme.warning }]}>
                          Queued
                        </ThemedText>
                      </View>
                    )}

                    {syncStatus === 'conflict' && (
                      <View style={[styles.costPill, { backgroundColor: theme.errorBackground }]}>
                        <Ionicons name="alert-circle-outline" size={10} color={theme.error} />
                        <ThemedText style={[styles.costPillText, { color: theme.error }]}>
                          Conflict
                        </ThemedText>
                      </View>
                    )}
                  </View>

                  {item.location_name ? (
                    <View style={styles.placeRow}>
                      <Ionicons name="location-outline" size={12} color={theme.textSecondary} />
                      <ThemedText
                        style={[styles.placeText, { color: theme.textSecondary }]}
                        numberOfLines={1}>
                        {item.location_name}
                      </ThemedText>
                    </View>
                  ) : null}

                  {item.notes ? (
                    <ThemedText
                      style={[styles.notesPreview, { color: theme.textSecondary }]}
                      numberOfLines={2}>
                      {item.notes}
                    </ThemedText>
                  ) : null}
                </Pressable>

                {/* Reorder controls */}
                {items.length > 1 && (
                  <View style={styles.reorderCol}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Move ${item.title} up`}
                      disabled={idx === 0}
                      hitSlop={6}
                      onPress={() => onMoveItemOrder(items, item.id, 'up')}
                      style={[styles.reorderBtn, idx === 0 && styles.reorderDisabled]}>
                      <Ionicons name="chevron-up" size={15} color={theme.textSecondary} />
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Move ${item.title} down`}
                      disabled={idx === items.length - 1}
                      hitSlop={6}
                      onPress={() => onMoveItemOrder(items, item.id, 'down')}
                      style={[styles.reorderBtn, idx === items.length - 1 && styles.reorderDisabled]}>
                      <Ionicons name="chevron-down" size={15} color={theme.textSecondary} />
                    </Pressable>
                  </View>
                )}
              </View>
            );
          })}
        </View>
      )}

      {/* Card footer: estimated day budget + Add stop CTA */}
      <View style={styles.footerRow}>
        {totalEstimatedCost > 0 ? (
          <View style={[styles.budgetChip, { backgroundColor: theme.pillMuted }]}>
            <Ionicons name="wallet-outline" size={13} color={accentColor} />
            <ThemedText style={[styles.budgetText, { color: theme.text }]}>
              {formatCurrencyAmount(totalEstimatedCost, currency)} est.
            </ThemedText>
          </View>
        ) : (
          <View />
        )}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Add stop to Day ${day.dayNumber}`}
          onPress={() => onAddStop(day.isoDate)}
          style={({ pressed }) => [
            styles.addStopBtn,
            {
              backgroundColor: `${accentColor}14`,
              opacity: pressed ? 0.78 : 1,
            },
          ]}>
          <Ionicons name="add" size={15} color={accentColor} />
          <ThemedText style={[styles.addStopText, { color: accentColor }]}>Add stop</ThemedText>
        </Pressable>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  dayCard: {
    borderRadius: 22,
    borderWidth: 1,
    padding: Spacing.three,
    gap: Spacing.three,
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOpacity: 0.05,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 4 },
      },
      android: {
        elevation: 2,
      },
      default: {},
    }),
  },
  dayHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  dayBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    flex: 1,
  },
  dateSquare: {
    width: 44,
    height: 44,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateMonth: {
    color: 'rgba(255,255,255,0.88)',
    fontSize: 9,
    lineHeight: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  dateNum: {
    color: '#FFFFFF',
    fontSize: 17,
    lineHeight: 20,
    fontWeight: '800',
  },
  dayTitleCol: {
    flex: 1,
    gap: 1,
  },
  dayTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dayTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  todayPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  todayPillText: {
    fontSize: 10,
    fontWeight: '800',
  },
  daySubtitle: {
    fontSize: 12,
    fontWeight: '500',
  },
  headerRightCol: {
    alignItems: 'flex-end',
    gap: 4,
  },
  doneCounter: {
    fontSize: 12,
    fontWeight: '700',
  },
  sortPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  sortPillText: {
    fontSize: 11,
    fontWeight: '600',
  },
  emptyDayBox: {
    borderRadius: 14,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  emptyDayText: {
    fontSize: 13,
    lineHeight: 18,
  },
  templateRow: {
    gap: Spacing.two,
  },
  templateChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  templateChipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  stopList: {
    gap: 12,
  },
  stopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  timeCol: {
    width: 44,
    alignItems: 'flex-end',
    paddingTop: 2,
  },
  timeText: {
    fontSize: 12,
    lineHeight: 15,
    fontWeight: '700',
  },
  periodText: {
    fontSize: 10,
    lineHeight: 12,
    fontWeight: '600',
  },
  checkCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.75,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  stopInfo: {
    flex: 1,
    gap: 4,
  },
  stopTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stopTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
    flex: 1,
  },
  stopTitleDone: {
    textDecorationLine: 'line-through',
  },
  badgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
  },
  catPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  catPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  costPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  costPillText: {
    fontSize: 11,
    fontWeight: '600',
  },
  placeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  placeText: {
    fontSize: 12,
    flex: 1,
  },
  notesPreview: {
    fontSize: 12,
    lineHeight: 16,
  },
  reorderCol: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  reorderBtn: {
    padding: 3,
  },
  reorderDisabled: {
    opacity: 0.25,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingTop: 2,
  },
  budgetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  budgetText: {
    fontSize: 12,
    fontWeight: '700',
  },
  addStopBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  addStopText: {
    fontSize: 13,
    fontWeight: '700',
  },
});
