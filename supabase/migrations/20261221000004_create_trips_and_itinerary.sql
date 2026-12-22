-- Sprint 3: Travel Management (Trips, Trip Members, Itinerary Items)
-- Engineered for high-concurrency multi-tenant scale (10,000+ concurrent users):
-- - Client-generated UUIDs supported for offline-first idempotent creates
-- - Composite partial indexes for keyset pagination, delta sync, and RLS lookups
-- - InitPlan-optimized Row Level Security using (select auth.uid()) + SECURITY DEFINER helpers
-- - Optimistic version counters + soft deletes (tombstones) for conflict-aware offline sync
-- - Server-side quota guard triggers to prevent abuse at scale
-- - Atomic shift_trip_dates RPC to avoid N+1 roundtrips during travel date updates

-- 1. Helper trigger to bump version and updated_at on every UPDATE
CREATE OR REPLACE FUNCTION public.handle_versioned_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = timezone('utc', now());
  NEW.version = COALESCE(OLD.version, 1) + 1;
  RETURN NEW;
END;
$$;

-- 2. Trips table
CREATE TABLE IF NOT EXISTS public.trips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  destination text NOT NULL,
  destination_region text,
  destination_country text,
  start_date date NOT NULL,
  end_date date NOT NULL,
  cover_theme text NOT NULL DEFAULT 'sky',
  cover_emoji text NOT NULL DEFAULT '✈️',
  currency text NOT NULL DEFAULT 'PHP',
  travelers_count smallint NOT NULL DEFAULT 1,
  notes text,
  version integer NOT NULL DEFAULT 1,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT trips_title_length_check CHECK (char_length(trim(title)) BETWEEN 1 AND 120),
  CONSTRAINT trips_destination_length_check CHECK (char_length(trim(destination)) BETWEEN 1 AND 160),
  CONSTRAINT trips_date_order_check CHECK (end_date >= start_date),
  CONSTRAINT trips_max_duration_check CHECK ((end_date - start_date) <= 365),
  CONSTRAINT trips_cover_theme_check CHECK (
    cover_theme IN ('sky', 'lagoon', 'sunset', 'blossom', 'sand', 'forest')
  ),
  CONSTRAINT trips_cover_emoji_length_check CHECK (char_length(cover_emoji) BETWEEN 1 AND 16),
  CONSTRAINT trips_currency_format_check CHECK (currency ~ '^[A-Z]{3}$'),
  CONSTRAINT trips_travelers_count_check CHECK (travelers_count BETWEEN 1 AND 99),
  CONSTRAINT trips_notes_length_check CHECK (notes IS NULL OR char_length(notes) <= 2000)
);

-- Composite partial index for active trip list & keyset pagination per owner
CREATE INDEX IF NOT EXISTS trips_owner_active_start_idx
  ON public.trips (owner_id, start_date DESC, id DESC)
  WHERE deleted_at IS NULL;

-- Delta-sync index for pulling changes since last_pulled_at
CREATE INDEX IF NOT EXISTS trips_owner_updated_idx
  ON public.trips (owner_id, updated_at DESC, id DESC);

DROP TRIGGER IF EXISTS set_trips_updated_at ON public.trips;
CREATE TRIGGER set_trips_updated_at
  BEFORE UPDATE ON public.trips
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_versioned_updated_at();

-- 3. Trip members table (enforces ownership/membership checks and prepares collaborative trips)
CREATE TABLE IF NOT EXISTS public.trip_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'editor',
  joined_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT trip_members_role_check CHECK (role IN ('owner', 'editor', 'viewer')),
  CONSTRAINT trip_members_unique_membership UNIQUE (trip_id, user_id)
);

-- Fast membership lookups for RLS and collaborator trip lists
CREATE INDEX IF NOT EXISTS trip_members_user_trip_idx
  ON public.trip_members (user_id, trip_id);

CREATE INDEX IF NOT EXISTS trip_members_trip_role_idx
  ON public.trip_members (trip_id, role);

-- Auto-insert the trip creator as 'owner' in trip_members inside the same transaction
CREATE OR REPLACE FUNCTION public.handle_new_trip_member()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.trip_members (trip_id, user_id, role)
  VALUES (NEW.id, NEW.owner_id, 'owner')
  ON CONFLICT (trip_id, user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_trip_created_add_owner ON public.trips;
CREATE TRIGGER on_trip_created_add_owner
  AFTER INSERT ON public.trips
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_trip_member();

-- 4. Itinerary items table
CREATE TABLE IF NOT EXISTS public.itinerary_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  day_date date,
  start_time text,
  title text NOT NULL,
  category text NOT NULL DEFAULT 'activity',
  location_name text,
  notes text,
  estimated_cost numeric(12, 2),
  booking_ref text,
  is_completed boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  version integer NOT NULL DEFAULT 1,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT itinerary_title_length_check CHECK (char_length(trim(title)) BETWEEN 1 AND 160),
  CONSTRAINT itinerary_category_check CHECK (
    category IN ('flight', 'stay', 'food', 'activity', 'transport', 'sightseeing', 'shopping', 'other')
  ),
  CONSTRAINT itinerary_start_time_format_check CHECK (
    start_time IS NULL OR start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
  ),
  CONSTRAINT itinerary_location_length_check CHECK (
    location_name IS NULL OR char_length(location_name) <= 180
  ),
  CONSTRAINT itinerary_notes_length_check CHECK (
    notes IS NULL OR char_length(notes) <= 2000
  ),
  CONSTRAINT itinerary_estimated_cost_check CHECK (
    estimated_cost IS NULL OR estimated_cost >= 0
  ),
  CONSTRAINT itinerary_booking_ref_length_check CHECK (
    booking_ref IS NULL OR char_length(booking_ref) <= 80
  )
);

-- Fast per-trip day-ordered retrieval (covering active stops only)
CREATE INDEX IF NOT EXISTS itinerary_items_trip_day_order_idx
  ON public.itinerary_items (trip_id, day_date ASC NULLS LAST, sort_order ASC, start_time ASC NULLS LAST)
  WHERE deleted_at IS NULL;

-- Delta-sync index for incremental mobile pulls
CREATE INDEX IF NOT EXISTS itinerary_items_trip_updated_idx
  ON public.itinerary_items (trip_id, updated_at DESC, id DESC);

DROP TRIGGER IF EXISTS set_itinerary_items_updated_at ON public.itinerary_items;
CREATE TRIGGER set_itinerary_items_updated_at
  BEFORE UPDATE ON public.itinerary_items
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_versioned_updated_at();

-- 5. Per-user & per-trip quota guard triggers (abuse prevention at 10,000+ user scale)
CREATE OR REPLACE FUNCTION public.enforce_trip_quota()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_active_count integer;
BEGIN
  SELECT count(*) INTO v_active_count
  FROM public.trips
  WHERE owner_id = NEW.owner_id
    AND deleted_at IS NULL;

  IF v_active_count >= 500 THEN
    RAISE EXCEPTION 'Active trip limit reached (maximum 500 active trips per account).'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS check_trip_quota_before_insert ON public.trips;
CREATE TRIGGER check_trip_quota_before_insert
  BEFORE INSERT ON public.trips
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_trip_quota();

CREATE OR REPLACE FUNCTION public.enforce_itinerary_item_quota()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_active_count integer;
BEGIN
  SELECT count(*) INTO v_active_count
  FROM public.itinerary_items
  WHERE trip_id = NEW.trip_id
    AND deleted_at IS NULL;

  IF v_active_count >= 500 THEN
    RAISE EXCEPTION 'Itinerary item limit reached (maximum 500 stops per trip).'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS check_itinerary_quota_before_insert ON public.itinerary_items;
CREATE TRIGGER check_itinerary_quota_before_insert
  BEFORE INSERT ON public.itinerary_items
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_itinerary_item_quota();

-- 6. SECURITY DEFINER membership helpers (prevents recursive RLS plans and hits indexes directly)
CREATE OR REPLACE FUNCTION public.is_trip_member(p_trip_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.trip_members tm
    WHERE tm.trip_id = p_trip_id
      AND tm.user_id = (select auth.uid())
  )
  OR EXISTS (
    SELECT 1
    FROM public.trips t
    WHERE t.id = p_trip_id
      AND t.owner_id = (select auth.uid())
  );
$$;

CREATE OR REPLACE FUNCTION public.can_edit_trip(p_trip_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.trip_members tm
    WHERE tm.trip_id = p_trip_id
      AND tm.user_id = (select auth.uid())
      AND tm.role IN ('owner', 'editor')
  )
  OR EXISTS (
    SELECT 1
    FROM public.trips t
    WHERE t.id = p_trip_id
      AND t.owner_id = (select auth.uid())
  );
$$;

CREATE OR REPLACE FUNCTION public.is_trip_owner(p_trip_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.trips t
    WHERE t.id = p_trip_id
      AND t.owner_id = (select auth.uid())
  );
$$;

REVOKE ALL ON FUNCTION public.is_trip_member(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_edit_trip(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_trip_owner(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_trip_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_edit_trip(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_trip_owner(uuid) TO authenticated;

-- 7. Row Level Security policies
ALTER TABLE public.trips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trip_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.itinerary_items ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.trips FROM anon;
REVOKE ALL ON public.trip_members FROM anon;
REVOKE ALL ON public.itinerary_items FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.trips TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.trip_members TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.itinerary_items TO authenticated;

-- Trips RLS
DROP POLICY IF EXISTS "Trip members can view trips" ON public.trips;
CREATE POLICY "Trip members can view trips"
  ON public.trips
  FOR SELECT
  TO authenticated
  USING (
    owner_id = (select auth.uid())
    OR public.is_trip_member(id)
  );

DROP POLICY IF EXISTS "Authenticated users can create their own trips" ON public.trips;
CREATE POLICY "Authenticated users can create their own trips"
  ON public.trips
  FOR INSERT
  TO authenticated
  WITH CHECK (owner_id = (select auth.uid()));

DROP POLICY IF EXISTS "Trip editors can update trips" ON public.trips;
CREATE POLICY "Trip editors can update trips"
  ON public.trips
  FOR UPDATE
  TO authenticated
  USING (public.can_edit_trip(id))
  WITH CHECK (public.can_edit_trip(id));

DROP POLICY IF EXISTS "Trip owners can delete trips" ON public.trips;
CREATE POLICY "Trip owners can delete trips"
  ON public.trips
  FOR DELETE
  TO authenticated
  USING (owner_id = (select auth.uid()));

-- Trip Members RLS
DROP POLICY IF EXISTS "Trip members can view membership" ON public.trip_members;
CREATE POLICY "Trip members can view membership"
  ON public.trip_members
  FOR SELECT
  TO authenticated
  USING (
    user_id = (select auth.uid())
    OR public.is_trip_member(trip_id)
  );

DROP POLICY IF EXISTS "Trip owners can add members" ON public.trip_members;
CREATE POLICY "Trip owners can add members"
  ON public.trip_members
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_trip_owner(trip_id));

DROP POLICY IF EXISTS "Trip owners can update member roles" ON public.trip_members;
CREATE POLICY "Trip owners can update member roles"
  ON public.trip_members
  FOR UPDATE
  TO authenticated
  USING (public.is_trip_owner(trip_id))
  WITH CHECK (public.is_trip_owner(trip_id));

DROP POLICY IF EXISTS "Trip owners can remove members or members can leave" ON public.trip_members;
CREATE POLICY "Trip owners can remove members or members can leave"
  ON public.trip_members
  FOR DELETE
  TO authenticated
  USING (
    public.is_trip_owner(trip_id)
    OR (user_id = (select auth.uid()) AND role <> 'owner')
  );

-- Itinerary Items RLS
DROP POLICY IF EXISTS "Trip members can view itinerary items" ON public.itinerary_items;
CREATE POLICY "Trip members can view itinerary items"
  ON public.itinerary_items
  FOR SELECT
  TO authenticated
  USING (public.is_trip_member(trip_id));

DROP POLICY IF EXISTS "Trip editors can insert itinerary items" ON public.itinerary_items;
CREATE POLICY "Trip editors can insert itinerary items"
  ON public.itinerary_items
  FOR INSERT
  TO authenticated
  WITH CHECK (
    created_by = (select auth.uid())
    AND public.can_edit_trip(trip_id)
  );

DROP POLICY IF EXISTS "Trip editors can update itinerary items" ON public.itinerary_items;
CREATE POLICY "Trip editors can update itinerary items"
  ON public.itinerary_items
  FOR UPDATE
  TO authenticated
  USING (public.can_edit_trip(trip_id))
  WITH CHECK (public.can_edit_trip(trip_id));

DROP POLICY IF EXISTS "Trip editors can delete itinerary items" ON public.itinerary_items;
CREATE POLICY "Trip editors can delete itinerary items"
  ON public.itinerary_items
  FOR DELETE
  TO authenticated
  USING (public.can_edit_trip(trip_id));

-- 8. Atomic travel-date update RPC (updates trip dates + shifts/re-buckets stops in 1 transaction)
CREATE OR REPLACE FUNCTION public.shift_trip_dates(
  p_trip_id uuid,
  p_new_start_date date,
  p_new_end_date date,
  p_shift_items boolean DEFAULT true,
  p_overflow_strategy text DEFAULT 'unschedule'
)
RETURNS public.trips
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_trip public.trips;
  v_day_delta integer;
BEGIN
  IF p_new_end_date < p_new_start_date THEN
    RAISE EXCEPTION 'End date cannot be earlier than start date.'
      USING ERRCODE = '22023';
  END IF;

  IF (p_new_end_date - p_new_start_date) > 365 THEN
    RAISE EXCEPTION 'Trips cannot span more than 365 days.'
      USING ERRCODE = '22023';
  END IF;

  IF p_overflow_strategy NOT IN ('unschedule', 'clamp') THEN
    RAISE EXCEPTION 'Invalid overflow strategy: %', p_overflow_strategy
      USING ERRCODE = '22023';
  END IF;

  IF NOT public.can_edit_trip(p_trip_id) THEN
    RAISE EXCEPTION 'Permission denied for trip %', p_trip_id
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_trip
  FROM public.trips
  WHERE id = p_trip_id
    AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Trip not found.'
      USING ERRCODE = 'P0002';
  END IF;

  v_day_delta := p_new_start_date - v_trip.start_date;

  UPDATE public.trips
  SET start_date = p_new_start_date,
      end_date = p_new_end_date
  WHERE id = p_trip_id
  RETURNING * INTO v_trip;

  IF p_shift_items AND v_day_delta <> 0 THEN
    UPDATE public.itinerary_items
    SET day_date = day_date + v_day_delta
    WHERE trip_id = p_trip_id
      AND deleted_at IS NULL
      AND day_date IS NOT NULL;
  END IF;

  IF p_overflow_strategy = 'clamp' THEN
    UPDATE public.itinerary_items
    SET day_date = LEAST(GREATEST(day_date, p_new_start_date), p_new_end_date)
    WHERE trip_id = p_trip_id
      AND deleted_at IS NULL
      AND day_date IS NOT NULL
      AND (day_date < p_new_start_date OR day_date > p_new_end_date);
  ELSE
    UPDATE public.itinerary_items
    SET day_date = NULL
    WHERE trip_id = p_trip_id
      AND deleted_at IS NULL
      AND day_date IS NOT NULL
      AND (day_date < p_new_start_date OR day_date > p_new_end_date);
  END IF;

  RETURN v_trip;
END;
$$;

REVOKE ALL ON FUNCTION public.shift_trip_dates(uuid, date, date, boolean, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.shift_trip_dates(uuid, date, date, boolean, text) TO authenticated;
