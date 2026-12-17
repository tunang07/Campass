-- =============================================================================
-- CamPass v6.0 — Migration 0017: Chat Image Messages & 60-Day Media GC Index
-- =============================================================================

ALTER TYPE public.message_type ADD VALUE IF NOT EXISTS 'IMAGE';

CREATE INDEX IF NOT EXISTS idx_media_assets_chat_attached_created
  ON public.media_assets (created_at ASC)
  WHERE status = 'ATTACHED' AND attached_entity_type = 'CHAT_MESSAGE';
