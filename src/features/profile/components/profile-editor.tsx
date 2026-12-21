import { Ionicons } from '@expo/vector-icons';
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useMemo, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/ui/button';
import { OfflineBanner } from '@/components/ui/offline-banner';
import { TextField } from '@/components/ui/text-field';
import { Spacing } from '@/constants/theme';
import { HomeBaseField } from '@/features/auth/components/home-base-field';
import { TravelerPassportCard } from '@/features/auth/components/traveler-passport-card';
import { useSignOutMutation } from '@/features/auth/hooks/use-auth-mutations';
import {
  isSupportedCurrency,
  normalizeTravelStyles,
  sanitizeUsernameInput,
  toggleTravelStyle,
  TRAVEL_STYLE_OPTIONS,
} from '@/features/auth/passport-utils';
import { useProfileQuery, useUpdateProfileMutation } from '@/features/profile/hooks/use-profile';
import {
  profileFormSchema,
  type ProfileFormValues,
} from '@/features/profile/schemas';
import { useTheme } from '@/hooks/use-theme';
import { useAuthStore } from '@/stores/auth-store';
import { SUPPORTED_CURRENCIES } from '@/types/database';

export function ProfileEditor() {
  const theme = useTheme();
  const user = useAuthStore((state) => state.user);
  const isOnline = useAuthStore((state) => state.isOnline);
  const onboardingDraft = useAuthStore((state) => state.onboardingDraft);
  const profileQuery = useProfileQuery();
  const updateProfile = useUpdateProfileMutation();
  const signOutMutation = useSignOutMutation();
  const [savedNotice, setSavedNotice] = useState(false);

  const fallbackFullName =
    (typeof user?.user_metadata?.full_name === 'string' && user.user_metadata.full_name) ||
    onboardingDraft?.fullName ||
    '';

  const fallbackHomeBase =
    (typeof user?.user_metadata?.home_base === 'string' && user.user_metadata.home_base) ||
    onboardingDraft?.homeBase ||
    '';

  const fallbackTravelStyles = useMemo(
    () =>
      normalizeTravelStyles(
        user?.user_metadata?.travel_styles ??
          user?.user_metadata?.travel_style ??
          onboardingDraft?.travelStyles
      ),
    [
      user?.user_metadata?.travel_styles,
      user?.user_metadata?.travel_style,
      onboardingDraft?.travelStyles,
    ]
  );

  const fallbackCurrency = isSupportedCurrency(
    typeof user?.user_metadata?.preferred_currency === 'string'
      ? user.user_metadata.preferred_currency
      : onboardingDraft?.preferredCurrency
  )
    ? ((typeof user?.user_metadata?.preferred_currency === 'string'
        ? user.user_metadata.preferred_currency
        : onboardingDraft?.preferredCurrency) as ProfileFormValues['preferred_currency'])
    : 'USD';

  const {
    control,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = useForm<ProfileFormValues>({
    resolver: zodResolver(profileFormSchema),
    defaultValues: {
      full_name: fallbackFullName,
      username: onboardingDraft?.username ?? '',
      home_base: fallbackHomeBase,
      travel_styles: fallbackTravelStyles,
      preferred_currency: fallbackCurrency,
    },
  });

  useEffect(() => {
    if (profileQuery.data) {
      reset({
        full_name: profileQuery.data.full_name ?? fallbackFullName,
        username: profileQuery.data.username ?? onboardingDraft?.username ?? '',
        home_base: profileQuery.data.home_base ?? fallbackHomeBase,
        travel_styles: normalizeTravelStyles(
          profileQuery.data.travel_styles ?? profileQuery.data.travel_style,
          fallbackTravelStyles
        ),
        preferred_currency: isSupportedCurrency(profileQuery.data.preferred_currency)
          ? profileQuery.data.preferred_currency
          : fallbackCurrency,
      });
    }
  }, [
    profileQuery.data,
    fallbackFullName,
    fallbackHomeBase,
    fallbackTravelStyles,
    fallbackCurrency,
    onboardingDraft?.username,
    reset,
  ]);

  const onSubmit = handleSubmit(async (values) => {
    setSavedNotice(false);
    try {
      await updateProfile.mutateAsync(values);
      setSavedNotice(true);
    } catch {
      // Error surfaced via updateProfile.error
    }
  });

  const confirmSignOut = () => {
    if (Platform.OS === 'web') {
      void signOutMutation.mutateAsync();
      return;
    }

    Alert.alert('Sign out', 'Are you sure you want to sign out of Taravel?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: () => {
          void signOutMutation.mutateAsync();
        },
      },
    ]);
  };

  const watchedValues = useWatch({ control });
  const liveFullName = watchedValues.full_name ?? fallbackFullName;
  const liveUsername = watchedValues.username ?? '';
  const liveHomeBase = watchedValues.home_base ?? fallbackHomeBase;
  const liveTravelStyles = normalizeTravelStyles(
    watchedValues.travel_styles,
    fallbackTravelStyles
  );
  const liveCurrency = watchedValues.preferred_currency ?? fallbackCurrency;

  return (
    <View style={styles.container}>
      <OfflineBanner message="You are offline. Showing cached profile details — reconnect to save changes." />

      <TravelerPassportCard
        fullName={liveFullName || fallbackFullName || user?.email?.split('@')[0] || 'Traveler'}
        username={liveUsername}
        homeBase={liveHomeBase}
        travelStyles={liveTravelStyles}
        preferredCurrency={liveCurrency}
        passportNumber={profileQuery.data?.passport_number}
        issuedAt={profileQuery.data?.created_at ?? user?.created_at}
        showStamps
      />

      {profileQuery.isLoading ? (
        <View style={styles.loadingBox}>
          <ActivityIndicator color={theme.primary} />
          <ThemedText type="small" themeColor="textSecondary">
            Loading passport details…
          </ThemedText>
        </View>
      ) : (
        <ThemedView type="backgroundElement" style={styles.card}>
          <ThemedText type="smallBold" style={styles.sectionTitle}>
            Traveler Passport Details
          </ThemedText>

          {profileQuery.isError && (
            <View
              style={[
                styles.noticeBox,
                { backgroundColor: theme.errorBackground, borderColor: theme.error },
              ]}>
              <ThemedText type="small" style={{ color: theme.error }}>
                Could not refresh profile from the server. You can retry when online.
              </ThemedText>
            </View>
          )}

          <Controller
            control={control}
            name="full_name"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextField
                label="Full name"
                placeholder="Bea Santos"
                autoCapitalize="words"
                autoComplete="name"
                value={value}
                onChangeText={(text) => {
                  setSavedNotice(false);
                  onChange(text);
                }}
                onBlur={onBlur}
                error={errors.full_name?.message}
              />
            )}
          />

          <Controller
            control={control}
            name="username"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextField
                label="Username"
                placeholder="beasantos"
                autoCapitalize="none"
                autoCorrect={false}
                helperText="Optional. 3–30 letters, numbers, or underscores."
                value={value}
                onChangeText={(text) => {
                  setSavedNotice(false);
                  onChange(sanitizeUsernameInput(text));
                }}
                onBlur={onBlur}
                error={errors.username?.message}
              />
            )}
          />

          <Controller
            control={control}
            name="home_base"
            render={({ field: { onChange, onBlur, value } }) => (
              <HomeBaseField
                label="Home base"
                placeholder="Search your city (e.g. Caloocan City)"
                helperText="Optional. Your home city shown on your passport."
                showQuickPicks={false}
                value={value}
                onChangeText={(text) => {
                  setSavedNotice(false);
                  onChange(text);
                }}
                onBlur={onBlur}
                error={errors.home_base?.message}
              />
            )}
          />

          <View style={styles.pillSection}>
            <View style={styles.pillHeaderRow}>
              <ThemedText type="smallBold">Travel styles</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {liveTravelStyles.length} selected
              </ThemedText>
            </View>
            <Controller
              control={control}
              name="travel_styles"
              render={({ field: { value, onChange } }) => {
                const selectedStyles = normalizeTravelStyles(value, fallbackTravelStyles);
                return (
                  <View style={styles.pillGrid}>
                    {TRAVEL_STYLE_OPTIONS.map((option) => {
                      const selected = selectedStyles.includes(option.value);
                      return (
                        <Pressable
                          key={option.value}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: selected }}
                          onPress={() => {
                            setSavedNotice(false);
                            onChange(toggleTravelStyle(selectedStyles, option.value));
                          }}
                          style={[
                            styles.optionPill,
                            styles.optionPillRow,
                            {
                              backgroundColor: selected ? theme.primary : theme.inputBackground,
                              borderColor: selected ? theme.primary : theme.border,
                            },
                          ]}>
                          {selected && (
                            <Ionicons name="checkmark" size={14} color={theme.primaryText} />
                          )}
                          <ThemedText
                            type="smallBold"
                            style={{
                              color: selected ? theme.primaryText : theme.text,
                            }}>
                            {option.value}
                          </ThemedText>
                        </Pressable>
                      );
                    })}
                  </View>
                );
              }}
            />
          </View>

          <View style={styles.pillSection}>
            <ThemedText type="smallBold">Preferred currency</ThemedText>
            <Controller
              control={control}
              name="preferred_currency"
              render={({ field: { value, onChange } }) => (
                <View style={styles.pillGrid}>
                  {SUPPORTED_CURRENCIES.map((currency) => {
                    const selected = value === currency;
                    return (
                      <Pressable
                        key={currency}
                        accessibilityRole="radio"
                        accessibilityState={{ selected }}
                        onPress={() => {
                          setSavedNotice(false);
                          onChange(currency);
                        }}
                        style={[
                          styles.optionPill,
                          {
                            backgroundColor: selected ? theme.primary : theme.inputBackground,
                            borderColor: selected ? theme.primary : theme.border,
                          },
                        ]}>
                        <ThemedText
                          type="smallBold"
                          style={{
                            color: selected ? theme.primaryText : theme.text,
                          }}>
                          {currency}
                        </ThemedText>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            />
          </View>

          {updateProfile.error && (
            <View
              accessibilityRole="alert"
              style={[
                styles.noticeBox,
                { backgroundColor: theme.errorBackground, borderColor: theme.error },
              ]}>
              <ThemedText type="small" style={{ color: theme.error }}>
                {updateProfile.error.message}
              </ThemedText>
            </View>
          )}

          {savedNotice && (
            <View
              style={[
                styles.noticeBox,
                { backgroundColor: theme.successBackground, borderColor: theme.success },
              ]}>
              <ThemedText type="small" style={{ color: theme.success }}>
                Passport profile updated.
              </ThemedText>
            </View>
          )}

          <Button
            pill
            label="Save changes"
            disabled={!isDirty || !isOnline}
            loading={updateProfile.isPending}
            onPress={() => void onSubmit()}
          />
        </ThemedView>
      )}

      <ThemedView type="backgroundElement" style={styles.card}>
        <ThemedText type="smallBold" style={styles.sectionTitle}>
          Account
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          Signed in as {user?.email ?? 'traveler'}
        </ThemedText>
        <Button
          pill
          label="Sign out"
          variant="danger"
          loading={signOutMutation.isPending}
          onPress={confirmSignOut}
        />
      </ThemedView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.four,
  },
  loadingBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.five,
    gap: Spacing.two,
  },
  card: {
    padding: Spacing.four,
    borderRadius: 20,
    gap: Spacing.three,
  },
  sectionTitle: {
    fontSize: 16,
  },
  pillSection: {
    gap: Spacing.two,
  },
  pillHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  pillGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  optionPill: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: 999,
    borderWidth: 1,
  },
  optionPillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  noticeBox: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
});
