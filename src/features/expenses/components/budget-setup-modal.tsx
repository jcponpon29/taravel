import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { EXPENSE_CATEGORIES } from '@/features/expenses/constants';
import {
  computeSmartCategoryLimits,
  formatCents,
  fromCents,
  toCents,
} from '@/features/expenses/expense-utils';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';
import type { ExpenseCategory, TripBudget } from '@/types/database';

export interface BudgetSetupModalProps {
  visible: boolean;
  currency: string;
  accentColor: string;
  existingBudgets: readonly TripBudget[];
  isSaving?: boolean;
  onClose: () => void;
  onSave: (plan: {
    overallLimitCents: number;
    alertThresholdPct: number;
    categoryLimits: Partial<Record<ExpenseCategory, number>>;
  }) => void;
}

const THRESHOLD_PRESETS = [70, 80, 90] as const;

function parseNumber(raw: string): number {
  const cleaned = raw.replace(/[^0-9.]/g, '');
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function BudgetSetupModal(props: BudgetSetupModalProps) {
  if (!props.visible) {
    return null;
  }
  const budgetVersionKey = props.existingBudgets
    .map((b) => `${b.category}:${b.limit_cents}:${b.alert_threshold_pct}`)
    .join('|');
  return <BudgetSetupSheet key={budgetVersionKey} {...props} />;
}

function buildInitialBudgetState(existingBudgets: readonly TripBudget[]) {
  const byCat = new Map<string, TripBudget>();
  for (const b of existingBudgets) {
    if (!b.deleted_at) {
      byCat.set(b.category, b);
    }
  }
  const overall = byCat.get('overall');
  const categoryTexts = {} as Record<ExpenseCategory, string>;
  for (const cat of EXPENSE_CATEGORIES) {
    const cap = byCat.get(cat.id);
    categoryTexts[cat.id] = cap && cap.limit_cents > 0 ? String(fromCents(cap.limit_cents)) : '';
  }
  return {
    overallText: overall && overall.limit_cents > 0 ? String(fromCents(overall.limit_cents)) : '',
    thresholdPct: overall?.alert_threshold_pct ?? 80,
    categoryTexts,
  };
}

function BudgetSetupSheet({
  visible,
  currency,
  accentColor,
  existingBudgets,
  isSaving = false,
  onClose,
  onSave,
}: BudgetSetupModalProps) {
  const theme = useTheme();
  const scheme = useColorScheme();
  const isDark = scheme === 'dark';

  const initial = buildInitialBudgetState(existingBudgets);
  const [overallText, setOverallText] = useState(initial.overallText);
  const [thresholdPct, setThresholdPct] = useState(initial.thresholdPct);
  const [categoryTexts, setCategoryTexts] = useState<Record<ExpenseCategory, string>>(
    initial.categoryTexts
  );

  const overallCents = toCents(parseNumber(overallText));
  const categoryCentsSum = EXPENSE_CATEGORIES.reduce(
    (sum, cat) => sum + toCents(parseNumber(categoryTexts[cat.id] ?? '')),
    0
  );

  const handleApplySmartSplit = () => {
    const base = overallCents > 0 ? overallCents : toCents(20_000);
    if (overallCents <= 0) {
      setOverallText(String(fromCents(base)));
    }
    const allocated = computeSmartCategoryLimits(base);
    const nextTexts = {} as Record<ExpenseCategory, string>;
    for (const cat of EXPENSE_CATEGORIES) {
      nextTexts[cat.id] = String(fromCents(allocated[cat.id]));
    }
    setCategoryTexts(nextTexts);
  };

  const handleSave = () => {
    const categoryLimits: Partial<Record<ExpenseCategory, number>> = {};
    for (const cat of EXPENSE_CATEGORIES) {
      categoryLimits[cat.id] = toCents(parseNumber(categoryTexts[cat.id] ?? ''));
    }

    onSave({
      overallLimitCents: overallCents,
      alertThresholdPct: thresholdPct,
      categoryLimits,
    });
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />

        <View
          style={[
            styles.sheet,
            { backgroundColor: theme.surfaceCard, borderColor: theme.border },
          ]}>
          <View style={[styles.handle, { backgroundColor: theme.border }]} />

          <View style={styles.headerRow}>
            <View style={styles.headerTitleCol}>
              <ThemedText style={[styles.sheetTitle, { color: theme.text }]}>
                Trip budget & categories
              </ThemedText>
              <ThemedText style={[styles.sheetSub, { color: theme.textSecondary }]}>
                Set an overall cap or fine-tune each travel category
              </ThemedText>
            </View>
            <Pressable
              accessibilityRole="button"
              hitSlop={10}
              onPress={onClose}
              style={[styles.closeBtn, { backgroundColor: theme.pillMuted }]}>
              <Ionicons name="close" size={18} color={theme.text} />
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.scrollContent}>
            {/* Overall Trip Cap */}
            <View
              style={[
                styles.heroCard,
                {
                  backgroundColor: isDark ? '#122035' : '#EFF7FF',
                  borderColor: `${accentColor}40`,
                },
              ]}>
              <ThemedText style={[styles.heroLabel, { color: theme.textSecondary }]}>
                Overall trip budget ({currency.toUpperCase()})
              </ThemedText>
              <TextInput
                value={overallText}
                onChangeText={setOverallText}
                keyboardType="decimal-pad"
                placeholder="e.g., 25000"
                placeholderTextColor={theme.textSecondary}
                style={[styles.overallInput, { color: theme.text }]}
              />

              <View style={styles.quickPresetsRow}>
                {[10000, 25000, 50000, 100000].map((val) => (
                  <Pressable
                    key={val}
                    onPress={() => setOverallText(String(val))}
                    style={[
                      styles.presetChip,
                      { backgroundColor: theme.surfaceCard, borderColor: theme.border },
                    ]}>
                    <ThemedText style={[styles.presetChipText, { color: theme.text }]}>
                      {formatCents(toCents(val), currency, { compact: true })}
                    </ThemedText>
                  </Pressable>
                ))}
              </View>

              <Pressable
                accessibilityRole="button"
                onPress={handleApplySmartSplit}
                style={[styles.smartBtn, { backgroundColor: `${accentColor}1E` }]}>
                <Ionicons name="sparkles-outline" size={15} color={accentColor} />
                <ThemedText style={[styles.smartBtnText, { color: accentColor }]}>
                  Smart auto-allocate across all 8 categories
                </ThemedText>
              </Pressable>
            </View>

            {/* Alert Threshold */}
            <View style={styles.thresholdRow}>
              <View style={styles.thresholdLeft}>
                <ThemedText style={[styles.sectionLabel, { color: theme.text }]}>
                  Heads-up warning at
                </ThemedText>
                <ThemedText style={[styles.thresholdSub, { color: theme.textSecondary }]}>
                  Highlights bars in amber before going over
                </ThemedText>
              </View>
              <View style={styles.thresholdPills}>
                {THRESHOLD_PRESETS.map((pct) => {
                  const active = thresholdPct === pct;
                  return (
                    <Pressable
                      key={pct}
                      onPress={() => setThresholdPct(pct)}
                      style={[
                        styles.thresholdPill,
                        {
                          backgroundColor: active ? accentColor : theme.inputBackground,
                          borderColor: active ? accentColor : theme.border,
                        },
                      ]}>
                      <ThemedText
                        style={[
                          styles.thresholdPillText,
                          { color: active ? '#FFFFFF' : theme.text },
                        ]}>
                        {pct}%
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* Per-Category Caps */}
            <View style={styles.catSection}>
              <View style={styles.catHeaderRow}>
                <ThemedText style={[styles.sectionLabel, { color: theme.text }]}>
                  Category caps (optional)
                </ThemedText>
                {categoryCentsSum > 0 && (
                  <ThemedText style={[styles.catSumText, { color: accentColor }]}>
                    Sum: {formatCents(categoryCentsSum, currency)}
                  </ThemedText>
                )}
              </View>

              <View style={styles.catList}>
                {EXPENSE_CATEGORIES.map((cat) => {
                  const catAccent = isDark ? cat.accentDark : cat.accentLight;
                  const catBg = isDark ? cat.pillBgDark : cat.pillBgLight;
                  return (
                    <View
                      key={cat.id}
                      style={[
                        styles.catRow,
                        { backgroundColor: theme.inputBackground, borderColor: theme.border },
                      ]}>
                      <View style={[styles.catIconBox, { backgroundColor: catBg }]}>
                        <Ionicons name={cat.icon} size={16} color={catAccent} />
                      </View>
                      <View style={styles.catNameCol}>
                        <ThemedText style={[styles.catName, { color: theme.text }]}>
                          {cat.label}
                        </ThemedText>
                        <ThemedText style={[styles.catHint, { color: theme.textSecondary }]}>
                          Suggested {cat.smartSharePct}%
                        </ThemedText>
                      </View>
                      <TextInput
                        value={categoryTexts[cat.id]}
                        onChangeText={(val) =>
                          setCategoryTexts((prev) => ({ ...prev, [cat.id]: val }))
                        }
                        keyboardType="decimal-pad"
                        placeholder="No cap"
                        placeholderTextColor={theme.textSecondary}
                        style={[
                          styles.catInput,
                          {
                            backgroundColor: theme.surfaceCard,
                            borderColor: theme.border,
                            color: theme.text,
                          },
                        ]}
                      />
                    </View>
                  );
                })}
              </View>
            </View>

            <Button label="Save budget plan" pill loading={isSaving} onPress={handleSave} />
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
  },
  sheet: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    maxHeight: '90%',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.four,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 999,
    alignSelf: 'center',
    marginBottom: Spacing.two,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    marginBottom: Spacing.three,
  },
  headerTitleCol: {
    flex: 1,
    gap: 2,
  },
  sheetTitle: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  sheetSub: {
    fontSize: 12,
    fontWeight: '500',
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    gap: Spacing.three,
    paddingBottom: Spacing.four,
  },
  heroCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  heroLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  overallInput: {
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.5,
    paddingVertical: 2,
  },
  quickPresetsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  presetChip: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
  },
  presetChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  smartBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 14,
  },
  smartBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  thresholdRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  thresholdLeft: {
    flex: 1,
    gap: 2,
  },
  thresholdSub: {
    fontSize: 11,
  },
  thresholdPills: {
    flexDirection: 'row',
    gap: 6,
  },
  thresholdPill: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
  },
  thresholdPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  sectionLabel: {
    fontSize: 14,
    fontWeight: '800',
  },
  catSection: {
    gap: 10,
  },
  catHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  catSumText: {
    fontSize: 12,
    fontWeight: '800',
  },
  catList: {
    gap: 8,
  },
  catRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 16,
    borderWidth: 1,
  },
  catIconBox: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  catNameCol: {
    flex: 1,
    gap: 1,
  },
  catName: {
    fontSize: 13,
    fontWeight: '700',
  },
  catHint: {
    fontSize: 11,
  },
  catInput: {
    width: 96,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'right',
  },
});
