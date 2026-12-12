-- =============================================================================
-- CamPass v4.0 — Component [6a/6b] Job Queue & PostgreSQL Background Workers
-- Lịch trình pg_cron chạy mỗi 15 phút & 02:00 đêm (Không lo Serverless Timeout)
-- =============================================================================

-- 1. Stored Procedure mỗi 15 phút:
--    (a) Tự hủy lịch hẹn PENDING_ACCEPT quá 24h -> EXPIRED_NO_RESPONSE
--    (b) Chuyển lịch hẹn CONFIRMED_RESERVED quá 48h sau giờ hẹn -> EXPIRED_UNCONFIRMED + ẩn tin PAUSED_EXPIRED
CREATE OR REPLACE FUNCTION public.campass_expire_stale_appointments(p_now TIMESTAMPTZ DEFAULT now())
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_expired_pending INT := 0;
  v_expired_unconfirmed INT := 0;
  v_rec RECORD;
BEGIN
  -- (a) PENDING_ACCEPT quá 24h người bán không phản hồi -> EXPIRED_NO_RESPONSE (không phạt, tin giữ ACTIVE)
  WITH updated_pending AS (
    UPDATE public.meetup_appointments
    SET status = 'EXPIRED_NO_RESPONSE',
        updated_at = p_now
    WHERE status = 'PENDING_ACCEPT'
      AND created_at <= (p_now - interval '24 hours')
    RETURNING id
  )
  SELECT count(*)::int INTO v_expired_pending FROM updated_pending;

  -- (b) CONFIRMED_RESERVED quá 48h sau giờ hẹn không ai xác nhận -> Hoàn cọc nếu có + EXPIRED_UNCONFIRMED + PAUSED_EXPIRED
  FOR v_rec IN
    SELECT id, listing_id, buyer_id, seller_id, staked_camcoin_each
    FROM public.meetup_appointments
    WHERE status = 'CONFIRMED_RESERVED'
      AND meetup_scheduled_at <= (p_now - interval '48 hours')
    FOR UPDATE
  LOOP
    IF v_rec.staked_camcoin_each > 0 THEN
      -- Hoàn cọc CamCoin cho Buyer
      UPDATE public.users
      SET camcoin_balance = camcoin_balance + v_rec.staked_camcoin_each,
          camcoin_staked = GREATEST(0, camcoin_staked - v_rec.staked_camcoin_each),
          updated_at = p_now
      WHERE id = v_rec.buyer_id;

      INSERT INTO public.camcoin_ledger_entries (
        user_id, counterparty_user_id, appointment_id, action_type,
        delta_available, delta_staked, balance_after, idempotency_key, note, created_at
      )
      SELECT
        u.id, v_rec.seller_id, v_rec.id, 'STAKE_REFUND',
        v_rec.staked_camcoin_each, -v_rec.staked_camcoin_each, u.camcoin_balance,
        'cron_refund:' || v_rec.id::text || ':' || u.id::text,
        'Hoàn cọc tự động khi lịch hẹn quá 48h chưa xác nhận', p_now
      FROM public.users u
      WHERE u.id = v_rec.buyer_id
      ON CONFLICT (idempotency_key) DO NOTHING;

      -- Hoàn cọc CamCoin cho Seller
      UPDATE public.users
      SET camcoin_balance = camcoin_balance + v_rec.staked_camcoin_each,
          camcoin_staked = GREATEST(0, camcoin_staked - v_rec.staked_camcoin_each),
          updated_at = p_now
      WHERE id = v_rec.seller_id;

      INSERT INTO public.camcoin_ledger_entries (
        user_id, counterparty_user_id, appointment_id, action_type,
        delta_available, delta_staked, balance_after, idempotency_key, note, created_at
      )
      SELECT
        u.id, v_rec.buyer_id, v_rec.id, 'STAKE_REFUND',
        v_rec.staked_camcoin_each, -v_rec.staked_camcoin_each, u.camcoin_balance,
        'cron_refund:' || v_rec.id::text || ':' || u.id::text,
        'Hoàn cọc tự động khi lịch hẹn quá 48h chưa xác nhận', p_now
      FROM public.users u
      WHERE u.id = v_rec.seller_id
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

-- 2. Stored Procedure 02:00 đêm: Dọn edu_otps hết hạn, rate_limits cũ & cron.job_run_details > 7 ngày
CREATE OR REPLACE FUNCTION public.campass_nightly_cleanup(p_now TIMESTAMPTZ DEFAULT now())
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_deleted_otps INT := 0;
  v_deleted_limits INT := 0;
  v_deleted_cron_logs INT := 0;
BEGIN
  WITH d_otp AS (
    DELETE FROM public.edu_otps
    WHERE expires_at < p_now
    RETURNING id
  )
  SELECT count(*)::int INTO v_deleted_otps FROM d_otp;

  WITH d_rl AS (
    DELETE FROM public.rate_limits
    WHERE reset_at < p_now
    RETURNING key
  )
  SELECT count(*)::int INTO v_deleted_limits FROM d_rl;

  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'cron'
      AND table_name = 'job_run_details'
  ) THEN
    EXECUTE 'DELETE FROM cron.job_run_details WHERE end_time < ($1 - interval ''7 days'')'
      USING p_now;
    GET DIAGNOSTICS v_deleted_cron_logs = ROW_COUNT;
  END IF;

  RETURN jsonb_build_object(
    'deleted_otps', v_deleted_otps,
    'deleted_rate_limits', v_deleted_limits,
    'deleted_cron_logs', v_deleted_cron_logs,
    'executed_at', p_now
  );
END;
$$;

-- 3. Đăng ký lịch pg_cron trên Supabase PostgreSQL 16 (tự động bỏ qua an toàn trên PGlite cục bộ)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
    CREATE EXTENSION IF NOT EXISTS pg_cron;

    PERFORM cron.schedule(
      'campass-expire-appointments-15m',
      '*/15 * * * *',
      $job$SELECT public.campass_expire_stale_appointments();$job$
    );

    PERFORM cron.schedule(
      'campass-nightly-cleanup-02am',
      '0 2 * * *',
      $job$SELECT public.campass_nightly_cleanup();$job$
    );
  END IF;
EXCEPTION
  WHEN insufficient_privilege THEN
    NULL;
END
$$;
