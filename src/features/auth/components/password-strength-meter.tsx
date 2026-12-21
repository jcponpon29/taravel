import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import {
  evaluatePasswordStrength,
  type PasswordStrengthLevel,
} from '@/features/auth/password-strength';
import { useTheme } from '@/hooks/use-theme';

export interface PasswordStrengthMeterProps {
  password: string;
}

export function PasswordStrengthMeter({ password }: PasswordStrengthMeterProps) {
  const theme = useTheme();
  const evaluation = useMemo(() => evaluatePasswordStrength(password), [password]);
  const progress = useSharedValue(evaluation.progress);

  useEffect(() => {
    progress.set(
      withTiming(evaluation.progress, {
        duration: 240,
        easing: Easing.out(Easing.cubic),
      })
    );
  }, [evaluation.progress, progress]);

  const meterColorMap: Record<PasswordStrengthLevel, string> = {
    empty: theme.border,
    weak: theme.passportStampRed,
    moderate: theme.primary,
    strong: theme.success,
  };

  const labelColorMap: Record<PasswordStrengthLevel, string> = {
    empty: theme.text,
    weak: theme.passportStampRed,
    moderate: theme.primary,
    strong: theme.success,
  };

  const activeBarColor = meterColorMap[evaluation.level];
  const activeLabelColor = labelColorMap[evaluation.level];
  const activeCheckBg = evaluation.allPassed ? theme.success : theme.primary;

  const barFillStyle = useAnimatedStyle(() => ({
    width: `${Math.round(progress.value * 100)}%`,
  }));

  return (
    <View
      accessibilityRole="summary"
      accessibilityLabel={`Password strength ${evaluation.label}. ${evaluation.passedCount} of ${evaluation.totalRules} requirements met.`}
      style={[
        styles.card,
        {
          backgroundColor: theme.passportBg,
          borderColor: evaluation.allPassed ? theme.success : theme.border,
        },
      ]}>
      <View style={styles.headerRow}>
        <View style={styles.levelWrap}>
          <ThemedText style={[styles.levelLabel, { color: activeLabelColor }]}>
            {evaluation.label}
          </ThemedText>
          {evaluation.allPassed && (
            <Ionicons name="shield-checkmark" size={15} color={theme.success} />
          )}
        </View>

        <View
          style={[
            styles.countPill,
            {
              backgroundColor: evaluation.allPassed
                ? theme.successBackground
                : theme.pillMuted,
            },
          ]}>
          <ThemedText
            style={[
              styles.countText,
              {
                color: evaluation.allPassed ? theme.success : theme.passportInk,
              },
            ]}>
            {evaluation.passedCount}/{evaluation.totalRules}
          </ThemedText>
        </View>
      </View>

      <View
        accessibilityRole="progressbar"
        accessibilityValue={{
          min: 0,
          max: evaluation.totalRules,
          now: evaluation.passedCount,
        }}
        style={[styles.track, { backgroundColor: theme.pillMuted }]}>
        <Animated.View
          style={[
            styles.barFill,
            barFillStyle,
            { backgroundColor: activeBarColor },
          ]}
        />
      </View>

      <ThemedText style={[styles.helperMessage, { color: theme.textSecondary }]}>
        {evaluation.message}
      </ThemedText>

      <View style={styles.rulesSection}>
        <ThemedText style={[styles.rulesTitle, { color: theme.passportInk }]}>
          Password must contain
        </ThemedText>

        <View style={styles.rulesList}>
          {evaluation.rules.map((rule) => (
            <View
              key={rule.key}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: rule.passed }}
              style={styles.ruleRow}>
              <View
                style={[
                  styles.checkbox,
                  {
                    backgroundColor: rule.passed ? activeCheckBg : theme.surfaceCard,
                    borderColor: rule.passed ? activeCheckBg : theme.border,
                  },
                ]}>
                {rule.passed && <Ionicons name="checkmark" size={12} color="#FFFFFF" />}
              </View>
              <ThemedText
                style={[
                  styles.ruleLabel,
                  {
                    color: rule.passed ? theme.text : theme.textSecondary,
                    fontWeight: rule.passed ? '600' : '400',
                  },
                ]}>
                {rule.label}
              </ThemedText>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three - 2,
    gap: Spacing.two,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  levelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  levelLabel: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '800',
  },
  countPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  countText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '800',
  },
  track: {
    height: 6,
    borderRadius: 999,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 999,
  },
  helperMessage: {
    fontSize: 12,
    lineHeight: 17,
  },
  rulesSection: {
    gap: 6,
    paddingTop: 2,
  },
  rulesTitle: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '800',
  },
  rulesList: {
    gap: 7,
  },
  ruleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ruleLabel: {
    fontSize: 13,
    lineHeight: 17,
  },
});
