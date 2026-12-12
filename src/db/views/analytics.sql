-- =============================================================================
-- CamPass v4.0 — Component [9c] Data Warehouse Analytical Views
-- Thống kê mật độ tin đăng, đồ tặng 0đ và tỷ lệ pass thành công theo Quận & Trường
-- =============================================================================

CREATE OR REPLACE VIEW public.vw_analytics_by_district AS
SELECT
  l.hanoi_district AS district,
  count(l.id)::int AS total_listings,
  count(l.id) FILTER (WHERE l.status = 'ACTIVE')::int AS active_listings,
  count(l.id) FILTER (WHERE l.status = 'RESERVED')::int AS reserved_listings,
  count(l.id) FILTER (WHERE l.status = 'PASSED')::int AS passed_listings,
  count(l.id) FILTER (WHERE l.is_giveaway = true)::int AS giveaway_listings,
  CASE
    WHEN count(l.id) = 0 THEN 0
    ELSE round((count(l.id) FILTER (WHERE l.status = 'PASSED')::numeric / count(l.id)::numeric) * 100, 1)
  END AS pass_rate_percent,
  COALESCE(round(avg(l.price_vnd) FILTER (WHERE l.is_giveaway = false)), 0)::int AS avg_reference_price_vnd
FROM public.listings l
WHERE l.deleted_at IS NULL
GROUP BY l.hanoi_district
ORDER BY total_listings DESC;

CREATE OR REPLACE VIEW public.vw_analytics_by_landmark AS
SELECT
  lm.id AS landmark_id,
  lm.slug AS landmark_slug,
  lm.short_name AS landmark_short_name,
  lm.district AS district,
  lm.landmark_type AS landmark_type,
  count(l.id)::int AS total_listings,
  count(l.id) FILTER (WHERE l.status = 'PASSED')::int AS passed_listings,
  count(DISTINCT a.id)::int AS total_appointments
FROM public.hanoi_landmarks lm
LEFT JOIN public.listings l
  ON l.landmark_id = lm.id AND l.deleted_at IS NULL
LEFT JOIN public.meetup_appointments a
  ON a.meetup_landmark_id = lm.id
GROUP BY lm.id, lm.slug, lm.short_name, lm.district, lm.landmark_type
HAVING count(l.id) > 0 OR count(a.id) > 0
ORDER BY total_listings DESC, total_appointments DESC;
