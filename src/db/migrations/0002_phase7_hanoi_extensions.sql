-- =============================================================================
-- CamPass v4.0 (CAMPASS-HN-V4) — Phase 7 Hanoi Localization Extensions
-- 4 Bảng Mở rộng: listing_bundles, reviews, favorites, listing_wishlists + RLS
-- =============================================================================

DO $$ BEGIN
  CREATE TYPE public.bundle_status AS ENUM ('ACTIVE', 'CLOSED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 11. listing_bundles (Combo Chuyển Trọ / Ra Trường 1-Click)
CREATE TABLE IF NOT EXISTS public.listing_bundles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id UUID NOT NULL REFERENCES public.users(id),
  title VARCHAR(120) NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL,
  hanoi_district public.hanoi_district NOT NULL,
  landmark_id INT NOT NULL REFERENCES public.hanoi_landmarks(id),
  move_out_deadline TIMESTAMPTZ NOT NULL,
  bundle_discount_note VARCHAR(140) NULL,
  status public.bundle_status NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_listings_bundle_id'
  ) THEN
    ALTER TABLE public.listings
      ADD CONSTRAINT fk_listings_bundle_id
      FOREIGN KEY (bundle_id) REFERENCES public.listing_bundles(id)
      ON DELETE SET NULL;
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_listings_bundle_id
  ON public.listings (bundle_id)
  WHERE bundle_id IS NOT NULL;

-- 12. reviews (Đánh giá 2 chiều chỉ mở sau lịch hẹn đã gặp)
CREATE TABLE IF NOT EXISTS public.reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id UUID NOT NULL REFERENCES public.meetup_appointments(id) ON DELETE CASCADE,
  reviewer_id UUID NOT NULL REFERENCES public.users(id),
  reviewee_id UUID NOT NULL REFERENCES public.users(id),
  rating INT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  is_on_time BOOLEAN NOT NULL DEFAULT true,
  comment TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uniq_reviews_appointment_reviewer UNIQUE (appointment_id, reviewer_id),
  CONSTRAINT chk_reviews_distinct_users CHECK (reviewer_id <> reviewee_id)
);

CREATE INDEX IF NOT EXISTS idx_reviews_reviewee
  ON public.reviews (reviewee_id, created_at DESC);

-- 13. favorites
CREATE TABLE IF NOT EXISTS public.favorites (
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  listing_id UUID NOT NULL REFERENCES public.listings(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, listing_id)
);

-- 14. listing_wishlists (Đăng ký săn giáo trình / đồ trọ tự động báo email)
CREATE TABLE IF NOT EXISTS public.listing_wishlists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  keyword TEXT NOT NULL,
  course_code TEXT NULL,
  district public.hanoi_district NULL,
  max_price_vnd INT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  last_notified_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_wishlists_active
  ON public.listing_wishlists (is_active, district);

-- Phân quyền bảng mới & Bật RLS 100% (Deny-All ghi từ Client)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.listing_bundles TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.reviews TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.favorites TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.listing_wishlists TO anon, authenticated;

ALTER TABLE public.listing_bundles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.favorites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.listing_wishlists ENABLE ROW LEVEL SECURITY;
