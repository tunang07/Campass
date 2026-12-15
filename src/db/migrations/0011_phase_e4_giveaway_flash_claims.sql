-- =============================================================================
-- CamPass v5.3 — Migration 0011: Phase E4 Giveaway Flash-Drop Atomic Claims
-- 1. listings: flash_drop_starts_at (nullable TIMESTAMPTZ) + partial index
-- 2. public.giveaway_claims: 15-minute atomic hold lock + fairness day index
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. listings: Khung giờ mở Phiên Chợ 0đ (NULL = nhận ngay theo luật hiện hành)
-- -----------------------------------------------------------------------------
ALTER TABLE public.listings
  ADD COLUMN IF NOT EXISTS flash_drop_starts_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_listings_giveaway_flash_drop
  ON public.listings (flash_drop_starts_at ASC)
  WHERE status = 'ACTIVE' AND is_giveaway = true AND deleted_at IS NULL;

-- -----------------------------------------------------------------------------
-- 2. Bảng public.giveaway_claims (Khóa nguyên tử giữ suất 0đ trong 15 phút)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.giveaway_claims (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES public.listings(id) ON DELETE CASCADE,
  claimer_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  idempotency_key VARCHAR(160) UNIQUE,
  status VARCHAR(32) NOT NULL DEFAULT 'HOLDING'
    CONSTRAINT chk_giveaway_claims_status
      CHECK (
        status IN (
          'HOLDING',
          'CONVERTED_TO_APPOINTMENT',
          'EXPIRED_RELEASED',
          'CANCELLED'
        )
      ),
  expires_at TIMESTAMPTZ NOT NULL,
  released_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Khóa cứng ở tầng Kernel DB: Tối đa 1 suất HOLDING đồng thời trên mỗi tin 0đ
CREATE UNIQUE INDEX IF NOT EXISTS idx_giveaway_claims_one_active_hold
  ON public.giveaway_claims (listing_id)
  WHERE status = 'HOLDING';

-- Index kiểm tra trần 2 món 0đ/ngày theo claimer
CREATE INDEX IF NOT EXISTS idx_giveaway_claims_claimer_day
  ON public.giveaway_claims (claimer_id, created_at DESC)
  WHERE status IN ('HOLDING', 'CONVERTED_TO_APPOINTMENT');

ALTER TABLE public.giveaway_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.giveaway_claims FROM PUBLIC, anon, authenticated;
