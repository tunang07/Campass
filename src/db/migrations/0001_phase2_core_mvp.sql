-- =============================================================================
-- CamPass v4.0 (CAMPASS-HN-V4) — Phase 2 Core MVP Migration
-- 9 Bảng Nghiệp vụ Lõi + rate_limits + Extensions + Indexes + 100% RLS
-- =============================================================================

-- 0. Tương thích kép Supabase Auth & Local PostgreSQL 16 (PGlite / CI)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'auth') THEN
    CREATE SCHEMA auth;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS auth.users (
  id UUID PRIMARY KEY,
  email TEXT
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON p.pronamespace = n.oid
    WHERE n.nspname = 'auth' AND p.proname = 'uid'
  ) THEN
    EXECUTE $fn$
      CREATE FUNCTION auth.uid()
      RETURNS UUID
      LANGUAGE sql
      STABLE
      AS $body$
        SELECT NULLIF(
          COALESCE(
            current_setting('request.jwt.claim.sub', true),
            (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
          ),
          ''
        )::uuid;
      $body$;
    $fn$;
  END IF;
END
$$;

-- 1. Extensions & Vietnamese Search Support
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 2. Enum Types
DO $$ BEGIN
  CREATE TYPE public.hanoi_district AS ENUM (
    'CAU_GIAY', 'DONG_DA', 'HAI_BA_TRUNG', 'THANH_XUAN',
    'NAM_TU_LIEM', 'BAC_TU_LIEM', 'BA_DINH', 'HOAN_KIEM',
    'HOANG_MAI', 'TAY_HO', 'LONG_BIEN', 'HA_DONG',
    'THACH_THAT', 'GIA_LAM', 'DONG_ANH', 'THANH_TRI',
    'HOAI_DUC', 'SOC_SON', 'CHUONG_MY', 'SON_TAY'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.user_role AS ENUM ('USER', 'MODERATOR', 'ADMIN');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.user_persona AS ENUM (
    'HIGH_SCHOOL_STUDENT', 'UNIVERSITY_STUDENT', 'YOUNG_WORKER'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.landmark_type AS ENUM (
    'HIGH_SCHOOL', 'UNIVERSITY', 'METRO_STATION', 'OFFICE_HUB', 'SAFE_PUBLIC_SPOT'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.metro_line AS ENUM (
    'LINE_2A_CAT_LINH_HA_DONG', 'LINE_3_NHON_CAU_GIAY'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.listing_condition AS ENUM (
    'LIKE_NEW', 'GOOD', 'FAIR', 'WELL_USED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.listing_status AS ENUM (
    'ACTIVE', 'PENDING_REVIEW', 'RESERVED', 'PASSED',
    'PAUSED_EXPIRED', 'HIDDEN_REPORTED', 'REMOVED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.message_type AS ENUM (
    'TEXT', 'PRICE_OFFER', 'MEETUP_PROPOSAL', 'SYSTEM'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.appointment_status AS ENUM (
    'PENDING_ACCEPT', 'CONFIRMED_RESERVED', 'EXPIRED_NO_RESPONSE',
    'CANCELLED_EARLY', 'COMPLETED_PASSED', 'MET_NO_DEAL',
    'EXPIRED_UNCONFIRMED', 'NO_SHOW_FLAGGED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.report_reason AS ENUM (
    'PROHIBITED_ITEM', 'SCAM_SUSPECTED', 'SPAM_DUPLICATE',
    'INAPPROPRIATE_CONTENT', 'OFF_PLATFORM_DEPOSIT_SCAM'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.report_status AS ENUM (
    'OPEN', 'RESOLVED_REMOVED', 'DISMISSED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 3. Core MVP Tables (1..10)
CREATE TABLE IF NOT EXISTS public.hanoi_landmarks (
  id SERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  short_name TEXT NOT NULL,
  district public.hanoi_district NOT NULL,
  landmark_type public.landmark_type NOT NULL,
  metro_line public.metro_line NULL,
  is_minor_safe_spot BOOLEAN NOT NULL DEFAULT true,
  safe_spot_hint TEXT NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username VARCHAR(32) NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  edu_email TEXT UNIQUE NULL,
  full_name TEXT NOT NULL,
  date_of_birth DATE NOT NULL,
  avatar_url TEXT NULL,
  avatar_file_id TEXT NULL,
  phone_encrypted TEXT NULL,
  role public.user_role NOT NULL DEFAULT 'USER',
  persona public.user_persona NOT NULL DEFAULT 'UNIVERSITY_STUDENT',
  is_edu_verified BOOLEAN NOT NULL DEFAULT false,
  hanoi_district public.hanoi_district NOT NULL,
  primary_landmark_id INT NULL REFERENCES public.hanoi_landmarks(id),
  trust_score INT NOT NULL DEFAULT 100,
  no_show_flags INT NOT NULL DEFAULT 0,
  completed_passes_count INT NOT NULL DEFAULT 0,
  terms_accepted_at TIMESTAMPTZ NULL,
  is_banned BOOLEAN NOT NULL DEFAULT false,
  deleted_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.categories (
  id SERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  icon_name TEXT NOT NULL,
  is_academic BOOLEAN NOT NULL DEFAULT false,
  requires_adult_18_plus BOOLEAN NOT NULL DEFAULT false,
  sort_order INT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS public.listings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id UUID NOT NULL REFERENCES public.users(id),
  category_id INT NOT NULL REFERENCES public.categories(id),
  bundle_id UUID NULL,
  title VARCHAR(120) NOT NULL,
  search_text TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL,
  price_vnd INT NOT NULL DEFAULT 0 CHECK (price_vnd >= 0),
  original_price_vnd INT NULL,
  is_giveaway BOOLEAN NOT NULL DEFAULT false,
  is_negotiable BOOLEAN NOT NULL DEFAULT true,
  condition public.listing_condition NOT NULL DEFAULT 'GOOD',
  academic_meta JSONB NULL,
  hanoi_district public.hanoi_district NOT NULL,
  landmark_id INT NOT NULL REFERENCES public.hanoi_landmarks(id),
  preferred_metro_station_id INT NULL REFERENCES public.hanoi_landmarks(id),
  meetup_note VARCHAR(240) NULL,
  images JSONB NOT NULL DEFAULT '[]'::jsonb,
  status public.listing_status NOT NULL DEFAULT 'ACTIVE',
  views_count INT NOT NULL DEFAULT 0,
  favorites_count INT NOT NULL DEFAULT 0,
  boosted_until TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ NULL
);

CREATE TABLE IF NOT EXISTS public.conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES public.listings(id),
  buyer_id UUID NOT NULL REFERENCES public.users(id),
  seller_id UUID NOT NULL REFERENCES public.users(id),
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uniq_conversations_listing_buyer UNIQUE (listing_id, buyer_id)
);

CREATE TABLE IF NOT EXISTS public.messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES public.users(id),
  message_type public.message_type NOT NULL DEFAULT 'TEXT',
  content TEXT NOT NULL,
  metadata JSONB NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.meetup_appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_code VARCHAR(16) NOT NULL UNIQUE,
  listing_id UUID NOT NULL REFERENCES public.listings(id),
  buyer_id UUID NOT NULL REFERENCES public.users(id),
  seller_id UUID NOT NULL REFERENCES public.users(id),
  agreed_reference_price_vnd INT NOT NULL DEFAULT 0,
  status public.appointment_status NOT NULL DEFAULT 'PENDING_ACCEPT',
  meetup_landmark_id INT NOT NULL REFERENCES public.hanoi_landmarks(id),
  meetup_location_note TEXT NULL,
  meetup_scheduled_at TIMESTAMPTZ NOT NULL,
  completed_at TIMESTAMPTZ NULL,
  no_show_reported_by UUID NULL REFERENCES public.users(id),
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_appointment_distinct_parties CHECK (buyer_id <> seller_id)
);

CREATE TABLE IF NOT EXISTS public.reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES public.listings(id),
  reporter_id UUID NOT NULL REFERENCES public.users(id),
  reason public.report_reason NOT NULL,
  detail TEXT NOT NULL,
  status public.report_status NOT NULL DEFAULT 'OPEN',
  resolved_by UUID NULL REFERENCES public.users(id),
  resolved_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uniq_reports_listing_reporter UNIQUE (listing_id, reporter_id)
);

CREATE TABLE IF NOT EXISTS public.edu_otps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  edu_email TEXT NOT NULL,
  otp_hash TEXT NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  verified_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rate_limits (
  key TEXT PRIMARY KEY,
  count INT NOT NULL DEFAULT 1,
  reset_at TIMESTAMPTZ NOT NULL
);

-- 4. Indexes Bắt buộc (Chương 5.2 & 5.3)
CREATE INDEX IF NOT EXISTS idx_listings_search_trgm
  ON public.listings USING GIN (search_text gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_listings_feed
  ON public.listings (status, hanoi_district, boosted_until DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_messages_conversation_created
  ON public.messages (conversation_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uniq_active_reserved_listing
  ON public.meetup_appointments (listing_id)
  WHERE status = 'CONFIRMED_RESERVED';

-- 5. Phân quyền Schema để kiểm chứng RLS chuẩn xác như Supabase PostgREST
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT USAGE ON SCHEMA auth TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anon, authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;

-- 6. Bật RLS trên 100% Bảng (Deny-All ghi từ Client, chỉ mở SELECT Realtime cho Chat)
ALTER TABLE public.hanoi_landmarks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meetup_appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.edu_otps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "realtime_select_conversations" ON public.conversations;
CREATE POLICY "realtime_select_conversations" ON public.conversations
  FOR SELECT TO authenticated
  USING (auth.uid() = buyer_id OR auth.uid() = seller_id);

DROP POLICY IF EXISTS "realtime_select_messages" ON public.messages;
CREATE POLICY "realtime_select_messages" ON public.messages
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = messages.conversation_id
        AND (c.buyer_id = auth.uid() OR c.seller_id = auth.uid())
    )
  );
