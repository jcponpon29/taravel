import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import {
  addDaysToIsoDate,
  buildCalendarMonthGrid,
  compareIsoDates,
  diffIsoDays,
  formatMonthYear,
  formatTravelDateRange,
  getTodayIsoDate,
  parseIsoDate,
} from '@/features/trips/date-utils';
import { useTheme } from '@/hooks/use-theme';

const WEEKDAY_HEADERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const;

const DURATION_PRESETS = [
  { label: '3 days', days: 3 },
  { label: '5 days', days: 5 },
  { label: '1 week', days: 7 },
  { label: '10 days', days: 10 },
] as const;

export interface CalendarRangePickerProps {
  startDate: string;
  endDate: string;
  onChangeRange: (nextStart: string, nextEnd: string) => void;
  accentColor?: string;
}

export function CalendarRangePicker({
  startDate,
  endDate,
  onChangeRange,
  accentColor,
}: CalendarRangePickerProps) {
  const theme = useTheme();
  const primary = accentColor ?? theme.primary;
  const todayIso = useMemo(() => getTodayIsoDate(), []);

  const initialParsed = useMemo(() => parseIsoDate(startDate), [startDate]);
  const [viewYear, setViewYear] = useState(initialParsed.year);
  const [viewMonth, setViewMonth] = useState(initialParsed.month - 1);
  const [pickingEnd, setPickingEnd] = useState(false);

  const cells = useMemo(() => buildCalendarMonthGrid(viewYear, viewMonth), [viewYear, viewMonth]);
  const monthLabel = useMemo(() => formatMonthYear(viewYear, viewMonth), [viewYear, viewMonth]);
  const totalDays = Math.max(1, diffIsoDays(startDate, endDate) + 1);
  const totalNights = Math.max(0, totalDays - 1);

  const shiftMonth = (delta: number) => {
    const d = new Date(Date.UTC(viewYear, viewMonth + delta, 1));
    setViewYear(d.getUTCFullYear());
    setViewMonth(d.getUTCMonth());
  };

  const handleSelectDate = (isoDate: string) => {
    if (!pickingEnd) {
      onChangeRange(isoDate, isoDate);
      setPickingEnd(true);
      return;
    }

    if (compareIsoDates(isoDate, startDate) < 0) {
      onChangeRange(isoDate, startDate);
    } else {
      onChangeRange(startDate, isoDate);
    }
    setPickingEnd(false);
  };

  const handleDurationPreset = (days: number) => {
    const nextEnd = addDaysToIsoDate(startDate, days - 1);
    onChangeRange(startDate, nextEnd);
    setPickingEnd(false);
  };

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: theme.surfaceCard,
          borderColor: theme.border,
        },
      ]}>
      {/* Range summary header */}
      <View style={styles.summaryRow}>
        <View style={styles.summaryTextCol}>
          <ThemedText style={[styles.summaryDates, { color: theme.text }]}>
            {formatTravelDateRange(startDate, endDate)}
          </ThemedText>
          <ThemedText style={[styles.summaryMeta, { color: theme.textSecondary }]}>
            {pickingEnd
              ? 'Tap your return date'
              : `${totalDays} ${totalDays === 1 ? 'day' : 'days'} · ${totalNights} ${totalNights === 1 ? 'night' : 'nights'}`}
          </ThemedText>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Jump to current month"
          onPress={() => {
            const parsed = parseIsoDate(todayIso);
            setViewYear(parsed.year);
            setViewMonth(parsed.month - 1);
          }}
          style={[styles.todayChip, { backgroundColor: theme.pillMuted }]}>
          <ThemedText style={[styles.todayChipText, { color: primary }]}>Today</ThemedText>
        </Pressable>
      </View>

      {/* Quick duration presets */}
      <View style={styles.presetRow}>
        {DURATION_PRESETS.map((preset) => {
          const active = totalDays === preset.days && !pickingEnd;
          return (
            <Pressable
              key={preset.label}
              accessibilityRole="button"
              onPress={() => handleDurationPreset(preset.days)}
              style={[
                styles.presetChip,
                {
                  backgroundColor: active ? primary : theme.pillMuted,
                },
              ]}>
              <ThemedText
                style={[
                  styles.presetChipText,
                  { color: active ? '#FFFFFF' : theme.textSecondary },
                ]}>
                {preset.label}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>

      {/* Month navigation */}
      <View style={styles.monthBar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Previous month"
          hitSlop={10}
          onPress={() => shiftMonth(-1)}
          style={[styles.navBtn, { backgroundColor: theme.pillMuted }]}>
          <Ionicons name="chevron-back" size={18} color={theme.text} />
        </Pressable>

        <ThemedText style={[styles.monthTitle, { color: theme.text }]}>{monthLabel}</ThemedText>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Next month"
          hitSlop={10}
          onPress={() => shiftMonth(1)}
          style={[styles.navBtn, { backgroundColor: theme.pillMuted }]}>
          <Ionicons name="chevron-forward" size={18} color={theme.text} />
        </Pressable>
      </View>

      {/* Weekday labels */}
      <View style={styles.weekRow}>
        {WEEKDAY_HEADERS.map((day, idx) => (
          <View key={`${day}-${idx}`} style={styles.weekCell}>
            <ThemedText style={[styles.weekLabel, { color: theme.textSecondary }]}>
              {day}
            </ThemedText>
          </View>
        ))}
      </View>

      {/* 6-week date grid */}
      <View style={styles.grid}>
        {cells.map((cell) => {
          const isStart = cell.isoDate === startDate;
          const isEnd = cell.isoDate === endDate;
          const isSelectedCap = isStart || isEnd;
          const isInRange =
            compareIsoDates(cell.isoDate, startDate) > 0 &&
            compareIsoDates(cell.isoDate, endDate) < 0;
          const isToday = cell.isoDate === todayIso;

          return (
            <Pressable
              key={cell.isoDate}
              accessibilityRole="button"
              accessibilityLabel={`Select ${cell.isoDate}`}
              accessibilityState={{ selected: isSelectedCap || isInRange }}
              onPress={() => handleSelectDate(cell.isoDate)}
              style={[
                styles.dayCell,
                isInRange && { backgroundColor: `${primary}1F` },
                isStart && !isEnd && styles.rangeStartCell,
                isEnd && !isStart && styles.rangeEndCell,
              ]}>
              <View
                style={[
                  styles.dayPill,
                  isSelectedCap && { backgroundColor: primary },
                  !isSelectedCap && isToday && { borderWidth: 1.5, borderColor: primary },
                ]}>
                <ThemedText
                  style={[
                    styles.dayNum,
                    {
                      color: isSelectedCap
                        ? '#FFFFFF'
                        : cell.inCurrentMonth
                          ? theme.text
                          : `${theme.textSecondary}66`,
                    },
                    isSelectedCap && styles.dayNumSelected,
                  ]}>
                  {cell.dayOfMonth}
                </ThemedText>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 20,
    borderWidth: 1,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  summaryTextCol: {
    flex: 1,
    gap: 2,
  },
  summaryDates: {
    fontSize: 16,
    fontWeight: '700',
  },
  summaryMeta: {
    fontSize: 13,
  },
  todayChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  todayChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  presetChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  presetChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  monthBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  navBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  weekRow: {
    flexDirection: 'row',
  },
  weekCell: {
    width: '14.2857%',
    alignItems: 'center',
    paddingVertical: 2,
  },
  weekLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCell: {
    width: '14.2857%',
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 1,
  },
  rangeStartCell: {
    borderTopLeftRadius: 20,
    borderBottomLeftRadius: 20,
  },
  rangeEndCell: {
    borderTopRightRadius: 20,
    borderBottomRightRadius: 20,
  },
  dayPill: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayNum: {
    fontSize: 14,
    fontWeight: '600',
  },
  dayNumSelected: {
    fontWeight: '800',
  },
});
