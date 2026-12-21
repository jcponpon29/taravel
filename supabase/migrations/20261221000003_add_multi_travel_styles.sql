-- Sprint 2 (Onboarding Improvements): Support multiple Travel Styles on public.profiles
-- Safe to run multiple times (idempotent) via Supabase CLI or SQL Editor.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS travel_styles text[];

-- Backfill existing profiles that have a single travel_style value
UPDATE public.profiles
SET travel_styles = ARRAY[travel_style]
WHERE travel_styles IS NULL
  AND travel_style IS NOT NULL;

-- Validate travel_styles array entries against supported Taravel styles (1 to 6 items)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'profiles_travel_styles_check'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_travel_styles_check CHECK (
        travel_styles IS NULL OR (
          cardinality(travel_styles) BETWEEN 1 AND 6
          AND travel_styles <@ ARRAY[
            'Up for anything',
            'Slow traveler',
            'Food hunter',
            'Adventure seeker',
            'Budget explorer',
            'City hopper'
          ]::text[]
        )
      );
  END IF;
END
$$;

-- Optional GIN index for fast interest/style matching queries at 10k-100k+ user scale
CREATE INDEX IF NOT EXISTS profiles_travel_styles_gin_idx
  ON public.profiles USING gin (travel_styles);

-- Update handle_new_user() trigger so both travel_styles (JSON array) and legacy travel_style
-- metadata persist cleanly during signup.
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
  v_travel_styles text[];
  v_currency text;
  v_onboarding_completed boolean;
  v_passport_number text;
  v_allowed_styles CONSTANT text[] := ARRAY[
    'Up for anything',
    'Slow traveler',
    'Food hunter',
    'Adventure seeker',
    'Budget explorer',
    'City hopper'
  ]::text[];
BEGIN
  v_full_name := NULLIF(trim(COALESCE(NEW.raw_user_meta_data ->> 'full_name', '')), '');
  v_avatar_url := NULLIF(trim(COALESCE(NEW.raw_user_meta_data ->> 'avatar_url', '')), '');

  v_username := lower(NULLIF(trim(COALESCE(NEW.raw_user_meta_data ->> 'username', '')), ''));
  IF v_username IS NOT NULL AND v_username !~ '^[a-z0-9_]{3,30}$' THEN
    v_username := NULL;
  END IF;

  IF v_username IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.profiles WHERE lower(username) = v_username
  ) THEN
    v_username := NULL;
  END IF;

  v_home_base := NULLIF(trim(COALESCE(NEW.raw_user_meta_data ->> 'home_base', '')), '');
  IF v_home_base IS NOT NULL AND (char_length(v_home_base) < 2 OR char_length(v_home_base) > 80) THEN
    v_home_base := NULL;
  END IF;

  -- Extract validated multi-select travel_styles array from signup metadata when provided
  IF jsonb_typeof(NEW.raw_user_meta_data -> 'travel_styles') = 'array' THEN
    SELECT array_agg(DISTINCT style_val)
    INTO v_travel_styles
    FROM (
      SELECT trim(elem) AS style_val
      FROM jsonb_array_elements_text(NEW.raw_user_meta_data -> 'travel_styles') AS elem
    ) filtered
    WHERE style_val = ANY(v_allowed_styles);
  END IF;

  -- Fallback to single travel_style metadata field
  v_travel_style := NULLIF(trim(COALESCE(NEW.raw_user_meta_data ->> 'travel_style', '')), '');
  IF v_travel_style IS NOT NULL AND NOT (v_travel_style = ANY(v_allowed_styles)) THEN
    v_travel_style := NULL;
  END IF;

  IF (v_travel_styles IS NULL OR cardinality(v_travel_styles) = 0) AND v_travel_style IS NOT NULL THEN
    v_travel_styles := ARRAY[v_travel_style];
  END IF;

  IF v_travel_style IS NULL AND v_travel_styles IS NOT NULL AND cardinality(v_travel_styles) > 0 THEN
    v_travel_style := v_travel_styles[1];
  END IF;

  v_currency := upper(NULLIF(trim(COALESCE(NEW.raw_user_meta_data ->> 'preferred_currency', '')), ''));
  IF v_currency IS NULL OR v_currency !~ '^[A-Z]{3}$' THEN
    v_currency := 'USD';
  END IF;

  v_onboarding_completed :=
    COALESCE((NEW.raw_user_meta_data ->> 'onboarding_completed')::boolean, false)
    OR v_home_base IS NOT NULL
    OR v_travel_style IS NOT NULL
    OR v_travel_styles IS NOT NULL;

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
      travel_styles,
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
      v_travel_styles,
      v_passport_number,
      v_onboarding_completed
    )
    ON CONFLICT (id) DO NOTHING;
  EXCEPTION WHEN unique_violation THEN
    INSERT INTO public.profiles (
      id,
      username,
      full_name,
      avatar_url,
      preferred_currency,
      home_base,
      travel_style,
      travel_styles,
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
      v_travel_styles,
      public.generate_passport_number(),
      v_onboarding_completed
    )
    ON CONFLICT (id) DO NOTHING;
  END;

  RETURN NEW;
END;
$$;
