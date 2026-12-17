-- =============================================================================
-- CamPass v6.0 — Migration 0020: Dynamic Multi-City Geography (Ha Noi + HCMC + Da Nang)
-- & PDPL 2025 Consent Versioning / Privacy Readiness
-- =============================================================================

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS consent_version VARCHAR(24) NOT NULL DEFAULT '2026.1',
  ADD COLUMN IF NOT EXISTS privacy_accepted_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS public.cities (
  slug VARCHAR(32) PRIMARY KEY,
  name TEXT NOT NULL,
  country_code CHAR(2) NOT NULL DEFAULT 'VN',
  center_lat DOUBLE PRECISION NOT NULL,
  center_lng DOUBLE PRECISION NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT false,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.city_districts (
  code VARCHAR(48) PRIMARY KEY,
  city_slug VARCHAR(32) NOT NULL REFERENCES public.cities(slug) ON DELETE CASCADE,
  name TEXT NOT NULL,
  is_campus_hub BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_city_districts_city_active
  ON public.city_districts (city_slug, is_active, sort_order ASC);

CREATE TABLE IF NOT EXISTS public.city_safe_spots (
  slug VARCHAR(80) PRIMARY KEY,
  city_slug VARCHAR(32) NOT NULL REFERENCES public.cities(slug) ON DELETE CASCADE,
  district_code VARCHAR(48) NOT NULL REFERENCES public.city_districts(code) ON DELETE CASCADE,
  name TEXT NOT NULL,
  short_name TEXT NOT NULL,
  spot_type VARCHAR(32) NOT NULL DEFAULT 'UNIVERSITY',
  transit_line VARCHAR(32) NOT NULL DEFAULT 'NONE',
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  safe_spot_hint TEXT NOT NULL,
  is_minor_safe_spot BOOLEAN NOT NULL DEFAULT true,
  is_active BOOLEAN NOT NULL DEFAULT true
);

CREATE INDEX IF NOT EXISTS idx_city_safe_spots_city_district
  ON public.city_safe_spots (city_slug, district_code, is_active);

-- 1. Seed 3 thành phố trọng điểm sinh viên Việt Nam (Hà Nội mở chính thức; TP.HCM & Đà Nẵng sẵn sàng bật 1 công tắc)
INSERT INTO public.cities (slug, name, country_code, center_lat, center_lng, is_active, sort_order)
VALUES
  ('ha-noi', 'Hà Nội', 'VN', 21.0285, 105.8542, true, 1),
  ('tp-hcm', 'TP. Hồ Chí Minh', 'VN', 10.7769, 106.7009, false, 2),
  ('da-nang', 'Đà Nẵng', 'VN', 16.0544, 108.2022, false, 3)
ON CONFLICT (slug) DO NOTHING;

-- 2. Seed Quận/Huyện Hà Nội + Cụm trường trọng điểm TP.HCM & Đà Nẵng
INSERT INTO public.city_districts (code, city_slug, name, is_campus_hub, is_active, sort_order)
VALUES
  ('HN_HAI_BA_TRUNG', 'ha-noi', 'Hai Bà Trưng (Bách - Kinh - Xây)', true, true, 1),
  ('HN_CAU_GIAY', 'ha-noi', 'Cầu Giấy (ĐHQGHN - Sư Phạm - TMU)', true, true, 2),
  ('HN_DONG_DA', 'ha-noi', 'Đống Đa (Chùa Láng - Thủy Lợi - Công Đoàn)', true, true, 3),
  ('HN_THANH_XUAN', 'ha-noi', 'Thanh Xuân (Nhân Văn - Tự Nhiên - HANU)', true, true, 4),
  ('HN_HA_DONG', 'ha-noi', 'Hà Đông (PTIT - Kiến Trúc - KMA)', true, true, 5),
  ('HN_THACH_THAT', 'ha-noi', 'Hòa Lạc – Thạch Thất (FPT - ĐHQG)', true, true, 6),
  ('HN_BAC_TU_LIEM', 'ha-noi', 'Bắc Từ Liêm (Mỏ Địa Chất - Tài Chính)', true, true, 7),
  ('HN_NAM_TU_LIEM', 'ha-noi', 'Nam Từ Liêm', false, true, 8),
  ('HN_GIA_LAM', 'ha-noi', 'Gia Lâm (Học viện Nông nghiệp)', true, true, 9),
  ('HN_BA_DINH', 'ha-noi', 'Ba Đình', false, true, 10),
  ('HN_HOAN_KIEM', 'ha-noi', 'Hoàn Kiếm', false, true, 11),
  ('HN_HOANG_MAI', 'ha-noi', 'Hoàng Mai', false, true, 12),
  ('HN_TAY_HO', 'ha-noi', 'Tây Hồ', false, true, 13),
  ('HN_LONG_BIEN', 'ha-noi', 'Long Biên', false, true, 14),
  ('HN_DONG_ANH', 'ha-noi', 'Đông Anh', false, true, 15),
  ('HN_THANH_TRI', 'ha-noi', 'Thanh Trì', false, true, 16),
  ('HN_HOAI_DUC', 'ha-noi', 'Hoài Đức', false, true, 17),
  ('HN_SOC_SON', 'ha-noi', 'Sóc Sơn', false, true, 18),
  ('HN_CHUONG_MY', 'ha-noi', 'Chương Mỹ', false, true, 19),
  ('HN_SON_TAY', 'ha-noi', 'Sơn Tây', false, true, 20),
  -- TP.HCM (Wave 2 Pre-seeded)
  ('HCM_THU_DUC', 'tp-hcm', 'TP. Thủ Đức (Làng ĐH ĐHQG-HCM • Metro Số 1)', true, true, 1),
  ('HCM_QUAN_10', 'tp-hcm', 'Quận 10 (ĐH Bách Khoa • UEH)', true, true, 2),
  ('HCM_BINH_THANH', 'tp-hcm', 'Bình Thạnh (HUTECH • GTVT • Ngoại Thương CS2)', true, true, 3),
  ('HCM_QUAN_7', 'tp-hcm', 'Quận 7 (TDTU • RMIT)', true, true, 4),
  -- Đà Nẵng (Wave 2 Pre-seeded)
  ('DN_LIEN_CHIEU', 'da-nang', 'Liên Chiểu (ĐH Bách Khoa • Sư Phạm ĐN)', true, true, 1),
  ('DN_HAI_CHAU', 'da-nang', 'Hải Châu (ĐH Đà Nẵng • Duy Tân)', true, true, 2),
  ('DN_NGU_HANH_SON', 'da-nang', 'Ngũ Hành Sơn (ĐH Kinh Tế • FPT Đà Nẵng)', true, true, 3)
ON CONFLICT (code) DO NOTHING;

-- 3. Seed Điểm hẹn an toàn mẫu cho Làng ĐH Thủ Đức (Metro Số 1) & Đà Nẵng + đồng bộ mốc Hà Nội
INSERT INTO public.city_safe_spots (
  slug, city_slug, district_code, name, short_name, spot_type, transit_line, lat, lng, safe_spot_hint, is_minor_safe_spot, is_active
)
VALUES
  (
    'hcm-nha-van-hoa-sinh-vien-dhqg',
    'tp-hcm',
    'HCM_THU_DUC',
    'Nhà Văn hóa Sinh viên ĐHQG-HCM (Làng ĐH Thủ Đức)',
    'NVH Sinh viên ĐHQG',
    'UNIVERSITY',
    'METRO_1_BEN_THANH_SUOI_TIEN',
    10.8752,
    106.8007,
    'Sảnh chính Nhà Văn hóa Sinh viên có bảo vệ & camera 24/7',
    true,
    true
  ),
  (
    'hcm-cong-ly-thuong-kiet-hcmut',
    'tp-hcm',
    'HCM_QUAN_10',
    'Cổng 1 ĐH Bách Khoa TP.HCM (268 Lý Thường Kiệt)',
    'Bách Khoa Q.10',
    'UNIVERSITY',
    'NONE',
    10.7721,
    106.6579,
    'Chốt bảo vệ cổng chính 268 Lý Thường Kiệt',
    true,
    true
  ),
  (
    'dn-cong-chinh-bach-khoa-dut',
    'da-nang',
    'DN_LIEN_CHIEU',
    'Cổng chính ĐH Bách Khoa Đà Nẵng (54 Nguyễn Lương Bằng)',
    'Bách Khoa ĐN',
    'UNIVERSITY',
    'NONE',
    16.0738,
    108.1499,
    'Sảnh bảo vệ cổng Nguyễn Lương Bằng',
    true,
    true
  ),
  (
    'dh-bach-khoa-hust',
    'ha-noi',
    'HN_HAI_BA_TRUNG',
    'ĐH Bách khoa Hà Nội (HUST)',
    'Bách khoa HUST',
    'UNIVERSITY',
    'NONE',
    21.0045,
    105.8431,
    'Cổng Parabol Giải Phóng hoặc sảnh Thư viện Tạ Quang Bửu (có bảo vệ 24/7)',
    true,
    true
  ),
  (
    'dhqghn-xuan-thuy-vnu',
    'ha-noi',
    'HN_CAU_GIAY',
    'ĐHQG Hà Nội — Cụm Xuân Thủy (VNU)',
    'ĐHQG Xuân Thủy',
    'UNIVERSITY',
    'METRO_3_NHON_HANOI_STATION',
    21.0368,
    105.7826,
    'Cổng chính 144 Xuân Thủy cạnh nhà ga Metro ĐHQG',
    true,
    true
  ),
  (
    'dh-fpt-hoa-lac',
    'ha-noi',
    'HN_THACH_THAT',
    'ĐH FPT Hòa Lạc',
    'FPT Hòa Lạc',
    'UNIVERSITY',
    'NONE',
    21.0124,
    105.5253,
    'Sảnh tòa Alpha / Chốt bảo vệ cổng chính Khu CNC Hòa Lạc',
    true,
    true
  )
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.city_safe_spots (
  slug, city_slug, district_code, name, short_name, spot_type, transit_line, lat, lng, safe_spot_hint, is_minor_safe_spot, is_active
)
SELECT
  hl.slug,
  'ha-noi',
  'HN_' || hl.district::text,
  hl.name,
  hl.short_name,
  hl.landmark_type::text,
  COALESCE(hl.metro_line::text, 'NONE'),
  hl.lat,
  hl.lng,
  hl.safe_spot_hint,
  hl.is_minor_safe_spot,
  true
FROM public.hanoi_landmarks hl
WHERE EXISTS (
  SELECT 1 FROM public.city_districts cd WHERE cd.code = ('HN_' || hl.district::text)
)
ON CONFLICT (slug) DO NOTHING;

-- 4. Khóa cứng Zero-Trust RLS + Least-Privilege campass_runtime Policy cho cả 3 bảng mới
ALTER TABLE public.cities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.city_districts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.city_safe_spots ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.cities, public.city_districts, public.city_safe_spots FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  v_tbl TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campass_runtime') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.cities, public.city_districts, public.city_safe_spots TO campass_runtime';
    FOREACH v_tbl IN ARRAY ARRAY['cities', 'city_districts', 'city_safe_spots']
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS "campass_runtime_rw_policy" ON public.%I', v_tbl);
      EXECUTE format(
        'CREATE POLICY "campass_runtime_rw_policy" ON public.%I FOR ALL TO campass_runtime USING (true) WITH CHECK (true)',
        v_tbl
      );
    END LOOP;
  END IF;
END $$;
