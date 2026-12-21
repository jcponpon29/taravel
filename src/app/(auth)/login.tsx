import { Ionicons } from '@expo/vector-icons';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link } from 'expo-router';
import { Controller, useForm } from 'react-hook-form';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { OfflineBanner } from '@/components/ui/offline-banner';
import { TextField } from '@/components/ui/text-field';
import { Spacing } from '@/constants/theme';
import { AuthScreenContainer } from '@/features/auth/components/auth-screen-container';
import {
  AuthDivider,
  GoogleSignInButton,
} from '@/features/auth/components/google-sign-in-button';
import {
  useGoogleSignInMutation,
  useSignInMutation,
} from '@/features/auth/hooks/use-auth-mutations';
import { useWarmUpBrowser } from '@/features/auth/hooks/use-warm-up-browser';
import { loginSchema, type LoginFormValues } from '@/features/auth/schemas';
import { useTheme } from '@/hooks/use-theme';
import { useAuthStore } from '@/stores/auth-store';

export default function LoginScreen() {
  useWarmUpBrowser();

  const theme = useTheme();
  const isOnline = useAuthStore((state) => state.isOnline);
  const resetOnboarding = useAuthStore((state) => state.resetOnboarding);
  const signInMutation = useSignInMutation();
  const googleSignInMutation = useGoogleSignInMutation();
  const isAnyAuthPending = signInMutation.isPending || googleSignInMutation.isPending;
  const authError = signInMutation.error ?? googleSignInMutation.error;

  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: '',
      password: '',
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    googleSignInMutation.reset();
    try {
      await signInMutation.mutateAsync(values);
    } catch {
      // Displayed via authError
    }
  });

  const handleGoogleSignIn = async () => {
    signInMutation.reset();
    try {
      await googleSignInMutation.mutateAsync();
    } catch {
      // Displayed via authError
    }
  };

  return (
    <AuthScreenContainer>
      <View style={styles.header}>
        <ThemedText type="smallBold" style={{ color: theme.primary }}>
          TARAVEL
        </ThemedText>
        <ThemedText type="subtitle">Welcome back</ThemedText>
        <ThemedText themeColor="textSecondary">
          Sign in to sync your trips, itineraries, and shared expenses.
        </ThemedText>
      </View>

      <OfflineBanner />

      <View style={styles.form}>
        <Controller
          control={control}
          name="email"
          render={({ field: { onChange, onBlur, value } }) => (
            <TextField
              label="Email"
              placeholder="you@example.com"
              autoCapitalize="none"
              autoComplete="email"
              autoCorrect={false}
              keyboardType="email-address"
              textContentType="emailAddress"
              value={value}
              onChangeText={onChange}
              onBlur={onBlur}
              error={errors.email?.message}
            />
          )}
        />

        <Controller
          control={control}
          name="password"
          render={({ field: { onChange, onBlur, value } }) => (
            <TextField
              label="Password"
              placeholder="Enter your password"
              autoCapitalize="none"
              autoComplete="password"
              textContentType="password"
              isPassword
              value={value}
              onChangeText={onChange}
              onBlur={onBlur}
              error={errors.password?.message}
            />
          )}
        />

        <View style={styles.forgotRow}>
          <Link href="/forgot-password" asChild>
            <ThemedText type="linkPrimary">Forgot password?</ThemedText>
          </Link>
        </View>

        {authError && (
          <View
            accessibilityRole="alert"
            style={[
              styles.errorBox,
              {
                backgroundColor: theme.errorBackground,
                borderColor: theme.error,
              },
            ]}>
            <ThemedText type="small" style={{ color: theme.error }}>
              {authError.message}
            </ThemedText>
          </View>
        )}

        <Button
          pill
          label="Sign in"
          disabled={!isOnline || isAnyAuthPending}
          loading={signInMutation.isPending}
          onPress={() => void onSubmit()}
        />

        <AuthDivider label="or continue with" />

        <GoogleSignInButton
          label="Sign in with Google"
          disabled={!isOnline || isAnyAuthPending}
          loading={googleSignInMutation.isPending}
          onPress={() => void handleGoogleSignIn()}
        />
      </View>

      <View style={styles.footer}>
        <ThemedText type="small" themeColor="textSecondary">
          Don&apos;t have an account?{' '}
        </ThemedText>
        <Link href="/register" asChild>
          <ThemedText type="linkPrimary">Create one</ThemedText>
        </Link>
      </View>

      <View style={styles.replayWrap}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Replay onboarding tour and passport setup"
          onPress={() => void resetOnboarding()}
          style={({ pressed }) => [
            styles.replayPill,
            {
              backgroundColor: theme.pillMuted,
              borderColor: theme.border,
            },
            pressed && styles.replayPressed,
          ]}>
          <Ionicons name="airplane-outline" size={14} color={theme.primary} />
          <ThemedText type="smallBold" style={{ color: theme.primary }}>
            Replay onboarding
          </ThemedText>
        </Pressable>
      </View>
    </AuthScreenContainer>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: Spacing.two,
  },
  form: {
    gap: Spacing.three,
  },
  forgotRow: {
    alignItems: 'flex-end',
  },
  errorBox: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
  },
  replayWrap: {
    alignItems: 'center',
    paddingTop: Spacing.one,
  },
  replayPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: 999,
    borderWidth: 1,
  },
  replayPressed: {
    opacity: 0.8,
  },
});
