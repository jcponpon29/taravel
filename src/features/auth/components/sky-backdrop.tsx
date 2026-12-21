import { Ionicons } from '@expo/vector-icons';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { useTheme } from '@/hooks/use-theme';

export interface SkyBackdropProps {
  /** Compact height used on passport form steps vs taller hero sky on tour slides */
  height?: number;
  /** Shows a softly gliding airplane silhouette in the sky */
  showPlane?: boolean;
}

function CloudShape({ scale = 1, opacity = 0.72 }: { scale?: number; opacity?: number }) {
  return (
    <View style={[styles.cloudCluster, { transform: [{ scale }], opacity }]}>
      <View style={[styles.cloudPuff, styles.cloudLeft]} />
      <View style={[styles.cloudPuff, styles.cloudCenter]} />
      <View style={[styles.cloudPuff, styles.cloudRight]} />
      <View style={styles.cloudBase} />
    </View>
  );
}

export function SkyBackdrop({ height = 270, showPlane = true }: SkyBackdropProps) {
  const theme = useTheme();
  const cloudDrift = useSharedValue(0);
  const planeFloat = useSharedValue(0);

  useEffect(() => {
    cloudDrift.value = withRepeat(
      withSequence(
        withTiming(14, { duration: 4800, easing: Easing.inOut(Easing.sin) }),
        withTiming(-10, { duration: 5200, easing: Easing.inOut(Easing.sin) })
      ),
      -1,
      true
    );

    planeFloat.value = withRepeat(
      withSequence(
        withTiming(-5, { duration: 2400, easing: Easing.inOut(Easing.sin) }),
        withTiming(5, { duration: 2400, easing: Easing.inOut(Easing.sin) })
      ),
      -1,
      true
    );
  }, [cloudDrift, planeFloat]);

  const leftCloudStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: cloudDrift.value }],
  }));

  const rightCloudStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -cloudDrift.value * 0.8 }],
  }));

  const planeStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: planeFloat.value },
      { translateX: cloudDrift.value * 0.35 },
      { rotate: '-18deg' },
    ],
  }));

  return (
    <View
      pointerEvents="none"
      style={[
        styles.skyContainer,
        {
          height,
          backgroundColor: theme.skyTop,
          experimental_backgroundImage: `linear-gradient(180deg, ${theme.skyTop} 0%, ${theme.skyMid} 52%, ${theme.skyBottom} 100%)`,
        },
      ]}>
      <Animated.View style={[styles.cloudLeftWrap, leftCloudStyle]}>
        <CloudShape scale={1.1} opacity={0.42} />
      </Animated.View>

      <Animated.View style={[styles.cloudRightWrap, rightCloudStyle]}>
        <CloudShape scale={0.95} opacity={0.36} />
      </Animated.View>

      <Animated.View style={[styles.cloudBottomWrap, leftCloudStyle]}>
        <CloudShape scale={1.35} opacity={0.28} />
      </Animated.View>

      {showPlane && (
        <Animated.View style={[styles.planeBadge, planeStyle]}>
          <View style={styles.contrail} />
          <Ionicons name="airplane" size={26} color="rgba(255,255,255,0.92)" />
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  skyContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    overflow: 'hidden',
  },
  cloudLeftWrap: {
    position: 'absolute',
    top: 28,
    left: -24,
  },
  cloudRightWrap: {
    position: 'absolute',
    top: 64,
    right: -18,
  },
  cloudBottomWrap: {
    position: 'absolute',
    bottom: 24,
    left: '26%',
  },
  cloudCluster: {
    width: 150,
    height: 58,
    position: 'relative',
  },
  cloudPuff: {
    position: 'absolute',
    backgroundColor: '#FFFFFF',
    borderRadius: 999,
  },
  cloudLeft: {
    width: 48,
    height: 48,
    left: 14,
    bottom: 8,
  },
  cloudCenter: {
    width: 66,
    height: 66,
    left: 42,
    bottom: 10,
  },
  cloudRight: {
    width: 44,
    height: 44,
    right: 16,
    bottom: 8,
  },
  cloudBase: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 6,
    height: 28,
    backgroundColor: '#FFFFFF',
    borderRadius: 999,
  },
  planeBadge: {
    position: 'absolute',
    top: 56,
    right: 34,
    flexDirection: 'row',
    alignItems: 'center',
  },
  contrail: {
    width: 42,
    height: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.45)',
    marginRight: -4,
  },
});
