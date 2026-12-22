import NetInfo from '@react-native-community/netinfo';
import { focusManager, onlineManager } from '@tanstack/react-query';
import * as Linking from 'expo-linking';
import { useEffect } from 'react';
import { AppState, Platform, type AppStateStatus } from 'react-native';

import { syncTravelDataNow } from '@/database/sync-engine';
import { handleAuthDeepLink, syncOnboardingDraftToProfile } from '@/features/auth/auth-service';
import { isAuthCallbackUrl } from '@/features/auth/oauth-callback';
import { profileQueryKey } from '@/features/profile/hooks/use-profile';
import { queryClient } from '@/services/query-client';
import { supabase } from '@/services/supabase';
import { useAuthStore } from '@/stores/auth-store';
import { useSyncStore } from '@/stores/sync-store';

export function useAuthBootstrap(): void {
  const hydrate = useAuthStore((state) => state.hydrate);
  const setSession = useAuthStore((state) => state.setSession);
  const setPasswordRecovery = useAuthStore((state) => state.setPasswordRecovery);
  const setIsOnline = useAuthStore((state) => state.setIsOnline);

  useEffect(() => {
    void hydrate().then(() => {
      const hydratedUserId = useAuthStore.getState().user?.id;
      if (hydratedUserId) {
        void syncTravelDataNow(hydratedUserId);
      }
    });

    const {
      data: { subscription: authSubscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      setSession(session);

      if (event === 'PASSWORD_RECOVERY') {
        setPasswordRecovery(true);
      } else if (event === 'SIGNED_IN' && session?.user?.id) {
        const userId = session.user.id;
        const { onboardingDraft, clearOnboardingDraft } = useAuthStore.getState();
        if (onboardingDraft) {
          void syncOnboardingDraftToProfile(userId, onboardingDraft).then((synced) => {
            if (synced) {
              void clearOnboardingDraft();
              void queryClient.invalidateQueries({ queryKey: profileQueryKey(userId) });
            }
          });
        }
        void syncTravelDataNow(userId);
      } else if (event === 'SIGNED_OUT') {
        setPasswordRecovery(false);
        useSyncStore.getState().reset();
        queryClient.clear();
      }
    });

    const unsubscribeNetInfo = NetInfo.addEventListener((netState) => {
      const online = Boolean(netState.isConnected && netState.isInternetReachable !== false);
      const wasOnline = useAuthStore.getState().isOnline;
      setIsOnline(online);
      onlineManager.setOnline(online);
      if (online && !wasOnline) {
        void syncTravelDataNow();
      }
    });

    const handleAppStateChange = (status: AppStateStatus) => {
      if (Platform.OS !== 'web') {
        focusManager.setFocused(status === 'active');
      }
      if (status === 'active') {
        void syncTravelDataNow();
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
