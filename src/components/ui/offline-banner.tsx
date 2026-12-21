import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuthStore } from '@/stores/auth-store';

export interface OfflineBannerProps {
  message?: string;
}

export function OfflineBanner({
  message = 'You are offline. Cloud sync and sign-in features require an internet connection.',
}: OfflineBannerProps) {
  const isOnline = useAuthStore((state) => state.isOnline);
  const theme = useTheme();

  if (isOnline) {
    return null;
  }

  return (
    <View
      accessibilityRole="alert"
      style={[
        styles.banner,
        {
          backgroundColor: theme.warningBackground,
          borderColor: theme.warning,
        },
      ]}>
      <ThemedText type="small" style={{ color: theme.warning }}>
        {message}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
});
