import type { TripCoverTheme } from '../../types/database';

export type AiStudioMode = 'chat' | 'itinerary' | 'destinations' | 'budget';
export type AiTravelPace = 'relaxed' | 'balanced' | 'packed';
export type AiDestinationScope = 'philippines' | 'southeast_asia' | 'east_asia' | 'anywhere';
export type AiComfortTier = 'backpacker' | 'smart_value' | 'comfort' | 'luxury';
export type AiBudgetFeasibility = 'comfortable' | 'tight' | 'stretch' | 'over_budget';

export interface AiModeTabMeta {
  id: AiStudioMode;
  label: string;
  shortLabel: string;
  emoji: string;
  subtitle: string;
}

export const AI_MODE_TABS: readonly AiModeTabMeta[] = [
  {
    id: 'chat',
    label: 'Chat',
    shortLabel: 'Chat',
    emoji: '💬',
    subtitle: 'Ask Mayi Buddy anything about routes, food & tips',
  },
  {
    id: 'itinerary',
    label: 'Itinerary',
    shortLabel: 'Itinerary',
    emoji: '🗓️',
    subtitle: 'Generate day-by-day plans & add straight to your trip',
  },
  {
    id: 'destinations',
    label: 'Destinations',
    shortLabel: 'Picks',
    emoji: '🧭',
    subtitle: 'Matched getaways tailored to your vibe & passport',
  },
  {
    id: 'budget',
    label: 'Budget',
    shortLabel: 'Budget',
    emoji: '💰',
    subtitle: 'Smart category caps, savings tips & cost checks',
  },
] as const;

export interface AiVibeOption {
  id: string;
  label: string;
  emoji: string;
}

export const AI_TRAVEL_VIBES: readonly AiVibeOption[] = [
  { id: 'beach', label: 'Beaches', emoji: '🏝️' },
  { id: 'food', label: 'Food & Cafés', emoji: '🍜' },
  { id: 'nature', label: 'Nature', emoji: '🌿' },
  { id: 'culture', label: 'Culture', emoji: '🏛️' },
  { id: 'adventure', label: 'Adventure', emoji: '🏄' },
  { id: 'hidden_gems', label: 'Hidden Gems', emoji: '💎' },
  { id: 'city', label: 'City & Shop', emoji: '🏙️' },
  { id: 'family', label: 'Family', emoji: '👨‍👩‍👧' },
] as const;

export const AI_PACE_OPTIONS: readonly {
  id: AiTravelPace;
  label: string;
  subtitle: string;
  stopsPerDay: string;
}[] = [
  { id: 'relaxed', label: 'Relaxed', subtitle: 'Slow mornings & cafés', stopsPerDay: '3/day' },
  { id: 'balanced', label: 'Balanced', subtitle: 'Icons + breathing room', stopsPerDay: '4/day' },
  { id: 'packed', label: 'Packed', subtitle: 'Max sights sun-up to night', stopsPerDay: '5/day' },
] as const;

export const AI_DESTINATION_SCOPES: readonly {
  id: AiDestinationScope;
  label: string;
  emoji: string;
}[] = [
  { id: 'philippines', label: 'Philippines', emoji: '🇵🇭' },
  { id: 'southeast_asia', label: 'SE Asia', emoji: '🌴' },
  { id: 'east_asia', label: 'East Asia', emoji: '🌸' },
  { id: 'anywhere', label: 'Anywhere', emoji: '🌍' },
] as const;

export const AI_COMFORT_TIERS: readonly {
  id: AiComfortTier;
  label: string;
  subtitle: string;
  emoji: string;
  dailyPhpPerPerson: number;
}[] = [
  {
    id: 'backpacker',
    label: 'Backpacker',
    subtitle: 'Hostels, local eateries & buses',
    emoji: '🎒',
    dailyPhpPerPerson: 1800,
  },
  {
    id: 'smart_value',
    label: 'Smart Value',
    subtitle: 'Boutique stays & local favorites',
    emoji: '✨',
    dailyPhpPerPerson: 3600,
  },
  {
    id: 'comfort',
    label: 'Comfort',
    subtitle: '4-star resorts & private transfers',
    emoji: '🛎️',
    dailyPhpPerPerson: 6800,
  },
  {
    id: 'luxury',
    label: 'Luxury',
    subtitle: 'Top resorts & curated dining',
    emoji: '🥂',
    dailyPhpPerPerson: 13500,
  },
] as const;

export const AI_TRAVEL_MONTHS: readonly string[] = [
  'Flexible',
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export const AI_QUICK_DESTINATIONS: readonly {
  label: string;
  destination: string;
  emoji: string;
  theme: TripCoverTheme;
}[] = [
  { label: 'Siargao', destination: 'Siargao, Surigao del Norte', emoji: '🌊', theme: 'lagoon' },
  { label: 'El Nido', destination: 'El Nido, Palawan', emoji: '🏝️', theme: 'sky' },
  { label: 'Baguio', destination: 'Baguio, Benguet', emoji: '🏔️', theme: 'forest' },
  { label: 'Boracay', destination: 'Boracay, Aklan', emoji: '🌅', theme: 'sunset' },
  { label: 'Cebu', destination: 'Cebu & Moalboal', emoji: '🐢', theme: 'lagoon' },
  { label: 'Bohol', destination: 'Panglao & Chocolate Hills, Bohol', emoji: '🌿', theme: 'forest' },
  { label: 'Tokyo', destination: 'Tokyo, Japan', emoji: '🌸', theme: 'blossom' },
  { label: 'Seoul', destination: 'Seoul, South Korea', emoji: '🍜', theme: 'sand' },
] as const;

export const AI_CHAT_STARTERS: readonly {
  label: string;
  prompt: string;
  emoji: string;
}[] = [
  {
    emoji: '🏝️',
    label: 'Best PH beach for 4 days',
    prompt: 'What is the best Philippine beach destination for a 4-day trip under ₱18,000 per person?',
  },
  {
    emoji: '🍜',
    label: 'Local food spots to try',
    prompt: 'Give me the top local dishes and must-try food spots for my upcoming trip.',
  },
  {
    emoji: '💰',
    label: 'Stretch my trip budget',
    prompt: 'How can I save money on stays, transport, and tours without missing the best experiences?',
  },
  {
    emoji: '🧳',
    label: 'Smart packing checklist',
    prompt: 'Create a practical packing checklist tailored to Philippine island weather and ferry hops.',
  },
] as const;

export const AI_DAY_PRESETS = [2, 3, 4, 5, 7, 10] as const;
