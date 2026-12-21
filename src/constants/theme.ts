/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://unistyl.es/), etc.
 */

import '@/global.css';

import { Platform } from 'react-native';

export const Colors = {
  light: {
    text: '#0F172A',
    background: '#FFFFFF',
    backgroundElement: '#F3F5F9',
    backgroundSelected: '#E4EAF2',
    textSecondary: '#64748B',
    primary: '#0A7CFF',
    primaryPressed: '#0062D6',
    primaryText: '#FFFFFF',
    border: '#DFE5EE',
    inputBackground: '#F7F9FC',
    error: '#C62828',
    errorBackground: '#FDECEC',
    success: '#1B5E20',
    successBackground: '#E8F5E9',
    warning: '#8A5300',
    warningBackground: '#FFF4E0',
    skyTop: '#60BDFF',
    skyMid: '#9FD6FF',
    skyBottom: '#FFFFFF',
    surfaceCard: '#FFFFFF',
    pillMuted: '#EEF2F8',
    passportBg: '#F9FBFF',
    passportBorder: '#1668E3',
    passportInk: '#123B7A',
    passportStampRed: '#D9383A',
    passportStampTeal: '#0F8A7B',
    passportStampAmber: '#D97706',
  },
  dark: {
    text: '#F8FAFC',
    background: '#050912',
    backgroundElement: '#141B29',
    backgroundSelected: '#1E293B',
    textSecondary: '#94A3B8',
    primary: '#3B9BFF',
    primaryPressed: '#1F83EB',
    primaryText: '#FFFFFF',
    border: '#263247',
    inputBackground: '#0E1522',
    error: '#FF6B6B',
    errorBackground: '#3A1919',
    success: '#66BB6A',
    successBackground: '#17301B',
    warning: '#FFB74D',
    warningBackground: '#38270D',
    skyTop: '#0B3B78',
    skyMid: '#0A244A',
    skyBottom: '#050912',
    surfaceCard: '#111827',
    pillMuted: '#1B2538',
    passportBg: '#0F172A',
    passportBorder: '#3B82F6',
    passportInk: '#93C5FD',
    passportStampRed: '#F87171',
    passportStampTeal: '#2DD4BF',
    passportStampAmber: '#FBBF24',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
