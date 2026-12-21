import { router, Stack } from 'expo-router';
import { useEffect } from 'react';

import { useAuthStore } from '@/stores/auth-store';

export default function AuthLayout() {
  const hasCompletedOnboarding = useAuthStore((state) => state.hasCompletedOnboarding);
  const postOnboardingTarget = useAuthStore((state) => state.postOnboardingTarget);
  const clearPostOnboardingTarget = useAuthStore((state) => state.clearPostOnboardingTarget);

  useEffect(() => {
    if (!hasCompletedOnboarding || !postOnboardingTarget) {
      return;
    }

    const target = postOnboardingTarget;
    clearPostOnboardingTarget();

    if (target === 'register') {
      router.replace('/register');
    }
  }, [hasCompletedOnboarding, postOnboardingTarget, clearPostOnboardingTarget]);

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={!hasCompletedOnboarding} redirectTo="login">
        <Stack.Screen name="onboarding" />
      </Stack.Protected>

      <Stack.Protected guard={hasCompletedOnboarding} redirectTo="onboarding">
        <Stack.Screen name="login" />
        <Stack.Screen name="register" />
        <Stack.Screen name="forgot-password" />
      </Stack.Protected>
    </Stack>
  );
}
