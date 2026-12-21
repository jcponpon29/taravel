import { zodResolver } from '@hookform/resolvers/zod';
import { Link, router } from 'expo-router';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { OfflineBanner } from '@/components/ui/offline-banner';
import { TextField } from '@/components/ui/text-field';
import { Spacing } from '@/constants/theme';
import { AuthScreenContainer } from '@/features/auth/components/auth-screen-container';
import { useForgotPasswordMutation } from '@/features/auth/hooks/use-auth-mutations';
import {
  forgotPasswordSchema,
  type ForgotPasswordFormValues,
} from '@/features/auth/schemas';
import { useTheme } from '@/hooks/use-theme';
import { useAuthStore } from '@/stores/auth-store';

export default function ForgotPasswordScreen() {
  const theme = useTheme();
  const isOnline = useAuthStore((state) => state.isOnline);
  const forgotPasswordMutation = useForgotPasswordMutation();
  const [sentEmail, setSentEmail] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<ForgotPasswordFormValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: {
      email: '',
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      await forgotPasswordMutation.mutateAsync(values.email);
      setSentEmail(values.email.trim().toLowerCase());
    } catch {
      // Displayed via forgotPasswordMutation.error
    }
  });

  if (sentEmail) {
    return (
      <AuthScreenContainer>
        <View style={styles.header}>
          <ThemedText type="smallBold" style={{ color: theme.primary }}>
            TARAVEL
          </ThemedText>
          <ThemedText type="subtitle">Check your inbox</ThemedText>
          <ThemedText themeColor="textSecondary">
            If an account exists for <ThemedText type="smallBold">{sentEmail}</ThemedText>, we sent
            a password reset link. Open it on this device to choose a new password.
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
        <ThemedText type="subtitle">Reset password</ThemedText>
        <ThemedText themeColor="textSecondary">
          Enter the email linked to your account and we&apos;ll send you a recovery link.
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

        {forgotPasswordMutation.error && (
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
              {forgotPasswordMutation.error.message}
            </ThemedText>
          </View>
        )}

        <Button
          label="Send reset link"
          disabled={!isOnline}
          loading={forgotPasswordMutation.isPending}
          onPress={() => void onSubmit()}
        />
      </View>

      <View style={styles.footer}>
        <Link href="/login" asChild>
          <ThemedText type="linkPrimary">Back to sign in</ThemedText>
        </Link>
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
  errorBox: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  footer: {
    alignItems: 'center',
  },
});
