-- =============================================================================
-- CamPass v4.1 — Migration 0006: Phase 2 Two-Sided <=150k Handover & Phone Reveal Audit
-- Giữ nguyên 15 bảng chuẩn 3NF (chỉ mở rộng cột trên public.meetup_appointments):
-- 1. buyer_confirmed_passed_at / seller_confirmed_passed_at: chống farm điểm 1 phía với tin <= 150.000đ
-- 2. phone_reveal_count / phone_last_revealed_at / phone_last_revealed_by / phone_reveal_audit_log:
--    lưu audit Click-to-Reveal SĐT giải mã AES-256-GCM phía Server
-- =============================================================================

ALTER TABLE public.meetup_appointments
  ADD COLUMN IF NOT EXISTS buyer_confirmed_passed_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS seller_confirmed_passed_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS phone_reveal_count INT NOT NULL DEFAULT 0 CHECK (phone_reveal_count >= 0),
  ADD COLUMN IF NOT EXISTS phone_last_revealed_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS phone_last_revealed_by UUID NULL REFERENCES public.users(id),
  ADD COLUMN IF NOT EXISTS phone_reveal_audit_log JSONB NOT NULL DEFAULT '[]'::jsonb;
