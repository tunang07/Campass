-- =============================================================================
-- CamPass v6.0 — Migration 0015: Two-Lane Marketplace, Pass-Chain & Quotas
-- 1. listings.listing_lane ('COMMUNITY_PASS' vs 'NEW_DORM_ESSENTIALS')
-- 2. listings.pass_generation (>= 1) & source_passed_appointment_id (Privacy-Safe Pass-Chain)
-- =============================================================================

ALTER TABLE public.listings
  ADD COLUMN IF NOT EXISTS listing_lane VARCHAR(32) NOT NULL DEFAULT 'COMMUNITY_PASS',
  ADD COLUMN IF NOT EXISTS pass_generation INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS source_passed_appointment_id UUID REFERENCES public.meetup_appointments(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_listings_lane_valid'
  ) THEN
    ALTER TABLE public.listings
      ADD CONSTRAINT chk_listings_lane_valid
      CHECK (listing_lane IN ('COMMUNITY_PASS', 'NEW_DORM_ESSENTIALS'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_listings_pass_generation_min'
  ) THEN
    ALTER TABLE public.listings
      ADD CONSTRAINT chk_listings_pass_generation_min
      CHECK (pass_generation >= 1);
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_listings_lane_status_created
  ON public.listings (listing_lane, status, created_at DESC)
  WHERE deleted_at IS NULL;
