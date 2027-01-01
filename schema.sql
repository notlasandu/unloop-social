-- Supabase Database Schema — Unloop Social
-- This file is the canonical source of truth for the database structure.
-- Run it directly in the Supabase SQL editor, or let the migration runner
-- (`lib/supabase-migrate.ts`) sync it automatically on deploy.
--
-- Auto-migration scope (lib/supabase-migrate.ts handles on every cold start):
--   * CREATE TABLE IF NOT EXISTS
--   * CREATE INDEX IF NOT EXISTS
--   * CREATE EXTENSION IF NOT EXISTS
--
-- Manual one-time setup (apply via Supabase SQL editor -- anon role required):
--   * CREATE POLICY (RLS)
--   * ALTER TABLE ... ENABLE ROW LEVEL SECURITY
--   * CREATE OR REPLACE FUNCTION (RPCs)
--
-- Design rules:
--   * Every CREATE uses IF NOT EXISTS — safe to re-run.
--   * No DROP TABLE statements anywhere. Existing data is preserved.
--   * Additive changes only. New columns get DEFAULT values.

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ==========================================
-- 1. Table: public.users
-- ==========================================
CREATE TABLE IF NOT EXISTS public.users (
  id BIGINT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  access_token TEXT NOT NULL,
  token_expires_at TIMESTAMPTZ,
  business_account_id BIGINT,
  page_id TEXT,
  groq_auto_reply_enabled BOOLEAN DEFAULT FALSE,
  ai_context TEXT DEFAULT NULL,
  groq_api_key TEXT DEFAULT NULL,
  ai_base_url TEXT DEFAULT NULL,
  ai_model TEXT DEFAULT NULL,
  ai_mode TEXT DEFAULT 'off' CHECK (ai_mode IN ('off', 'shadow', 'live')),
  ai_voice_notes TEXT DEFAULT NULL,
  ai_cold_dm_enabled BOOLEAN DEFAULT TRUE,
  ai_delay_min_sec INTEGER DEFAULT 15,
  ai_delay_max_sec INTEGER DEFAULT 25,
  ai_talkativeness SMALLINT DEFAULT 2 CHECK (ai_talkativeness BETWEEN 1 AND 3),
  ai_auto_throttle BOOLEAN DEFAULT TRUE,
  ai_daily_token_budget INTEGER DEFAULT 250000,
  ai_daily_request_budget INTEGER DEFAULT 500,
  ai_tokens_used_today INTEGER DEFAULT 0,
  ai_requests_used_today INTEGER DEFAULT 0,
  ai_quota_exhausted_until TIMESTAMPTZ DEFAULT NULL,
  ai_tokens_reset_date DATE DEFAULT (now() AT TIME ZONE 'America/Los_Angeles')::date,
  ai_business_whatsapp TEXT DEFAULT NULL,
  ai_business_email TEXT DEFAULT NULL,
  ai_diagnostic_url TEXT DEFAULT NULL,
  notifications_cleared_at TIMESTAMPTZ DEFAULT NULL,
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- ==========================================
-- 2. Table: public.conversations
-- ==========================================
CREATE TABLE IF NOT EXISTS public.conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  recipient_id TEXT NOT NULL,
  recipient_username TEXT NOT NULL,
  platform TEXT DEFAULT 'instagram',
  thread_id TEXT,
  last_message_snippet TEXT,
  unread_count INTEGER DEFAULT 0,
  last_message_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  last_synced_at TIMESTAMPTZ,
  active_automation_id UUID,
  ai_playbook_status TEXT DEFAULT 'idle' CHECK (ai_playbook_status IN ('idle', 'active', 'completed', 'escalated')),
  ai_paused_until TIMESTAMPTZ DEFAULT NULL,
  ai_escalation_reason TEXT DEFAULT NULL,
  ai_draft_reply TEXT DEFAULT NULL,
  ai_last_trigger_mid TEXT DEFAULT NULL,
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- ==========================================
-- 3. Table: public.messages
-- ==========================================
CREATE TABLE IF NOT EXISTS public.messages (
  id TEXT PRIMARY KEY,
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL,
  sender_username TEXT NOT NULL,
  content TEXT NOT NULL,
  platform TEXT DEFAULT 'instagram',
  sender_type TEXT DEFAULT 'contact',
  attachments JSONB,
  status TEXT DEFAULT 'delivered',
  is_from_instagram BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- ==========================================
-- 14. Table: public.webhook_dedup
-- Purpose: Atomic cross-instance deduplication for comments, story events,
-- and DM postbacks so concurrent Meta webhook deliveries cannot double-reply.
-- ==========================================
CREATE TABLE IF NOT EXISTS public.webhook_dedup (
  event_key TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ==========================================
-- 15. Table: public.push_subscriptions
-- Purpose: Web Push (VAPID) browser subscriptions per user for real-time
-- escalation, error, quota, and AI failure notifications.
-- ==========================================
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  endpoint TEXT UNIQUE NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ==========================================
-- 4. Table: public.webhook_events
-- ==========================================
CREATE TABLE IF NOT EXISTS public.webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type TEXT NOT NULL,
  user_id BIGINT,
  data JSONB,
  processed_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- ==========================================
-- 5. Table: public.automations
-- ==========================================
CREATE TABLE IF NOT EXISTS public.automations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  trigger_type TEXT NOT NULL,
  trigger_value TEXT NOT NULL,
  response_type TEXT DEFAULT 'text'::text,
  response_content JSONB,
  media_selection JSONB,
  selected_reel_id TEXT,
  specific_media_id TEXT,
  trigger_source TEXT NOT NULL DEFAULT 'comment' CHECK (trigger_source IN ('comment', 'dm', 'story')),
  follow_up_steps JSONB,
  allow_dm_trigger BOOLEAN DEFAULT TRUE,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- ==========================================
-- 6. Table: public.media_cache
-- ==========================================
CREATE TABLE IF NOT EXISTS public.media_cache (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  media_id TEXT NOT NULL,
  media_type TEXT NOT NULL,
  caption TEXT,
  image_url TEXT,
  video_url TEXT,
  permalink TEXT,
  media_product_type TEXT,
  timestamp TIMESTAMPTZ,
  cached_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (user_id, media_id)
);

-- ==========================================
-- 7. Table: public.ice_breakers
-- ==========================================
CREATE TABLE IF NOT EXISTS public.ice_breakers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  question TEXT NOT NULL,
  response TEXT NOT NULL,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- ==========================================
-- 14. Table: public.webhook_dedup
-- Purpose: Atomic cross-instance deduplication for comments, story events,
-- and DM postbacks so concurrent Meta webhook deliveries cannot double-reply.
-- ==========================================
CREATE TABLE IF NOT EXISTS public.webhook_dedup (
  event_key TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ==========================================
-- 15. Table: public.push_subscriptions
-- Purpose: Web Push (VAPID) browser subscriptions per user for real-time
-- escalation, error, quota, and AI failure notifications.
-- ==========================================
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  endpoint TEXT UNIQUE NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ==========================================
-- 8. Table: public.content_pool
-- ==========================================
CREATE TABLE IF NOT EXISTS public.content_pool (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  video_url TEXT NOT NULL,
  caption TEXT,
  cover_url TEXT,
  sequence_index SERIAL,
  thumbnail_url TEXT,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  automation_template JSONB
);

-- ==========================================
-- 9. Table: public.scheduler_config
-- ==========================================
CREATE TABLE IF NOT EXISTS public.scheduler_config (
  user_id BIGINT PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  interval_minutes INTEGER NOT NULL DEFAULT 240,
  start_time TIME DEFAULT '09:00:00'::TIME WITHOUT TIME ZONE,
  end_time TIME DEFAULT '21:00:00'::TIME WITHOUT TIME ZONE,
  last_run_at TIMESTAMPTZ,
  next_run_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  current_sequence_index INTEGER DEFAULT 1,
  is_running BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- ==========================================
-- 10. Table: public.reels_posts
-- ==========================================
CREATE TABLE IF NOT EXISTS public.reels_posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  content_pool_id UUID REFERENCES public.content_pool(id) ON DELETE SET NULL,
  video_url TEXT NOT NULL,
  caption TEXT,
  ig_container_id TEXT,
  ig_media_id TEXT,
  status TEXT DEFAULT 'PENDING'::text,
  error_message TEXT,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- ==========================================
-- 14. Table: public.webhook_dedup
-- Purpose: Atomic cross-instance deduplication for comments, story events,
-- and DM postbacks so concurrent Meta webhook deliveries cannot double-reply.
-- ==========================================
CREATE TABLE IF NOT EXISTS public.webhook_dedup (
  event_key TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ==========================================
-- 15. Table: public.push_subscriptions
-- Purpose: Web Push (VAPID) browser subscriptions per user for real-time
-- escalation, error, quota, and AI failure notifications.
-- ==========================================
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  endpoint TEXT UNIQUE NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ==========================================
-- 11. Table: public.dm_queue
-- ==========================================
CREATE TABLE IF NOT EXISTS public.dm_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  recipient_id TEXT NOT NULL,
  access_token TEXT NOT NULL,
  message TEXT NOT NULL,
  send_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'::text,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- ==========================================
-- 12. Table: public.unlock_attempts
-- Purpose: Persistent counter so the 3-attempt gate cap works across
-- serverless Vercel instances. Each Vercel invocation has its own JS
-- memory, so without this table the in-Map would reset between requests
-- and the user could spam the gate card indefinitely.
-- The bump_unlock_attempt RPC (defined below) increments the counter
-- atomically to avoid races between concurrent invocations.
-- ==========================================
CREATE TABLE IF NOT EXISTS public.unlock_attempts (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ==========================================
-- 13. Table: public.dm_link_executions
-- Purpose: Maps each outbound DM link (?ref=<id>) to the Instagram recipient
-- and automation so external analytics (unloop-data) can resolve visits.
-- ==========================================
CREATE TABLE IF NOT EXISTS public.dm_link_executions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  automation_id UUID REFERENCES public.automations(id) ON DELETE SET NULL,
  recipient_id TEXT NOT NULL,
  recipient_username TEXT,
  target_url TEXT NOT NULL,
  trigger_source TEXT,
  platform TEXT DEFAULT 'ig',
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- ==========================================
-- 14. Table: public.webhook_dedup
-- Purpose: Atomic cross-instance deduplication for comments, story events,
-- and DM postbacks so concurrent Meta webhook deliveries cannot double-reply.
-- ==========================================
CREATE TABLE IF NOT EXISTS public.webhook_dedup (
  event_key TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ==========================================
-- 15. Table: public.push_subscriptions
-- Purpose: Web Push (VAPID) browser subscriptions per user for real-time
-- escalation, error, quota, and AI failure notifications.
-- ==========================================
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  endpoint TEXT UNIQUE NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ==========================================
-- Indexes for performance
-- ==========================================
CREATE INDEX IF NOT EXISTS idx_conversations_user_platform_recipient ON public.conversations(user_id, platform, recipient_id);
CREATE INDEX IF NOT EXISTS idx_conversations_user_platform_last_msg ON public.conversations(user_id, platform, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_conversations_user_last_msg ON public.conversations(user_id, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_conversations_thread_id ON public.conversations(thread_id) WHERE thread_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_messages_conv_created_desc ON public.messages(conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_user_sender_created ON public.messages(user_id, sender_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_webhook_events_processed_at ON public.webhook_events(processed_at);
CREATE INDEX IF NOT EXISTS idx_automations_trigger_source ON public.automations(trigger_source);
CREATE INDEX IF NOT EXISTS idx_automations_user_source ON public.automations(user_id, trigger_source);
CREATE INDEX IF NOT EXISTS idx_content_pool_user_sequence ON public.content_pool(user_id, sequence_index);
CREATE INDEX IF NOT EXISTS idx_scheduler_next_run ON public.scheduler_config(next_run_at);
CREATE INDEX IF NOT EXISTS idx_reels_posts_user_status ON public.reels_posts(user_id, status);
CREATE INDEX IF NOT EXISTS idx_unlock_attempts_updated ON public.unlock_attempts(updated_at);
CREATE INDEX IF NOT EXISTS idx_webhook_dedup_created_at ON public.webhook_dedup(created_at);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_id ON public.push_subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_dm_link_executions_recipient ON public.dm_link_executions(recipient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_users_business_account_id ON public.users(business_account_id) WHERE business_account_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_users_page_id ON public.users(page_id) WHERE page_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_automations_user_created_desc ON public.automations(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_automations_user_active ON public.automations(user_id) WHERE is_active = TRUE;
CREATE INDEX IF NOT EXISTS idx_media_cache_user_cached_desc ON public.media_cache(user_id, cached_at DESC);
CREATE INDEX IF NOT EXISTS idx_ice_breakers_user_created ON public.ice_breakers(user_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_dm_link_executions_user_created_desc ON public.dm_link_executions(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_conversations_ai_attention ON public.conversations(user_id, ai_playbook_status, last_message_at DESC) WHERE ai_playbook_status = 'escalated' OR ai_draft_reply IS NOT NULL;

-- ==========================================
-- Storage Bucket: reels
-- ==========================================
INSERT INTO storage.buckets (id, name, public)
VALUES ('reels', 'reels', true)
ON CONFLICT (id) DO UPDATE SET public = true;

-- Drop storage policies if they exist to prevent duplicates
DROP POLICY IF EXISTS "Public Uploads" ON storage.objects;
DROP POLICY IF EXISTS "Public Viewing" ON storage.objects;
DROP POLICY IF EXISTS "Public Deletion" ON storage.objects;

-- Create policies for storage (uploads & deletions restricted to service_role)
CREATE POLICY "Public Uploads"
ON storage.objects FOR INSERT
TO service_role
WITH CHECK (bucket_id = 'reels');

CREATE POLICY "Public Viewing"
ON storage.objects FOR SELECT
TO public
USING (bucket_id = 'reels');

CREATE POLICY "Public Deletion"
ON storage.objects FOR DELETE
TO service_role
USING (bucket_id = 'reels');

-- =========================================================================
-- SECURITY: Row Level Security (RLS) for public schema tables
--
-- Service-role key (server-side) bypasses RLS, so this only restricts the
-- anon role. The frontend uses the anon key via Supabase Auth to read its
-- own data after sign-in. The policies below enforce per-user ownership
-- for every table that has user_id.
--
-- Tables WITHOUT user_id (webhook_events, unlock_attempts) deny all anon
-- access by default; only the service-role key can read them.
-- =========================================================================

-- ---------- Per-user policies ----------

-- Drop in case of re-run
DROP POLICY IF EXISTS "users_select_own" ON public.users;
DROP POLICY IF EXISTS "conversations_select_own" ON public.conversations;
DROP POLICY IF EXISTS "conversations_insert_own" ON public.conversations;
DROP POLICY IF EXISTS "conversations_update_own" ON public.conversations;
DROP POLICY IF EXISTS "messages_select_own" ON public.messages;
DROP POLICY IF EXISTS "messages_insert_own" ON public.messages;
DROP POLICY IF EXISTS "automations_select_own" ON public.automations;
DROP POLICY IF EXISTS "automations_insert_own" ON public.automations;
DROP POLICY IF EXISTS "automations_update_own" ON public.automations;
DROP POLICY IF EXISTS "automations_delete_own" ON public.automations;
DROP POLICY IF EXISTS "media_cache_select_own" ON public.media_cache;
DROP POLICY IF EXISTS "ice_breakers_select_own" ON public.ice_breakers;
DROP POLICY IF EXISTS "ice_breakers_insert_own" ON public.ice_breakers;
DROP POLICY IF EXISTS "ice_breakers_update_own" ON public.ice_breakers;
DROP POLICY IF EXISTS "ice_breakers_delete_own" ON public.ice_breakers;
DROP POLICY IF EXISTS "content_pool_select_own" ON public.content_pool;
DROP POLICY IF EXISTS "content_pool_insert_own" ON public.content_pool;
DROP POLICY IF EXISTS "content_pool_update_own" ON public.content_pool;
DROP POLICY IF EXISTS "content_pool_delete_own" ON public.content_pool;
DROP POLICY IF EXISTS "scheduler_config_select_own" ON public.scheduler_config;
DROP POLICY IF EXISTS "scheduler_config_upsert_own" ON public.scheduler_config;
DROP POLICY IF EXISTS "reels_posts_select_own" ON public.reels_posts;
DROP POLICY IF EXISTS "reels_posts_insert_own" ON public.reels_posts;
DROP POLICY IF EXISTS "reels_posts_update_own" ON public.reels_posts;
DROP POLICY IF EXISTS "dm_queue_select_own" ON public.dm_queue;

-- users: a row is visible only to its own authenticated user (id matches)
CREATE POLICY "users_select_own" ON public.users
  FOR SELECT TO anon, authenticated
  USING (id = (current_setting('request.jwt.claims', true)::json->>'sub')::bigint);

-- conversations: anyone signed-in can see their own conversations
CREATE POLICY "conversations_select_own" ON public.conversations
  FOR SELECT TO anon, authenticated
  USING (user_id = (current_setting('request.jwt.claims', true)::json->>'sub')::bigint);
CREATE POLICY "conversations_insert_own" ON public.conversations
  FOR INSERT TO anon, authenticated
  WITH CHECK (user_id = (current_setting('request.jwt.claims', true)::json->>'sub')::bigint);
CREATE POLICY "conversations_update_own" ON public.conversations
  FOR UPDATE TO anon, authenticated
  USING (user_id = (current_setting('request.jwt.claims', true)::json->>'sub')::bigint);

-- messages: visible only to the owner of the conversation
CREATE POLICY "messages_select_own" ON public.messages
  FOR SELECT TO anon, authenticated
  USING (user_id = (current_setting('request.jwt.claims', true)::json->>'sub')::bigint);
CREATE POLICY "messages_insert_own" ON public.messages
  FOR INSERT TO anon, authenticated
  WITH CHECK (user_id = (current_setting('request.jwt.claims', true)::json->>'sub')::bigint);

-- automations
CREATE POLICY "automations_select_own" ON public.automations
  FOR SELECT TO anon, authenticated
  USING (user_id = (current_setting('request.jwt.claims', true)::json->>'sub')::bigint);
CREATE POLICY "automations_insert_own" ON public.automations
  FOR INSERT TO anon, authenticated
  WITH CHECK (user_id = (current_setting('request.jwt.claims', true)::json->>'sub')::bigint);
CREATE POLICY "automations_update_own" ON public.automations
  FOR UPDATE TO anon, authenticated
  USING (user_id = (current_setting('request.jwt.claims', true)::json->>'sub')::bigint);
CREATE POLICY "automations_delete_own" ON public.automations
  FOR DELETE TO anon, authenticated
  USING (user_id = (current_setting('request.jwt.claims', true)::json->>'sub')::bigint);

-- media_cache
CREATE POLICY "media_cache_select_own" ON public.media_cache
  FOR SELECT TO anon, authenticated
  USING (user_id = (current_setting('request.jwt.claims', true)::json->>'sub')::bigint);

-- ice_breakers
CREATE POLICY "ice_breakers_select_own" ON public.ice_breakers
  FOR SELECT TO anon, authenticated
  USING (user_id = (current_setting('request.jwt.claims', true)::json->>'sub')::bigint);
CREATE POLICY "ice_breakers_insert_own" ON public.ice_breakers
  FOR INSERT TO anon, authenticated
  WITH CHECK (user_id = (current_setting('request.jwt.claims', true)::json->>'sub')::bigint);
CREATE POLICY "ice_breakers_update_own" ON public.ice_breakers
  FOR UPDATE TO anon, authenticated
  USING (user_id = (current_setting('request.jwt.claims', true)::json->>'sub')::bigint);
CREATE POLICY "ice_breakers_delete_own" ON public.ice_breakers
  FOR DELETE TO anon, authenticated
  USING (user_id = (current_setting('request.jwt.claims', true)::json->>'sub')::bigint);

-- content_pool
CREATE POLICY "content_pool_select_own" ON public.content_pool
  FOR SELECT TO anon, authenticated
  USING (user_id = (current_setting('request.jwt.claims', true)::json->>'sub')::bigint);
CREATE POLICY "content_pool_insert_own" ON public.content_pool
  FOR INSERT TO anon, authenticated
  WITH CHECK (user_id = (current_setting('request.jwt.claims', true)::json->>'sub')::bigint);
CREATE POLICY "content_pool_update_own" ON public.content_pool
  FOR UPDATE TO anon, authenticated
  USING (user_id = (current_setting('request.jwt.claims', true)::json->>'sub')::bigint);
CREATE POLICY "content_pool_delete_own" ON public.content_pool
  FOR DELETE TO anon, authenticated
  USING (user_id = (current_setting('request.jwt.claims', true)::json->>'sub')::bigint);

-- scheduler_config
CREATE POLICY "scheduler_config_select_own" ON public.scheduler_config
  FOR SELECT TO anon, authenticated
  USING (user_id = (current_setting('request.jwt.claims', true)::json->>'sub')::bigint);
CREATE POLICY "scheduler_config_upsert_own" ON public.scheduler_config
  FOR ALL TO anon, authenticated
  USING (user_id = (current_setting('request.jwt.claims', true)::json->>'sub')::bigint);

-- reels_posts
CREATE POLICY "reels_posts_select_own" ON public.reels_posts
  FOR SELECT TO anon, authenticated
  USING (user_id = (current_setting('request.jwt.claims', true)::json->>'sub')::bigint);
CREATE POLICY "reels_posts_insert_own" ON public.reels_posts
  FOR INSERT TO anon, authenticated
  WITH CHECK (user_id = (current_setting('request.jwt.claims', true)::json->>'sub')::bigint);
CREATE POLICY "reels_posts_update_own" ON public.reels_posts
  FOR UPDATE TO anon, authenticated
  USING (user_id = (current_setting('request.jwt.claims', true)::json->>'sub')::bigint);

-- dm_queue
CREATE POLICY "dm_queue_select_own" ON public.dm_queue
  FOR SELECT TO anon, authenticated
  USING (user_id = (current_setting('request.jwt.claims', true)::json->>'sub')::text);

-- dm_link_executions
CREATE POLICY "dm_link_executions_select_own" ON public.dm_link_executions
  FOR SELECT TO anon, authenticated
  USING (user_id = (current_setting('request.jwt.claims', true)::json->>'sub')::bigint);

-- Now enable RLS on every table. With policies above, anon reads are
-- either per-user (ownership check) or denied (no policies defined).
-- Service-role key bypasses RLS for the server-side routes.
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.media_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ice_breakers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.content_pool ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scheduler_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reels_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dm_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.unlock_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dm_link_executions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_dedup ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

-- =========================================================================
-- RPC: bump_unlock_attempt -- atomic increment with TTL reset
-- Replaces the read-modify-write pattern that lost concurrent attempts.
-- Concurrent invocations of the same key now serialize at the DB level
-- rather than at the JS level, so no bumps are ever lost.
-- =========================================================================
CREATE OR REPLACE FUNCTION public.bump_unlock_attempt(p_key TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  INSERT INTO public.unlock_attempts (key, count, updated_at)
  VALUES (p_key, 1, NOW())
  ON CONFLICT (key) DO UPDATE
    SET count = public.unlock_attempts.count + 1,
        updated_at = NOW()
  RETURNING count INTO v_count;

  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.prune_old_webhook_events(p_days INTEGER DEFAULT 14)
RETURNS INTEGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_deleted INTEGER;
BEGIN
  DELETE FROM public.webhook_events
  WHERE processed_at < NOW() - make_interval(days => p_days);
  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  DELETE FROM public.webhook_dedup
  WHERE created_at < NOW() - make_interval(days => p_days);

  RETURN v_deleted;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_workspace_insights(
  p_user_id BIGINT,
  p_days INTEGER DEFAULT 30
)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = public
AS $$
WITH bounds AS (
  SELECT
    (CURRENT_DATE - GREATEST(COALESCE(p_days, 30), 1) + 1)::date AS start_date,
    CURRENT_DATE::date AS end_date
),
days AS (
  SELECT generate_series(b.start_date, b.end_date, INTERVAL '1 day')::date AS day
  FROM bounds b
),
msg_daily AS (
  SELECT
    m.created_at::date AS day,
    COUNT(*) FILTER (WHERE m.sender_type = 'contact') AS inbound,
    COUNT(*) FILTER (WHERE m.sender_type IN ('user', 'bot')) AS outbound
  FROM public.messages m, bounds b
  WHERE m.user_id = p_user_id
    AND m.created_at >= b.start_date::timestamptz
  GROUP BY 1
),
cmt_daily AS (
  SELECT
    pc.created_at::date AS day,
    COUNT(*) AS comments
  FROM public.post_comments pc, bounds b
  WHERE pc.user_id = p_user_id
    AND pc.created_at >= b.start_date::timestamptz
  GROUP BY 1
),
conv_stats AS (
  SELECT
    COUNT(*) AS total_people_reached,
    COUNT(*) FILTER (WHERE c.last_message_at >= b.start_date::timestamptz) AS active_conversations,
    COUNT(*) FILTER (
      WHERE c.last_message_at >= b.start_date::timestamptz
        AND EXISTS (
          SELECT 1 FROM public.messages m
          WHERE m.conversation_id = c.id
            AND m.sender_type IN ('user', 'bot')
            AND m.created_at >= b.start_date::timestamptz
        )
    ) AS replied_conversations
  FROM public.conversations c, bounds b
  WHERE c.user_id = p_user_id
),
totals AS (
  SELECT
    COALESCE(SUM(md.inbound), 0)::bigint AS inbound_messages,
    COALESCE(SUM(md.outbound), 0)::bigint AS outbound_messages,
    COALESCE((SELECT SUM(cd.comments) FROM cmt_daily cd), 0)::bigint AS comments_received
  FROM msg_daily md
)
SELECT jsonb_build_object(
  'days', GREATEST(COALESCE(p_days, 30), 1),
  'summary', jsonb_build_object(
    'activeConversations', cs.active_conversations,
    'totalPeopleReached', cs.total_people_reached,
    'inboundMessages', t.inbound_messages,
    'outboundMessages', t.outbound_messages,
    'commentsReceived', t.comments_received,
    'responseRate', CASE
      WHEN cs.active_conversations = 0 THEN 0
      ELSE ROUND((cs.replied_conversations::numeric * 100.0) / cs.active_conversations, 1)
    END
  ),
  'daily', COALESCE((
    SELECT jsonb_agg(
      jsonb_build_object(
        'date', to_char(d.day, 'YYYY-MM-DD'),
        'inbound', COALESCE(md.inbound, 0),
        'outbound', COALESCE(md.outbound, 0),
        'comments', COALESCE(cd.comments, 0)
      )
      ORDER BY d.day ASC
    )
    FROM days d
    LEFT JOIN msg_daily md ON md.day = d.day
    LEFT JOIN cmt_daily cd ON cd.day = d.day
  ), '[]'::jsonb)
)
FROM conv_stats cs, totals t;
$$;

CREATE OR REPLACE FUNCTION public.get_dashboard_stats(p_user_id BIGINT)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = public
AS $$
WITH auto_counts AS (
  SELECT
    COUNT(*)::bigint AS total_automations,
    COUNT(*) FILTER (WHERE is_active = TRUE)::bigint AS active_triggers
  FROM public.automations
  WHERE user_id = p_user_id
),
msg_count AS (
  SELECT COUNT(*)::bigint AS messages_sent
  FROM public.messages
  WHERE user_id = p_user_id
    AND sender_type IN ('user', 'bot')
),
recent AS (
  SELECT COALESCE(jsonb_agg(row_to_json(r)), '[]'::jsonb) AS items
  FROM (
    SELECT
      m.id,
      m.content,
      m.created_at,
      m.sender_username,
      m.conversation_id,
      jsonb_build_object('recipient_username', c.recipient_username) AS recipient
    FROM public.messages m
    LEFT JOIN public.conversations c ON c.id = m.conversation_id
    WHERE m.user_id = p_user_id
      AND m.sender_type IN ('user', 'bot')
    ORDER BY m.created_at DESC
    LIMIT 5
  ) r
),
insights AS (
  SELECT public.get_workspace_insights(p_user_id, 7) AS payload
)
SELECT jsonb_build_object(
  'metrics', jsonb_build_object(
    'totalAutomations', ac.total_automations,
    'activeTriggers', ac.active_triggers,
    'audienceReached', COALESCE((i.payload->'summary'->>'totalPeopleReached')::bigint, 0),
    'messagesSent', mc.messages_sent
  ),
  'pulse7d', i.payload->'summary',
  'recentActivity', r.items
)
FROM auto_counts ac, msg_count mc, recent r, insights i;
$$;

-- =========================================================================
-- Periodic cleanup of stale unlock_attempts (older than 24h).
-- Set up via Supabase pg_cron (Dashboard -> Database -> Extensions -> pg_cron), then:
--   SELECT cron.schedule('purge-unlock-attempts', '0 * * * *',
--     $$DELETE FROM public.unlock_attempts WHERE updated_at < NOW() - INTERVAL '24 hours'$$);
-- Or run manually in the SQL editor:
--   DELETE FROM public.unlock_attempts WHERE updated_at < NOW() - INTERVAL '24 hours';
-- =========================================================================
