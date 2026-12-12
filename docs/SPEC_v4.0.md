# CamPass v4.0 — Đặc Tả Kỹ Thuật, Pháp Lý & Kiến Trúc Hệ Thống 11 Thành Phần (`CAMPASS-HN-V4`)

> **Định vị nền tảng**: CamPass (*Campus Pass & Trust Passport*) là **bảng tin cộng đồng phi thương mại, phi lợi nhuận** hỗ trợ kết nối và đặt lịch hẹn xem, chia sẻ/pass lại giáo trình, đồ dùng học tập và đồ trọ trực tiếp cho học sinh THPT (từ đủ 16 tuổi trở lên), sinh viên đại học và người đi làm trẻ tại TP. Hà Nội.

---

## 1. Sáu Nguyên Tắc Bất Di Bất Dịch (Non-Negotiable Engineering Laws)

1. **An toàn Pháp lý Tuyệt đối cho Chủ thể Cá nhân tại Việt Nam**:
   - Không thu phí hoa hồng tiền thật (VNĐ), không xuất hóa đơn dịch vụ, không giữ tiền hộ (*Escrow*), không tạo giỏ hàng hay cổng thanh toán trực tuyến.
   - Áp dụng **Zero-ID-Card Policy**: Tuyệt đối không thu thập ảnh chụp CCCD hay Thẻ học sinh/sinh viên (chỉ xác thực sinh viên qua OTP email `.edu.vn`).
   - Chuẩn hóa toàn bộ thuật ngữ giao diện: *"Giá pass tham khảo"*, *"Đặt lịch hẹn xem đồ"*, *"Điểm hẹn công cộng an toàn"*.
2. **Kiến trúc Đủ 11 Thành Phần Chuẩn Công Nghiệp — Ánh xạ Kép (Dual-Mapping) trên 4 Trụ Cột 0 VNĐ**:
   - Tách bạch rõ 11 lớp Adapter trong mã nguồn nhưng vận hành vật lý ở mức 0 VNĐ trên **Vercel + Supabase + ImageKit + Brevo (Plug-in) + Sentry + GitHub Actions** cho giai đoạn `< 1.000 users`.
   - Sẵn sàng nâng cấp từng khối sang dịch vụ chuyên dụng (Upstash Redis, Inngest, Meilisearch, ClickHouse, Cloudflare R2) khi vượt mốc `10.000–50.000+ users` mà không phải viết lại logic nghiệp vụ.
3. **Kỷ luật Ranh giới Bảo mật Drizzle ORM vs. Supabase RLS**:
   - Kết nối Drizzle qua Supabase Transaction Pooler (`port 6543`) bắt buộc bật `{ prepare: false }`.
   - Bật **Row Level Security (RLS)** trên **100% bảng** thuộc schema `public` theo nguyên tắc **Deny-All cho mọi thao tác ghi từ Client** (`anon` / `authenticated`).
   - Mọi thao tác ghi và đọc dữ liệu nhạy cảm đi qua Next.js Server Actions có xác thực phiên, kiểm chứng Zod và kiểm tra quyền sở hữu trong mệnh đề `WHERE`.
   - Chỉ mở quyền `SELECT` qua RLS trên 2 bảng `conversations` và `messages` cho đúng hai bên tham gia để phục vụ Supabase Realtime.
4. **Chống Lỗi Lứa tuổi Tĩnh & Chống Gián đoạn Tên miền**:
   - Không lưu cột tĩnh `is_minor_16_17`; luôn tính tuổi động từ `date_of_birth` theo múi giờ `Asia/Ho_Chi_Minh` (`UTC+7`) tại thời điểm thực thi mỗi Server Action.
   - Toàn bộ luồng gửi email đi qua `EmailProvider` (`EMAIL_MODE=console | brevo_live`) để chạy và kiểm thử 100% ở mức `0 VNĐ` trước khi gắn tên miền `.id.vn` / `.vn`.
5. **Tính Toàn vẹn Dữ liệu Mức Tài chính cho Nền kinh tế Điểm `CamCoin`**:
   - `CamCoin` là điểm uy tín cộng đồng phi tiền tệ (không nạp/rút tiền mặt).
   - Mọi thao tác cộng, trừ, khóa/mở cọc chạy trong `db.transaction()` kèm `SELECT ... FOR UPDATE`, `idempotency_key` duy nhất và sổ cái bất biến `camcoin_ledger_entries` gắn Trigger PostgreSQL cấm `UPDATE` / `DELETE`.
6. **Tiêu chuẩn Mã nguồn Production**:
   - TypeScript `strict: true`, cấm tuyệt đối `any` và `@ts-ignore`.
   - Giao diện Mobile-First tối ưu thao tác 1 tay trên khung nhìn `375px – 430px`.

---

## 2. Ma Trận Tuân Thủ Pháp Luật Việt Nam

| Văn bản Pháp luật | Rủi ro Cần Tránh | Cơ chế Khóa Chặt trong Mã nguồn CamPass |
| :--- | :--- | :--- |
| **Luật TMĐT 2025, NĐ 85/2021, NĐ 98/2020** | Cá nhân vận hành sàn TMĐT có đặt hàng trực tuyến & thu phí hoa hồng VNĐ không phép. | Chỉ hiển thị *"Giá pass tham khảo"* và *"Đặt lịch hẹn xem đồ"*; 0 giỏ hàng, 0 thanh toán, 0 giữ tiền hộ. |
| **Luật Bảo vệ Dữ liệu Cá nhân 2025 & Luật Trẻ em 2016** | Xử lý dữ liệu trẻ em `< 16` tuổi không có sự đồng ý giám hộ; thiếu quyền xóa dữ liệu. | Dynamic Age Gate chặn tuyệt đối `UNDER_16` ở cả UI và Server Action; trang `/privacy` minh bạch hạ tầng lưu trữ quốc tế; nút **Xóa vĩnh viễn tài khoản** ẩn danh PII, xóa SĐT mã hóa, xóa ảnh và thu hồi phiên. |
| **Điều 21 Bộ luật Dân sự 2015** | Người từ đủ 16 đến dưới 18 tuổi tự giao dịch tài sản lớn hoặc tài sản phải đăng ký sở hữu. | Nhóm `MINOR_16_17` tự động bị chặn danh mục `requires_adult_18_plus = true`, chặn tin có `price_vnd > 3.000.000 VNĐ`, ép khung giờ hẹn `07:00 – 19:00` tại điểm hẹn `is_minor_safe_spot = true`. |
| **Chính sách Định danh & Hàng cấm** | Lộ ảnh CCCD/Thẻ SV; đăng bán Vape/Pod, IQOS, pháo, vũ khí, sách scan lậu. | Zero-ID-Card Policy; bộ lọc `src/lib/moderation.ts` (Word-Boundary Regex + Allowlist) và cơ chế tự ẩn bài khi nhận `>= 3` báo cáo từ các tài khoản có tuổi đời `>= 3 ngày`. |

---

## 3. Ánh Xạ Kiến Trúc 11 Thành Phần Chuẩn Công Nghiệp

| # | Thành phần | Triển khai MVP (`< 1.000 Users` — 0 VNĐ) | Lớp Trừu tượng trong Code | Lộ trình Scale-out (`> 10.000 Users`) |
| :- | :--- | :--- | :--- | :--- |
| 1 | **DNS** | Vercel DNS (`*.vercel.app`), sẵn sàng `.id.vn` / `.vn` + SPF/DKIM/DMARC | `NEXT_PUBLIC_APP_URL` & `DEPLOYMENT_GUIDE.md` | Cloudflare DNS + WAF + DDoS Protection |
| 2 | **Load Balancer** | Vercel Edge Network (TLS 1.3, Security Headers, CSP) | `next.config.ts` & `src/middleware.ts` | Vercel Pro Edge / Cloudflare Multi-region LB |
| 3 | **Web App Servers** | Next.js App Router (Node.js Fluid Compute, RSC, Server Actions) | `src/app/**` & `src/actions/**` | Serverless Auto-scale / Containers |
| 4 | **Database** | Supabase PostgreSQL 16 + Drizzle ORM (`prepare: false`) + RLS + Triggers | `src/db/index.ts` & `src/db/schema.ts` | Supabase Pro (Read Replicas + PITR) |
| 5 | **Caching Service** | Next.js Data Cache (`revalidateTag`) + bảng `rate_limits` | `src/lib/cache.ts` & `src/lib/rate-limit.ts` | Upstash Redis (Sliding Window & Session Cache) |
| 6a | **Job Queue** | Lịch trình `pg_cron` trong PostgreSQL | `src/db/migrations/cron.sql` | Inngest / BullMQ |
| 6b | **Job Servers** | PostgreSQL Background Worker Stored Procedures (15m & 02:00) | `src/db/migrations/cron.sql` | Dedicated Worker Pods / Inngest Steps |
| 7 | **Full Text Search** | PostgreSQL `unaccent` + `pg_trgm` + GIN Index (`< 4ms`) | `src/services/search.service.ts` | Meilisearch / Typesense |
| 8 | **Services** | Supabase Auth SSR, Realtime Chat, Brevo Plug-in, Moderation, Age Guard, Sentry | `src/services/*` & `src/lib/email/*` | Tách Microservices Chat/Notification |
| 9a | **Data Firehose** | `camcoin_ledger_entries` + Vercel Analytics + Sentry | `src/lib/telemetry.ts` | Kafka / PostHog Event Pipeline |
| 9b | **Copy of Data** | GitHub Actions Chủ nhật `pg_dump --format=custom` mã hóa GPG | `.github/workflows/weekly-backup.yml` | Streaming WAL Backup sang R2/S3 |
| 9c | **Data Warehouse** | PostgreSQL Analytical Views cho `/admin` | `src/db/views/analytics.sql` | ClickHouse Cloud / BigQuery |
| 10 | **Cloud Storage** | ImageKit Origin Storage (nén WebP `<= 200KB`, xóa ảnh mồ côi) | `src/services/imagekit.service.ts` | Cloudflare R2 + ImageKit Proxy |
| 11 | **CDN** | ImageKit Global CDN + Vercel Edge CDN + Dynamic OpenGraph | `NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT` | Cloudflare Enterprise CDN |

---

## 4. Phạm Vi Cơ Sở Dữ Liệu 15 Bảng Chuẩn 3NF

### Nhóm A — Bảng Lõi MVP (Phase 2: 9 bảng nghiệp vụ + bảng hạ tầng `rate_limits`)
1. `users`: Hồ sơ người dùng, `date_of_birth` (tính tuổi động), `phone_encrypted` (`AES-256-GCM v1:`), `hanoi_district`, `primary_landmark_id`, `trust_score`, `no_show_flags`, `completed_passes_count`, `camcoin_balance`, `camcoin_staked`.
2. `hanoi_landmarks`: Trường ĐH, Trường THPT, Ga Metro Tuyến 2A & Tuyến 3, Tòa nhà văn phòng và Điểm hẹn công cộng an toàn kèm `lat`, `lng`, `is_minor_safe_spot`.
3. `categories`: Danh mục đồ cũ & giáo trình, cờ `is_academic` và `requires_adult_18_plus`.
4. `listings`: Tin đăng đồ cũ/tặng 0đ, `search_text` không dấu có GIN Trigram Index, `academic_meta` (Mã môn, Trường, Kỳ thi), `images` JSONB kèm `fileId`, `boosted_until`.
5. `conversations`: Phòng chat 1-1 gắn theo `(listing_id, buyer_id)`.
6. `messages`: Tin nhắn chat Realtime (`TEXT`, `PRICE_OFFER`, `MEETUP_PROPOSAL`, `SYSTEM`).
7. `meetup_appointments`: Lịch hẹn gặp trực tiếp theo State Machine 8 trạng thái, Partial Unique Index `uniq_active_reserved_listing` khi `status = 'CONFIRMED_RESERVED'`, hỗ trợ cọc `CamCoin` và mã PIN 6 số mã hóa.
8. `reports`: Báo cáo vi phạm gắn `UNIQUE(listing_id, reporter_id)` chống spam report.
9. `edu_otps`: Mã xác thực OTP băm SHA-256 cho email học thuật `.edu.vn`.
10. `rate_limits`: Bộ đếm giới hạn tốc độ theo khóa thời gian trong PostgreSQL.

### Nhóm B — Bảng Mở Rộng Bản Địa Hóa Hà Nội & Nền Kinh Tế Điểm (Phase 7 & Phase 8: 5 bảng mở rộng → Tổng cộng 15 bảng)
11. `listing_bundles`: Combo Chuyển Trọ / Ra Trường 1-Click (`/bundles/[slug]`) kèm `move_out_deadline`.
12. `reviews`: Đánh giá uy tín 2 chiều sau lịch hẹn đã gặp thực tế (`COMPLETED_PASSED` / `MET_NO_DEAL`).
13. `favorites`: Danh sách tin đăng đã lưu của người dùng.
14. `listing_wishlists`: Đăng ký săn giáo trình/đồ cần tìm để nhận thông báo tự động.
15. `camcoin_ledger_entries`: Sổ cái điểm `CamCoin` bất biến (Append-Only, khóa bằng Trigger `prevent_camcoin_ledger_mutation`).

---

## 5. Chính Sách Chờ Tên Miền (Domain & Email Plug-in Mode)

- Ở giai đoạn khởi tạo `0 VNĐ` chưa mua tên miền riêng, hệ thống mặc định vận hành với:
  - `EMAIL_MODE=console`
  - `ENABLE_EDU_OTP_UI=false` (hoặc chế độ xem trước OTP trên môi trường dev/staging)
- Tuyệt đối không dùng địa chỉ `@gmail.com` gửi qua Brevo để tránh lỗi DMARC bị máy chủ `.edu.vn` từ chối.
- Khi chủ dự án gắn tên miền chính chủ (ví dụ `campass.id.vn` hoặc `campass.vn`) và khai báo 3 bản ghi DNS `SPF`, `DKIM`, `DMARC`, chỉ cần đổi cấu hình môi trường sang `EMAIL_MODE=brevo_live`, `ENABLE_EDU_OTP_UI=true`, `BREVO_SENDER_EMAIL=noreply@campass.id.vn` để kích hoạt gửi email thật trong 15 phút mà không sửa bất kỳ dòng mã nguồn nào.
