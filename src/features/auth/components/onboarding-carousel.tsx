import { Ionicons } from '@expo/vector-icons';
import { useCallback, useRef, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type FlatListProps,
} from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { HomeBaseField } from '@/features/auth/components/home-base-field';
import {
  DayPlanInteractiveCard,
  PassportStampsPreviewCard,
  TripsCountdownPreviewCard,
} from '@/features/auth/components/mayi-tour-cards';
import { SkyBackdrop } from '@/features/auth/components/sky-backdrop';
import { TravelerPassportCard } from '@/features/auth/components/traveler-passport-card';
import {
  DEFAULT_ONBOARDING_DRAFT,
  normalizeTravelStyles,
  onboardingDraftSchema,
  sanitizeUsernameInput,
  toggleTravelStyle,
  TRAVEL_STYLE_OPTIONS,
  type OnboardingDraft,
} from '@/features/auth/passport-utils';
import { useTheme } from '@/hooks/use-theme';
import type { PostOnboardingTarget } from '@/stores/auth-store';
import { SUPPORTED_CURRENCIES } from '@/types/database';

interface TourSlide {
  id: 'trips' | 'plan' | 'passport';
  title: string;
  subtitle: string;
}

const TOUR_SLIDES: readonly TourSlide[] = [
  {
    id: 'trips',
    title: 'Plan trips together',
    subtitle: 'Invite friends, count down the days, and keep every trip accessible offline.',
  },
  {
    id: 'plan',
    title: 'Every day, planned',
    subtitle: 'Tick off stops as you go and split multi-currency expenses with your crew.',
  },
  {
    id: 'passport',
    title: 'Collect stamps as you go',
    subtitle: 'Mint your Taravel passport and get AI tips for hidden local gems anywhere.',
  },
];

const TOTAL_STEPS = TOUR_SLIDES.length + 2; // 3 tour slides + 2 passport setup steps

const VIEWABILITY_CONFIG = {
  itemVisiblePercentThreshold: 50,
} as const;

export interface OnboardingCarouselProps {
  initialDraft?: OnboardingDraft | null;
  onSaveDraft: (draft: OnboardingDraft) => Promise<void> | void;
  onComplete: (target: PostOnboardingTarget) => Promise<void> | void;
}

type OnboardingPhase = 'tour' | 'passport-identity' | 'passport-style';

export function OnboardingCarousel({
  initialDraft,
  onSaveDraft,
  onComplete,
}: OnboardingCarouselProps) {
  const theme = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const slideWidth = Math.min(windowWidth, MaxContentWidth);
  const listRef = useRef<FlatList<TourSlide>>(null);

  const [phase, setPhase] = useState<OnboardingPhase>('tour');
  const [tourIndex, setTourIndex] = useState(0);
  const [draft, setDraft] = useState<OnboardingDraft>(() => ({
    ...DEFAULT_ONBOARDING_DRAFT,
    ...initialDraft,
    travelStyles: normalizeTravelStyles(initialDraft?.travelStyles),
  }));
  const [fieldErrors, setFieldErrors] = useState<{
    fullName?: string;
    username?: string;
    homeBase?: string;
  }>({});
  const [submittingTarget, setSubmittingTarget] = useState<PostOnboardingTarget | null>(null);

  const currentStep =
    phase === 'tour' ? tourIndex : phase === 'passport-identity' ? 3 : 4;

  const onViewableItemsChanged = useCallback<
    NonNullable<FlatListProps<TourSlide>['onViewableItemsChanged']>
  >(({ viewableItems }) => {
    const nextIndex = viewableItems[0]?.index;
    if (typeof nextIndex === 'number') {
      setTourIndex(nextIndex);
    }
  }, []);

  const persistDraftIfValid = async (candidate: OnboardingDraft) => {
    const parsed = onboardingDraftSchema.safeParse(candidate);
    if (parsed.success) {
      await onSaveDraft(parsed.data);
    }
  };

  const handleFinish = async (target: PostOnboardingTarget) => {
    if (submittingTarget) {
      return;
    }
    setSubmittingTarget(target);
    try {
      await persistDraftIfValid(draft);
      await onComplete(target);
    } finally {
      setSubmittingTarget(null);
    }
  };

  const handleBack = () => {
    setFieldErrors({});
    if (phase === 'passport-style') {
      setPhase('passport-identity');
      return;
    }
    if (phase === 'passport-identity') {
      setPhase('tour');
      setTourIndex(TOUR_SLIDES.length - 1);
      requestAnimationFrame(() => {
        listRef.current?.scrollToIndex({
          index: TOUR_SLIDES.length - 1,
          animated: false,
        });
      });
      return;
    }
    if (tourIndex > 0) {
      const prevIndex = tourIndex - 1;
      listRef.current?.scrollToIndex({ index: prevIndex, animated: true });
      setTourIndex(prevIndex);
    }
  };

  const handleTourContinue = () => {
    if (tourIndex < TOUR_SLIDES.length - 1) {
      const nextIndex = tourIndex + 1;
      listRef.current?.scrollToIndex({ index: nextIndex, animated: true });
      setTourIndex(nextIndex);
      return;
    }
    setPhase('passport-identity');
  };

  const handleIdentityContinue = async () => {
    const validation = onboardingDraftSchema.safeParse(draft);
    if (!validation.success) {
      const nextErrors: { fullName?: string; username?: string; homeBase?: string } = {};
      for (const issue of validation.error.issues) {
        const key = issue.path[0];
        if (key === 'fullName' || key === 'username' || key === 'homeBase') {
          nextErrors[key] = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    await onSaveDraft(validation.data);
    setPhase('passport-style');
  };

  const renderTourPreview = (slideId: TourSlide['id']) => {
    if (slideId === 'trips') {
      return <TripsCountdownPreviewCard />;
    }
    if (slideId === 'plan') {
      return <DayPlanInteractiveCard />;
    }
    return <PassportStampsPreviewCard />;
  };

  const showBackButton = currentStep > 0;

  return (
    <ThemedView style={styles.container}>
      <SkyBackdrop height={phase === 'tour' ? 290 : 210} showPlane={phase === 'tour'} />

      <SafeAreaView style={styles.safeArea}>
        {/* Mayi-style top navigation bar */}
        <View style={styles.topBar}>
          {showBackButton ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Previous step"
              hitSlop={10}
              onPress={handleBack}
              style={[
                styles.circleIconBtn,
                {
                  backgroundColor: `${theme.surfaceCard}E8`,
                  borderColor: `${theme.border}AA`,
                },
              ]}>
              <Ionicons name="chevron-back" size={20} color={theme.primary} />
            </Pressable>
          ) : (
            <View style={styles.brandBadge}>
              <View style={[styles.brandIconCircle, { backgroundColor: theme.surfaceCard }]}>
                <Ionicons name="airplane" size={15} color={theme.primary} />
              </View>
              <ThemedText style={styles.brandText}>TARAVEL</ThemedText>
            </View>
          )}

          {/* Segmented Mayi-style capsule progress */}
          <View
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 1, max: TOTAL_STEPS, now: currentStep + 1 }}
            style={styles.progressRow}>
            {Array.from({ length: TOTAL_STEPS }).map((_, index) => {
              const active = index === currentStep;
              const completed = index < currentStep;
              return (
                <View
                  key={index}
                  style={[
                    styles.progressPill,
                    {
                      width: active ? 22 : 8,
                      backgroundColor:
                        active || completed
                          ? theme.surfaceCard
                          : 'rgba(255, 255, 255, 0.45)',
                    },
                  ]}
                />
              );
            })}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Skip onboarding"
            hitSlop={10}
            disabled={Boolean(submittingTarget)}
            onPress={() => void handleFinish('login')}
            style={[
              styles.skipPill,
              {
                backgroundColor: `${theme.surfaceCard}D9`,
              },
            ]}>
            <ThemedText style={[styles.skipText, { color: theme.primary }]}>Skip</ThemedText>
          </Pressable>
        </View>

        {phase === 'tour' ? (
          <View style={styles.tourBody}>
            <FlatList
              ref={listRef}
              data={TOUR_SLIDES}
              keyExtractor={(item) => item.id}
              horizontal
              pagingEnabled
              bounces={false}
              showsHorizontalScrollIndicator={false}
              onViewableItemsChanged={onViewableItemsChanged}
              viewabilityConfig={VIEWABILITY_CONFIG}
              getItemLayout={(_, index) => ({
                length: slideWidth,
                offset: slideWidth * index,
                index,
              })}
              style={styles.flatList}
              renderItem={({ item }) => (
                <ScrollView
                  style={{ width: slideWidth }}
                  contentContainerStyle={styles.tourSlideContent}
                  showsVerticalScrollIndicator={false}>
                  <View style={styles.tourHeadingWrap}>
                    <ThemedText style={[styles.heroTitle, { color: theme.text }]}>
                      {item.title}
                    </ThemedText>
                    <ThemedText style={[styles.heroSubtitle, { color: theme.textSecondary }]}>
                      {item.subtitle}
                    </ThemedText>
                  </View>

                  <View style={styles.previewStage}>{renderTourPreview(item.id)}</View>
                </ScrollView>
              )}
            />

            <View style={styles.footer}>
              <Button
                pill
                label={tourIndex === TOUR_SLIDES.length - 1 ? 'Build my passport' : 'Continue'}
                onPress={handleTourContinue}
              />

              <Pressable
                accessibilityRole="button"
                disabled={Boolean(submittingTarget)}
                onPress={() => void handleFinish('login')}
                style={styles.secondaryTextBtn}>
                <ThemedText type="small" themeColor="textSecondary">
                  Already have an account?{' '}
                </ThemedText>
                <ThemedText type="smallBold" style={{ color: theme.primary }}>
                  Sign in
                </ThemedText>
              </Pressable>
            </View>
          </View>
        ) : (
          <KeyboardAvoidingView
            style={styles.flexOne}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <ScrollView
              contentContainerStyle={styles.passportScrollContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}>
              {phase === 'passport-identity' ? (
                <Animated.View entering={FadeInDown.duration(260)} style={styles.passportStepWrap}>
                  <View style={styles.stepHeader}>
                    <ThemedText style={[styles.stepTitle, { color: theme.text }]}>
                      Create your passport
                    </ThemedText>
                    <ThemedText style={[styles.stepSubtitle, { color: theme.textSecondary }]}>
                      Personalize your Taravel card. You can edit any of this later.
                    </ThemedText>
                  </View>

                  <TravelerPassportCard
                    fullName={draft.fullName}
                    username={draft.username}
                    homeBase={draft.homeBase}
                    travelStyles={draft.travelStyles}
                    preferredCurrency={draft.preferredCurrency}
                    compact
                    showStamps={false}
                  />

                  <View
                    style={[
                      styles.formCard,
                      {
                        backgroundColor: theme.surfaceCard,
                        borderColor: theme.border,
                      },
                    ]}>
                    <TextField
                      label="Your name"
                      placeholder="Bea Santos"
                      autoCapitalize="words"
                      autoComplete="name"
                      textContentType="name"
                      value={draft.fullName}
                      onChangeText={(value) => {
                        setFieldErrors((prev) => ({ ...prev, fullName: undefined }));
                        setDraft((prev) => ({ ...prev, fullName: value }));
                      }}
                      error={fieldErrors.fullName}
                    />

                    <TextField
                      label="Traveler handle"
                      placeholder="beasantos"
                      autoCapitalize="none"
                      autoCorrect={false}
                      helperText="Optional. Appears as @handle on your passport."
                      value={draft.username}
                      onChangeText={(value) => {
                        setFieldErrors((prev) => ({ ...prev, username: undefined }));
                        setDraft((prev) => ({
                          ...prev,
                          username: sanitizeUsernameInput(value),
                        }));
                      }}
                      error={fieldErrors.username}
                    />

                    <HomeBaseField
                      label="Home base"
                      placeholder="Search your city (e.g. Caloocan City)"
                      value={draft.homeBase}
                      onChangeText={(value) => {
                        setFieldErrors((prev) => ({ ...prev, homeBase: undefined }));
                        setDraft((prev) => ({ ...prev, homeBase: value }));
                      }}
                      error={fieldErrors.homeBase}
                    />
                  </View>

                  <View style={styles.stepFooterActions}>
                    <Button
                      pill
                      label="Choose travel style"
                      onPress={() => void handleIdentityContinue()}
                    />
                  </View>
                </Animated.View>
              ) : (
                <Animated.View entering={FadeIn.duration(260)} style={styles.passportStepWrap}>
                  <View style={styles.stepHeader}>
                    <ThemedText style={[styles.stepTitle, { color: theme.text }]}>
                      Your travel vibe
                    </ThemedText>
                    <ThemedText style={[styles.stepSubtitle, { color: theme.textSecondary }]}>
                      Pick your travel style and home currency — your passport is ready to fly.
                    </ThemedText>
                  </View>

                  <TravelerPassportCard
                    fullName={draft.fullName}
                    username={draft.username}
                    homeBase={draft.homeBase}
                    travelStyles={draft.travelStyles}
                    preferredCurrency={draft.preferredCurrency}
                    compact
                    showStamps
                    highlightReadyStamp
                  />

                  <View
                    style={[
                      styles.formCard,
                      {
                        backgroundColor: theme.surfaceCard,
                        borderColor: theme.border,
                      },
                    ]}>
                    <View style={styles.sectionBlock}>
                      <View style={styles.sectionHeaderRow}>
                        <View style={styles.sectionHeaderText}>
                          <ThemedText type="smallBold">Travel style</ThemedText>
                          <ThemedText style={[styles.sectionHint, { color: theme.textSecondary }]}>
                            Select one or more vibes that match how you travel
                          </ThemedText>
                        </View>
                        <View
                          style={[
                            styles.selectedCountPill,
                            { backgroundColor: theme.passportBg, borderColor: theme.border },
                          ]}>
                          <ThemedText style={[styles.selectedCountText, { color: theme.primary }]}>
                            {draft.travelStyles.length} selected
                          </ThemedText>
                        </View>
                      </View>
                      <View style={styles.styleGrid}>
                        {TRAVEL_STYLE_OPTIONS.map((option) => {
                          const selected = draft.travelStyles.includes(option.value);
                          return (
                            <Pressable
                              key={option.value}
                              accessibilityRole="checkbox"
                              accessibilityState={{ checked: selected }}
                              onPress={() =>
                                setDraft((prev) => ({
                                  ...prev,
                                  travelStyles: toggleTravelStyle(prev.travelStyles, option.value),
                                }))
                              }
                              style={[
                                styles.styleCard,
                                {
                                  backgroundColor: selected
                                    ? theme.primary
                                    : theme.inputBackground,
                                  borderColor: selected ? theme.primary : theme.border,
                                },
                              ]}>
                              <View style={styles.styleCardTopRow}>
                                <ThemedText
                                  numberOfLines={1}
                                  style={[
                                    styles.styleCardTitle,
                                    { color: selected ? theme.primaryText : theme.text },
                                  ]}>
                                  {option.value}
                                </ThemedText>
                                <View
                                  style={[
                                    styles.styleCheckCircle,
                                    {
                                      backgroundColor: selected
                                        ? 'rgba(255,255,255,0.24)'
                                        : 'transparent',
                                      borderColor: selected
                                        ? 'rgba(255,255,255,0.85)'
                                        : theme.border,
                                    },
                                  ]}>
                                  {selected && (
                                    <Ionicons name="checkmark" size={11} color="#FFFFFF" />
                                  )}
                                </View>
                              </View>
                              <ThemedText
                                style={[
                                  styles.styleCardClass,
                                  {
                                    color: selected
                                      ? 'rgba(255,255,255,0.86)'
                                      : theme.textSecondary,
                                  },
                                ]}>
                                {option.travelerClass}
                              </ThemedText>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>

                    <View style={styles.sectionBlock}>
                      <ThemedText type="smallBold">Preferred currency</ThemedText>
                      <View style={styles.chipWrap}>
                        {SUPPORTED_CURRENCIES.map((currency) => {
                          const selected = draft.preferredCurrency === currency;
                          return (
                            <Pressable
                              key={currency}
                              accessibilityRole="radio"
                              accessibilityState={{ selected }}
                              onPress={() =>
                                setDraft((prev) => ({
                                  ...prev,
                                  preferredCurrency: currency,
                                }))
                              }
                              style={[
                                styles.currencyChip,
                                {
                                  backgroundColor: selected
                                    ? theme.primary
                                    : theme.pillMuted,
                                  borderColor: selected ? theme.primary : theme.border,
                                },
                              ]}>
                              <ThemedText
                                style={[
                                  styles.quickChipText,
                                  { color: selected ? theme.primaryText : theme.text },
                                ]}>
                                {currency}
                              </ThemedText>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                  </View>

                  <View style={styles.stepFooterActions}>
                    <Button
                      pill
                      label="Create my account"
                      loading={submittingTarget === 'register'}
                      disabled={submittingTarget === 'login'}
                      onPress={() => void handleFinish('register')}
                    />
                    <Button
                      pill
                      variant="secondary"
                      label="I already have an account"
                      loading={submittingTarget === 'login'}
                      disabled={submittingTarget === 'register'}
                      onPress={() => void handleFinish('login')}
                    />
                  </View>
                </Animated.View>
              )}
            </ScrollView>
          </KeyboardAvoidingView>
        )}
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
  },
  safeArea: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  flexOne: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.two,
    gap: Spacing.three,
  },
  brandBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  brandIconCircle: {
    width: 30,
    height: 30,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  circleIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  progressPill: {
    height: 7,
    borderRadius: 999,
  },
  skipPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
  },
  skipText: {
    fontSize: 13,
    fontWeight: '700',
  },
  tourBody: {
    flex: 1,
  },
  flatList: {
    flex: 1,
  },
  tourSlideContent: {
    flexGrow: 1,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.three,
    justifyContent: 'space-between',
    gap: Spacing.four,
  },
  tourHeadingWrap: {
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.two,
  },
  heroTitle: {
    fontSize: 30,
    lineHeight: 36,
    fontWeight: '800',
    textAlign: 'center',
    letterSpacing: -0.5,
  },
  heroSubtitle: {
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    maxWidth: 340,
  },
  previewStage: {
    flex: 1,
    justifyContent: 'center',
  },
  footer: {
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.four,
    gap: Spacing.three,
  },
  secondaryTextBtn: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 4,
  },
  passportScrollContent: {
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.five,
  },
  passportStepWrap: {
    gap: Spacing.three + 2,
  },
  stepHeader: {
    gap: 4,
  },
  stepTitle: {
    fontSize: 26,
    lineHeight: 32,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  stepSubtitle: {
    fontSize: 14,
    lineHeight: 20,
  },
  formCard: {
    borderRadius: 22,
    borderWidth: 1,
    padding: Spacing.four - 4,
    gap: Spacing.three,
  },
  sectionBlock: {
    gap: Spacing.two + 2,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  sectionHeaderText: {
    flex: 1,
    gap: 2,
  },
  sectionHint: {
    fontSize: 12,
    lineHeight: 16,
  },
  selectedCountPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  selectedCountText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '800',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  currencyChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  quickChipText: {
    fontSize: 13,
    fontWeight: '700',
  },
  styleGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  styleCard: {
    width: '48.5%',
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: Spacing.three - 4,
    paddingVertical: Spacing.two + 3,
    gap: 3,
  },
  styleCardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  styleCheckCircle: {
    width: 18,
    height: 18,
    borderRadius: 999,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  styleCardTitle: {
    flex: 1,
    fontSize: 13,
    fontWeight: '800',
  },
  styleCardClass: {
    fontSize: 11,
    fontWeight: '600',
  },
  stepFooterActions: {
    gap: Spacing.two + 2,
  },
});
