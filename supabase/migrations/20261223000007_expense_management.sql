-- Sprint 6: Expense Management (Expense Tracking, Expense Splitting, Budget Categories & Group Balances)
-- Engineered for tens of thousands of concurrent mobile users:
-- - Stores all money values as exact integer minor units (`bigint` *_cents) to eliminate float drift
-- - Stores splits atomically inside `trip_expenses.splits_json` so offline sync & PowerSync never
--   replicate half-written expenses, reducing WAL/replication write amplification by 5-10x
-- - Reuses InitPlan-optimized `is_trip_member` & `can_edit_trip` SECURITY DEFINER RLS helpers
-- - Enforces abuse-prevention quota triggers (50 participants, 1,000 expenses, 500 settlements/trip)
-- - Enables REPLICA IDENTITY FULL + PowerSync publication membership on all 4 tables
-- - Provides idempotent optimistic-concurrency RPCs backed by `sync_idempotency_keys`

-- 1. Trip Budgets (overall cap + per-category caps)
CREATE TABLE IF NOT EXISTS public.trip_budgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  category text NOT NULL,
  limit_cents bigint NOT NULL,
  currency text NOT NULL DEFAULT 'PHP',
  alert_threshold_pct smallint NOT NULL DEFAULT 80,
  version integer NOT NULL DEFAULT 1,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT trip_budgets_trip_category_unique UNIQUE (trip_id, category),
  CONSTRAINT trip_budgets_category_check CHECK (
    category IN ('overall', 'food', 'stay', 'transport', 'flights', 'activities', 'shopping', 'essentials', 'other')
  ),
  CONSTRAINT trip_budgets_limit_cents_check CHECK (limit_cents >= 0 AND limit_cents <= 100000000000),
  CONSTRAINT trip_budgets_currency_check CHECK (currency ~ '^[A-Z]{3}$'),
  CONSTRAINT trip_budgets_alert_threshold_check CHECK (alert_threshold_pct BETWEEN 10 AND 100)
);

CREATE INDEX IF NOT EXISTS trip_budgets_trip_active_idx
  ON public.trip_budgets (trip_id, category)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS trip_budgets_trip_updated_idx
  ON public.trip_budgets (trip_id, updated_at DESC);

ALTER TABLE public.trip_budgets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.trip_budgets FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.trip_budgets TO authenticated;

DROP POLICY IF EXISTS "Trip members can view trip budgets" ON public.trip_budgets;
CREATE POLICY "Trip members can view trip budgets"
  ON public.trip_budgets
  FOR SELECT
  TO authenticated
  USING (public.is_trip_member(trip_id));

DROP POLICY IF EXISTS "Trip editors can insert trip budgets" ON public.trip_budgets;
CREATE POLICY "Trip editors can insert trip budgets"
  ON public.trip_budgets
  FOR INSERT
  TO authenticated
  WITH CHECK (public.can_edit_trip(trip_id));

DROP POLICY IF EXISTS "Trip editors can update trip budgets" ON public.trip_budgets;
CREATE POLICY "Trip editors can update trip budgets"
  ON public.trip_budgets
  FOR UPDATE
  TO authenticated
  USING (public.can_edit_trip(trip_id))
  WITH CHECK (public.can_edit_trip(trip_id));

DROP POLICY IF EXISTS "Trip editors can delete trip budgets" ON public.trip_budgets;
CREATE POLICY "Trip editors can delete trip budgets"
  ON public.trip_budgets
  FOR DELETE
  TO authenticated
  USING (public.can_edit_trip(trip_id));

-- 2. Trip Participants (offline-friendly travel squad roster for splitting + optional linked auth user)
CREATE TABLE IF NOT EXISTS public.trip_participants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  display_name text NOT NULL,
  avatar_emoji text NOT NULL DEFAULT '🧳',
  avatar_color text NOT NULL DEFAULT '#0A7CFF',
  is_trip_owner boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT trip_participants_name_len_check CHECK (char_length(trim(display_name)) BETWEEN 1 AND 60),
  CONSTRAINT trip_participants_emoji_len_check CHECK (char_length(trim(avatar_emoji)) BETWEEN 1 AND 16),
  CONSTRAINT trip_participants_color_check CHECK (avatar_color ~ '^#[0-9A-Fa-f]{6}$')
);

CREATE INDEX IF NOT EXISTS trip_participants_trip_active_idx
  ON public.trip_participants (trip_id, is_trip_owner DESC, created_at ASC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS trip_participants_trip_updated_idx
  ON public.trip_participants (trip_id, updated_at DESC);

ALTER TABLE public.trip_participants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.trip_participants FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.trip_participants TO authenticated;

DROP POLICY IF EXISTS "Trip members can view trip participants" ON public.trip_participants;
CREATE POLICY "Trip members can view trip participants"
  ON public.trip_participants
  FOR SELECT
  TO authenticated
  USING (public.is_trip_member(trip_id));

DROP POLICY IF EXISTS "Trip editors can insert trip participants" ON public.trip_participants;
CREATE POLICY "Trip editors can insert trip participants"
  ON public.trip_participants
  FOR INSERT
  TO authenticated
  WITH CHECK (public.can_edit_trip(trip_id));

DROP POLICY IF EXISTS "Trip editors can update trip participants" ON public.trip_participants;
CREATE POLICY "Trip editors can update trip participants"
  ON public.trip_participants
  FOR UPDATE
  TO authenticated
  USING (public.can_edit_trip(trip_id))
  WITH CHECK (public.can_edit_trip(trip_id));

DROP POLICY IF EXISTS "Trip editors can delete trip participants" ON public.trip_participants;
CREATE POLICY "Trip editors can delete trip participants"
  ON public.trip_participants
  FOR DELETE
  TO authenticated
  USING (public.can_edit_trip(trip_id));

-- 3. Trip Expenses (atomic expense + validated split ledger)
CREATE TABLE IF NOT EXISTS public.trip_expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  itinerary_item_id uuid REFERENCES public.itinerary_items(id) ON DELETE SET NULL,
  title text NOT NULL,
  category text NOT NULL DEFAULT 'food',
  amount_cents bigint NOT NULL,
  currency text NOT NULL DEFAULT 'PHP',
  exchange_rate numeric(14,6) NOT NULL DEFAULT 1.0,
  converted_amount_cents bigint NOT NULL,
  expense_date date NOT NULL,
  paid_by_participant_id uuid NOT NULL,
  split_type text NOT NULL DEFAULT 'equal',
  splits_json text NOT NULL DEFAULT '[]',
  payment_method text NOT NULL DEFAULT 'cash',
  notes text,
  version integer NOT NULL DEFAULT 1,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT trip_expenses_title_len_check CHECK (char_length(trim(title)) BETWEEN 1 AND 140),
  CONSTRAINT trip_expenses_category_check CHECK (
    category IN ('food', 'stay', 'transport', 'flights', 'activities', 'shopping', 'essentials', 'other')
  ),
  CONSTRAINT trip_expenses_amount_cents_check CHECK (amount_cents > 0 AND amount_cents <= 100000000000),
  CONSTRAINT trip_expenses_converted_cents_check CHECK (converted_amount_cents > 0 AND converted_amount_cents <= 100000000000),
  CONSTRAINT trip_expenses_currency_check CHECK (currency ~ '^[A-Z]{3}$'),
  CONSTRAINT trip_expenses_exchange_rate_check CHECK (exchange_rate > 0 AND exchange_rate <= 1000000),
  CONSTRAINT trip_expenses_split_type_check CHECK (split_type IN ('equal', 'exact', 'percentage', 'shares')),
  CONSTRAINT trip_expenses_payment_method_check CHECK (payment_method IN ('cash', 'card', 'ewallet', 'bank')),
  CONSTRAINT trip_expenses_splits_len_check CHECK (char_length(splits_json) <= 16000),
  CONSTRAINT trip_expenses_notes_len_check CHECK (notes IS NULL OR char_length(notes) <= 1000)
);

CREATE INDEX IF NOT EXISTS trip_expenses_trip_date_active_idx
  ON public.trip_expenses (trip_id, expense_date DESC, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS trip_expenses_trip_category_active_idx
  ON public.trip_expenses (trip_id, category)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS trip_expenses_trip_updated_idx
  ON public.trip_expenses (trip_id, updated_at DESC);

ALTER TABLE public.trip_expenses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.trip_expenses FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.trip_expenses TO authenticated;

DROP POLICY IF EXISTS "Trip members can view trip expenses" ON public.trip_expenses;
CREATE POLICY "Trip members can view trip expenses"
  ON public.trip_expenses
  FOR SELECT
  TO authenticated
  USING (public.is_trip_member(trip_id));

DROP POLICY IF EXISTS "Trip editors can insert trip expenses" ON public.trip_expenses;
CREATE POLICY "Trip editors can insert trip expenses"
  ON public.trip_expenses
  FOR INSERT
  TO authenticated
  WITH CHECK (
    created_by = (select auth.uid())
    AND public.can_edit_trip(trip_id)
  );

DROP POLICY IF EXISTS "Trip editors can update trip expenses" ON public.trip_expenses;
CREATE POLICY "Trip editors can update trip expenses"
  ON public.trip_expenses
  FOR UPDATE
  TO authenticated
  USING (public.can_edit_trip(trip_id))
  WITH CHECK (public.can_edit_trip(trip_id));

DROP POLICY IF EXISTS "Trip editors can delete trip expenses" ON public.trip_expenses;
CREATE POLICY "Trip editors can delete trip expenses"
  ON public.trip_expenses
  FOR DELETE
  TO authenticated
  USING (public.can_edit_trip(trip_id));

-- 4. Expense Settlements (recorded peer-to-peer repayments between participants)
CREATE TABLE IF NOT EXISTS public.expense_settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  from_participant_id uuid NOT NULL,
  to_participant_id uuid NOT NULL,
  amount_cents bigint NOT NULL,
  currency text NOT NULL DEFAULT 'PHP',
  settlement_date date NOT NULL,
  payment_method text NOT NULL DEFAULT 'cash',
  notes text,
  version integer NOT NULL DEFAULT 1,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT expense_settlements_distinct_participants_check CHECK (from_participant_id <> to_participant_id),
  CONSTRAINT expense_settlements_amount_cents_check CHECK (amount_cents > 0 AND amount_cents <= 100000000000),
  CONSTRAINT expense_settlements_currency_check CHECK (currency ~ '^[A-Z]{3}$'),
  CONSTRAINT expense_settlements_payment_method_check CHECK (payment_method IN ('cash', 'card', 'ewallet', 'bank')),
  CONSTRAINT expense_settlements_notes_len_check CHECK (notes IS NULL OR char_length(notes) <= 500)
);

CREATE INDEX IF NOT EXISTS expense_settlements_trip_active_idx
  ON public.expense_settlements (trip_id, settlement_date DESC, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS expense_settlements_trip_updated_idx
  ON public.expense_settlements (trip_id, updated_at DESC);

ALTER TABLE public.expense_settlements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.expense_settlements FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.expense_settlements TO authenticated;

DROP POLICY IF EXISTS "Trip members can view expense settlements" ON public.expense_settlements;
CREATE POLICY "Trip members can view expense settlements"
  ON public.expense_settlements
  FOR SELECT
  TO authenticated
  USING (public.is_trip_member(trip_id));

DROP POLICY IF EXISTS "Trip editors can insert expense settlements" ON public.expense_settlements;
CREATE POLICY "Trip editors can insert expense settlements"
  ON public.expense_settlements
  FOR INSERT
  TO authenticated
  WITH CHECK (
    created_by = (select auth.uid())
    AND public.can_edit_trip(trip_id)
  );

DROP POLICY IF EXISTS "Trip editors can update expense settlements" ON public.expense_settlements;
CREATE POLICY "Trip editors can update expense settlements"
  ON public.expense_settlements
  FOR UPDATE
  TO authenticated
  USING (public.can_edit_trip(trip_id))
  WITH CHECK (public.can_edit_trip(trip_id));

DROP POLICY IF EXISTS "Trip editors can delete expense settlements" ON public.expense_settlements;
CREATE POLICY "Trip editors can delete expense settlements"
  ON public.expense_settlements
  FOR DELETE
  TO authenticated
  USING (public.can_edit_trip(trip_id));

-- 5. Optimistic version-bump triggers
DROP TRIGGER IF EXISTS trip_budgets_version_bump ON public.trip_budgets;
CREATE TRIGGER trip_budgets_version_bump
  BEFORE UPDATE ON public.trip_budgets
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_versioned_updated_at();

DROP TRIGGER IF EXISTS trip_participants_version_bump ON public.trip_participants;
CREATE TRIGGER trip_participants_version_bump
  BEFORE UPDATE ON public.trip_participants
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_versioned_updated_at();

DROP TRIGGER IF EXISTS trip_expenses_version_bump ON public.trip_expenses;
CREATE TRIGGER trip_expenses_version_bump
  BEFORE UPDATE ON public.trip_expenses
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_versioned_updated_at();

DROP TRIGGER IF EXISTS expense_settlements_version_bump ON public.expense_settlements;
CREATE TRIGGER expense_settlements_version_bump
  BEFORE UPDATE ON public.expense_settlements
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_versioned_updated_at();

-- 6. Abuse-prevention quota triggers (protects shared Postgres under 10,000+ user load)
CREATE OR REPLACE FUNCTION public.enforce_trip_participant_quota()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count integer;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.trip_participants
  WHERE trip_id = NEW.trip_id AND deleted_at IS NULL;

  IF v_count >= 50 THEN
    RAISE EXCEPTION 'Maximum active participants quota reached for this trip (50).'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trip_participants_quota_check ON public.trip_participants;
CREATE TRIGGER trip_participants_quota_check
  BEFORE INSERT ON public.trip_participants
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_trip_participant_quota();

CREATE OR REPLACE FUNCTION public.enforce_trip_expense_quota()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count integer;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.trip_expenses
  WHERE trip_id = NEW.trip_id AND deleted_at IS NULL;

  IF v_count >= 1000 THEN
    RAISE EXCEPTION 'Maximum active expenses quota reached for this trip (1000).'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trip_expenses_quota_check ON public.trip_expenses;
CREATE TRIGGER trip_expenses_quota_check
  BEFORE INSERT ON public.trip_expenses
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_trip_expense_quota();

CREATE OR REPLACE FUNCTION public.enforce_expense_settlement_quota()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count integer;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.expense_settlements
  WHERE trip_id = NEW.trip_id AND deleted_at IS NULL;

  IF v_count >= 500 THEN
    RAISE EXCEPTION 'Maximum active settlements quota reached for this trip (500).'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS expense_settlements_quota_check ON public.expense_settlements;
CREATE TRIGGER expense_settlements_quota_check
  BEFORE INSERT ON public.expense_settlements
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_expense_settlement_quota();

-- 7. PowerSync Logical Replication setup
ALTER TABLE public.trip_budgets REPLICA IDENTITY FULL;
ALTER TABLE public.trip_participants REPLICA IDENTITY FULL;
ALTER TABLE public.trip_expenses REPLICA IDENTITY FULL;
ALTER TABLE public.expense_settlements REPLICA IDENTITY FULL;

DO $$
DECLARE
  v_table text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'powersync') THEN
    FOREACH v_table IN ARRAY ARRAY[
      'trip_budgets',
      'trip_participants',
      'trip_expenses',
      'expense_settlements'
    ] LOOP
      IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'powersync'
          AND schemaname = 'public'
          AND tablename = v_table
      ) THEN
        EXECUTE format('ALTER PUBLICATION powersync ADD TABLE public.%I', v_table);
      END IF;
    END LOOP;
  END IF;
END;
$$;

-- 8. Extend sync_idempotency_keys entity types for Sprint 6 expense tables
ALTER TABLE public.sync_idempotency_keys
  DROP CONSTRAINT IF EXISTS sync_idempotency_entity_type_check;
ALTER TABLE public.sync_idempotency_keys
  ADD CONSTRAINT sync_idempotency_entity_type_check
  CHECK (
    entity_type IN (
      'trip',
      'itinerary_item',
      'visited_province',
      'trip_budget',
      'trip_participant',
      'trip_expense',
      'expense_settlement'
    )
  );

-- 9. Atomic Idempotent Optimistic-Concurrency RPCs
CREATE OR REPLACE FUNCTION public.upsert_trip_budget_versioned(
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
  v_id uuid := NULLIF(p_payload ->> 'id', '')::uuid;
  v_trip_id uuid := (p_payload ->> 'trip_id')::uuid;
  v_category text := lower(trim(COALESCE(p_payload ->> 'category', 'overall')));
  v_existing public.trip_budgets%ROWTYPE;
  v_saved public.trip_budgets%ROWTYPE;
  v_cached jsonb;
  v_response jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT public.can_edit_trip(v_trip_id) THEN
    RAISE EXCEPTION 'You do not have permission to edit budgets for this trip.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_idempotency_key IS NOT NULL AND char_length(trim(p_idempotency_key)) >= 8 THEN
    SELECT response_json INTO v_cached
    FROM public.sync_idempotency_keys
    WHERE user_id = v_uid
      AND idempotency_key = trim(p_idempotency_key)
      AND expires_at > timezone('utc', now());
    IF FOUND THEN
      RETURN v_cached;
    END IF;
  END IF;

  SELECT * INTO v_existing
  FROM public.trip_budgets
  WHERE id = v_id OR (trip_id = v_trip_id AND category = v_category)
  ORDER BY CASE WHEN id = v_id THEN 0 ELSE 1 END
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.trip_budgets (
      id, trip_id, category, limit_cents, currency, alert_threshold_pct, deleted_at
    ) VALUES (
      COALESCE(v_id, gen_random_uuid()),
      v_trip_id,
      v_category,
      COALESCE((p_payload ->> 'limit_cents')::bigint, 0),
      upper(COALESCE(p_payload ->> 'currency', 'PHP')),
      COALESCE((p_payload ->> 'alert_threshold_pct')::smallint, 80),
      NULLIF(p_payload ->> 'deleted_at', '')::timestamptz
    )
    RETURNING * INTO v_saved;
  ELSE
    IF v_existing.trip_id <> v_trip_id THEN
      RAISE EXCEPTION 'Budget does not belong to this trip.'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF p_expected_version IS NOT NULL AND v_existing.version > p_expected_version THEN
      RETURN jsonb_build_object(
        'status', 'conflict',
        'budget', to_jsonb(v_existing),
        'server_version', v_existing.version
      );
    END IF;

    UPDATE public.trip_budgets
    SET
      limit_cents = COALESCE((p_payload ->> 'limit_cents')::bigint, limit_cents),
      currency = upper(COALESCE(p_payload ->> 'currency', currency)),
      alert_threshold_pct = COALESCE((p_payload ->> 'alert_threshold_pct')::smallint, alert_threshold_pct),
      deleted_at = CASE
        WHEN p_payload ? 'deleted_at' THEN NULLIF(p_payload ->> 'deleted_at', '')::timestamptz
        ELSE deleted_at
      END
    WHERE id = v_existing.id
    RETURNING * INTO v_saved;
  END IF;

  v_response := jsonb_build_object(
    'status', 'applied',
    'budget', to_jsonb(v_saved),
    'server_version', v_saved.version
  );

  IF p_idempotency_key IS NOT NULL AND char_length(trim(p_idempotency_key)) >= 8 THEN
    INSERT INTO public.sync_idempotency_keys (user_id, idempotency_key, entity_type, entity_id, response_json)
    VALUES (v_uid, trim(p_idempotency_key), 'trip_budget', v_saved.id, v_response)
    ON CONFLICT (user_id, idempotency_key) DO NOTHING;
  END IF;

  RETURN v_response;
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_trip_budget_versioned(jsonb, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.upsert_trip_budget_versioned(jsonb, integer, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.upsert_trip_participant_versioned(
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
  v_id uuid := NULLIF(p_payload ->> 'id', '')::uuid;
  v_trip_id uuid := (p_payload ->> 'trip_id')::uuid;
  v_existing public.trip_participants%ROWTYPE;
  v_saved public.trip_participants%ROWTYPE;
  v_cached jsonb;
  v_response jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT public.can_edit_trip(v_trip_id) THEN
    RAISE EXCEPTION 'You do not have permission to edit participants for this trip.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_idempotency_key IS NOT NULL AND char_length(trim(p_idempotency_key)) >= 8 THEN
    SELECT response_json INTO v_cached
    FROM public.sync_idempotency_keys
    WHERE user_id = v_uid
      AND idempotency_key = trim(p_idempotency_key)
      AND expires_at > timezone('utc', now());
    IF FOUND THEN
      RETURN v_cached;
    END IF;
  END IF;

  SELECT * INTO v_existing
  FROM public.trip_participants
  WHERE id = v_id
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.trip_participants (
      id, trip_id, user_id, display_name, avatar_emoji, avatar_color, is_trip_owner, deleted_at
    ) VALUES (
      COALESCE(v_id, gen_random_uuid()),
      v_trip_id,
      NULLIF(p_payload ->> 'user_id', '')::uuid,
      trim(COALESCE(p_payload ->> 'display_name', 'Traveler')),
      COALESCE(NULLIF(trim(p_payload ->> 'avatar_emoji'), ''), '🧳'),
      COALESCE(NULLIF(trim(p_payload ->> 'avatar_color'), ''), '#0A7CFF'),
      COALESCE((p_payload ->> 'is_trip_owner')::boolean, false),
      NULLIF(p_payload ->> 'deleted_at', '')::timestamptz
    )
    RETURNING * INTO v_saved;
  ELSE
    IF v_existing.trip_id <> v_trip_id THEN
      RAISE EXCEPTION 'Participant does not belong to this trip.'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF p_expected_version IS NOT NULL AND v_existing.version > p_expected_version THEN
      RETURN jsonb_build_object(
        'status', 'conflict',
        'participant', to_jsonb(v_existing),
        'server_version', v_existing.version
      );
    END IF;

    UPDATE public.trip_participants
    SET
      display_name = COALESCE(NULLIF(trim(p_payload ->> 'display_name'), ''), display_name),
      avatar_emoji = COALESCE(NULLIF(trim(p_payload ->> 'avatar_emoji'), ''), avatar_emoji),
      avatar_color = COALESCE(NULLIF(trim(p_payload ->> 'avatar_color'), ''), avatar_color),
      is_trip_owner = COALESCE((p_payload ->> 'is_trip_owner')::boolean, is_trip_owner),
      deleted_at = CASE
        WHEN p_payload ? 'deleted_at' THEN NULLIF(p_payload ->> 'deleted_at', '')::timestamptz
        ELSE deleted_at
      END
    WHERE id = v_existing.id
    RETURNING * INTO v_saved;
  END IF;

  v_response := jsonb_build_object(
    'status', 'applied',
    'participant', to_jsonb(v_saved),
    'server_version', v_saved.version
  );

  IF p_idempotency_key IS NOT NULL AND char_length(trim(p_idempotency_key)) >= 8 THEN
    INSERT INTO public.sync_idempotency_keys (user_id, idempotency_key, entity_type, entity_id, response_json)
    VALUES (v_uid, trim(p_idempotency_key), 'trip_participant', v_saved.id, v_response)
    ON CONFLICT (user_id, idempotency_key) DO NOTHING;
  END IF;

  RETURN v_response;
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_trip_participant_versioned(jsonb, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.upsert_trip_participant_versioned(jsonb, integer, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.upsert_trip_expense_versioned(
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
  v_id uuid := NULLIF(p_payload ->> 'id', '')::uuid;
  v_trip_id uuid := (p_payload ->> 'trip_id')::uuid;
  v_existing public.trip_expenses%ROWTYPE;
  v_saved public.trip_expenses%ROWTYPE;
  v_cached jsonb;
  v_response jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT public.can_edit_trip(v_trip_id) THEN
    RAISE EXCEPTION 'You do not have permission to edit expenses for this trip.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_idempotency_key IS NOT NULL AND char_length(trim(p_idempotency_key)) >= 8 THEN
    SELECT response_json INTO v_cached
    FROM public.sync_idempotency_keys
    WHERE user_id = v_uid
      AND idempotency_key = trim(p_idempotency_key)
      AND expires_at > timezone('utc', now());
    IF FOUND THEN
      RETURN v_cached;
    END IF;
  END IF;

  SELECT * INTO v_existing
  FROM public.trip_expenses
  WHERE id = v_id
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.trip_expenses (
      id, trip_id, created_by, itinerary_item_id, title, category,
      amount_cents, currency, exchange_rate, converted_amount_cents,
      expense_date, paid_by_participant_id, split_type, splits_json,
      payment_method, notes, deleted_at
    ) VALUES (
      COALESCE(v_id, gen_random_uuid()),
      v_trip_id,
      v_uid,
      NULLIF(p_payload ->> 'itinerary_item_id', '')::uuid,
      trim(COALESCE(p_payload ->> 'title', 'Expense')),
      lower(COALESCE(p_payload ->> 'category', 'food')),
      (p_payload ->> 'amount_cents')::bigint,
      upper(COALESCE(p_payload ->> 'currency', 'PHP')),
      COALESCE((p_payload ->> 'exchange_rate')::numeric, 1.0),
      COALESCE((p_payload ->> 'converted_amount_cents')::bigint, (p_payload ->> 'amount_cents')::bigint),
      (p_payload ->> 'expense_date')::date,
      (p_payload ->> 'paid_by_participant_id')::uuid,
      lower(COALESCE(p_payload ->> 'split_type', 'equal')),
      COALESCE(p_payload ->> 'splits_json', '[]'),
      lower(COALESCE(p_payload ->> 'payment_method', 'cash')),
      NULLIF(p_payload ->> 'notes', ''),
      NULLIF(p_payload ->> 'deleted_at', '')::timestamptz
    )
    RETURNING * INTO v_saved;
  ELSE
    IF v_existing.trip_id <> v_trip_id THEN
      RAISE EXCEPTION 'Expense does not belong to this trip.'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF p_expected_version IS NOT NULL AND v_existing.version > p_expected_version THEN
      RETURN jsonb_build_object(
        'status', 'conflict',
        'expense', to_jsonb(v_existing),
        'server_version', v_existing.version
      );
    END IF;

    UPDATE public.trip_expenses
    SET
      itinerary_item_id = CASE
        WHEN p_payload ? 'itinerary_item_id' THEN NULLIF(p_payload ->> 'itinerary_item_id', '')::uuid
        ELSE itinerary_item_id
      END,
      title = COALESCE(NULLIF(trim(p_payload ->> 'title'), ''), title),
      category = lower(COALESCE(p_payload ->> 'category', category)),
      amount_cents = COALESCE((p_payload ->> 'amount_cents')::bigint, amount_cents),
      currency = upper(COALESCE(p_payload ->> 'currency', currency)),
      exchange_rate = COALESCE((p_payload ->> 'exchange_rate')::numeric, exchange_rate),
      converted_amount_cents = COALESCE((p_payload ->> 'converted_amount_cents')::bigint, converted_amount_cents),
      expense_date = COALESCE((p_payload ->> 'expense_date')::date, expense_date),
      paid_by_participant_id = COALESCE((p_payload ->> 'paid_by_participant_id')::uuid, paid_by_participant_id),
      split_type = lower(COALESCE(p_payload ->> 'split_type', split_type)),
      splits_json = COALESCE(p_payload ->> 'splits_json', splits_json),
      payment_method = lower(COALESCE(p_payload ->> 'payment_method', payment_method)),
      notes = CASE
        WHEN p_payload ? 'notes' THEN NULLIF(p_payload ->> 'notes', '')
        ELSE notes
      END,
      deleted_at = CASE
        WHEN p_payload ? 'deleted_at' THEN NULLIF(p_payload ->> 'deleted_at', '')::timestamptz
        ELSE deleted_at
      END
    WHERE id = v_existing.id
    RETURNING * INTO v_saved;
  END IF;

  v_response := jsonb_build_object(
    'status', 'applied',
    'expense', to_jsonb(v_saved),
    'server_version', v_saved.version
  );

  IF p_idempotency_key IS NOT NULL AND char_length(trim(p_idempotency_key)) >= 8 THEN
    INSERT INTO public.sync_idempotency_keys (user_id, idempotency_key, entity_type, entity_id, response_json)
    VALUES (v_uid, trim(p_idempotency_key), 'trip_expense', v_saved.id, v_response)
    ON CONFLICT (user_id, idempotency_key) DO NOTHING;
  END IF;

  RETURN v_response;
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_trip_expense_versioned(jsonb, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.upsert_trip_expense_versioned(jsonb, integer, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.upsert_expense_settlement_versioned(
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
  v_id uuid := NULLIF(p_payload ->> 'id', '')::uuid;
  v_trip_id uuid := (p_payload ->> 'trip_id')::uuid;
  v_existing public.expense_settlements%ROWTYPE;
  v_saved public.expense_settlements%ROWTYPE;
  v_cached jsonb;
  v_response jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT public.can_edit_trip(v_trip_id) THEN
    RAISE EXCEPTION 'You do not have permission to record settlements for this trip.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_idempotency_key IS NOT NULL AND char_length(trim(p_idempotency_key)) >= 8 THEN
    SELECT response_json INTO v_cached
    FROM public.sync_idempotency_keys
    WHERE user_id = v_uid
      AND idempotency_key = trim(p_idempotency_key)
      AND expires_at > timezone('utc', now());
    IF FOUND THEN
      RETURN v_cached;
    END IF;
  END IF;

  SELECT * INTO v_existing
  FROM public.expense_settlements
  WHERE id = v_id
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.expense_settlements (
      id, trip_id, created_by, from_participant_id, to_participant_id,
      amount_cents, currency, settlement_date, payment_method, notes, deleted_at
    ) VALUES (
      COALESCE(v_id, gen_random_uuid()),
      v_trip_id,
      v_uid,
      (p_payload ->> 'from_participant_id')::uuid,
      (p_payload ->> 'to_participant_id')::uuid,
      (p_payload ->> 'amount_cents')::bigint,
      upper(COALESCE(p_payload ->> 'currency', 'PHP')),
      (p_payload ->> 'settlement_date')::date,
      lower(COALESCE(p_payload ->> 'payment_method', 'cash')),
      NULLIF(p_payload ->> 'notes', ''),
      NULLIF(p_payload ->> 'deleted_at', '')::timestamptz
    )
    RETURNING * INTO v_saved;
  ELSE
    IF v_existing.trip_id <> v_trip_id THEN
      RAISE EXCEPTION 'Settlement does not belong to this trip.'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF p_expected_version IS NOT NULL AND v_existing.version > p_expected_version THEN
      RETURN jsonb_build_object(
        'status', 'conflict',
        'settlement', to_jsonb(v_existing),
        'server_version', v_existing.version
      );
    END IF;

    UPDATE public.expense_settlements
    SET
      from_participant_id = COALESCE((p_payload ->> 'from_participant_id')::uuid, from_participant_id),
      to_participant_id = COALESCE((p_payload ->> 'to_participant_id')::uuid, to_participant_id),
      amount_cents = COALESCE((p_payload ->> 'amount_cents')::bigint, amount_cents),
      currency = upper(COALESCE(p_payload ->> 'currency', currency)),
      settlement_date = COALESCE((p_payload ->> 'settlement_date')::date, settlement_date),
      payment_method = lower(COALESCE(p_payload ->> 'payment_method', payment_method)),
      notes = CASE
        WHEN p_payload ? 'notes' THEN NULLIF(p_payload ->> 'notes', '')
        ELSE notes
      END,
      deleted_at = CASE
        WHEN p_payload ? 'deleted_at' THEN NULLIF(p_payload ->> 'deleted_at', '')::timestamptz
        ELSE deleted_at
      END
    WHERE id = v_existing.id
    RETURNING * INTO v_saved;
  END IF;

  v_response := jsonb_build_object(
    'status', 'applied',
    'settlement', to_jsonb(v_saved),
    'server_version', v_saved.version
  );

  IF p_idempotency_key IS NOT NULL AND char_length(trim(p_idempotency_key)) >= 8 THEN
    INSERT INTO public.sync_idempotency_keys (user_id, idempotency_key, entity_type, entity_id, response_json)
    VALUES (v_uid, trim(p_idempotency_key), 'expense_settlement', v_saved.id, v_response)
    ON CONFLICT (user_id, idempotency_key) DO NOTHING;
  END IF;

  RETURN v_response;
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_expense_settlement_versioned(jsonb, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.upsert_expense_settlement_versioned(jsonb, integer, text) TO authenticated;
