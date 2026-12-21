import { zodResolver } from '@hookform/resolvers/zod';
import { useMemo } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { OfflineBanner } from '@/components/ui/offline-banner';
import { TextField } from '@/components/ui/text-field';
import { Spacing } from '@/constants/theme';
import { AuthScreenContainer } from '@/features/auth/components/auth-screen-container';
import { PasswordStrengthMeter } from '@/features/auth/components/password-strength-meter';
import { useUpdatePasswordMutation } from '@/features/auth/hooks/use-auth-mutations';
import { evaluatePasswordStrength } from '@/features/auth/password-strength';
import {
  resetPasswordSchema,
  type ResetPasswordFormValues,
} from '@/features/auth/schemas';
import { useTheme } from '@/hooks/use-theme';
import { useAuthStore } from '@/stores/auth-store';

export default function ResetPasswordScreen() {
  const theme = useTheme();
  const isOnline = useAuthStore((state) => state.isOnline);
  const updatePasswordMutation = useUpdatePasswordMutation();

  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<ResetPasswordFormValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: {
      password: '',
      confirmPassword: '',
    },
  });

  const watchedPassword = useWatch({ control, name: 'password' }) ?? '';
  const passwordEvaluation = useMemo(
    () => evaluatePasswordStrength(watchedPassword),
    [watchedPassword]
  );

  const onSubmit = handleSubmit(async (values) => {
    try {
      await updatePasswordMutation.mutateAsync(values.password);
    } catch {
      // Displayed via updatePasswordMutation.error
    }
  });

  return (
    <AuthScreenContainer>
      <View style={styles.header}>
        <ThemedText type="smallBold" style={{ color: theme.primary }}>
          TARAVEL
        </ThemedText>
        <ThemedText type="subtitle">Choose a new password</ThemedText>
        <ThemedText themeColor="textSecondary">
          Enter a strong password to finish recovering your account.
        </ThemedText>
      </View>

      <OfflineBanner />

      <View style={styles.form}>
        <Controller
          control={control}
          name="password"
          render={({ field: { onChange, onBlur, value } }) => (
            <View style={styles.passwordBlock}>
              <TextField
                label="New password"
                placeholder="Enter your new password"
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
              label="Confirm new password"
              placeholder="Re-enter your new password"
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

        {updatePasswordMutation.error && (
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
              {updatePasswordMutation.error.message}
            </ThemedText>
          </View>
        )}

        <Button
          pill
          label="Update password"
          disabled={!isOnline || !passwordEvaluation.allPassed}
          loading={updatePasswordMutation.isPending}
          onPress={() => void onSubmit()}
        />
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
  passwordBlock: {
    gap: Spacing.two + 2,
  },
  errorBox: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
});
