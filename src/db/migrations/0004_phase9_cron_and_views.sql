-- =============================================================================
-- CamPass v4.0 (CAMPASS-HN-V4) — Phase 9 Automation (pg_cron) & Analytics Views
-- =============================================================================

CREATE OR REPLACE FUNCTION public.campass_expire_stale_appointments(p_now TIMESTAMPTZ DEFAULT now())
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_expired_pending INT := 0;
  v_expired_unconfirmed INT := 0;
  v_rec RECORD;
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
    FOR UPDATE
  LOOP
    IF v_rec.staked_camcoin_each > 0 THEN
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

CREATE OR REPLACE VIEW public.vw_analytics_by_district AS
SELECT
  l.hanoi_district AS district,
  count(l.id)::int AS total_listings,
  count(l.id) FILTER (WHERE l.status = 'ACTIVE')::int AS active_listings,
  count(l.id) FILTER (WHERE l.status = 'RESERVED')::int AS reserved_listings,
  count(l.id) FILTER (WHERE l.status = 'PASSED')::int AS passed_listings,
  count(l.id) FILTER (WHERE l.is_giveaway = true)::int AS giveaway_listings,
  CASE
    WHEN count(l.id) = 0 THEN 0
    ELSE round((count(l.id) FILTER (WHERE l.status = 'PASSED')::numeric / count(l.id)::numeric) * 100, 1)
  END AS pass_rate_percent,
  COALESCE(round(avg(l.price_vnd) FILTER (WHERE l.is_giveaway = false)), 0)::int AS avg_reference_price_vnd
FROM public.listings l
WHERE l.deleted_at IS NULL
GROUP BY l.hanoi_district
ORDER BY total_listings DESC;

CREATE OR REPLACE VIEW public.vw_analytics_by_landmark AS
SELECT
  lm.id AS landmark_id,
  lm.slug AS landmark_slug,
  lm.short_name AS landmark_short_name,
  lm.district AS district,
  lm.landmark_type AS landmark_type,
  count(l.id)::int AS total_listings,
  count(l.id) FILTER (WHERE l.status = 'PASSED')::int AS passed_listings,
  count(DISTINCT a.id)::int AS total_appointments
FROM public.hanoi_landmarks lm
LEFT JOIN public.listings l
  ON l.landmark_id = lm.id AND l.deleted_at IS NULL
LEFT JOIN public.meetup_appointments a
  ON a.meetup_landmark_id = lm.id
GROUP BY lm.id, lm.slug, lm.short_name, lm.district, lm.landmark_type
HAVING count(l.id) > 0 OR count(a.id) > 0
ORDER BY total_listings DESC, total_appointments DESC;
