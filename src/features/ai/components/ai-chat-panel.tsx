import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import type { LocalAiConversationRecord, LocalTripRecord } from '@/database/local-store';
import type { HydratedAiMessage } from '@/features/ai/ai-service';
import type {
  SanitizedProfileAiContext,
  SanitizedTripAiContext,
} from '@/features/ai/ai-utils';
import { AI_CHAT_STARTERS } from '@/features/ai/constants';
import {
  useAiConversationsQuery,
  useAiMessagesQuery,
  useDeleteAiConversationMutation,
  useSendAiChatMutation,
} from '@/features/ai/hooks/use-ai-assistant';
import type { AiSuggestedAction } from '@/features/ai/schemas';
import { useTheme } from '@/hooks/use-theme';
import { useAiStore } from '@/stores/ai-store';
import { useAuthStore } from '@/stores/auth-store';

interface AiChatPanelProps {
  activeTrip: LocalTripRecord | null;
  tripContext: SanitizedTripAiContext | null;
  profileContext: SanitizedProfileAiContext;
  onTriggerSuggestedAction: (action: AiSuggestedAction) => void;
}

export function AiChatPanel({
  activeTrip,
  tripContext,
  profileContext,
  onTriggerSuggestedAction,
}: AiChatPanelProps) {
  const theme = useTheme();
  const isOnline = useAuthStore((state) => state.isOnline);
  const activeConversationId = useAiStore((state) => state.activeConversationId);
  const setActiveConversationId = useAiStore((state) => state.setActiveConversationId);

  const conversationsQuery = useAiConversationsQuery();
  const messagesQuery = useAiMessagesQuery(activeConversationId);
  const sendMutation = useSendAiChatMutation();
  const deleteConversationMutation = useDeleteAiConversationMutation();

  const [draft, setDraft] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const conversations = useMemo(
    () => conversationsQuery.data ?? [],
    [conversationsQuery.data]
  );
  const messages = useMemo(() => messagesQuery.data ?? [], [messagesQuery.data]);

  const contextualStarters = useMemo(() => {
    if (!activeTrip) {
      return AI_CHAT_STARTERS;
    }
    return [
      {
        emoji: '🗺️',
        label: `Best hidden spots in ${activeTrip.destination}`,
        prompt: `What are the top hidden gems, local eats, and must-see spots in ${activeTrip.destination} for my upcoming trip?`,
      },
      {
        emoji: '🚐',
        label: `Getting around ${activeTrip.destination}`,
        prompt: `What is the easiest and most affordable way to get around ${activeTrip.destination} for ${activeTrip.travelers_count} traveler(s)?`,
      },
      {
        emoji: '💰',
        label: 'Review my trip budget',
        prompt: `Based on my ${activeTrip.destination} trip details, how can I optimize my budget and avoid tourist traps?`,
      },
      {
        emoji: '🌤️',
        label: 'Weather & packing tips',
        prompt: `What weather should I expect in ${activeTrip.destination} around ${activeTrip.start_date}, and what should I pack?`,
      },
    ];
  }, [activeTrip]);

  const handleSend = async (overrideMessage?: string) => {
    const text = (overrideMessage ?? draft).trim();
    if (!text || sendMutation.isPending) {
      return;
    }

    setErrorBanner(null);
    setStatusNotice(null);
    if (!overrideMessage) {
      setDraft('');
    }

    try {
      const response = await sendMutation.mutateAsync({
        conversationId: activeConversationId,
        tripId: activeTrip?.id ?? null,
        message: text,
        tripContext,
        profileContext,
      });

      if (response.conversation.id !== activeConversationId) {
        setActiveConversationId(response.conversation.id);
      }
      if (response.result.notice) {
        setStatusNotice(response.result.notice);
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Unable to send message right now. Please try again.'
      );
      if (!overrideMessage) {
        setDraft(text);
      }
    }
  };

  const handleNewChat = () => {
    setActiveConversationId(null);
    setShowHistory(false);
    setErrorBanner(null);
    setStatusNotice(null);
  };

  const handleDeleteConversation = (conv: LocalAiConversationRecord) => {
    Alert.alert('Delete chat?', `Remove "${conv.title}" from local offline history?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void deleteConversationMutation.mutateAsync(conv.id).then(() => {
            if (activeConversationId === conv.id) {
              setActiveConversationId(null);
            }
          });
        },
      },
    ]);
  };

  const renderMessageBubble = (msg: HydratedAiMessage) => {
    const isUser = msg.role === 'user';
    return (
      <View
        key={msg.id}
        style={[styles.bubbleRow, isUser ? styles.bubbleRowUser : styles.bubbleRowAssistant]}>
        {!isUser && (
          <View style={[styles.aiAvatarSmall, { backgroundColor: `${theme.primary}18` }]}>
            <Ionicons name="sparkles" size={14} color={theme.primary} />
          </View>
        )}

        <View style={[styles.bubbleCol, isUser && styles.bubbleColUser]}>
          <View
            style={[
              styles.bubbleCard,
              isUser
                ? {
                    backgroundColor: theme.primary,
                    borderColor: theme.primary,
                    borderBottomRightRadius: 6,
                  }
                : {
                    backgroundColor: theme.surfaceCard,
                    borderColor: theme.border,
                    borderBottomLeftRadius: 6,
                  },
            ]}>
            <ThemedText
              selectable
              style={[
                styles.bubbleText,
                { color: isUser ? '#FFFFFF' : theme.text },
              ]}>
              {msg.content}
            </ThemedText>

            {!isUser && msg.model && (
              <View style={styles.metaBadgeRow}>
                <Ionicons
                  name={msg.model.includes('offline') ? 'cloud-offline-outline' : 'sparkles-outline'}
                  size={11}
                  color={theme.textSecondary}
                />
                <ThemedText style={[styles.metaBadgeText, { color: theme.textSecondary }]}>
                  {msg.model.includes('offline')
                    ? 'Offline Guide'
                    : msg.cached
                      ? 'Gemini · Cached'
                      : 'Gemini AI'}
                </ThemedText>
              </View>
            )}
          </View>

          {!isUser && msg.suggestedAction && (
            <Pressable
              accessibilityRole="button"
              onPress={() => onTriggerSuggestedAction(msg.suggestedAction!)}
              style={({ pressed }) => [
                styles.actionSuggestionBtn,
                {
                  backgroundColor: `${theme.primary}14`,
                  borderColor: `${theme.primary}38`,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}>
              <Ionicons name="flash-outline" size={14} color={theme.primary} />
              <ThemedText
                numberOfLines={1}
                style={[styles.actionSuggestionText, { color: theme.primary }]}>
                {msg.suggestedAction.label}
              </ThemedText>
              <Ionicons name="arrow-forward" size={13} color={theme.primary} />
            </Pressable>
          )}

          {!isUser && msg.quickReplies.length > 0 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.quickReplyRow}>
              {msg.quickReplies.map((reply) => (
                <Pressable
                  key={reply}
                  accessibilityRole="button"
                  disabled={sendMutation.isPending}
                  onPress={() => void handleSend(reply)}
                  style={({ pressed }) => [
                    styles.quickReplyChip,
                    {
                      backgroundColor: theme.inputBackground,
                      borderColor: theme.border,
                      opacity: pressed ? 0.8 : 1,
                    },
                  ]}>
                  <ThemedText style={[styles.quickReplyText, { color: theme.text }]}>
                    {reply}
                  </ThemedText>
                </Pressable>
              ))}
            </ScrollView>
          )}
        </View>
      </View>
    );
  };

  return (
    <View style={styles.container}>
      {/* Chat Session Toolbar */}
      <View style={styles.toolbarRow}>
        <Pressable
          accessibilityRole="button"
          onPress={() => setShowHistory((prev) => !prev)}
          style={({ pressed }) => [
            styles.toolbarPill,
            {
              backgroundColor: theme.surfaceCard,
              borderColor: showHistory ? theme.primary : theme.border,
              opacity: pressed ? 0.85 : 1,
            },
          ]}>
          <Ionicons name="chatbubbles-outline" size={14} color={theme.primary} />
          <ThemedText numberOfLines={1} style={[styles.toolbarPillText, { color: theme.text }]}>
            Saved chats ({conversations.length})
          </ThemedText>
          <Ionicons
            name={showHistory ? 'chevron-up' : 'chevron-down'}
            size={14}
            color={theme.textSecondary}
          />
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={handleNewChat}
          style={({ pressed }) => [
            styles.newChatPill,
            { backgroundColor: `${theme.primary}16`, opacity: pressed ? 0.85 : 1 },
          ]}>
          <Ionicons name="add" size={15} color={theme.primary} />
          <ThemedText style={[styles.newChatText, { color: theme.primary }]}>New chat</ThemedText>
        </Pressable>
      </View>

      {/* Collapsible Saved Conversations Drawer (readable offline from SQLite v5) */}
      {showHistory && (
        <View
          style={[
            styles.historyCard,
            { backgroundColor: theme.surfaceCard, borderColor: theme.border },
          ]}>
          {conversations.length === 0 ? (
            <ThemedText style={[styles.historyEmpty, { color: theme.textSecondary }]}>
              No saved chats yet. Your conversations stay cached offline automatically.
            </ThemedText>
          ) : (
            conversations.slice(0, 8).map((conv) => {
              const selected = conv.id === activeConversationId;
              return (
                <View
                  key={conv.id}
                  style={[
                    styles.historyItemRow,
                    {
                      backgroundColor: selected ? `${theme.primary}12` : 'transparent',
                      borderColor: theme.border,
                    },
                  ]}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setActiveConversationId(conv.id);
                      setShowHistory(false);
                    }}
                    style={styles.historyItemMain}>
                    <Ionicons
                      name="chatbubble-ellipses-outline"
                      size={14}
                      color={selected ? theme.primary : theme.textSecondary}
                    />
                    <ThemedText
                      numberOfLines={1}
                      style={[
                        styles.historyItemTitle,
                        { color: selected ? theme.primary : theme.text },
                      ]}>
                      {conv.title}
                    </ThemedText>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Delete conversation"
                    hitSlop={8}
                    onPress={() => handleDeleteConversation(conv)}>
                    <Ionicons name="trash-outline" size={15} color={theme.textSecondary} />
                  </Pressable>
                </View>
              );
            })
          )}
        </View>
      )}

      {/* Empty Welcome State with Mayi Starter Prompts */}
      {messages.length === 0 ? (
        <View
          style={[
            styles.welcomeCard,
            { backgroundColor: theme.surfaceCard, borderColor: theme.border },
          ]}>
          <View style={styles.welcomeHeader}>
            <View style={[styles.welcomeIcon, { backgroundColor: `${theme.primary}18` }]}>
              <Ionicons name="sparkles" size={22} color={theme.primary} />
            </View>
            <View style={styles.welcomeTextCol}>
              <ThemedText style={[styles.welcomeTitle, { color: theme.text }]}>
                Hey, I’m your Taravel AI Buddy
              </ThemedText>
              <ThemedText style={[styles.welcomeSubtitle, { color: theme.textSecondary }]}>
                {activeTrip
                  ? `I have your ${activeTrip.destination} trip dates & progress loaded. Ask anything!`
                  : 'Ask me about Philippine islands, local food, ferry routes, or smart budgets.'}
              </ThemedText>
            </View>
          </View>

          <View style={styles.startersList}>
            {contextualStarters.map((starter) => (
              <Pressable
                key={starter.label}
                accessibilityRole="button"
                disabled={sendMutation.isPending}
                onPress={() => void handleSend(starter.prompt)}
                style={({ pressed }) => [
                  styles.starterChip,
                  {
                    backgroundColor: theme.inputBackground,
                    borderColor: theme.border,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}>
                <ThemedText style={styles.starterEmoji}>{starter.emoji}</ThemedText>
                <ThemedText numberOfLines={2} style={[styles.starterLabel, { color: theme.text }]}>
                  {starter.label}
                </ThemedText>
                <Ionicons name="arrow-up-circle" size={18} color={theme.primary} />
              </Pressable>
            ))}
          </View>
        </View>
      ) : (
        <View style={styles.messagesList}>
          {messages.map(renderMessageBubble)}
          {sendMutation.isPending && (
            <View style={[styles.bubbleRow, styles.bubbleRowAssistant]}>
              <View style={[styles.aiAvatarSmall, { backgroundColor: `${theme.primary}18` }]}>
                <Ionicons name="sparkles" size={14} color={theme.primary} />
              </View>
              <View
                style={[
                  styles.typingBubble,
                  { backgroundColor: theme.surfaceCard, borderColor: theme.border },
                ]}>
                <ActivityIndicator size="small" color={theme.primary} />
                <ThemedText style={[styles.typingText, { color: theme.textSecondary }]}>
                  Thinking through routes & local tips...
                </ThemedText>
              </View>
            </View>
          )}
        </View>
      )}

      {statusNotice && (
        <View
          style={[
            styles.noticeBanner,
            { backgroundColor: theme.warningBackground, borderColor: `${theme.warning}55` },
          ]}>
          <Ionicons name="information-circle-outline" size={15} color={theme.warning} />
          <ThemedText style={[styles.noticeText, { color: theme.warning }]}>
            {statusNotice}
          </ThemedText>
        </View>
      )}

      {errorBanner && (
        <View
          style={[
            styles.noticeBanner,
            { backgroundColor: theme.errorBackground, borderColor: `${theme.error}55` },
          ]}>
          <Ionicons name="alert-circle-outline" size={15} color={theme.error} />
          <ThemedText style={[styles.noticeText, { color: theme.error }]}>
            {errorBanner}
          </ThemedText>
        </View>
      )}

      {/* Composer Box */}
      <View
        style={[
          styles.composerCard,
          { backgroundColor: theme.surfaceCard, borderColor: theme.border },
        ]}>
        <TextInput
          accessibilityLabel="Ask Taravel AI a travel question"
          placeholder={
            isOnline
              ? activeTrip
                ? `Ask about ${activeTrip.destination}...`
                : 'Ask about destinations, routes, food, or budgets...'
              : 'Offline — browse history or ask for offline planner tips...'
          }
          placeholderTextColor={theme.textSecondary}
          value={draft}
          onChangeText={setDraft}
          multiline
          maxLength={1500}
          style={[styles.composerInput, { color: theme.text }]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Send message"
          disabled={!draft.trim() || sendMutation.isPending}
          onPress={() => void handleSend()}
          style={({ pressed }) => [
            styles.sendBtn,
            {
              backgroundColor:
                draft.trim() && !sendMutation.isPending ? theme.primary : theme.pillMuted,
              opacity: pressed ? 0.85 : 1,
            },
          ]}>
          {sendMutation.isPending ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Ionicons
              name="arrow-up"
              size={18}
              color={draft.trim() ? '#FFFFFF' : theme.textSecondary}
            />
          )}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.three,
  },
  toolbarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  toolbarPill: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 1,
  },
  toolbarPillText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
  },
  newChatPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 999,
    flexShrink: 0,
  },
  newChatText: {
    fontSize: 13,
    fontWeight: '800',
  },
  historyCard: {
    borderWidth: 1,
    borderRadius: 18,
    padding: 10,
    gap: 6,
  },
  historyEmpty: {
    fontSize: 13,
    padding: 8,
  },
  historyItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 12,
  },
  historyItemMain: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  historyItemTitle: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
  },
  welcomeCard: {
    borderWidth: 1,
    borderRadius: 22,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  welcomeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  welcomeIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  welcomeTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  welcomeTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
  welcomeSubtitle: {
    fontSize: 13,
    lineHeight: 18,
  },
  startersList: {
    gap: 8,
  },
  starterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: 1,
  },
  starterEmoji: {
    fontSize: 16,
  },
  starterLabel: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
  },
  messagesList: {
    gap: 14,
  },
  bubbleRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  bubbleRowUser: {
    justifyContent: 'flex-end',
  },
  bubbleRowAssistant: {
    justifyContent: 'flex-start',
  },
  aiAvatarSmall: {
    width: 28,
    height: 28,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    marginBottom: 4,
  },
  bubbleCol: {
    flex: 1,
    maxWidth: '88%',
    gap: 6,
  },
  bubbleColUser: {
    alignItems: 'flex-end',
  },
  bubbleCard: {
    borderWidth: 1,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: 8,
  },
  bubbleText: {
    fontSize: 14,
    lineHeight: 21,
  },
  metaBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metaBadgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  actionSuggestionBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: '100%',
  },
  actionSuggestionText: {
    fontSize: 12,
    fontWeight: '800',
    flexShrink: 1,
  },
  quickReplyRow: {
    gap: 6,
    paddingVertical: 2,
  },
  quickReplyChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  quickReplyText: {
    fontSize: 12,
    fontWeight: '600',
  },
  typingBubble: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 18,
    borderWidth: 1,
  },
  typingText: {
    fontSize: 13,
    fontWeight: '600',
  },
  noticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
  },
  noticeText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '600',
  },
  composerCard: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 10,
    borderWidth: 1,
    borderRadius: 20,
    paddingLeft: 14,
    paddingRight: 8,
    paddingVertical: 8,
  },
  composerInput: {
    flex: 1,
    fontSize: 14,
    maxHeight: 110,
    minHeight: 36,
    paddingTop: 6,
    paddingBottom: 6,
  },
  sendBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
});
