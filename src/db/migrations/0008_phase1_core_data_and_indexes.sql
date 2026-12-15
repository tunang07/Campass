-- =============================================================================
-- CamPass v5.1 — Migration 0008: Phase 1A Core Data, Indexes, Unread Denorm & Audit
-- 1. Missing composite & partial indexes (listings, conversations, messages, appointments, reports)
-- 2. Conversations unread denormalization columns + historical backfill from public.messages
-- 3. Immutable append-only public.admin_audit_logs (+ trg_admin_audit_logs_immutable ERRCODE 42501)
-- 4. public.media_assets (staged/attached WebP asset registry for Phase 1B)
-- 5. public.outbox_events & public.notification_channels (for Phase 1C & Phase 2)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Indexes còn thiếu (IF NOT EXISTS)
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_listings_seller_status_created_all
  ON public.listings (seller_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_listings_category_status
  ON public.listings (category_id, status);

CREATE INDEX IF NOT EXISTS idx_listings_status_district_created_id
  ON public.listings (status, hanoi_district, created_at DESC, id DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_listings_status_price_created_id
  ON public.listings (status, price_vnd ASC, created_at DESC, id DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_conversations_buyer_last_message
  ON public.conversations (buyer_id, last_message_at DESC);

CREATE INDEX IF NOT EXISTS idx_conversations_seller_last_message
  ON public.conversations (seller_id, last_message_at DESC);

CREATE INDEX IF NOT EXISTS idx_messages_conversation_created_id
  ON public.messages (conversation_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_appointments_buyer_created
  ON public.meetup_appointments (buyer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_appointments_seller_created
  ON public.meetup_appointments (seller_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_appointments_confirmed_scheduled
  ON public.meetup_appointments (meetup_scheduled_at ASC)
  WHERE status = 'CONFIRMED_RESERVED';

CREATE INDEX IF NOT EXISTS idx_reports_status_created
  ON public.reports (status, created_at DESC);

-- -----------------------------------------------------------------------------
-- 2. Phi chuẩn hóa public.conversations + SQL Backfill từ public.messages
-- (public.messages có các cột: id, conversation_id, sender_id, content, created_at; không có is_read/read_at)
-- -----------------------------------------------------------------------------
ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS unread_count_buyer INT NOT NULL DEFAULT 0
    CONSTRAINT chk_conversations_unread_buyer_non_negative CHECK (unread_count_buyer >= 0),
  ADD COLUMN IF NOT EXISTS unread_count_seller INT NOT NULL DEFAULT 0
    CONSTRAINT chk_conversations_unread_seller_non_negative CHECK (unread_count_seller >= 0),
  ADD COLUMN IF NOT EXISTS last_message_preview VARCHAR(140),
  ADD COLUMN IF NOT EXISTS last_message_sender_id UUID REFERENCES public.users(id);

WITH latest_msg AS (
  SELECT DISTINCT ON (conversation_id)
    conversation_id,
    sender_id,
    LEFT(BTRIM(content), 140) AS preview,
    created_at
  FROM public.messages
  ORDER BY conversation_id, created_at DESC, id DESC
),
last_by_party AS (
  SELECT
    c.id AS conversation_id,
    MAX(m.created_at) FILTER (WHERE m.sender_id = c.buyer_id) AS last_buyer_msg_at,
    MAX(m.created_at) FILTER (WHERE m.sender_id = c.seller_id) AS last_seller_msg_at
  FROM public.conversations c
  LEFT JOIN public.messages m ON m.conversation_id = c.id
  GROUP BY c.id
),
unread_agg AS (
  SELECT
    c.id AS conversation_id,
    COUNT(m.id) FILTER (
      WHERE m.sender_id = c.seller_id
        AND (lbp.last_buyer_msg_at IS NULL OR m.created_at > lbp.last_buyer_msg_at)
    )::int AS unread_for_buyer,
    COUNT(m.id) FILTER (
      WHERE m.sender_id = c.buyer_id
        AND (lbp.last_seller_msg_at IS NULL OR m.created_at > lbp.last_seller_msg_at)
    )::int AS unread_for_seller
  FROM public.conversations c
  INNER JOIN last_by_party lbp ON lbp.conversation_id = c.id
  LEFT JOIN public.messages m ON m.conversation_id = c.id
  GROUP BY c.id
)
UPDATE public.conversations c
SET
  last_message_preview = lm.preview,
  last_message_sender_id = lm.sender_id,
  last_message_at = GREATEST(c.last_message_at, lm.created_at),
  unread_count_buyer = CASE
    WHEN lm.sender_id = c.seller_id THEN GREATEST(ua.unread_for_buyer, 1)
    ELSE 0
  END,
  unread_count_seller = CASE
    WHEN lm.sender_id = c.buyer_id THEN GREATEST(ua.unread_for_seller, 1)
    ELSE 0
  END
FROM latest_msg lm
INNER JOIN unread_agg ua ON ua.conversation_id = lm.conversation_id
WHERE c.id = lm.conversation_id;

-- -----------------------------------------------------------------------------
-- 3. Bảng public.admin_audit_logs (Bất biến Append-Only)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_id UUID NOT NULL REFERENCES public.users(id),
  action VARCHAR(80) NOT NULL,
  target_type VARCHAR(40) NOT NULL,
  target_id VARCHAR(128) NOT NULL,
  reason TEXT,
  diff_jsonb JSONB,
  ip_hash CHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created
  ON public.admin_audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_target_created
  ON public.admin_audit_logs (target_type, target_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.prevent_admin_audit_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'admin_audit_logs is append-only'
    USING ERRCODE = '42501';
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_admin_audit_log_mutation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_admin_audit_logs_immutable ON public.admin_audit_logs;
CREATE TRIGGER trg_admin_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.admin_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_admin_audit_log_mutation();

ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.admin_audit_logs FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.admin_audit_logs_id_seq FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. Bảng public.media_assets (chuẩn bị cho bước 1B)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.media_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.users(id),
  provider VARCHAR(24) NOT NULL,
  storage_key VARCHAR(255) NOT NULL UNIQUE,
  public_url TEXT,
  byte_size INT NOT NULL
    CONSTRAINT chk_media_assets_byte_size CHECK (byte_size > 0 AND byte_size <= 524288),
  mime_type VARCHAR(32) NOT NULL
    CONSTRAINT chk_media_assets_mime_type CHECK (mime_type = 'image/webp'),
  width INT,
  height INT,
  exif_stripped BOOLEAN NOT NULL
    CONSTRAINT chk_media_assets_exif_stripped CHECK (exif_stripped = true),
  status VARCHAR(24) NOT NULL DEFAULT 'STAGED'
    CONSTRAINT chk_media_assets_status CHECK (status IN ('STAGED', 'ATTACHED', 'PENDING_DELETE', 'DELETED')),
  attached_entity_type VARCHAR(32),
  attached_entity_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_media_assets_owner_status_created
  ON public.media_assets (owner_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_media_assets_gc_queue
  ON public.media_assets (created_at ASC)
  WHERE status IN ('STAGED', 'PENDING_DELETE');

ALTER TABLE public.media_assets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.media_assets FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 5. Bảng public.outbox_events & public.notification_channels (cho bước 1C & GĐ2)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.outbox_events (
  id BIGSERIAL PRIMARY KEY,
  topic VARCHAR(80) NOT NULL,
  aggregate_id VARCHAR(128) NOT NULL,
  idempotency_key VARCHAR(160) UNIQUE,
  payload JSONB NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'PENDING'
    CONSTRAINT chk_outbox_events_status CHECK (status IN ('PENDING', 'PROCESSING', 'PROCESSED', 'DEAD_LETTER')),
  attempts INT NOT NULL DEFAULT 0,
  max_attempts INT NOT NULL DEFAULT 5,
  last_error TEXT,
  next_retry_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_outbox_events_pending_retry
  ON public.outbox_events (next_retry_at ASC)
  WHERE status = 'PENDING';

ALTER TABLE public.outbox_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.outbox_events FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.outbox_events_id_seq FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.notification_channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  channel_type VARCHAR(24) NOT NULL
    CONSTRAINT chk_notification_channels_type CHECK (channel_type IN ('TELEGRAM', 'WEB_PUSH', 'EMAIL_PREFS')),
  destination TEXT NOT NULL,
  keys_jsonb JSONB,
  is_active BOOLEAN NOT NULL DEFAULT true,
  last_notified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uniq_notification_channels_user_type_dest UNIQUE (user_id, channel_type, destination)
);

ALTER TABLE public.notification_channels ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.notification_channels FROM PUBLIC, anon, authenticated;
