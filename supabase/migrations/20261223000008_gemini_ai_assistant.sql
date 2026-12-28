-- Sprint 7: Gemini AI Assistant (Shared Semantic Response Cache & Server-Side Usage Telemetry)
-- Engineered for tens of thousands of concurrent travelers:
-- - `ai_response_cache`: shared normalized cache for generic itinerary, destination, and budget
--   prompts so 10,000+ users querying popular destinations hit Postgres in ~15ms instead of
--   hammering Gemini API quotas and latency. Strictly server-only (`service_role`), never stores
--   personal chat conversations or user-specific trip spend audits.
-- - `ai_usage_logs`: lightweight server-side observability (model, action, cache_hit, tokens,
--   latency, status) with zero raw user prompts or PII.
-- - Reuses Sprint 5's atomic distributed `public.api_rate_limits` and
--   `public.check_and_increment_rate_limit` across Edge Function isolates.

-- 1. Shared server-side AI response cache
CREATE TABLE IF NOT EXISTS public.ai_response_cache (
  cache_key text PRIMARY KEY,
  action text NOT NULL,
  model text NOT NULL,
  payload_json jsonb NOT NULL,
  hit_count integer NOT NULL DEFAULT 1,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT ai_response_cache_key_len_check CHECK (char_length(cache_key) BETWEEN 8 AND 128),
  CONSTRAINT ai_response_cache_action_check CHECK (
    action IN ('generate_itinerary', 'recommend_destinations', 'budget_suggestions')
  ),
  CONSTRAINT ai_response_cache_hit_count_check CHECK (hit_count >= 1)
);

CREATE INDEX IF NOT EXISTS ai_response_cache_expires_idx
  ON public.ai_response_cache (expires_at ASC);

CREATE INDEX IF NOT EXISTS ai_response_cache_action_expires_idx
  ON public.ai_response_cache (action, expires_at DESC);

ALTER TABLE public.ai_response_cache ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_response_cache FROM anon;
REVOKE ALL ON public.ai_response_cache FROM authenticated;

CREATE OR REPLACE FUNCTION public.prune_expired_ai_cache(p_batch_limit integer DEFAULT 5000)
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
    FROM public.ai_response_cache
    WHERE expires_at < timezone('utc', now())
    LIMIT GREATEST(1, LEAST(p_batch_limit, 50000))
  )
  DELETE FROM public.ai_response_cache
  WHERE ctid IN (SELECT ctid FROM doomed);

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.prune_expired_ai_cache(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.prune_expired_ai_cache(integer) TO service_role;

-- 2. Lightweight server-side AI usage telemetry (no raw prompts, no PII)
CREATE TABLE IF NOT EXISTS public.ai_usage_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  action text NOT NULL,
  model text NOT NULL,
  cache_hit boolean NOT NULL DEFAULT false,
  prompt_tokens integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  latency_ms integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'ok',
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT ai_usage_logs_action_check CHECK (
    action IN ('chat', 'generate_itinerary', 'recommend_destinations', 'budget_suggestions')
  ),
  CONSTRAINT ai_usage_logs_status_check CHECK (
    status IN ('ok', 'cached', 'rate_limited', 'error', 'timeout', 'unconfigured')
  ),
  CONSTRAINT ai_usage_logs_tokens_check CHECK (prompt_tokens >= 0 AND output_tokens >= 0),
  CONSTRAINT ai_usage_logs_latency_check CHECK (latency_ms >= 0)
);

CREATE INDEX IF NOT EXISTS ai_usage_logs_user_created_idx
  ON public.ai_usage_logs (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS ai_usage_logs_created_idx
  ON public.ai_usage_logs (created_at DESC);

ALTER TABLE public.ai_usage_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_usage_logs FROM anon;
REVOKE ALL ON public.ai_usage_logs FROM authenticated;

CREATE OR REPLACE FUNCTION public.prune_old_ai_usage_logs(
  p_retain_days integer DEFAULT 30,
  p_batch_limit integer DEFAULT 10000
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_deleted integer := 0;
  v_cutoff timestamptz := timezone('utc', now()) - make_interval(days => GREATEST(1, LEAST(p_retain_days, 365)));
BEGIN
  WITH doomed AS (
    SELECT ctid
    FROM public.ai_usage_logs
    WHERE created_at < v_cutoff
    LIMIT GREATEST(1, LEAST(p_batch_limit, 100000))
  )
  DELETE FROM public.ai_usage_logs
  WHERE ctid IN (SELECT ctid FROM doomed);

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.prune_old_ai_usage_logs(integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.prune_old_ai_usage_logs(integer, integer) TO service_role;
