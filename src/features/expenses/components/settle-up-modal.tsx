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
import { PAYMENT_METHODS } from '@/features/expenses/constants';
import {
  fromCents,
  toCents,
  type SuggestedSettlementTransfer,
} from '@/features/expenses/expense-utils';
import { settlementFormSchema, type SettlementFormInput } from '@/features/expenses/schemas';
import { getTodayIsoDate } from '@/features/trips/date-utils';
import { useTheme } from '@/hooks/use-theme';
import type { PaymentMethod, TripParticipant } from '@/types/database';

export interface SettleUpModalProps {
  visible: boolean;
  currency: string;
  accentColor: string;
  participants: readonly TripParticipant[];
  initialTransfer: SuggestedSettlementTransfer | null;
  isSaving?: boolean;
  onClose: () => void;
  onSave: (input: SettlementFormInput) => void;
}

function parseNumber(raw: string): number {
  const cleaned = raw.replace(/[^0-9.]/g, '');
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function SettleUpModal(props: SettleUpModalProps) {
  if (!props.visible) {
    return null;
  }
  const sheetKey = props.initialTransfer
    ? `${props.initialTransfer.fromParticipantId}-${props.initialTransfer.toParticipantId}-${props.initialTransfer.amountCents}`
    : 'custom';
  return <SettleUpSheet key={sheetKey} {...props} />;
}

function SettleUpSheet({
  visible,
  currency,
  accentColor,
  participants,
  initialTransfer,
  isSaving = false,
  onClose,
  onSave,
}: SettleUpModalProps) {
  const theme = useTheme();
  const [fromId, setFromId] = useState(
    () => initialTransfer?.fromParticipantId ?? participants[1]?.id ?? participants[0]?.id ?? ''
  );
  const [toId, setToId] = useState(
    () => initialTransfer?.toParticipantId ?? participants[0]?.id ?? ''
  );
  const [amountText, setAmountText] = useState(() =>
    initialTransfer ? String(fromCents(initialTransfer.amountCents)) : ''
  );
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('ewallet');
  const [notes, setNotes] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleConfirm = () => {
    const payload: SettlementFormInput = {
      from_participant_id: fromId,
      to_participant_id: toId,
      amount_cents: toCents(parseNumber(amountText)),
      currency: currency.toUpperCase(),
      settlement_date: getTodayIsoDate(),
      payment_method: paymentMethod,
      notes: notes.trim(),
    };

    const parsed = settlementFormSchema.safeParse(payload);
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? 'Check settlement details.');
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
                Record settlement
              </ThemedText>
              <ThemedText style={[styles.sheetSub, { color: theme.textSecondary }]}>
                Marks a payment as settled & updates everyone’s balance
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
            <View style={styles.fieldGroup}>
              <ThemedText style={[styles.fieldLabel, { color: theme.text }]}>
                Who paid?
              </ThemedText>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.pillsRow}>
                {participants.map((person) => {
                  const active = person.id === fromId;
                  return (
                    <Pressable
                      key={person.id}
                      onPress={() => setFromId(person.id)}
                      style={[
                        styles.personPill,
                        {
                          backgroundColor: active ? person.avatar_color : theme.inputBackground,
                          borderColor: active ? person.avatar_color : theme.border,
                        },
                      ]}>
                      <ThemedText>{person.avatar_emoji}</ThemedText>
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

            <View style={styles.fieldGroup}>
              <ThemedText style={[styles.fieldLabel, { color: theme.text }]}>
                Paid to whom?
              </ThemedText>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.pillsRow}>
                {participants.map((person) => {
                  const active = person.id === toId;
                  return (
                    <Pressable
                      key={person.id}
                      onPress={() => setToId(person.id)}
                      style={[
                        styles.personPill,
                        {
                          backgroundColor: active ? person.avatar_color : theme.inputBackground,
                          borderColor: active ? person.avatar_color : theme.border,
                        },
                      ]}>
                      <ThemedText>{person.avatar_emoji}</ThemedText>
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

            <View style={styles.fieldGroup}>
              <ThemedText style={[styles.fieldLabel, { color: theme.text }]}>
                Amount ({currency.toUpperCase()})
              </ThemedText>
              <TextInput
                value={amountText}
                onChangeText={setAmountText}
                keyboardType="decimal-pad"
                placeholder="0.00"
                placeholderTextColor={theme.textSecondary}
                style={[
                  styles.amountInput,
                  {
                    backgroundColor: theme.inputBackground,
                    borderColor: theme.border,
                    color: theme.text,
                  },
                ]}
              />
            </View>

            <View style={styles.fieldGroup}>
              <ThemedText style={[styles.fieldLabel, { color: theme.text }]}>
                Payment method
              </ThemedText>
              <View style={styles.wrapRow}>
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
                          styles.methodText,
                          { color: active ? accentColor : theme.text },
                        ]}>
                        {pm.label}
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <ThemedText style={[styles.fieldLabel, { color: theme.text }]}>
                Reference / note (optional)
              </ThemedText>
              <TextInput
                value={notes}
                onChangeText={setNotes}
                placeholder="e.g., GCash ref #8472 or Cash handed at dinner"
                placeholderTextColor={theme.textSecondary}
                style={[
                  styles.noteInput,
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

            <Button label="Mark as settled" pill loading={isSaving} onPress={handleConfirm} />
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
    maxHeight: '85%',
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
  fieldGroup: {
    gap: 8,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  pillsRow: {
    gap: 8,
    paddingVertical: 2,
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
  personName: {
    fontSize: 13,
    fontWeight: '700',
  },
  amountInput: {
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 13,
    fontSize: 24,
    fontWeight: '800',
  },
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  methodPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  methodText: {
    fontSize: 12,
    fontWeight: '700',
  },
  noteInput: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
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
});
