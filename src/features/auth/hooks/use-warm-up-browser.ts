import * as WebBrowser from 'expo-web-browser';
import { useEffect } from 'react';
import { Platform } from 'react-native';

/**
 * Pre-warms Android Chrome Custom Tabs while an auth screen is mounted
 * so tapping "Sign in with Google" opens noticeably faster.
 */
export function useWarmUpBrowser(): void {
  useEffect(() => {
    if (Platform.OS !== 'android') {
      return;
    }

    void WebBrowser.warmUpAsync().catch(() => {
      // Ignore on emulators/devices without a Custom Tabs provider
    });

    return () => {
      void WebBrowser.coolDownAsync().catch(() => {
        // Ignore cleanup errors
      });
    };
  }, []);
}
