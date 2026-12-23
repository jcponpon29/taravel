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

export type TripCoverTheme = 'sky' | 'lagoon' | 'sunset' | 'blossom' | 'sand' | 'forest';

export type TripMemberRole = 'owner' | 'editor' | 'viewer';

export type IslandGroup = 'luzon' | 'visayas' | 'mindanao' | 'international';

export type VisitedProvinceStatus = 'visited' | 'wishlist';

export type ItineraryCategory =
  | 'flight'
  | 'stay'
  | 'food'
  | 'activity'
  | 'transport'
  | 'sightseeing'
  | 'shopping'
  | 'other';

export type ExpenseCategory =
  | 'food'
  | 'stay'
  | 'transport'
  | 'flights'
  | 'activities'
  | 'shopping'
  | 'essentials'
  | 'other';

export type BudgetCategoryKey = 'overall' | ExpenseCategory;

export type ExpenseSplitType = 'equal' | 'exact' | 'percentage' | 'shares';

export type PaymentMethod = 'cash' | 'card' | 'ewallet' | 'bank';

export type ExpenseSplitEntry = {
  participant_id: string;
  amount_cents: number;
  percentage?: number | null;
  shares?: number | null;
};

export type Trip = {
  id: string;
  owner_id: string;
  title: string;
  destination: string;
  destination_region: string | null;
  destination_country: string | null;
  start_date: string;
  end_date: string;
  cover_theme: TripCoverTheme;
  cover_emoji: string;
  currency: string;
  travelers_count: number;
  notes: string | null;
  latitude?: number | null;
  longitude?: number | null;
  google_place_id?: string | null;
  province_code?: string | null;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type TripInsert = {
  id?: string;
  owner_id: string;
  title: string;
  destination: string;
  destination_region?: string | null;
  destination_country?: string | null;
  start_date: string;
  end_date: string;
  cover_theme?: TripCoverTheme;
  cover_emoji?: string;
  currency?: string;
  travelers_count?: number;
  notes?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  google_place_id?: string | null;
  province_code?: string | null;
  version?: number;
  deleted_at?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type TripUpdate = {
  title?: string;
  destination?: string;
  destination_region?: string | null;
  destination_country?: string | null;
  start_date?: string;
  end_date?: string;
  cover_theme?: TripCoverTheme;
  cover_emoji?: string;
  currency?: string;
  travelers_count?: number;
  notes?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  google_place_id?: string | null;
  province_code?: string | null;
  version?: number;
  deleted_at?: string | null;
  updated_at?: string;
};

export type TripMember = {
  id: string;
  trip_id: string;
  user_id: string;
  role: TripMemberRole;
  joined_at: string;
};

export type TripMemberInsert = {
  id?: string;
  trip_id: string;
  user_id: string;
  role?: TripMemberRole;
  joined_at?: string;
};

export type TripMemberUpdate = {
  role?: TripMemberRole;
};

export type ItineraryItem = {
  id: string;
  trip_id: string;
  created_by: string;
  day_date: string | null;
  start_time: string | null;
  title: string;
  category: ItineraryCategory;
  location_name: string | null;
  latitude?: number | null;
  longitude?: number | null;
  google_place_id?: string | null;
  notes: string | null;
  estimated_cost: number | null;
  booking_ref: string | null;
  is_completed: boolean;
  sort_order: number;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type ItineraryItemInsert = {
  id?: string;
  trip_id: string;
  created_by: string;
  day_date?: string | null;
  start_time?: string | null;
  title: string;
  category?: ItineraryCategory;
  location_name?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  google_place_id?: string | null;
  notes?: string | null;
  estimated_cost?: number | null;
  booking_ref?: string | null;
  is_completed?: boolean;
  sort_order?: number;
  version?: number;
  deleted_at?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type ItineraryItemUpdate = {
  day_date?: string | null;
  start_time?: string | null;
  title?: string;
  category?: ItineraryCategory;
  location_name?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  google_place_id?: string | null;
  notes?: string | null;
  estimated_cost?: number | null;
  booking_ref?: string | null;
  is_completed?: boolean;
  sort_order?: number;
  version?: number;
  deleted_at?: string | null;
  updated_at?: string;
};

export type VisitedProvince = {
  id: string;
  user_id: string;
  province_code: string;
  country_code: string;
  province_name: string;
  island_group: IslandGroup;
  status: VisitedProvinceStatus;
  first_visited_at: string | null;
  last_visited_at: string | null;
  visit_count: number;
  rating: number | null;
  notes: string | null;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type VisitedProvinceInsert = {
  id?: string;
  user_id: string;
  province_code: string;
  country_code?: string;
  province_name: string;
  island_group?: IslandGroup;
  status?: VisitedProvinceStatus;
  first_visited_at?: string | null;
  last_visited_at?: string | null;
  visit_count?: number;
  rating?: number | null;
  notes?: string | null;
  version?: number;
  deleted_at?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type VisitedProvinceUpdate = {
  province_name?: string;
  island_group?: IslandGroup;
  status?: VisitedProvinceStatus;
  first_visited_at?: string | null;
  last_visited_at?: string | null;
  visit_count?: number;
  rating?: number | null;
  notes?: string | null;
  version?: number;
  deleted_at?: string | null;
  updated_at?: string;
};

export type VersionedVisitedProvinceUpsertResult = {
  status: 'applied' | 'conflict';
  province: VisitedProvince;
  server_version: number;
};

export type TripBudget = {
  id: string;
  trip_id: string;
  category: BudgetCategoryKey;
  limit_cents: number;
  currency: string;
  alert_threshold_pct: number;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type TripBudgetInsert = {
  id?: string;
  trip_id: string;
  category: BudgetCategoryKey;
  limit_cents: number;
  currency?: string;
  alert_threshold_pct?: number;
  version?: number;
  deleted_at?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type TripBudgetUpdate = {
  limit_cents?: number;
  currency?: string;
  alert_threshold_pct?: number;
  version?: number;
  deleted_at?: string | null;
  updated_at?: string;
};

export type TripParticipant = {
  id: string;
  trip_id: string;
  user_id: string | null;
  display_name: string;
  avatar_emoji: string;
  avatar_color: string;
  is_trip_owner: boolean;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type TripParticipantInsert = {
  id?: string;
  trip_id: string;
  user_id?: string | null;
  display_name: string;
  avatar_emoji?: string;
  avatar_color?: string;
  is_trip_owner?: boolean;
  version?: number;
  deleted_at?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type TripParticipantUpdate = {
  display_name?: string;
  avatar_emoji?: string;
  avatar_color?: string;
  is_trip_owner?: boolean;
  version?: number;
  deleted_at?: string | null;
  updated_at?: string;
};

export type TripExpense = {
  id: string;
  trip_id: string;
  created_by: string;
  itinerary_item_id: string | null;
  title: string;
  category: ExpenseCategory;
  amount_cents: number;
  currency: string;
  exchange_rate: number;
  converted_amount_cents: number;
  expense_date: string;
  paid_by_participant_id: string;
  split_type: ExpenseSplitType;
  splits_json: string;
  payment_method: PaymentMethod;
  notes: string | null;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type TripExpenseInsert = {
  id?: string;
  trip_id: string;
  created_by: string;
  itinerary_item_id?: string | null;
  title: string;
  category?: ExpenseCategory;
  amount_cents: number;
  currency?: string;
  exchange_rate?: number;
  converted_amount_cents: number;
  expense_date: string;
  paid_by_participant_id: string;
  split_type?: ExpenseSplitType;
  splits_json?: string;
  payment_method?: PaymentMethod;
  notes?: string | null;
  version?: number;
  deleted_at?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type TripExpenseUpdate = {
  itinerary_item_id?: string | null;
  title?: string;
  category?: ExpenseCategory;
  amount_cents?: number;
  currency?: string;
  exchange_rate?: number;
  converted_amount_cents?: number;
  expense_date?: string;
  paid_by_participant_id?: string;
  split_type?: ExpenseSplitType;
  splits_json?: string;
  payment_method?: PaymentMethod;
  notes?: string | null;
  version?: number;
  deleted_at?: string | null;
  updated_at?: string;
};

export type ExpenseSettlement = {
  id: string;
  trip_id: string;
  created_by: string;
  from_participant_id: string;
  to_participant_id: string;
  amount_cents: number;
  currency: string;
  settlement_date: string;
  payment_method: PaymentMethod;
  notes: string | null;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type ExpenseSettlementInsert = {
  id?: string;
  trip_id: string;
  created_by: string;
  from_participant_id: string;
  to_participant_id: string;
  amount_cents: number;
  currency?: string;
  settlement_date: string;
  payment_method?: PaymentMethod;
  notes?: string | null;
  version?: number;
  deleted_at?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type ExpenseSettlementUpdate = {
  from_participant_id?: string;
  to_participant_id?: string;
  amount_cents?: number;
  currency?: string;
  settlement_date?: string;
  payment_method?: PaymentMethod;
  notes?: string | null;
  version?: number;
  deleted_at?: string | null;
  updated_at?: string;
};

export type VersionedTripBudgetUpsertResult = {
  status: 'applied' | 'conflict';
  budget: TripBudget;
  server_version: number;
};

export type VersionedTripParticipantUpsertResult = {
  status: 'applied' | 'conflict';
  participant: TripParticipant;
  server_version: number;
};

export type VersionedTripExpenseUpsertResult = {
  status: 'applied' | 'conflict';
  expense: TripExpense;
  server_version: number;
};

export type VersionedExpenseSettlementUpsertResult = {
  status: 'applied' | 'conflict';
  settlement: ExpenseSettlement;
  server_version: number;
};

export type VersionedTripUpsertResult = {
  status: 'applied' | 'conflict';
  trip: Trip;
  server_version: number;
};

export type VersionedItineraryUpsertResult = {
  status: 'applied' | 'conflict';
  item: ItineraryItem;
  server_version: number;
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
      trips: {
        Row: Trip;
        Insert: TripInsert;
        Update: TripUpdate;
        Relationships: [];
      };
      trip_members: {
        Row: TripMember;
        Insert: TripMemberInsert;
        Update: TripMemberUpdate;
        Relationships: [
          {
            foreignKeyName: 'trip_members_trip_id_fkey';
            columns: ['trip_id'];
            isOneToOne: false;
            referencedRelation: 'trips';
            referencedColumns: ['id'];
          },
        ];
      };
      itinerary_items: {
        Row: ItineraryItem;
        Insert: ItineraryItemInsert;
        Update: ItineraryItemUpdate;
        Relationships: [
          {
            foreignKeyName: 'itinerary_items_trip_id_fkey';
            columns: ['trip_id'];
            isOneToOne: false;
            referencedRelation: 'trips';
            referencedColumns: ['id'];
          },
        ];
      };
      visited_provinces: {
        Row: VisitedProvince;
        Insert: VisitedProvinceInsert;
        Update: VisitedProvinceUpdate;
        Relationships: [];
      };
      trip_budgets: {
        Row: TripBudget;
        Insert: TripBudgetInsert;
        Update: TripBudgetUpdate;
        Relationships: [
          {
            foreignKeyName: 'trip_budgets_trip_id_fkey';
            columns: ['trip_id'];
            isOneToOne: false;
            referencedRelation: 'trips';
            referencedColumns: ['id'];
          },
        ];
      };
      trip_participants: {
        Row: TripParticipant;
        Insert: TripParticipantInsert;
        Update: TripParticipantUpdate;
        Relationships: [
          {
            foreignKeyName: 'trip_participants_trip_id_fkey';
            columns: ['trip_id'];
            isOneToOne: false;
            referencedRelation: 'trips';
            referencedColumns: ['id'];
          },
        ];
      };
      trip_expenses: {
        Row: TripExpense;
        Insert: TripExpenseInsert;
        Update: TripExpenseUpdate;
        Relationships: [
          {
            foreignKeyName: 'trip_expenses_trip_id_fkey';
            columns: ['trip_id'];
            isOneToOne: false;
            referencedRelation: 'trips';
            referencedColumns: ['id'];
          },
        ];
      };
      expense_settlements: {
        Row: ExpenseSettlement;
        Insert: ExpenseSettlementInsert;
        Update: ExpenseSettlementUpdate;
        Relationships: [
          {
            foreignKeyName: 'expense_settlements_trip_id_fkey';
            columns: ['trip_id'];
            isOneToOne: false;
            referencedRelation: 'trips';
            referencedColumns: ['id'];
          },
        ];
      };
    };
    Views: Record<string, never>;
    Functions: {
      shift_trip_dates: {
        Args: {
          p_trip_id: string;
          p_new_start_date: string;
          p_new_end_date: string;
          p_shift_items?: boolean;
          p_overflow_strategy?: string;
        };
        Returns: Trip;
      };
      upsert_trip_versioned: {
        Args: {
          p_payload: Record<string, unknown>;
          p_expected_version?: number | null;
          p_idempotency_key?: string | null;
        };
        Returns: VersionedTripUpsertResult;
      };
      upsert_itinerary_item_versioned: {
        Args: {
          p_payload: Record<string, unknown>;
          p_expected_version?: number | null;
          p_idempotency_key?: string | null;
        };
        Returns: VersionedItineraryUpsertResult;
      };
      upsert_visited_province_versioned: {
        Args: {
          p_payload: Record<string, unknown>;
          p_expected_version?: number | null;
          p_idempotency_key?: string | null;
        };
        Returns: VersionedVisitedProvinceUpsertResult;
      };
      upsert_trip_budget_versioned: {
        Args: {
          p_payload: Record<string, unknown>;
          p_expected_version?: number | null;
          p_idempotency_key?: string | null;
        };
        Returns: VersionedTripBudgetUpsertResult;
      };
      upsert_trip_participant_versioned: {
        Args: {
          p_payload: Record<string, unknown>;
          p_expected_version?: number | null;
          p_idempotency_key?: string | null;
        };
        Returns: VersionedTripParticipantUpsertResult;
      };
      upsert_trip_expense_versioned: {
        Args: {
          p_payload: Record<string, unknown>;
          p_expected_version?: number | null;
          p_idempotency_key?: string | null;
        };
        Returns: VersionedTripExpenseUpsertResult;
      };
      upsert_expense_settlement_versioned: {
        Args: {
          p_payload: Record<string, unknown>;
          p_expected_version?: number | null;
          p_idempotency_key?: string | null;
        };
        Returns: VersionedExpenseSettlementUpsertResult;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
