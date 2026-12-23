import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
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
import { SUPPORTED_CURRENCIES } from '@/features/auth/passport-utils';
import {
  EXPENSE_CATEGORIES,
  PAYMENT_METHODS,
  SPLIT_MODES,
} from '@/features/expenses/constants';
import {
  computeEqualSplits,
  computeExactSplits,
  computePercentageSplits,
  computeShareSplits,
  convertToBaseCents,
  formatCents,
  fromCents,
  parseExpenseSplits,
  toCents,
  validateSplitsTotal,
} from '@/features/expenses/expense-utils';
import { expenseFormSchema, type ExpenseFormInput } from '@/features/expenses/schemas';
import { getTodayIsoDate, type TripDayInfo } from '@/features/trips/date-utils';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';
import type {
  ExpenseCategory,
  ExpenseSplitEntry,
  ExpenseSplitType,
  PaymentMethod,
  TripExpense,
  TripParticipant,
} from '@/types/database';

export interface ExpenseFormModalProps {
  visible: boolean;
  tripCurrency: string;
  tripDays: readonly TripDayInfo[];
  participants: readonly TripParticipant[];
  accentColor: string;
  editingExpense: TripExpense | null;
  defaultCategory?: ExpenseCategory;
  isSaving?: boolean;
  isDeleting?: boolean;
  onClose: () => void;
  onSave: (input: ExpenseFormInput) => void;
  onDelete?: (expenseId: string) => void;
  onOpenSquadManager?: () => void;
}

function parseNumericInput(raw: string): number {
  const cleaned = raw.replace(/[^0-9.]/g, '');
  const parts = cleaned.split('.');
  const normalized = parts.length > 2 ? `${parts[0]}.${parts.slice(1).join('')}` : cleaned;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function ExpenseFormModal(props: ExpenseFormModalProps) {
  if (!props.visible) {
    return null;
  }
  const sheetKey = props.editingExpense
    ? `edit-${props.editingExpense.id}-${props.editingExpense.updated_at}`
    : `new-${props.defaultCategory ?? 'food'}`;
  return <ExpenseFormSheet key={sheetKey} {...props} />;
}

function buildInitialExpenseState(params: {
  editingExpense: TripExpense | null;
  baseCurrency: string;
  defaultCategory: ExpenseCategory;
  defaultDate: string;
  participants: readonly TripParticipant[];
  ownerParticipant: TripParticipant | null;
}) {
  const {
    editingExpense,
    baseCurrency,
    defaultCategory,
    defaultDate,
    participants,
    ownerParticipant,
  } = params;
  const allIds = participants.map((p) => p.id);
  const defaultPayerId = ownerParticipant?.id ?? allIds[0] ?? '';

  if (editingExpense) {
    const parsedSplits = parseExpenseSplits(editingExpense.splits_json);
    const splitIds = parsedSplits.map((s) => s.participant_id);
    const exactTexts: Record<string, string> = {};
    const percentTexts: Record<string, string> = {};
    const shareTexts: Record<string, string> = {};
    for (const s of parsedSplits) {
      exactTexts[s.participant_id] = String(fromCents(s.amount_cents));
      if (s.percentage !== undefined && s.percentage !== null) {
        percentTexts[s.participant_id] = String(s.percentage);
      }
      if (s.shares !== undefined && s.shares !== null) {
        shareTexts[s.participant_id] = String(s.shares);
      }
    }
    return {
      title: editingExpense.title,
      amountText: String(fromCents(editingExpense.amount_cents)),
      currency: (editingExpense.currency || baseCurrency).toUpperCase(),
      exchangeRateText: String(editingExpense.exchange_rate || 1),
      category: editingExpense.category,
      expenseDate: editingExpense.expense_date,
      paidById: editingExpense.paid_by_participant_id || defaultPayerId,
      paymentMethod: editingExpense.payment_method || ('cash' as PaymentMethod),
      splitType: editingExpense.split_type || ('equal' as ExpenseSplitType),
      selectedIds: splitIds.length > 0 ? splitIds : allIds,
      exactTexts,
      percentTexts,
      shareTexts,
      notes: editingExpense.notes ?? '',
    };
  }

  const defaultShares: Record<string, string> = {};
  for (const id of allIds) {
    defaultShares[id] = '1';
  }
  return {
    title: '',
    amountText: '',
    currency: baseCurrency,
    exchangeRateText: '1',
    category: defaultCategory,
    expenseDate: defaultDate,
    paidById: defaultPayerId,
    paymentMethod: 'cash' as PaymentMethod,
    splitType: 'equal' as ExpenseSplitType,
    selectedIds: allIds,
    exactTexts: {} as Record<string, string>,
    percentTexts: {} as Record<string, string>,
    shareTexts: defaultShares,
    notes: '',
  };
}

function ExpenseFormSheet({
  visible,
  tripCurrency,
  tripDays,
  participants,
  accentColor,
  editingExpense,
  defaultCategory = 'food',
  isSaving = false,
  isDeleting = false,
  onClose,
  onSave,
  onDelete,
  onOpenSquadManager,
}: ExpenseFormModalProps) {
  const theme = useTheme();
  const scheme = useColorScheme();
  const isDark = scheme === 'dark';

  const baseCurrency = (tripCurrency || 'PHP').toUpperCase();
  const defaultDate = useMemo(() => {
    const today = getTodayIsoDate();
    if (tripDays.some((d) => d.isoDate === today)) {
      return today;
    }
    return tripDays[0]?.isoDate ?? today;
  }, [tripDays]);

  const ownerParticipant = useMemo(
    () => participants.find((p) => p.is_trip_owner) ?? participants[0] ?? null,
    [participants]
  );

  const [initialState] = useState(() =>
    buildInitialExpenseState({
      editingExpense,
      baseCurrency,
      defaultCategory,
      defaultDate,
      participants,
      ownerParticipant,
    })
  );

  const [title, setTitle] = useState(initialState.title);
  const [amountText, setAmountText] = useState(initialState.amountText);
  const [currency, setCurrency] = useState(initialState.currency);
  const [showCurrencyPicker, setShowCurrencyPicker] = useState(false);
  const [exchangeRateText, setExchangeRateText] = useState(initialState.exchangeRateText);
  const [category, setCategory] = useState<ExpenseCategory>(initialState.category);
  const [expenseDate, setExpenseDate] = useState(initialState.expenseDate);
  const [paidByIdState, setPaidById] = useState<string>(initialState.paidById);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(initialState.paymentMethod);
  const [splitType, setSplitType] = useState<ExpenseSplitType>(initialState.splitType);
  const [selectedIdsState, setSelectedIds] = useState<string[]>(initialState.selectedIds);
  const [exactTexts, setExactTexts] = useState<Record<string, string>>(initialState.exactTexts);
  const [percentTexts, setPercentTexts] = useState<Record<string, string>>(
    initialState.percentTexts
  );
  const [shareTexts, setShareTexts] = useState<Record<string, string>>(initialState.shareTexts);
  const [notes, setNotes] = useState(initialState.notes);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const paidById = useMemo(() => {
    if (paidByIdState && participants.some((p) => p.id === paidByIdState)) {
      return paidByIdState;
    }
    return ownerParticipant?.id ?? participants[0]?.id ?? '';
  }, [paidByIdState, participants, ownerParticipant]);

  const selectedIds = useMemo(() => {
    const valid = selectedIdsState.filter((id) => participants.some((p) => p.id === id));
    if (valid.length > 0) {
      return valid;
    }
    return participants.map((p) => p.id);
  }, [selectedIdsState, participants]);

  const isForeignCurrency = currency !== baseCurrency;
  const amountCents = toCents(parseNumericInput(amountText));
  const exchangeRate = isForeignCurrency ? parseNumericInput(exchangeRateText) : 1;
  const convertedAmountCents = isForeignCurrency
    ? convertToBaseCents(amountCents, exchangeRate > 0 ? exchangeRate : 1)
    : amountCents;

  const computedSplits = useMemo<ExpenseSplitEntry[]>(() => {
    if (convertedAmountCents <= 0 || participants.length === 0) {
      return [];
    }

    if (splitType === 'equal') {
      const ids = selectedIds.length > 0 ? selectedIds : [paidById || participants[0].id];
      return computeEqualSplits(convertedAmountCents, ids);
    }

    if (splitType === 'exact') {
      return computeExactSplits(
        participants.map((p) => ({
          participant_id: p.id,
          amount_cents: toCents(parseNumericInput(exactTexts[p.id] ?? '')),
        }))
      );
    }

    if (splitType === 'percentage') {
      return computePercentageSplits(
        convertedAmountCents,
        participants.map((p) => ({
          participant_id: p.id,
          percentage: parseNumericInput(percentTexts[p.id] ?? ''),
        }))
      );
    }

    return computeShareSplits(
      convertedAmountCents,
      participants.map((p) => ({
        participant_id: p.id,
        shares: parseNumericInput(shareTexts[p.id] ?? ''),
      }))
    );
  }, [
    convertedAmountCents,
    participants,
    splitType,
    selectedIds,
    paidById,
    exactTexts,
    percentTexts,
    shareTexts,
  ]);

  const splitValidation = useMemo(
    () => validateSplitsTotal(convertedAmountCents, computedSplits),
    [convertedAmountCents, computedSplits]
  );

  const totalPctEntered = useMemo(() => {
    if (splitType !== 'percentage') {
      return 100;
    }
    return (
      Math.round(
        participants.reduce((sum, p) => sum + parseNumericInput(percentTexts[p.id] ?? ''), 0) * 100
      ) / 100
    );
  }, [splitType, participants, percentTexts]);

  const splitByParticipantId = useMemo(() => {
    const map = new Map<string, number>();
    for (const entry of computedSplits) {
      map.set(entry.participant_id, entry.amount_cents);
    }
    return map;
  }, [computedSplits]);

  const handleToggleEqualParticipant = (participantId: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(participantId)) {
        if (prev.length === 1) {
          return prev;
        }
        return prev.filter((id) => id !== participantId);
      }
      return [...prev, participantId];
    });
  };

  const handleSetPersonal = () => {
    const target = paidById || ownerParticipant?.id || participants[0]?.id;
    if (!target) return;
    setSplitType('equal');
    setSelectedIds([target]);
  };

  const handleSetSplitAllEqually = () => {
    setSplitType('equal');
    setSelectedIds(participants.map((p) => p.id));
  };

  const handleSwitchSplitMode = (nextMode: ExpenseSplitType) => {
    setSplitType(nextMode);
    if (nextMode === 'exact' && convertedAmountCents > 0) {
      const equal = computeEqualSplits(
        convertedAmountCents,
        selectedIds.length > 0 ? selectedIds : participants.map((p) => p.id)
      );
      const seeded: Record<string, string> = {};
      for (const s of equal) {
        seeded[s.participant_id] = String(fromCents(s.amount_cents));
      }
      setExactTexts(seeded);
    } else if (nextMode === 'percentage' && participants.length > 0) {
      const ids = selectedIds.length > 0 ? selectedIds : participants.map((p) => p.id);
      const basePct = Math.floor((100 / ids.length) * 10) / 10;
      const seeded: Record<string, string> = {};
      let acc = 0;
      ids.forEach((id, idx) => {
        const val = idx === ids.length - 1 ? Math.round((100 - acc) * 10) / 10 : basePct;
        acc += val;
        seeded[id] = String(val);
      });
      setPercentTexts(seeded);
    } else if (nextMode === 'shares') {
      const seeded: Record<string, string> = {};
      for (const p of participants) {
        seeded[p.id] = shareTexts[p.id] || '1';
      }
      setShareTexts(seeded);
    }
  };

  const handleSubmit = () => {
    if (splitType === 'percentage' && Math.abs(totalPctEntered - 100) > 0.05) {
      setErrorMessage(`Percentages currently total ${totalPctEntered}%. They must equal 100%.`);
      return;
    }

    if (isForeignCurrency && (!Number.isFinite(exchangeRate) || exchangeRate <= 0)) {
      setErrorMessage(`Enter a valid exchange rate from ${currency} to ${baseCurrency}.`);
      return;
    }

    const payload: ExpenseFormInput = {
      title: title.trim(),
      category,
      amount_cents: amountCents,
      currency,
      exchange_rate: isForeignCurrency ? exchangeRate : 1,
      converted_amount_cents: convertedAmountCents,
      expense_date: expenseDate.trim(),
      paid_by_participant_id: paidById,
      split_type: splitType,
      splits: computedSplits,
      payment_method: paymentMethod,
      notes: notes.trim(),
    };

    const parsed = expenseFormSchema.safeParse(payload);
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? 'Please check the expense details.');
      return;
    }

    setErrorMessage(null);
    onSave(parsed.data);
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
                {editingExpense ? 'Edit expense' : 'Add travel expense'}
              </ThemedText>
              <ThemedText style={[styles.sheetSub, { color: theme.textSecondary }]}>
                Saved offline right away · penny-accurate splits
              </ThemedText>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close expense sheet"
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
            {/* Hero Amount Box */}
            <View
              style={[
                styles.amountHeroCard,
                {
                  backgroundColor: isDark ? '#122035' : '#EFF7FF',
                  borderColor: `${accentColor}40`,
                },
              ]}>
              <View style={styles.amountHeroTop}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setShowCurrencyPicker((v) => !v)}
                  style={[
                    styles.currencyBtn,
                    { backgroundColor: theme.surfaceCard, borderColor: theme.border },
                  ]}>
                  <ThemedText style={[styles.currencyBtnText, { color: accentColor }]}>
                    {currency}
                  </ThemedText>
                  <Ionicons name="chevron-down" size={13} color={accentColor} />
                </Pressable>

                <TextInput
                  value={amountText}
                  onChangeText={setAmountText}
                  placeholder="0.00"
                  placeholderTextColor={theme.textSecondary}
                  keyboardType="decimal-pad"
                  style={[styles.amountInput, { color: theme.text }]}
                />
              </View>

              {showCurrencyPicker && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.currencyRow}>
                  {SUPPORTED_CURRENCIES.map((code) => {
                    const active = code === currency;
                    return (
                      <Pressable
                        key={code}
                        onPress={() => {
                          setCurrency(code);
                          if (code === baseCurrency) {
                            setExchangeRateText('1');
                          }
                          setShowCurrencyPicker(false);
                        }}
                        style={[
                          styles.currencyChip,
                          {
                            backgroundColor: active ? accentColor : theme.surfaceCard,
                            borderColor: active ? accentColor : theme.border,
                          },
                        ]}>
                        <ThemedText
                          style={[
                            styles.currencyChipText,
                            { color: active ? '#FFFFFF' : theme.text },
                          ]}>
                          {code}
                        </ThemedText>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              )}

              {isForeignCurrency && (
                <View style={styles.fxRow}>
                  <ThemedText style={[styles.fxLabel, { color: theme.textSecondary }]}>
                    1 {currency} =
                  </ThemedText>
                  <TextInput
                    value={exchangeRateText}
                    onChangeText={setExchangeRateText}
                    keyboardType="decimal-pad"
                    placeholder="56.00"
                    placeholderTextColor={theme.textSecondary}
                    style={[
                      styles.fxInput,
                      {
                        backgroundColor: theme.surfaceCard,
                        borderColor: theme.border,
                        color: theme.text,
                      },
                    ]}
                  />
                  <ThemedText style={[styles.fxLabel, { color: theme.textSecondary }]}>
                    {baseCurrency}
                  </ThemedText>
                  {convertedAmountCents > 0 && (
                    <ThemedText style={[styles.fxConverted, { color: accentColor }]}>
                      ≈ {formatCents(convertedAmountCents, baseCurrency)}
                    </ThemedText>
                  )}
                </View>
              )}
            </View>

            {/* Expense Title */}
            <View style={styles.fieldGroup}>
              <ThemedText style={[styles.fieldLabel, { color: theme.text }]}>
                What was it for?
              </ThemedText>
              <TextInput
                value={title}
                onChangeText={setTitle}
                placeholder="e.g., Island hopping boat rental, seafood dinner"
                placeholderTextColor={theme.textSecondary}
                style={[
                  styles.textInput,
                  {
                    backgroundColor: theme.inputBackground,
                    borderColor: theme.border,
                    color: theme.text,
                  },
                ]}
              />
            </View>

            {/* Budget Categories */}
            <View style={styles.fieldGroup}>
              <ThemedText style={[styles.fieldLabel, { color: theme.text }]}>
                Budget category
              </ThemedText>
              <View style={styles.chipWrap}>
                {EXPENSE_CATEGORIES.map((cat) => {
                  const active = cat.id === category;
                  const catAccent = isDark ? cat.accentDark : cat.accentLight;
                  const catBg = isDark ? cat.pillBgDark : cat.pillBgLight;
                  return (
                    <Pressable
                      key={cat.id}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: active }}
                      onPress={() => setCategory(cat.id)}
                      style={[
                        styles.categoryPill,
                        {
                          backgroundColor: active ? catAccent : catBg,
                          borderColor: active ? catAccent : `${catAccent}40`,
                        },
                      ]}>
                      <Ionicons
                        name={cat.icon}
                        size={14}
                        color={active ? '#FFFFFF' : catAccent}
                      />
                      <ThemedText
                        style={[
                          styles.categoryPillText,
                          { color: active ? '#FFFFFF' : catAccent },
                        ]}>
                        {cat.shortLabel}
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* Date Picker Strip */}
            <View style={styles.fieldGroup}>
              <ThemedText style={[styles.fieldLabel, { color: theme.text }]}>Date</ThemedText>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.horizontalPills}>
                {tripDays.map((day) => {
                  const active = expenseDate === day.isoDate;
                  return (
                    <Pressable
                      key={day.isoDate}
                      onPress={() => setExpenseDate(day.isoDate)}
                      style={[
                        styles.dayChip,
                        {
                          backgroundColor: active ? accentColor : theme.inputBackground,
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
                          { color: active ? 'rgba(255,255,255,0.86)' : theme.textSecondary },
                        ]}>
                        {day.shortLabel}
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </ScrollView>
              <TextInput
                value={expenseDate}
                onChangeText={setExpenseDate}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={theme.textSecondary}
                style={[
                  styles.compactInput,
                  {
                    backgroundColor: theme.inputBackground,
                    borderColor: theme.border,
                    color: theme.text,
                  },
                ]}
              />
            </View>

            {/* Paid By + Squad Link */}
            <View style={styles.fieldGroup}>
              <View style={styles.sectionHeaderRow}>
                <ThemedText style={[styles.fieldLabel, { color: theme.text }]}>Paid by</ThemedText>
                {onOpenSquadManager && (
                  <Pressable onPress={onOpenSquadManager} hitSlop={8}>
                    <ThemedText style={[styles.inlineActionText, { color: accentColor }]}>
                      + Manage squad ({participants.length})
                    </ThemedText>
                  </Pressable>
                )}
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.horizontalPills}>
                {participants.map((person) => {
                  const active = person.id === paidById;
                  return (
                    <Pressable
                      key={person.id}
                      onPress={() => setPaidById(person.id)}
                      style={[
                        styles.personPill,
                        {
                          backgroundColor: active ? person.avatar_color : theme.inputBackground,
                          borderColor: active ? person.avatar_color : theme.border,
                        },
                      ]}>
                      <ThemedText style={styles.personEmoji}>{person.avatar_emoji}</ThemedText>
                      <ThemedText
                        style={[
                          styles.personName,
                          { color: active ? '#FFFFFF' : theme.text },
                        ]}>
                        {person.display_name}
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>

            {/* Payment Method */}
            <View style={styles.fieldGroup}>
              <ThemedText style={[styles.fieldLabel, { color: theme.text }]}>
                Payment method
              </ThemedText>
              <View style={styles.chipWrap}>
                {PAYMENT_METHODS.map((pm) => {
                  const active = pm.id === paymentMethod;
                  return (
                    <Pressable
                      key={pm.id}
                      onPress={() => setPaymentMethod(pm.id)}
                      style={[
                        styles.methodPill,
                        {
                          backgroundColor: active ? `${accentColor}1A` : theme.inputBackground,
                          borderColor: active ? accentColor : theme.border,
                        },
                      ]}>
                      <Ionicons
                        name={pm.icon}
                        size={14}
                        color={active ? accentColor : theme.textSecondary}
                      />
                      <ThemedText
                        style={[
                          styles.methodPillText,
                          { color: active ? accentColor : theme.text },
                        ]}>
                        {pm.shortLabel}
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* Expense Splitting Card */}
            <View
              style={[
                styles.splitCard,
                { backgroundColor: theme.inputBackground, borderColor: theme.border },
              ]}>
              <View style={styles.sectionHeaderRow}>
                <ThemedText style={[styles.splitTitle, { color: theme.text }]}>
                  Split expense
                </ThemedText>
                <View style={styles.quickSplitRow}>
                  <Pressable
                    onPress={handleSetPersonal}
                    style={[styles.miniPill, { backgroundColor: theme.surfaceCard }]}>
                    <ThemedText style={[styles.miniPillText, { color: theme.textSecondary }]}>
                      Just me
                    </ThemedText>
                  </Pressable>
                  {participants.length > 1 && (
                    <Pressable
                      onPress={handleSetSplitAllEqually}
                      style={[styles.miniPill, { backgroundColor: `${accentColor}18` }]}>
                      <ThemedText style={[styles.miniPillText, { color: accentColor }]}>
                        Everyone
                      </ThemedText>
                    </Pressable>
                  )}
                </View>
              </View>

              {/* 4 Split Modes */}
              <View style={styles.splitModeRow}>
                {SPLIT_MODES.map((mode) => {
                  const active = splitType === mode.id;
                  return (
                    <Pressable
                      key={mode.id}
                      onPress={() => handleSwitchSplitMode(mode.id)}
                      style={[
                        styles.splitModeBtn,
                        {
                          backgroundColor: active ? accentColor : theme.surfaceCard,
                          borderColor: active ? accentColor : theme.border,
                        },
                      ]}>
                      <ThemedText
                        style={[
                          styles.splitModeLabel,
                          { color: active ? '#FFFFFF' : theme.text },
                        ]}>
                        {mode.label}
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </View>

              {/* Per-Traveler Split Controls */}
              <View style={styles.splitList}>
                {participants.map((person) => {
                  const isIncluded = selectedIds.includes(person.id);
                  const assignedCents = splitByParticipantId.get(person.id) ?? 0;

                  return (
                    <View
                      key={person.id}
                      style={[
                        styles.splitRow,
                        { backgroundColor: theme.surfaceCard, borderColor: theme.border },
                      ]}>
                      {splitType === 'equal' ? (
                        <Pressable
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: isIncluded }}
                          onPress={() => handleToggleEqualParticipant(person.id)}
                          style={styles.splitEqualRow}>
                          <View
                            style={[
                              styles.checkbox,
                              {
                                backgroundColor: isIncluded ? accentColor : 'transparent',
                                borderColor: isIncluded ? accentColor : theme.border,
                              },
                            ]}>
                            {isIncluded && <Ionicons name="checkmark" size={14} color="#FFFFFF" />}
                          </View>
                          <ThemedText style={styles.personEmoji}>{person.avatar_emoji}</ThemedText>
                          <ThemedText style={[styles.splitPersonName, { color: theme.text }]}>
                            {person.display_name}
                          </ThemedText>
                          <ThemedText
                            style={[
                              styles.splitComputedAmt,
                              { color: isIncluded ? accentColor : theme.textSecondary },
                            ]}>
                            {formatCents(assignedCents, baseCurrency)}
                          </ThemedText>
                        </Pressable>
                      ) : (
                        <View style={styles.splitCustomRow}>
                          <View style={styles.splitPersonLeft}>
                            <ThemedText style={styles.personEmoji}>
                              {person.avatar_emoji}
                            </ThemedText>
                            <View>
                              <ThemedText style={[styles.splitPersonName, { color: theme.text }]}>
                                {person.display_name}
                              </ThemedText>
                              <ThemedText
                                style={[styles.splitSubAmt, { color: theme.textSecondary }]}>
                                {formatCents(assignedCents, baseCurrency)}
                              </ThemedText>
                            </View>
                          </View>

                          <View style={styles.splitInputWrap}>
                            {splitType === 'exact' && (
                              <TextInput
                                value={exactTexts[person.id] ?? ''}
                                onChangeText={(val) =>
                                  setExactTexts((prev) => ({ ...prev, [person.id]: val }))
                                }
                                keyboardType="decimal-pad"
                                placeholder="0.00"
                                placeholderTextColor={theme.textSecondary}
                                style={[
                                  styles.splitSmallInput,
                                  {
                                    backgroundColor: theme.inputBackground,
                                    borderColor: theme.border,
                                    color: theme.text,
                                  },
                                ]}
                              />
                            )}
                            {splitType === 'percentage' && (
                              <View style={styles.unitInputRow}>
                                <TextInput
                                  value={percentTexts[person.id] ?? ''}
                                  onChangeText={(val) =>
                                    setPercentTexts((prev) => ({ ...prev, [person.id]: val }))
                                  }
                                  keyboardType="decimal-pad"
                                  placeholder="0"
                                  placeholderTextColor={theme.textSecondary}
                                  style={[
                                    styles.splitSmallInput,
                                    {
                                      backgroundColor: theme.inputBackground,
                                      borderColor: theme.border,
                                      color: theme.text,
                                    },
                                  ]}
                                />
                                <ThemedText style={{ color: theme.textSecondary }}>%</ThemedText>
                              </View>
                            )}
                            {splitType === 'shares' && (
                              <View style={styles.unitInputRow}>
                                <TextInput
                                  value={shareTexts[person.id] ?? ''}
                                  onChangeText={(val) =>
                                    setShareTexts((prev) => ({ ...prev, [person.id]: val }))
                                  }
                                  keyboardType="decimal-pad"
                                  placeholder="1"
                                  placeholderTextColor={theme.textSecondary}
                                  style={[
                                    styles.splitSmallInput,
                                    {
                                      backgroundColor: theme.inputBackground,
                                      borderColor: theme.border,
                                      color: theme.text,
                                    },
                                  ]}
                                />
                                <ThemedText style={{ color: theme.textSecondary }}>x</ThemedText>
                              </View>
                            )}
                          </View>
                        </View>
                      )}
                    </View>
                  );
                })}
              </View>

              {/* Split Balance Check Banner */}
              {convertedAmountCents > 0 && (
                <View
                  style={[
                    styles.splitSummaryBar,
                    {
                      backgroundColor:
                        splitValidation.valid &&
                        (splitType !== 'percentage' || Math.abs(totalPctEntered - 100) <= 0.05)
                          ? theme.successBackground
                          : theme.warningBackground,
                    },
                  ]}>
                  <Ionicons
                    name={
                      splitValidation.valid &&
                      (splitType !== 'percentage' || Math.abs(totalPctEntered - 100) <= 0.05)
                        ? 'checkmark-circle'
                        : 'alert-circle'
                    }
                    size={15}
                    color={
                      splitValidation.valid &&
                      (splitType !== 'percentage' || Math.abs(totalPctEntered - 100) <= 0.05)
                        ? theme.success
                        : theme.warning
                    }
                  />
                  <ThemedText
                    style={[
                      styles.splitSummaryText,
                      {
                        color:
                          splitValidation.valid &&
                          (splitType !== 'percentage' || Math.abs(totalPctEntered - 100) <= 0.05)
                            ? theme.success
                            : theme.warning,
                      },
                    ]}>
                    {splitType === 'percentage' && Math.abs(totalPctEntered - 100) > 0.05
                      ? `Total ${totalPctEntered}% (needs 100%)`
                      : splitValidation.valid
                        ? `Exact match · ${formatCents(convertedAmountCents, baseCurrency)} assigned`
                        : splitValidation.diffCents > 0
                          ? `${formatCents(splitValidation.diffCents, baseCurrency)} left to assign`
                          : `Over by ${formatCents(Math.abs(splitValidation.diffCents), baseCurrency)}`}
                  </ThemedText>
                </View>
              )}
            </View>

            {/* Optional Notes */}
            <View style={styles.fieldGroup}>
              <ThemedText style={[styles.fieldLabel, { color: theme.text }]}>
                Notes (optional)
              </ThemedText>
              <TextInput
                value={notes}
                onChangeText={setNotes}
                placeholder="Receipt ref, stall name, or reminder"
                placeholderTextColor={theme.textSecondary}
                multiline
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

            {errorMessage && (
              <View style={[styles.errorBox, { backgroundColor: theme.errorBackground }]}>
                <Ionicons name="alert-circle-outline" size={16} color={theme.error} />
                <ThemedText style={[styles.errorText, { color: theme.error }]}>
                  {errorMessage}
                </ThemedText>
              </View>
            )}

            <View style={styles.footerActions}>
              {editingExpense && onDelete && (
                <Pressable
                  accessibilityRole="button"
                  disabled={isDeleting || isSaving}
                  onPress={() => onDelete(editingExpense.id)}
                  style={[
                    styles.deleteBtn,
                    { backgroundColor: theme.errorBackground, borderColor: `${theme.error}35` },
                  ]}>
                  <Ionicons name="trash-outline" size={18} color={theme.error} />
                </Pressable>
              )}
              <View style={styles.saveBtnWrap}>
                <Button
                  label={editingExpense ? 'Save changes' : 'Save expense'}
                  pill
                  loading={isSaving}
                  onPress={handleSubmit}
                />
              </View>
            </View>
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
    maxHeight: '92%',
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
  amountHeroCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  amountHeroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  currencyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 14,
    borderWidth: 1,
  },
  currencyBtnText: {
    fontSize: 14,
    fontWeight: '800',
  },
  amountInput: {
    flex: 1,
    fontSize: 30,
    fontWeight: '800',
    letterSpacing: -0.5,
    paddingVertical: 2,
  },
  currencyRow: {
    gap: 6,
    paddingVertical: 2,
  },
  currencyChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  currencyChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  fxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  fxLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  fxInput: {
    minWidth: 68,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    borderWidth: 1,
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
  fxConverted: {
    fontSize: 13,
    fontWeight: '800',
    marginLeft: 'auto',
  },
  fieldGroup: {
    gap: 8,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  inlineActionText: {
    fontSize: 12,
    fontWeight: '700',
  },
  textInput: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    fontWeight: '500',
  },
  compactInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    fontWeight: '600',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  categoryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  categoryPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  horizontalPills: {
    gap: 8,
    paddingVertical: 2,
  },
  dayChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
  },
  dayChipTitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  dayChipSub: {
    fontSize: 10,
    fontWeight: '500',
  },
  personPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  personEmoji: {
    fontSize: 15,
  },
  personName: {
    fontSize: 13,
    fontWeight: '700',
  },
  methodPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  methodPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  splitCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  splitTitle: {
    fontSize: 14,
    fontWeight: '800',
  },
  quickSplitRow: {
    flexDirection: 'row',
    gap: 6,
  },
  miniPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  miniPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  splitModeRow: {
    flexDirection: 'row',
    gap: 6,
  },
  splitModeBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
  },
  splitModeLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  splitList: {
    gap: 8,
  },
  splitRow: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  splitEqualRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  splitPersonName: {
    fontSize: 14,
    fontWeight: '700',
    flex: 1,
  },
  splitComputedAmt: {
    fontSize: 14,
    fontWeight: '800',
  },
  splitCustomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  splitPersonLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  splitSubAmt: {
    fontSize: 11,
    fontWeight: '600',
  },
  splitInputWrap: {
    alignItems: 'flex-end',
  },
  unitInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  splitSmallInput: {
    width: 84,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'right',
  },
  splitSummaryBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
  },
  splitSummaryText: {
    fontSize: 12,
    fontWeight: '700',
  },
  notesInput: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: 64,
    fontSize: 14,
    textAlignVertical: 'top',
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 14,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
  },
  footerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  deleteBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnWrap: {
    flex: 1,
  },
});
