# CamPass Production Deployment Checklist

Tài liệu nghiệm thu và vận hành triển khai Production cho **CamPass Hà Nội** trên kiến trúc Managed Cloud (**Vercel + Supabase PostgreSQL 16 + Cloudflare R2/Turnstile/WAF + Resend/Brevo + Sentry**).

---

## 1. Cấu Hình Biến Môi Trường Bắt Buộc (Fail-Fast Gate)

Ứng dụng kiểm tra nghiêm ngặt toàn bộ biến môi trường ngay lúc khởi động (`src/lib/env.ts`). Trên môi trường Production (`NODE_ENV=production`), hệ thống **từ chối khởi động** nếu thiếu hoặc cấu hình sai bất kỳ khóa nào sau đây:

| Nhóm | Biến môi trường | Yêu cầu Production |
| --- | --- | --- |
| **Tên miền & Mật mã** | `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SUPPORT_EMAIL` | HTTPS công khai chính thức (không dùng `localhost`) |
| | `ENCRYPTION_KEY_V1_HEX`, `HMAC_SECRET_HEX` | Chuỗi hex 64 ký tự (`openssl rand -hex 32`), không dùng khóa mẫu |
| **Database & Auth** | `DATABASE_URL` | Supabase Transaction Pooler (`:6543`, `?pgbouncer=true`) — cấm `pglite://` |
| | `DIRECT_URL` | Kết nối trực tiếp PostgreSQL (`:5432`) dùng riêng cho `drizzle-kit migrate` |
| | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Dự án Supabase Production (`ap-southeast-1`) |
| **Media Storage** | `MEDIA_STORAGE_PROVIDER` | `cf_r2` (khuyến nghị) hoặc `imagekit` |
| | `R2_S3_ENDPOINT`, `R2_S3_BUCKET`, `R2_S3_ACCESS_KEY_ID`, `R2_S3_SECRET_ACCESS_KEY`, `NEXT_PUBLIC_R2_MEDIA_CDN_URL` | Bắt buộc khi `MEDIA_STORAGE_PROVIDER=cf_r2` |
| **Email giao dịch** | `EMAIL_MODE` | `resend_live` hoặc `brevo_live` (cấm `console` trên Production) |
| | `RESEND_API_KEY` / `BREVO_API_KEY`, `BREVO_SENDER_EMAIL` | Đã xác thực SPF, DKIM và DMARC trên DNS |
| **Chống Bot & Vận hành** | `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Khóa thật từ Cloudflare Turnstile (không dùng khóa test `1x0000...`) |
| | `HEALTHCHECK_SECRET`, `CRON_SECRET` | Chuỗi bí mật ngẫu nhiên `>= 16` ký tự |
| | `ALLOW_LOCAL_DEMO_AUTH` | **Bắt buộc `false`** (tài khoản demo bị khóa cứng ở cả runtime lẫn seed) |
| **Quan sát & Tùy chọn** | `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN` | Đã kích hoạt PII scrubber trong `src/lib/sentry.ts` |
| | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `NEXT_PUBLIC_TELEGRAM_BOT_USERNAME` | Tùy chọn — bật thông báo Telegram tức thì |
| | `GEMINI_API_KEY` | Tùy chọn — bật tính năng gợi ý tin đăng từ ảnh |

---

## 2. Cơ Sở Dữ Liệu & Migrations (`0001..0021`)

1. Khởi tạo Supabase PostgreSQL 16 (Singapore `ap-southeast-1`) và xác nhận extension `pg_trgm`, `unaccent`, `pgcrypto` đã bật.
2. Chạy migration bằng kết nối trực tiếp (`DIRECT_URL`):
   ```bash
   pnpm db:migrate:supabase
   ```
3. Xác nhận toàn bộ 21 migration (`0001` → `0021_commercial_overhaul_integrity.sql`) đã áp dụng đầy đủ 30 bảng, trigger bất biến sổ cái (`camcoin_ledger`, `user_trust_events`, `phone_reveal_audit_logs`), cột snapshot lịch sử giao dịch và chỉ mục GIN `listings.search_tsv`.
4. Kiểm chứng ranh giới RLS PostgREST trên môi trường thật:
   ```bash
   pnpm verify:pentest
   ```
   - Yêu cầu: mọi truy cập trực tiếp bằng `NEXT_PUBLIC_SUPABASE_ANON_KEY` tới bảng, views và hàm SQL đều bị từ chối (`401`/`403`).
5. **Không chạy** `pnpm db:seed` trên Production (dữ liệu danh mục & điểm hẹn Hà Nội cần nạp sạch không kèm tài khoản demo; cơ chế guard sẽ chặn seed demo trên DB remote/prod).

---

## 3. Lập Lịch Cron & Webhook

Cấu hình lịch gọi định kỳ (Vercel Cron hoặc Cloudflare Worker Cron) kèm header `Authorization: Bearer <CRON_SECRET>` hoặc `x-cron-secret: <CRON_SECRET>`:

- **Mỗi 1 phút:** `POST /api/internal/cron/outbox`
  - Gom ảnh mồ côi vào hàng đợi xóa storage và phát batch sự kiện Transactional Outbox (Telegram / Email / đối soát mở khóa đánh giá mù).
- **Mỗi 5 phút:** `POST /api/internal/cron/maintenance?task=expire_appointments`
  - Tự động hết hạn lịch hẹn treo, giải phóng suất giữ đồ tặng `0đ` hết hạn 15 phút và làm mới cache bảng tin.
- **Hằng ngày 02:00 (UTC+7):** `POST /api/internal/cron/maintenance?task=nightly_cleanup`
  - Đóng combo quá hạn chuyển phòng, đóng tin cần tìm hết hạn và dọn dữ liệu rác vòng đời 30 bảng.
- **Webhook Telegram (nếu bật):** Đăng ký `setWebhook` trỏ về `https://<domain>/api/webhooks/telegram` kèm `secret_token=<TELEGRAM_WEBHOOK_SECRET>`.

---

## 4. Nghiệm Thu Sau Khi Triển Khai (Post-Deploy Smoke Checks)

1. **Healthcheck công khai (tối thiểu):**
   ```bash
   curl -i https://<domain>/api/health
   ```
   - Yêu cầu: HTTP `200`, `Cache-Control: no-store`, header `x-request-id`, body chỉ gồm `{ ok, status, timestamp }` (không rò rỉ thông tin cấu hình nội bộ).
2. **Healthcheck quản trị chuyên sâu (DB + Outbox Dead-Letter):**
   ```bash
   curl -i -H "x-health-secret: $HEALTHCHECK_SECRET" "https://<domain>/api/health?deep=1"
   ```
   - Yêu cầu: `database.alive === true`, `outboxDeadLetterCount === 0`, `emailMode !== "console"`.
3. **SEO & Chia sẻ mạng xã hội:**
   - Kiểm tra `/robots.txt` (chặn `/admin`, `/dashboard`, `/messages`, `/login`, `/api/`; cho phép `/safety`).
   - Kiểm tra `/sitemap.xml`, `/manifest.webmanifest` (`/icon.svg` trả `200`).
   - Kiểm tra thẻ OpenGraph bằng công cụ Facebook Sharing Debugger / Zalo preview cho `/items/<slug>` và `/bundles/<slug>`.
4. **Sao lưu & Diễn tập phục hồi (DR):**
   - Lập lịch chạy `pnpm backup:snapshot` hằng đêm sau `nightly_cleanup`.
   - Định kỳ hằng tháng kiểm thử `pnpm verify:dr-drill` để xác nhận RTO/RPO.

---

## 5. Quy Trình Xử Lý Sự Cố & Rollback

1. **Tăng vọt lỗi 5xx / sự cố sau phát hành:** Thực hiện Instant Rollback trên Vercel Dashboard về bản deployment ổn định gần nhất.
2. **Hàng đợi Outbox phát sinh `DEAD_LETTER`:** Kiểm tra log JSON theo `x-request-id` và trạng thái hạn ngạch Resend/Brevo/Telegram; sau khi khắc phục nhà cung cấp, kích hoạt lại `/api/internal/cron/outbox`.
3. **Rò rỉ khóa mã hóa (`ENCRYPTION_KEY_V1_HEX`):** Bổ sung khóa mới vào `ENCRYPTION_KEY_V2_HEX`, triển khai để dữ liệu mới mã hóa bằng `v2` trong khi dữ liệu cũ vẫn giải mã được qua `v1`, sau đó chạy tác vụ re-encrypt rồi thu hồi `v1`.
4. **Tấn công spam / DDoS:** Bật Cloudflare Under Attack Mode và rà soát log `action_gateway.rejected` (mã `RATE_LIMITED`).
