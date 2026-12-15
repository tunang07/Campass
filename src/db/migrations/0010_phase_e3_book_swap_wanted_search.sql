-- =============================================================================
-- CamPass v5.2 — Migration 0010: Phase E3 Book Swap, Wanted Board & Geo Search
-- 1. listings: university_code, course_code, academic_term + partial indexes
-- 2. hanoi_landmarks: idx_landmarks_lat_lng for instant Bounding-Box pre-filter
-- 3. public.wanted_requests: Reverse Marketplace ("Cần Mua / Săn Đồ Gấp")
-- 4. public.wanted_pitches: 1-tap seller listing pitch with anti-duplicate UNIQUE
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. listings: Ngữ cảnh học thuật cho Đổi Giáo Trình theo mã môn & kỳ học
-- -----------------------------------------------------------------------------
ALTER TABLE public.listings
  ADD COLUMN IF NOT EXISTS university_code VARCHAR(24);

ALTER TABLE public.listings
  ADD COLUMN IF NOT EXISTS course_code VARCHAR(32);

ALTER TABLE public.listings
  ADD COLUMN IF NOT EXISTS academic_term VARCHAR(24)
    CONSTRAINT chk_listings_academic_term
      CHECK (
        academic_term IS NULL
        OR academic_term IN ('KY_1', 'KY_2', 'KY_HE', 'ON_THI')
      );

-- Backfill an toàn course_code và university_code từ academic_meta JSONB sẵn có
UPDATE public.listings
SET course_code = LEFT(
  TRIM(BOTH '-' FROM REGEXP_REPLACE(
    UPPER(REGEXP_REPLACE(TRIM(academic_meta ->> 'courseCode'), '\s+', '', 'g')),
    '[^A-Z0-9-]+',
    '',
    'g'
  )),
  32
)
WHERE course_code IS NULL
  AND academic_meta IS NOT NULL
  AND academic_meta ->> 'courseCode' IS NOT NULL
  AND LENGTH(TRIM(academic_meta ->> 'courseCode')) >= 2;

UPDATE public.listings
SET university_code = CASE
  WHEN UPPER(COALESCE(academic_meta ->> 'universityShortName', '')) IN ('HUST', 'BKHN', 'BK', 'BACH KHOA') THEN 'HUST'
  WHEN UPPER(COALESCE(academic_meta ->> 'universityShortName', '')) IN ('FPTU', 'FPT', 'FPT HOA LAC') THEN 'FPTU'
  WHEN UPPER(COALESCE(academic_meta ->> 'universityShortName', '')) IN ('VNU', 'UET', 'DHQG', 'DHQGHN', 'QGHN') THEN 'VNU'
  WHEN UPPER(COALESCE(academic_meta ->> 'universityShortName', '')) IN ('NEU', 'KTQD') THEN 'NEU'
  WHEN UPPER(COALESCE(academic_meta ->> 'universityShortName', '')) IN ('NUCE', 'HUCE', 'XD') THEN 'NUCE'
  WHEN UPPER(COALESCE(academic_meta ->> 'universityShortName', '')) IN ('PTIT') THEN 'PTIT'
  WHEN UPPER(COALESCE(academic_meta ->> 'universityShortName', '')) IN ('HNUE', 'DHSP') THEN 'HNUE'
  WHEN UPPER(COALESCE(academic_meta ->> 'universityShortName', '')) IN ('AJC', 'HVBC') THEN 'AJC'
  WHEN UPPER(COALESCE(academic_meta ->> 'universityShortName', '')) IN ('TMU', 'DHTM') THEN 'TMU'
  WHEN UPPER(COALESCE(academic_meta ->> 'universityShortName', '')) IN ('HMU') THEN 'HMU'
  WHEN UPPER(COALESCE(academic_meta ->> 'universityShortName', '')) IN ('FTU') THEN 'FTU'
  WHEN UPPER(COALESCE(academic_meta ->> 'universityShortName', '')) IN ('HLU') THEN 'HLU'
  ELSE NULL
END
WHERE university_code IS NULL
  AND academic_meta IS NOT NULL
  AND academic_meta ->> 'universityShortName' IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_listings_course_active
  ON public.listings (university_code, course_code, status, created_at DESC)
  WHERE deleted_at IS NULL AND course_code IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_listings_seller_course
  ON public.listings (seller_id, university_code, status)
  WHERE deleted_at IS NULL AND course_code IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 2. hanoi_landmarks: Index tọa độ (lat, lng) cho Bounding-Box pre-filter
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_landmarks_lat_lng
  ON public.hanoi_landmarks (lat, lng);

-- -----------------------------------------------------------------------------
-- 3. Bảng public.wanted_requests (Reverse Marketplace — Cần Mua / Săn Đồ Gấp)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.wanted_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  buyer_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  title VARCHAR(100) NOT NULL,
  normalized_query TEXT NOT NULL,
  category_slug VARCHAR(64),
  university_code VARCHAR(24),
  course_code VARCHAR(32),
  hanoi_district VARCHAR(64) NOT NULL,
  landmark_id INT REFERENCES public.hanoi_landmarks(id),
  max_budget_vnd INT NOT NULL
    CONSTRAINT chk_wanted_requests_max_budget CHECK (max_budget_vnd >= 0 AND max_budget_vnd <= 50000000),
  note VARCHAR(280),
  status VARCHAR(24) NOT NULL DEFAULT 'OPEN'
    CONSTRAINT chk_wanted_requests_status CHECK (status IN ('OPEN', 'FULFILLED', 'EXPIRED', 'CLOSED')),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wanted_requests_open_district_created
  ON public.wanted_requests (status, hanoi_district, created_at DESC, id DESC)
  WHERE status = 'OPEN';

CREATE INDEX IF NOT EXISTS idx_wanted_requests_buyer_status_created
  ON public.wanted_requests (buyer_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_wanted_requests_open_course
  ON public.wanted_requests (university_code, course_code)
  WHERE status = 'OPEN' AND course_code IS NOT NULL;

ALTER TABLE public.wanted_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.wanted_requests FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. Bảng public.wanted_pitches (Chào món có sẵn của mình 1 chạm)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.wanted_pitches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  wanted_request_id UUID NOT NULL REFERENCES public.wanted_requests(id) ON DELETE CASCADE,
  seller_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  listing_id UUID NOT NULL REFERENCES public.listings(id) ON DELETE CASCADE,
  message VARCHAR(200),
  status VARCHAR(24) NOT NULL DEFAULT 'SENT'
    CONSTRAINT chk_wanted_pitches_status CHECK (status IN ('SENT', 'ACCEPTED', 'DECLINED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uniq_wanted_pitches_request_listing UNIQUE (wanted_request_id, listing_id)
);

CREATE INDEX IF NOT EXISTS idx_wanted_pitches_request_created
  ON public.wanted_pitches (wanted_request_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_wanted_pitches_seller_created
  ON public.wanted_pitches (seller_id, created_at DESC);

ALTER TABLE public.wanted_pitches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.wanted_pitches FROM PUBLIC, anon, authenticated;
