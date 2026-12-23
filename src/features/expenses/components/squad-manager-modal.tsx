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
import {
  PARTICIPANT_AVATAR_COLORS,
  PARTICIPANT_AVATAR_EMOJIS,
  pickParticipantAvatar,
} from '@/features/expenses/constants';
import type { ParticipantFormValues } from '@/features/expenses/schemas';
import { useTheme } from '@/hooks/use-theme';
import type { TripParticipant } from '@/types/database';

export interface SquadManagerModalProps {
  visible: boolean;
  participants: readonly TripParticipant[];
  accentColor: string;
  isSaving?: boolean;
  errorMessage?: string | null;
  onClose: () => void;
  onAdd: (values: ParticipantFormValues) => void;
  onRemove: (participantId: string) => void;
}

export function SquadManagerModal({
  visible,
  participants,
  accentColor,
  isSaving = false,
  errorMessage,
  onClose,
  onAdd,
  onRemove,
}: SquadManagerModalProps) {
  const theme = useTheme();
  const nextAvatar = pickParticipantAvatar(participants.length);

  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState<string>(nextAvatar.emoji);
  const [color, setColor] = useState<string>(nextAvatar.color);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleAdd = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setLocalError('Enter your travel buddy’s name.');
      return;
    }
    setLocalError(null);
    onAdd({
      display_name: trimmed,
      avatar_emoji: emoji,
      avatar_color: color,
    });
    const upcoming = pickParticipantAvatar(participants.length + 1);
    setName('');
    setEmoji(upcoming.emoji);
    setColor(upcoming.color);
  };

  const displayError = localError || errorMessage || null;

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
                Travel squad ({participants.length})
              </ThemedText>
              <ThemedText style={[styles.sheetSub, { color: theme.textSecondary }]}>
                Add companions to split bills & track group balances offline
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
            {/* Add New Companion Card */}
            <View
              style={[
                styles.addCard,
                { backgroundColor: theme.inputBackground, borderColor: theme.border },
              ]}>
              <ThemedText style={[styles.sectionLabel, { color: theme.text }]}>
                Add a travel buddy
              </ThemedText>

              <View style={styles.addRow}>
                <View style={[styles.previewBadge, { backgroundColor: color }]}>
                  <ThemedText style={styles.previewEmoji}>{emoji}</ThemedText>
                </View>
                <TextInput
                  value={name}
                  onChangeText={setName}
                  placeholder="e.g., Maya, Carlo, Bea"
                  placeholderTextColor={theme.textSecondary}
                  onSubmitEditing={handleAdd}
                  returnKeyType="done"
                  style={[
                    styles.nameInput,
                    {
                      backgroundColor: theme.surfaceCard,
                      borderColor: theme.border,
                      color: theme.text,
                    },
                  ]}
                />
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.pickerRow}>
                {PARTICIPANT_AVATAR_EMOJIS.map((item) => {
                  const active = item === emoji;
                  return (
                    <Pressable
                      key={item}
                      onPress={() => setEmoji(item)}
                      style={[
                        styles.emojiChip,
                        {
                          backgroundColor: active ? `${accentColor}22` : theme.surfaceCard,
                          borderColor: active ? accentColor : theme.border,
                        },
                      ]}>
                      <ThemedText style={styles.emojiChipText}>{item}</ThemedText>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <View style={styles.colorRow}>
                {PARTICIPANT_AVATAR_COLORS.map((swatch) => {
                  const active = swatch === color;
                  return (
                    <Pressable
                      key={swatch}
                      onPress={() => setColor(swatch)}
                      style={[
                        styles.colorDot,
                        {
                          backgroundColor: swatch,
                          borderColor: active ? theme.text : 'transparent',
                        },
                      ]}
                    />
                  );
                })}
              </View>

              <Button label="Add to squad" pill loading={isSaving} onPress={handleAdd} />
            </View>

            {displayError && (
              <View style={[styles.errorBox, { backgroundColor: theme.errorBackground }]}>
                <Ionicons name="alert-circle-outline" size={16} color={theme.error} />
                <ThemedText style={[styles.errorText, { color: theme.error }]}>
                  {displayError}
                </ThemedText>
              </View>
            )}

            {/* Existing Squad List */}
            <View style={styles.listSection}>
              <ThemedText style={[styles.sectionLabel, { color: theme.text }]}>
                Current travelers
              </ThemedText>

              {participants.map((person) => (
                <View
                  key={person.id}
                  style={[
                    styles.personCard,
                    { backgroundColor: theme.inputBackground, borderColor: theme.border },
                  ]}>
                  <View style={[styles.avatarCircle, { backgroundColor: person.avatar_color }]}>
                    <ThemedText style={styles.avatarEmoji}>{person.avatar_emoji}</ThemedText>
                  </View>
                  <View style={styles.personMeta}>
                    <ThemedText style={[styles.personName, { color: theme.text }]}>
                      {person.display_name}
                    </ThemedText>
                    <ThemedText style={[styles.personRole, { color: theme.textSecondary }]}>
                      {person.is_trip_owner ? 'Trip organizer' : 'Companion'}
                    </ThemedText>
                  </View>
                  {!person.is_trip_owner && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${person.display_name}`}
                      hitSlop={8}
                      onPress={() => onRemove(person.id)}
                      style={[styles.removeBtn, { backgroundColor: theme.errorBackground }]}>
                      <Ionicons name="trash-outline" size={15} color={theme.error} />
                    </Pressable>
                  )}
                </View>
              ))}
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
    maxHeight: '86%',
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
  addCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '800',
  },
  addRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  previewBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewEmoji: {
    fontSize: 20,
  },
  nameInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 15,
    fontWeight: '600',
  },
  pickerRow: {
    gap: 6,
    paddingVertical: 2,
  },
  emojiChip: {
    width: 36,
    height: 36,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiChipText: {
    fontSize: 16,
  },
  colorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  colorDot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2.5,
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
  listSection: {
    gap: 8,
  },
  personCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
  },
  avatarCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarEmoji: {
    fontSize: 18,
  },
  personMeta: {
    flex: 1,
    gap: 1,
  },
  personName: {
    fontSize: 14,
    fontWeight: '700',
  },
  personRole: {
    fontSize: 12,
  },
  removeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
