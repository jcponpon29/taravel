import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { TravelerPassportCard } from '@/features/auth/components/traveler-passport-card';
import { useTheme } from '@/hooks/use-theme';

interface DemoStop {
  id: string;
  time: string;
  period: string;
  title: string;
  place: string;
}

const DEMO_DAY_STOPS: readonly DemoStop[] = [
  {
    id: 'flight',
    time: '9:00',
    period: 'AM',
    title: 'Fly Manila → Siargao',
    place: 'NAIA Terminal 3',
  },
  {
    id: 'checkin',
    time: '3:00',
    period: 'PM',
    title: 'Check in at the surf camp',
    place: 'Tourism Road',
  },
  {
    id: 'sunset',
    time: '6:00',
    period: 'PM',
    title: 'Sunset at Cloud 9',
    place: 'Cloud 9 Boardwalk',
  },
];

export function TripsCountdownPreviewCard() {
  const theme = useTheme();
  const [accepted, setAccepted] = useState(false);

  return (
    <View style={styles.stageContainer}>
      {/* Floating invite banner card (inspired by Mayi's "Camille invited you" card) */}
      <View
        style={[
          styles.inviteCard,
          {
            backgroundColor: theme.surfaceCard,
            borderColor: theme.border,
          },
        ]}>
        <View style={[styles.inviteAvatar, { backgroundColor: theme.primary }]}>
          <ThemedText style={styles.inviteAvatarText}>CS</ThemedText>
        </View>
        <View style={styles.inviteTextCol}>
          <ThemedText style={[styles.inviteTitle, { color: theme.text }]}>
            Camille invited you
          </ThemedText>
          <ThemedText style={[styles.inviteMeta, { color: theme.textSecondary }]}>
            Palawan with friends · Jan 1 – 4
          </ThemedText>
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={() => setAccepted((prev) => !prev)}
          style={[
            styles.invitePillBtn,
            {
              backgroundColor: accepted ? theme.successBackground : theme.primary,
            },
          ]}>
          <ThemedText
            style={[
              styles.invitePillText,
              { color: accepted ? theme.success : theme.primaryText },
            ]}>
            {accepted ? 'Joined ✓' : 'Join'}
          </ThemedText>
        </Pressable>
      </View>

      {/* Upcoming trips taped sticky-note cards */}
      <View
        style={[
          styles.tripsBoard,
          {
            backgroundColor: theme.surfaceCard,
            borderColor: theme.border,
          },
        ]}>
        <View style={styles.boardHeader}>
          <ThemedText style={[styles.boardTitle, { color: theme.text }]}>
            Upcoming trips
          </ThemedText>
          <View style={[styles.offlinePill, { backgroundColor: theme.pillMuted }]}>
            <Ionicons name="cloud-done-outline" size={12} color={theme.primary} />
            <ThemedText style={[styles.offlinePillText, { color: theme.primary }]}>
              Offline ready
            </ThemedText>
          </View>
        </View>

        <View style={styles.stickyRow}>
          <View
            style={[
              styles.stickyNote,
              styles.stickyLeft,
              {
                backgroundColor: theme.inputBackground,
                borderColor: theme.border,
              },
            ]}>
            <View style={[styles.maskingTape, { backgroundColor: `${theme.primary}38` }]} />
            <ThemedText style={[styles.countdownNum, { color: theme.primary }]}>8</ThemedText>
            <ThemedText style={[styles.countdownSub, { color: theme.textSecondary }]}>
              days to go
            </ThemedText>
            <View style={[styles.stickyDivider, { backgroundColor: theme.border }]} />
            <ThemedText style={[styles.stickyTripName, { color: theme.text }]}>
              Siargao surf week
            </ThemedText>
            <ThemedText style={[styles.stickyDates, { color: theme.textSecondary }]}>
              Dec 22 – Dec 27
            </ThemedText>
          </View>

          <View
            style={[
              styles.stickyNote,
              styles.stickyRight,
              {
                backgroundColor: theme.inputBackground,
                borderColor: theme.border,
              },
            ]}>
            <View style={[styles.maskingTape, { backgroundColor: `${theme.primary}38` }]} />
            <ThemedText style={[styles.countdownNum, { color: theme.primary }]}>42</ThemedText>
            <ThemedText style={[styles.countdownSub, { color: theme.textSecondary }]}>
              days to go
            </ThemedText>
            <View style={[styles.stickyDivider, { backgroundColor: theme.border }]} />
            <ThemedText style={[styles.stickyTripName, { color: theme.text }]}>
              Tokyo in spring
            </ThemedText>
            <ThemedText style={[styles.stickyDates, { color: theme.textSecondary }]}>
              Mar 28 – Apr 3
            </ThemedText>
          </View>
        </View>
      </View>
    </View>
  );
}

export function DayPlanInteractiveCard() {
  const theme = useTheme();
  const [completedIds, setCompletedIds] = useState<string[]>(['flight']);

  const toggleStop = (id: string) => {
    setCompletedIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    );
  };

  return (
    <View style={styles.stageContainer}>
      {/* Mayi-style natural language chip sentence */}
      <View style={styles.sentenceWrap}>
        <ThemedText style={[styles.sentenceText, { color: theme.text }]}>
          You&apos;re going to
        </ThemedText>
        <View style={[styles.inlineChip, { backgroundColor: theme.surfaceCard, borderColor: theme.border }]}>
          <Ionicons name="briefcase-outline" size={13} color={theme.primary} />
          <ThemedText style={[styles.inlineChipText, { color: theme.primary }]}>
            General Luna, Siargao
          </ThemedText>
        </View>
        <ThemedText style={[styles.sentenceText, { color: theme.text }]}>from</ThemedText>
        <View style={[styles.inlineChip, { backgroundColor: theme.surfaceCard, borderColor: theme.border }]}>
          <Ionicons name="airplane-outline" size={13} color={theme.primary} />
          <ThemedText style={[styles.inlineChipText, { color: theme.primary }]}>Dec 22</ThemedText>
        </View>
        <ThemedText style={[styles.sentenceText, { color: theme.text }]}>to</ThemedText>
        <View style={[styles.inlineChip, { backgroundColor: theme.surfaceCard, borderColor: theme.border }]}>
          <Ionicons name="airplane-outline" size={13} color={theme.primary} />
          <ThemedText style={[styles.inlineChipText, { color: theme.primary }]}>Dec 27</ThemedText>
        </View>
      </View>

      {/* Interactive Day 1 Checklist Card */}
      <View
        style={[
          styles.dayCard,
          {
            backgroundColor: theme.surfaceCard,
            borderColor: theme.border,
          },
        ]}>
        <View style={styles.dayHeaderRow}>
          <View style={styles.dayBadgeRow}>
            <View style={[styles.dateSquare, { backgroundColor: theme.primary }]}>
              <ThemedText style={styles.dateMonth}>DEC</ThemedText>
              <ThemedText style={styles.dateNum}>22</ThemedText>
            </View>
            <View>
              <ThemedText style={[styles.dayTitle, { color: theme.text }]}>Day 1</ThemedText>
              <ThemedText style={[styles.daySubtitle, { color: theme.textSecondary }]}>
                Tap a stop to tick it off
              </ThemedText>
            </View>
          </View>
          <ThemedText style={[styles.doneCounter, { color: theme.primary }]}>
            {completedIds.length} of {DEMO_DAY_STOPS.length} done
          </ThemedText>
        </View>

        <View style={styles.stopList}>
          {DEMO_DAY_STOPS.map((stop) => {
            const done = completedIds.includes(stop.id);
            return (
              <Pressable
                key={stop.id}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: done }}
                onPress={() => toggleStop(stop.id)}
                style={styles.stopRow}>
                <View style={styles.timeCol}>
                  <ThemedText style={[styles.timeText, { color: theme.text }]}>
                    {stop.time}
                  </ThemedText>
                  <ThemedText style={[styles.periodText, { color: theme.textSecondary }]}>
                    {stop.period}
                  </ThemedText>
                </View>

                <View
                  style={[
                    styles.checkCircle,
                    {
                      backgroundColor: done ? theme.primary : 'transparent',
                      borderColor: theme.primary,
                    },
                  ]}>
                  {done && <Ionicons name="checkmark" size={13} color="#FFFFFF" />}
                </View>

                <View style={styles.stopInfo}>
                  <ThemedText
                    style={[
                      styles.stopTitle,
                      { color: done ? theme.textSecondary : theme.text },
                      done && styles.stopTitleDone,
                    ]}>
                    {stop.title}
                  </ThemedText>
                  <View style={styles.placeRow}>
                    <Ionicons name="location-outline" size={11} color={theme.textSecondary} />
                    <ThemedText style={[styles.placeText, { color: theme.textSecondary }]}>
                      {stop.place}
                    </ThemedText>
                  </View>
                </View>
              </Pressable>
            );
          })}
        </View>

        <View style={[styles.expenseFooter, { backgroundColor: theme.pillMuted }]}>
          <Ionicons name="wallet-outline" size={14} color={theme.primary} />
          <ThemedText style={[styles.expenseFooterText, { color: theme.text }]}>
            PHP 4,250 logged · Split evenly 3 ways
          </ThemedText>
        </View>
      </View>
    </View>
  );
}

export function PassportStampsPreviewCard() {
  const theme = useTheme();

  return (
    <View style={styles.stageContainer}>
      <View
        style={[
          styles.aiChip,
          {
            backgroundColor: theme.surfaceCard,
            borderColor: theme.border,
          },
        ]}>
        <Ionicons name="sparkles" size={15} color={theme.primary} />
        <ThemedText style={[styles.aiChipText, { color: theme.text }]}>
          Taravel AI · Sunrise spots & hidden local eats ready
        </ThemedText>
      </View>

      <TravelerPassportCard
        fullName="Bea Santos"
        username="beasantos"
        homeBase="Quezon City"
        travelStyle="Up for anything"
        preferredCurrency="PHP"
        passportNumber="TRV122437"
        compact
        showStamps
        highlightReadyStamp
      />
    </View>
  );
}

const styles = StyleSheet.create({
  stageContainer: {
    width: '100%',
    gap: Spacing.three,
  },
  inviteCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two + 2,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 4,
    borderRadius: 20,
    borderWidth: 1,
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.08,
        shadowRadius: 16,
      },
      android: { elevation: 4 },
      web: { boxShadow: '0px 8px 20px rgba(15, 23, 42, 0.08)' },
    }),
  },
  inviteAvatar: {
    width: 38,
    height: 38,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inviteAvatarText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  inviteTextCol: {
    flex: 1,
    gap: 1,
  },
  inviteTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  inviteMeta: {
    fontSize: 12,
  },
  invitePillBtn: {
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  invitePillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  tripsBoard: {
    borderRadius: 22,
    borderWidth: 1,
    padding: Spacing.three,
    gap: Spacing.three,
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.08,
        shadowRadius: 20,
      },
      android: { elevation: 4 },
      web: { boxShadow: '0px 10px 24px rgba(15, 23, 42, 0.08)' },
    }),
  },
  boardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  boardTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
  offlinePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  offlinePillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  stickyRow: {
    flexDirection: 'row',
    gap: Spacing.three,
    paddingTop: Spacing.one,
  },
  stickyNote: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    padding: Spacing.three - 2,
    paddingTop: Spacing.three + 2,
    position: 'relative',
  },
  stickyLeft: {
    transform: [{ rotate: '-1.8deg' }],
  },
  stickyRight: {
    transform: [{ rotate: '1.5deg' }],
  },
  maskingTape: {
    position: 'absolute',
    top: -8,
    alignSelf: 'center',
    width: 44,
    height: 15,
    borderRadius: 3,
  },
  countdownNum: {
    fontSize: 28,
    lineHeight: 32,
    fontWeight: '800',
  },
  countdownSub: {
    fontSize: 11,
    fontWeight: '600',
  },
  stickyDivider: {
    height: 1,
    marginVertical: Spacing.two,
  },
  stickyTripName: {
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '700',
  },
  stickyDates: {
    fontSize: 11,
    marginTop: 2,
  },
  sentenceWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  sentenceText: {
    fontSize: 16,
    fontWeight: '800',
  },
  inlineChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  inlineChipText: {
    fontSize: 13,
    fontWeight: '700',
  },
  dayCard: {
    borderRadius: 22,
    borderWidth: 1,
    padding: Spacing.three,
    gap: Spacing.three,
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.08,
        shadowRadius: 20,
      },
      android: { elevation: 4 },
      web: { boxShadow: '0px 10px 24px rgba(15, 23, 42, 0.08)' },
    }),
  },
  dayHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  dayBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two + 2,
  },
  dateSquare: {
    width: 40,
    height: 40,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateMonth: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  dateNum: {
    color: '#FFFFFF',
    fontSize: 16,
    lineHeight: 18,
    fontWeight: '800',
  },
  dayTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  daySubtitle: {
    fontSize: 11,
  },
  doneCounter: {
    fontSize: 12,
    fontWeight: '700',
  },
  stopList: {
    gap: Spacing.two + 4,
  },
  stopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two + 2,
  },
  timeCol: {
    width: 40,
    alignItems: 'flex-end',
  },
  timeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  periodText: {
    fontSize: 10,
  },
  checkCircle: {
    width: 22,
    height: 22,
    borderRadius: 999,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopInfo: {
    flex: 1,
    gap: 1,
  },
  stopTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  stopTitleDone: {
    textDecorationLine: 'line-through',
  },
  placeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  placeText: {
    fontSize: 11,
  },
  expenseFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 12,
    paddingHorizontal: Spacing.three - 4,
    paddingVertical: 8,
  },
  expenseFooterText: {
    fontSize: 12,
    fontWeight: '600',
  },
  aiChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  aiChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
});
