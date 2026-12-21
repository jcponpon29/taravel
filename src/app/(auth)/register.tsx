import { Ionicons } from '@expo/vector-icons';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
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
import { PasswordStrengthMeter } from '@/features/auth/components/password-strength-meter';
import {
  useGoogleSignInMutation,
  useSignUpMutation,
} from '@/features/auth/hooks/use-auth-mutations';
import { useWarmUpBrowser } from '@/features/auth/hooks/use-warm-up-browser';
import { formatTravelStylesSummary } from '@/features/auth/passport-utils';
import { evaluatePasswordStrength } from '@/features/auth/password-strength';
import { registerSchema, type RegisterFormValues } from '@/features/auth/schemas';
import { useTheme } from '@/hooks/use-theme';
import { useAuthStore } from '@/stores/auth-store';

export default function RegisterScreen() {
  useWarmUpBrowser();

  const theme = useTheme();
  const isOnline = useAuthStore((state) => state.isOnline);
  const onboardingDraft = useAuthStore((state) => state.onboardingDraft);
  const resetOnboarding = useAuthStore((state) => state.resetOnboarding);
  const signUpMutation = useSignUpMutation();
  const googleSignInMutation = useGoogleSignInMutation();
  const isAnyAuthPending = signUpMutation.isPending || googleSignInMutation.isPending;
  const authError = signUpMutation.error ?? googleSignInMutation.error;
  const [confirmationEmail, setConfirmationEmail] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      fullName: onboardingDraft?.fullName ?? '',
      email: '',
      password: '',
      confirmPassword: '',
    },
  });

  const watchedPassword = useWatch({ control, name: 'password' }) ?? '';
  const passwordEvaluation = useMemo(
    () => evaluatePasswordStrength(watchedPassword),
    [watchedPassword]
  );

  const passportSummaryParts = [
    onboardingDraft?.username ? `@${onboardingDraft.username}` : null,
    onboardingDraft?.homeBase || null,
    onboardingDraft?.travelStyles?.length
      ? formatTravelStylesSummary(onboardingDraft.travelStyles, 2)
      : null,
    onboardingDraft?.preferredCurrency || null,
  ].filter(Boolean);

  const onSubmit = handleSubmit(async (values) => {
    googleSignInMutation.reset();
    try {
      const result = await signUpMutation.mutateAsync(values);
      if (result.needsEmailConfirmation) {
        setConfirmationEmail(values.email.trim().toLowerCase());
      }
    } catch {
      // Displayed via authError
    }
  });

  const handleGoogleSignIn = async () => {
    signUpMutation.reset();
    try {
      await googleSignInMutation.mutateAsync();
    } catch {
      // Displayed via authError
    }
  };

  if (confirmationEmail) {
    return (
      <AuthScreenContainer>
        <View style={styles.header}>
          <ThemedText type="smallBold" style={{ color: theme.primary }}>
            TARAVEL
          </ThemedText>
          <ThemedText type="subtitle">Verify your email</ThemedText>
          <ThemedText themeColor="textSecondary">
            We sent a confirmation link to{' '}
            <ThemedText type="smallBold">{confirmationEmail}</ThemedText>. Open it to activate your
            account and start planning.
          </ThemedText>
        </View>

        <Button
          label="Back to sign in"
          onPress={() => {
            router.replace('/login');
          }}
        />
      </AuthScreenContainer>
    );
  }

  return (
    <AuthScreenContainer>
      <View style={styles.header}>
        <ThemedText type="smallBold" style={{ color: theme.primary }}>
          TARAVEL
        </ThemedText>
        <ThemedText type="subtitle">Create your account</ThemedText>
        <ThemedText themeColor="textSecondary">
          Plan offline-ready trips, split expenses, and travel smarter.
        </ThemedText>
      </View>

      <OfflineBanner />

      {passportSummaryParts.length > 0 && (
        <View
          style={[
            styles.passportBanner,
            {
              backgroundColor: theme.passportBg,
              borderColor: theme.passportBorder,
            },
          ]}>
          <View style={styles.passportBannerLeft}>
            <View style={[styles.passportBannerIcon, { backgroundColor: theme.primary }]}>
              <Ionicons name="airplane" size={14} color="#FFFFFF" />
            </View>
            <View style={styles.passportBannerText}>
              <ThemedText type="smallBold" style={{ color: theme.passportInk }}>
                Traveler passport ready
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                {passportSummaryParts.join(' · ')}
              </ThemedText>
            </View>
          </View>

          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => void resetOnboarding()}>
            <ThemedText type="smallBold" style={{ color: theme.primary }}>
              Edit
            </ThemedText>
          </Pressable>
        </View>
      )}

      <View style={styles.form}>
        <Controller
          control={control}
          name="fullName"
          render={({ field: { onChange, onBlur, value } }) => (
            <TextField
              label="Full name"
              placeholder="Alex Rivera"
              autoCapitalize="words"
              autoComplete="name"
              textContentType="name"
              value={value}
              onChangeText={onChange}
              onBlur={onBlur}
              error={errors.fullName?.message}
            />
          )}
        />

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
            <View style={styles.passwordBlock}>
              <TextField
                label="Password"
                placeholder="Enter your password"
                autoCapitalize="none"
                autoComplete="new-password"
                textContentType="newPassword"
                isPassword
                value={value}
                onChangeText={onChange}
                onBlur={onBlur}
                error={errors.password?.message}
              />
              <PasswordStrengthMeter password={value} />
            </View>
          )}
        />

        <Controller
          control={control}
          name="confirmPassword"
          render={({ field: { onChange, onBlur, value } }) => (
            <TextField
              label="Confirm password"
              placeholder="Re-enter your password"
              autoCapitalize="none"
              autoComplete="new-password"
              textContentType="newPassword"
              isPassword
              value={value}
              onChangeText={onChange}
              onBlur={onBlur}
              error={errors.confirmPassword?.message}
            />
          )}
        />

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
          label="Create account"
          disabled={!isOnline || isAnyAuthPending || !passwordEvaluation.allPassed}
          loading={signUpMutation.isPending}
          onPress={() => void onSubmit()}
        />

        <AuthDivider label="or sign up with" />

        <GoogleSignInButton
          label="Continue with Google"
          disabled={!isOnline || isAnyAuthPending}
          loading={googleSignInMutation.isPending}
          onPress={() => void handleGoogleSignIn()}
        />
      </View>

      <View style={styles.footer}>
        <ThemedText type="small" themeColor="textSecondary">
          Already have an account?{' '}
        </ThemedText>
        <Link href="/login" asChild>
          <ThemedText type="linkPrimary">Sign in</ThemedText>
        </Link>
      </View>
    </AuthScreenContainer>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: Spacing.two,
  },
  passportBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.three,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 4,
  },
  passportBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two + 2,
    flex: 1,
  },
  passportBannerIcon: {
    width: 30,
    height: 30,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  passportBannerText: {
    flex: 1,
    gap: 1,
  },
  form: {
    gap: Spacing.three,
  },
  passwordBlock: {
    gap: Spacing.two + 2,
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
});
