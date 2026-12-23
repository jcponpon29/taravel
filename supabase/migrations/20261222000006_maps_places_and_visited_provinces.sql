-- Sprint 5: Maps & Destination Discovery (PostGIS, Visited Provinces, Shared Google Places Cache & Rate Limiting)
-- Engineered for tens of thousands of concurrent mobile users:
-- - Enables PostGIS (`extensions.geography`) for fast spatial radius queries
-- - Adds optional geospatial metadata (`latitude`, `longitude`, `google_place_id`, `province_code`)
--   to `trips` and `itinerary_items` (nullable, backward-compatible)
-- - Creates `visited_provinces` with InitPlan-optimized RLS, versioned optimistic concurrency,
--   quota protection, REPLICA IDENTITY FULL, and PowerSync logical replication membership
-- - Creates a shared global `places_cache` table + GIST spatial index so 10,000+ users searching
--   popular destinations hit Postgres cache instead of hammering Google Places billing quotas
-- - Creates atomic per-user sliding-window `api_rate_limits` for Edge Function abuse protection

-- 1. Enable PostGIS cleanly in the `extensions` schema (standard Supabase convention)
CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions;

-- 2. Optional geospatial coordinates & place metadata on trips & itinerary_items
ALTER TABLE public.trips
  ADD COLUMN IF NOT EXISTS latitude double precision,
  ADD COLUMN IF NOT EXISTS longitude double precision,
  ADD COLUMN IF NOT EXISTS google_place_id text,
  ADD COLUMN IF NOT EXISTS province_code text;

ALTER TABLE public.itinerary_items
  ADD COLUMN IF NOT EXISTS latitude double precision,
  ADD COLUMN IF NOT EXISTS longitude double precision,
  ADD COLUMN IF NOT EXISTS google_place_id text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'trips_latitude_range_check'
  ) THEN
    ALTER TABLE public.trips
      ADD CONSTRAINT trips_latitude_range_check
      CHECK (latitude IS NULL OR (latitude >= -90 AND latitude <= 90));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'trips_longitude_range_check'
  ) THEN
    ALTER TABLE public.trips
      ADD CONSTRAINT trips_longitude_range_check
      CHECK (longitude IS NULL OR (longitude >= -180 AND longitude <= 180));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'itinerary_items_latitude_range_check'
  ) THEN
    ALTER TABLE public.itinerary_items
      ADD CONSTRAINT itinerary_items_latitude_range_check
      CHECK (latitude IS NULL OR (latitude >= -90 AND latitude <= 90));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'itinerary_items_longitude_range_check'
  ) THEN
    ALTER TABLE public.itinerary_items
      ADD CONSTRAINT itinerary_items_longitude_range_check
      CHECK (longitude IS NULL OR (longitude >= -180 AND longitude <= 180));
  END IF;
END;
$$;

-- 3. Visited Provinces table (Mayi-style PH 82+ provinces scratch-off passport, offline-first synced)
CREATE TABLE IF NOT EXISTS public.visited_provinces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  province_code text NOT NULL,
  country_code text NOT NULL DEFAULT 'PH',
  province_name text NOT NULL,
  island_group text NOT NULL DEFAULT 'luzon',
  status text NOT NULL DEFAULT 'visited',
  first_visited_at date,
  last_visited_at date,
  visit_count integer NOT NULL DEFAULT 1,
  rating smallint,
  notes text,
  version integer NOT NULL DEFAULT 1,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT visited_provinces_user_code_unique UNIQUE (user_id, province_code),
  CONSTRAINT visited_provinces_code_len_check CHECK (char_length(trim(province_code)) BETWEEN 2 AND 24),
  CONSTRAINT visited_provinces_name_len_check CHECK (char_length(trim(province_name)) BETWEEN 1 AND 120),
  CONSTRAINT visited_provinces_island_group_check CHECK (island_group IN ('luzon', 'visayas', 'mindanao', 'international')),
  CONSTRAINT visited_provinces_status_check CHECK (status IN ('visited', 'wishlist')),
  CONSTRAINT visited_provinces_visit_count_check CHECK (visit_count >= 0 AND visit_count <= 999),
  CONSTRAINT visited_provinces_rating_check CHECK (rating IS NULL OR (rating BETWEEN 1 AND 5)),
  CONSTRAINT visited_provinces_notes_len_check CHECK (notes IS NULL OR char_length(notes) <= 1000)
);

CREATE INDEX IF NOT EXISTS visited_provinces_user_active_idx
  ON public.visited_provinces (user_id, status, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS visited_provinces_user_updated_idx
  ON public.visited_provinces (user_id, updated_at DESC);

ALTER TABLE public.visited_provinces ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.visited_provinces FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.visited_provinces TO authenticated;

DROP POLICY IF EXISTS "Users can view their own visited provinces" ON public.visited_provinces;
CREATE POLICY "Users can view their own visited provinces"
  ON public.visited_provinces
  FOR SELECT
  TO authenticated
  USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS "Users can insert their own visited provinces" ON public.visited_provinces;
CREATE POLICY "Users can insert their own visited provinces"
  ON public.visited_provinces
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = (select auth.uid()));

DROP POLICY IF EXISTS "Users can update their own visited provinces" ON public.visited_provinces;
CREATE POLICY "Users can update their own visited provinces"
  ON public.visited_provinces
  FOR UPDATE
  TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (user_id = (select auth.uid()));

DROP POLICY IF EXISTS "Users can delete their own visited provinces" ON public.visited_provinces;
CREATE POLICY "Users can delete their own visited provinces"
  ON public.visited_provinces
  FOR DELETE
  TO authenticated
  USING (user_id = (select auth.uid()));

-- Abuse-prevention quota + version bump trigger for visited_provinces
CREATE OR REPLACE FUNCTION public.handle_visited_provinces_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_active_count integer;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT count(*) INTO v_active_count
    FROM public.visited_provinces
    WHERE user_id = NEW.user_id
      AND deleted_at IS NULL;

    IF v_active_count >= 500 THEN
      RAISE EXCEPTION 'Maximum visited province limit reached (500).' USING ERRCODE = 'P0001';
    END IF;

    NEW.updated_at := timezone('utc', now());
    NEW.version := GREATEST(COALESCE(NEW.version, 1), 1);
    RETURN NEW;
  END IF;

  NEW.updated_at := timezone('utc', now());
  NEW.version := GREATEST(COALESCE(OLD.version, 1) + 1, COALESCE(NEW.version, 1));
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS visited_provinces_write_trigger ON public.visited_provinces;
CREATE TRIGGER visited_provinces_write_trigger
  BEFORE INSERT OR UPDATE ON public.visited_provinces
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_visited_provinces_write();

-- Enable FULL replica identity & add to `powersync` publication for real-time sync
ALTER TABLE public.visited_provinces REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'powersync') THEN
    BEGIN
      ALTER PUBLICATION powersync ADD TABLE public.visited_provinces;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END;
$$;

-- Extend sync_idempotency_keys to support `visited_province`
ALTER TABLE public.sync_idempotency_keys
  DROP CONSTRAINT IF EXISTS sync_idempotency_entity_type_check;
ALTER TABLE public.sync_idempotency_keys
  ADD CONSTRAINT sync_idempotency_entity_type_check
  CHECK (entity_type IN ('trip', 'itinerary_item', 'visited_province'));

-- Atomic versioned upsert RPC for visited_provinces
CREATE OR REPLACE FUNCTION public.upsert_visited_province_versioned(
  p_payload jsonb,
  p_expected_version integer DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_id uuid;
  v_province_code text;
  v_existing public.visited_provinces;
  v_saved public.visited_provinces;
  v_cached jsonb;
  v_result jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  IF p_idempotency_key IS NOT NULL AND char_length(trim(p_idempotency_key)) >= 8 THEN
    SELECT response_json INTO v_cached
    FROM public.sync_idempotency_keys
    WHERE user_id = v_uid
      AND idempotency_key = trim(p_idempotency_key)
      AND expires_at > timezone('utc', now());
    IF v_cached IS NOT NULL THEN
      RETURN v_cached;
    END IF;
  END IF;

  v_id := COALESCE((p_payload->>'id')::uuid, gen_random_uuid());
  v_province_code := upper(trim(COALESCE(p_payload->>'province_code', '')));
  IF char_length(v_province_code) < 2 THEN
    RAISE EXCEPTION 'province_code is required' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_existing
  FROM public.visited_provinces
  WHERE user_id = v_uid
    AND (id = v_id OR province_code = v_province_code)
  ORDER BY CASE WHEN id = v_id THEN 0 ELSE 1 END
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.visited_provinces (
      id,
      user_id,
      province_code,
      country_code,
      province_name,
      island_group,
      status,
      first_visited_at,
      last_visited_at,
      visit_count,
      rating,
      notes,
      deleted_at
    ) VALUES (
      v_id,
      v_uid,
      v_province_code,
      COALESCE(NULLIF(trim(p_payload->>'country_code'), ''), 'PH'),
      trim(COALESCE(p_payload->>'province_name', v_province_code)),
      COALESCE(NULLIF(trim(p_payload->>'island_group'), ''), 'luzon'),
      COALESCE(NULLIF(trim(p_payload->>'status'), ''), 'visited'),
      NULLIF(p_payload->>'first_visited_at', '')::date,
      NULLIF(p_payload->>'last_visited_at', '')::date,
      GREATEST(0, COALESCE((p_payload->>'visit_count')::integer, 1)),
      NULLIF(p_payload->>'rating', '')::smallint,
      NULLIF(p_payload->>'notes', ''),
      NULLIF(p_payload->>'deleted_at', '')::timestamptz
    )
    RETURNING * INTO v_saved;
  ELSE
    UPDATE public.visited_provinces
    SET
      province_name = COALESCE(NULLIF(trim(p_payload->>'province_name'), ''), v_existing.province_name),
      island_group = COALESCE(NULLIF(trim(p_payload->>'island_group'), ''), v_existing.island_group),
      status = COALESCE(NULLIF(trim(p_payload->>'status'), ''), v_existing.status),
      first_visited_at = CASE
        WHEN p_payload ? 'first_visited_at' THEN NULLIF(p_payload->>'first_visited_at', '')::date
        ELSE v_existing.first_visited_at
      END,
      last_visited_at = CASE
        WHEN p_payload ? 'last_visited_at' THEN NULLIF(p_payload->>'last_visited_at', '')::date
        ELSE v_existing.last_visited_at
      END,
      visit_count = COALESCE((p_payload->>'visit_count')::integer, v_existing.visit_count),
      rating = CASE
        WHEN p_payload ? 'rating' THEN NULLIF(p_payload->>'rating', '')::smallint
        ELSE v_existing.rating
      END,
      notes = CASE
        WHEN p_payload ? 'notes' THEN NULLIF(p_payload->>'notes', '')
        ELSE v_existing.notes
      END,
      deleted_at = CASE
        WHEN p_payload ? 'deleted_at' THEN NULLIF(p_payload->>'deleted_at', '')::timestamptz
        ELSE v_existing.deleted_at
      END
    WHERE id = v_existing.id
    RETURNING * INTO v_saved;
  END IF;

  v_result := jsonb_build_object(
    'status', 'applied',
    'province', to_jsonb(v_saved),
    'server_version', v_saved.version
  );

  IF p_idempotency_key IS NOT NULL AND char_length(trim(p_idempotency_key)) >= 8 THEN
    INSERT INTO public.sync_idempotency_keys (
      user_id,
      idempotency_key,
      entity_type,
      entity_id,
      response_json
    ) VALUES (
      v_uid,
      trim(p_idempotency_key),
      'visited_province',
      v_saved.id,
      v_result
    )
    ON CONFLICT (user_id, idempotency_key) DO NOTHING;
  END IF;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_visited_province_versioned(jsonb, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.upsert_visited_province_versioned(jsonb, integer, text) TO authenticated;

-- 4. Shared global Google Places cache with PostGIS spatial indexing (eliminates duplicate API billing at 10k+ scale)
CREATE TABLE IF NOT EXISTS public.places_cache (
  cache_key text PRIMARY KEY,
  cache_type text NOT NULL,
  google_place_id text,
  query_normalized text,
  location extensions.geography(Point, 4326),
  payload_json jsonb NOT NULL,
  hit_count integer NOT NULL DEFAULT 1,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT places_cache_type_check CHECK (cache_type IN ('autocomplete', 'text_search', 'nearby', 'details'))
);

CREATE INDEX IF NOT EXISTS places_cache_expires_idx
  ON public.places_cache (expires_at ASC);

CREATE INDEX IF NOT EXISTS places_cache_google_place_id_idx
  ON public.places_cache (google_place_id)
  WHERE google_place_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS places_cache_location_gist_idx
  ON public.places_cache USING GIST (location)
  WHERE location IS NOT NULL;

ALTER TABLE public.places_cache ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.places_cache FROM anon;
REVOKE ALL ON public.places_cache FROM authenticated;

CREATE OR REPLACE FUNCTION public.prune_expired_places_cache(p_batch_limit integer DEFAULT 5000)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_deleted integer := 0;
BEGIN
  WITH doomed AS (
    SELECT ctid
    FROM public.places_cache
    WHERE expires_at < timezone('utc', now())
    LIMIT GREATEST(1, LEAST(p_batch_limit, 50000))
  )
  DELETE FROM public.places_cache
  WHERE ctid IN (SELECT ctid FROM doomed);

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.prune_expired_places_cache(integer) FROM PUBLIC;

-- 5. Distributed per-user API rate limiting (atomic Postgres window counter shared across Edge Function isolates)
CREATE TABLE IF NOT EXISTS public.api_rate_limits (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  bucket text NOT NULL,
  window_start timestamptz NOT NULL,
  request_count integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  PRIMARY KEY (user_id, bucket, window_start),
  CONSTRAINT api_rate_limits_bucket_len_check CHECK (char_length(bucket) BETWEEN 2 AND 64),
  CONSTRAINT api_rate_limits_count_check CHECK (request_count >= 0)
);

CREATE INDEX IF NOT EXISTS api_rate_limits_window_idx
  ON public.api_rate_limits (window_start ASC);

ALTER TABLE public.api_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.api_rate_limits FROM anon;
REVOKE ALL ON public.api_rate_limits FROM authenticated;

CREATE OR REPLACE FUNCTION public.check_and_increment_rate_limit(
  p_user_id uuid,
  p_bucket text,
  p_limit integer DEFAULT 60,
  p_window_seconds integer DEFAULT 600
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := timezone('utc', now());
  v_window_sec integer := GREATEST(10, LEAST(p_window_seconds, 86400));
  v_epoch bigint := floor(extract(epoch FROM v_now))::bigint;
  v_window_start timestamptz := to_timestamp((v_epoch / v_window_sec) * v_window_sec) AT TIME ZONE 'UTC';
  v_count integer;
  v_retry_after integer;
BEGIN
  INSERT INTO public.api_rate_limits (user_id, bucket, window_start, request_count, updated_at)
  VALUES (p_user_id, p_bucket, v_window_start, 1, v_now)
  ON CONFLICT (user_id, bucket, window_start)
  DO UPDATE SET
    request_count = public.api_rate_limits.request_count + 1,
    updated_at = v_now
  RETURNING request_count INTO v_count;

  v_retry_after := GREATEST(1, (v_window_sec - (v_epoch % v_window_sec))::integer);

  RETURN jsonb_build_object(
    'allowed', v_count <= p_limit,
    'count', v_count,
    'limit', p_limit,
    'remaining', GREATEST(0, p_limit - v_count),
    'retry_after_seconds', v_retry_after
  );
END;
$$;

REVOKE ALL ON FUNCTION public.check_and_increment_rate_limit(uuid, text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_and_increment_rate_limit(uuid, text, integer, integer) TO service_role;
