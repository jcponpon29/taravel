import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Pressable, StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { useAuthStore } from '@/stores/auth-store';
import { useSyncStore } from '@/stores/sync-store';

export function SyncStatusPill() {
  const theme = useTheme();
  const isOnline = useAuthStore((state) => state.isOnline);
  const isSyncing = useSyncStore((state) => state.isSyncing);
  const pendingCount = useSyncStore((state) => state.pendingCount);
  const conflictCount = useSyncStore((state) => state.conflictCount);
  const syncDriver = useSyncStore((state) => state.syncDriver);
  const powerSyncConnected = useSyncStore((state) => state.powerSyncConnected);
  const powerSyncDownloading = useSyncStore((state) => state.powerSyncDownloading);
  const powerSyncUploading = useSyncStore((state) => state.powerSyncUploading);
  const openSyncCenter = useSyncStore((state) => state.openSyncCenter);

  const activelySyncing = isSyncing || powerSyncDownloading || powerSyncUploading;

  let label =
    syncDriver === 'powersync' && powerSyncConnected ? 'Live sync' : 'Offline ready';
  let icon:
    | 'cloud-done-outline'
    | 'cloud-offline-outline'
    | 'cloud-upload-outline'
    | 'alert-circle-outline' = 'cloud-done-outline';
  let tint: string = theme.primary;
  let bg: string = theme.pillMuted;

  if (conflictCount > 0) {
    label = `${conflictCount} conflict${conflictCount === 1 ? '' : 's'}`;
    icon = 'alert-circle-outline';
    tint = theme.error;
    bg = theme.errorBackground;
  } else if (!isOnline) {
    label = pendingCount > 0 ? `Offline · ${pendingCount} queued` : 'Offline mode';
    icon = 'cloud-offline-outline';
    tint = theme.warning;
    bg = theme.warningBackground;
  } else if (activelySyncing) {
    label = 'Syncing…';
    tint = theme.primary;
    bg = theme.pillMuted;
  } else if (pendingCount > 0) {
    label = `${pendingCount} queued`;
    icon = 'cloud-upload-outline';
    tint = theme.warning;
    bg = theme.warningBackground;
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Sync status: ${label}. Tap to open Offline and Sync Center.`}
      onPress={openSyncCenter}
      style={({ pressed }) => [
        styles.pill,
        { backgroundColor: bg, opacity: pressed ? 0.8 : 1 },
      ]}>
      {activelySyncing && conflictCount === 0 && isOnline ? (
        <ActivityIndicator size="small" color={tint} style={styles.spinner} />
      ) : (
        <Ionicons name={icon} size={13} color={tint} />
      )}
      <ThemedText style={[styles.text, { color: tint }]}>{label}</ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  spinner: {
    transform: [{ scale: 0.7 }],
  },
  text: {
    fontSize: 12,
    fontWeight: '700',
  },
});
