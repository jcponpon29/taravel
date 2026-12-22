-- Sprint 4: Offline-First Architecture (PowerSync Logical Replication + Optimistic Concurrency & Idempotency)
-- Engineered for tens of thousands of concurrent mobile users:
-- - Configures REPLICA IDENTITY FULL and the `powersync` Postgres publication for real-time WAL streaming
-- - Adds idempotency key tracking (`sync_idempotency_keys`) to prevent duplicate writes on flaky networks
-- - Adds atomic optimistic-concurrency RPCs (`upsert_trip_versioned`, `upsert_itinerary_item_versioned`)
--   that detect version conflicts on the server instead of silently clobbering concurrent offline edits

-- 1. Enable FULL replica identity on synced tables so PowerSync receives complete row payloads on UPDATE/DELETE
ALTER TABLE public.trips REPLICA IDENTITY FULL;
ALTER TABLE public.trip_members REPLICA IDENTITY FULL;
ALTER TABLE public.itinerary_items REPLICA IDENTITY FULL;

-- 2. Create or update the `powersync` logical replication publication idempotently
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'powersync') THEN
    CREATE PUBLICATION powersync FOR TABLE
      public.trips,
      public.trip_members,
      public.itinerary_items;
  ELSE
    BEGIN
      ALTER PUBLICATION powersync ADD TABLE public.trips;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION powersync ADD TABLE public.trip_members;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION powersync ADD TABLE public.itinerary_items;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END;
$$;

-- 3. Idempotency key registry (scoped per user, TTL-indexed for fast pruning at scale)
CREATE TABLE IF NOT EXISTS public.sync_idempotency_keys (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  idempotency_key text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  response_json jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  expires_at timestamptz NOT NULL DEFAULT (timezone('utc', now()) + interval '7 days'),
  PRIMARY KEY (user_id, idempotency_key),
  CONSTRAINT sync_idempotency_key_len_check CHECK (char_length(idempotency_key) BETWEEN 8 AND 128),
  CONSTRAINT sync_idempotency_entity_type_check CHECK (entity_type IN ('trip', 'itinerary_item'))
);

CREATE INDEX IF NOT EXISTS sync_idempotency_keys_expires_idx
  ON public.sync_idempotency_keys (expires_at ASC);

ALTER TABLE public.sync_idempotency_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sync_idempotency_keys FROM anon;
REVOKE ALL ON public.sync_idempotency_keys FROM authenticated;

DROP POLICY IF EXISTS "Users can view their own sync idempotency keys" ON public.sync_idempotency_keys;
CREATE POLICY "Users can view their own sync idempotency keys"
  ON public.sync_idempotency_keys
  FOR SELECT
  TO authenticated
  USING (user_id = (select auth.uid()));

-- Maintenance helper to prune expired idempotency rows (can be scheduled via pg_cron)
CREATE OR REPLACE FUNCTION public.prune_expired_sync_idempotency_keys(p_batch_limit integer DEFAULT 5000)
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
    FROM public.sync_idempotency_keys
    WHERE expires_at < timezone('utc', now())
    LIMIT GREATEST(1, LEAST(p_batch_limit, 50000))
  )
  DELETE FROM public.sync_idempotency_keys
  WHERE ctid IN (SELECT ctid FROM doomed);

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.prune_expired_sync_idempotency_keys(integer) FROM PUBLIC;

-- 4. Atomic optimistic-concurrency Trip upsert RPC
-- Returns jsonb: { status: 'applied' | 'conflict', trip: <row jsonb>, server_version: integer }
CREATE OR REPLACE FUNCTION public.upsert_trip_versioned(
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
  v_trip_id uuid;
  v_existing public.trips;
  v_saved public.trips;
  v_cached jsonb;
  v_result jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_idempotency_key IS NOT NULL AND char_length(trim(p_idempotency_key)) >= 8 THEN
    SELECT response_json INTO v_cached
    FROM public.sync_idempotency_keys
    WHERE user_id = v_uid
      AND idempotency_key = p_idempotency_key
      AND expires_at > timezone('utc', now());

    IF v_cached IS NOT NULL THEN
      RETURN v_cached;
    END IF;
  END IF;

  v_trip_id := (p_payload->>'id')::uuid;
  IF v_trip_id IS NULL THEN
    RAISE EXCEPTION 'Trip id is required.' USING ERRCODE = '22023';
  END IF;

  -- Lock single target row if it already exists (zero cross-user contention)
  SELECT * INTO v_existing
  FROM public.trips
  WHERE id = v_trip_id
  FOR UPDATE;

  IF FOUND THEN
    IF NOT public.can_edit_trip(v_trip_id) THEN
      RAISE EXCEPTION 'Permission denied for trip %', v_trip_id USING ERRCODE = '42501';
    END IF;

    -- Optimistic concurrency check: reject stale writes with the full server snapshot
    IF p_expected_version IS NOT NULL AND v_existing.version > p_expected_version THEN
      v_result := jsonb_build_object(
        'status', 'conflict',
        'trip', to_jsonb(v_existing),
        'server_version', v_existing.version
      );
      RETURN v_result;
    END IF;

    UPDATE public.trips
    SET title = COALESCE(NULLIF(trim(p_payload->>'title'), ''), v_existing.title),
        destination = COALESCE(NULLIF(trim(p_payload->>'destination'), ''), v_existing.destination),
        destination_region = CASE
          WHEN p_payload ? 'destination_region' THEN NULLIF(trim(p_payload->>'destination_region'), '')
          ELSE v_existing.destination_region
        END,
        destination_country = CASE
          WHEN p_payload ? 'destination_country' THEN NULLIF(trim(p_payload->>'destination_country'), '')
          ELSE v_existing.destination_country
        END,
        start_date = COALESCE((p_payload->>'start_date')::date, v_existing.start_date),
        end_date = COALESCE((p_payload->>'end_date')::date, v_existing.end_date),
        cover_theme = COALESCE(p_payload->>'cover_theme', v_existing.cover_theme),
        cover_emoji = COALESCE(p_payload->>'cover_emoji', v_existing.cover_emoji),
        currency = COALESCE(p_payload->>'currency', v_existing.currency),
        travelers_count = COALESCE((p_payload->>'travelers_count')::smallint, v_existing.travelers_count),
        notes = CASE
          WHEN p_payload ? 'notes' THEN NULLIF(p_payload->>'notes', '')
          ELSE v_existing.notes
        END,
        deleted_at = CASE
          WHEN p_payload ? 'deleted_at' THEN (p_payload->>'deleted_at')::timestamptz
          ELSE v_existing.deleted_at
        END
    WHERE id = v_trip_id
    RETURNING * INTO v_saved;
  ELSE
    INSERT INTO public.trips (
      id,
      owner_id,
      title,
      destination,
      destination_region,
      destination_country,
      start_date,
      end_date,
      cover_theme,
      cover_emoji,
      currency,
      travelers_count,
      notes,
      deleted_at
    ) VALUES (
      v_trip_id,
      v_uid,
      trim(p_payload->>'title'),
      trim(p_payload->>'destination'),
      NULLIF(trim(p_payload->>'destination_region'), ''),
      NULLIF(trim(p_payload->>'destination_country'), ''),
      (p_payload->>'start_date')::date,
      (p_payload->>'end_date')::date,
      COALESCE(p_payload->>'cover_theme', 'sky'),
      COALESCE(p_payload->>'cover_emoji', '✈️'),
      COALESCE(p_payload->>'currency', 'PHP'),
      COALESCE((p_payload->>'travelers_count')::smallint, 1),
      NULLIF(p_payload->>'notes', ''),
      (p_payload->>'deleted_at')::timestamptz
    )
    RETURNING * INTO v_saved;
  END IF;

  v_result := jsonb_build_object(
    'status', 'applied',
    'trip', to_jsonb(v_saved),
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
      p_idempotency_key,
      'trip',
      v_trip_id,
      v_result
    )
    ON CONFLICT (user_id, idempotency_key) DO NOTHING;
  END IF;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_trip_versioned(jsonb, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.upsert_trip_versioned(jsonb, integer, text) TO authenticated;

-- 5. Atomic optimistic-concurrency Itinerary Item upsert RPC
-- Returns jsonb: { status: 'applied' | 'conflict', item: <row jsonb>, server_version: integer }
CREATE OR REPLACE FUNCTION public.upsert_itinerary_item_versioned(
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
  v_item_id uuid;
  v_trip_id uuid;
  v_existing public.itinerary_items;
  v_saved public.itinerary_items;
  v_cached jsonb;
  v_result jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_idempotency_key IS NOT NULL AND char_length(trim(p_idempotency_key)) >= 8 THEN
    SELECT response_json INTO v_cached
    FROM public.sync_idempotency_keys
    WHERE user_id = v_uid
      AND idempotency_key = p_idempotency_key
      AND expires_at > timezone('utc', now());

    IF v_cached IS NOT NULL THEN
      RETURN v_cached;
    END IF;
  END IF;

  v_item_id := (p_payload->>'id')::uuid;
  v_trip_id := (p_payload->>'trip_id')::uuid;

  IF v_item_id IS NULL OR v_trip_id IS NULL THEN
    RAISE EXCEPTION 'Itinerary item id and trip_id are required.' USING ERRCODE = '22023';
  END IF;

  IF NOT public.can_edit_trip(v_trip_id) THEN
    RAISE EXCEPTION 'Permission denied for trip %', v_trip_id USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_existing
  FROM public.itinerary_items
  WHERE id = v_item_id
  FOR UPDATE;

  IF FOUND THEN
    IF NOT public.can_edit_trip(v_existing.trip_id) THEN
      RAISE EXCEPTION 'Permission denied for itinerary item %', v_item_id USING ERRCODE = '42501';
    END IF;

    IF p_expected_version IS NOT NULL AND v_existing.version > p_expected_version THEN
      v_result := jsonb_build_object(
        'status', 'conflict',
        'item', to_jsonb(v_existing),
        'server_version', v_existing.version
      );
      RETURN v_result;
    END IF;

    UPDATE public.itinerary_items
    SET day_date = CASE
          WHEN p_payload ? 'day_date' THEN (p_payload->>'day_date')::date
          ELSE v_existing.day_date
        END,
        start_time = CASE
          WHEN p_payload ? 'start_time' THEN NULLIF(trim(p_payload->>'start_time'), '')
          ELSE v_existing.start_time
        END,
        title = COALESCE(NULLIF(trim(p_payload->>'title'), ''), v_existing.title),
        category = COALESCE(p_payload->>'category', v_existing.category),
        location_name = CASE
          WHEN p_payload ? 'location_name' THEN NULLIF(trim(p_payload->>'location_name'), '')
          ELSE v_existing.location_name
        END,
        notes = CASE
          WHEN p_payload ? 'notes' THEN NULLIF(p_payload->>'notes', '')
          ELSE v_existing.notes
        END,
        estimated_cost = CASE
          WHEN p_payload ? 'estimated_cost' THEN (p_payload->>'estimated_cost')::numeric(12, 2)
          ELSE v_existing.estimated_cost
        END,
        booking_ref = CASE
          WHEN p_payload ? 'booking_ref' THEN NULLIF(trim(p_payload->>'booking_ref'), '')
          ELSE v_existing.booking_ref
        END,
        is_completed = COALESCE((p_payload->>'is_completed')::boolean, v_existing.is_completed),
        sort_order = COALESCE((p_payload->>'sort_order')::integer, v_existing.sort_order),
        deleted_at = CASE
          WHEN p_payload ? 'deleted_at' THEN (p_payload->>'deleted_at')::timestamptz
          ELSE v_existing.deleted_at
        END
    WHERE id = v_item_id
    RETURNING * INTO v_saved;
  ELSE
    INSERT INTO public.itinerary_items (
      id,
      trip_id,
      created_by,
      day_date,
      start_time,
      title,
      category,
      location_name,
      notes,
      estimated_cost,
      booking_ref,
      is_completed,
      sort_order,
      deleted_at
    ) VALUES (
      v_item_id,
      v_trip_id,
      v_uid,
      (p_payload->>'day_date')::date,
      NULLIF(trim(p_payload->>'start_time'), ''),
      trim(p_payload->>'title'),
      COALESCE(p_payload->>'category', 'activity'),
      NULLIF(trim(p_payload->>'location_name'), ''),
      NULLIF(p_payload->>'notes', ''),
      (p_payload->>'estimated_cost')::numeric(12, 2),
      NULLIF(trim(p_payload->>'booking_ref'), ''),
      COALESCE((p_payload->>'is_completed')::boolean, false),
      COALESCE((p_payload->>'sort_order')::integer, 0),
      (p_payload->>'deleted_at')::timestamptz
    )
    RETURNING * INTO v_saved;
  END IF;

  v_result := jsonb_build_object(
    'status', 'applied',
    'item', to_jsonb(v_saved),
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
      p_idempotency_key,
      'itinerary_item',
      v_item_id,
      v_result
    )
    ON CONFLICT (user_id, idempotency_key) DO NOTHING;
  END IF;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_itinerary_item_versioned(jsonb, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.upsert_itinerary_item_versioned(jsonb, integer, text) TO authenticated;
