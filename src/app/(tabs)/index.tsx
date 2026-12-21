import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AnimatedIcon } from '@/components/animated-icon';
import { HintRow } from '@/components/hint-row';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { OfflineBanner } from '@/components/ui/offline-banner';
import { WebBadge } from '@/components/web-badge';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { useProfileQuery } from '@/features/profile/hooks/use-profile';
import { useAuthStore } from '@/stores/auth-store';

export default function HomeScreen() {
  const user = useAuthStore((state) => state.user);
  const isOnline = useAuthStore((state) => state.isOnline);
  const profileQuery = useProfileQuery();

  const metadataName =
    typeof user?.user_metadata?.full_name === 'string' ? user.user_metadata.full_name : null;
  const travelerName =
    profileQuery.data?.full_name || metadataName || user?.email?.split('@')[0] || 'Traveler';

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}>
          <OfflineBanner message="You are offline. Saved trips and local data remain accessible." />

          <View style={styles.heroSection}>
            <AnimatedIcon />
            <ThemedText type="subtitle" style={styles.title}>
              Welcome, {travelerName}
            </ThemedText>
            <ThemedText themeColor="textSecondary" style={styles.subtitle}>
              Your offline-first travel companion is ready for Sprint 2 and beyond.
            </ThemedText>
          </View>

          <ThemedView type="backgroundElement" style={styles.statusCard}>
            <HintRow
              title="Account"
              hint={<ThemedText type="small">{user?.email ?? 'Signed in'}</ThemedText>}
            />
            <HintRow
              title="Currency"
              hint={
                <ThemedText type="smallBold">
                  {profileQuery.data?.preferred_currency ?? 'USD'}
                </ThemedText>
              }
            />
            <HintRow
              title="Connection"
              hint={
                <ThemedText type="smallBold">{isOnline ? 'Online' : 'Offline mode'}</ThemedText>
              }
            />
          </ThemedView>

          {Platform.OS === 'web' && <WebBadge />}
        </ScrollView>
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
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: Spacing.four,
    paddingTop: Platform.OS === 'web' ? Spacing.six : Spacing.four,
    paddingBottom: BottomTabInset + Spacing.four,
    gap: Spacing.four,
    justifyContent: 'center',
  },
  heroSection: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
    gap: Spacing.three,
  },
  title: {
    textAlign: 'center',
  },
  subtitle: {
    textAlign: 'center',
    maxWidth: 320,
  },
  statusCard: {
    gap: Spacing.three,
    alignSelf: 'stretch',
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.four,
    borderRadius: Spacing.four,
  },
});
