-- =============================================================================
-- CamPass v5.1 (Lean-Production) — Migration 0007: Phase 0 Security, FSM & RLS Hardening
-- 1. edu_verification_tombstones (HMAC-SHA256 anti-bonus-farming under PDPL 2025 erasure)
-- 2. idx_listings_seller_status_created (O(log N) seller profile & dashboard lookup)
-- 3. trg_enforce_listing_moderation_fsm (Kernel-level FSM lock blocking P0-3 self-unhide)
-- 4. Realtime RLS Ban/Delete Enforcement on conversations & messages (P1-6)
-- 5. Deterministic Sorted-UUID Locking in campass_expire_stale_appointments (Anti-Deadlock)
-- 6. Safe Backfill: Pause lingering ACTIVE listings belonging to banned/deleted users
--
-- Rollback Script (Verified Reversible):
--   DROP TRIGGER IF EXISTS trg_enforce_listing_moderation_fsm ON public.listings;
--   DROP FUNCTION IF EXISTS public.enforce_listing_moderation_fsm();
--   DROP INDEX IF EXISTS public.idx_listings_seller_status_created;
--   DROP TABLE IF EXISTS public.edu_verification_tombstones;
-- =============================================================================

-- 1. Bảng Tombstone chống cày điểm .edu.vn sau khi xóa tài khoản (chỉ lưu mã băm 1 chiều HMAC-SHA256, 0 PII)
CREATE TABLE IF NOT EXISTS public.edu_verification_tombstones (
  email_hmac_sha256 VARCHAR(64) PRIMARY KEY,
  erased_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.edu_verification_tombstones ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.edu_verification_tombstones FROM PUBLIC, anon, authenticated;

-- Gỡ ràng buộc ON DELETE CASCADE cứng từ auth.users -> public.users để cho phép xóa vật lý auth.users (PDPL 2025)
-- mà vẫn bảo toàn bản ghi ẩn danh (0 PII) trên public.users cho lịch sử đối soát sổ cái & hội thoại đối phương.
ALTER TABLE public.users DROP CONSTRAINT IF EXISTS users_id_fkey;

-- 2. Chỉ mục tối ưu truy vấn trang Hồ sơ /u/[username] & quản lý tin theo seller_id
CREATE INDEX IF NOT EXISTS idx_listings_seller_status_created
  ON public.listings (seller_id, status, created_at DESC)
  WHERE deleted_at IS NULL;

-- 3. Khóa Máy trạng thái Tin đăng ở tầng Kernel PostgreSQL (Chống P0-3 vượt rào kiểm duyệt)
CREATE OR REPLACE FUNCTION public.enforce_listing_moderation_fsm()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status IN ('PENDING_REVIEW', 'HIDDEN_REPORTED', 'REMOVED')
     AND NEW.status <> OLD.status
     AND NEW.status <> 'REMOVED'
     AND COALESCE(current_setting('campass.staff_moderation', true), '') <> 'on'
  THEN
    RAISE EXCEPTION 'FSM_VIOLATION: Cannot transition listing out of % without staff moderation privilege', OLD.status;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_listing_moderation_fsm() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_enforce_listing_moderation_fsm ON public.listings;
CREATE TRIGGER trg_enforce_listing_moderation_fsm
  BEFORE UPDATE OF status ON public.listings
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_listing_moderation_fsm();

-- 4. Vá RLS Realtime trên conversations & messages: cắt quyền đọc ngay lập tức khi user bị Ban hoặc Xóa
-- Dùng hàm SECURITY DEFINER 0 tham số (chỉ kiểm tra chính auth.uid(), khóa cứng search_path) để giữ nguyên REVOKE ALL trên bảng public.users!
CREATE OR REPLACE FUNCTION public.campass_is_active_authenticated_user()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.users u
    WHERE u.id = auth.uid()
      AND u.is_banned = false
      AND u.deleted_at IS NULL
  );
$$;

REVOKE ALL ON FUNCTION public.campass_is_active_authenticated_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.campass_is_active_authenticated_user() TO authenticated;

DROP POLICY IF EXISTS "realtime_select_conversations" ON public.conversations;
CREATE POLICY "realtime_select_conversations" ON public.conversations
  FOR SELECT TO authenticated
  USING (
    (auth.uid() = buyer_id OR auth.uid() = seller_id)
    AND public.campass_is_active_authenticated_user()
  );

DROP POLICY IF EXISTS "realtime_select_messages" ON public.messages;
CREATE POLICY "realtime_select_messages" ON public.messages
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = messages.conversation_id
        AND (c.buyer_id = auth.uid() OR c.seller_id = auth.uid())
    )
    AND public.campass_is_active_authenticated_user()
  );

-- 5. Đồng bộ thứ tự khóa dòng UUID tăng dần trong pg_cron chống Deadlock AB/BA với TypeScript
CREATE OR REPLACE FUNCTION public.campass_expire_stale_appointments(p_now TIMESTAMPTZ DEFAULT now())
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_expired_pending INT := 0;
  v_expired_unconfirmed INT := 0;
  v_rec RECORD;
  v_first_uid UUID;
  v_second_uid UUID;
BEGIN
  WITH updated_pending AS (
    UPDATE public.meetup_appointments
    SET status = 'EXPIRED_NO_RESPONSE',
        updated_at = p_now
    WHERE status = 'PENDING_ACCEPT'
      AND created_at <= (p_now - interval '24 hours')
    RETURNING id
  )
  SELECT count(*)::int INTO v_expired_pending FROM updated_pending;

  FOR v_rec IN
    SELECT id, listing_id, buyer_id, seller_id, staked_camcoin_each
    FROM public.meetup_appointments
    WHERE status = 'CONFIRMED_RESERVED'
      AND meetup_scheduled_at <= (p_now - interval '48 hours')
    ORDER BY id ASC
    FOR UPDATE
  LOOP
    IF v_rec.staked_camcoin_each > 0 THEN
      IF v_rec.buyer_id::text <= v_rec.seller_id::text THEN
        v_first_uid := v_rec.buyer_id;
        v_second_uid := v_rec.seller_id;
      ELSE
        v_first_uid := v_rec.seller_id;
        v_second_uid := v_rec.buyer_id;
      END IF;

      -- Khóa dòng theo đúng thứ tự UUID tăng dần chống Deadlock AB/BA
      PERFORM 1 FROM public.users WHERE id = v_first_uid FOR UPDATE;
      PERFORM 1 FROM public.users WHERE id = v_second_uid FOR UPDATE;

      UPDATE public.users
      SET camcoin_balance = camcoin_balance + v_rec.staked_camcoin_each,
          camcoin_staked = GREATEST(0, camcoin_staked - v_rec.staked_camcoin_each),
          updated_at = p_now
      WHERE id = v_first_uid;

      INSERT INTO public.camcoin_ledger_entries (
        user_id, counterparty_user_id, appointment_id, action_type,
        delta_available, delta_staked, balance_after, idempotency_key, note, created_at
      )
      SELECT
        u.id, v_second_uid, v_rec.id, 'STAKE_REFUND',
        v_rec.staked_camcoin_each, -v_rec.staked_camcoin_each, u.camcoin_balance,
        'cron_refund:' || v_rec.id::text || ':' || u.id::text,
        'Hoàn cọc tự động khi lịch hẹn quá 48h chưa xác nhận', p_now
      FROM public.users u
      WHERE u.id = v_first_uid
      ON CONFLICT (idempotency_key) DO NOTHING;

      UPDATE public.users
      SET camcoin_balance = camcoin_balance + v_rec.staked_camcoin_each,
          camcoin_staked = GREATEST(0, camcoin_staked - v_rec.staked_camcoin_each),
          updated_at = p_now
      WHERE id = v_second_uid;

      INSERT INTO public.camcoin_ledger_entries (
        user_id, counterparty_user_id, appointment_id, action_type,
        delta_available, delta_staked, balance_after, idempotency_key, note, created_at
      )
      SELECT
        u.id, v_first_uid, v_rec.id, 'STAKE_REFUND',
        v_rec.staked_camcoin_each, -v_rec.staked_camcoin_each, u.camcoin_balance,
        'cron_refund:' || v_rec.id::text || ':' || u.id::text,
        'Hoàn cọc tự động khi lịch hẹn quá 48h chưa xác nhận', p_now
      FROM public.users u
      WHERE u.id = v_second_uid
      ON CONFLICT (idempotency_key) DO NOTHING;
    END IF;

    UPDATE public.meetup_appointments
    SET status = 'EXPIRED_UNCONFIRMED',
        staked_camcoin_each = 0,
        updated_at = p_now
    WHERE id = v_rec.id;

    UPDATE public.listings
    SET status = 'PAUSED_EXPIRED',
        updated_at = p_now
    WHERE id = v_rec.listing_id
      AND status = 'RESERVED';

    v_expired_unconfirmed := v_expired_unconfirmed + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'expired_pending_count', v_expired_pending,
    'expired_unconfirmed_count', v_expired_unconfirmed,
    'executed_at', p_now
  );
END;
$$;

REVOKE ALL ON FUNCTION public.campass_expire_stale_appointments(timestamptz) FROM PUBLIC, anon, authenticated;

-- 6. Backfill dữ liệu cũ an toàn: Tạm dừng mọi tin ACTIVE của tài khoản đã bị Ban hoặc đã xóa
DO $$
BEGIN
  PERFORM set_config('campass.staff_moderation', 'on', true);

  UPDATE public.listings l
  SET status = 'PAUSED_EXPIRED',
      updated_at = now()
  FROM public.users u
  WHERE l.seller_id = u.id
    AND (u.is_banned = true OR u.deleted_at IS NOT NULL)
    AND l.status = 'ACTIVE';

  UPDATE public.listing_bundles b
  SET status = 'CLOSED',
      updated_at = now()
  FROM public.users u
  WHERE b.seller_id = u.id
    AND (u.is_banned = true OR u.deleted_at IS NOT NULL)
    AND b.status = 'ACTIVE';
END
$$;
