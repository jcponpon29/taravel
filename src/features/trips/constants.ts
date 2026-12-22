import type { TripCoverTheme } from '../../types/database';

export type TripStatusFilter = 'all' | 'upcoming' | 'ongoing' | 'past';

export interface TripThemeSwatch {
  id: TripCoverTheme;
  label: string;
  accentLight: string;
  accentDark: string;
  cardBgLight: string;
  cardBgDark: string;
  tapeLight: string;
  tapeDark: string;
}

export const TRIP_COVER_THEMES: readonly TripThemeSwatch[] = [
  {
    id: 'sky',
    label: 'Sky',
    accentLight: '#0A7CFF',
    accentDark: '#3B9BFF',
    cardBgLight: '#F3F8FF',
    cardBgDark: '#101B2E',
    tapeLight: 'rgba(10, 124, 255, 0.24)',
    tapeDark: 'rgba(59, 155, 255, 0.32)',
  },
  {
    id: 'lagoon',
    label: 'Lagoon',
    accentLight: '#0F8A7B',
    accentDark: '#2DD4BF',
    cardBgLight: '#EFFAF7',
    cardBgDark: '#0D2223',
    tapeLight: 'rgba(15, 138, 123, 0.24)',
    tapeDark: 'rgba(45, 212, 191, 0.30)',
  },
  {
    id: 'sunset',
    label: 'Sunset',
    accentLight: '#EA580C',
    accentDark: '#FB923C',
    cardBgLight: '#FFF6F0',
    cardBgDark: '#271710',
    tapeLight: 'rgba(234, 88, 12, 0.22)',
    tapeDark: 'rgba(251, 146, 60, 0.30)',
  },
  {
    id: 'blossom',
    label: 'Blossom',
    accentLight: '#DB2777',
    accentDark: '#F472B6',
    cardBgLight: '#FFF2F8',
    cardBgDark: '#271220',
    tapeLight: 'rgba(219, 39, 119, 0.22)',
    tapeDark: 'rgba(244, 114, 182, 0.30)',
  },
  {
    id: 'sand',
    label: 'Sand',
    accentLight: '#B45309',
    accentDark: '#FBBF24',
    cardBgLight: '#FFFBEB',
    cardBgDark: '#241C0E',
    tapeLight: 'rgba(180, 83, 9, 0.22)',
    tapeDark: 'rgba(251, 191, 36, 0.30)',
  },
  {
    id: 'forest',
    label: 'Forest',
    accentLight: '#15803D',
    accentDark: '#4ADE80',
    cardBgLight: '#F0FDF4',
    cardBgDark: '#0F2418',
    tapeLight: 'rgba(21, 128, 61, 0.22)',
    tapeDark: 'rgba(74, 222, 128, 0.28)',
  },
] as const;

export const TRIP_COVER_EMOJIS: readonly string[] = [
  '✈️',
  '🏝️',
  '🌊',
  '🏔️',
  '🏙️',
  '🍜',
  '🌸',
  '🎒',
  '🚗',
  '📸',
  '⛺',
  '🌅',
] as const;

export interface QuickStartDestination {
  title: string;
  destination: string;
  region: string;
  country: string;
  emoji: string;
  theme: TripCoverTheme;
  defaultDays: number;
}

export const QUICK_START_DESTINATIONS: readonly QuickStartDestination[] = [
  {
    title: 'Siargao surf week',
    destination: 'Siargao',
    region: 'Surigao del Norte',
    country: 'Philippines',
    emoji: '🌊',
    theme: 'lagoon',
    defaultDays: 5,
  },
  {
    title: 'Palawan island escape',
    destination: 'El Nido',
    region: 'Palawan',
    country: 'Philippines',
    emoji: '🏝️',
    theme: 'sky',
    defaultDays: 4,
  },
  {
    title: 'Tokyo in spring',
    destination: 'Tokyo',
    region: 'Kanto',
    country: 'Japan',
    emoji: '🌸',
    theme: 'blossom',
    defaultDays: 6,
  },
  {
    title: 'Boracay sunset break',
    destination: 'Boracay',
    region: 'Aklan',
    country: 'Philippines',
    emoji: '🌅',
    theme: 'sunset',
    defaultDays: 4,
  },
  {
    title: 'Seoul food & cafés',
    destination: 'Seoul',
    region: 'Capital Area',
    country: 'South Korea',
    emoji: '🍜',
    theme: 'sand',
    defaultDays: 5,
  },
  {
    title: 'Baguio pine weekend',
    destination: 'Baguio',
    region: 'Benguet',
    country: 'Philippines',
    emoji: '🏔️',
    theme: 'forest',
    defaultDays: 3,
  },
] as const;

export function getTripThemeSwatch(themeId: TripCoverTheme | string | null | undefined): TripThemeSwatch {
  return TRIP_COVER_THEMES.find((item) => item.id === themeId) ?? TRIP_COVER_THEMES[0];
}
