# CamPass v4.1 — Hanoi Hyperlocal Campus Pass & Trust Passport

**CamPass** là nền tảng **Bảng tin Cộng đồng Sinh viên Phi lợi nhuận & Công cụ Thanh lý Combo Chuyển trọ 1-Click** dành cho học sinh THPT (16+), sinh viên Đại học và người đi làm trẻ tại TP. Hà Nội.

> **Chiến lược tăng trưởng "Come for the Tool, Stay for the Network":** Thay vì đối đầu trực diện với Facebook Groups bằng một sàn đồ cũ lạnh thanh khoản, CamPass tập trung vào công cụ đơn người dùng **Combo Chuyển Trọ / Ra Trường (`/bundles/[slug]`)** (gom 3–15 món vào 1 link kèm ảnh thẻ OpenGraph `1200x630` tự động cập nhật số món còn lại & gạch ngang món vừa pass) để sinh viên dán thẳng vào các nhóm ký túc xá/trường học.

---

## Kiến Trúc Hệ Thống & Ngăn Xếp Zero-Cost (5 Dịch Vụ Lõi)

- **Edge, DNS, WAF & Bot Protection:** Cloudflare (DNS, WAF, Email Routing, Cloudflare Turnstile chống bot không chặn nhầm IP Wifi Ký túc xá CGNAT).
- **Web Runtime & Edge CDN:** Next.js 16.5.1 App Router (React 19, TypeScript `strict: true` + `noUncheckedIndexedAccess: true`), Tailwind CSS v4, `shadcn/ui`, Dynamic OG (`next/og`) cache biên `s-maxage=86400`.
- **Database, Auth SSR, Realtime & Jobs:** Supabase PostgreSQL 16 (`ap-southeast-1` Singapore) + Drizzle ORM (`prepare: false` qua Transaction Pooler `:6543`), tìm kiếm tiếng Việt không dấu/sai chính tả `unaccent + pg_trgm + GIN Index`, `pg_cron` tự động hủy hẹn treo và dọn rác hằng đêm.
- **Media CDN:** ImageKit.io — nén WebP `<= 200KB` tại trình duyệt di động, tự chuyển đổi `.HEIC` iPhone ở biên, tự động thu nhỏ ảnh thẻ danh sách `?tr=w-400,q-70,f-webp` (~25–35KB, tiết kiệm 5–6x băng thông) và thu hồi ảnh mồ côi tự động.
- **Email & Observability:** Brevo HTTP REST API (2x Exponential Backoff Retry, bộ đếm hạn ngạch nguyên tử trên PostgreSQL bảo vệ quỹ OTP `.edu.vn`, chuyển mạch tự động sang Resend khi `>250/ngày` hoặc `429`), Sentry v11 (`dataCollection` khóa PII + `beforeSend` scrubber).

---

## Điểm Nhấn Kỹ Thuật & Các Quyết Định Kiến Trúc (ADRs)

Toàn bộ quyết định đánh đổi kỹ thuật, bảo mật và tài chính đều được ghi chép minh bạch tại thư mục [`docs/adr/`](./docs/adr/):

1. [ADR-0001](./docs/adr/0001-rls-deny-all-and-server-actions-boundary.md) — **Dual-Layer Security Boundary**: 100% RLS + `REVOKE ALL` trên PostgREST (bảng, `vw_analytics_*`, hàm `pg_cron`) + khóa cứng `ALLOW_LOCAL_DEMO_AUTH` trên Production/Vercel.
2. [ADR-0002](./docs/adr/0002-dynamic-age-gate-and-zero-id-card-pdpl-2025.md) — **Dynamic Age Gate (`Asia/Ho_Chi_Minh`) & Zero-ID-Card (PDPL 2025)**: Không lưu cờ vị thành niên tĩnh, không thu thập CCCD/Thẻ sinh viên, hỗ trợ tự phục vụ Xóa vĩnh viễn tài khoản.
3. [ADR-0003](./docs/adr/0003-append-only-ledger-and-uuid-ordered-locking.md) — **Immutable Ledger, PIN Brute-Force Lockout & Cold-Start Feature Freeze**: Sổ cái Append-only có Trigger PostgreSQL, khóa dòng theo thứ tự UUID chống Deadlock, khóa PIN 6 số sau 5 lần sai + tắt mặc định UI đặt cọc CamCoin/PIN (`ENABLE_CAMCOIN_ECONOMY=false`) ở giai đoạn Cold-Start để cắt 60% ma sát & triệt tiêu tấn công báo bùng hẹn trả thù.
4. [ADR-0004](./docs/adr/0004-zero-cost-finops-ceilings-and-mitigations.md) — **FinOps Reality Check (`100` vs `1.000` vs `5.000` MAU)**: Tính toán thẳng thắn điểm vỡ của từng gói Free Tier và biện pháp tối ưu (thumbnail `?tr=w-400`, tắt email Wishlist, gộp email chat 30 phút/lần, deep keepalive `SELECT 1`).

---

## Giới Hạn Kỹ Thuật Đã Nhận Diện Trung Thực

- **Môi trường test cục bộ (`PGlite`) vs. Production (`Supabase`):** Toàn bộ bộ unit/integration Vitest chạy trên PGlite (có thật `pg_trgm`, `unaccent`, Triggers, RLS) để đạt tốc độ CI `< 10s`, nhưng **không thay thế** kiểm chứng mạng thật trên Supabase Pooler `:6543` và PostgREST. Vì vậy dự án cung cấp sẵn 3 kịch bản kiểm chứng thực địa cho Staging/Production:
  - `pnpm run verify:pentest` — Bắn HTTP thực tế với `NEXT_PUBLIC_SUPABASE_ANON_KEY` chứng minh PostgREST trả `401/403` trên bảng, Views và RPC.
  - `pnpm run verify:benchmark -- --count=50000` — Nạp 50.000 tin đăng tiếng Việt đo `p50/p95/p99` & `EXPLAIN ANALYZE`.
  - `pnpm run verify:dr-drill` — Diễn tập giải mã GPG AES-256 + `pg_restore` đo chính xác `RTO/RPO`.
- **Giới hạn độ tuổi tự khai báo:** Do tuân thủ chính sách *Zero-ID-Card* (không thu thập CCCD), cổng độ tuổi `16+` dựa trên ngày sinh người dùng khai báo kết hợp bảo vệ khung giờ `07:00–19:00` và địa điểm công cộng có bảo vệ.
- **Trình duyệt nội bộ Facebook/Zalo WebView:** Google chặn OAuth (`403 disallowed_useragent`) bên trong WebView; ứng dụng tích hợp `<InAppWebViewBanner />` phát hiện `FBAN/FBAV/Zalo` để hướng dẫn mở bằng Chrome/Safari 1 chạm và ưu tiên đăng nhập Email dự phòng.

---

## Khởi Chạy Cục Bộ (0 Tài Khoản Ngoài Trong 30 Giây)

```bash
pnpm install
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Chạy đầy đủ cổng kiểm định chất lượng:
```bash
pnpm tsc --noEmit
pnpm lint
pnpm test
pnpm build
```

Chi tiết triển khai Production, đăng ký tên miền `.id.vn` miễn phí 2 năm (VNNIC), cấu hình Cloudflare DNS/WAF/Turnstile và kịch bản gieo hạt 50–120 món đồ thật đầu tiên xem tại [DEPLOYMENT_GUIDE.md](./DEPLOYMENT_GUIDE.md).
