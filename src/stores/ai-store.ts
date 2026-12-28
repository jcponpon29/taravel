import { create } from 'zustand';

import type { AiStudioMode } from '@/features/ai/constants';

export interface AiPrefillRequest {
  destination?: string | null;
  days?: number | null;
  travelers?: number | null;
  budgetAmount?: number | null;
  currency?: string | null;
  nonce: number;
}

interface AiStoreState {
  activeMode: AiStudioMode;
  activeConversationId: string | null;
  contextTripId: string | null;
  prefill: AiPrefillRequest | null;
  rateLimitUntilMs: number | null;
  lastQuotaRemaining: number | null;
  setActiveMode: (mode: AiStudioMode) => void;
  setActiveConversationId: (id: string | null) => void;
  setContextTripId: (tripId: string | null) => void;
  openAiWithContext: (params: {
    mode: AiStudioMode;
    tripId?: string | null;
    destination?: string | null;
    days?: number | null;
    travelers?: number | null;
    budgetAmount?: number | null;
    currency?: string | null;
  }) => void;
  clearPrefill: () => void;
  setRateLimitStatus: (retryAfterSeconds: number | null, remaining?: number | null) => void;
  reset: () => void;
}

export const useAiStore = create<AiStoreState>((set) => ({
  activeMode: 'chat',
  activeConversationId: null,
  contextTripId: null,
  prefill: null,
  rateLimitUntilMs: null,
  lastQuotaRemaining: null,

  setActiveMode(activeMode) {
    set({ activeMode });
  },

  setActiveConversationId(activeConversationId) {
    set({ activeConversationId });
  },

  setContextTripId(contextTripId) {
    set({ contextTripId, prefill: null });
  },

  openAiWithContext(params) {
    set((state) => ({
      activeMode: params.mode,
      contextTripId: params.tripId !== undefined ? params.tripId : state.contextTripId,
      prefill:
        params.destination !== undefined ||
        params.days !== undefined ||
        params.travelers !== undefined ||
        params.budgetAmount !== undefined ||
        params.currency !== undefined
          ? {
              destination: params.destination ?? null,
              days: params.days ?? null,
              travelers: params.travelers ?? null,
              budgetAmount: params.budgetAmount ?? null,
              currency: params.currency ?? null,
              nonce: Date.now(),
            }
          : state.prefill,
    }));
  },

  clearPrefill() {
    set({ prefill: null });
  },

  setRateLimitStatus(retryAfterSeconds, remaining) {
    set((state) => ({
      rateLimitUntilMs:
        retryAfterSeconds && retryAfterSeconds > 0
          ? Date.now() + retryAfterSeconds * 1000
          : null,
      lastQuotaRemaining: remaining !== undefined ? remaining : state.lastQuotaRemaining,
    }));
  },

  reset() {
    set({
      activeMode: 'chat',
      activeConversationId: null,
      contextTripId: null,
      prefill: null,
      rateLimitUntilMs: null,
      lastQuotaRemaining: null,
    });
  },
}));
