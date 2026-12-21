export {
  SUPPORTED_CURRENCIES,
  TRAVEL_STYLES,
  type SupportedCurrency,
  type TravelStyle,
} from '@/features/auth/passport-utils';

export type Profile = {
  id: string;
  username: string | null;
  full_name: string | null;
  avatar_url: string | null;
  preferred_currency: string;
  home_base: string | null;
  travel_style: string | null;
  travel_styles: string[] | null;
  passport_number: string | null;
  onboarding_completed: boolean;
  created_at: string;
  updated_at: string;
};

export type ProfileInsert = {
  id: string;
  username?: string | null;
  full_name?: string | null;
  avatar_url?: string | null;
  preferred_currency?: string;
  home_base?: string | null;
  travel_style?: string | null;
  travel_styles?: string[] | null;
  passport_number?: string | null;
  onboarding_completed?: boolean;
  created_at?: string;
  updated_at?: string;
};

export type ProfileUpdate = {
  username?: string | null;
  full_name?: string | null;
  avatar_url?: string | null;
  preferred_currency?: string;
  home_base?: string | null;
  travel_style?: string | null;
  travel_styles?: string[] | null;
  passport_number?: string | null;
  onboarding_completed?: boolean;
  updated_at?: string;
};

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: Profile;
        Insert: ProfileInsert;
        Update: ProfileUpdate;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
