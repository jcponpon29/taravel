import { useMutation } from '@tanstack/react-query';

import {
  requestPasswordReset,
  signInWithEmail,
  signInWithGoogle,
  signOut,
  signUpWithEmail,
  syncOnboardingDraftToProfile,
  updatePassword,
} from '@/features/auth/auth-service';
import type { LoginFormValues, RegisterFormValues } from '@/features/auth/schemas';
import { profileQueryKey } from '@/features/profile/hooks/use-profile';
import { queryClient } from '@/services/query-client';
import { useAuthStore } from '@/stores/auth-store';

function assertOnline(actionLabel: string): void {
  if (!useAuthStore.getState().isOnline) {
    throw new Error(`You are offline. Reconnect to the internet to ${actionLabel}.`);
  }
}

export function useSignInMutation() {
  return useMutation({
    networkMode: 'always',
    mutationFn: async (values: LoginFormValues) => {
      assertOnline('sign in');
      return signInWithEmail(values);
    },
  });
}

export function useGoogleSignInMutation() {
  return useMutation({
    networkMode: 'always',
    mutationFn: async () => {
      assertOnline('sign in with Google');
      const result = await signInWithGoogle();

      if (result.status === 'success') {
        const { onboardingDraft, clearOnboardingDraft } = useAuthStore.getState();
        if (onboardingDraft && result.session.user?.id) {
          const synced = await syncOnboardingDraftToProfile(
            result.session.user.id,
            onboardingDraft
          );
          if (synced) {
            await clearOnboardingDraft();
            void queryClient.invalidateQueries({
              queryKey: profileQueryKey(result.session.user.id),
            });
          }
        }
      }

      return result;
    },
  });
}

export function useSignUpMutation() {
  return useMutation({
    networkMode: 'always',
    mutationFn: async (values: RegisterFormValues) => {
      assertOnline('create an account');
      const onboardingDraft = useAuthStore.getState().onboardingDraft;
      return signUpWithEmail(values, onboardingDraft);
    },
  });
}

export function useForgotPasswordMutation() {
  return useMutation({
    networkMode: 'always',
    mutationFn: async (email: string) => {
      assertOnline('reset your password');
      await requestPasswordReset(email);
    },
  });
}

export function useUpdatePasswordMutation() {
  const setPasswordRecovery = useAuthStore((state) => state.setPasswordRecovery);

  return useMutation({
    networkMode: 'always',
    mutationFn: async (newPassword: string) => {
      assertOnline('update your password');
      await updatePassword(newPassword);
    },
    onSuccess: () => {
      setPasswordRecovery(false);
    },
  });
}

export function useSignOutMutation() {
  const setSession = useAuthStore((state) => state.setSession);

  return useMutation({
    networkMode: 'always',
    mutationFn: async () => {
      try {
        await signOut();
      } finally {
        setSession(null);
        queryClient.clear();
      }
    },
  });
}
