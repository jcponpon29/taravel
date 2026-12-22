import type { ItineraryCategory } from '../../types/database';

export interface ItineraryCategoryMeta {
  id: ItineraryCategory;
  label: string;
  icon:
    | 'airplane-outline'
    | 'bed-outline'
    | 'restaurant-outline'
    | 'sparkles-outline'
    | 'car-outline'
    | 'camera-outline'
    | 'bag-handle-outline'
    | 'bookmark-outline';
  accentLight: string;
  accentDark: string;
  pillBgLight: string;
  pillBgDark: string;
}

export const ITINERARY_CATEGORIES: readonly ItineraryCategoryMeta[] = [
  {
    id: 'activity',
    label: 'Activity',
    icon: 'sparkles-outline',
    accentLight: '#0A7CFF',
    accentDark: '#3B9BFF',
    pillBgLight: '#EAF3FF',
    pillBgDark: '#12253E',
  },
  {
    id: 'flight',
    label: 'Flight',
    icon: 'airplane-outline',
    accentLight: '#2563EB',
    accentDark: '#60A5FA',
    pillBgLight: '#EFF4FF',
    pillBgDark: '#152340',
  },
  {
    id: 'stay',
    label: 'Stay',
    icon: 'bed-outline',
    accentLight: '#7C3AED',
    accentDark: '#A78BFA',
    pillBgLight: '#F4EEFF',
    pillBgDark: '#23193B',
  },
  {
    id: 'food',
    label: 'Food',
    icon: 'restaurant-outline',
    accentLight: '#EA580C',
    accentDark: '#FB923C',
    pillBgLight: '#FFF2EB',
    pillBgDark: '#2F1B12',
  },
  {
    id: 'sightseeing',
    label: 'Sight',
    icon: 'camera-outline',
    accentLight: '#0F8A7B',
    accentDark: '#2DD4BF',
    pillBgLight: '#EAF9F6',
    pillBgDark: '#112929',
  },
  {
    id: 'transport',
    label: 'Transit',
    icon: 'car-outline',
    accentLight: '#0284C7',
    accentDark: '#38BDF8',
    pillBgLight: '#EBF7FF',
    pillBgDark: '#112736',
  },
  {
    id: 'shopping',
    label: 'Shop',
    icon: 'bag-handle-outline',
    accentLight: '#DB2777',
    accentDark: '#F472B6',
    pillBgLight: '#FFF0F7',
    pillBgDark: '#2F1525',
  },
  {
    id: 'other',
    label: 'Other',
    icon: 'bookmark-outline',
    accentLight: '#475569',
    accentDark: '#94A3B8',
    pillBgLight: '#EEF2F8',
    pillBgDark: '#1C2434',
  },
] as const;

export const QUICK_TIME_PRESETS: readonly { label: string; value: string }[] = [
  { label: '7:00 AM', value: '07:00' },
  { label: '9:00 AM', value: '09:00' },
  { label: '12:00 PM', value: '12:00' },
  { label: '3:00 PM', value: '15:00' },
  { label: '6:00 PM', value: '18:00' },
  { label: '8:00 PM', value: '20:00' },
] as const;

export interface QuickStopTemplate {
  label: string;
  title: string;
  category: ItineraryCategory;
  startTime: string;
}

export const QUICK_STOP_TEMPLATES: readonly QuickStopTemplate[] = [
  { label: '✈️ Flight', title: 'Departure flight', category: 'flight', startTime: '09:00' },
  { label: '🏨 Check-in', title: 'Hotel check-in', category: 'stay', startTime: '15:00' },
  { label: '🍜 Local meal', title: 'Try local favorite spot', category: 'food', startTime: '12:30' },
  { label: '🌅 Sunset spot', title: 'Sunset viewing', category: 'sightseeing', startTime: '17:30' },
] as const;

export function getItineraryCategoryMeta(
  category: ItineraryCategory | string | null | undefined
): ItineraryCategoryMeta {
  return ITINERARY_CATEGORIES.find((item) => item.id === category) ?? ITINERARY_CATEGORIES[0];
}
