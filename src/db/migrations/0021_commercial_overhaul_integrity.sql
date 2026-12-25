-- =============================================================================
-- CamPass v5.0 — Migration 0021: Commercial Overhaul Data Integrity,
-- Historical Transaction Snapshots, Explicit CamCoin Stake Consent & Indexes
-- =============================================================================

-- 1. Meetup appointments: explicit buyer CamCoin stake consent + historical snapshots
ALTER TABLE public.meetup_appointments
  ADD COLUMN IF NOT EXISTS buyer_stake_consent BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS listing_title_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS listing_price_vnd_snapshot INTEGER,
  ADD COLUMN IF NOT EXISTS listing_cover_url_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS landmark_name_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS landmark_safe_spot_hint_snapshot TEXT;

UPDATE public.meetup_appointments
SET buyer_stake_consent = TRUE
WHERE staked_camcoin_each > 0
  AND buyer_stake_consent = FALSE;

UPDATE public.meetup_appointments AS ma
SET
  listing_title_snapshot = COALESCE(ma.listing_title_snapshot, l.title),
  listing_price_vnd_snapshot = COALESCE(ma.listing_price_vnd_snapshot, l.price_vnd),
  listing_cover_url_snapshot = COALESCE(
    ma.listing_cover_url_snapshot,
    CASE
      WHEN jsonb_typeof(l.images) = 'array' AND jsonb_array_length(l.images) > 0
      THEN l.images->0->>'url'
      ELSE NULL
    END
  )
FROM public.listings AS l
WHERE l.id = ma.listing_id
  AND (
    ma.listing_title_snapshot IS NULL
    OR ma.listing_price_vnd_snapshot IS NULL
  );

UPDATE public.meetup_appointments AS ma
SET
  landmark_name_snapshot = COALESCE(ma.landmark_name_snapshot, hl.name),
  landmark_safe_spot_hint_snapshot = COALESCE(
    ma.landmark_safe_spot_hint_snapshot,
    hl.safe_spot_hint
  )
FROM public.hanoi_landmarks AS hl
WHERE hl.id = ma.meetup_landmark_id
  AND (
    ma.landmark_name_snapshot IS NULL
    OR ma.landmark_safe_spot_hint_snapshot IS NULL
  );

-- 2. Price offers: historical listing title & list price snapshot
ALTER TABLE public.price_offers
  ADD COLUMN IF NOT EXISTS listing_title_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS listing_price_vnd_snapshot INTEGER;

UPDATE public.price_offers AS po
SET
  listing_title_snapshot = COALESCE(po.listing_title_snapshot, l.title),
  listing_price_vnd_snapshot = COALESCE(po.listing_price_vnd_snapshot, po.list_price_vnd, l.price_vnd)
FROM public.listings AS l
WHERE l.id = po.listing_id
  AND (
    po.listing_title_snapshot IS NULL
    OR po.listing_price_vnd_snapshot IS NULL
  );

-- 3. Integrity & lookup indexes
CREATE UNIQUE INDEX IF NOT EXISTS uniq_listings_active_repass_source
  ON public.listings (source_passed_appointment_id)
  WHERE source_passed_appointment_id IS NOT NULL
    AND deleted_at IS NULL
    AND status IN ('ACTIVE', 'RESERVED', 'PENDING_REVIEW');

CREATE INDEX IF NOT EXISTS idx_appointments_listing_status
  ON public.meetup_appointments (listing_id, status);

CREATE INDEX IF NOT EXISTS idx_listing_wishlists_user_active
  ON public.listing_wishlists (user_id, is_active)
  WHERE is_active = TRUE;
