import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  LocalAiConversationRecord,
  LocalAiPlanType,
  LocalAiSavedPlanRecord,
  LocalTripRecord,
} from '@/database/local-store';
import {
  applyAiBudgetToTripOfflineFirst,
  applyGeneratedItineraryToTripOfflineFirst,
  createTripWithAiItineraryOfflineFirst,
  deleteAiConversationLocal,
  deleteAiSavedPlanLocal,
  generateAiBudgetSuggestions,
  generateAiDestinationRecommendations,
  generateAiItinerary,
  listAiConversationsLocal,
  listAiMessagesLocal,
  listAiSavedPlansLocal,
  sendAiChatMessage,
  type HydratedAiMessage,
} from '@/features/ai/ai-service';
import type {
  SanitizedProfileAiContext,
  SanitizedTripAiContext,
} from '@/features/ai/ai-utils';
import type {
  AiBudgetInput,
  AiBudgetSuggestions,
  AiDestinationInput,
  AiItineraryInput,
  AiItineraryPlan,
} from '@/features/ai/schemas';
import { tripExpensesQueryKey } from '@/features/expenses/hooks/use-expenses';
import { tripItineraryQueryKey } from '@/features/itinerary/hooks/use-itinerary';
import { tripsQueryKey } from '@/features/trips/hooks/use-trips';
import { useAuthStore } from '@/stores/auth-store';

export function aiConversationsQueryKey(userId: string | undefined) {
  return ['ai', 'conversations', userId ?? 'anonymous'] as const;
}

export function aiMessagesQueryKey(conversationId: string | null | undefined) {
  return ['ai', 'messages', conversationId ?? 'none'] as const;
}

export function aiSavedPlansQueryKey(
  userId: string | undefined,
  planType?: LocalAiPlanType
) {
  return ['ai', 'plans', userId ?? 'anonymous', planType ?? 'all'] as const;
}

export function useAiConversationsQuery() {
  const userId = useAuthStore((state) => state.user?.id);
  return useQuery<LocalAiConversationRecord[]>({
    queryKey: aiConversationsQueryKey(userId),
    queryFn: () => (userId ? listAiConversationsLocal(userId) : Promise.resolve([])),
    enabled: Boolean(userId),
    staleTime: 10_000,
    networkMode: 'always',
  });
}

export function useAiMessagesQuery(conversationId: string | null | undefined) {
  return useQuery<HydratedAiMessage[]>({
    queryKey: aiMessagesQueryKey(conversationId),
    queryFn: () => (conversationId ? listAiMessagesLocal(conversationId) : Promise.resolve([])),
    enabled: Boolean(conversationId),
    staleTime: 5_000,
    networkMode: 'always',
  });
}

export function useAiSavedPlansQuery(planType?: LocalAiPlanType) {
  const userId = useAuthStore((state) => state.user?.id);
  return useQuery<LocalAiSavedPlanRecord[]>({
    queryKey: aiSavedPlansQueryKey(userId, planType),
    queryFn: () => (userId ? listAiSavedPlansLocal(userId, planType) : Promise.resolve([])),
    enabled: Boolean(userId),
    staleTime: 10_000,
    networkMode: 'always',
  });
}

export function useSendAiChatMutation() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);

  return useMutation({
    networkMode: 'always',
    mutationFn: async (params: {
      conversationId: string | null;
      tripId: string | null;
      message: string;
      tripContext?: SanitizedTripAiContext | null;
      profileContext?: SanitizedProfileAiContext | null;
    }) => {
      if (!userId) {
        throw new Error('Sign in to chat with Taravel AI.');
      }
      return sendAiChatMessage({
        userId,
        ...params,
      });
    },
    onSuccess: ({ conversation }) => {
      void queryClient.invalidateQueries({ queryKey: aiConversationsQueryKey(userId) });
      void queryClient.invalidateQueries({ queryKey: aiMessagesQueryKey(conversation.id) });
    },
  });
}

export function useDeleteAiConversationMutation() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);

  return useMutation({
    networkMode: 'always',
    mutationFn: async (conversationId: string) => {
      if (!userId) {
        throw new Error('Sign in required.');
      }
      await deleteAiConversationLocal(userId, conversationId);
      return conversationId;
    },
    onSuccess: (deletedId) => {
      queryClient.removeQueries({ queryKey: aiMessagesQueryKey(deletedId) });
      void queryClient.invalidateQueries({ queryKey: aiConversationsQueryKey(userId) });
    },
  });
}

export function useGenerateAiItineraryMutation() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);

  return useMutation({
    networkMode: 'always',
    mutationFn: async (params: {
      tripId?: string | null;
      input: AiItineraryInput;
      tripContext?: SanitizedTripAiContext | null;
      profileContext?: SanitizedProfileAiContext | null;
    }) => {
      if (!userId) {
        throw new Error('Sign in to generate an AI itinerary.');
      }
      return generateAiItinerary({
        userId,
        ...params,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['ai', 'plans', userId] });
      void queryClient.invalidateQueries({ queryKey: ['sync'] });
    },
  });
}

export function useGenerateAiDestinationsMutation() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);

  return useMutation({
    networkMode: 'always',
    mutationFn: async (params: {
      input: AiDestinationInput;
      visitedProvinceCodes?: readonly string[];
      profileContext?: SanitizedProfileAiContext | null;
    }) => {
      if (!userId) {
        throw new Error('Sign in to get AI destination picks.');
      }
      return generateAiDestinationRecommendations({
        userId,
        ...params,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['ai', 'plans', userId] });
      void queryClient.invalidateQueries({ queryKey: ['sync'] });
    },
  });
}

export function useGenerateAiBudgetMutation() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);

  return useMutation({
    networkMode: 'always',
    mutationFn: async (params: {
      tripId?: string | null;
      input: AiBudgetInput;
      tripContext?: SanitizedTripAiContext | null;
      profileContext?: SanitizedProfileAiContext | null;
    }) => {
      if (!userId) {
        throw new Error('Sign in to use the AI Budget Coach.');
      }
      return generateAiBudgetSuggestions({
        userId,
        ...params,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['ai', 'plans', userId] });
      void queryClient.invalidateQueries({ queryKey: ['sync'] });
    },
  });
}

export function useApplyAiItineraryToTripMutation() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);

  return useMutation({
    networkMode: 'always',
    mutationFn: async (params: {
      trip: LocalTripRecord;
      plan: AiItineraryPlan;
      selectedStopKeys?: ReadonlySet<string> | null;
      mode: 'append' | 'replace_uncompleted';
    }) => {
      if (!userId) {
        throw new Error('Sign in to save itinerary stops.');
      }
      return applyGeneratedItineraryToTripOfflineFirst({
        userId,
        ...params,
      });
    },
    onSuccess: (_res, vars) => {
      void queryClient.invalidateQueries({ queryKey: tripItineraryQueryKey(vars.trip.id) });
      void queryClient.invalidateQueries({ queryKey: tripsQueryKey(userId) });
      void queryClient.invalidateQueries({ queryKey: ['sync'] });
    },
  });
}

export function useCreateTripWithAiItineraryMutation() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);

  return useMutation({
    networkMode: 'always',
    mutationFn: async (params: {
      plan: AiItineraryPlan;
      travelersCount: number;
      selectedStopKeys?: ReadonlySet<string> | null;
    }) => {
      if (!userId) {
        throw new Error('Sign in to create a trip.');
      }
      return createTripWithAiItineraryOfflineFirst({
        userId,
        ...params,
      });
    },
    onSuccess: ({ trip }) => {
      void queryClient.invalidateQueries({ queryKey: tripsQueryKey(userId) });
      void queryClient.invalidateQueries({ queryKey: tripItineraryQueryKey(trip.id) });
      void queryClient.invalidateQueries({ queryKey: ['sync'] });
    },
  });
}

export function useApplyAiBudgetToTripMutation() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);

  return useMutation({
    networkMode: 'always',
    mutationFn: async (params: {
      tripId: string;
      currency: string;
      suggestions: AiBudgetSuggestions;
    }) => {
      if (!userId) {
        throw new Error('Sign in to apply budget caps.');
      }
      return applyAiBudgetToTripOfflineFirst({
        userId,
        ...params,
      });
    },
    onSuccess: (_res, vars) => {
      void queryClient.invalidateQueries({ queryKey: tripExpensesQueryKey(vars.tripId) });
      void queryClient.invalidateQueries({ queryKey: ['sync'] });
    },
  });
}

export function useDeleteAiSavedPlanMutation() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);

  return useMutation({
    networkMode: 'always',
    mutationFn: async (planId: string) => {
      if (!userId) {
        throw new Error('Sign in required.');
      }
      await deleteAiSavedPlanLocal(userId, planId);
      return planId;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['ai', 'plans', userId] });
      void queryClient.invalidateQueries({ queryKey: ['sync'] });
    },
  });
}
