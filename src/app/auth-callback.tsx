import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Spacing } from '@/constants/theme';
import { completeAuthCallbackFromUrl } from '@/features/auth/auth-service';
import { AuthScreenContainer } from '@/features/auth/components/auth-screen-container';
import { isAuthCallbackUrl } from '@/features/auth/oauth-callback';
import { useTheme } from '@/hooks/use-theme';

WebBrowser.maybeCompleteAuthSession();

export default function AuthCallbackScreen() {
  const theme = useTheme();
  const incomingUrl = Linking.useURL();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const candidateUrl =
      incomingUrl ?? (Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.href : null);

    if (!candidateUrl || !isAuthCallbackUrl(candidateUrl)) {
      const fallbackTimer = setTimeout(() => {
        if (active) {
          router.replace('/login');
        }
      }, 2500);

      return () => {
        active = false;
        clearTimeout(fallbackTimer);
      };
    }

    void completeAuthCallbackFromUrl(candidateUrl).then((result) => {
      if (!active) {
        return;
      }
      if (result.status === 'error') {
        setErrorMessage(result.message);
      } else if (result.status === 'cancelled') {
        router.replace('/login');
      }
    });

    return () => {
      active = false;
    };
  }, [incomingUrl]);

  return (
    <AuthScreenContainer>
      <View style={styles.card}>
        <ThemedText type="smallBold" style={{ color: theme.primary }}>
          TARAVEL
        </ThemedText>

        {errorMessage ? (
          <>
            <ThemedText type="subtitle">Sign-in couldn&apos;t finish</ThemedText>
            <ThemedText themeColor="textSecondary" style={styles.message}>
              {errorMessage}
            </ThemedText>
            <Button
              pill
              label="Back to sign in"
              onPress={() => {
                router.replace('/login');
              }}
              style={styles.button}
            />
          </>
        ) : (
          <>
            <ActivityIndicator size="large" color={theme.primary} style={styles.spinner} />
            <ThemedText type="subtitle">Completing sign in...</ThemedText>
            <ThemedText themeColor="textSecondary" style={styles.message}>
              Connecting your Google account and preparing your travel passport.
            </ThemedText>
          </>
        )}
      </View>
    </AuthScreenContainer>
  );
}

const styles = StyleSheet.create({
  card: {
    alignItems: 'center',
    gap: Spacing.three,
  },
  spinner: {
    marginVertical: Spacing.two,
  },
  message: {
    textAlign: 'center',
  },
  button: {
    width: '100%',
    marginTop: Spacing.two,
  },
});
