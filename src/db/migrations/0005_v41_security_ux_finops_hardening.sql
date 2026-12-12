-- =============================================================================
-- CamPass v4.1 — Migration 0005: P0 PostgREST Privilege Lockdown & PIN Lockout
-- Phản hồi Hội đồng Thẩm định 6 Chuyên gia:
-- 1. Cột pin_failed_attempts (khóa vĩnh viễn PIN 6 số sau 5 lần nhập sai chống brute-force)
-- 2. REVOKE triệt để quyền ghi bảng, đọc Views và gọi RPC pg_cron khỏi PUBLIC, anon, authenticated
-- =============================================================================

-- 1. Chống Brute-Force Mã PIN Bàn Giao 6 Số (Tối đa 5 lần thử sai)
ALTER TABLE public.meetup_appointments
  ADD COLUMN IF NOT EXISTS pin_failed_attempts INT NOT NULL DEFAULT 0
  CHECK (pin_failed_attempts >= 0);

-- 2. Defense-in-Depth: Thu hồi 100% quyền INSERT/UPDATE/DELETE/TRUNCATE từ Client Roles
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon, authenticated;

-- Chỉ cấp duy nhất quyền SELECT trên 2 bảng Chat cho role `authenticated` để chạy Supabase Realtime
-- (Dữ liệu thực tế vẫn bị lọc bởi RLS Policy: auth.uid() = buyer_id OR auth.uid() = seller_id)
GRANT SELECT ON public.conversations, public.messages TO authenticated;

-- 3. Khóa tuyệt đối 2 Analytical Views khỏi PostgREST Client (/rest/v1/vw_analytics_*)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.views
    WHERE table_schema = 'public' AND table_name = 'vw_analytics_by_district'
  ) THEN
    REVOKE ALL ON TABLE public.vw_analytics_by_district FROM PUBLIC, anon, authenticated;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.views
    WHERE table_schema = 'public' AND table_name = 'vw_analytics_by_landmark'
  ) THEN
    REVOKE ALL ON TABLE public.vw_analytics_by_landmark FROM PUBLIC, anon, authenticated;
  END IF;
END
$$;

-- 4. Khóa tuyệt đối các hàm Stored Procedures / Triggers khỏi PostgREST RPC (/rest/v1/rpc/*)
REVOKE ALL ON FUNCTION public.campass_expire_stale_appointments(timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.campass_nightly_cleanup(timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prevent_camcoin_ledger_mutation() FROM PUBLIC, anon, authenticated;
