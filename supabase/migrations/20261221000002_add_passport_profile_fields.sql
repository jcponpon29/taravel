-- Sprint 2 (Mayi-style Onboarding): Add Traveler Passport fields to public.profiles
-- Safe to run multiple times (idempotent) via Supabase CLI or SQL Editor.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS home_base text,
  ADD COLUMN IF NOT EXISTS travel_style text,
  ADD COLUMN IF NOT EXISTS passport_number text;

-- Validate home_base length when provided
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'profiles_home_base_length_check'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_home_base_length_check CHECK (
        home_base IS NULL OR char_length(trim(home_base)) BETWEEN 2 AND 80
      );
  END IF;
END
$$;

-- Validate travel_style against supported Taravel styles when provided
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'profiles_travel_style_check'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_travel_style_check CHECK (
        travel_style IS NULL OR travel_style IN (
          'Up for anything',
          'Slow traveler',
          'Food hunter',
          'Adventure seeker',
          'Budget explorer',
          'City hopper'
        )
      );
  END IF;
END
$$;

-- Validate passport_number format when provided (e.g., TRV104829)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'profiles_passport_number_format_check'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_passport_number_format_check CHECK (
        passport_number IS NULL OR passport_number ~ '^TRV[0-9]{6,8}$'
      );
  END IF;
END
$$;

-- Unique index on passport_number for fast lookups at scale
CREATE UNIQUE INDEX IF NOT EXISTS profiles_passport_number_unique_idx
  ON public.profiles (passport_number)
  WHERE passport_number IS NOT NULL;

-- Sequence for guaranteed collision-free passport numbers under high signup concurrency
CREATE SEQUENCE IF NOT EXISTS public.taravel_passport_seq
  START WITH 100001
  INCREMENT BY 1
  NO MAXVALUE
  CACHE 20;

-- Helper function to mint the next passport number
CREATE OR REPLACE FUNCTION public.generate_passport_number()
RETURNS text
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_seq bigint;
BEGIN
  v_seq := nextval('public.taravel_passport_seq');
  RETURN 'TRV' || lpad(v_seq::text, 6, '0');
END;
$$;

-- Backfill existing profiles that do not yet have a passport number
UPDATE public.profiles
SET passport_number = public.generate_passport_number()
WHERE passport_number IS NULL;

-- Update handle_new_user() trigger to persist onboarding Traveler Passport metadata
-- cleanly inside the signup transaction without failing if a chosen username is taken.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_full_name text;
  v_avatar_url text;
  v_username text;
  v_home_base text;
  v_travel_style text;
  v_currency text;
  v_onboarding_completed boolean;
  v_passport_number text;
BEGIN
  v_full_name := NULLIF(trim(COALESCE(NEW.raw_user_meta_data ->> 'full_name', '')), '');
  v_avatar_url := NULLIF(trim(COALESCE(NEW.raw_user_meta_data ->> 'avatar_url', '')), '');

  v_username := lower(NULLIF(trim(COALESCE(NEW.raw_user_meta_data ->> 'username', '')), ''));
  IF v_username IS NOT NULL AND v_username !~ '^[a-z0-9_]{3,30}$' THEN
    v_username := NULL;
  END IF;

  -- Avoid failing signup under high concurrency if the requested handle was already claimed
  IF v_username IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.profiles WHERE lower(username) = v_username
  ) THEN
    v_username := NULL;
  END IF;

  v_home_base := NULLIF(trim(COALESCE(NEW.raw_user_meta_data ->> 'home_base', '')), '');
  IF v_home_base IS NOT NULL AND (char_length(v_home_base) < 2 OR char_length(v_home_base) > 80) THEN
    v_home_base := NULL;
  END IF;

  v_travel_style := NULLIF(trim(COALESCE(NEW.raw_user_meta_data ->> 'travel_style', '')), '');
  IF v_travel_style NOT IN (
    'Up for anything',
    'Slow traveler',
    'Food hunter',
    'Adventure seeker',
    'Budget explorer',
    'City hopper'
  ) THEN
    v_travel_style := NULL;
  END IF;

  v_currency := upper(NULLIF(trim(COALESCE(NEW.raw_user_meta_data ->> 'preferred_currency', '')), ''));
  IF v_currency IS NULL OR v_currency !~ '^[A-Z]{3}$' THEN
    v_currency := 'USD';
  END IF;

  v_onboarding_completed :=
    COALESCE((NEW.raw_user_meta_data ->> 'onboarding_completed')::boolean, false)
    OR v_home_base IS NOT NULL
    OR v_travel_style IS NOT NULL;

  v_passport_number := public.generate_passport_number();

  BEGIN
    INSERT INTO public.profiles (
      id,
      username,
      full_name,
      avatar_url,
      preferred_currency,
      home_base,
      travel_style,
      passport_number,
      onboarding_completed
    )
    VALUES (
      NEW.id,
      v_username,
      v_full_name,
      v_avatar_url,
      v_currency,
      v_home_base,
      v_travel_style,
      v_passport_number,
      v_onboarding_completed
    )
    ON CONFLICT (id) DO NOTHING;
  EXCEPTION WHEN unique_violation THEN
    -- Race condition fallback if username collided at the exact same millisecond
    INSERT INTO public.profiles (
      id,
      username,
      full_name,
      avatar_url,
      preferred_currency,
      home_base,
      travel_style,
      passport_number,
      onboarding_completed
    )
    VALUES (
      NEW.id,
      NULL,
      v_full_name,
      v_avatar_url,
      v_currency,
      v_home_base,
      v_travel_style,
      public.generate_passport_number(),
      v_onboarding_completed
    )
    ON CONFLICT (id) DO NOTHING;
  END;

  RETURN NEW;
END;
$$;
