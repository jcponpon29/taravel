import NetInfo from '@react-native-community/netinfo';
import { focusManager, onlineManager } from '@tanstack/react-query';
import * as Linking from 'expo-linking';
import { useEffect } from 'react';
import { AppState, Platform, type AppStateStatus } from 'react-native';

import { handleAuthDeepLink, syncOnboardingDraftToProfile } from '@/features/auth/auth-service';
import { isAuthCallbackUrl } from '@/features/auth/oauth-callback';
import { profileQueryKey } from '@/features/profile/hooks/use-profile';
import { queryClient } from '@/services/query-client';
import { supabase } from '@/services/supabase';
import { useAuthStore } from '@/stores/auth-store';

export function useAuthBootstrap(): void {
  const hydrate = useAuthStore((state) => state.hydrate);
  const setSession = useAuthStore((state) => state.setSession);
  const setPasswordRecovery = useAuthStore((state) => state.setPasswordRecovery);
  const setIsOnline = useAuthStore((state) => state.setIsOnline);

  useEffect(() => {
    void hydrate();

    const {
      data: { subscription: authSubscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      setSession(session);

      if (event === 'PASSWORD_RECOVERY') {
        setPasswordRecovery(true);
      } else if (event === 'SIGNED_IN' && session?.user?.id) {
        const { onboardingDraft, clearOnboardingDraft } = useAuthStore.getState();
        if (onboardingDraft) {
          const userId = session.user.id;
          void syncOnboardingDraftToProfile(userId, onboardingDraft).then((synced) => {
            if (synced) {
              void clearOnboardingDraft();
              void queryClient.invalidateQueries({ queryKey: profileQueryKey(userId) });
            }
          });
        }
      } else if (event === 'SIGNED_OUT') {
        setPasswordRecovery(false);
        queryClient.clear();
      }
    });

    const unsubscribeNetInfo = NetInfo.addEventListener((netState) => {
      const online = Boolean(netState.isConnected && netState.isInternetReachable !== false);
      setIsOnline(online);
      onlineManager.setOnline(online);
    });

    const handleAppStateChange = (status: AppStateStatus) => {
      if (Platform.OS !== 'web') {
        focusManager.setFocused(status === 'active');
      }
    };
    const appStateSubscription = AppState.addEventListener('change', handleAppStateChange);

    // Handle PKCE OAuth, email confirmation, and password recovery deep links
    const processUrl = (url: string | null) => {
      if (!isAuthCallbackUrl(url)) {
        return;
      }
      if (url) {
        void handleAuthDeepLink(url);
      }
    };

    void Linking.getInitialURL().then(processUrl);
    const linkingSubscription = Linking.addEventListener('url', ({ url }) => {
      processUrl(url);
    });

    return () => {
      authSubscription.unsubscribe();
      unsubscribeNetInfo();
      appStateSubscription.remove();
      linkingSubscription.remove();
    };
  }, [hydrate, setSession, setPasswordRecovery, setIsOnline]);
}
