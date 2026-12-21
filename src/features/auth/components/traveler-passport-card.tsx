import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
} from 'react-native-reanimated';

import { ThemedText } from '@/components/themed-text';
import { Fonts, Spacing } from '@/constants/theme';
import {
  formatIssuedDate,
  formatPassportMrzLines,
  generatePassportPreviewNumber,
  getPassportInitials,
  getTravelerClass,
  normalizeTravelStyles,
} from '@/features/auth/passport-utils';
import { useTheme } from '@/hooks/use-theme';

export interface TravelerPassportCardProps {
  fullName?: string | null;
  username?: string | null;
  homeBase?: string | null;
  travelStyle?: string | null;
  travelStyles?: readonly string[] | null;
  preferredCurrency?: string | null;
  passportNumber?: string | null;
  issuedAt?: string | Date | null;
  compact?: boolean;
  showStamps?: boolean;
  highlightReadyStamp?: boolean;
}

const PREVIEW_STAMPS = [
  { country: 'PHILIPPINES', city: 'MANILA', color: '#D97706', rotate: '-6deg' },
  { country: 'SINGAPORE', city: 'LION CITY', color: '#0F8A7B', rotate: '4deg' },
  { country: 'JAPAN', city: 'NIPPON', color: '#D9383A', rotate: '-3deg' },
] as const;

export function TravelerPassportCard({
  fullName,
  username,
  homeBase,
  travelStyle,
  travelStyles,
  preferredCurrency,
  passportNumber,
  issuedAt,
  compact = false,
  showStamps = true,
  highlightReadyStamp = false,
}: TravelerPassportCardProps) {
  const theme = useTheme();
  const tilt = useSharedValue(0);
  const scale = useSharedValue(1);
  const readyStampScale = useSharedValue(highlightReadyStamp ? 1 : 0.85);

  const resolvedStyles = useMemo(
    () => normalizeTravelStyles(travelStyles?.length ? travelStyles : travelStyle),
    [travelStyles, travelStyle]
  );
  const stylesSignature = resolvedStyles.join('|');

  useEffect(() => {
    if (highlightReadyStamp) {
      readyStampScale.set(
        withSequence(
          withSpring(1.14, { damping: 10, stiffness: 220 }),
          withSpring(1, { damping: 14, stiffness: 180 })
        )
      );
    }
  }, [highlightReadyStamp, stylesSignature, readyStampScale]);

  const cardAnimatedStyle = useAnimatedStyle(() => ({
    transform: [
      { scale: scale.value },
      { rotateZ: `${tilt.value}deg` },
    ],
  }));

  const readyStampStyle = useAnimatedStyle(() => ({
    transform: [{ scale: readyStampScale.value }, { rotate: '-9deg' }],
  }));

  const displayName = fullName?.trim() || 'Your Name';
  const displayHandle = username?.trim()
    ? `@${username.trim().replace(/^@+/, '')}`
    : '@traveler';
  const displayHomeBase = homeBase?.trim() || 'Set your city';
  const displayClass = getTravelerClass(resolvedStyles);
  const visibleStyleTags = resolvedStyles.slice(0, 3);
  const hiddenStyleCount = Math.max(0, resolvedStyles.length - visibleStyleTags.length);
  const displayCurrency = preferredCurrency?.trim() || 'PHP';
  const resolvedPassportNo =
    passportNumber?.trim() ||
    generatePassportPreviewNumber(`${displayName}:${displayHandle}:${displayHomeBase}`);
  const issuedDateLabel = formatIssuedDate(issuedAt);
  const initials = getPassportInitials(fullName, 'TR');

  const [mrzLine1, mrzLine2] = useMemo(
    () =>
      formatPassportMrzLines({
        fullName: fullName?.trim() || 'TRAVELER',
        homeBase: homeBase?.trim() || 'WORLDWIDE',
        passportNumber: resolvedPassportNo,
        issuedDate: issuedAt ? new Date(issuedAt) : undefined,
      }),
    [fullName, homeBase, resolvedPassportNo, issuedAt]
  );

  const handlePress = () => {
    const nextAngle = tilt.get() >= 0 ? -1.4 : 1.4;
    tilt.set(
      withSequence(
        withSpring(nextAngle, { damping: 10, stiffness: 260 }),
        withSpring(0, { damping: 14, stiffness: 180 })
      )
    );
    scale.set(
      withSequence(
        withSpring(0.985, { damping: 12, stiffness: 280 }),
        withSpring(1, { damping: 14, stiffness: 200 })
      )
    );
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Taravel Traveler Passport preview. Tap to tilt."
      onPress={handlePress}>
      <Animated.View
        style={[
          styles.passportCard,
          cardAnimatedStyle,
          {
            backgroundColor: theme.passportBg,
            borderColor: theme.passportBorder,
          },
          compact && styles.passportCardCompact,
        ]}>
        {/* Decorative guilloche watermark rings */}
        <View pointerEvents="none" style={styles.watermarkWrap}>
          <View style={[styles.watermarkRingOuter, { borderColor: theme.passportBorder }]} />
          <View style={[styles.watermarkRingInner, { borderColor: theme.passportBorder }]} />
        </View>

        {/* Top header bar */}
        <View style={styles.headerRow}>
          <View style={styles.brandRow}>
            <ThemedText
              style={[styles.brandWordmark, { color: theme.passportInk }]}>
              TARAVEL
            </ThemedText>
            <ThemedText type="small" style={[styles.docSubtitle, { color: theme.passportInk }]}>
              Traveler passport
            </ThemedText>
          </View>

          <View style={styles.passportNoCol}>
            <ThemedText style={[styles.microLabel, { color: theme.textSecondary }]}>
              Passport no.
            </ThemedText>
            <ThemedText
              style={[styles.passportNoText, { color: theme.passportStampRed }]}>
              {resolvedPassportNo}
            </ThemedText>
          </View>
        </View>

        {/* Identity section */}
        <View style={styles.identityRow}>
          <View style={styles.portraitWrap}>
            <View
              style={[
                styles.portraitBox,
                {
                  backgroundColor: theme.primary,
                  borderColor: theme.border,
                },
              ]}>
              <ThemedText style={styles.portraitInitials}>{initials}</ThemedText>
            </View>
            <View
              style={[
                styles.holoSeal,
                {
                  backgroundColor: theme.surfaceCard,
                  borderColor: theme.border,
                },
              ]}>
              <Ionicons name="globe-outline" size={14} color={theme.passportInk} />
            </View>
          </View>

          <View style={styles.fieldsGrid}>
            <View style={styles.fieldRow}>
              <View style={styles.fieldCellPrimary}>
                <ThemedText style={[styles.microLabel, { color: theme.textSecondary }]}>
                  Name
                </ThemedText>
                <ThemedText
                  numberOfLines={1}
                  style={[styles.nameValue, { color: theme.text }]}>
                  {displayName}
                </ThemedText>
              </View>
              <View style={styles.fieldCellSecondary}>
                <ThemedText style={[styles.microLabel, { color: theme.textSecondary }]}>
                  Currency
                </ThemedText>
                <ThemedText style={[styles.fieldValue, { color: theme.text }]}>
                  {displayCurrency}
                </ThemedText>
              </View>
            </View>

            <View style={styles.fieldRow}>
              <View style={styles.fieldCellPrimary}>
                <ThemedText style={[styles.microLabel, { color: theme.textSecondary }]}>
                  Username
                </ThemedText>
                <ThemedText
                  numberOfLines={1}
                  style={[styles.fieldValue, { color: theme.text }]}>
                  {displayHandle}
                </ThemedText>
              </View>
              <View style={styles.fieldCellSecondary}>
                <ThemedText style={[styles.microLabel, { color: theme.textSecondary }]}>
                  Home base
                </ThemedText>
                <ThemedText
                  numberOfLines={1}
                  style={[styles.fieldValue, { color: theme.text }]}>
                  {displayHomeBase}
                </ThemedText>
              </View>
            </View>

            <View style={styles.fieldRow}>
              <View style={styles.fieldCellPrimary}>
                <ThemedText style={[styles.microLabel, { color: theme.textSecondary }]}>
                  Traveler class
                </ThemedText>
                <ThemedText
                  numberOfLines={1}
                  style={[styles.fieldValue, { color: theme.text }]}>
                  {displayClass}
                </ThemedText>
              </View>
              <View style={styles.fieldCellSecondary}>
                <ThemedText style={[styles.microLabel, { color: theme.textSecondary }]}>
                  Issued
                </ThemedText>
                <ThemedText style={[styles.fieldValue, { color: theme.text }]}>
                  {issuedDateLabel}
                </ThemedText>
              </View>
            </View>
          </View>
        </View>

        {/* Travel style line */}
        <View style={styles.styleSummaryRow}>
          <View style={styles.styleSummaryLeft}>
            <ThemedText style={[styles.microLabel, { color: theme.textSecondary }]}>
              {resolvedStyles.length > 1 ? 'Travel styles' : 'Travel style'}
            </ThemedText>
            <View style={styles.styleTagsWrap}>
              {visibleStyleTags.map((styleName) => (
                <View
                  key={styleName}
                  style={[
                    styles.styleTagPill,
                    {
                      backgroundColor: theme.pillMuted,
                      borderColor: theme.border,
                    },
                  ]}>
                  <ThemedText style={[styles.styleTagText, { color: theme.passportInk }]}>
                    {styleName}
                  </ThemedText>
                </View>
              ))}
              {hiddenStyleCount > 0 && (
                <View
                  style={[
                    styles.styleTagPill,
                    {
                      backgroundColor: theme.primary,
                      borderColor: theme.primary,
                    },
                  ]}>
                  <ThemedText style={[styles.styleTagText, { color: theme.primaryText }]}>
                    +{hiddenStyleCount}
                  </ThemedText>
                </View>
              )}
            </View>
          </View>

          {highlightReadyStamp && (
            <Animated.View
              style={[
                styles.readyStampBadge,
                readyStampStyle,
                { borderColor: theme.passportStampTeal },
              ]}>
              <ThemedText
                style={[styles.readyStampText, { color: theme.passportStampTeal }]}>
                READY TO FLY
              </ThemedText>
            </Animated.View>
          )}
        </View>

        {/* MRZ Strip */}
        <View
          style={[
            styles.mrzStrip,
            {
              backgroundColor: theme.surfaceCard,
              borderColor: theme.border,
            },
          ]}>
          <ThemedText
            numberOfLines={1}
            ellipsizeMode="clip"
            style={[styles.mrzText, { color: theme.textSecondary }]}>
            {mrzLine1}
          </ThemedText>
          <ThemedText
            numberOfLines={1}
            ellipsizeMode="clip"
            style={[styles.mrzText, { color: theme.textSecondary }]}>
            {mrzLine2}
          </ThemedText>
        </View>

        {/* Stamps section */}
        {showStamps && (
          <View style={styles.stampsSection}>
            <View style={styles.stampsHeader}>
              <ThemedText style={[styles.stampsTitle, { color: theme.passportInk }]}>
                Stamps
              </ThemedText>
              <ThemedText style={[styles.microLabel, { color: theme.textSecondary }]}>
                Tap passport to tilt
              </ThemedText>
            </View>

            <View style={styles.stampsRow}>
              {PREVIEW_STAMPS.map((stamp) => (
                <View
                  key={stamp.country}
                  style={[
                    styles.stampChip,
                    {
                      borderColor: stamp.color,
                      transform: [{ rotate: stamp.rotate }],
                    },
                  ]}>
                  <ThemedText style={[styles.stampCountry, { color: stamp.color }]}>
                    {stamp.country}
                  </ThemedText>
                  <Ionicons name="airplane-outline" size={12} color={stamp.color} />
                  <ThemedText style={[styles.stampCity, { color: stamp.color }]}>
                    {stamp.city}
                  </ThemedText>
                </View>
              ))}
            </View>
          </View>
        )}
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  passportCard: {
    borderRadius: 20,
    borderWidth: 1.5,
    padding: Spacing.three,
    gap: Spacing.two + 2,
    overflow: 'hidden',
    ...Platform.select({
      ios: {
        shadowColor: '#0A3B82',
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.12,
        shadowRadius: 20,
      },
      android: {
        elevation: 5,
      },
      web: {
        boxShadow: '0px 10px 26px rgba(10, 59, 130, 0.12)',
      },
    }),
  },
  passportCardCompact: {
    padding: Spacing.three - 2,
    gap: Spacing.two,
  },
  watermarkWrap: {
    position: 'absolute',
    right: -36,
    top: 18,
    width: 150,
    height: 150,
    alignItems: 'center',
    justifyContent: 'center',
    opacity: 0.08,
  },
  watermarkRingOuter: {
    width: 146,
    height: 146,
    borderRadius: 999,
    borderWidth: 2,
    borderStyle: 'dashed',
  },
  watermarkRingInner: {
    position: 'absolute',
    width: 98,
    height: 98,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: Spacing.two,
  },
  brandWordmark: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  docSubtitle: {
    fontSize: 12,
    fontWeight: '600',
    opacity: 0.85,
  },
  passportNoCol: {
    alignItems: 'flex-end',
  },
  passportNoText: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.8,
    fontFamily: Fonts?.mono,
  },
  identityRow: {
    flexDirection: 'row',
    gap: Spacing.three,
    alignItems: 'flex-start',
  },
  portraitWrap: {
    position: 'relative',
  },
  portraitBox: {
    width: 62,
    height: 76,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  portraitInitials: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  holoSeal: {
    position: 'absolute',
    right: -6,
    bottom: -6,
    width: 24,
    height: 24,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fieldsGrid: {
    flex: 1,
    gap: 6,
  },
  fieldRow: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  fieldCellPrimary: {
    flex: 1.25,
  },
  fieldCellSecondary: {
    flex: 1,
  },
  microLabel: {
    fontSize: 10,
    lineHeight: 13,
    fontWeight: '500',
  },
  nameValue: {
    fontSize: 15,
    lineHeight: 19,
    fontWeight: '800',
  },
  fieldValue: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
  },
  styleSummaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.two,
  },
  styleSummaryLeft: {
    flex: 1,
    gap: 4,
  },
  styleTagsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
  },
  styleTagPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  styleTagText: {
    fontSize: 10,
    lineHeight: 13,
    fontWeight: '700',
  },
  readyStampBadge: {
    borderWidth: 1.5,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderStyle: 'dashed',
  },
  readyStampText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  mrzStrip: {
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: Spacing.two + 2,
    paddingVertical: 6,
    gap: 2,
  },
  mrzText: {
    fontSize: 10,
    lineHeight: 13,
    letterSpacing: 0.4,
    fontFamily: Fonts?.mono,
  },
  stampsSection: {
    gap: Spacing.two,
    paddingTop: 2,
  },
  stampsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  stampsTitle: {
    fontSize: 13,
    fontWeight: '800',
  },
  stampsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  stampChip: {
    flex: 1,
    borderWidth: 1.5,
    borderRadius: 12,
    borderStyle: 'dashed',
    paddingVertical: 6,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  stampCountry: {
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  stampCity: {
    fontSize: 8,
    fontWeight: '700',
    opacity: 0.85,
  },
});
