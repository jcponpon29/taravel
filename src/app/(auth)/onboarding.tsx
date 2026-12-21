import { OnboardingCarousel } from '@/features/auth/components/onboarding-carousel';
import { useAuthStore } from '@/stores/auth-store';

export default function OnboardingScreen() {
  const onboardingDraft = useAuthStore((state) => state.onboardingDraft);
  const saveOnboardingDraft = useAuthStore((state) => state.saveOnboardingDraft);
  const completeOnboarding = useAuthStore((state) => state.completeOnboarding);

  return (
    <OnboardingCarousel
      initialDraft={onboardingDraft}
      onSaveDraft={saveOnboardingDraft}
      onComplete={completeOnboarding}
    />
  );
}
