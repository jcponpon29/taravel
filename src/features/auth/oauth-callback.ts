import type { OnboardingDraft } from './passport-utils';
import type { Profile, ProfileUpdate } from '@/types/database';

export type ParsedAuthCallback =
  | { type: 'code'; code: string; flowId?: string }
  | { type: 'tokens'; accessToken: string; refreshToken: string }
  | { type: 'error'; errorCode: string; message: string }
  | { type: 'none' };

function readParamsFromFragment(hash: string): URLSearchParams {
  const trimmed = hash.startsWith('#') ? hash.slice(1) : hash;
  return new URLSearchParams(trimmed);
}

function normalizeOAuthErrorMessage(errorCode: string, description: string | null): string {
  const cleanDescription = description?.replace(/\+/g, ' ').trim();
  if (cleanDescription) {
    return cleanDescription;
  }

  const normalizedCode = errorCode.toLowerCase();
  if (normalizedCode === 'access_denied') {
    return 'Google sign-in was cancelled.';
  }
  if (normalizedCode === 'server_error') {
    return 'Google sign-in is temporarily unavailable. Please try again.';
  }

  return 'Unable to complete sign-in. Please try again.';
}

export function parseAuthCallbackUrl(rawUrl: string): ParsedAuthCallback {
  if (!rawUrl || !rawUrl.trim()) {
    return { type: 'none' };
  }

  try {
    const parsedUrl = new URL(rawUrl);
    const queryParams = parsedUrl.searchParams;
    const hashParams = readParamsFromFragment(parsedUrl.hash);

    const errorCode = queryParams.get('error') ?? hashParams.get('error');
    const errorDescription =
      queryParams.get('error_description') ?? hashParams.get('error_description');

    if (errorCode) {
      return {
        type: 'error',
        errorCode,
        message: normalizeOAuthErrorMessage(errorCode, errorDescription),
      };
    }

    const code = queryParams.get('code') ?? hashParams.get('code');
    if (code) {
      const flowId =
        queryParams.get('sb_flow_id')?.trim() || hashParams.get('sb_flow_id')?.trim() || undefined;
      return flowId ? { type: 'code', code, flowId } : { type: 'code', code };
    }

    const accessToken = hashParams.get('access_token') ?? queryParams.get('access_token');
    const refreshToken = hashParams.get('refresh_token') ?? queryParams.get('refresh_token');

    if (accessToken && refreshToken) {
      return {
        type: 'tokens',
        accessToken,
        refreshToken,
      };
    }

    return { type: 'none' };
  } catch {
    return { type: 'none' };
  }
}

export function isAuthCallbackUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl) {
    return false;
  }
  const parsed = parseAuthCallbackUrl(rawUrl);
  return parsed.type !== 'none';
}

/**
 * Computes a non-destructive profile patch from the local onboarding passport draft.
 * Only backfills fields that are currently empty/default on the user's Supabase profile
 * so returning Google/OAuth users never lose previously saved profile settings.
 */
export function buildOnboardingProfilePatch(
  existingProfile: Profile | null,
  draft: OnboardingDraft | null
): ProfileUpdate | null {
  if (!draft) {
    return null;
  }

  const patch: ProfileUpdate = {};

  const cleanFullName = draft.fullName.trim();
  if (cleanFullName && !existingProfile?.full_name) {
    patch.full_name = cleanFullName;
  }

  const cleanUsername = draft.username.trim().toLowerCase();
  if (cleanUsername && !existingProfile?.username) {
    patch.username = cleanUsername;
  }

  const cleanHomeBase = draft.homeBase.trim();
  if (cleanHomeBase && !existingProfile?.home_base) {
    patch.home_base = cleanHomeBase;
  }

  const existingStylesCount = existingProfile?.travel_styles?.length ?? 0;
  if (
    draft.travelStyles.length > 0 &&
    existingStylesCount === 0 &&
    !existingProfile?.travel_style
  ) {
    patch.travel_styles = [...draft.travelStyles];
    patch.travel_style = draft.travelStyles[0];
  }

  if (
    draft.preferredCurrency &&
    (!existingProfile?.preferred_currency ||
      (existingProfile.preferred_currency === 'USD' &&
        !existingProfile.onboarding_completed &&
        draft.preferredCurrency !== 'USD'))
  ) {
    patch.preferred_currency = draft.preferredCurrency;
  }

  if (!existingProfile?.onboarding_completed) {
    patch.onboarding_completed = true;
  }

  return Object.keys(patch).length > 0 ? patch : null;
}
