-- =============================================================================
-- CamPass v5.1 — Migration 0009: Phase E2 Trust & Conversion Engine
-- 1. users.manner_temp_celsius (36.5°C + safe backfill from trust_score)
-- 2. listings.auto_accept_floor_price_vnd (secret floor price for 1-tap offers)
-- 3. reviews.published_at (7-day double-blind review window + historical backfill)
-- 4. public.user_trust_events (immutable audit log of manner temp deltas)
-- 5. public.price_offers (1-tap polite offers -5% / -10% / -15%)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. users.manner_temp_celsius (36.5°C) + Backfill an toàn từ trust_score
-- -----------------------------------------------------------------------------
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS manner_temp_celsius NUMERIC(4,1) NOT NULL DEFAULT 36.5
    CONSTRAINT chk_users_manner_temp_range
      CHECK (manner_temp_celsius >= 0.0 AND manner_temp_celsius <= 99.0);

UPDATE public.users
SET manner_temp_celsius = ROUND(
  LEAST(48.0, GREATEST(32.0, 36.5 + ((trust_score - 100)::numeric * 0.1))),
  1
)
WHERE manner_temp_celsius = 36.5
  AND trust_score <> 100;

-- -----------------------------------------------------------------------------
-- 2. listings.auto_accept_floor_price_vnd (Giá sàn tự chốt bí mật)
-- -----------------------------------------------------------------------------
ALTER TABLE public.listings
  ADD COLUMN IF NOT EXISTS auto_accept_floor_price_vnd INT
    CONSTRAINT chk_listings_auto_accept_floor_positive
      CHECK (
        auto_accept_floor_price_vnd IS NULL
        OR auto_accept_floor_price_vnd > 0
      );

-- -----------------------------------------------------------------------------
-- 3. reviews.published_at (Đánh giá mù hai chiều 7 ngày) + Backfill review cũ
-- -----------------------------------------------------------------------------
ALTER TABLE public.reviews
  ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ;

UPDATE public.reviews
SET published_at = created_at
WHERE published_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_reviews_reviewee_published
  ON public.reviews (reviewee_id, published_at DESC)
  WHERE published_at IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 4. Bảng public.user_trust_events (Nhật ký biến động nhiệt độ uy tín)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_trust_events (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  counterparty_id UUID REFERENCES public.users(id),
  appointment_id UUID REFERENCES public.meetup_appointments(id),
  event_type VARCHAR(40) NOT NULL,
  delta_celsius NUMERIC(4,1) NOT NULL,
  resulting_temp_celsius NUMERIC(4,1) NOT NULL,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_trust_events_user_created
  ON public.user_trust_events (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_trust_events_user_counterparty_created
  ON public.user_trust_events (user_id, counterparty_id, created_at DESC);

ALTER TABLE public.user_trust_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.user_trust_events FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.user_trust_events_id_seq FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 5. Bảng public.price_offers (Trả giá văn minh 1 chạm -5% / -10% / -15%)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.price_offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES public.listings(id) ON DELETE CASCADE,
  buyer_id UUID NOT NULL REFERENCES public.users(id),
  seller_id UUID NOT NULL REFERENCES public.users(id),
  list_price_vnd INT NOT NULL,
  discount_percent INT NOT NULL
    CONSTRAINT chk_price_offers_discount_percent CHECK (discount_percent IN (5, 10, 15)),
  offered_price_vnd INT NOT NULL
    CONSTRAINT chk_price_offers_offered_price_positive CHECK (offered_price_vnd > 0),
  status VARCHAR(24) NOT NULL DEFAULT 'PENDING'
    CONSTRAINT chk_price_offers_status CHECK (status IN ('PENDING', 'AUTO_ACCEPTED', 'ACCEPTED', 'REJECTED', 'EXPIRED')),
  idempotency_key VARCHAR(160) UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  responded_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_price_offers_listing_buyer_created
  ON public.price_offers (listing_id, buyer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_price_offers_seller_status_created
  ON public.price_offers (seller_id, status, created_at DESC);

ALTER TABLE public.price_offers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.price_offers FROM PUBLIC, anon, authenticated;
