import type { Session, User } from '@supabase/supabase-js';
import { create } from 'zustand';

import {
  normalizeTravelStyles,
  onboardingDraftSchema,
  type OnboardingDraft,
} from '@/features/auth/passport-utils';
import { secureStorage } from '@/services/secure-storage';
import { supabase } from '@/services/supabase';

const ONBOARDING_STORAGE_KEY = 'taravel.onboarding_completed';
const ONBOARDING_DRAFT_STORAGE_KEY = 'taravel.onboarding_draft';
const HYDRATION_TIMEOUT_MS = 3000;

export type PostOnboardingTarget = 'login' | 'register';

interface AuthState {
  session: Session | null;
  user: User | null;
  hasCompletedOnboarding: boolean;
  onboardingDraft: OnboardingDraft | null;
  postOnboardingTarget: PostOnboardingTarget | null;
  isHydrated: boolean;
  isOnline: boolean;
  isPasswordRecovery: boolean;
  hydrate: () => Promise<void>;
  setSession: (session: Session | null) => void;
  setPasswordRecovery: (active: boolean) => void;
  saveOnboardingDraft: (draft: OnboardingDraft) => Promise<void>;
  clearOnboardingDraft: () => Promise<void>;
  completeOnboarding: (target?: PostOnboardingTarget) => Promise<void>;
  clearPostOnboardingTarget: () => void;
  resetOnboarding: () => Promise<void>;
  setIsOnline: (isOnline: boolean) => void;
}

function parseOnboardingDraft(raw: string | null): OnboardingDraft | null {
  if (!raw) {
    return null;
  }
  try {
    const rawJson = JSON.parse(raw) as Record<string, unknown>;
    // Backward-compatible migration for drafts saved before multi-select travelStyles
    const normalizedCandidate = {
      ...rawJson,
      travelStyles: normalizeTravelStyles(rawJson.travelStyles ?? rawJson.travelStyle),
    };
    const parsed = onboardingDraftSchema.safeParse(normalizedCandidate);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function withTimeout<T>(promise: Promise<T>, fallback: T, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve) => {
    const timer = setTimeout(() => resolve(fallback), timeoutMs);
    promise
      .then((result) => {
        clearTimeout(timer);
        resolve(result);
      })
      .catch(() => {
        clearTimeout(timer);
        resolve(fallback);
      });
  });
}

export const useAuthStore = create<AuthState>((set, get) => ({
  session: null,
  user: null,
  hasCompletedOnboarding: false,
  onboardingDraft: null,
  postOnboardingTarget: null,
  isHydrated: false,
  isOnline: true,
  isPasswordRecovery: false,

  async hydrate() {
    if (get().isHydrated) {
      return;
    }

    // Read local session, onboarding status, and passport draft without blocking on network calls
    // so users opening the app offline (e.g., during flights) never hang on the splash screen.
    const [sessionResult, onboardingValue, draftRaw] = await Promise.all([
      withTimeout(
        supabase.auth.getSession().then(({ data }) => data.session),
        null,
        HYDRATION_TIMEOUT_MS
      ),
      withTimeout(secureStorage.getItem(ONBOARDING_STORAGE_KEY), null, HYDRATION_TIMEOUT_MS),
      withTimeout(
        secureStorage.getItem(ONBOARDING_DRAFT_STORAGE_KEY),
        null,
        HYDRATION_TIMEOUT_MS
      ),
    ]);

    set({
      session: sessionResult,
      user: sessionResult?.user ?? null,
      hasCompletedOnboarding: onboardingValue === 'true' || Boolean(sessionResult),
      onboardingDraft: parseOnboardingDraft(draftRaw),
      isHydrated: true,
    });
  },

  setSession(session) {
    set((state) => ({
      session,
      user: session?.user ?? null,
      hasCompletedOnboarding: state.hasCompletedOnboarding || Boolean(session),
      postOnboardingTarget: session ? null : state.postOnboardingTarget,
    }));
  },

  setPasswordRecovery(active) {
    set({ isPasswordRecovery: active });
  },

  async saveOnboardingDraft(draft) {
    const parsed = onboardingDraftSchema.safeParse(draft);
    if (!parsed.success) {
      return;
    }
    set({ onboardingDraft: parsed.data });
    await secureStorage.setItem(ONBOARDING_DRAFT_STORAGE_KEY, JSON.stringify(parsed.data));
  },

  async clearOnboardingDraft() {
    set({ onboardingDraft: null });
    await secureStorage.removeItem(ONBOARDING_DRAFT_STORAGE_KEY);
  },

  async completeOnboarding(target = 'login') {
    set({
      hasCompletedOnboarding: true,
      postOnboardingTarget: target,
    });
    await secureStorage.setItem(ONBOARDING_STORAGE_KEY, 'true');
  },

  clearPostOnboardingTarget() {
    set({ postOnboardingTarget: null });
  },

  async resetOnboarding() {
    set({
      hasCompletedOnboarding: false,
      postOnboardingTarget: null,
    });
    await secureStorage.removeItem(ONBOARDING_STORAGE_KEY);
  },

  setIsOnline(isOnline) {
    set({ isOnline });
  },
}));
