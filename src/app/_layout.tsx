import { QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useColorScheme } from 'react-native';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { useAuthBootstrap } from '@/features/auth/hooks/use-auth-bootstrap';
import { ConflictResolutionModal } from '@/features/sync/components/conflict-resolution-modal';
import { SyncCenterModal } from '@/features/sync/components/sync-center-modal';
import { queryClient } from '@/services/query-client';
import { useAuthStore } from '@/stores/auth-store';

SplashScreen.preventAutoHideAsync();

function RootNavigator() {
  useAuthBootstrap();

  const isHydrated = useAuthStore((state) => state.isHydrated);
  const isAuthenticated = useAuthStore((state) => Boolean(state.session));
  const isPasswordRecovery = useAuthStore((state) => state.isPasswordRecovery);
  const activeRoute = !isAuthenticated
    ? '(auth)'
    : isPasswordRecovery
      ? 'reset-password'
      : '(tabs)';

  return (
    <>
      <AnimatedSplashOverlay isReady={isHydrated} />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Protected guard={isAuthenticated && !isPasswordRecovery} redirectTo={activeRoute}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="trips" />
        </Stack.Protected>

        <Stack.Protected guard={isAuthenticated && isPasswordRecovery} redirectTo={activeRoute}>
          <Stack.Screen name="reset-password" />
        </Stack.Protected>

        <Stack.Protected guard={!isAuthenticated} redirectTo={activeRoute}>
          <Stack.Screen name="(auth)" />
          <Stack.Screen name="auth-callback" />
        </Stack.Protected>
      </Stack>
      {isAuthenticated && !isPasswordRecovery && (
        <>
          <SyncCenterModal />
          <ConflictResolutionModal />
        </>
      )}
    </>
  );
}

export default function RootLayout() {
  const colorScheme = useColorScheme();

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
        <RootNavigator />
      </ThemeProvider>
    </QueryClientProvider>
  );
}
