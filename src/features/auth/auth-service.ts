import type { AuthError, Session, User } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

import { fetchProfile, upsertProfile } from '@/features/profile/profile-service';
import { supabase } from '@/services/supabase';

import { buildOnboardingProfilePatch, parseAuthCallbackUrl } from './oauth-callback';
import type { OnboardingDraft } from './passport-utils';
import type { LoginFormValues, RegisterFormValues } from './schemas';

WebBrowser.maybeCompleteAuthSession();

export interface SignUpResult {
  user: User | null;
  session: Session | null;
  needsEmailConfirmation: boolean;
}

export type GoogleSignInResult =
  | { status: 'success'; session: Session }
  | { status: 'redirected' }
  | { status: 'cancelled' };

export type AuthCallbackResult =
  | { status: 'success'; session: Session | null }
  | { status: 'cancelled' }
  | { status: 'error'; message: string }
  | { status: 'ignored' };

const inFlightCodeExchanges = new Map<string, Promise<AuthCallbackResult>>();
const completedCodes = new Set<string>();
const inFlightDraftSyncs = new Map<string, Promise<boolean>>();

export function formatAuthError(error: unknown): string {
  if (error instanceof Error) {
    const message = error.message.toLowerCase();

    if (message.includes('network request failed') || message.includes('failed to fetch')) {
      return 'Unable to connect. Check your internet connection and try again.';
    }
    if (message.includes('invalid login credentials')) {
      return 'Incorrect email or password. Please try again.';
    }
    if (message.includes('email not confirmed')) {
      return 'Please verify your email address before signing in.';
    }
    if (message.includes('user already registered')) {
      return 'An account with this email already exists. Try signing in instead.';
    }
    if (message.includes('rate limit') || message.includes('too many requests')) {
      return 'Too many attempts. Please wait a moment before trying again.';
    }
    if (message.includes('weak password') || message.includes('password should be')) {
      return 'Please choose a stronger password with at least 8 characters, upper & lowercase letters, a number, and a symbol.';
    }
    if (message.includes('provider is not enabled') || message.includes('unsupported provider')) {
      return 'Google sign-in is not enabled yet. Enable Google under Supabase Auth Providers.';
    }
    if (message.includes('redirect_uri_mismatch') || message.includes('invalid redirect')) {
      return 'Google sign-in redirect URL is not configured yet. Add your app redirect URL in Supabase Auth settings.';
    }
    if (message.includes('access_denied')) {
      return 'Google sign-in was cancelled.';
    }

    return error.message;
  }

  return 'Something went wrong. Please try again.';
}

function throwMappedAuthError(error: AuthError): never {
  throw new Error(formatAuthError(error));
}

export function getAuthRedirectUrl(): string {
  return Linking.createURL('auth-callback');
}

export async function signInWithEmail(values: LoginFormValues): Promise<Session> {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: values.email.trim().toLowerCase(),
    password: values.password,
  });

  if (error) {
    throwMappedAuthError(error);
  }

  if (!data.session) {
    throw new Error('Unable to start a session. Please try again.');
  }

  return data.session;
}

export async function signUpWithEmail(
  values: RegisterFormValues,
  onboardingDraft?: OnboardingDraft | null
): Promise<SignUpResult> {
  const metadata: Record<string, string | boolean | string[]> = {
    full_name: values.fullName.trim(),
    onboarding_completed: true,
  };

  if (onboardingDraft) {
    const cleanUsername = onboardingDraft.username.trim().toLowerCase();
    const cleanHomeBase = onboardingDraft.homeBase.trim();

    if (cleanUsername) {
      metadata.username = cleanUsername;
    }
    if (cleanHomeBase) {
      metadata.home_base = cleanHomeBase;
    }
    if (onboardingDraft.travelStyles.length > 0) {
      metadata.travel_styles = onboardingDraft.travelStyles;
      metadata.travel_style = onboardingDraft.travelStyles[0];
    }
    if (onboardingDraft.preferredCurrency) {
      metadata.preferred_currency = onboardingDraft.preferredCurrency;
    }
  }

  const { data, error } = await supabase.auth.signUp({
    email: values.email.trim().toLowerCase(),
    password: values.password,
    options: {
      emailRedirectTo: getAuthRedirectUrl(),
      data: metadata,
    },
  });

  if (error) {
    throwMappedAuthError(error);
  }

  return {
    user: data.user,
    session: data.session,
    needsEmailConfirmation: Boolean(data.user && !data.session),
  };
}

export async function requestPasswordReset(email: string): Promise<void> {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
    redirectTo: getAuthRedirectUrl(),
  });

  if (error) {
    throwMappedAuthError(error);
  }
}

export async function updatePassword(newPassword: string): Promise<void> {
  const { error } = await supabase.auth.updateUser({
    password: newPassword,
  });

  if (error) {
    throwMappedAuthError(error);
  }
}

export async function signOut(): Promise<void> {
  const { error } = await supabase.auth.signOut();
  if (error) {
    throwMappedAuthError(error);
  }
}

async function exchangeCodeSingleFlight(
  code: string,
  flowId?: string
): Promise<AuthCallbackResult> {
  if (completedCodes.has(code)) {
    const { data } = await supabase.auth.getSession();
    return { status: 'success', session: data.session };
  }

  const existingPromise = inFlightCodeExchanges.get(code);
  if (existingPromise) {
    return existingPromise;
  }

  const exchangePromise = (async (): Promise<AuthCallbackResult> => {
    const { data, error } = await supabase.auth.exchangeCodeForSession(
      code,
      flowId ? { flowId } : undefined
    );
    if (!error) {
      completedCodes.add(code);
      setTimeout(() => {
        completedCodes.delete(code);
      }, 60_000);
      return { status: 'success', session: data.session };
    }

    // On web (or when a parallel listener already exchanged the PKCE code),
    // verify whether a valid session is already active before reporting an error.
    const { data: existingSessionData } = await supabase.auth.getSession();
    if (existingSessionData.session) {
      completedCodes.add(code);
      return { status: 'success', session: existingSessionData.session };
    }

    return { status: 'error', message: formatAuthError(error) };
  })().finally(() => {
    inFlightCodeExchanges.delete(code);
  });

  inFlightCodeExchanges.set(code, exchangePromise);
  return exchangePromise;
}

export async function completeAuthCallbackFromUrl(url: string): Promise<AuthCallbackResult> {
  const parsed = parseAuthCallbackUrl(url);

  if (parsed.type === 'none') {
    return { status: 'ignored' };
  }

  if (parsed.type === 'error') {
    if (parsed.errorCode.toLowerCase() === 'access_denied') {
      return { status: 'cancelled' };
    }
    return { status: 'error', message: formatAuthError(new Error(parsed.message)) };
  }

  if (parsed.type === 'code') {
    return exchangeCodeSingleFlight(parsed.code, parsed.flowId);
  }

  const { data, error } = await supabase.auth.setSession({
    access_token: parsed.accessToken,
    refresh_token: parsed.refreshToken,
  });

  if (error) {
    return { status: 'error', message: formatAuthError(error) };
  }

  return { status: 'success', session: data.session };
}

export async function signInWithGoogle(): Promise<GoogleSignInResult> {
  const redirectTo = getAuthRedirectUrl();

  if (Platform.OS === 'web') {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
        queryParams: {
          prompt: 'select_account',
        },
      },
    });

    if (error) {
      throwMappedAuthError(error);
    }

    return { status: 'redirected' };
  }

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo,
      skipBrowserRedirect: true,
      queryParams: {
        prompt: 'select_account',
      },
    },
  });

  if (error) {
    throwMappedAuthError(error);
  }

  if (!data?.url) {
    throw new Error('Unable to start Google sign-in. Please try again.');
  }

  const browserResult = await WebBrowser.openAuthSessionAsync(data.url, redirectTo, {
    showInRecents: true,
  });

  if (browserResult.type === 'success') {
    const callbackResult = await completeAuthCallbackFromUrl(browserResult.url);

    if (callbackResult.status === 'cancelled') {
      return { status: 'cancelled' };
    }

    if (callbackResult.status === 'error') {
      throw new Error(callbackResult.message);
    }

    const session =
      callbackResult.status === 'success'
        ? (callbackResult.session ?? (await supabase.auth.getSession()).data.session)
        : (await supabase.auth.getSession()).data.session;

    if (!session) {
      throw new Error('Google sign-in completed, but no active session was returned. Please try again.');
    }

    return { status: 'success', session };
  }

  if (browserResult.type === 'locked') {
    throw new Error('Another sign-in window is already open. Close it and try again.');
  }

  // Some Android browsers dismiss the custom tab while handing the redirect to Linking.
  const { data: fallbackSessionData } = await supabase.auth.getSession();
  if (fallbackSessionData.session) {
    return { status: 'success', session: fallbackSessionData.session };
  }

  return { status: 'cancelled' };
}

export async function syncOnboardingDraftToProfile(
  userId: string,
  draft: OnboardingDraft | null
): Promise<boolean> {
  if (!draft) {
    return false;
  }

  const existingSync = inFlightDraftSyncs.get(userId);
  if (existingSync) {
    return existingSync;
  }

  const syncPromise = (async (): Promise<boolean> => {
    try {
      const existingProfile = await fetchProfile(userId);
      const patch = buildOnboardingProfilePatch(existingProfile, draft);

      if (!patch) {
        return true;
      }

      try {
        await upsertProfile(userId, patch);
        return true;
      } catch (error) {
        // If only the chosen handle collided with another traveler, save the rest of the passport
        if (patch.username && error instanceof Error && error.message.includes('username')) {
          const { username: _omittedUsername, ...patchWithoutUsername } = patch;
          if (Object.keys(patchWithoutUsername).length > 0) {
            await upsertProfile(userId, patchWithoutUsername);
          }
          return true;
        }
        return false;
      }
    } catch {
      return false;
    }
  })().finally(() => {
    inFlightDraftSyncs.delete(userId);
  });

  inFlightDraftSyncs.set(userId, syncPromise);
  return syncPromise;
}

export async function handleAuthDeepLink(url: string): Promise<boolean> {
  const result = await completeAuthCallbackFromUrl(url);
  return result.status === 'success';
}
