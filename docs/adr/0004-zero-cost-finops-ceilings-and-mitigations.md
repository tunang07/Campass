# ADR-0004: Zero-Cost FinOps Reality Check (`100` vs `1,000` vs `5,000` MAU) & Concrete Mitigations

- **Status:** Accepted
- **Date:** 2026-12-12
- **Context:** Free-tier platforms advertise generous ceilings, but unmitigated marketplace traffic breaks `$0/month` much earlier than naive estimates suggest.

## Honest Capacity & Breaking-Point Matrix

| Infrastructure Pillar | Free Tier Hard Limit | Unmitigated Breaking Point | Implemented v4.1 Mitigation | Realistic Safe `$0/mo` Ceiling |
| :--- | :--- | :--- | :--- | :--- |
| **Brevo REST API** | `300 emails/day` | ~400–600 MAU or 1 viral seeding day (`WISHLIST_MATCH` starves OTPs) | 1) `ENABLE_WISHLIST_EMAILS=false` by default.<br/>2) Atomic PostgreSQL single-row daily counter (`180/240/300`) preserving `60` daily slots exclusively for `.edu.vn` OTP.<br/>3) 30-min debounced `NEW_CHAT_INQUIRY` alerts.<br/>4) Automatic **Resend** failover (`+100/day`) at `>250` or HTTP `429`. | ~800–1,200 MAU (`~250` new OTPs + chat alerts/day) |
| **ImageKit CDN** | `3 GB` origin / `20 GB` bandwidth/mo | ~1,200 MAU viewing 200KB full images on feeds | Client WebP `<= 200KB` + **Edge Thumbnail Transform `?tr=w-400,q-70,f-webp` (~25–35KB)** on `ListingCard` & grids (**5–6x bandwidth cut**) + orphan file auto-deletion. | ~4,000–5,000 MAU |
| **Supabase Postgres & Realtime** | `500 MB` DB / `5 GB` egress / `200` concurrent WS / 7-day auto-pause | Auto-pause after 7 idle days; >200 simultaneous open chat tabs | 1) `/api/health?deep=1` executes real `SELECT 1` every 3 days via GitHub Actions.<br/>2) `pg_cron` 02:00 VN prunes `edu_otps`, `rate_limits`, and `cron.job_run_details > 7d`.<br/>3) Realtime subscription mounted strictly on `/messages` only. | ~1,500–2,500 MAU (Upgrade to Supabase Pro `$25/mo` when concurrent chatters approach 150+) |
| **Vercel Hobby + `next/og`** | `100 GB` bandwidth / Function CPU limits | Viral Facebook crawler storms regenerating 1200x630 PNGs | Explicit `Cache-Control: public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800` on all 3 OG routes (`/items`, `/bundles`, `/u`) cached at Vercel + Cloudflare Edge. | ~5,000+ MAU |
| **Cloudflare + Domain** | Free DNS, WAF, Email Routing, Turnstile | `*.dpdns.org` triggers phishing distrust & school spam filters | App is 100% domain-agnostic via `NEXT_PUBLIC_APP_URL`; recommended cutover to **`.id.vn` (`0 VNĐ / 2 years` via VNNIC)** before public launch + Turnstile instead of aggressive Campus NAT IP bans (`60 OTP/hr/IP`). | Unlimited DNS / Edge |

## Upgrade Trigger
Once CamPass sustains `> 1,000` active monthly students and crosses 80% of Brevo/Supabase/ImageKit ceilings, operational cost transitions transparently to `~500k–700k VNĐ/month`, funded via non-commission local sponsorships (campus clubs, student moving services, language centers) rather than breaking our 0% commission community legal positioning.
