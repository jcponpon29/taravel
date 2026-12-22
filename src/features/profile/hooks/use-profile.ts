import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { fetchProfile, upsertProfile } from '@/features/profile/profile-service';
import type { ProfileFormValues } from '@/features/profile/schemas';
import { useAuthStore } from '@/stores/auth-store';
import type { Profile } from '@/types/database';

export function profileQueryKey(userId: string | undefined) {
  return ['profile', userId ?? 'anonymous'] as const;
}

export function useProfileQuery() {
  const userId = useAuthStore((state) => state.user?.id);

  return useQuery<Profile | null>({
    queryKey: profileQueryKey(userId),
    queryFn: () => {
      if (!userId) {
        return Promise.resolve(null);
      }
      return fetchProfile(userId);
    },
    enabled: Boolean(userId),
  });
}

export function useUpdateProfileMutation() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);

  return useMutation({
    networkMode: 'always',
    mutationFn: async (values: ProfileFormValues) => {
      if (!userId) {
        throw new Error('You must be signed in to update your profile.');
      }
      if (!useAuthStore.getState().isOnline) {
        throw new Error('You are offline. Reconnect to the internet to update your profile.');
      }

      return upsertProfile(userId, {
        full_name: values.full_name.trim(),
        username: values.username.trim() === '' ? null : values.username.trim().toLowerCase(),
        home_base: values.home_base.trim() === '' ? null : values.home_base.trim(),
        travel_style: values.travel_styles[0] ?? 'Up for anything',
        travel_styles: values.travel_styles,
        preferred_currency: values.preferred_currency,
        onboarding_completed: true,
      });
    },
    onSuccess: (updatedProfile) => {
      queryClient.setQueryData(profileQueryKey(userId), updatedProfile);
      void useAuthStore.getState().clearOnboardingDraft();
    },
  });
}
