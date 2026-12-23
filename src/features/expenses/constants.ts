import type {
  ExpenseCategory,
  ExpenseSplitType,
  PaymentMethod,
} from '../../types/database';

export interface ExpenseCategoryMeta {
  id: ExpenseCategory;
  label: string;
  shortLabel: string;
  emoji: string;
  icon:
    | 'restaurant-outline'
    | 'bed-outline'
    | 'car-outline'
    | 'airplane-outline'
    | 'sparkles-outline'
    | 'bag-handle-outline'
    | 'medkit-outline'
    | 'receipt-outline';
  accentLight: string;
  accentDark: string;
  pillBgLight: string;
  pillBgDark: string;
  smartSharePct: number;
}

export const EXPENSE_CATEGORIES: readonly ExpenseCategoryMeta[] = [
  {
    id: 'food',
    label: 'Food & Dining',
    shortLabel: 'Food',
    emoji: '🍜',
    icon: 'restaurant-outline',
    accentLight: '#EA580C',
    accentDark: '#FB923C',
    pillBgLight: '#FFF2EB',
    pillBgDark: '#2F1B12',
    smartSharePct: 25,
  },
  {
    id: 'stay',
    label: 'Accommodation',
    shortLabel: 'Stay',
    emoji: '🏨',
    icon: 'bed-outline',
    accentLight: '#7C3AED',
    accentDark: '#A78BFA',
    pillBgLight: '#F4EEFF',
    pillBgDark: '#23193B',
    smartSharePct: 28,
  },
  {
    id: 'transport',
    label: 'Transport',
    shortLabel: 'Transit',
    emoji: '🚐',
    icon: 'car-outline',
    accentLight: '#0284C7',
    accentDark: '#38BDF8',
    pillBgLight: '#EBF7FF',
    pillBgDark: '#112736',
    smartSharePct: 12,
  },
  {
    id: 'flights',
    label: 'Flights & Ferries',
    shortLabel: 'Flights',
    emoji: '✈️',
    icon: 'airplane-outline',
    accentLight: '#2563EB',
    accentDark: '#60A5FA',
    pillBgLight: '#EFF4FF',
    pillBgDark: '#152340',
    smartSharePct: 15,
  },
  {
    id: 'activities',
    label: 'Tours & Activities',
    shortLabel: 'Tours',
    emoji: '🏝️',
    icon: 'sparkles-outline',
    accentLight: '#0F8A7B',
    accentDark: '#2DD4BF',
    pillBgLight: '#EAF9F6',
    pillBgDark: '#112929',
    smartSharePct: 10,
  },
  {
    id: 'shopping',
    label: 'Pasalubong & Shop',
    shortLabel: 'Shop',
    emoji: '🛍️',
    icon: 'bag-handle-outline',
    accentLight: '#DB2777',
    accentDark: '#F472B6',
    pillBgLight: '#FFF0F7',
    pillBgDark: '#2F1525',
    smartSharePct: 5,
  },
  {
    id: 'essentials',
    label: 'Essentials & Fees',
    shortLabel: 'Fees',
    emoji: '🧴',
    icon: 'medkit-outline',
    accentLight: '#D97706',
    accentDark: '#FBBF24',
    pillBgLight: '#FFF8EB',
    pillBgDark: '#2F230E',
    smartSharePct: 3,
  },
  {
    id: 'other',
    label: 'Other',
    shortLabel: 'Other',
    emoji: '🧾',
    icon: 'receipt-outline',
    accentLight: '#475569',
    accentDark: '#94A3B8',
    pillBgLight: '#EEF2F8',
    pillBgDark: '#1C2434',
    smartSharePct: 2,
  },
] as const;

export interface PaymentMethodMeta {
  id: PaymentMethod;
  label: string;
  shortLabel: string;
  icon: 'cash-outline' | 'card-outline' | 'phone-portrait-outline' | 'business-outline';
}

export const PAYMENT_METHODS: readonly PaymentMethodMeta[] = [
  { id: 'cash', label: 'Cash', shortLabel: 'Cash', icon: 'cash-outline' },
  { id: 'ewallet', label: 'GCash / E-Wallet', shortLabel: 'E-Wallet', icon: 'phone-portrait-outline' },
  { id: 'card', label: 'Card', shortLabel: 'Card', icon: 'card-outline' },
  { id: 'bank', label: 'Bank Transfer', shortLabel: 'Bank', icon: 'business-outline' },
] as const;

export interface SplitModeMeta {
  id: ExpenseSplitType;
  label: string;
  subtitle: string;
}

export const SPLIT_MODES: readonly SplitModeMeta[] = [
  { id: 'equal', label: 'Equal', subtitle: 'Split evenly' },
  { id: 'exact', label: 'Exact', subtitle: 'Custom amounts' },
  { id: 'percentage', label: 'Percent', subtitle: 'By % share' },
  { id: 'shares', label: 'Shares', subtitle: 'By weight (1x, 2x)' },
] as const;

export const PARTICIPANT_AVATAR_EMOJIS = [
  '🧳',
  '🌴',
  '🧭',
  '📸',
  '🏄',
  '🍜',
  '✈️',
  '🌅',
  '🕶️',
  '🎒',
] as const;

export const PARTICIPANT_AVATAR_COLORS = [
  '#0A7CFF',
  '#0F8A7B',
  '#EA580C',
  '#7C3AED',
  '#DB2777',
  '#D97706',
  '#2563EB',
  '#059669',
] as const;

export function getExpenseCategoryMeta(
  category: ExpenseCategory | string | null | undefined
): ExpenseCategoryMeta {
  return EXPENSE_CATEGORIES.find((entry) => entry.id === category) ?? EXPENSE_CATEGORIES[0];
}

export function getPaymentMethodMeta(
  method: PaymentMethod | string | null | undefined
): PaymentMethodMeta {
  return PAYMENT_METHODS.find((entry) => entry.id === method) ?? PAYMENT_METHODS[0];
}

export function pickParticipantAvatar(index: number): { emoji: string; color: string } {
  const safeIdx = Math.abs(index);
  return {
    emoji: PARTICIPANT_AVATAR_EMOJIS[safeIdx % PARTICIPANT_AVATAR_EMOJIS.length],
    color: PARTICIPANT_AVATAR_COLORS[safeIdx % PARTICIPANT_AVATAR_COLORS.length],
  };
}
