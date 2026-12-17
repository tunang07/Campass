-- =============================================================================
-- CamPass v6.0 — Migration 0019: Hybrid Vietnamese FTS (tsvector + pg_trgm)
-- & Listing Lane Composite Index
-- =============================================================================

ALTER TABLE public.listings
  ADD COLUMN IF NOT EXISTS search_tsv TSVECTOR
  GENERATED ALWAYS AS (to_tsvector('simple', COALESCE(search_text, ''))) STORED;

CREATE INDEX IF NOT EXISTS idx_listings_search_tsv_gin
  ON public.listings USING GIN (search_tsv)
  WHERE status = 'ACTIVE' AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_listings_lane_status_created
  ON public.listings (listing_lane, status, created_at DESC)
  WHERE deleted_at IS NULL;
