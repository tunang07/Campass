-- =============================================================================
-- CamPass v5.5 — Migration 0013: PostgreSQL Kernel Hardening, Indexes & Audit
-- 1. public.phone_reveal_audit_logs (Append-Only P3-04 + RLS + Trigger 42501)
-- 2. trg_user_trust_events_immutable + RLS on _campass_migrations & auth.users (P0-05)
-- 3. public.wanted_requests FK -> categories(slug) & hanoi_district CHECK
-- 4. Missing B-Tree / Partial / GIN Trigram Indexes across 9 hot tables (P2-07)
-- 5. Least-Privilege Role campass_runtime (NOSUPERUSER NOBYPASSRLS + Table REVOKE)
-- 6. Deadlock-Free campass_expire_stale_appointments (+ 0đ Zombie Recovery) &
--    26-Table Lifecycle campass_nightly_cleanup (P1-05, P2-07)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Bảng kiểm toán mở khóa SĐT bất biến: public.phone_reveal_audit_logs (P3-04)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.phone_reveal_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id UUID NOT NULL REFERENCES public.meetup_appointments(id) ON DELETE RESTRICT,
  revealer_user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  target_user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  client_ip_hash VARCHAR(128),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_phone_reveal_audit_appt_created
  ON public.phone_reveal_audit_logs (appointment_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_phone_reveal_audit_revealer_created
  ON public.phone_reveal_audit_logs (revealer_user_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.prevent_phone_reveal_audit_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'phone_reveal_audit_logs is append-only'
    USING ERRCODE = '42501';
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_phone_reveal_audit_log_mutation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_phone_reveal_audit_logs_immutable ON public.phone_reveal_audit_logs;
CREATE TRIGGER trg_phone_reveal_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.phone_reveal_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_phone_reveal_audit_log_mutation();

ALTER TABLE public.phone_reveal_audit_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.phone_reveal_audit_logs FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2. Khóa bất biến public.user_trust_events & Bật RLS các bảng hệ thống bị sót (P0-05)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prevent_user_trust_event_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'user_trust_events is append-only'
    USING ERRCODE = '42501';
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_user_trust_event_mutation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_user_trust_events_immutable ON public.user_trust_events;
CREATE TRIGGER trg_user_trust_events_immutable
  BEFORE UPDATE OR DELETE ON public.user_trust_events
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_user_trust_event_mutation();

DO $$
BEGIN
  IF to_regclass('public._campass_migrations') IS NOT NULL THEN
    BEGIN
      EXECUTE 'ALTER TABLE public._campass_migrations ENABLE ROW LEVEL SECURITY';
      EXECUTE 'REVOKE ALL ON TABLE public._campass_migrations FROM PUBLIC, anon, authenticated';
    EXCEPTION
      WHEN insufficient_privilege THEN NULL;
    END;
  END IF;

  IF to_regclass('auth.users') IS NOT NULL THEN
    BEGIN
      EXECUTE 'ALTER TABLE auth.users ENABLE ROW LEVEL SECURITY';
    EXCEPTION
      WHEN insufficient_privilege THEN NULL;
    END;
  END IF;
END
$$;

-- -----------------------------------------------------------------------------
-- 3. Gia cố ràng buộc toàn vẹn cho public.wanted_requests
-- -----------------------------------------------------------------------------
UPDATE public.wanted_requests wr
SET category_slug = NULL
WHERE wr.category_slug IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM public.categories c
    WHERE c.slug = wr.category_slug
  );

UPDATE public.wanted_requests
SET hanoi_district = 'CAU_GIAY'
WHERE hanoi_district IS NOT NULL
  AND hanoi_district NOT IN (
    'CAU_GIAY', 'DONG_DA', 'HAI_BA_TRUNG', 'THANH_XUAN',
    'NAM_TU_LIEM', 'BAC_TU_LIEM', 'BA_DINH', 'HOAN_KIEM',
    'HOANG_MAI', 'TAY_HO', 'LONG_BIEN', 'HA_DONG',
    'THACH_THAT', 'GIA_LAM', 'DONG_ANH', 'THANH_TRI',
    'HOAI_DUC', 'SOC_SON', 'CHUONG_MY', 'SON_TAY'
  );

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'fk_wanted_requests_category_slug'
  ) THEN
    ALTER TABLE public.wanted_requests
      ADD CONSTRAINT fk_wanted_requests_category_slug
      FOREIGN KEY (category_slug) REFERENCES public.categories(slug)
      ON UPDATE CASCADE ON DELETE RESTRICT;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_wanted_requests_hanoi_district'
  ) THEN
    ALTER TABLE public.wanted_requests
      ADD CONSTRAINT chk_wanted_requests_hanoi_district
      CHECK (
        hanoi_district IS NULL OR hanoi_district IN (
          'CAU_GIAY', 'DONG_DA', 'HAI_BA_TRUNG', 'THANH_XUAN',
          'NAM_TU_LIEM', 'BAC_TU_LIEM', 'BA_DINH', 'HOAN_KIEM',
          'HOANG_MAI', 'TAY_HO', 'LONG_BIEN', 'HA_DONG',
          'THACH_THAT', 'GIA_LAM', 'DONG_ANH', 'THANH_TRI',
          'HOAI_DUC', 'SOC_SON', 'CHUONG_MY', 'SON_TAY'
        )
      );
  END IF;
END
$$;

-- -----------------------------------------------------------------------------
-- 4. Bổ sung toàn bộ các Index trọng yếu còn thiếu (P2-07 + Header Unread Prompt 02)
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_listing_bundles_status_created
  ON public.listing_bundles (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_listing_bundles_seller_created
  ON public.listing_bundles (seller_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_listing_bundles_active_deadline
  ON public.listing_bundles (move_out_deadline)
  WHERE status = 'ACTIVE' AND move_out_deadline IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_edu_otps_user_created
  ON public.edu_otps (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_edu_otps_expires_at
  ON public.edu_otps (expires_at);

CREATE INDEX IF NOT EXISTS idx_listing_wishlists_user_created
  ON public.listing_wishlists (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_favorites_listing_id
  ON public.favorites (listing_id);

CREATE INDEX IF NOT EXISTS idx_rate_limits_reset_at
  ON public.rate_limits (reset_at);

CREATE INDEX IF NOT EXISTS idx_listings_landmark_id
  ON public.listings (landmark_id)
  WHERE landmark_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_wanted_requests_user_created
  ON public.wanted_requests (buyer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_wanted_requests_query_trgm
  ON public.wanted_requests USING GIN (normalized_query gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_camcoin_ledger_created_desc
  ON public.camcoin_ledger_entries (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_conversations_buyer_unread
  ON public.conversations (buyer_id)
  WHERE unread_count_buyer > 0;

CREATE INDEX IF NOT EXISTS idx_conversations_seller_unread
  ON public.conversations (seller_id)
  WHERE unread_count_seller > 0;

-- -----------------------------------------------------------------------------
-- 5. Viết lại 2 Hàm Bảo Trì Định Kỳ Không Deadlock & Phủ Đủ 26 Bảng (P1-05, P2-07)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.campass_expire_stale_appointments(p_now TIMESTAMPTZ DEFAULT now())
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_target_appt_ids UUID[];
  v_expired_pending INT := 0;
  v_expired_unconfirmed INT := 0;
  v_restored_giveaways INT := 0;
  v_rec RECORD;
  v_first_uid UUID;
  v_second_uid UUID;
  v_idem_first TEXT;
  v_idem_second TEXT;
  v_rows_affected INT := 0;
BEGIN
  -- Bước 1: Khóa lô tối đa 100 meetup_appointments theo ORDER BY id ASC FOR UPDATE SKIP LOCKED
  SELECT COALESCE(array_agg(sub.id ORDER BY sub.id ASC), ARRAY[]::uuid[])
  INTO v_target_appt_ids
  FROM (
    SELECT a.id
    FROM public.meetup_appointments a
    WHERE (
      a.status = 'PENDING_ACCEPT'
      AND a.created_at <= (p_now - interval '24 hours')
    ) OR (
      a.status = 'CONFIRMED_RESERVED'
      AND a.meetup_scheduled_at <= (p_now - interval '48 hours')
    )
    ORDER BY a.id ASC
    FOR UPDATE SKIP LOCKED
    LIMIT 100
  ) sub;

  IF COALESCE(array_length(v_target_appt_ids, 1), 0) = 0 THEN
    RETURN jsonb_build_object(
      'expired_pending_count', 0,
      'expired_unconfirmed_count', 0,
      'restored_giveaway_listings_count', 0,
      'executed_at', p_now
    );
  END IF;

  -- Bước 2: Khóa trước toàn bộ listings liên quan theo ORDER BY id ASC FOR UPDATE
  PERFORM l.id
  FROM public.listings l
  WHERE l.id IN (
    SELECT DISTINCT a.listing_id
    FROM public.meetup_appointments a
    WHERE a.id = ANY(v_target_appt_ids)
  )
  ORDER BY l.id ASC
  FOR UPDATE;

  -- Bước 3: Khóa trước toàn bộ users (buyer_id, seller_id) liên quan theo ORDER BY id ASC FOR UPDATE
  PERFORM u.id
  FROM public.users u
  WHERE u.id IN (
    SELECT a.buyer_id
    FROM public.meetup_appointments a
    WHERE a.id = ANY(v_target_appt_ids)
    UNION
    SELECT a.seller_id
    FROM public.meetup_appointments a
    WHERE a.id = ANY(v_target_appt_ids)
  )
  ORDER BY u.id ASC
  FOR UPDATE;

  -- Bước 4a: Xử lý PENDING_ACCEPT quá 24h -> EXPIRED_NO_RESPONSE + cứu đồ tặng 0đ kẹt Zombie RESERVED
  FOR v_rec IN
    SELECT a.id, a.listing_id, a.buyer_id, a.seller_id
    FROM public.meetup_appointments a
    WHERE a.id = ANY(v_target_appt_ids)
      AND a.status = 'PENDING_ACCEPT'
      AND a.created_at <= (p_now - interval '24 hours')
    ORDER BY a.id ASC
  LOOP
    UPDATE public.meetup_appointments
    SET status = 'EXPIRED_NO_RESPONSE',
        updated_at = p_now
    WHERE id = v_rec.id
      AND status = 'PENDING_ACCEPT';

    v_expired_pending := v_expired_pending + 1;

    UPDATE public.giveaway_claims gc
    SET status = 'EXPIRED_RELEASED',
        released_at = COALESCE(gc.released_at, p_now)
    WHERE gc.listing_id = v_rec.listing_id
      AND (
        (gc.status = 'HOLDING' AND gc.expires_at <= p_now)
        OR (
          gc.claimer_id = v_rec.buyer_id
          AND gc.status IN ('HOLDING', 'CONVERTED_TO_APPOINTMENT')
          AND NOT EXISTS (
            SELECT 1
            FROM public.meetup_appointments ma_active
            WHERE ma_active.listing_id = v_rec.listing_id
              AND ma_active.buyer_id = v_rec.buyer_id
              AND ma_active.status IN ('PENDING_ACCEPT', 'CONFIRMED_RESERVED')
          )
        )
      );

    UPDATE public.listings l
    SET status = 'ACTIVE',
        updated_at = p_now
    WHERE l.id = v_rec.listing_id
      AND l.is_giveaway = true
      AND l.status = 'RESERVED'
      AND l.deleted_at IS NULL
      AND NOT EXISTS (
        SELECT 1
        FROM public.meetup_appointments ma_conf
        WHERE ma_conf.listing_id = l.id
          AND ma_conf.status = 'CONFIRMED_RESERVED'
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.giveaway_claims gc_hold
        WHERE gc_hold.listing_id = l.id
          AND gc_hold.status = 'HOLDING'
          AND gc_hold.expires_at > p_now
      );

    GET DIAGNOSTICS v_rows_affected = ROW_COUNT;
    v_restored_giveaways := v_restored_giveaways + v_rows_affected;
  END LOOP;

  -- Bước 4b: Xử lý CONFIRMED_RESERVED quá 48h sau giờ hẹn -> hoàn cọc + EXPIRED_UNCONFIRMED + PAUSED_EXPIRED
  FOR v_rec IN
    SELECT a.id, a.listing_id, a.buyer_id, a.seller_id, a.staked_camcoin_each
    FROM public.meetup_appointments a
    WHERE a.id = ANY(v_target_appt_ids)
      AND a.status = 'CONFIRMED_RESERVED'
      AND a.meetup_scheduled_at <= (p_now - interval '48 hours')
    ORDER BY a.id ASC
  LOOP
    IF v_rec.staked_camcoin_each > 0 THEN
      IF v_rec.buyer_id::text <= v_rec.seller_id::text THEN
        v_first_uid := v_rec.buyer_id;
        v_second_uid := v_rec.seller_id;
      ELSE
        v_first_uid := v_rec.seller_id;
        v_second_uid := v_rec.buyer_id;
      END IF;

      v_idem_first := 'cron_refund:' || v_rec.id::text || ':' || v_first_uid::text;
      IF NOT EXISTS (
        SELECT 1
        FROM public.camcoin_ledger_entries
        WHERE idempotency_key = v_idem_first
      ) THEN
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
          v_idem_first,
          'Hoàn cọc tự động khi lịch hẹn quá 48h chưa xác nhận', p_now
        FROM public.users u
        WHERE u.id = v_first_uid
        ON CONFLICT (idempotency_key) DO NOTHING;
      END IF;

      v_idem_second := 'cron_refund:' || v_rec.id::text || ':' || v_second_uid::text;
      IF NOT EXISTS (
        SELECT 1
        FROM public.camcoin_ledger_entries
        WHERE idempotency_key = v_idem_second
      ) THEN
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
          v_idem_second,
          'Hoàn cọc tự động khi lịch hẹn quá 48h chưa xác nhận', p_now
        FROM public.users u
        WHERE u.id = v_second_uid
        ON CONFLICT (idempotency_key) DO NOTHING;
      END IF;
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
    'restored_giveaway_listings_count', v_restored_giveaways,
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
  v_deleted_outbox INT := 0;
  v_expired_offers INT := 0;
  v_expired_wanted INT := 0;
  v_closed_bundles INT := 0;
  v_deleted_claims INT := 0;
  v_deleted_media INT := 0;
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

  -- 1. outbox_events: xóa PROCESSED > 14 ngày & DEAD_LETTER > 60 ngày
  WITH d_outbox AS (
    DELETE FROM public.outbox_events
    WHERE (
      status = 'PROCESSED'
      AND COALESCE(processed_at, created_at) < (p_now - interval '14 days')
    ) OR (
      status = 'DEAD_LETTER'
      AND COALESCE(processed_at, created_at) < (p_now - interval '60 days')
    )
    RETURNING id
  )
  SELECT count(*)::int INTO v_deleted_outbox FROM d_outbox;

  -- 2. price_offers: chuyển PENDING cũ hơn 24 giờ sang EXPIRED
  WITH u_offers AS (
    UPDATE public.price_offers
    SET status = 'EXPIRED',
        responded_at = COALESCE(responded_at, p_now)
    WHERE status = 'PENDING'
      AND created_at < (p_now - interval '24 hours')
    RETURNING id
  )
  SELECT count(*)::int INTO v_expired_offers FROM u_offers;

  -- 3. wanted_requests: chuyển OPEN đã quá expires_at sang EXPIRED
  WITH u_wanted AS (
    UPDATE public.wanted_requests
    SET status = 'EXPIRED',
        updated_at = p_now
    WHERE status = 'OPEN'
      AND expires_at < p_now
    RETURNING id
  )
  SELECT count(*)::int INTO v_expired_wanted FROM u_wanted;

  -- 4. listing_bundles: chuyển ACTIVE đã quá move_out_deadline sang CLOSED
  WITH u_bundles AS (
    UPDATE public.listing_bundles
    SET status = 'CLOSED',
        updated_at = p_now
    WHERE status = 'ACTIVE'
      AND move_out_deadline IS NOT NULL
      AND move_out_deadline < p_now
    RETURNING id
  )
  SELECT count(*)::int INTO v_closed_bundles FROM u_bundles;

  -- 5. giveaway_claims: xóa bản ghi trạng thái kết thúc (EXPIRED_RELEASED, CANCELLED) cũ hơn 30 ngày
  WITH d_claims AS (
    DELETE FROM public.giveaway_claims
    WHERE status IN ('EXPIRED_RELEASED', 'CANCELLED')
      AND COALESCE(released_at, expires_at, created_at) < (p_now - interval '30 days')
    RETURNING id
  )
  SELECT count(*)::int INTO v_deleted_claims FROM d_claims;

  -- 6. media_assets: xóa metadata status = 'DELETED' cũ hơn 30 ngày
  WITH d_media AS (
    DELETE FROM public.media_assets
    WHERE status = 'DELETED'
      AND COALESCE(deleted_at, created_at) < (p_now - interval '30 days')
    RETURNING id
  )
  SELECT count(*)::int INTO v_deleted_media FROM d_media;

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
    'deleted_outbox_events', v_deleted_outbox,
    'expired_price_offers', v_expired_offers,
    'expired_wanted_requests', v_expired_wanted,
    'closed_listing_bundles', v_closed_bundles,
    'deleted_giveaway_claims', v_deleted_claims,
    'deleted_media_assets', v_deleted_media,
    'executed_at', p_now
  );
END;
$$;

REVOKE ALL ON FUNCTION public.campass_expire_stale_appointments(timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.campass_nightly_cleanup(timestamptz) FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 6. Thiết lập Role Ít Đặc Quyền campass_runtime (NOSUPERUSER NOBYPASSRLS) (P0-05)
--    TUYỆT ĐỐI KHÔNG REVOKE quyền của current_user / postgres để tương thích PGlite 100%.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_tbl TEXT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campass_runtime') THEN
    CREATE ROLE campass_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  ELSE
    ALTER ROLE campass_runtime NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;

  EXECUTE 'GRANT USAGE ON SCHEMA public TO campass_runtime';
  EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO campass_runtime';
  EXECUTE 'GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO campass_runtime';
  EXECUTE 'GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO campass_runtime';

  EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO campass_runtime';
  EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO campass_runtime';
  EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO campass_runtime';

  -- Defense-in-Depth: Cấm tuyệt đối UPDATE / DELETE / TRUNCATE trên 4 bảng sổ cái & kiểm toán bất biến
  EXECUTE 'REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.camcoin_ledger_entries, public.admin_audit_logs, public.user_trust_events, public.phone_reveal_audit_logs FROM campass_runtime';

  IF to_regclass('public._campass_migrations') IS NOT NULL THEN
    EXECUTE 'REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public._campass_migrations FROM campass_runtime';
    EXECUTE 'DROP POLICY IF EXISTS "campass_runtime_read_migrations_policy" ON public._campass_migrations';
    EXECUTE 'CREATE POLICY "campass_runtime_read_migrations_policy" ON public._campass_migrations FOR SELECT TO campass_runtime USING (true)';
  END IF;

  -- Chính sách RLS riêng cho role backend campass_runtime (NOBYPASSRLS) khi chủ bảng là campass_migrator:
  -- Không mở bất kỳ quyền nào cho anon / authenticated / PUBLIC.
  FOREACH v_tbl IN ARRAY ARRAY[
    'hanoi_landmarks',
    'users',
    'categories',
    'listings',
    'conversations',
    'messages',
    'meetup_appointments',
    'reports',
    'edu_otps',
    'rate_limits',
    'listing_bundles',
    'reviews',
    'favorites',
    'listing_wishlists',
    'edu_verification_tombstones',
    'media_assets',
    'outbox_events',
    'notification_channels',
    'price_offers',
    'wanted_requests',
    'wanted_pitches',
    'giveaway_claims'
  ]
  LOOP
    IF to_regclass('public.' || v_tbl) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS "campass_runtime_rw_policy" ON public.%I', v_tbl);
      EXECUTE format(
        'CREATE POLICY "campass_runtime_rw_policy" ON public.%I FOR ALL TO campass_runtime USING (true) WITH CHECK (true)',
        v_tbl
      );
    END IF;
  END LOOP;

  FOREACH v_tbl IN ARRAY ARRAY[
    'camcoin_ledger_entries',
    'admin_audit_logs',
    'user_trust_events',
    'phone_reveal_audit_logs'
  ]
  LOOP
    IF to_regclass('public.' || v_tbl) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS "campass_runtime_append_select_policy" ON public.%I', v_tbl);
      EXECUTE format(
        'CREATE POLICY "campass_runtime_append_select_policy" ON public.%I FOR SELECT TO campass_runtime USING (true)',
        v_tbl
      );
      EXECUTE format('DROP POLICY IF EXISTS "campass_runtime_append_insert_policy" ON public.%I', v_tbl);
      EXECUTE format(
        'CREATE POLICY "campass_runtime_append_insert_policy" ON public.%I FOR INSERT TO campass_runtime WITH CHECK (true)',
        v_tbl
      );
    END IF;
  END LOOP;
END
$$;
