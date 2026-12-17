# HỒ SƠ GIẢI PHẪU SỰ THẬT KIẾN TRÚC, TOÀN BỘ NGHIỆP VỤ CỐT LÕI & KIỂM ĐỊNH TIÊU CHUẨN WEBSITE — CAMPASS (`v4.1` / `v5.5`)

> **Tài liệu Kiểm toán Kỹ thuật Độc lập (Zero-BS & Mechanism-Level Reverse-Engineering Dossier)**
> - **Dự án:** CamPass — Hanoi Hyperlocal Campus Pass (Nền tảng trao đổi giáo trình, đồ trọ & combo chuyển trọ siêu cục bộ dành cho học sinh, sinh viên và người đi làm trẻ tại Hà Nội)
> - **Phiên bản mã nguồn khảo sát:** `package.json` (`4.1.0`) / Kiến trúc Hạ tầng & Migration Kernel (`CamPass v5.1 – v5.5 Oracle Cloud Always Free + Cloudflare Edition`)
> - **Chế độ kiểm toán:** Strict Read-Only (`0` chỉnh sửa mã nguồn; `100%` nhận định dựa trên thực chứng mã nguồn kèm trích dẫn `filepath:Lstart-Lend`)

---

# TỔNG HỢP ĐIỀU HÀNH: ĐỐI CHIẾU KIẾN TRÚC "AS-BUILT", BẢNG ĐIỂM 9 TIÊU CHUẨN & SƠ ĐỒ HỆ THỐNG THỰC TẾ (CHECKPOINT 6 — PHẦN ĐẦU)

> [!IMPORTANT]
> Toàn bộ nhận định, phân loại hạ tầng và điểm kiểm định dưới đây được tổng hợp trực tiếp từ kết quả giải phẫu 100% mã nguồn thực tế (`333` tệp `src/`, `45` tệp `tests/`, `13` tệp SQL migrations, bộ cấu hình IaC Terraform `infra/oci-terraform/`, Docker/Caddy `deploy/oracle/` và `scripts/`). Xem phân tích cơ chế cấp độ dòng lệnh tại **Chương 1 → Chương 6** và mô phỏng chịu tải / danh mục rủi ro thương mại hóa `P0`–`P3` tại **Chương 7**.

## 0.1. Bảng Đối Chiếu Tổng Thể Hạ Tầng 1-1 (`User's browser` + Khối `(1)` → `(11)`)

| Khối trên sơ đồ chuẩn | Trạng thái thực tế trong dự án | Hạ tầng / Công cụ đã chọn | Tóm tắt cơ chế xử lý lõi | Đánh giá độ hợp lý (Tối ưu chi phí vs Rủi ro nghẽn) | File chứng cứ chính |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`User's browser`** | **Hoạt động đầy đủ (SSR + RSC Streaming + Client Leaf Islands)** | React `19.3`, Next.js `16.5` App Router, Tailwind CSS v4, Radix UI, `nuqs`, `@tanstack/react-virtual`, Canvas WebP | 30/30 `page.tsx` là Server Component; `116` nút lá `"use client"` tương tác qua 53 Server Actions (có khóa `Idempotency-Key` + `useTransition`) & 13 API Routes; Chat dùng Adaptive HTTP Delta Polling (`3.5s` / `12s`, tắt khi ẩn tab); nén ảnh WebP `<= 450 KB` ngay trên trình duyệt trước khi tải lên. | **Rất hợp lý ở quy mô hiện tại:** HTML SSR nhanh, JS tải xuống gọn, không tốn kết nối WebSocket treo thường trực. Điểm nghẽn: Polling chat `3.5s` sẽ tốn truy vấn DB khi hàng nghìn người mở khung chat cùng lúc; đếm ngược dùng `Date.now()` máy khách chưa bù lệch đồng hồ server. | `src/app/layout.tsx:L1-L115`, `src/components/messaging/ChatRoomClient.tsx:L98-L176`, `src/lib/media/client-webp-compressor.ts:L1-L154` |
| **`(1) DNS`** | `[CẤU HÌNH NGOÀI CODE / EDGE CLOUD]` | **Cloudflare DNS** (Quản lý bản ghi `A`/`CNAME` đám mây cam + `SPF`/`DKIM`/`DMARC` cho tên miền gửi thư) | Trong code khóa cứng Canonical Origin qua `resolveCanonicalAppOrigin()` (`NEXT_PUBLIC_APP_URL`), chặn tuyệt đối Open Redirect / Host Header Injection qua `sanitizeNextRedirectPath()`, gắn `List-Unsubscribe` RFC 8058 và selector DKIM `campass2026` trong Terraform OCI Email. | **Chuẩn mực & \$0 chi phí:** Tận dụng Anycast DNS toàn cầu của Cloudflare, tách sạch cấu hình bản ghi mạng ra khỏi ứng dụng trong khi vẫn khóa chặt Host/Origin ở tầng code. | `src/lib/domain.ts:L39-L118`, `src/lib/security/redirect.ts:L12-L44`, `infra/oci-terraform/storage_email_security.tf:L95-L119` |
| **`(11) CDN`** | `[CẤU HÌNH NGOÀI CODE / EDGE CLOUD]` | **Cloudflare Edge CDN** (cho `/_next/static/*` và subdomain ảnh `media.*` trỏ vào OCI Object Storage) | Ảnh WebP lưu theo khóa bất biến `listings/{yyyy}/{mm}/{uuid}-dv.webp` gắn `Cache-Control: public, max-age=31536000, immutable`; ngược lại toàn bộ route chứa cookie phiên, `/api/*`, `/dashboard/*`, `/admin/*` bị ép `private, no-store` và tách `Vary` để chống tuyệt đối lỗi Web Cache Deception (lộ dữ liệu người A sang người B). | **Tối ưu băng thông xuất sắc:** Gánh gần như 100% lưu lượng đọc ảnh sản phẩm mà không chạm vào VM ARM hay hạn mức băng thông ra của OCI. | `next.config.ts:L63-L135`, `src/proxy.ts:L148-L212`, `src/modules/media/storage.ts:L242-L272` |
| **`(2) Load Balancer`** | `[CÓ HẠ TẦNG ĐỘC LẬP]` | **Kiến trúc 3 tầng:** Cloudflare Proxy Edge → **OCI Network Load Balancer** (`L4` Preserve Source IP) → Container độc lập **`campass-caddy`** (`caddy:2-alpine`) | Khóa tường lửa VCN + UFW chỉ nhận TCP `80/443` từ 15 dải IP Cloudflare + **mTLS Authenticated Origin Pulls** (`require_and_verify` chứng chỉ Cloudflare CA); Caddy giới hạn `request_body max_size 2MB`, gắn HSTS/Security Headers, chuyển tiếp về `web:3000`; `extractClientIp()` chỉ tin `cf-connecting-ip` khi đi qua proxy tin cậy. | **Bảo mật Zero-Trust cấp Production với \$0 chi phí:** Chặn đứng mọi nỗ lực quét IP trực tiếp vào máy chủ gốc hoặc giả mạo `X-Forwarded-For` để vượt Rate Limit. Hiện mới trỏ vào 1 upstream `web:3000` duy nhất. | `deploy/oracle/Caddyfile:L1-L118`, `infra/oci-terraform/network.tf:L65-L185`, `src/lib/client-ip.ts:L24-L98` |
| **`(3) Web app servers`** | `[CÓ HẠ TẦNG ĐỘC LẬP]` | Container **`campass-web`** (Next.js `16.5.1` `standalone` trên Node `22-alpine`, user `nextjs:1001`, giới hạn `4G` RAM, `--max-old-space-size=3072`) | Mọi request đi qua `src/proxy.ts` (CSP + Auth + Origin CSRF) và cổng 7 trạm **`ActionGateway`** (Rate Limit → Turnstile → Auth/Age Gate → Zod Schema → Idempotency → Domain Service → Error Masking); xóa trắng biến môi trường Superuser khỏi tiến trình Web; kiểm tra sẵn sàng qua `/api/health?deep=1`. | **Kiến trúc phòng thủ chiều sâu cực kỳ kỷ luật.** Điểm cần lưu ý: Chưa có custom `server.ts` lắng nghe `SIGTERM` để rút cạn kết nối `postgres.js` êm ái khi rolling restart, và đang giữ trạng thái trên RAM nội bộ nên chưa thể nhân ngang `>= 2` container ngay lập tức. | `Dockerfile:L1-L109`, `deploy/oracle/docker-compose.prod.yml:L85-L124`, `src/lib/security/action-gateway.ts:L1-L320` |
| **`(4) Database`** | `[CÓ HẠ TẦNG ĐỘC LẬP]` | Container **`campass-postgres`** (`postgres:16-alpine`, `4G` RAM, `shared_buffers=1GB`, `max_connections=40`, cô lập mạng `internal: true`, Block Volume 100 GB) | Mô hình 3-tier DB Roles (`campass_runtime` `NOSUPERUSER NOBYPASSRLS`, `statement_timeout=15s`); 26 bảng nghiệp vụ bật 100% RLS + 5 Triggers bảo vệ sổ cái bất biến; chống Race Condition bằng thứ tự khóa toàn cục `meetup_appointments -> listings -> offers/claims -> users (UUID sort ASC)` + Partial Unique Indexes; mã hóa `AES-256-GCM` có AAD + xoay khóa cho SĐT/STK. | **Trái tim vững chắc nhất của toàn hệ thống:** Đảm bảo an toàn ACID tuyệt đối cho tiền cọc CamCoin, giữ chỗ Flash-Drop và lịch hẹn bàn giao. Khi mở rộng nhiều Web container sẽ cần chèn `PgBouncer` trước ngưỡng `max_connections=40`. | `deploy/oracle/postgres/postgresql.conf:L1-L68`, `src/db/schema.ts:L1-L1480`, `src/db/migrations/0001_phase1_foundation.sql` – `0013_kernel_hardening_indexes_and_audit.sql` |
| **`(5) Caching service`** | `[GỘP THÔNG MINH (CONSOLIDATED)]` | Gộp 100% vào RAM tiến trình Node.js của `(3)` qua **Next.js 16 `'use cache'` (`128 MB`)** + `React.cache()` + các Bounded `Map` (`0` Redis/Valkey) | Cache danh sách bài đăng/combo/chi tiết theo `cacheLife` (`60s–300s`) và `cacheTag`; xóa tức thì khi có đột biến qua `updateTag()` / `revalidateTag()` tại `src/lib/cache.ts`; các `Map` chống spam/rate-limit đều khóa trần kích thước (`5.000`–`50.000` khóa) chống tràn RAM OOM. | **Tiết kiệm 1–2 GB RAM trên VM miễn phí & độ trễ đọc `~0.1ms`.** Đánh đổi: Nếu chạy `>= 2` container `(3)`, lệnh xóa cache ở container A không xóa RAM ở container B (gây lệch dữ liệu tối đa bằng TTL `60s–300s`); cron SQL ngầm chưa bắn `revalidateTag`. | `next.config.ts:L17-L20`, `src/lib/cache.ts:L1-L98`, `src/lib/dal/cached-storefront.ts:L1-L215` |
| **`(6a) Job Queue`** | `[GỘP THÔNG MINH (CONSOLIDATED)]` | Bảng **Transactional Outbox `public.outbox_events`** ngay trong PostgreSQL `(4)` (`0` Redis/BullMQ/RabbitMQ) | Toàn bộ 23 điểm phát sinh tác vụ ngầm đều gọi `enqueueOutboxEvent(tx, ...)` nằm chung trong `db.transaction` với nghiệp vụ chính; lấy việc bằng `SELECT ... FOR UPDATE SKIP LOCKED`, tự động thu hồi khóa zombie treo `> 5 phút`, retry 5 lần theo dãy `[15, 60, 240, 960, 3840]s` rồi chuyển `DEAD_LETTER`. | **Quyết định kiến trúc xuất sắc:** Loại bỏ 100% lỗi "lưu đơn thành công nhưng rớt mất job gửi thông báo/dọn ảnh" mà không tốn thêm máy chủ Queue riêng. | `src/lib/outbox/index.ts:L1-L245`, `src/db/schema.ts:L1195-L1242` |
| **`(6b) Job servers`** | `[CÓ HẠ TẦNG ĐỘC LẬP]` | Container độc lập **`campass-cron-worker`** (`Dockerfile.cron`, `crond`, `512M` RAM) kết hợp thực thi qua HTTP nội bộ trên `(3)` | `campass-cron-worker` trực tiếp chạy `pg_dump` + mã hóa luồng `CAMPASS_BK_V2` + đẩy lên OCI S3 lúc `02:30` mỗi đêm; đồng thời gọi `POST http://web:3000/api/internal/cron/{outbox,maintenance}` có chữ ký `x-cron-secret` mỗi `1 phút` / `5 phút` để xử lý 7 loại Outbox events và dọn dẹp lịch hẹn/giữ chỗ quá hạn. | **Gọn nhẹ & tận dụng lại toàn bộ Domain Code của Next.js:** Tách riêng tác vụ ngốn CPU/IO nặng nhất (`pg_dump` + mã hóa AES) sang container `cron-worker` để không làm giật Event Loop của Web Server. | `deploy/oracle/Dockerfile.cron:L1-L46`, `deploy/oracle/cron-outbox-and-backup.sh:L1-L152`, `src/modules/outbox/dispatcher.ts:L1-L348` |
| **`(7) Full text search service`** | `[GỘP THÔNG MINH (CONSOLIDATED)]` | Tích hợp trực tiếp trong **PostgreSQL `(4)`**: Cột khử dấu sẵn `listings.search_text` + chỉ mục **`GIN (gin_trgm_ops)`** + Từ điển Tiếng lóng Sinh viên Hà Nội (`300+` mục) | Chuẩn hóa tiếng Việt không dấu ngay lúc ghi; lúc đọc bung từ khóa qua từ điển tiếng lóng/viết tắt trường đại học (`bk` → `bach khoa`, `pass phòng`...) rồi lọc `ILIKE` trên chỉ mục `gin_trgm_ops`, kết hợp khung tọa độ Bounding-Box + công thức Haversine và phân trang **Keyset Cursor ký HMAC** (`0` `OFFSET`). | **Đủ nhanh (`< 15ms` dưới 50.000 bài) và tiết kiệm 2 GB RAM so với chạy Elasticsearch/Meilisearch.** Hạn chế thực tế: Chưa dùng `tsvector`/`ts_rank` hay hàm mờ `similarity()` chống gõ sai chính tả; bảng Combo `listing_bundles` chưa có cột `search_text`. | `src/modules/search/service.ts:L1-L390`, `src/modules/search/hanoi-slang-dictionary.ts:L1-L265`, `src/lib/pagination/cursor.ts:L1-L112` |
| **`(8) Services`** | `[GỘP THÔNG MINH (CONSOLIDATED)]` | **Modular Monolith 17 Domain Modules** (đồ thị DAG một chiều trong `src/modules/*`) + 7 Adapter Tích hợp Ngoài | Khóa cứng bằng ESLint Boundaries & AST Gate (`0` câu lệnh gọi DB trực tiếp từ UI/Routes); tích hợp Turnstile, Email 3 tầng (`OCI SMTP -> Brevo -> Resend` có khóa hạn ngạch ngày nguyên tử), Telegram 1-Tap HMAC, Gemini 2.0 Flash Vision (có Circuit Breaker 3 lỗi/30s tự lui về đăng thủ công), Supabase Auth, OCI S3 SigV4 và bộ sinh mã **VietQR EMVCo CRC-16 offline 100%**. | **Điểm sáng kiến trúc bậc nhất của dự án:** Code sạch và tách biên rõ như Microservices nhưng không chịu chi phí mạng RPC liên dịch vụ; mọi dịch vụ bên ngoài sập đều có đường lui an toàn (`Graceful Degradation`). | `eslint.config.mjs:L18-L171`, `src/modules/ai-copilot/gemini-vision.ts:L1-L215`, `src/lib/vietqr/emvco.ts:L1-L148`, `src/lib/email/index.ts:L1-L710` |
| **`(9a) Data "firehose"`** | `[GỘP THÔNG MINH (CONSOLIDATED)]` | Docker JSON Logs (`20m x 5`) + Kho Metrics RAM (`500` khóa) + **4 Bảng Kiểm toán Bất biến khóa Trigger** trong Postgres + Sentry SDK | Mọi biến động nhạy cảm (tiền CamCoin, xem SĐT, thao tác Admin, sự kiện bảo mật) bị ép ghi vào 4 bảng Append-Only có Trigger PostgreSQL cấm `UPDATE`/`DELETE`; lỗi gửi lên Sentry và log đều đi qua bộ lọc `scrubPiiText()` xóa sạch SĐT/Email/Token; đếm `views_count` có bộ khử trùng F5 30 phút. | **Đáp ứng tốt nhu cầu truy vết gian lận & kiểm toán bảo mật.** Khoảng trống: Chưa gắn `requestId` xuyên suốt bằng `AsyncLocalStorage` vào từng dòng log; metrics trên RAM mất khi khởi động lại container. | `src/lib/telemetry.ts:L1-L152`, `src/lib/sentry.ts:L1-L115`, `src/db/migrations/0013_kernel_hardening_indexes_and_audit.sql:L1-L145` |
| **`(9b) Copy of data`** | `[CÓ HẠ TẦNG ĐỘC LẬP]` | Tuyến sao lưu độc lập trên `campass-cron-worker` + GitHub Actions Chủ nhật → **OCI Object Storage `campass-backups`** (`NoPublicAccess`) & GitHub Artifacts | Mỗi đêm `02:30` chạy `pg_dump -Fc`, nén và mã hóa luồng theo chuẩn tự thiết kế **`CAMPASS_BK_V2`** (`AES-256-GCM` chia khung `64 KiB` gắn AAD `chunkIndex || isFinalChunk` chống cắt cụt/đảo khung) trước khi đẩy lên OCI S3 (giữ 35 ngày, sang `ARCHIVE` sau 30 ngày); có script diễn tập khôi phục tự động `dr-restore-drill.ts`. | **Độ tin cậy & bảo mật bản sao lưu DB đạt chuẩn ngân hàng/doanh nghiệp.** Khoảng trống duy nhất: Mới sao lưu PostgreSQL, chưa có job đồng bộ sao lưu chéo cho kho tệp ảnh gốc `campass-media`. | `scripts/lib/authenticated-backup-stream.mjs:L1-L218`, `deploy/oracle/cron-outbox-and-backup.sh:L74-L148`, `scripts/dr-restore-drill.ts:L1-L196` |
| **`(9c) Data warehouse`** | `[CHƯA CÓ TRONG DỰ ÁN]` | *Chưa tách Data Warehouse hay Read-Replica* (Truy vấn trực tiếp trên PostgreSQL chính `(4)`) | Trang quản trị `/admin` thực thi song song 10 câu lệnh `COUNT(*)` / tổng hợp và đọc 2 Standard SQL Views (`vw_analytics_by_district`, `vw_analytics_by_landmark` — không phải `MATERIALIZED VIEW`) ngay trên cơ sở dữ liệu giao dịch chính. | **Hợp lý khi dưới 50.000 bản ghi để tránh tốn chi phí máy chủ OLAP.** Khi dữ liệu vượt hàng trăm nghìn dòng, 2 View thống kê quét toàn bảng sẽ cạnh tranh I/O với giao dịch mua bán chính nếu không chuyển sang `MATERIALIZED VIEW`. | `src/lib/dal/admin.ts:L185-L319`, `src/db/migrations/0004_phase9_cron_and_views.sql:L45-L118` |
| **`(10) Cloud storage`** | `[CẤU HÌNH NGOÀI CODE / EDGE CLOUD]` | **Oracle Cloud Object Storage** (`campass-media`) qua giao thức S3 ký **AWS SigV4 thuần `node:crypto`** (có Adapter dự phòng ImageKit / Stub) | Giới hạn luồng tải `544 KB`; bộ lọc nhị phân RFC 9649 **`sanitizeWebpRiffBuffer`** kiểm tra Magic Bytes `RIFF....WEBP`, chặn ảnh động/bom giải nén `> 2560x2560` và cắt bỏ **100% chunk EXIF/GPS/XMP**; `sharp` sinh thêm biến thể ảnh thẻ `-dv.card.webp` (`<= 480px`); máy trạng thái `media_uploads` (`STAGED -> ATTACHED -> PENDING_DELETE -> DELETED`) tự dọn sạch ảnh mồ côi bỏ ngang sau `24h`. | **Xử lý an toàn tệp tin và quyền riêng tư GPS xuất sắc.** Chat và Báo cáo vi phạm hiện chỉ gửi văn bản (chưa mở luồng đính kèm ảnh riêng tư cần Presigned URL). | `src/modules/media/webp-riff-sanitizer.ts:L1-L225`, `src/modules/media/webp-thumbnail.ts:L1-L92`, `src/lib/oci/s3-sigv4.ts:L1-L195` |

---

## 0.2. Bảng Điểm Kiểm Định Toàn Diện 9 Bộ Tiêu Chuẩn Website Thương Mại

| Bộ tiêu chuẩn | Mức đánh giá thực chứng | Điểm sáng đã làm tốt trong code | Lỗ hổng / Điểm nghẽn thực tế | Hành động nâng cấp ưu tiên |
| :--- | :--- | :--- | :--- | :--- |
| **1. SEO Kỹ thuật, Ngữ nghĩa & Khả năng Khám phá** | `[ĐẠT CƠ BẢN — CẦN TỐI ƯU]` | 100% trang công khai render HTML SSR đầy đủ nội dung; URL có slug tiếng Việt thân thiện (`/listing/{slug}-{id}`, `/khu-vuc/{slug}`); nhúng JSON-LD `Product` + `Offer` (`VND`) & `ItemList` mã hóa chống XSS; tự sinh ảnh thẻ chia sẻ Zalo/FB bằng Satori (`opengraph-image.tsx`). | Thiếu hoàn toàn `src/app/robots.ts` và `src/app/sitemap.ts`; `0` trang gắn `alternates.canonical` (dễ trùng lặp chỉ mục khi lọc query); thiếu JSON-LD `BreadcrumbList`; trang chi tiết Combo `/bundles/[id]` chưa có `generateMetadata` động. | Bổ sung ngay `robots.ts` (chặn `/admin`, `/dashboard`, `/api`, `/auth`), `sitemap.ts` truy vấn bài đăng `ACTIVE`, gắn `alternates.canonical` và `generateMetadata` cho `/bundles/[id]`. |
| **2. Khả năng Mở rộng Hạ tầng & Mở rộng Tính năng** | `[NGUY CƠ NGHẼN / LỖI KHI MỞ RỘNG]` | Modular Monolith 17 mô-đun tách Adapter cực sạch (thêm khu vực/trường mới chỉ thêm dòng DB `campus_landmarks`; thêm kênh thông báo hay cổng lưu trữ mới chỉ viết thêm 1 Adapter). | **6 nhóm trạng thái lưu trên RAM tiến trình Node.js** (`'use cache'` 128MB, 4 `Map` Rate Limit, `listingViewDedupeMap`, Circuit Breaker Gemini) sẽ lệch ngay khi chạy `>= 2` Web containers; `3 x 15` kết nối pool sẽ vượt trần `max_connections=40`; bảng `messages` & 4 bảng audit chưa có Partitioning/Archiving. | Trước khi nhân ngang `>= 2` container Web: chuyển Cache Handler & Rate Limit sang Redis/Valkey dùng chung, đặt `PgBouncer` trước Postgres và lên lịch phân vùng bảng `messages` theo quý. |
| **3. Hiệu năng Web & Core Web Vitals (CWV)** | `[ĐẠT CƠ BẢN — CẦN TỐI ƯU]` | Chống nhảy giao diện **CLS rất tốt**: khóa cứng `aspect-[4/3]` / `aspect-square`, `9` tệp `loading.tsx` khớp kích thước thẻ thật; nhúng font `Be_Vietnam_Pro` (`subsets: ['vietnamese']`, `display: 'swap'`); tự động phục vụ biến thể ảnh nhẹ `-dv.card.webp` (`<= 480px`) trên lưới danh sách. | `ListingCard.tsx` gắn cứng `loading="lazy"` cho mọi thẻ ảnh kể cả hàng đầu tiên Above-the-Fold làm chậm **LCP**; toàn dự án có `0` lời gọi `next/dynamic` để tách tải lười các khối Client nặng (Modal tạo QR/Poster, AI Snap Drawer, Chat). | Thêm prop `priority?: boolean` cho 4–6 `ListingCard` đầu trang (`fetchPriority="high"` + `loading="eager"`) và bọc `next/dynamic` quanh các Drawer/Modal tương tác nặng. |
| **4. Giao diện Đa thiết bị, UX, WCAG A11y & PWA** | `[ĐẠT CƠ BẢN — CẦN TỐI ƯU]` | Thiết kế Mobile-First chuẩn `390x844` (có bài test Playwright E2E đo `scrollWidth <= innerWidth` chống tràn ngang), vùng chạm `>= 44px`, thanh `BottomNav` né `safe-area-inset-bottom`; phủ đủ 4 trạng thái UI + Optimistic UI có nút Hoàn tác; Radix Focus Trap + `96` thuộc tính `aria-label` tiếng Việt. | **Chưa có cấu hình PWA**: thiếu `manifest.ts` / `manifest.json`, thiếu bộ icon cài đặt màn hình chính (`apple-touch-icon`, `192x192`, `512x512`) và chưa có trang thông báo mất mạng ngoại tuyến. | Tạo `src/app/manifest.ts` cùng bộ biểu tượng ứng dụng chuẩn để sinh viên ghim CamPass ra màn hình chính điện thoại như ứng dụng gốc. |
| **5. Bảo mật Ứng dụng Web Toàn diện (OWASP ASVS L2)** | `[ĐẠT CHUẨN PRODUCTION]` | Trình quét AST tự động khóa 100% 53 Server Actions qua `ActionGateway`, cấm client truyền `userId`; Strict DTO Mapping ngăn chặn hoàn toàn lỗi rò rỉ dữ liệu nhạy cảm qua RSC Payload; `0` `dangerouslySetInnerHTML`; bóc sạch binary RIFF WebP; bật RLS trên 100% bảng + kịch bản PenTest 58 mũi tấn công tự động. | CSP đối với `script-src` đang phải giữ `'unsafe-inline'` cho script bootstrap hydration của Next.js (chưa chuyển sang Dynamic Nonce CSP để tránh làm hỏng bộ đệm trang công khai `'use cache'`). | Giữ nguyên kỷ luật AST Gate hiện tại; về dài hạn có thể áp dụng SRI (`experimental.sri`) cho các gói JS tĩnh của Next.js để siết chặt CSP mà không mất khả năng cache. |
| **6. Độ tin cậy, Chịu lỗi & Phục hồi Thảm họa (RPO/RTO)** | `[ĐẠT CHUẨN PRODUCTION]` | Outbox cô lập hoàn toàn lỗi SMTP/Telegram khỏi luồng mua bán; Gemini lỗi 3 lần tự ngắt mạch `0ms` trong `30s` không làm treo trang đăng bài; sao lưu `pg_dump` hằng đêm + Snapshot Chủ nhật mã hóa `CAMPASS_BK_V2` đa đám mây kèm bài diễn tập tự động `dr-restore-drill.ts` (`RPO <= 24h`, `RTO ~3–5 phút` trên VM sẵn / `~25–35 phút` dựng mới bằng Terraform). | Container `campass-web` chưa bắt tín hiệu `SIGTERM` tường minh để đóng `postgres.js` pool êm ái khi deploy; kho tệp ảnh `campass-media` chưa có job sao lưu sang bucket thứ hai. | Thêm trình lắng nghe `SIGTERM` đóng kết nối êm ái khi thay container và bổ sung job `rclone` đồng bộ định kỳ bucket `campass-media` sang kho dự phòng. |
| **7. Chất lượng Mã nguồn, An toàn Kiểu & Bảo trì** | `[ĐẠT CHUẨN PRODUCTION]` | Bật `strict: true` + `noUncheckedIndexedAccess: true`; đạt kỷ lục **`0` `any`, `0` `@ts-ignore`, `0` `@ts-expect-error`** trên toàn bộ `333` tệp `src/` và `45` tệp `tests/` (khóa cứng bằng AST Gate trên CI); 17 mô-đun DAG `0` phụ thuộc vòng; chuẩn hóa 100% kết quả trả về qua `ActionResult<T>`. | Một số lỗi khớp tham số nghiệp vụ tinh vi giữa các tầng vẫn lọt qua kiểu tĩnh (như quên truyền `aad` khi giải mã SĐT trên trang `/dashboard/profile` hoặc khoảng chết `2h–3h` khi hủy lịch hẹn — xem Mục `7.3`). | Bổ sung Unit/Integration test bao phủ trực tiếp cho các nhánh giải mã có AAD trên trang Hồ sơ và biên thời gian hủy hẹn `[T-3h, T-2h)`. |
| **8. Vận hành, Quan sát, Kiểm thử & CI/CD** | `[ĐẠT CHUẨN PRODUCTION]` | `45` tệp test với `196` kịch bản thực chất 100% chạy trên PostgreSQL nhúng `PGlite` nạp đủ 13 SQL migrations thật để bắn đua luồng đồng thời (`Promise.all`) + Playwright E2E; CI 6 trạm kiểm định; migration khóa `pg_advisory_lock`; tách hẳn **VM 2 (AMD Micro)** độc lập canh gác `/api/health?deep=1` mỗi 2 phút báo động qua Telegram Ops. | Trạm canh gác `ops-monitor.sh` mới kiểm tra sống/chết HTTP & DB, chưa cảnh báo sớm khi `outbox_events` có bản ghi rơi vào `DEAD_LETTER`, khi ổ đĩa Block Volume đầy `> 85%` hoặc khi tỷ lệ lỗi nghiệp vụ tăng đột biến. | Mở rộng `/api/health?deep=1` trả thêm số lượng `outbox_dead_letter_count` & dung lượng đĩa trống để `ops-monitor.sh` bắn cảnh báo Telegram sớm trước khi sự cố lan rộng. |
| **9. Tuân thủ Pháp lý TMĐT & Bảo vệ DLCN (PDPL)** | `[ĐẠT CƠ BẢN — CẦN TỐI ƯU]` | Thiết kế **Privacy-by-Design**: Zero-ID-Card (chỉ xác thực OTP `.edu.vn`), xóa 100% tọa độ GPS EXIF ảnh, mã hóa SĐT/STK `AES-256-GCM`, cổng tuổi động bảo vệ người `16–17` tuổi, quy trình tự xóa/ẩn danh tài khoản xuyên 26 bảng tại `/dashboard/privacy` và bộ 4 trang pháp lý công khai bản chất bảng tin kết nối sinh viên `0` thu phí. | Chưa có nút cho người dùng tự tải về bản trích xuất dữ liệu cá nhân (JSON/CSV) tại `/dashboard/privacy`; chưa lưu cột `consent_version` khi bấm đồng ý điều khoản; Footer chưa điền thông tin pháp nhân chủ quản chính thức & đầu mối liên hệ pháp lý. | Bổ sung Action xuất gói JSON dữ liệu cá nhân, thêm cột `terms_version` khi Onboarding và cập nhật đầy đủ thông tin chủ thể pháp lý vào `StorefrontFooter.tsx` trước ngày mở chạy chính thức. |

---

## 0.3. Sơ Đồ Kiến Trúc Thực Tế Đang Chạy (`Mermaid` As-Built Architecture Diagram)

Sơ đồ dưới đây phản ánh **chính xác 100% cách hệ thống CamPass hiện tại đang nối dây, cô lập mạng và gộp thông minh các thành phần từ `User's browser` và `(1)` đến `(11)`** theo mã nguồn và cấu hình Terraform/Docker thực tế:

```mermaid
flowchart TB
    subgraph ClientLayer["TẦNG THIẾT BỊ NGƯỜI DÙNG"]
        Browser["User's browser\nReact 19 RSC + 116 Client Leaf Islands\nCanvas WebP <= 450KB + Adaptive Chat Polling 3.5s/12s"]
    end

    subgraph EdgeCloud["TẦNG BIÊN ĐÁM MÂY — CLOUDFLARE EDGE"]
        DNS["(1) DNS — Cloudflare Anycast DNS\n[CẤU HÌNH NGOÀI CODE / EDGE CLOUD]\nA/CNAME + SPF / DKIM / DMARC"]
        CDN["(11) CDN — Cloudflare Edge Cache\n[CẤU HÌNH NGOÀI CODE / EDGE CLOUD]\nCache immutable 1 năm cho /_next/static & media.*\nBypass private, no-store cho HTML có phiên / API"]
        Turnstile["Cloudflare Turnstile\nXác thực chống Bot tại cổng ActionGateway"]
    end

    subgraph OCINetwork["MẠNG VCN ORACLE CLOUD (ap-singapore-1 — Zero-Trust Firewall chỉ mở cho 15 CIDR Cloudflare)"]
        NLB["OCI Network Load Balancer (L4)\nPreserve Source IP -> Private Subnet 10.0.2.0/24"]

        subgraph ProdVM["VM 1: OCI ARM Production Host (VM.Standard.A1.Flex — 2-4 OCPU / 12-24 GB RAM)"]
            Caddy["(2) Load Balancer — Container campass-caddy\n[CÓ HẠ TẦNG ĐỘC LẬP]\nmTLS Authenticated Origin Pulls + HSTS + Body <= 2MB"]

            subgraph WebContainer["(3) Web app servers — Container campass-web (Next.js 16.5 Standalone / Node 22 / 4GB RAM)"]
                Gateway["src/proxy.ts + ActionGateway 7 Trạm\nRate Limit -> Turnstile -> Auth/Age -> Zod -> Idempotency"]
                Services["(8) Services — Modular Monolith 17 DAG Modules\n[GỘP THÔNG MINH TRONG TIẾN TRÌNH NODE.JS]\ncatalog, bundles, flash-drops, appointments, messaging, trust..."]
                RAMCache["(5) Caching service — Next.js 'use cache' 128MB + Bounded Maps\n[GỘP THÔNG MINH TRONG RAM NODE.JS]"]
                FirehoseApp["(9a) Data firehose (Tầng App)\n[GỘP THÔNG MINH]\nDocker JSON Logs + RAM Metrics + PII Scrubber"]
            end

            subgraph IsolatedDBNet["Mạng Docker Cô Lập campass_db_internal (internal: true — 0 Internet Egress)"]
                Postgres["(4) Database — Container campass-postgres (PostgreSQL 16 / 4GB RAM / 100GB Block Vol)\n[CÓ HẠ TẦNG ĐỘC LẬP]\n26 Bảng RLS + 3-Tier Roles (campass_runtime NOBYPASSRLS) + AES-256-GCM AAD"]
                OutboxQueue["(6a) Job Queue — Bảng public.outbox_events\n[GỘP THÔNG MINH TRONG POSTGRESQL]\nTransactional Outbox + FOR UPDATE SKIP LOCKED"]
                PgSearch["(7) Full text search — listings.search_text + GIN pg_trgm\n[GỘP THÔNG MINH TRONG POSTGRESQL]\nTừ điển Tiếng lóng SV Hà Nội 300+ từ + Haversine + HMAC Cursor"]
                AuditLedger["(9a) Data firehose (Tầng Kiểm toán)\n4 Bảng Append-Only khóa Trigger cấm UPDATE/DELETE"]
                NoDW["(9c) Data warehouse\n[CHƯA CÓ TRONG DỰ ÁN]\n/admin truy vấn trực tiếp COUNT & 2 SQL Views trên (4)"]
            end

            CronWorker["(6b) Job servers — Container campass-cron-worker (crond)\n[CÓ HẠ TẦNG ĐỘC LẬP]\nKích hoạt Outbox (*/1m) & Bảo trì SQL (*/5m) + Chạy Backup 02:30"]
            BackupPipe["(9b) Copy of data — Tuyến Sao Lưu Mã Hóa\n[CÓ HẠ TẦNG ĐỘC LẬP]\npg_dump -Fc + Mã hóa luồng CAMPASS_BK_V2 (AES-256-GCM 64KiB AAD)"]
        end

        subgraph MonitorVM["VM 2: OCI AMD Micro Watchdog (VM.Standard.E2.1.Micro — Độc lập hoàn toàn với VM 1)"]
            OpsMonitor["Uptime Kuma + ops-monitor.sh\nThăm dò /api/health?deep=1 mỗi 2 phút -> Cảnh báo Telegram Ops"]
        end
    end

    subgraph ExternalCloud["KHO LƯU TRỮ ĐÁM MÂY & ĐỐI TÁC TÍCH HỢP NGOÀI"]
        OCIStorage["(10) Cloud storage — OCI Object Storage (S3 SigV4)\n[CẤU HÌNH NGOÀI CODE / EDGE CLOUD]\nBucket campass-media (WebP đã xóa EXIF/GPS)\nBucket campass-backups (NoPublicAccess + Archive 30d)"]
        ExtAPIs["Dịch vụ Ngoài có Timeout 3.5s & Circuit Breaker:\n- Supabase GoTrue Auth\n- Email Failover (OCI SMTP -> Brevo -> Resend)\n- Telegram Bot 1-Tap HMAC\n- Gemini 2.0 Flash Vision\n- Sentry Error Tracking"]
    end

    Browser -->|"Tra cứu tên miền"| DNS
    Browser -->|"HTTPS (HTML / RSC / Server Actions / Ảnh)"| CDN
    CDN -->|"Phục vụ trực tiếp ảnh WebP immutable"| OCIStorage
    CDN -->|"mTLS Full (Strict)"| NLB
    NLB -->|"TCP 443 Preserve IP"| Caddy
    Caddy -->|"HTTP :3000"| Gateway
    Gateway -->|"Kiểm tra token chống bot"| Turnstile
    Gateway --> Services
    Services <--> RAMCache
    Services --> FirehoseApp
    Services -->|"postgres.js Pool (max 15)"| Postgres
    Postgres --- OutboxQueue
    Postgres --- PgSearch
    Postgres --- AuditLedger
    Postgres -.->|"Truy vấn trực tiếp"| NoDW
    CronWorker -->|"POST x-cron-secret (*/1m, */5m)"| Gateway
    CronWorker --> BackupPipe
    BackupPipe -->|"pg_dump (campass_migrator)"| Postgres
    BackupPipe -->|"PUT S3 SigV4 bản sao lưu mã hóa"| OCIStorage
    Services -->|"Upload WebP sạch EXIF / Xóa ảnh mồ côi"| OCIStorage
    Services -->|"OAuth / SMTP / Telegram / AI / Sentry"| ExtAPIs
    OpsMonitor -->|"Probe mỗi 2 phút"| CDN
```

---

# CHƯƠNG 1: TỔNG QUAN HẠ TẦNG TRIỂN KHAI, BẢN ĐỒ CÂY TRANG GIAO DIỆN (SITEMAP), CÂY THƯ MỤC NGHIỆP VỤ & TOÀN BỘ LƯỢC ĐỒ DATABASE (CHECKPOINT 0)

## 1.1. Tổng quan Ngăn xếp Công nghệ (Tech Stack), Lớp vỏ Hạ tầng & Đường ống CI/CD

### 1.1.1. Ngăn xếp Runtime, Framework & Thư viện Cốt lõi
Đối chiếu trực tiếp `package.json:L1-L80`, `tsconfig.json:L1-L45` và `next.config.ts:L63-L135`:
- **Web Framework & UI Runtime:** Next.js `^16.5.1` (App Router, build bằng `next build --webpack`, bật `cacheComponents: true` cho mô hình `'use cache'` / `cacheTag` / `cacheLife`, `partialPrefetching: true`, `cacheMaxMemorySize: 134217728` = 128 MB RAM, `output: 'standalone'` khi `BUILD_STANDALONE=1`), React `^19.3.1`, TypeScript `^5.9.3` (`strict: true`, `noImplicitAny: true`, `strictNullChecks: true`, `noUncheckedIndexedAccess: true`).
- **Tầng Giao diện & Trạng thái URL:** Tailwind CSS `^4.3.5` (`@tailwindcss/postcss`), Radix UI (`avatar`, `dialog`, `dropdown-menu`, `slot`, `tabs`, `tooltip`), `vaul` (mobile bottom drawer), `embla-carousel-react`, `motion` (Framer Motion v15), `@tanstack/react-virtual` (ảo hóa danh sách tin nhắn chat), `nuqs` (quản lý query params kiểu type-safe), `sonner` (toast), `lucide-react`.
- **Tầng Cơ sở dữ liệu & Xác thực Lai (Hybrid Auth + Self-Hosted DB):**
  - ORM & Driver: `drizzle-orm` (`^0.45.4`), `postgres` (`postgres.js` `^3.4.8`) kết nối tới PostgreSQL 16 tự vận hành; `@electric-sql/pglite` (`^0.6.3`) dùng cho môi trường phát triển cục bộ và kiểm thử tự động trên CI (`DATABASE_URL=pglite://./.local-pgdata`).
  - Định danh & Kênh Realtime phụ trợ: `@supabase/ssr` (`^0.9.0`) và `@supabase/supabase-js` (`^2.99.0`) kết nối tới Supabase GoTrue / Realtime bên ngoài.
- **Xử lý Ảnh, Mã QR, Email & Giám sát:** `sharp` (`^0.35.6`), `qrcode` (`^1.5.4`), `nodemailer` (`^10.6.7`), `zod` (`^3.25.76`), `@sentry/nextjs` (`^11.27.0`).
- **Kiểm soát Kiến trúc Tĩnh (Static Architecture Enforcement):** `eslint-plugin-boundaries` (`eslint.config.mjs:L18-L171`) ép buộc ranh giới Modular Monolith (cấm `src/app/**` và `src/components/**` import trực tiếp `@/db` ở runtime; cấm import xuyên vào file nội bộ của domain module khác mà không đi qua barrel `src/modules/<domain>/index.ts`), kết hợp trình quét AST tùy chỉnh `scripts/verify-security-ast.ts:L1-L570`.

### 1.1.2. Kiến trúc Hạ tầng Vật lý (IaC Terraform + Docker Compose trên Oracle Cloud & Cloudflare)
Khảo sát toàn bộ `infra/oci-terraform/*.tf`, `Dockerfile:L1-L109` và `deploy/oracle/*`:
- **Lớp Biên Đám mây (Cloudflare Edge):** Tên miền chính mặc định trong cấu hình là `campass.doantunanghy.dpdns.org`, CDN ảnh `media.doantunanghy.dpdns.org` và trang trạng thái `status.doantunanghy.dpdns.org` (`.env.example:L6-L30`, `infra/oci-terraform/outputs.tf:L1-L50`). Kết nối từ Cloudflare về máy chủ gốc bắt buộc dùng **Cloudflare Full (Strict) + Authenticated Origin Pulls (mTLS `client_auth { mode require_and_verify }`)** xác thực bằng chứng chỉ `cloudflare-origin-pull-ca.pem` (`deploy/oracle/Caddyfile:L46-L55`).
- **Mạng VCN & Khóa Tường lửa Zero-Trust (`infra/oci-terraform/network.tf:L17-L255`, `deploy/oracle/init-arm-vm.sh:L89-L119`):**
  - VCN `10.0.0.0/16` tại vùng `ap-singapore-1` tách làm **Public Subnet** (`10.0.1.0/24`) và **Private Subnet** (`10.0.2.0/24`, `prohibit_public_ip_on_vnic = true`, đi ra ngoài qua NAT Gateway + OCI Service Gateway nội bộ).
  - Không mở `0.0.0.0/0` trên bất kỳ cổng nào của VM: Cả OCI Security List lẫn UFW trên Ubuntu 24.04 chỉ cho phép TCP `80/443` từ **15 dải CIDR IPv4 chính thức của Cloudflare** và nội mạng VCN `10.0.0.0/16`. Cổng SSH `22` chỉ mở cho `10.0.0.0/16` thông qua **OCI Bastion** (phiên SSH tạm thời tối đa 3 giờ, `infra/oci-terraform/storage_email_security.tf:L121-L128`).
- **Cân bằng tải tầng 4 (`infra/oci-terraform/compute.tf:L401-L477`):** Oracle Network Load Balancer (`campass-prod-nlb`) gắn Reserved Public IPv4 tĩnh, chuyển tiếp TCP `80` và `443` ở chế độ `is_preserve_source = true` về IP riêng của máy chủ ARM trong Private Subnet, kiểm tra sức khỏe qua HTTP `:80/healthz`.
- **Máy chủ Ứng dụng & CSDL (`infra/oci-terraform/compute.tf:L47-L277`, `deploy/oracle/docker-compose.prod.yml:L23-L220`):**
  - Hỗ trợ 2 mô hình trong hạn mức **Oracle Always Free ($0/tháng, tổng <= 4 OCPU / 24 GB RAM / 200 GB Block+Boot Volume)**:
    - *Model A (Mặc định — 1 ARM VM `VM.Standard.A1.Flex` 2 OCPU / 12 GB RAM, 50 GB Boot + 100 GB Block Volume `/mnt/campass-pgdata`):* Chạy chung 4 container thường trực (`caddy`, `web`, `postgres`, `cron-worker`) và 1 container chạy khi deploy (`migrator`).
    - *Model B (`enable_dedicated_db_arm_vm = true` — 2 ARM VMs x 2 OCPU / 12 GB RAM đặt ở `FAULT-DOMAIN-1` và `FAULT-DOMAIN-2`):* Tách rời App VM và Dedicated Private DB VM kết nối qua VCN `10.0.2.x:5432`.
  - Mạng Docker nội bộ chia 2 bridge: `campass_db_internal` (`internal: true` — cô lập hoàn toàn `postgres`, không có đường ra Internet) và `campass_egress` (`caddy`, `web`, `cron-worker`).
- **Máy chủ Giám sát Độc lập (`infra/oci-terraform/compute.tf:L283-L361`, `deploy/oracle/docker-compose.monitor.yml:L16-L95`):** Chạy trên máy ảo x86 tách biệt `VM.Standard.E2.1.Micro` (1/8 OCPU, 1 GB RAM + 2 GB swap, 50 GB Boot Volume), gồm `uptime-kuma`, `caddy-monitor` (mTLS) và `deep-probe` (`ops-monitor.sh` kiểm tra `/api/health?deep=1` mỗi 2 phút, gửi cảnh báo/phục hồi qua Telegram Bot API).
- **Dịch vụ Đám mây OCI Phụ trợ (`infra/oci-terraform/storage_email_security.tf:L18-L170`):**
  - 2 bucket OCI Object Storage: `campass-media` (`ObjectReadWithoutList`) và `campass-backups` (`NoPublicAccess`, tự động chuyển sang tầng `ARCHIVE` sau 30 ngày và `DELETE` sau 180 ngày).
  - OCI Email Delivery (`3.000` email/tháng miễn phí, cấu hình sẵn DKIM selector `campass2026`).
  - OCI Vault & HSM Master Key (AES-256 phần cứng) lưu tệp bí mật `.env.production`, kéo về máy chủ bằng xác thực `instance_principal` không cần lưu API key tĩnh (`deploy/oracle/fetch-vault-secrets.sh:L30-L45`).
  - OCI Monitoring Alarms bắn email qua ONS khi CPU hoặc RAM của ARM VM vượt `85%` liên tục trong 5 phút.

### 1.1.3. Đường ống CI/CD & Hệ thống Script Vận hành / Kiểm định
1. **GitHub Actions Workflows (`.github/workflows/`):**
   - `ci.yml:L14-L131` (**CI Quality Gate**): Chạy trên mọi Push/PR vào `main`, `staging`. Gồm 2 job nối tiếp:
     - `verify`: `pnpm verify:security-ast` → `pnpm typecheck` → `pnpm lint` → `pnpm db:migrate` & `pnpm db:seed` (trên PGlite) → `pnpm test` (Vitest) → `pnpm build`.
     - `e2e-smoke`: Cài Chromium, migrate & seed PGlite, build production với khóa thử nghiệm Cloudflare Turnstile Always-Pass (`1x00000000000000000000AA`), khởi chạy server thật cổng `3100` và chạy Playwright E2E (`tests/e2e/`).
   - `deploy-oracle.yml:L26-L267` (**Production CD Pipeline**):
     - `verify`: Chạy lại AST Security, Typecheck, Lint, Vitest.
     - `build-arm64`: Kiểm tra Fail-Closed buộc `NEXT_PUBLIC_APP_URL` và `NEXT_PUBLIC_SUPABASE_URL` bắt đầu bằng `https://`, biên dịch đa kiến trúc `linux/amd64,linux/arm64` qua QEMU + Buildx và đẩy image lên `ghcr.io` gắn nhãn `sha-<commit>`.
     - `deploy`: Thiết lập đường hầm SSH qua `ProxyCommand` của OCI Bastion → `rsync` thư mục `deploy/oracle/` và `authenticated-backup-stream.mjs` lên `/opt/campass` → chạy migration tách biệt qua container `migrator` (role `campass_migrator`) → khởi động `web`, `caddy`, `cron-worker` (role `campass_runtime`) → thăm dò `http://127.0.0.1:3000/api/health` tối đa 18 lần x 5s → kiểm chứng công khai `/api/health?deep=1` kèm header `x-health-secret`.
   - `weekly-backup.yml:L11-L106` (**Off-site Backup & DB Keepalive**):
     - Mỗi 3 ngày (`0 3 */3 * *`): Gọi `/api/health?deep=1` và fallback `psql SELECT now()` giữ kết nối DB.
     - Chủ nhật hằng tuần 19:00 UTC (`02:00` sáng Thứ Hai giờ VN): Chạy `pg_dump --format=custom --compress=6` → mã hóa luồng `CAMPASS_BK_V2` (AES-256-GCM 64KB chunks) → giải mã kiểm chứng toàn vẹn 100% GCM tags & magic `PGDMP` → tải lên GitHub Actions Artifact lưu trữ 90 ngày.
2. **Danh mục Script Kỹ thuật & Vận hành (`scripts/` & `deploy/oracle/`):**
   - `scripts/verify-security-ast.ts`: Quét AST toàn bộ `src/` kiểm tra 100% hàm trong tệp `'use server'` đi qua Action Gateway, cấm tham số IDOR (`userId`, `sellerId`, `buyerId`...), cấm `any`/`@ts-ignore`, và kiểm tra đối xứng 1-1 không có biến môi trường giả (Placebo Env) giữa `.env.example` và `src/lib/env.ts`.
   - `scripts/verify-supabase-postgrest-pentest.ts`: Kịch bản PenTest bắn 58 HTTP probes (`SELECT`/`INSERT`/View/RPC) vào Supabase PostgREST bằng `anon` key để xác nhận toàn bộ `26 + 1` bảng đều bị chặn `401/403/404`.
   - `scripts/backup-encrypted-snapshot.ts` & `scripts/lib/authenticated-backup-stream.mjs`: Trình sao lưu JSON Gzip 26 bảng theo thứ tự khóa ngoại và bộ mã hóa luồng nhị phân `CAMPASS_BK_V2` (HKDF-SHA256 + AES-256-GCM khung 64 KiB kèm AAD chống cắt cụt/đảo thứ tự chunk).
   - `scripts/dr-restore-drill.ts`: Diễn tập khôi phục thảm họa tự động (giải mã `.dump.cbk2` → `pg_restore` vào DB đích → đối chiếu đủ 26 bảng nghiệp vụ, trạng thái bật RLS, 5 Trigger bất biến và đo thời gian RTO thực tế).
   - `scripts/benchmark-postgres-scale.ts`: Nạp hàng nghìn/chục nghìn tin đăng tiếng Việt giả lập, đo độ trễ tìm kiếm `p50/p95/p99` và xuất `EXPLAIN ANALYZE` trên chỉ mục GIN `pg_trgm`.
   - `deploy/oracle/run-migrations.mjs`: Trình chạy SQL migration độc lập trên production không cần `devDependencies`, dùng khóa `pg_advisory_lock(728194051)` và kiểm tra mã băm SHA-256 chống sửa trộm file migration cũ.
   - `deploy/oracle/oci-s3-upload.mjs`: Trình tải tệp backup lên OCI Object Storage qua giao thức S3 SigV4 thuần Node.js stream (`< 16 MB RAM`, fail-closed).
   - `deploy/oracle/retry-arm-fd-sniper.sh` & `retry-orm-apply.sh`: Công cụ săn tài nguyên ARM Always Free xoay vòng qua 3 Fault Domains trên OCI.

---

## 1.2. Bản đồ Cây Trang Giao diện (Sitemap), Metadata Routes & Tệp tĩnh công khai

Khảo sát toàn bộ cây thư mục `src/app/` và `public/`:

### 1.2.1. Cây Định tuyến Giao diện Người dùng & Quản trị (`30` `page.tsx`, `5` `layout.tsx`, `3` `opengraph-image.tsx`)

| Nhóm Route | Đường dẫn URL thực tế | File thực thi trong `src/app/` | Các tệp Boundary đi kèm (`layout` / `loading` / `error` / `og`) | Vai trò trên Giao diện Website |
| :--- | :--- | :--- | :--- | :--- |
| **Root** | *(Toàn trang)* | `layout.tsx` | `global-error.tsx`, `not-found.tsx`, `icon.svg`, `globals.css` | Khung HTML gốc (`lang="vi"`), nhúng font, Toast, Providers, trang 404 & trang lỗi toàn cục |
| **Storefront (Công khai)** | `/` | `(storefront)/page.tsx` | `(storefront)/layout.tsx`, `(storefront)/loading.tsx`, `(storefront)/error.tsx` | Trang chủ: Chọn cụm trường ĐH, tin nổi bật, vòng xoay Combo chuyển trọ, lọc nhanh |
| **Storefront** | `/search` | `(storefront)/search/page.tsx` | `(storefront)/search/loading.tsx` | Tìm kiếm & Lọc đa chiều (từ khóa tiếng Việt/slang, quận, điểm hẹn, danh mục, giá, bán kính) |
| **Storefront** | `/items/[slug]` | `(storefront)/items/[slug]/page.tsx` | `items/[slug]/loading.tsx`, `items/[slug]/opengraph-image.tsx` | Chi tiết món đồ lẻ: Ảnh, giá, trả giá 1 chạm `-5/-10/-15%`, nhận Flash 0đ, đặt lịch hẹn, chat, báo cáo |
| **Storefront** | `/bundles` | `(storefront)/bundles/page.tsx` | `bundles/loading.tsx` | Sảnh khám phá danh sách Combo chuyển trọ / ra trường đang mở |
| **Storefront** | `/bundles/[slug]` | `(storefront)/bundles/[slug]/page.tsx` | `bundles/[slug]/loading.tsx`, `bundles/[slug]/opengraph-image.tsx` | Chi tiết Combo thanh lý phòng trọ: Đếm ngược ngày trả phòng, lưới món con còn/đã pass, tải poster QR |
| **Storefront** | `/book-swap` | `(storefront)/book-swap/page.tsx` | *(Dùng boundary của `(storefront)`)* | Chợ Đổi & Gom Giáo Trình theo Trường ĐH, Mã học phần (`IT3011`, `MI1111`...) và Kỳ học |
| **Storefront** | `/wanted` | `(storefront)/wanted/page.tsx` | *(Dùng boundary của `(storefront)`)* | Bảng tin "Cần Mua / Săn Đồ Gấp" (Reverse Marketplace) & nút Chào món có sẵn 1 chạm |
| **Storefront** | `/u/[username]` | `(storefront)/u/[username]/page.tsx` | `u/[username]/opengraph-image.tsx` | Hồ sơ công khai (Campus Passport): Nhiệt độ uy tín `36.5°C`, huy hiệu `.edu.vn`, tin đang bán, đánh giá |
| **Storefront (Pháp lý)** | `/terms` | `(storefront)/terms/page.tsx` | *(Dùng boundary của `(storefront)`)* | Quy chế Hoạt động & Điều khoản Sử dụng (định vị bảng tin cộng đồng P2P phi thương mại) |
| **Storefront (Pháp lý)** | `/privacy` | `(storefront)/privacy/page.tsx` | *(Dùng boundary của `(storefront)`)* | Chính sách Bảo vệ Dữ liệu Cá nhân (theo Luật BVDLCN 2025 / PDPL) |
| **Storefront (Pháp lý)** | `/safety` | `(storefront)/safety/page.tsx` | *(Dùng boundary của `(storefront)`)* | Cẩm nang Giao dịch Trực tiếp An toàn tại Điểm hẹn Công cộng & Cảnh báo lừa đảo đặt cọc |
| **Auth** | `/login` | `(auth)/login/page.tsx` | `(auth)/layout.tsx` | Đăng nhập qua Google OAuth / Magic Link OTP (Supabase) hoặc tài khoản Demo cục bộ (khi bật cờ dev/E2E) |
| **Auth** | `/onboarding` | `(auth)/onboarding/page.tsx` | `(auth)/layout.tsx` | Thiết lập hồ sơ lần đầu: Ngày sinh (kiểm tra tuổi >= 16), username, vai trò, quận & trường/điểm hẹn chính |
| **Account (Cần đăng nhập)** | `/sell` | `(account)/sell/page.tsx` | `(account)/layout.tsx`, `(account)/loading.tsx`, `(account)/error.tsx` | Đăng tin bán / tặng 0đ mới (hỗ trợ tải ảnh nén WebP, AI Gemini gợi ý tiêu đề/giá sàn, khung giờ Flash 0đ) |
| **Account** | `/bundles/new` | `(account)/bundles/new/page.tsx` | *(Dùng boundary của `(account)`)* | Tạo Combo thanh lý phòng trọ mới (gom từ tin đang có hoặc chụp ảnh góc phòng quét AI Snap-to-Bundle) |
| **Account** | `/messages` | `(account)/messages/page.tsx` | `(account)/messages/loading.tsx` | Phòng Chat thời gian thực/delta-polling giữa Người mua & Người bán, gửi đề xuất lịch hẹn & xem trả giá |
| **Account** | `/appointments` | `(account)/appointments/page.tsx` | `(account)/appointments/loading.tsx` | Danh sách lịch hẹn giao dịch trực tiếp của tôi (vai trò Người mua & Người bán) |
| **Account** | `/appointments/[id]` | `(account)/appointments/[id]/page.tsx` | *(Dùng boundary của `(account)`)* | Chi tiết lịch hẹn & Bàn giao: Xác nhận giữ chỗ, đặt cọc CamCoin, mở khóa SĐT `T-2h`, mã QR/PIN bàn giao, VietQR P2P, đánh giá 2 chiều |
| **Account** | `/dashboard` | `(account)/dashboard/page.tsx` | `(account)/dashboard/loading.tsx` | Tổng quan tài khoản cá nhân, chỉ số uy tín, lối tắt quản lý & kết nối Telegram Bot |
| **Account** | `/dashboard/listings` | `(account)/dashboard/listings/page.tsx` | *(Dùng boundary của `dashboard`)* | Quản lý tin đăng của tôi, đẩy tin nổi bật bằng CamCoin (Boost), phản hồi trả giá, xóa tin |
| **Account** | `/dashboard/bundles` | `(account)/dashboard/bundles/page.tsx` | *(Dùng boundary của `dashboard`)* | Quản lý Combo chuyển trọ của tôi (đánh dấu từng món đã pass, đóng/mở lại Combo, tải poster) |
| **Account** | `/dashboard/saved` | `(account)/dashboard/saved/page.tsx` | *(Dùng boundary của `dashboard`)* | Danh sách tin đã lưu yêu thích (gom nhóm thông minh theo từng Người bán để tiện hẹn gặp 1 lần) |
| **Account** | `/dashboard/wishlist` | `(account)/dashboard/wishlist/page.tsx` | *(Dùng boundary của `dashboard`)* | Đăng ký từ khóa / mã môn săn đồ tự động báo tin & Công cụ Săn trọn bộ giáo trình học kỳ |
| **Account** | `/dashboard/camcoin` | `(account)/dashboard/camcoin/page.tsx` | *(Dùng boundary của `dashboard`)* | Ví điểm uy tín cộng đồng CamCoin (số dư khả dụng, đang khóa cọc & lịch sử sổ cái bất biến) |
| **Account** | `/dashboard/verification` | `(account)/dashboard/verification/page.tsx` | *(Dùng boundary của `dashboard`)* | Xác thực email sinh viên `.edu.vn` qua mã OTP 6 số nhận huy hiệu & thưởng CamCoin |
| **Account** | `/dashboard/profile` | `(account)/dashboard/profile/page.tsx` | *(Dùng boundary của `dashboard`)* | Cập nhật hồ sơ, SĐT liên hệ (mã hóa AES-256-GCM), tài khoản nhận VietQR P2P, kết nối Telegram & Xóa vĩnh viễn dữ liệu cá nhân (PDPL) |
| **Admin Back-Office** | `/admin` | `admin/page.tsx` | `admin/layout.tsx`, `admin/loading.tsx`, `admin/error.tsx` | Bảng điều khiển Quản trị: Thống kê theo quận/điểm hẹn, sổ cái CamCoin, nhật ký kiểm toán & nút chạy bảo trì |
| **Admin Back-Office** | `/admin/moderation` | `admin/moderation/page.tsx` | *(Dùng boundary của `admin`)* | Hàng đợi Kiểm duyệt báo cáo vi phạm, tin chờ duyệt `PENDING_REVIEW`, duyệt/ẩn/gỡ tin & đóng Combo |
| **Admin Back-Office** | `/admin/users` | `admin/users/page.tsx` | *(Dùng boundary của `admin`)* | Quản lý Người dùng (cảnh cáo trừ điểm uy tín, khóa/mở khóa tài khoản, phân quyền `MODERATOR`) & bật/tắt Điểm hẹn an toàn cho học sinh 16–17 tuổi |
| **Admin Back-Office** | `/admin/email-test` | `admin/email-test/page.tsx` | *(Dùng boundary của `admin`)* | Bàn kiểm tra gửi Email giao dịch thực tế (OCI SMTP / Brevo / Resend) cho Admin |

### 1.2.2. Sự thật Kiểm chứng về Metadata Files & Thư mục `public/`
Quét đệ quy toàn bộ `src/app` và `public` xác nhận:
- **`robots.ts` / `robots.txt`:** **KHÔNG TỒN TẠI** trong dự án (dù `src/proxy.ts:L142` có liệt kê `robots\.txt` trong biểu thức loại trừ matcher, hệ thống chưa hề có file sinh `/robots.txt`).
- **`sitemap.ts` / `sitemap.xml`:** **KHÔNG TỒN TẠI** trong dự án.
- **`manifest.ts` / `manifest.json` / `site.webmanifest`:** **KHÔNG TỒN TẠI** trong dự án.
- **Biểu tượng & Font chữ nội bộ:** Chỉ có `src/app/icon.svg` làm favicon vector và 2 tệp font TrueType tiếng Việt `src/assets/fonts/BeVietnamPro-Regular.ttf`, `BeVietnamPro-Bold.ttf` phục vụ kết xuất ảnh OpenGraph/Poster phía server.
- **Thư mục `public/`:** Chỉ chứa đúng 20 tệp ảnh minh họa dữ liệu mẫu tại `public/images/demo/*.jpg` (từ `am-sieu-toc-inox.jpg` đến `xe-dap-mini-sinh-vien.jpg`). Không lưu bất kỳ tệp upload nào của người dùng trong `public/`.

---

## 1.3. Toàn bộ Lược đồ Cơ sở dữ liệu PostgreSQL 16 (26 Bảng Nghiệp vụ + Bảng Hệ thống, Enums, Indexes, Constraints & Triggers)

Đối chiếu chéo giữa `src/db/schema.ts:L1-L1176` và chuỗi 13 tệp SQL Migrations `src/db/migrations/0001_phase2_core_mvp.sql` → `0013_kernel_hardening_indexes_and_audit.sql`:

### 1.3.1. Các PostgreSQL Extensions & Kiểu Dữ liệu Liệt kê (`ENUM` & `CHECK` Domain Types)
- **Extensions (`0001:L54-L55`, `0004:L139-L151`, `postgresql.conf:L20`):** `unaccent` (bỏ dấu tiếng Việt), `pg_trgm` (chỉ mục GIN tam tự tìm kiếm mờ/chống sai chính tả), `pg_stat_statements` (quan sát truy vấn chậm), và tùy chọn `pg_cron` (nếu môi trường Postgres có cài sẵn).
- **12 Kiểu `pgEnum` Cấp Schema (`src/db/schema.ts:L27-L97`, `L542`, `L663`):**
  1. `hanoi_district`: 20 quận/huyện/thị xã trọng điểm Hà Nội (`CAU_GIAY`, `DONG_DA`, `HAI_BA_TRUNG`, `THANH_XUAN`, `NAM_TU_LIEM`, `BAC_TU_LIEM`, `BA_DINH`, `HOAN_KIEM`, `HOANG_MAI`, `TAY_HO`, `LONG_BIEN`, `HA_DONG`, `THACH_THAT`, `GIA_LAM`, `DONG_ANH`, `THANH_TRI`, `HOAI_DUC`, `SOC_SON`, `CHUONG_MY`, `SON_TAY`).
  2. `user_role`: `'USER' | 'MODERATOR' | 'ADMIN'`.
  3. `user_persona`: `'HIGH_SCHOOL_STUDENT' | 'UNIVERSITY_STUDENT' | 'YOUNG_WORKER'`.
  4. `landmark_type`: `'HIGH_SCHOOL' | 'UNIVERSITY' | 'METRO_STATION' | 'OFFICE_HUB' | 'SAFE_PUBLIC_SPOT'`.
  5. `metro_line`: `'LINE_2A_CAT_LINH_HA_DONG' | 'LINE_3_NHON_CAU_GIAY'`.
  6. `listing_condition`: `'LIKE_NEW' | 'GOOD' | 'FAIR' | 'WELL_USED'`.
  7. `listing_status`: `'ACTIVE' | 'PENDING_REVIEW' | 'RESERVED' | 'PASSED' | 'PAUSED_EXPIRED' | 'HIDDEN_REPORTED' | 'REMOVED'`.
  8. `message_type`: `'TEXT' | 'PRICE_OFFER' | 'MEETUP_PROPOSAL' | 'SYSTEM'`.
  9. `appointment_status`: `'PENDING_ACCEPT' | 'CONFIRMED_RESERVED' | 'EXPIRED_NO_RESPONSE' | 'CANCELLED_EARLY' | 'COMPLETED_PASSED' | 'MET_NO_DEAL' | 'EXPIRED_UNCONFIRMED' | 'NO_SHOW_FLAGGED'`.
  10. `report_reason`: `'PROHIBITED_ITEM' | 'SCAM_SUSPECTED' | 'SPAM_DUPLICATE' | 'INAPPROPRIATE_CONTENT' | 'OFF_PLATFORM_DEPOSIT_SCAM'`.
  11. `report_status`: `'OPEN' | 'RESOLVED_REMOVED' | 'DISMISSED'`.
  12. `bundle_status`: `'ACTIVE' | 'CLOSED'` và `camcoin_action_type`: `'WELCOME_GRANT' | 'EDU_VERIFIED_BONUS' | 'GIVEAWAY_COMPLETED_BONUS' | 'APPOINTMENT_COMPLETED_BONUS' | 'STAKE_LOCK' | 'STAKE_REFUND' | 'BOOST_LISTING_DEBIT'`.
  *(Ghi chú: Tổng cộng 13 `pgEnum` trong Postgres; các bảng từ Phase 1A/E2–E4 trở đi chuyển sang dùng `VARCHAR` kết hợp `CHECK (... IN (...))` để tránh khóa bảng `ALTER TYPE ADD VALUE` khi nâng cấp không gián đoạn).*

### 1.3.2. Danh mục Đầy đủ 26 Bảng Nghiệp vụ + 2 Bảng Hệ thống + 2 Analytical Views

| STT | Tên bảng (`public.*`) | Khóa chính | Khóa ngoại (`FOREIGN KEY` & Hành vi xóa) | Các `UNIQUE` / `PARTIAL UNIQUE` & `CHECK` Constraints cốt lõi | Các `INDEX` phục vụ truy vấn |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | `users` | `id` (`UUID`) | `primary_landmark_id` → `hanoi_landmarks(id)` *(Lưu ý: `0007:L28` đã gỡ FK cứng tới `auth.users` để hỗ trợ xóa vật lý `auth.users` mà vẫn giữ bản ghi ẩn danh 0-PII)* | `UNIQUE(username)`, `UNIQUE(email)`, `UNIQUE(edu_email)`; `CHECK(camcoin_balance >= 0)`, `CHECK(camcoin_staked >= 0)`, `CHECK(manner_temp_celsius BETWEEN 0.0 AND 99.0)`, `CHECK(bank_bin ~ '^[0-9]{6}$')` | PK + 3 Unique B-Tree indexes |
| **2** | `hanoi_landmarks` | `id` (`SERIAL`) | *(Bảng danh mục gốc)* | `UNIQUE(slug)` | `idx_landmarks_lat_lng(lat, lng)` (lọc khung tọa độ Bounding-Box) |
| **3** | `categories` | `id` (`SERIAL`) | *(Bảng danh mục gốc)* | `UNIQUE(slug)` | PK + `UNIQUE(slug)` |
| **4** | `listings` | `id` (`UUID`) | `seller_id` → `users(id)`, `category_id` → `categories(id)`, `bundle_id` → `listing_bundles(id) ON DELETE SET NULL`, `landmark_id` → `hanoi_landmarks(id)`, `preferred_metro_station_id` → `hanoi_landmarks(id)` | `UNIQUE(slug)`; `CHECK(price_vnd >= 0)`, `CHECK(auto_accept_floor_price_vnd > 0)`, `CHECK(academic_term IN ('KY_1','KY_2','KY_HE','ON_THI'))` | `idx_listings_search_trgm` (**GIN `pg_trgm`** trên `search_text`), `idx_listings_feed`, `idx_listings_bundle_id` (partial), `idx_listings_landmark_id` (partial), `idx_listings_seller_status_created` (partial `deleted_at IS NULL`), `idx_listings_seller_status_created_all`, `idx_listings_category_status`, `idx_listings_status_district_created_id` (partial), `idx_listings_status_price_created_id` (partial), `idx_listings_course_active` (partial), `idx_listings_seller_course` (partial), `idx_listings_giveaway_flash_drop` (partial) |
| **5** | `conversations` | `id` (`UUID`) | `listing_id` → `listings(id)`, `buyer_id` → `users(id)`, `seller_id` → `users(id)`, `last_message_sender_id` → `users(id)` | ` uniq_conversations_listing_buyer UNIQUE(listing_id, buyer_id)`; `CHECK(unread_count_buyer >= 0)`, `CHECK(unread_count_seller >= 0)` | `idx_conversations_buyer_last_message`, `idx_conversations_seller_last_message`, `idx_conversations_buyer_unread` (partial `> 0`), `idx_conversations_seller_unread` (partial `> 0`) |
| **6** | `messages` | `id` (`UUID`) | `conversation_id` → `conversations(id) ON DELETE CASCADE`, `sender_id` → `users(id)` | — | `idx_messages_conversation_created`, `idx_messages_conversation_created_id(conversation_id, created_at DESC, id DESC)` (phục vụ cursor/delta sync) |
| **7** | `meetup_appointments` | `id` (`UUID`) | `listing_id` → `listings(id)`, `buyer_id` → `users(id)`, `seller_id` → `users(id)`, `meetup_landmark_id` → `hanoi_landmarks(id)`, `no_show_reported_by` → `users(id)`, `phone_last_revealed_by` → `users(id)` | `UNIQUE(appointment_code)`, `UNIQUE(idempotency_key)`, **`uniq_active_reserved_listing PARTIAL UNIQUE(listing_id) WHERE status = 'CONFIRMED_RESERVED'`**; `CHECK(buyer_id <> seller_id)`, `CHECK(staked_camcoin_each >= 0)`, `CHECK(pin_failed_attempts >= 0)`, `CHECK(phone_reveal_count >= 0)` | `idx_appointments_buyer_created`, `idx_appointments_seller_created`, `idx_appointments_confirmed_scheduled` (partial `status = 'CONFIRMED_RESERVED'`) |
| **8** | `reports` | `id` (`UUID`) | `listing_id` → `listings(id)`, `reporter_id` → `users(id)`, `resolved_by` → `users(id)` | `uniq_reports_listing_reporter UNIQUE(listing_id, reporter_id)` | `idx_reports_status_created(status, created_at DESC)` |
| **9** | `edu_otps` | `id` (`UUID`) | `user_id` → `users(id) ON DELETE CASCADE` | — | `idx_edu_otps_user_created`, `idx_edu_otps_expires_at` |
| **10** | `rate_limits` | `key` (`TEXT`) | *(Bảng đếm cửa sổ thời gian độc lập)* | PK(`key`) | `idx_rate_limits_reset_at(reset_at)` |
| **11** | `listing_bundles` | `id` (`UUID`) | `seller_id` → `users(id)`, `landmark_id` → `hanoi_landmarks(id)` | `UNIQUE(slug)` | `idx_listing_bundles_status_created`, `idx_listing_bundles_seller_created`, `idx_listing_bundles_active_deadline` (partial `status = 'ACTIVE'`) |
| **12** | `reviews` | `id` (`UUID`) | `appointment_id` → `meetup_appointments(id) ON DELETE CASCADE`, `reviewer_id` → `users(id)`, `reviewee_id` → `users(id)` | `uniq_reviews_appointment_reviewer UNIQUE(appointment_id, reviewer_id)`; `CHECK(rating BETWEEN 1 AND 5)`, `CHECK(reviewer_id <> reviewee_id)` | `idx_reviews_reviewee`, `idx_reviews_reviewee_published` (partial `published_at IS NOT NULL`) |
| **13** | `favorites` | `(user_id, listing_id)` | `user_id` → `users(id) ON DELETE CASCADE`, `listing_id` → `listings(id) ON DELETE CASCADE` | Composite PK(`user_id`, `listing_id`) | `idx_favorites_listing_id(listing_id)` |
| **14** | `listing_wishlists` | `id` (`UUID`) | `user_id` → `users(id) ON DELETE CASCADE` | — | `idx_wishlists_active(is_active, district)`, `idx_listing_wishlists_user_created` |
| **15** | `camcoin_ledger_entries` | `id` (`UUID`) | `user_id` → `users(id)`, `counterparty_user_id` → `users(id)`, `appointment_id` → `meetup_appointments(id)`, `listing_id` → `listings(id)` | `UNIQUE(idempotency_key)`; `CHECK(balance_after >= 0)`; **Append-Only Trigger** | `idx_camcoin_ledger_user_created`, `idx_camcoin_ledger_sybil_pair` (partial), `idx_camcoin_ledger_created_desc` |
| **16** | `edu_verification_tombstones` | `email_hmac_sha256` (`VARCHAR(64)`) | *(Không nối FK để giữ dấu vết chống cày thưởng sau khi xóa tài khoản)* | PK(`email_hmac_sha256`) | PK |
| **17** | `admin_audit_logs` | `id` (`BIGSERIAL`) | `actor_id` → `users(id)` | **Append-Only Trigger** (`ERRCODE 42501`) | `idx_admin_audit_logs_created`, `idx_admin_audit_logs_target_created` |
| **18** | `media_assets` | `id` (`UUID`) | `owner_id` → `users(id)` | `UNIQUE(storage_key)`; `CHECK(byte_size > 0 AND byte_size <= 524288)`, `CHECK(mime_type = 'image/webp')`, `CHECK(exif_stripped = true)`, `CHECK(status IN ('STAGED','ATTACHED','PENDING_DELETE','DELETED'))` | `idx_media_assets_owner_status_created`, `idx_media_assets_gc_queue` (partial `status IN ('STAGED','PENDING_DELETE')`) |
| **19** | `outbox_events` | `id` (`BIGSERIAL`) | *(Lưu `aggregate_id` dạng chuỗi đa hình)* | `UNIQUE(idempotency_key)`; `CHECK(status IN ('PENDING','PROCESSING','PROCESSED','DEAD_LETTER'))` | `idx_outbox_events_pending_retry(next_retry_at ASC) WHERE status = 'PENDING'` |
| **20** | `notification_channels` | `id` (`UUID`) | `user_id` → `users(id) ON DELETE CASCADE` | `UNIQUE(user_id, channel_type, destination)`; `CHECK(channel_type IN ('TELEGRAM','WEB_PUSH','EMAIL_PREFS'))` | PK + Composite Unique |
| **21** | `user_trust_events` | `id` (`BIGSERIAL`) | `user_id` → `users(id) ON DELETE CASCADE`, `counterparty_id` → `users(id)`, `appointment_id` → `meetup_appointments(id)` | **Append-Only Trigger** (`ERRCODE 42501`) | `idx_user_trust_events_user_created`, `idx_user_trust_events_user_counterparty_created` |
| **22** | `price_offers` | `id` (`UUID`) | `listing_id` → `listings(id) ON DELETE CASCADE`, `buyer_id` → `users(id)`, `seller_id` → `users(id)` | `UNIQUE(idempotency_key)`; `CHECK(discount_percent IN (5, 10, 15))`, `CHECK(offered_price_vnd > 0)`, `CHECK(status IN ('PENDING','AUTO_ACCEPTED','ACCEPTED','REJECTED','EXPIRED'))` | `idx_price_offers_listing_buyer_created`, `idx_price_offers_seller_status_created` |
| **23** | `wanted_requests` | `id` (`UUID`) | `buyer_id` → `users(id) ON DELETE CASCADE`, `category_slug` → `categories(slug) ON UPDATE CASCADE ON DELETE RESTRICT`, `landmark_id` → `hanoi_landmarks(id)` | `CHECK(max_budget_vnd BETWEEN 0 AND 50000000)`, `CHECK(status IN ('OPEN','FULFILLED','EXPIRED','CLOSED'))`, `CHECK(hanoi_district IN (...20 quận...))` | `idx_wanted_requests_open_district_created` (partial), `idx_wanted_requests_buyer_status_created`, `idx_wanted_requests_user_created`, `idx_wanted_requests_query_trgm` (**GIN `pg_trgm`**), `idx_wanted_requests_open_course` (partial) |
| **24** | `wanted_pitches` | `id` (`UUID`) | `wanted_request_id` → `wanted_requests(id) ON DELETE CASCADE`, `seller_id` → `users(id) ON DELETE CASCADE`, `listing_id` → `listings(id) ON DELETE CASCADE` | `uniq_wanted_pitches_request_listing UNIQUE(wanted_request_id, listing_id)`; `CHECK(status IN ('SENT','ACCEPTED','DECLINED'))` | `idx_wanted_pitches_request_created`, `idx_wanted_pitches_seller_created` |
| **25** | `giveaway_claims` | `id` (`UUID`) | `listing_id` → `listings(id) ON DELETE CASCADE`, `claimer_id` → `users(id) ON DELETE CASCADE` | `UNIQUE(idempotency_key)`, **`idx_giveaway_claims_one_active_hold PARTIAL UNIQUE(listing_id) WHERE status = 'HOLDING'`**; `CHECK(status IN ('HOLDING','CONVERTED_TO_APPOINTMENT','EXPIRED_RELEASED','CANCELLED'))` | `idx_giveaway_claims_claimer_day` (partial) |
| **26** | `phone_reveal_audit_logs` | `id` (`UUID`) | `appointment_id` → `meetup_appointments(id) ON DELETE RESTRICT`, `revealer_user_id` → `users(id) ON DELETE RESTRICT`, `target_user_id` → `users(id) ON DELETE RESTRICT` | **Append-Only Trigger** (`ERRCODE 42501`) | `idx_phone_reveal_audit_appt_created`, `idx_phone_reveal_audit_revealer_created` |
| *(Sys 1)* | `public._campass_migrations` | `name` (`TEXT`) | — | Lưu `applied_at` & `checksum_sha256`; bật RLS, `campass_runtime` chỉ có quyền `SELECT` (`0013:L74-L81`, `L576-L580`) | PK |
| *(Sys 2)* | `auth.users` | `id` (`UUID`) | — | Bảng stub tương thích GoTrue khi chạy PostgreSQL độc lập / PGlite (`0001:L21-L24`, bật RLS ở `0013:L83-L89`) | PK |
| *(View 1)* | `vw_analytics_by_district` | *(SQL View)* | Tổng hợp `listings` theo `hanoi_district` | Đã `REVOKE ALL` khỏi `PUBLIC, anon, authenticated` (`0004:L158-L174`, `0005:L28`) | — |
| *(View 2)* | `vw_analytics_by_landmark` | *(SQL View)* | Tổng hợp `hanoi_landmarks` LEFT JOIN `listings` & `meetup_appointments` | Đã `REVOKE ALL` khỏi `PUBLIC, anon, authenticated` (`0004:L176-L193`, `0005:L34`) | — |

### 1.3.3. 5 Triggers Cấp Kernel PostgreSQL, 3 Stored Procedures & Mô hình Phân quyền 3 Tầng + RLS
- **5 Database Triggers bảo vệ bất biến & máy trạng thái:**
  1. `trg_prevent_camcoin_ledger_mutation` (`0003:L56-L66`): Chặn mọi lệnh `UPDATE` / `DELETE` trên `camcoin_ledger_entries`.
  2. `trg_admin_audit_logs_immutable` (`0008:L133-L149`): Chặn `UPDATE` / `DELETE` trên `admin_audit_logs` với mã lỗi `42501`.
  3. `trg_user_trust_events_immutable` (`0013:L54-L69`): Chặn `UPDATE` / `DELETE` trên `user_trust_events` với mã lỗi `42501`.
  4. `trg_phone_reveal_audit_logs_immutable` (`0013:L30-L46`): Chặn `UPDATE` / `DELETE` trên `phone_reveal_audit_logs` với mã lỗi `42501`.
  5. `trg_enforce_listing_moderation_fsm` (`0007:L36-L58`): Chặn mọi thao tác chuyển trạng thái `listings.status` thoát khỏi `PENDING_REVIEW`, `HIDDEN_REPORTED`, hoặc `REMOVED` (trừ khi chuyển sang `REMOVED`) nếu phiên kết nối DB không bật biến phiên nội bộ `current_setting('campass.staff_moderation', true) = 'on'`.
- **3 Stored Procedures trong PostgreSQL:**
  1. `campass_is_active_authenticated_user()` (`0007:L62-L76`): Hàm `SECURITY DEFINER` kiểm tra `auth.uid()` chưa bị `is_banned` và `deleted_at IS NULL`, gắn vào RLS Policy đọc Realtime của `conversations` và `messages`.
  2. `campass_expire_stale_appointments(p_now)` (`0013:L201-L424`): Khóa lô tối đa 100 lịch hẹn bằng `FOR UPDATE SKIP LOCKED`, khóa trước `listings` và `users` theo thứ tự UUID tăng dần (`ORDER BY id ASC`) chống Deadlock, tự động hủy lịch `PENDING_ACCEPT` quá 24h (đồng thời giải cứu tin 0đ kẹt trạng thái `RESERVED`), và tự động hoàn cọc CamCoin cho lịch `CONFIRMED_RESERVED` quá 48h chưa xác nhận.
  3. `campass_nightly_cleanup(p_now)` (`0013:L426-L545`): Dọn dẹp định kỳ `edu_otps`, `rate_limits`, `outbox_events` (`PROCESSED > 14d`, `DEAD_LETTER > 60d`), chuyển `price_offers` `PENDING > 24h` sang `EXPIRED`, chuyển `wanted_requests` quá hạn sang `EXPIRED`, đóng `listing_bundles` quá `move_out_deadline`, và xóa bản ghi kết thúc > 30 ngày của `giveaway_claims` & `media_assets`.
- **Phân quyền 3 Role & RLS 100% (`ensure-least-privilege-roles.sh:L58-L147`, `0005:L14-L43`, `0013:L554-L639`):**
  - `campass_pg_admin` (bootstrap superuser, không bao giờ cấp cho app), `campass_migrator` (`NOSUPERUSER NOBYPASSRLS`, chủ sở hữu bảng, chạy migration & `pg_dump`), `campass_runtime` (`NOSUPERUSER NOBYPASSRLS`, `statement_timeout = '15s'`, bị `REVOKE UPDATE, DELETE, TRUNCATE` trên 4 bảng sổ cái/audit).
  - `anon` và `authenticated` bị `REVOKE ALL` trên toàn bộ bảng, sequence, view, function; chỉ mở duy nhất `GRANT SELECT ON conversations, messages TO authenticated` kèm RLS Policy cho chính chủ đang hoạt động.

---

## 1.4. Danh mục Toàn bộ Modules Nghiệp vụ, Middleware (`proxy.ts`), API Routes, Server Actions & Tiến trình Ngầm

### 1.4.1. Bản đồ Cây Thư mục Mã nguồn (`src/`)
- **`src/modules/` (17 Domain Modules khép kín, mỗi module có barrel `index.ts`):**
  `ai` (`circuit-breaker.ts`, `snap-to-bundle.ts`), `appointments` (`service.ts`, `dto.ts`, `metro-midpoint.ts`, `qr-handshake.ts`, `reminder.ts`), `books` (`swap-matcher.ts`), `bundles` (`service.ts`), `camcoin` (`service.ts`), `catalog` (`service.ts`, `categories.ts`, `giveaway-flash.ts`, `offers.ts`, `pricing-engine.ts`), `identity` (`service.ts`), `media` (`service.ts`, `storage.ts`, `webp-riff-sanitizer.ts`, `webp-thumbnail.ts`), `messaging` (`service.ts`), `moderation` (`service.ts`, `audit.ts`), `notifications` (`router.ts`, `telegram.ts`), `outbox` (`service.ts`, `dispatcher.ts`), `payments` (`service.ts`, `vietqr-emvco.ts`), `search` (`service.ts`, `hanoi-slang-dictionary.ts`), `trust` (`service.ts`, `manner-temp.ts`), `wanted` (`service.ts`), `wishlist` (`service.ts`, `matching.ts`).
- **`src/lib/` (Hạ tầng dùng chung & Data Access Layer `src/lib/dal/`):**
  `security/action-gateway.ts`, `security-headers.ts`, `client-ip.ts`, `rate-limit.ts`, `turnstile.ts`, `idempotency.ts`, `crypto.ts`, `cache.ts`, `env.ts`, `domain.ts`, `age-guard.ts`, `moderation.ts`, `datetime-vn.ts`, `telemetry.ts`, `sentry.ts`, `email/index.ts`, `oci/s3-sigv4.ts`, `seo/json-ld.ts`, `og/*`, `dal/{auth,cached-storefront,cache-targets,dashboard,admin,health,reference-data,unread-chat}.ts`.
- **`src/db/`:** `index.ts` (khởi tạo Drizzle + `postgres.js` / `PGlite` singleton), `schema.ts`, `migrate-runner.ts`, `ensure-ready.ts`, `seed.ts`, `migrations/0001..0013.sql`.
- *(Ghi chú: Thư mục legacy `src/services/` và `src/workers/` không tồn tại; ESLint cấm tuyệt đối import `@/services/*` tại `eslint.config.mjs:L144-L166`).*

### 1.4.2. Cổng Biên Request: Next.js 16 Proxy (`src/proxy.ts:L1-L144`)
- Dự án sử dụng chuẩn `src/proxy.ts` (`export async function proxy(request)`) của Next.js 16.5 thay cho `middleware.ts` cũ.
- Matcher bỏ qua `/api/*`, `/_next/static`, `/_next/image`, `.*opengraph-image` và mọi đuôi tệp tĩnh.
- Với khách vãng lai không có cookie `sb-*` vào các trang Storefront công khai: Trả ngay `NextResponse.next()` trong `0ms` (không khởi tạo Supabase client, không gọi mạng).
- Kiểm soát truy cập trên 7 tiền tố đường dẫn bảo vệ (`/onboarding`, `/sell`, `/bundles/new`, `/messages`, `/appointments`, `/dashboard`, `/admin`), chuyển hướng về `/login?next=...` nếu không có phiên hợp lệ, và gắn cứng `Cache-Control: private, no-store` + `X-Robots-Tag: noindex, nofollow` cho `/admin*`.

### 1.4.3. Danh mục Đầy đủ 13 API Routes (`route.ts` / `route.tsx`)

| STT | Endpoint | HTTP Verbs | File nguồn | Cơ chế Xác thực & Bảo vệ | Chức năng thực tế |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `/api/health` | `GET` | `src/app/api/health/route.ts` | Công khai trả JSON tối giản; có header `x-health-secret` (so khớp `timingSafeEqual`) trả telemetry chi tiết; `?deep=1` chạy `SELECT 1` (cooldown 30s nếu không có secret) | Kiểm tra Liveness & Readiness cho Docker, Caddy, NLB và AMD Monitor Probe |
| 2 | `/api/internal/cron/outbox` | `GET`, `POST` | `src/app/api/internal/cron/outbox/route.ts` | Chặn `403` từ Internet tại Caddy (`Caddyfile:L61-L64`); xác thực Bearer `CRON_SECRET` bằng `timingSafeEqual` | Quét ảnh mồ côi đẩy vào Outbox & thực thi lô 50 sự kiện `outbox_events` |
| 3 | `/api/internal/cron/maintenance` | `GET`, `POST` | `src/app/api/internal/cron/maintenance/route.ts` | Chặn `403` tại Caddy; xác thực Bearer `CRON_SECRET` bằng `timingSafeEqual` | Chạy tác vụ `expire_appointments` hoặc `nightly_cleanup` trong PostgreSQL |
| 4 | `/api/media/upload` | `POST` | `src/app/api/media/upload/route.ts` | `requireUser()` + giới hạn stream `<= 544 KB` (ảnh `<= 512 KB`) + Rate Limit (15/h/user, 120/h/IP) + Turnstile hoặc cookie `MediaUploadPass` 10 phút | Cổng tải ảnh Zero-Trust: bóc sạch chunk EXIF/XMP WebP RIFF, lưu lên OCI S3/ImageKit, ghi `media_assets` (`STAGED`) |
| 5 | `/api/upload/imagekit-auth` | `GET`, `POST` | `src/app/api/upload/imagekit-auth/route.ts` | Trả cứng `HTTP 410 Gone` (`DIRECT_UPLOAD_DISABLED`) | Cổng cũ đã bị khóa chủ động để ép mọi ảnh phải đi qua bộ lọc RIFF trên server |
| 6 | `/api/listings/analyze-photo` | `POST` | `src/app/api/listings/analyze-photo/route.ts` | `requireUser()` + giới hạn stream `<= 532 KB` (ảnh `<= 500 KB`) + WebP RIFF sanitizer + Rate Limit user | Phân tích ảnh món đồ bằng Gemini Vision AI để gợi ý tiêu đề, danh mục, giá tham khảo (có fallback khi không có key AI) |
| 7 | `/api/listings/[listingId]/view` | `POST` | `src/app/api/listings/[listingId]/view/route.ts` | Chặn prefetch headers & Bot User-Agent + dedup theo viewer/IP | Ghi nhận lượt xem thực tế (`views_count`) trả `204 No Content` |
| 8 | `/api/chat/conversations/[conversationId]/messages` | `GET` | `src/app/api/chat/conversations/[conversationId]/messages/route.ts` | `requireUser()` + kiểm tra thành viên hội thoại + In-Memory Rate Limit (`90 req/phút/user`) | Đồng bộ tin nhắn mới (Delta Polling theo cursor `afterCreatedAt`, `afterId`) kèm trạng thái lịch hẹn & trả giá đang mở |
| 9 | `/api/search/quick` | `GET` | `src/app/api/search/quick/route.ts` | In-Memory Rate Limit (`60 req/phút/IP`, tối đa `10.000` buckets) + Edge Cache (`s-maxage=30, stale-while-revalidate=120`) | Gợi ý tìm kiếm tức thời trên thanh Header theo từ khóa & cụm trường |
| 10 | `/api/og/bundle/[slug]` | `GET` | `src/app/api/og/bundle/[slug]/route.tsx` | DB Rate Limit (`90 req/phút/IP`), chỉ render cho bundle `ACTIVE` | Xuất ảnh chia sẻ / poster Combo tỉ lệ `square` hoặc `story` kèm mã QR |
| 11 | `/api/og/bundle-poster/[slug]` | `GET` | `src/app/api/og/bundle-poster/[slug]/route.tsx` | DB Rate Limit (`45 req/phút/IP`), chỉ render cho bundle `ACTIVE` | Xuất poster in dán bảng tin / chia sẻ Facebook tỉ lệ `4:5` cho Combo chuyển trọ |
| 12 | `/api/webhooks/telegram` | `POST` | `src/app/api/webhooks/telegram/route.ts` | Xác thực header `x-telegram-bot-api-secret-token` khớp `TELEGRAM_WEBHOOK_SECRET` | Nhận lệnh `/start <signed_token>` từ Telegram để liên kết kênh thông báo tức thời cho người dùng |
| 13 | `/auth/callback` | `GET` | `src/app/auth/callback/route.ts` | Đổi OAuth/Magic-link `code` qua Supabase SSR + chống Open Redirect (`sanitizeInternalRedirectPath`) + chặn user bị Ban/Xóa | Hoàn tất đăng nhập, điều hướng tới `/onboarding` nếu chưa có hồ sơ `public.users` |

### 1.4.4. Danh mục Đầy đủ 46 Server Actions trong 12 Tệp `src/actions/*.actions.ts`
100% các hàm dưới đây đều đi qua `ActionGateway` (`executeAuthenticatedAction` / `createAuthenticatedAction` / `executePreOnboardingAction` / `executePublicRateLimitedAction`) được kiểm chứng tự động bởi `scripts/verify-security-ast.ts`:
1. **`auth.actions.ts` (8 actions):** `completeOnboardingAction`, `updateProfileAction`, `updateMyPayoutBankAction`, `permanentlyDeleteAccountAction`, `requestEduVerificationOtpAction`, `verifyEduVerificationOtpAction`, `signInLocalDemoAccountAction`, `signOutAction`.
2. **`listing.actions.ts` (7 actions):** `createListingAction`, `deleteMyListingAction`, `reportListingAction`, `estimateListingPriceAction`, `submitPriceOfferAction`, `respondPriceOfferAction`, `claimGiveawayFlashAction`.
3. **`bundle.actions.ts` (5 actions):** `createRoomClearingBundleAction`, `createQuickBundleWithItemsAction`, `toggleBundleItemPassedAction`, `toggleMyBundleStatusAction`, `analyzeRoomPhotoForBundleAction`.
4. **`appointment.actions.ts` (6 actions):** `createMeetupAppointmentAction`, `transitionAppointmentAction`, `revealAppointmentPhoneAction`, `getBuyerHandshakeQrAction`, `completeAppointmentWithHandshakeAction`, `getBuyerMeetupVietQrAction`.
5. **`chat.actions.ts` (5 actions):** `sendChatMessageAction`, `markConversationReadAction`, `syncConversationMessagesAction`, `listMyConversationsPreviewAction`, `startConversationForListingAction`.
6. **`wishlist.actions.ts` (5 actions):** `createWishlistAlertAction`, `deleteWishlistAlertAction`, `toggleFavoriteListingAction`, `syncGuestFavoritesAction`, `huntSemesterTextbooksAction`.
7. **`wanted.actions.ts` (3 actions):** `createWantedRequestAction`, `pitchListingToWantedAction`, `closeWantedRequestAction`.
8. **`notification.actions.ts` (3 actions):** `createTelegramConnectLinkAction`, `disconnectTelegramAction`, `getMyNotificationStatusAction`.
9. **`camcoin.actions.ts` (1 action):** `boostMyListingAction`.
10. **`media.actions.ts` (1 action):** `cleanupOrphanedDraftImagesAction`.
11. **`review.actions.ts` (1 action):** `submitAppointmentReviewAction`.
12. **`admin.actions.ts` (8 actions):** `adminModerateListingAction`, `adminSetBundleStatusAction`, `adminWarnUserAction`, `adminSetUserBanStatusAction`, `adminChangeUserRoleAction`, `adminToggleSafeSpotAction`, `adminSendDeliverabilityTestEmailAction`, `adminRunMaintenanceAndRemindersAction`.
*(Tổng cộng: `8 + 7 + 5 + 6 + 5 + 5 + 3 + 3 + 1 + 1 + 1 + 8 = 53` Server Actions xuất khẩu chuẩn hóa trong 12 tệp).*

### 1.4.5. Toàn bộ Tiến trình Ngầm (Background Workers & Cron Schedules)
1. **Container `campass-cron-worker` (`deploy/oracle/Dockerfile.cron:L29-L36`, `cron-outbox-and-backup.sh:L36-L125`):** Chạy `crond -f` độc lập bên cạnh container `web` với 4 lịch trình cố định theo múi giờ `Asia/Ho_Chi_Minh`:
   - `* * * * *` (mỗi 1 phút): Gọi nội bộ `http://web:3000/api/internal/cron/outbox` để gom ảnh nháp quá hạn/ảnh chờ xóa vào Outbox và đẩy tối đa 50 sự kiện `outbox_events` (email, Telegram, wishlist alerts, xóa file S3/ImageKit).
   - `*/5 * * * *` (mỗi 5 phút): Gọi `POST http://web:3000/api/internal/cron/maintenance?task=expire_appointments` thực thi `campass_expire_stale_appointments()`.
   - `0 2 * * *` (02:00 sáng hằng ngày): Gọi `POST http://web:3000/api/internal/cron/maintenance?task=nightly_cleanup` thực thi `campass_nightly_cleanup()` trên 26 bảng.
   - `30 2 * * *` (02:30 sáng hằng ngày): Chạy `pg_dump -Fc -Z6` trực tiếp từ container `cron-worker` vào `postgres` (dưới quyền `campass_migrator`) → mã hóa `CAMPASS_BK_V2` AES-256-GCM → giải mã kiểm chứng toàn vẹn → stream thẳng lên bucket riêng `campass-backups` trên OCI Object Storage → xóa bản lưu cục bộ cũ hơn 7 ngày.
2. **Container `campass-deep-probe` trên VM Giám sát AMD Micro (`deploy/oracle/docker-compose.monitor.yml:L63-L86`, `ops-monitor.sh:L1-L49`):**
   - `*/2 * * * *` (mỗi 2 phút): Gọi từ ngoài Internet qua Cloudflare mTLS vào `/api/health?deep=1`, cảnh báo Telegram ngay khi HTTP != 200 hoặc PostgreSQL không phản hồi.
3. **Database-level `pg_cron` dự phòng (`0004:L137-L156`) & GitHub Actions Scheduled Workflows (`weekly-backup.yml:L4-L8`).**


---

# CHƯƠNG 2: GIẢI PHẪU TẦNG GIAO DIỆN WEB & NỬA TRÊN SƠ ĐỒ KIẾN TRÚC — `USER'S BROWSER`, `(1) DNS`, `(11) CDN`, `(2) LOAD BALANCER`, `(3) WEB APP SERVERS` (CHECKPOINT 1)

## 2.0. Khối `User's browser` & Kiến trúc Frontend Toàn Diện

### 2.0.1. Kiến trúc Trang & Chiến lược Render (Next.js 16 `cacheComponents` / PPR / Dynamic SSR / SSG)
- **Kiểm chứng Layout Gốc & Layout Cha (Không làm hỏng Static/Cache Shell):**
  - `RootLayout` (`src/app/layout.tsx:L38-L53`) chỉ nhúng font `Be_Vietnam_Pro`, `AppProviders` (`NuqsAdapter` + `TooltipProvider`) và `Toaster` — **tuyệt đối không gọi `cookies()`, `headers()` hay `connection()`**.
  - `StorefrontLayout` (`src/app/(storefront)/layout.tsx:L10-L41`) khởi tạo `SavedItemsProvider` ở chế độ mặc định khách vãng lai (`isAuthenticated={false} initialSavedIds={[]}`) và cô lập hoàn toàn phần đọc phiên đăng nhập vào `<Suspense fallback={<HeaderAuthSkeleton />}><StorefrontHeaderAuthSlot /></Suspense>` (`L26-L28`) cùng `<Suspense fallback={null}><MobileBottomNav /></Suspense>` (`L35-L37`).
  - Quét toàn bộ mã nguồn `src/` xác nhận có **`0` tệp nào sử dụng `export const dynamic = 'force-dynamic'`** hay `export const revalidate = ...`. Toàn bộ dự án vận hành theo mô hình **Next.js 16 Dynamic IO (`cacheComponents: true`, `partialPrefetching: true`)** khai báo tại `next.config.ts:L65-L67`.

- **Bảng Phân loại Cơ chế Render Thực tế của Toàn bộ 30 Trang Giao diện:**

| Nhóm Trang | Đường dẫn URL | Cơ chế Render Thực tế | Nguồn Dữ liệu & Cách Dùng `'use cache'` / `cookies()` | Trích dẫn Mã nguồn |
| :--- | :--- | :--- | :--- | :--- |
| **Pháp lý & Hướng dẫn** | `/terms`, `/privacy`, `/safety` | **100% Static (SSG Shell + Dynamic Auth Slot)** | Không đọc `searchParams`, `cookies()`, hay DB trong thân trang; toàn bộ nội dung chính được kết xuất tĩnh lúc build, chỉ riêng ô tài khoản trên Header stream qua `<Suspense>` | `src/app/(storefront)/terms/page.tsx:L23-L217`, `privacy/page.tsx:L62-L240`, `safety/page.tsx:L15-L127` |
| **Trang chủ** | `/` | **PPR / Streaming với Cached Fallback có sẵn dữ liệu thật** | `<Suspense fallback={<DefaultCachedHomeFeed />}>` trả ngay HTML chứa 25 tin & danh sách Combo của cụm `'all'` từ RAM `'use cache'` (`cacheLife('minutes')`), sau đó `<FilteredHomeFeed>` đọc `searchParams` (`cluster`, `filter`) từ RAM `'use cache'` | `src/app/(storefront)/page.tsx:L38-L91`, `src/lib/dal/cached-storefront.ts` |
| **Sảnh Combo** | `/bundles` | **Cached Server Render + Client URL Filter (`nuqs`)** | `BundlesIndexPage` gọi thẳng `getCachedActiveBundles(50)` (`'use cache'`) không đọc cookie, nhúng sẵn 50 thẻ Combo vào `<BundlesStaticFallback>` và hydrate bộ lọc quận phía Client | `src/app/(storefront)/bundles/page.tsx:L47-L105` |
| **Hồ sơ Uy tín (Campus Passport)** | `/u/[username]` | **Streaming Cached Server Component (`0` đọc Cookie)** | `<Suspense>` bọc `SellerProfileContent` chỉ đọc `params.username` và gọi `getCachedProfileByUsername(username)` (`'use cache'`), không gọi `getOptionalUser()` | `src/app/(storefront)/u/[username]/page.tsx:L70-L295` |
| **Chi tiết Combo** | `/bundles/[slug]` | **Hybrid Cached Content + Isolated Viewer Suspense** | `BundleDetailContent` đọc `getCachedBundleDetailBySlug(slug)` & `getCachedNearbyListingsForBundle(...)` từ `'use cache'` để dựng JSON-LD và danh sách tin lân cận trước; tách riêng việc gọi `getOptionalUser()` (đọc `cookies()`) vào component con `<BundleOwnerAwareInteractive>` bọc `<Suspense>`. Nếu Combo đã `CLOSED`, mới fallback sang nhánh đọc DB trực tiếp kiểm tra chủ tin/Staff | `src/app/(storefront)/bundles/[slug]/page.tsx:L104-L287` |
| **Chi tiết Món lẻ** | `/items/[slug]` | **Dynamic SSR Streaming kết hợp In-Memory Data Cache** | `ListingDetailContent` gọi song song `Promise.all([getCachedListingDetailBySlug(slug), getCachedReferenceData(), getOptionalUser()])`. Dù dữ liệu tin đăng và tin liên quan lấy từ `'use cache'` (`0ms` DB), việc gọi `getOptionalUser()` (bên trong gọi `await connection()` & `cookies()`) ngay đầu `ListingDetailContent` khiến toàn bộ khối nội dung chính stream động theo từng request thay vì prerender tĩnh | `src/app/(storefront)/items/[slug]/page.tsx:L512-L559`, `L699-L708` |
| **Đổi Giáo trình & Bảng Cần mua** | `/book-swap`, `/wanted` | **Dynamic SSR Streaming kết hợp `'use cache'` Công khai** | Chạy song song `getOptionalUser()` (đọc cookie để lọc bỏ tin của chính mình / nạp danh sách tin có sẵn để chào hàng) với các hàm `'use cache'` (`getCachedBookSwapMatches`, `getCachedFeaturedBookSeniors`, `getCachedOpenWantedRequests`) | `src/app/(storefront)/book-swap/page.tsx:L54-L65`, `wanted/page.tsx:L47-L78` |
| **Tìm kiếm Đa chiều** | `/search` | **100% Dynamic SSR per Request** | Gọi tường minh `await connection()` ở đầu `SearchResultsContent`, chạy song song `getCachedReferenceData()` (`'use cache'`), `getSearchFacetCounts()` và `searchListings()` trực tiếp trên PostgreSQL với phân trang cursor | `src/app/(storefront)/search/page.tsx:L89-L154` |
| **Đăng nhập & Onboarding** | `/login`, `/onboarding` | **Dynamic Auth SSR** | Đọc `getCurrentUserProfile()` / `getAuthenticatedIdentity()` (`await connection()` + `cookies()`) để tự động redirect nếu đã đăng nhập hoặc đã hoàn tất hồ sơ | `src/app/(auth)/login/page.tsx:L19-L50`, `onboarding/page.tsx:L18-L48` |
| **Không gian Tài khoản (`14` trang)** | `/sell`, `/bundles/new`, `/messages`, `/appointments`, `/appointments/[id]`, `/dashboard/**` | **100% Authenticated Dynamic SSR** | Bọc bởi `AccountLayout` + `src/proxy.ts`, từng trang gọi `requireUser()` hoặc `getCurrentUserProfile()` truy vấn tươi PostgreSQL (`is_banned = false`, `deleted_at IS NULL`) trước khi render | `src/app/(account)/layout.tsx:L8-L40`, `sell/page.tsx:L8-L37`, `messages/page.tsx:L55-L83`, `appointments/[id]/page.tsx:L31-L76` |
| **Quản trị Back-Office (`4` trang)** | `/admin`, `/admin/moderation`, `/admin/users`, `/admin/email-test` | **100% Role-Gated Dynamic SSR (`private, no-store`)** | Kiểm tra kép ở cả `AdminRootLayout` (`getAdminShellSummary`) lẫn từng trang con (`resolveAdminPageAccess` → `requireRole(['ADMIN', 'MODERATOR'])`), trả `<AdminForbiddenView />` nếu không đủ quyền | `src/app/admin/layout.tsx:L13-L55`, `admin/page.tsx:L40-L51`, `moderation/page.tsx:L28-L38`, `users/page.tsx:L32-L41` |

### 2.0.2. Tổ chức UI System, Quản lý Trạng thái & Cơ chế Near-Real-Time Thực Tế
- **Hệ thống Giao diện & Quản lý Trạng thái Client:**
  - Giao diện xây dựng trên **Tailwind CSS v4** kết hợp **Radix UI** (`Dialog`, `DropdownMenu`, `Tabs`, `Tooltip`, `Avatar`), **`vaul`** cho ngăn kéo di động (`src/components/ui/responsive-sheet.tsx`), **`@tanstack/react-virtual`** ảo hóa khung tin nhắn dài (`ChatVirtualMessageList.tsx`) và **`nuqs`** đồng bộ bộ lọc lên URL (`AppProviders.tsx:L13-L15`).
  - Không sử dụng Redux, Zustand hay TanStack Query. Trạng thái chia sẻ phía trình duyệt gồm 2 cơ chế nhẹ:
    1. `SavedItemsContext` (`src/components/shared/SavedItemsContext.tsx:L18-L200`): Khi chưa đăng nhập, lưu tối đa 50 UUID tin thả tim vào `localStorage` (`campass:saved-listings:v2`); ngay khi `HeaderAuthControls` hydrate phiên đăng nhập (`HeaderAuthControls.tsx:L77-L81`), tự động gọi `syncGuestFavoritesAction` đúng 1 lần để đẩy lên bảng `favorites` rồi xóa key `localStorage`.
    2. `chat-read-state.ts` (`HeaderAuthControls.tsx:L83-L109`): Đồng bộ dấu thời gian đọc hội thoại giữa các tab trình duyệt qua sự kiện `window` (`storage` & `CHAT_READ_UPDATED_EVENT`).
  - Giao thức gọi dữ liệu: **Toàn bộ 53 thao tác ghi và tương tác nghiệp vụ dùng Server Actions**; chỉ 5 luồng đặc thù dùng `fetch` REST API: tải tệp nhị phân (`POST /api/media/upload`, `POST /api/listings/analyze-photo`), đếm lượt xem (`POST /api/listings/[id]/view`), gợi ý ô tìm kiếm (`GET /api/search/quick`) và kéo tin nhắn mới (`GET /api/chat/conversations/[id]/messages`).

- **Sự thật về Cơ chế Truyền tải Dữ liệu Tức thời (Real-time vs Adaptive Polling):**
  1. **Khung Chat (`/messages` — `src/components/chat/useChatRoomSync.ts:L109-L155,L244-L396`):**
     - Thiết kế **chế độ kép tự động**: Hàm `isSupabaseRealtimeSyncedWithDatabase` (`src/app/(account)/messages/page.tsx:L257-L260`) đối chiếu xem `DATABASE_URL` có trỏ về cùng cụm Supabase với `NEXT_PUBLIC_SUPABASE_URL` hay không.
     - **Sự thật trên Production Oracle Cloud:** Vì PostgreSQL 16 tự host trên máy ảo ARM (`DATABASE_URL` nội bộ `postgres:5432`), cờ `supabaseRealtimeEnabled` mang giá trị **`false`**. Khi đó, khung Chat **KHÔNG chạy WebSocket** mà vận hành bằng **Adaptive HTTP Delta Polling** gọi `GET /api/chat/conversations/[conversationId]/messages?afterCreatedAt=...&afterId=...`:
       - Nhịp quét thích ứng theo hành vi: **`2 giây/lần`** trong 30 giây ngay sau khi có tin nhắn mới (burst mode); **`4 giây/lần`** khi người dùng đang tương tác; giảm xuống **`12 giây/lần`** khi không chạm/gõ quá 2 phút (idle mode); và **ngắt hẳn timer (`0 request`)** ngay khi ẩn tab (`document.visibilityState === 'hidden'`) hoặc mất mạng (`offline`), tự động quét bù tức thì khi quay lại tab (`focus` / `visibilitychange`).
       - Mỗi gói JSON trả về của API Delta Polling gộp luôn cả `messages` mới, `activeAppointment` và `activePriceOffer` (`src/app/api/chat/conversations/[conversationId]/messages/route.ts:L87-L95`), giúp thanh trạng thái lịch hẹn và banner trả giá bên trong phòng chat tự cập nhật sau 2–4 giây mà không cần F5.
     - Nếu dự án trỏ `DATABASE_URL` sang Supabase Postgres, client mới mở kênh WebSocket `postgres_changes` (`INSERT` trên `public.messages`) và tắt bộ đếm polling (`useChatRoomSync.ts:L245-L305,L331`).
  2. **Chấm thông báo Tin nhắn trên Header & Hệ thống Thông báo (`HeaderAuthControls.tsx:L94-L139`):**
     - **Sự thật 100%:** Trên thanh Header **không có biểu tượng Chuông thông báo (In-App Notification Bell/Feed)** và **không chạy WebSocket hay Polling ngầm** ở các trang ngoài `/messages`. Chấm cam chưa đọc trên icon Tin nhắn chỉ được tính khi tải trang/chuyển trang bằng SSR (`StorefrontHeaderAuthSlot` gọi `getHeaderUnreadChatSnapshotForUser`) kết hợp xóa chấm tức thì phía client khi mở phòng chat. Các thông báo biến động (trả giá, chốt hẹn, wishlist, bàn giao) được đẩy ra **Email** và **Telegram Bot** qua hàng đợi Outbox.
  3. **Trang Chi tiết Lịch hẹn (`/appointments/[id]`):** Không có polling tự động; cập nhật giao diện khi người dùng bấm nút thao tác (gọi `router.refresh()`) hoặc tải lại trang.

### 2.0.3. Cơ chế Bảo vệ & Trải nghiệm Phía Client
- **Lưu trữ Phiên đăng nhập trên Trình duyệt:**
  - *Phiên chính (`@supabase/ssr` — `src/lib/supabase/server.ts:L5-L29`, `src/proxy.ts:L27,L92-L107`):* Lưu trong nhóm cookie tiền tố `sb-<project-ref>-auth-token` (`SameSite=Lax`, `Path=/`, `Secure` trên HTTPS). **Lưu ý trung thực:** Theo thiết kế chuẩn của `@supabase/ssr` (để `createBrowserClient` đọc phiên cho OAuth/Realtime), cookie `sb-*` **không gắn cờ `HttpOnly`** và **không dùng tiền tố `__Host-` / `__Secure-`**.
  - *Phiên Local Demo (`src/lib/auth/local-session.ts:L3,L21-L31` — khóa cứng trên Production bởi `isLocalDemoAuthEnabled` tại `src/lib/env.ts:L316-L333`):* Lưu trong cookie `campass_local_session` với `httpOnly: true`, `secure: isProduction`, `sameSite: 'lax'`, `path: '/'`, `maxAge: 7 ngày`, ký HMAC-SHA256.
  - *Thẻ thông hành tải ảnh (`src/lib/turnstile.ts:L12-L13`, `src/app/api/media/upload/route.ts:L325-L333`):* Lưu trong cookie `campass_media_upload_pass` với `httpOnly: true`, `sameSite: 'lax'`, `secure: prod`, giới hạn phạm vi hẹp `path: '/api/media/upload'`, `maxAge: 600` (10 phút), ký HKDF-SHA256 + HMAC-SHA256 gắn chặt với `user.id`.

- **Độ phủ & Vòng đời Widget Chống Bot Cloudflare Turnstile (`src/components/security/TurnstileWidget.tsx:L79-L192`):**
  - Nhúng script `https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit`, tự xóa token về `''` khi kích hoạt `expired-callback` hoặc `error-callback`. Hiện diện tại **đúng 6 vị trí giao diện**:
    1. `/login` (`LoginForm.tsx:L63-L68,L264-L267`): Bọc form đăng nhập/đăng ký Email; có tăng `turnstileResetKey` để reset token khi lỗi.
    2. `/onboarding` Bước 2 (`OnboardingCampusStep.tsx:L214-L217,L238-L242`): Khóa nút submit khi chưa có token và tự reset khi lỗi.
    3. `/appointments?newListing=...` & Bottom Sheet Đặt lịch hẹn trên `/items/[slug]`, `/messages` (`MeetupScheduleFields.tsx:L135` → `CreateAppointmentCard.tsx:L113-L114,L235`, `MeetupProposalSheet.tsx:L109-L110,L290`): Khóa nút submit khi thiếu token và tự tăng `turnstileResetKey` khi lỗi.
    4. Khu vực tải ảnh `ImageUploader` trên `/sell` & `/bundles/new` (`ImageUploader.tsx:L61-L64,L96-L100,L293-L296`): Dùng token cho tấm ảnh đầu tiên để đổi lấy cookie `campass_media_upload_pass` 10 phút, sau đó lập tức reset widget để tránh gửi lại token một lần đã tiêu thụ.
    5. Hộp quét phòng `BundleAiRoomScanner` trên `/bundles/new` (`BundleAiRoomScanner.tsx:L102-L105`): Bảo vệ bước tải ảnh góc phòng lên `/api/media/upload`, có `turnstileResetKey`.
    6. **Lỗ hổng UX thực tế phát hiện tại `/dashboard/verification` (`EduVerificationForm.tsx:L38-L57,L122-L126`):** Nhúng `<TurnstileWidget onTokenChange={setTurnstileToken} />` nhưng **quên truyền `resetKey` / `ref` để reset khi `requestEduVerificationOtpAction` trả lỗi** và **không khóa nút submit khi token chưa sinh xong**. Nếu người dùng gõ nhầm đuôi email (bị server từ chối sau khi đã gọi `siteverify` tiêu hủy token Turnstile), lần bấm gửi lại ngay sau đó sẽ thất bại với lỗi Turnstile hết hạn cho đến khi F5 trang.

- **Cơ chế Chống Bấm Đúp & Sinh Khóa `Idempotency-Key`:**
  - Mọi form/nút tương tác đều dùng `useTransition` (`disabled={isPending}`) hoặc cờ khóa đồng bộ `useRef` (`sendLockUntilRef` `600ms` trong `useChatRoomSync.ts:L74,L400-L401`).
  - Sự phân hóa thực tế về cách sinh `Idempotency-Key` giữa các luồng:
    - *Chuẩn mực cao nhất (giữ nguyên khóa qua các lần retry mạng):* Đăng bán tin lẻ (`useSellListingSubmit.ts:L32,L110-L122`) và Gửi tin nhắn Chat (`useChatRoomSync.ts:L81,L455-L478`) giữ UUID trong `useRef` xuyên suốt phiên soạn thảo, chỉ xoay sang UUID mới sau khi thành công hoặc gặp lỗi nghiệp vụ khác `CONFLICT`.
    - *Sinh khóa mới theo từng cú click:* Nhận suất Flash 0đ và Trả giá 1 chạm (`useItemActionState.ts:L134-L141,L166-L175`) tạo `crypto.randomUUID()` bên trong hàm callback của `startTransition` (chống gửi trùng ở tầng mạng, còn chống bấm đúp dựa vào `disabled={isClaimingGiveaway}` và Partial Unique Index dưới DB).
    - *Không gửi từ Client:* Form Đặt lịch hẹn (`CreateAppointmentCard.tsx:L100-L110`, `MeetupProposalSheet.tsx:L98-L106`) không truyền `idempotencyKey` từ trình duyệt, phó thác cho token Turnstile dùng 1 lần và hàm `createAppointmentInDatabase` tự sinh khóa ở phía server.

- **Xử lý Múi giờ & Độ lệch Đồng hồ Máy khách (Client Clock Skew):**
  - Toàn bộ hiển thị và nhập liệu thời gian dùng module tập trung `src/lib/datetime-vn.ts:L17-L164`: Ép cứng `timeZone: 'Asia/Ho_Chi_Minh'` qua `Intl.DateTimeFormat.formatToParts`, và khi đọc `<input type="datetime-local" />`, hàm `parseVnDatetimeLocalInput` (`L106-L148`) luôn nối cứng hậu tố `+07:00` kèm kiểm tra ngày dương lịch hợp lệ, triệt tiêu hoàn toàn lỗi lệch `-7h` giữa container UTC/ICT và trình duyệt máy khách.
  - **Điểm lưu ý về Bộ đếm ngược:** `MoveOutCountdown.tsx:L41-L52` khởi tạo `nowMs = null` lúc SSR rồi mới chạy `setInterval` trong `useEffect` nên chống lỗi Hydration Mismatch tuyệt đối. Tuy nhiên, cả `MoveOutCountdown` lẫn bộ đếm ngược mở phiên/giữ suất 15 phút của `FlashGiveaway` (`useItemActionState.ts:L73,L91-L115`) đều lấy trực tiếp `Date.now()` của đồng hồ thiết bị người dùng trừ đi mốc ISO của server mà **chưa bù độ lệch `serverTimestamp - clientTimestamp`**. Nếu điện thoại sinh viên chạy sai giờ vài phút, nút bấm nhận đồ 0đ trên UI có thể mở sớm (bị server chặn lại an toàn) hoặc mở muộn hơn thực tế. Ngược lại, mốc mở khóa `T-2h` cho SĐT/VietQR được kiểm tra hoàn toàn bằng đồng hồ máy chủ.

- **Đường ống Tải Ảnh Phía Trình duyệt (Zero Direct-to-Bucket Presigned Upload):**
  - Dự án **chủ động khóa chết (`HTTP 410 Gone`)** cổng cấp chữ ký tải thẳng lên Cloud tại `src/app/api/upload/imagekit-auth/route.ts:L3-L21`.
  - Trình duyệt bắt buộc chạy pipeline nén tại chỗ (`src/lib/media/client-compress.ts:L251-L359` → `upload-media-batch.ts:L46-L163`): Kiểm tra tệp gốc `<= 15 MB` → giải mã pixel qua `createImageBitmap` vẽ lại lên HTML5 `<canvas>` (thu nhỏ cạnh dài nhất `<= 1280px`, hạ bậc chất lượng WebP `0.82 → 0.38` và giảm kích thước tối đa 3 vòng cho tới khi tệp `< 250 KB`, xóa sạch 100% EXIF/GPS từ gốc và giải phóng bộ nhớ `bitmap.close()` / `canvas.width = 0`) → gửi `multipart/form-data` qua `POST /api/media/upload` trên `(3) Web app servers`. Đặc biệt, nếu trình duyệt (như Chrome trên Windows/Android) không giải mã được ảnh `.HEIC` của iPhone, hàm `compressImageOnClient` (`L277-L282`) **ném lỗi từ chối thẳng** chứ tuyệt đối không fallback tải tệp `.HEIC` thô còn dính tọa độ GPS phòng trọ lên máy chủ.

---

## 2.1. Thành phần `(1) DNS`

- **Phân loại trạng thái thực tế:** **`[CẤU HÌNH NGOÀI CODE / EDGE CLOUD]`**
- **Nhà cung cấp lựa chọn:** **Cloudflare DNS** quản lý vùng tên miền gốc mặc định `doantunanghy.dpdns.org` (`.env.example:L6,L30`, `src/lib/domain.ts:L8-L31`, `ORACLE_CLOUD_DEPLOYMENT.md:L49-L59`).
- **Cấu trúc Bản ghi & Tích hợp Gửi thư Giao dịch (Ngoài Code + IaC Terraform):**
  - `A campass` (Proxied Cam) → Reserved Public IPv4 của Oracle Network Load Balancer (`infra/oci-terraform/outputs.tf:L1-L4`).
  - `A status` (Proxied Cam) → Public IPv4 của máy ảo giám sát độc lập AMD Micro (`outputs.tf:L6-L9`).
  - `CNAME media` (Proxied Cam) → `objectstorage.ap-singapore-1.oraclecloud.com` phục vụ CDN ảnh sản phẩm (`outputs.tf:L41-L49`).
  - **Xác thực Tên miền Email (`SPF / DKIM / DMARC`):** Terraform tự động khởi tạo `oci_email_email_domain`, `oci_email_dkim` (selector `campass2026`) và `oci_email_sender` (`noreply@doantunanghy.dpdns.org`) trên OCI Email Delivery (`infra/oci-terraform/storage_email_security.tf:L79-L95`), xuất ra bản ghi CNAME DKIM (`outputs.tf:L56-L64`) kết hợp bản ghi TXT SPF (`v=spf1 include:rp.oracleemaildelivery.com ~all`) và DMARC (`p=quarantine; adkim=s; aspf=r`) cấu hình trên Cloudflare DNS (`ORACLE_CLOUD_DEPLOYMENT.md:L56-L58`), đồng thời dùng Cloudflare Email Routing cho hộp thư hỗ trợ `support@doantunanghy.dpdns.org`.
- **Chốt chặn Bảo vệ Tên miền & Chống Host Header Injection / Open Redirect trong Code:**
  - `src/lib/domain.ts:L82-L143`: Định nghĩa `getActiveCanonicalHost`, `isTrustedCamPassOrigin` (chỉ tin cậy `https://` khớp canonical host hoặc `*.doantunanghy.dpdns.org`, trừ `localhost`/`127.0.0.1` lúc dev) và `isDirectVercelOriginBypass` (chặn truy cập vòng qua `*.vercel.app` trên `next.config.ts:L84-L110`, `src/proxy.ts:L35-L55` và `action-gateway.ts:L101-L116`).
  - **Chống Open Redirect:** Mọi luồng đọc tham số `?next=` sau đăng nhập (`src/app/(auth)/login/page.tsx:L28` và `src/app/auth/callback/route.ts:L9-L12,L40`) đều lọc qua `sanitizeInternalRedirectPath` (chỉ nhận đường dẫn tương đối bắt đầu bằng `/` đơn, bác bỏ `//evil.com` hoặc `https://evil.com`) trước khi nối vào origin chuẩn.

---

## 2.2. Thành phần `(11) CDN`

- **Phân loại trạng thái thực tế:** **`[CẤU HÌNH NGOÀI CODE / EDGE CLOUD]`**
- **Hạ tầng lựa chọn:** **Cloudflare Edge CDN** đứng trước cả ứng dụng chính (`campass.doantunanghy.dpdns.org`) lẫn kho đối tượng OCI Object Storage (`media.doantunanghy.dpdns.org` kết hợp Cloudflare URL Rewrite Rule viết lại đường dẫn thành `/n/<namespace>/b/campass-media/o/*` — `infra/oci-terraform/outputs.tf:L41-L49`, `ORACLE_CLOUD_DEPLOYMENT.md:L69-L81`). Ngoài ra mã nguồn vẫn giữ adapter tương thích cho **ImageKit CDN** (`ik.imagekit.io`) khi đặt `MEDIA_STORAGE_PROVIDER=imagekit` (`src/lib/imagekit-url.ts`, `src/modules/media/storage.ts`).
- **Cơ chế Điều khiển `Cache-Control` trong Code & Reverse Proxy:**
  1. **Tài nguyên Tĩnh Băm Phiên bản (`/_next/static/*`, `/images/*`, `/seed-items/*`):** Caddy gắn cứng `Cache-Control: public, max-age=31536000, immutable` (`deploy/oracle/Caddyfile:L67-L68`).
  2. **Ảnh Sản phẩm & Thumbnail WebP trên `campass-media`:** Khi server upload ảnh lên OCI Object Storage qua S3 SigV4, header `Cache-Control: public, max-age=31536000, immutable` được gắn ngay trên từng object (do mỗi ảnh mang UUID mới bất biến, không bao giờ ghi đè key cũ), cho phép Cloudflare Edge lưu đệm 1 năm và tiết kiệm 99% hạn mức 50.000 API requests/tháng của Oracle Always Free.
  3. **Ảnh Chia sẻ OpenGraph Động (`/items/:slug/opengraph-image`, `/bundles/:slug/opengraph-image`, `/u/:username/opengraph-image`):** `next.config.ts:L27-L32,L121-L133` gắn `Cache-Control: public, max-age=3600, s-maxage=86400, stale-while-revalidate=3600` (lưu tại CDN 24 giờ). Khi chủ tin sửa bài hoặc điểm uy tín thay đổi, hàm `generateMetadata` trên từng trang tự động đổi hậu tố `?v=<updatedAtTimestamp>` (`items/[slug]/page.tsx:L92,L103`, `bundles/[slug]/page.tsx:L35,L44`, `u/[username]/page.tsx:L37,L46`) để phá cache CDN ngay lập tức.
  4. **Gợi ý Tìm kiếm Nhanh (`/api/search/quick`):** Gắn `Cache-Control: public, s-maxage=30, stale-while-revalidate=120` cho các truy vấn công khai không chứa dữ liệu cá nhân (`src/app/api/search/quick/route.ts:L95,L113`), nhưng chuyển ngay sang `private, no-store` khi trả `429` và `no-store` khi trả `503` (`L76,L134`).
- **Cơ chế Chống Cache Nhầm Dữ liệu Riêng tư (Anti-Cache-Poisoning / Zero PII Leak giữa User A & User B):**
  - Toàn bộ các trang App Router của Next.js 16 có đọc `cookies()` / `connection()` (như `/items/[slug]`, `/search`, `/messages`, `/appointments/**`, `/dashboard/**`) tự động phát sinh `Cache-Control: private, no-cache, no-store, max-age=0, must-revalidate` từ tầng runtime Next.js, khiến Cloudflare Edge ở chế độ mặc định **bypass hoàn toàn HTML cache** đối với các trang động và phiên có cookie.
  - Mọi API nhạy cảm hoặc nội bộ đều khóa cứng header chống lưu đệm: `/admin*` (`Cache-Control: private, no-store` tại `src/proxy.ts:L126`), `/api/chat/conversations/[id]/messages` (`private, no-store, no-cache, must-revalidate` tại `route.ts:L10`), `/api/health`, `/api/internal/cron/*`, `/api/webhooks/telegram` (`no-store, max-age=0`), `/api/listings/[id]/view` (`private, no-store`).
  - Ở chiều ngược lại, các hàm `'use cache'` phía server (`src/lib/dal/cached-storefront.ts`) **không bao giờ nhận `userId` hay `cookies()` làm đối số**, nên vùng bộ đệm 128 MB chia sẻ nội bộ chỉ chứa duy nhất dữ liệu công khai của tin `ACTIVE`.

---

## 2.3. Thành phần `(2) Load Balancer` (Reverse Proxy / Edge Gateway)

- **Phân loại trạng thái thực tế:** **`[CÓ HẠ TẦNG ĐỘC LẬP]`** *(Container `campass-caddy` chạy Caddy 2 Alpine + Oracle L4 Network Load Balancer khai báo bằng Terraform, đứng sau lớp biên Cloudflare Proxy `[CẤU HÌNH NGOÀI CODE / EDGE CLOUD]`)*.
- **Chuỗi Định tuyến 3 Lớp Trước Mặt Next.js:**
  `Trình duyệt` → **(Lớp 2a) Cloudflare Edge Proxy (WAF / DDoS / TLS 1.3)** → **(Lớp 2b) Oracle Network Load Balancer (`campass-prod-nlb` — L4 TCP passthrough full line-rate, không bị giới hạn 10 Mbps như OCI Flexible LB, `is_preserve_source = true`)** (`infra/oci-terraform/compute.tf:L401-L477`) → **(Lớp 2c) Container `campass-caddy` (`caddy:2-alpine`)** (`deploy/oracle/Caddyfile:L1-L98`, `docker-compose.prod.yml:L125-L153`) → `http://web:3000`.
- **Giải mã HTTPS (TLS Termination) & Origin Cloaking Kép (Khóa Cứng Nguồn Vào):**
  1. *Khóa tầng mạng (Network Cloaking):* Máy chủ ARM Production mặc định đặt trong Private Subnet với `assign_public_ip = false` (`infra/oci-terraform/variables.tf:L96-L100`). Cả OCI Security Lists (`network.tf:L98-L193`) lẫn tường lửa UFW trên Ubuntu (`deploy/oracle/init-arm-vm.sh:L99-L117`) đều `deny incoming` mặc định và chỉ mở cổng TCP `80/443` cho đúng **15 dải IPv4 chính thức của Cloudflare** cùng nội mạng VCN `10.0.0.0/16` (phục vụ NLB probe `:80/healthz`).
  2. *Khóa tầng mật mã (Mutual TLS Origin Cloaking):* Giải mã TLS diễn ra tại Cloudflare Edge và tái mã hóa về Caddy bằng chứng chỉ Cloudflare Origin CA 15 năm. Quan trọng nhất, `deploy/oracle/Caddyfile:L48-L55` bật **`client_auth { mode require_and_verify }`** đối chiếu chứng chỉ gốc `/etc/caddy/certs/cloudflare-origin-pull-ca.pem`: kể cả khi kẻ tấn công quét trúng IP của NLB từ một mạng không bị tường lửa chặn, kết nối vẫn bị Caddy ngắt ngay trong pha bắt tay TLS trước khi chạm tới HTTP hay Next.js.
- **Cơ chế Trích xuất IP Thật Chống Giả mạo Header (`src/lib/client-ip.ts:L118-L176` & `Caddyfile:L13-L16,L86-L90`):**
  - Tại Caddy: Khai báo `trusted_proxies static private_ranges <15 dải Cloudflare IPv4>` và chuyển tiếp `CF-Connecting-IP`, `CF-Ray`, `X-Real-IP` xuống `web:3000`.
  - Tại ứng dụng Next.js (`resolveClientIp`): **Bác bỏ hoàn toàn `X-Forwarded-For` và `X-Real-IP`** (coi là không đáng tin cậy). Khi bật `TRUST_CLOUDFLARE_PROXY=true`, hàm chỉ chấp nhận `cf-connecting-ip` nếu đồng thời thỏa mãn 2 điều kiện: (1) có mặt header `cf-ray` hợp lệ (`1..128` ký tự), và (2) chuỗi IP vượt qua bộ phân tích cú pháp nghiêm ngặt `normalizeAndValidateIp` dùng `node:net.isIP` (hỗ trợ cắt port/zone index IPv6 hợp lệ).
  - Nếu thiếu hoặc không hợp lệ (trừ khi chạy trên Vercel có `x-vercel-forwarded-for` lấy hop cuối cùng), hàm trả về `'unknown'`. Đặc biệt, `buildActionIpRateLimitKey` (`src/lib/security/action-gateway.ts:L87-L94`) gom mọi request có `clientIp === 'unknown'` vào khóa hạn ngạch dùng chung `ip:unknown_fallback:<actionName>`, chặn đứng thủ đoạn xóa header để trốn Rate Limit.
- **Giới hạn Kích thước Request Body & Chặn Đường dẫn Nội bộ tại Cửa ngõ:**
  - Caddy khóa tổng dung lượng body tối đa **`12 MB`** (`request_body { max_size 12MB }` tại `Caddyfile:L77-L79`), bật nén `zstd gzip` (`L58`), xóa fingerprint `-Server`, `-X-Powered-By` (`L71-L74`) và chặn cứng mọi truy cập từ bên ngoài vào `/api/internal/cron/*` bằng `HTTP 403 Forbidden` (`L61-L64`).
  - Vào đến tầng ứng dụng, các cổng nhận file không đọc trọn bộ đệm bằng `request.formData()` ngay mà đọc qua `ReadableStream.getReader()` (`readBodyWithinLimit`) để hủy luồng ngay lập tức nếu vượt ngưỡng: **`544 KB`** cho `/api/media/upload` (ảnh WebP `<= 512 KB`, `src/app/api/media/upload/route.ts:L22,L47-L94`) và **`532 KB`** cho `/api/listings/analyze-photo` (ảnh `<= 500 KB`, `src/app/api/listings/analyze-photo/route.ts:L16,L32-L79`). Các Server Actions chịu giới hạn mặc định `1 MB` của Next.js.
  - Rate Limiting không đặt ở Caddyfile (để tránh chặn nhầm cả ký túc xá dùng chung 1 IP CGNAT) mà được giao cho Cloudflare WAF ở biên ngoài cùng và hệ thống Rate Limit 2 tầng CGNAT-aware (tách hạn ngạch `userId` thấp, hạn ngạch `IP` cao gấp 8–12 lần) bên trong `(3)`.

---

## 2.4. Thành phần `(3) Web app servers`

- **Phân loại trạng thái thực tế:** **`[CÓ HẠ TẦNG ĐỘC LẬP]`**
- **Hạ tầng & Đóng gói Container (`Dockerfile:L1-L109`, `deploy/oracle/docker-compose.prod.yml:L85-L124`):**
  - Đóng gói Multi-stage 3 bước trên nền `node:22-alpine` (biên dịch đa kiến trúc `linux/amd64` và `linux/arm64` cho chip Ampere A1).
  - Build Next.js `16.5.1` ở chế độ **`output: 'standalone'`** (`BUILD_STANDALONE=1`), chủ động xóa mọi file `.env*` lọt vào `.next/standalone` và sao chép tường minh thư viện native `sharp` / `@img` cùng font tiếng Việt `src/assets/fonts` và thư mục `src/db/migrations` (`Dockerfile:L70-L101`).
  - Thực thi dưới tài khoản **non-root `nextjs` (`uid 1001`, `gid 1001`)** (`Dockerfile:L90-L103`), giới hạn cgroup RAM **`4 GB`** với trần V8 Old Space `--max-old-space-size=3072` (`docker-compose.prod.yml:L98,L120`), nối vào cả 2 mạng Docker (`campass_db_internal` để gọi Postgres và `campass_egress` để nhận traffic từ Caddy / gọi Supabase, Turnstile, SMTP, OCI S3).
  - Cô lập đặc quyền môi trường: `docker-compose.prod.yml:L100-L106` ghi đè rỗng `POSTGRES_SUPERUSER_PASSWORD=""`, `CAMPASS_MIGRATOR_PASSWORD=""`, `DATABASE_MIGRATOR_URL=""` để tiến trình web chỉ nắm giữ tài khoản ít đặc quyền `campass_runtime`.
  - Xử lý tín hiệu tắt máy (`SIGTERM` / `SIGINT`): `Dockerfile:L109` chạy trực tiếp `CMD ["node", "server.js"]`; tại tầng DB (`src/db/index.ts:L197-L198,L296-L297`), tiến trình đăng ký `process.once('SIGTERM', ...)` và `process.once('SIGINT', ...)` để đóng êm ái pool kết nối PostgreSQL / PGlite khi container dừng. *(Lưu ý nhỏ: chưa dùng `tini`/`--init` và chưa gọi `server.close()` tùy chỉnh cho HTTP server của Next standalone, nên Docker sẽ chờ các request đang chạy hoặc hết `stop_grace_period` 10s mặc định).*

- **Giải phẫu Đường ống Xử lý Request & Server Actions Đi Vào `(3)` (Từ Ngoài Vào Trong):**
  1. **Lớp 1 — HTTP Security Headers (`next.config.ts:L111-L120` → `src/lib/security-headers.ts:L26-L124`):**
     Áp dụng trên `/(.*)`: `Content-Security-Policy` (khóa `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`, loại bỏ hoàn toàn `'unsafe-eval'` trên Production HTTPS, cho phép `'unsafe-inline'` cho hydration scripts/styles của Next.js và whitelist đúng domain Cloudflare Turnstile, Supabase, ImageKit/OCI Media CDN, Sentry), `Strict-Transport-Security` (2 năm + `includeSubDomains; preload`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Cross-Origin-Opener-Policy: same-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=(self), payment=()`.
  2. **Lớp 2 — Biên Định tuyến `src/proxy.ts` (`L30-L144`, áp dụng cho Page Navigations):**
     Kiểm tra chống bypass host `*.vercel.app` → Cho khách vãng lai không có cookie `sb-*` trên trang công khai đi thẳng trong `0ms` → Làm tươi phiên `@supabase/ssr` hoặc xác minh HMAC `campass_local_session` → Chặn 7 nhóm route tài khoản/admin chuyển hướng về `/login?next=...` → Gắn `Cache-Control: private, no-store` & `X-Robots-Tag: noindex, nofollow` cho `/admin*`.
  3. **Lớp 3 — Cổng Thống nhất `ActionGateway` cho 100% Server Actions (`src/lib/security/action-gateway.ts:L128-L280`):**
     Ngoài cơ chế kiểm tra khớp `Origin` == `Host` chống CSRF mặc định của Next.js Server Actions, mọi hàm trong `src/actions/*.actions.ts` (được cưỡng chế 100% bằng AST Gate `scripts/verify-security-ast.ts`) đều đi qua **đúng thứ tự 7 trạm kiểm soát**:
     - *Trạm 3.1 (`resolveRequestEdgeSecurity`, `L96-L120`):* Kiểm tra Origin bypass và trích xuất `clientIp` chống giả mạo qua `extractClientIp`.
     - *Trạm 3.2 (Tier-1 RAM Flood Shield, `L147-L157`):* Gọi `peekRateLimitMemoryShield(ipRlKey)` kiểm tra trên RAM trong `0ms` — nếu IP đang trong thời gian bị phạt Rate Limit, từ chối ngay lập tức mà **không tốn bất kỳ kết nối PostgreSQL hay lượt gọi Supabase nào**.
     - *Trạm 3.3 (Session & Fresh DB Auth/RBAC Guard, `L159-L191`):* Gọi `requireUser()` hoặc `requireRole(allowedRoles)` (`src/lib/dal/auth.ts:L101-L253`, có bọc `React.cache()`), truy vấn trực tiếp bảng `public.users` xác nhận hồ sơ tồn tại, `deleted_at IS NULL`, `is_banned = false`, tính tuổi động `ageTier !== 'UNDER_16'` và đối chiếu `role`, đồng thời lọc bỏ cột nhạy cảm `phoneEncrypted` ra khỏi `AuthenticatedDalUser`. Sau khi có `user.id`, kiểm tra tiếp `peekRateLimitMemoryShield(userRlKey)` trên RAM.
     - *Trạm 3.4 (CPU-First Zod Schema & Idempotency Format Check, `L194-L216`):* Parse `schema.safeParse(rawInput)` và định dạng `idempotencyKey` (`6..128` ký tự `^[A-Za-z0-9:_-]+$`) ngay trên CPU trước khi ghi xuống bảng `rate_limits` của DB.
     - *Trạm 3.5 (Tier-2 CGNAT-Aware Atomic SQL Rate Limit, `L218-L247`):* Gọi `consumeRateLimit` ghi/tăng bộ đếm nguyên tử trong PostgreSQL cho cả khóa `user` và khóa `ip` (bao gồm khóa dự phòng `ip:unknown_fallback:*`).
     - *Trạm 3.6 (Cloudflare Turnstile Verification, `L250-L264`):* Với các action bật `requireTurnstile: true`, gọi `verifyCloudflareTurnstileToken` tới `challenges.cloudflare.com/turnstile/v0/siteverify` với `AbortSignal.timeout(3500)` (chế độ **fail-closed** trên Production).
     - *Trạm 3.7 (Domain Service Execution & Zero-PII Error Masking, `L267-L279`):* Chạy hàm nghiệp vụ trong `src/modules/<domain>`. Mọi ngoại lệ chưa bắt được đều bị chặn tại khối `catch`, gửi lên `captureServerException` (đã qua bộ cạo sạch PII của `src/lib/sentry.ts`) và chỉ trả về thông điệp chung `"Không thể thực hiện yêu cầu lúc này. Vui lòng thử lại sau."` (`INTERNAL_ERROR`), không bao giờ làm lộ stack trace hay câu lệnh SQL ra trình duyệt.
  4. **Đường ống song song cho 13 API Routes (`src/app/api/**/route.ts`):** Tự thực hiện `requireUser()` / xác thực `timingSafeEqual` cho `CRON_SECRET` / `HEALTHCHECK_SECRET` / `TELEGRAM_WEBHOOK_SECRET`, kiểm tra giới hạn stream byte, Rate Limit (RAM hoặc SQL) và bọc `metric(...)` + `captureServerException(...)`. *(Lưu ý trung thực: Hệ thống chưa sinh header `x-request-id` riêng trên từng response ở `proxy.ts` hay `action-gateway.ts`, chỉ tận dụng `cf-ray` từ Cloudflare trong `/api/health` và gắn tag `action`/`route`/`stage` khi đẩy lỗi sang Sentry).*

- **Kiểm chứng Cơ chế Validate Biến môi trường (`src/lib/env.ts:L32-L355`) & Healthcheck (`/api/health`):**
  - `serverEnvSchema` kiểm tra chặt chẽ toàn bộ 38 biến môi trường bằng Zod kèm `.superRefine` chéo (ép đủ bộ khóa S3 khi `MEDIA_STORAGE_PROVIDER=oci_s3`, ép đủ thông tin SMTP/API key tương ứng với `EMAIL_MODE`, ép `ENCRYPTION_KEY_V1_HEX` đủ 64 ký tự hex, và ép bắt buộc có cặp khóa `TURNSTILE_*` trên Production runtime thực). Ngoài ra `Dockerfile:L58-L68` kiểm tra Fail-Closed ngay lúc `docker build` nếu thiếu `https://` cho `NEXT_PUBLIC_APP_URL` hoặc `NEXT_PUBLIC_SUPABASE_URL`. Tuy nhiên ở lúc boot container, `getEnv()` được khởi tạo theo kiểu **Lazy Singleton** ở request đầu tiên (như cú gọi Docker `HEALTHCHECK` đầu tiên vào `/api/health`) thay vì gọi sớm trong `src/instrumentation.ts`.
  - **Giải phẫu `/api/health` (`src/app/api/health/route.ts:L35-L140`):**
    - *Chế độ Liveness mặc định (`GET /api/health` — dùng cho Docker container healthcheck & Caddy `health_uri` mỗi 15–20s):* Gọi `getEnv()` kiểm tra cấu hình hợp lệ và trả nhanh `HTTP 200 {"ok":true,"status":"ok","timestamp":"..."}` với `0` truy vấn DB để không đốt CPU Postgres.
    - *Chế độ Readiness sâu (`GET /api/health?deep=1` — dùng cho post-deploy gate và máy giám sát AMD Micro mỗi 2 phút):* Thực thi `probeDatabaseHealth()` (`SELECT 1` trên PostgreSQL) đo `latencyMs` và trả `HTTP 503` nếu DB sập. Có chốt chống DoS `30 giây` cooldown cho các lượt gọi `?deep=1` không đính kèm header `x-health-secret` (`L56-L64`); khi gửi kèm `x-health-secret` hợp lệ (so khớp `crypto.timingSafeEqual` trên digest SHA-256 + độ dài byte, tuyệt đối không nhận qua query string `?token=...`), API mới mở khóa báo cáo chi tiết về `edge`, `database`, `emailMode`, `mediaStorageProvider`, `featureFlags` và `telemetry` snapshot.


---

# CHƯƠNG 3: GIẢI PHẪU LÕI DỮ LIỆU, BỘ ĐỆM, HÀNG ĐỢI & TÌM KIẾM — `(4)` ĐẾN `(7)` (CHECKPOINT 2)

Chương này mổ xẻ 4 thành phần quyết định tính toàn vẹn giao dịch, tốc độ truy xuất và khả năng xử lý bất đồng bộ của CamPass: **`(4) Database`**, **`(5) Caching service`**, **`(6a) Job Queue` + `(6b) Job servers`**, và **`(7) Full text search service`**. Toàn bộ nhận định dưới đây được trích xuất trực tiếp từ mã nguồn thực thi, cấu hình container và 13 tệp SQL migrations.

---

## 3.1. Thành phần `(4) Database`

- **Phân loại trạng thái thực tế:** **`[CÓ HẠ TẦNG ĐỘC LẬP]`**
- **Hạ tầng & Công nghệ lựa chọn:**
  - **Engine & Triển khai Production:** Container độc lập `campass-postgres` chạy **`postgres:16-alpine`** trên máy chủ ARM64 Oracle Cloud (`deploy/oracle/docker-compose.prod.yml:L57-L87`), lưu dữ liệu bền vững trên Docker volume `pg_data` gắn với OCI Block Volume.
  - **Cô lập mạng & Tinh chỉnh tài nguyên:**
    - Cổng `5432` **không mở ra host hay Internet** (`0` khai báo `ports:` trong `docker-compose.prod.yml:L57-L87`); container chỉ gắn vào mạng nội bộ `campass_db_internal` (`internal: true`, `docker-compose.prod.yml:L182-L185`).
    - Giới hạn cgroup container `mem_limit: 4g` (`docker-compose.prod.yml:L72`). Tệp `deploy/oracle/postgres/postgresql.conf:L1-L48` tinh chỉnh khớp cấu hình VM: `listen_addresses = '*'`, `max_connections = 40`, `shared_buffers = 1024MB`, `effective_cache_size = 3072MB`, `work_mem = 8MB`, `maintenance_work_mem = 128MB`, `wal_buffers = 16MB`, `min_wal_size = 256MB`, `max_wal_size = 1024MB`, `checkpoint_completion_target = 0.9`, `random_page_cost = 1.1` (tối ưu NVMe/SSD), `effective_io_concurrency = 200`, `synchronous_commit = on` (bảo toàn 100% giao dịch tài chính/lịch hẹn khi sập điện), `autovacuum_vacuum_scale_factor = 0.05`, `autovacuum_analyze_scale_factor = 0.02`, `timezone = 'UTC'`, `lc_messages = 'C'`.
    - **Phân tách 3 tầng đặc quyền DB (3-Tier Least-Privilege Roles):** Script khởi tạo `deploy/oracle/postgres/ensure-least-privilege-roles.sh:L22-L120` kết hợp migration `src/db/migrations/0013_kernel_hardening_indexes_and_audit.sql:L551-L639` tách rời:
      1. `campass_pg_admin` (Superuser chỉ dùng cho quản trị/sao lưu nội bộ).
      2. `campass_migrator` (`NOSUPERUSER NOCREATEDB NOCREATEROLE`, sở hữu schema DDL để chạy `run-migrations.mjs`).
      3. `campass_runtime` (`NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`, bị khóa `ALTER ROLE campass_runtime SET statement_timeout = '15s'` chống truy vấn treo làm cạn pool, bị tước quyền DDL và bị chặn sửa/xóa trên các bảng sổ cái bất biến `camcoin_ledger_entries`, `moderation_audit_logs`).
  - **Driver, ORM & Chế độ Kiểm thử:** Dùng **`postgres` (`postgres.js` v3.4.8)** kết hợp **`drizzle-orm` (v0.45.1)** (`src/db/index.ts:L1-L398`). Khi chạy Unit/Integration Test không có daemon PostgreSQL (`DATABASE_URL` bắt đầu bằng `pglite://` hoặc `memory://`), tầng DB tự động chuyển sang **`@electric-sql/pglite` (v0.3.15)** biên dịch WebAssembly PostgreSQL ngay trong tiến trình và tự nạp trọn bộ 13 file SQL migrations qua `src/db/ensure-ready.ts:L1-L135`.

- **Giải phẫu Cơ chế Xử lý Cốt lõi Bên Trong:**
  1. **Quản lý Connection Pool & Chống rò rỉ kết nối (`src/db/index.ts:L42-L54,L247-L396`):**
     - Lưu singleton trên `globalThis.__campassPgClient` và `globalThis.__campassDrizzleDb` để không nhân bản pool khi Next.js Hot-Reload hoặc gọi chéo nhiều module.
     - Tự động nhận diện chế độ kết nối qua `isTransactionPoolerConnectionString(connectionString)` (`L247-L265`):
       - **Nối trực tiếp PostgreSQL nội bộ (`:5432` trên VM Production):** Đặt `max: 15` kết nối/tiến trình (an toàn tuyệt đối dưới trần `max_connections = 40` của Postgres, chừa 25 slot cho `campass-cron-worker`, `pg_dump` và kết nối bảo trì), `idle_timeout: 20` giây, `connect_timeout: 10` giây, bật **`prepare: true`** để tận dụng Server-Side Prepared Statements tăng tốc lặp truy vấn.
       - **Nối qua PgBouncer / Supabase Transaction Pooler (`:6543` hoặc `?pgbouncer=true`):** Hạ `max: 10` và tự động tắt **`prepare: false`** để không gặp lỗi `prepared statement already exists` khi đổi backend connection.
     - Đăng ký `process.once('SIGTERM', closePg)` và `process.once('SIGINT', closePg)` (`L296-L297`) gọi `client.end({ timeout: 5 })` giải phóng sạch socket TCP về cho PostgreSQL.

  2. **Kiểu dữ liệu Tiền tệ, Điểm số & Thời gian (`src/db/schema.ts`):**
     - **Tiền tệ & Số dư điểm tuyệt đối không dùng `float`/`real`:** Mọi cột giá tiền VNĐ (`listings.price_vnd`, `listings.original_price_vnd`, `listings.auto_accept_floor_price_vnd`, `price_offers.offered_price_vnd`, `meetup_appointments.agreed_reference_price_vnd`, `wanted_requests.max_budget_vnd`) và sổ cái điểm cộng đồng (`users.camcoin_balance`, `users.camcoin_staked`, `meetup_appointments.staked_camcoin_each`, `camcoin_ledger_entries.delta_available`, `delta_staked`, `balance_after`) đều lưu kiểu số nguyên **`integer`** (đơn vị đồng hoặc xu CamCoin nguyên, kèm ràng buộc `CHECK >= 0`).
     - **Nhiệt độ uy tín (`users.manner_temp_celsius`):** Lưu kiểu thập phân chính xác cố định **`numeric(4, 1)`** (mặc định `36.5`, khóa biên `CHECK (manner_temp_celsius >= 0 AND manner_temp_celsius <= 99.9)`).
     - **Thời gian:** 100% cột thời điểm sự kiện dùng **`timestamp with time zone` (`timestamptz`)** chuẩn hóa ở múi giờ `UTC` ngay từ cấu hình `postgresql.conf:L43` (`timezone = 'UTC'`); chỉ riêng `users.date_of_birth` dùng kiểu `date` (`YYYY-MM-DD`) để tính tuổi pháp lý theo múi giờ Việt Nam.

  3. **Kiểm soát Đồng thời, Hiến pháp Thứ tự Khóa Chống Deadlock & Bất biến Cấp Kernel:**
     - **Chiến lược chủ đạo:** Dự án **không sử dụng cột `version` (Optimistic Concurrency Control)** trên bất kỳ bảng nào. Thay vào đó, toàn bộ luồng tranh chấp cao được bảo vệ bằng **3 lớp phòng thủ bi quan & hạt nhân DB**:
       - *Lớp A — Pessimistic Row-Level Locking (`SELECT ... FOR UPDATE` & `FOR UPDATE SKIP LOCKED`) tuân thủ Hiến pháp Thứ tự Khóa Toàn cục (Global Lock Hierarchy):*
         Để triệt tiêu nguy cơ Deadlock vòng tròn (`Tx1` giữ `A` chờ `B`, `Tx2` giữ `B` chờ `A`), mã nguồn áp đặt thứ tự khóa cứng nhắc từ trên xuống dưới và sắp xếp tăng dần theo khóa chính UUID (`ORDER BY id ASC`) khi khóa nhiều dòng cùng bảng:
         $$\texttt{meetup\_appointments (id ASC)} \longrightarrow \texttt{listings (id ASC)} \longrightarrow \texttt{price\_offers / giveaway\_claims} \longrightarrow \texttt{users (UUID sort ASC)}$$
         Bằng chứng thực thi nhất quán xuyên suốt mã nguồn:
         - Tạo/sửa Combo nhiều món: `src/modules/bundles/service.ts:L192-L207` khóa mảng `listings` theo `.orderBy(asc(listings.id)).for('update')`.
         - Chốt giữ đồ tặng 0đ Flash-Drop / Boost tin CamCoin: Khóa `listings` (`FOR UPDATE`) trước → khóa `users` (`FOR UPDATE`) sau (`src/modules/catalog/giveaway-flash.ts:L178-L208`, `src/modules/camcoin/service.ts:L129-L162`).
         - Phản hồi trả giá: Khóa `listings` (`FOR UPDATE`) trước → khóa `price_offers` (`FOR UPDATE`) sau (`src/modules/catalog/offers.ts:L410-L462`).
         - Thu giữ/hoàn cọc CamCoin giữa người mua và người bán: Sắp xếp `[buyerId, sellerId].sort()` theo thứ tự từ điển UUID tăng dần rồi mới `FOR UPDATE` (`src/modules/camcoin/service.ts:L400-L435`, `0013_kernel_hardening_indexes_and_audit.sql:L341-L348`).
         - Kiểm duyệt viên gỡ tin vi phạm hoặc khóa tài khoản đang có lịch hẹn treo: Khóa `(1) meetup_appointments ORDER BY id ASC FOR UPDATE` → `(2) listings ORDER BY id ASC FOR UPDATE` → `(3) users (gom actor + target + đối tác hoàn cọc + active ADMIN, loại trùng) ORDER BY id ASC FOR UPDATE` (`src/modules/moderation/service.ts:L224-L265,L800-L845`).
         - Stored procedure dọn lịch hẹn quá hạn `campass_expire_stale_appointments`: Khóa lô 100 `meetup_appointments` (`ORDER BY id ASC FOR UPDATE SKIP LOCKED`) → khóa tất cả `listings` liên quan (`ORDER BY id ASC FOR UPDATE`) → khóa tất cả `users` liên quan (`ORDER BY id ASC FOR UPDATE`) (`0013_kernel_hardening_indexes_and_audit.sql:L217-L269`).
       - *Lớp B — Partial Unique Indexes & Ràng buộc CHECK cấp PostgreSQL (`src/db/schema.ts` & `0001..0013.sql`):*
         Ngay cả khi có lỗi logic ở tầng ứng dụng, PostgreSQL vẫn chặn cứng ở mức chỉ mục vật lý:
         - `uq_appointments_one_confirmed_per_listing`: Mỗi món đồ chỉ có tối đa **1** lịch hẹn ở trạng thái `CONFIRMED_RESERVED` tại mọi thời điểm.
         - `uq_appointments_one_pending_per_buyer_listing`: Mỗi cặp `(listing_id, buyer_id)` chỉ có tối đa **1** lịch hẹn `PENDING_ACCEPT`.
         - `uq_price_offers_one_pending_per_buyer_listing`: Mỗi người mua chỉ có tối đa **1** lời trả giá `PENDING` trên một món đồ.
         - `uq_giveaway_claims_one_holding_per_listing`: Mỗi món tặng 0đ chỉ có tối đa **1** người giữ chỗ `HOLDING` trong 15 phút (`0011_phase_e4_giveaway_flash_claims.sql:L24-L26`).
         - `chk_users_camcoin_non_negative` (`camcoin_balance >= 0 AND camcoin_staked >= 0`), `chk_listings_giveaway_price` (`NOT is_giveaway OR price_vnd = 0`).
       - *Lớp C — 5 Trigger Bất biến Hạt nhân (`0007`, `0013`):* Cưỡng chế máy trạng thái hợp lệ cho `listings` (`trg_listings_enforce_status_transition`) và `meetup_appointments` (`trg_appointments_enforce_status_transition`), đồng thời chặn tuyệt đối lệnh `UPDATE`/`DELETE` trên 2 bảng kiểm toán `camcoin_ledger_entries` và `moderation_audit_logs`.

  4. **Kiểm định Hiệu năng Truy vấn, Chống N+1 Query & Độ phủ Composite Index:**
     - **Không mắc lỗi N+1 Query ở toàn bộ 3 luồng danh sách nặng nhất:**
       - *Luồng Tìm kiếm & Trang chủ (`src/modules/search/service.ts:L655-L785`):* Gộp `listings INNER JOIN users INNER JOIN categories INNER JOIN hanoi_landmarks` trong **1 câu SQL duy nhất**, lấy luôn mảng JSONB `listings.images` để dựng ảnh bìa mà không cần truy vấn phụ sang bảng `media_assets`.
       - *Luồng Kệ Combo Chuyển Trọ (`src/modules/bundles/service.ts:L1065-L1195`):* Thực hiện đúng **hằng số 3 câu SQL** bất kể có 5 hay 50 Combo: (1) Lấy danh sách đầu mục `listing_bundles` kèm `users` và `hanoi_landmarks`; (2) Chạy song song `Promise.all` gồm 1 câu `GROUP BY bundle_id` tính tổng số món / số món còn `ACTIVE` / tổng giá tham khảo còn lại, và 1 câu Window Function `ROW_NUMBER() OVER (PARTITION BY bundle_id ORDER BY CASE WHEN status = 'ACTIVE' THEN 0 ELSE 1 END, created_at ASC) <= 4` lấy tối đa 4 món preview đầu tiên của mỗi Combo.
       - *Luồng Hộp thư Chat (`src/modules/messaging/service.ts:L1044-L1190`):* Thực hiện đúng **hằng số 3 câu SQL** cho 20 hội thoại: (1) Lấy `conversations INNER JOIN listings`; (2) Chạy song song 1 câu `inArray(users.id, counterpartyIds)` và 1 câu `SELECT DISTINCT ON (conversation_id) ... FROM public.messages WHERE conversation_id IN (...) ORDER BY conversation_id, created_at DESC, id DESC` (`L1068-L1077`) — không bao giờ lặp `SELECT` tin nhắn cuối trong vòng `for`.
     - **Độ phủ Composite & Partial Indexes (`src/db/schema.ts`, `0008`, `0010`, `0013`):** Các mệnh đề lọc/sắp xếp nóng nhất đều có Partial Composite Index khớp đúng thứ tự cột:
       - `idx_listings_active_district_created` (`hanoi_district, created_at DESC, id DESC WHERE status = 'ACTIVE' AND deleted_at IS NULL`)
       - `idx_listings_active_boosted_created` (`boosted_until DESC, created_at DESC, id DESC WHERE status = 'ACTIVE' AND deleted_at IS NULL`)
       - `idx_listings_active_price_created` (`price_vnd ASC, created_at DESC, id DESC WHERE status = 'ACTIVE' AND deleted_at IS NULL`)
       - `idx_messages_conv_created_id` (`conversation_id, created_at DESC, id DESC` — phục vụ cả `DISTINCT ON` lẫn Delta Polling `(created_at, id)`)
       - `idx_outbox_pending_poll` (`next_retry_at ASC, created_at ASC WHERE status IN ('PENDING', 'PROCESSING')`).

  5. **Mã hóa Cấp trường Dữ liệu (`AES-256-GCM` + AAD + Key Rotation) & Blind Index (`src/lib/crypto.ts:L1-L330`):**
     - **Cơ chế mã hóa trường nhạy cảm:** SĐT người dùng (`users.phone_encrypted`), Số tài khoản ngân hàng nhận VietQR (`users.payout_bank_account_encrypted`) và Mã PIN bàn giao 6 số (`meetup_appointments.handover_pin_encrypted`) được mã hóa ở tầng Node.js trước khi ghi xuống PostgreSQL bằng thuật toán **`AES-256-GCM`** (IV ngẫu nhiên `12 bytes` sinh mới mỗi lần mã hóa + AuthTag `16 bytes`), định dạng chuỗi lưu DB: `<v1|v2>:<iv_24hex>:<tag_32hex>:<cipher_hex>` (`src/lib/crypto.ts:L99-L129`).
     - **Chống tráo cột bản mã bằng Contextual AAD (Additional Authenticated Data):** Module `crypto.ts:L71-L85` sinh chuỗi AAD trói chặt bản mã vào đúng chủ thể và đúng cột:
       - SĐT: `user:<userId>:phone` (`buildUserPhoneAad`)
       - STK Ngân hàng: `user:<userId>:bank_account` (`buildUserBankAccountAad`)
       - Mã PIN bàn giao: `appointment:<appointmentId>:handover_pin` (`buildAppointmentHandoverPinAad`)
       Nếu kẻ tấn công có quyền ghi DB copy chuỗi `phone_encrypted` của User A dán sang dòng của User B để lừa hệ thống giải mã hộ, `decipher.final()` sẽ ném lỗi xác thực GCM ngay lập tức.
     - **Xoay khóa không gián đoạn (Zero-Downtime Key Rotation):** Khi cấu hình thêm `ENCRYPTION_KEY_V2_HEX` cạnh `ENCRYPTION_KEY_V1_HEX`, mọi bản ghi mới tự động mã hóa bằng khóa `v2` (`crypto.ts:L109`), trong khi các bản ghi `v1:` cũ vẫn giải mã bình thường và có hàm `rotateEncryptedPayloadToV2` (`crypto.ts:L221-L239`) để nâng cấp dần.
     - **Blind Index & Băm một chiều có khóa (`HMAC-SHA256` + HKDF Domain Separation):**
       - Bảng `edu_verification_tombstones` lưu `email_hmac_sha256` (`hmacSha256Hex` với khóa riêng `EDU_TOMBSTONE_HMAC_SECRET`, hoặc dẫn xuất HKDF-SHA256 tách miền `'campass:edu-tombstone-hmac:v1'` từ `ENCRYPTION_KEY_V1_HEX`, `crypto.ts:L55-L68,L286-L295`) để kiểm tra chống dùng lại email `.edu.vn` đã nhận thưởng/đã xóa tài khoản mà **không cần lưu plaintext email sinh viên của tài khoản đã xóa**.
       - Mã OTP `.edu.vn` lưu `otp_hash` (`HMAC-SHA256`), địa chỉ IP kiểm toán lưu `ip_hash` (`HMAC-SHA256`).
     - **Phát hiện Lỗi Lệch AAD Thực Tế Giữa Lúc Ghi và Lúc Đọc Trên Trang Hồ Sơ (`/dashboard/profile`):**
       - Khi người dùng khai báo hoặc cập nhật SĐT ở `completeOnboardingForIdentity` (`src/modules/identity/service.ts:L169-L171`) và `updateUserProfileForUser` (`src/modules/identity/service.ts:L321-L323`), hệ thống mã hóa SĐT **CÓ gắn AAD** `{ aad: buildUserPhoneAad(userId) }`.
       - Khi mở khóa SĐT đối tác ở trang chi tiết lịch hẹn (`src/modules/appointments/service.ts:L1458`), code truyền đúng `{ aad: buildUserPhoneAad(cp.id) }` nên giải mã thành công.
       - **Tuy nhiên**, tại trang Hồ sơ cá nhân `DashboardProfilePage` (`src/app/(account)/dashboard/profile/page.tsx:L40-L48`), code lại gọi `decryptSensitiveText(profile.phoneEncrypted)` **KHÔNG truyền tham số `{ aad: buildUserPhoneAad(profile.id) }`**! Hệ quả là phép kiểm tra AuthTag của AES-256-GCM luôn thất bại với mọi SĐT gắn AAD, nhảy vào khối `catch` ở dòng `L45-L47` và luôn hiển thị `maskedPhone = '***'` thay vì số điện thoại che mờ kiểu `098***123` cho chính chủ tài khoản!

---

## 3.2. Thành phần `(5) Caching service`

- **Phân loại trạng thái thực tế:** **`[GỘP THÔNG MINH (CONSOLIDATED)]`**
- **Sự thật hạ tầng lựa chọn:**
  - Dự án **KHÔNG có máy chủ Redis, Valkey hay Memcached riêng** (và không cài bất kỳ thư viện `ioredis` / `@upstash/redis` nào trong `package.json`).
  - Toàn bộ tầng bộ đệm được **gộp vào RAM của tiến trình Node.js `(3) Web App`** thông qua **3 lớp bộ nhớ nội bộ**:
    1. **Next.js 16 Cache Components (`'use cache'` + `cacheTag` + `cacheLife`)**: Kích hoạt qua `cacheComponents: true` và khóa trần RAM **`cacheMaxMemorySize: 128 * 1024 * 1024` (128 MB)** trong `next.config.ts:L17-L20`.
    2. **Per-Request Memoization (`React.cache()`)**: Gộp các truy vấn trùng lặp trong phạm vi 1 HTTP Request / RSC Render Tree (`requireUser`/`getOptionalUser` tại `src/lib/dal/auth.ts:L71`, `getCachedPublicListingDetailBySlug` tại `src/lib/dal/cached-storefront.ts:L768`, `getCachedPublicBundleBySlug` tại `L821`).
    3. **In-Memory Bounded `Map` trên V8 Heap**: Dùng cho các bộ đếm tốc độ cao (Tier-1 Flood Shield `defaultMemoryFloodShield` tối đa `20.000` khóa tại `src/lib/rate-limit.ts:L12-L90`; bộ chặn spam Gợi ý tìm kiếm nhanh `quickSearchRamRateMap` tối đa `10.000` khóa tại `src/app/api/search/quick/route.ts:L15-L53`; bộ chặn spam Chat Delta Polling `chatPollMemoryMap` tối đa `20.000` khóa tại `src/modules/messaging/service.ts:L835-L885`; biến cờ cooldown 30 giây `lastUnauthenticatedDeepProbeAtMs` tại `src/app/api/health/route.ts:L15`).

- **Bảng Danh Mục Toàn Bộ Dữ Liệu Đang Được Cache, Cấu trúc Key/Tag & TTL Thực Tế:**

| Nhóm dữ liệu được Cache | Nơi khai báo | Cơ chế lưu & Profile TTL (`cacheLife`) | Cấu trúc Cache Tag / Key |
| :--- | :--- | :--- | :--- |
| Danh mục hàng hóa (`categories`) & Địa mốc Hà Nội (`hanoi_landmarks`) | `src/lib/dal/cached-storefront.ts:L104-L168` | `'use cache'` — `cacheLife('days')` (mặc định Next.js: `stale: 5m`, `revalidate: 1 ngày`, `expire: 7 ngày`) | Tags: `'categories'`, `'landmarks'` |
| Kệ trang chủ: Combo đang mở, Giáo trình có sẵn, Tin đăng mới nhất | `cached-storefront.ts:L170-L448` | `'use cache'` — `cacheLife('minutes')` (mặc định Next.js: `stale: 5m`, `revalidate: 1 phút`, `expire: 1 giờ`) | Tags: `'home-storefront'`, `'bundles-feed'` / `'listings-feed'` / `'book-swap-feed'` |
| Kết quả Tìm kiếm công khai (`getCachedPublicSearchFeed`) | `cached-storefront.ts:L450-L530` | `'use cache'` — `cacheLife('minutes')` (chỉ cache trang đầu không truyền `cursor` và không phải người dùng `MINOR_16_17` có bộ lọc riêng) | Tag: `'listings-feed'` (khóa hàm tự động băm từ chuỗi tham số lọc chuẩn hóa) |
| Chi tiết Món đồ lẻ (`/items/[slug]`) & Món liên quan cùng quận | `cached-storefront.ts:L532-L775` | `'use cache'` — `cacheLife('minutes')` + bọc ngoài bởi `React.cache()` để `generateMetadata` và `ItemDetailPage` dùng chung 1 lần đọc | Tags: `'listings-feed'`, `'listing:slug:<slug>'` |
| Danh sách Kệ Combo (`/bundles`) & Chi tiết Combo (`/bundles/[slug]`) | `cached-storefront.ts:L777-L855` | `'use cache'` — `cacheLife('minutes')` + `React.cache()` cho trang chi tiết | Tags: `'bundles-feed'`, `'bundle:slug:<slug>'` |
| Trang Sàn Đổi Giáo Trình (`/book-swap`) & Bảng Cần Mua (`/wanted`) | `cached-storefront.ts:L857-L1025` | `'use cache'` — `cacheLife('minutes')` | Tags: `'book-swap-feed'`, `'listings-feed'`, `'wanted-feed'` |
| Hồ sơ Cửa hàng Công khai (`/u/[username]`) | `cached-storefront.ts:L1027-L1123` | `'use cache'` — `cacheLife('minutes')` | Tags: `'user:public:<username_lower>'`, `'listings-feed'`, `'bundles-feed'` |
| Bộ đếm Chống ngập Rate Limit / Chat Poll / Quick Search | `rate-limit.ts:L12`, `quick/route.ts:L15`, `messaging/service.ts:L835` | `Map<string, WindowEntry>` trên RAM V8 | Key: `ip:<action>:<ip>`, `user:<action>:<uid>`, `quick_search:<uid_or_ip>`, `chat_poll:<uid>:<convId>` (TTL `10s` – `15 phút`) |

- **Cơ chế Xóa / Làm mới Cache (`src/lib/cache.ts:L1-L146` & `src/lib/dal/cache-targets.ts:L1-L170`):**
  - Hệ thống phân tách rất chuẩn xác 2 hàm xóa cache theo ngữ cảnh thực thi của Next.js 16:
    1. **`updateStorefrontCacheTags(target)` (`src/lib/cache.ts:L96-L105`) — Dành cho Server Actions:** Gọi `updateTag(tag)` của Next.js 16 để xóa ngay lập tức (expire immediately) phục vụ **Read-Your-Own-Writes** (người bán vừa bấm sửa giá/ẩn tin chuyển trang sẽ thấy dữ liệu mới ngay).
    2. **`invalidateListingCaches(slug, extraTarget)` (`src/lib/cache.ts:L113-L145`) — Dành cho Domain Services, API Route Handlers & Background Workers:** Vì `updateTag()` chỉ được phép gọi bên trong Server Action, hàm này dùng `revalidateTag(tag, 'max')` kết hợp `revalidatePath('/', '/search', '/book-swap', '/wanted', '/items/<slug>')` và bọc trong `try/catch` để không bao giờ quăng lỗi khi chạy trong môi trường Vitest hoặc Outbox Worker.
  - Ngoài ra, `src/lib/dal/cache-targets.ts:L32-L170` cung cấp các helper (`collectSellerPublicCacheTarget`, `resolveListingMutationCacheTarget`) đọc trước `slug` tin đăng, `slug` của Combo cha (nếu món lẻ nằm trong Combo) và `username` người bán để khi một món lẻ đổi trạng thái hoặc một tài khoản bị khóa/xóa PDPL (`src/modules/identity/service.ts:L1183-L1195`), hệ thống bắn xóa đồng bộ cả cache món lẻ, cache Combo cha lẫn trang `/u/[username]`.
  - **Phát hiện Lỗ hổng Quên Xóa Cache Thực Tế (Cache Invalidation Gap):**
    - Tại endpoint bảo trì định kỳ `/api/internal/cron/maintenance` (`src/app/api/internal/cron/maintenance/route.ts:L123-L137` → `src/lib/dal/health.ts:L48-L79`), khi cron gọi 2 thủ tục SQL `campass_expire_stale_appointments()` (mỗi 5 phút) và `campass_nightly_cleanup()` (02:00 sáng), PostgreSQL trực tiếp đổi trạng thái `listings` (`RESERVED → ACTIVE` với đồ tặng 0đ hết hạn, hoặc `RESERVED → PAUSED_EXPIRED` với lịch hẹn quá 48h), đóng các `listing_bundles` quá hạn `move_out_deadline` (`ACTIVE → CLOSED`) và đóng `wanted_requests` hết hạn (`OPEN → EXPIRED`) (`0013_kernel_hardening_indexes_and_audit.sql:L306-L328,L408-L413,L480-L502`).
    - **Tuy nhiên**, `runDatabaseMaintenanceTask` chỉ trả về JSON thống kê số dòng bị ảnh hưởng mà **không hề gọi `invalidateListingCaches()` hay `revalidateTag()`** cho `'listings-feed'`, `'bundles-feed'`, `'wanted-feed'`! Do đó, sau khi cron SQL đổi trạng thái dưới DB, RAM cache `'use cache'` của Next.js vẫn tiếp tục trả trạng thái cũ cho khách truy cập tới khi hết chu kỳ `revalidate` của `cacheLife('minutes')` (`60–300 giây`). *(Ngược lại, tác vụ Outbox `GIVEAWAY_HOLD_EXPIRE_CHECK` chạy trong TypeScript tại `src/modules/catalog/giveaway-flash.ts:L616-L618` lại có gọi `invalidateListingCaches(txResult.restoredSlug)` đầy đủ).*

- **Chính sách Đầy Bộ Nhớ (Eviction) & Chế độ Chịu Lỗi (`Fail-Open` vs `Fail-Closed`) & Hệ Quả Đa Container:**
  - **Khi đầy bộ nhớ hoặc lỗi cache (`Fail-Open` an toàn):** Cache `'use cache'` của Next.js tự động đuổi các mục cũ theo LRU trong trần `128 MB` và đọc lại từ PostgreSQL `(4)`. Ba bảng `Map` chống ngập trên RAM đều cài đặt hàm cắt tỉa (`pruneFloodShieldIfNeeded` tại `src/lib/rate-limit.ts:L40-L60`, `pruneQuickSearchRamMap` tại `src/app/api/search/quick/route.ts:L22-L37`) xóa các mục hết hạn trước rồi đuổi 10%–20% mục cũ nhất khi chạm trần `20.000` / `10.000` keys để không bao giờ gây tràn RAM (OOM); với Server Actions, dù RAM shield bị đuổi sớm thì tầng 2 vẫn chặn cứng bằng bảng `public.rate_limits` trong PostgreSQL (`fail-open` ở tầng 1 RAM nhưng `fail-closed` chuẩn xác ở tầng 2 SQL).
  - **Hệ quả sống còn nếu mở rộng ngang từ 1 lên nhiều Container `(3) Web App`:** Vì toàn bộ `'use cache'` và `Map` nằm cục bộ trong RAM từng container mà không có Redis Cache Handler dùng chung:
    1. Lệnh `updateTag` / `revalidateTag` khi người bán sửa giá hoặc chốt đơn ở `Container A` **chỉ xóa cache trong RAM của `Container A`**; `Container B` và `Container C` vẫn hiển thị món đồ đó đang `ACTIVE` với giá cũ cho tới khi tự hết TTL!
    2. Các endpoint chỉ dùng RAM Rate Limit mà không qua bảng SQL `rate_limits` (như `GET /api/search/quick` giới hạn 40 req/10s và `GET /api/conversations/[id]/delta` giới hạn 45 req/60s) sẽ bị nhân ngưỡng cho phép lên gấp $N$ lần theo số lượng container.

---

## 3.3. Thành phần `(6a) Job Queue` & `(6b) Job servers`

- **Phân loại trạng thái thực tế:**
  - **`(6a) Job Queue`:** **`[GỘP THÔNG MINH (CONSOLIDATED)]`** — Hiện thực hóa bằng bảng **Transactional Outbox `public.outbox_events`** nằm ngay trong PostgreSQL `(4)` (`src/db/schema.ts:L970-L1011`, `src/lib/outbox/index.ts:L1-L245`), không chạy Redis/BullMQ/RabbitMQ.
  - **`(6b) Job servers`:** **`[CÓ HẠ TẦNG ĐỘC LẬP]`** *(mô hình Hybrid: Container lập lịch & sao lưu độc lập + Ủy quyền thực thi logic nghiệp vụ qua Internal HTTP sang `(3)`)* — Trên Production có container riêng biệt **`campass-cron-worker`** đóng gói từ `deploy/oracle/Dockerfile.cron:L1-L36` và khai báo trong `deploy/oracle/docker-compose.prod.yml:L131-L173` (`mem_limit: 512m`, chạy `crond -f -l 8` dưới quyền non-root `campasscron` `uid 10001`).
    - *Sự thật về nơi thực thi CPU/IO:* Tác vụ nặng nhất về băng thông đĩa/mạng là **Sao lưu `pg_dump` + Mã hóa `AES-256-GCM` + Đẩy đa phần lên OCI Object Storage lúc `02:30` sáng** chạy **100% bên trong container `campass-cron-worker`**, hoàn toàn không chạm vào RAM/CPU của `(3) Web App`. Ngược lại, các tác vụ quét Outbox (`*/1 * * * *`) và Bảo trì DB (`*/5 * * * *`, `0 2 * * *`) được `campass-cron-worker` kích hoạt bằng `curl` nội bộ kèm header `x-cron-secret` gọi sang `http://web:3000/api/internal/cron/outbox` và `http://web:3000/api/internal/cron/maintenance` (`deploy/oracle/cron-outbox-and-backup.sh:L22-L75`), tức phần mã TypeScript của Outbox Dispatcher chạy trên Event Loop và dùng chung DB Pool của `(3) Web App`.

- **Giải phẫu Cơ chế Xử lý Cốt lõi:**
  1. **Tính Nguyên tử Tuyệt đối (Transactional Outbox Pattern — `src/lib/outbox/index.ts:L132-L171`):**
     - Rà soát toàn bộ **23 vị trí gọi `enqueueOutboxEvent(tx, ...)`** trên khắp các module (`appointments`, `catalog`, `giveaway-flash`, `offers`, `identity`, `media`, `messaging`, `moderation`, `trust`, `wanted`) xác nhận: **100% lời gọi đều truyền đối tượng giao dịch `tx` bên trong `database.transaction(async (tx) => { ... })`** của thao tác nghiệp vụ chính!
     - Nếu giao dịch chính bị `ROLLBACK`, sự kiện Outbox tự động biến mất (không bao giờ gửi nhầm email/thông báo cho đơn hàng lỗi). Nếu giao dịch `COMMIT`, sự kiện chắc chắn nằm trên đĩa WAL của PostgreSQL (không bao giờ mất thông báo dù tiến trình Node.js sập ngay mili-giây tiếp theo).
     - Chống ghi trùng sự kiện bằng cột `idempotency_key` có Unique Index: câu lệnh `INSERT INTO outbox_events ... ON CONFLICT (idempotency_key) DO NOTHING RETURNING id` (`src/lib/outbox/index.ts:L146-L169`) đảm bảo cùng một hành động nghiệp vụ không bao giờ xếp hàng 2 job trùng nhau.

  2. **Cơ chế Lấy việc Chống Chạy Trùng & Giải cứu Khóa Treo (Zombie Lease Recovery — `src/lib/outbox/index.ts:L176-L244`):**
     - Hàm `claimPendingOutboxBatch(database, limit = 50)` thực thi **1 transaction cực ngắn** gồm 2 bước tuần tự rồi **đóng transaction ngay trước khi gọi mạng ra ngoài** (nhằm không bao giờ giữ khóa dòng PostgreSQL trong lúc chờ SMTP/Telegram 3.5 giây):
       - *Bước 1 — Phục hồi Zombie Lock (`L189-L210`):* Quét tất cả các dòng đang mang `status = 'PROCESSING'` nhưng `locked_at < NOW() - INTERVAL '5 minutes'` (hằng số `OUTBOX_STALE_LOCK_MINUTES = 5`, xảy ra khi container bị `SIGKILL`/OOM giữa chừng). Nếu `attempts >= max_attempts` thì chuyển thẳng sang `'DEAD_LETTER'` kèm lỗi `'Stale PROCESSING lease exceeded max_attempts'`; ngược lại trả về `'PENDING'` để được lấy lại.
       - *Bước 2 — Khóa lô không chặn nhau (`L212-L239`):*
         ```sql
         WITH claimable AS (
           SELECT id FROM public.outbox_events
           WHERE status = 'PENDING' AND next_retry_at <= NOW()
           ORDER BY next_retry_at ASC, created_at ASC
           LIMIT 50
           FOR UPDATE SKIP LOCKED
         )
         UPDATE public.outbox_events AS e
         SET status = 'PROCESSING', attempts = e.attempts + 1, locked_at = NOW()
         FROM claimable WHERE e.id = claimable.id
         RETURNING ...
         ```
         Nhờ `FOR UPDATE SKIP LOCKED`, ngay cả khi có nhiều tiến trình cùng gọi `/api/internal/cron/outbox` một lúc, không bao giờ có 2 worker bốc trùng cùng 1 sự kiện.

  3. **Công thức Retry Backoff, Timeout Mạng & Dead-Letter (`src/lib/outbox/index.ts:L22-L33`, `src/modules/outbox/dispatcher.ts:L963-L1043`):**
     - Mỗi sự kiện mặc định có `max_attempts = 5`. Mỗi lần chạy handler đều được bọc `AbortSignal.timeout(3500)` (`OUTBOX_EXTERNAL_FETCH_TIMEOUT_MS = 3500ms`) truyền xuống `fetch` của Telegram / Email Provider / OCI S3.
     - Khi lỗi và `attempts < max_attempts`, sự kiện quay về `status = 'PENDING'` với độ trễ lũy tiến cơ số 4 (`computeOutboxBackoffSeconds`, `15 * 4^(attempt - 1)`):
       $$\text{Lần 1 lỗi} \xrightarrow{+15\text{s}} \text{Lần 2} \xrightarrow{+60\text{s}} \text{Lần 3} \xrightarrow{+240\text{s (4m)}} \text{Lần 4} \xrightarrow{+960\text{s (16m)}} \text{Lần 5 lỗi} \longrightarrow \texttt{DEAD\_LETTER}$$
       *(Mảng hằng số: `[15, 60, 240, 960, 3840]` giây).*
     - Khi chạm `attempts >= max_attempts`, dòng chuyển sang `status = 'DEAD_LETTER'`, ghi nguyên nhân vào cột `last_error` để Admin theo dõi trên `/admin` và được giữ lại **60 ngày** trước khi `campass_nightly_cleanup` dọn dẹp (các dòng `PROCESSED` được giữ **14 ngày**, `0013_kernel_hardening_indexes_and_audit.sql:L456-L467`).

- **Bảng Danh Mục Đầy Đủ 14 Tác Vụ Ngầm Thực Tế Trong Codebase (10 Outbox Topics + 4 Cron Jobs):**

| # | Mã Topic / Tên Tác vụ | Kích hoạt từ đâu | Hành vi xử lý thực tế trong code | Retry / Chu kỳ & Nơi chứa lỗi |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `EDU_OTP_EMAIL` | Người dùng yêu cầu mã OTP `.edu.vn` (`identity/service.ts:L1380+`) | Gửi email chứa mã OTP 6 số xác thực sinh viên qua SMTP/Resend (`dispatcher.ts:L224-L246`). | Tối đa 5 lần (`15s..16m`) → `outbox_events.DEAD_LETTER` |
| 2 | `APPOINTMENT_REMINDER_EMAIL` | Chốt/đổi/hủy/báo cáo lịch hẹn & nhắc hẹn (`appointments/service.ts:L561,809,824,864,948,1297`, `trust/service.ts:L158`) | Gửi thông báo đa kênh (ưu tiên Telegram 1-Tap, fallback Email) về trạng thái lịch hẹn, mở khóa bàn giao & đánh giá uy tín (`dispatcher.ts:L248-L320`). | Tối đa 5 lần → `DEAD_LETTER` |
| 3 | `WISHLIST_MATCH_ALERT` | Tin đăng mới chuyển sang `ACTIVE` hoặc duyệt lại (`catalog/service.ts:L475,640`, `moderation/service.ts:L401`) | Đối khớp danh mục/quận/giá/mã môn với bảng `wishlists` (tối đa 50 người phù hợp, chống bắn trùng bằng bảng `wishlist_notifications`) rồi gửi Telegram/Email (`dispatcher.ts:L322-L478`). | Tối đa 5 lần → `DEAD_LETTER` |
| 4 | `MODERATION_ALERT` | Gỡ tin vi phạm, đủ 3 báo cáo tự ẩn tin, khóa user, xóa tài khoản PDPL (`catalog/service.ts:L652`, `moderation/service.ts:L384`, `identity/service.ts:L376..1113`) | Gửi thông báo kiểm duyệt / xác nhận hoàn tất xóa & ẩn danh dữ liệu PDPL hoặc cảnh báo quản trị (`dispatcher.ts:L480-L567`). | Tối đa 5 lần → `DEAD_LETTER` |
| 5 | `MEDIA_ORPHAN_STORAGE_PURGE` | Người dùng đổi avatar, xóa tài khoản hoặc quét ảnh mồ côi quá hạn (`media/service.ts:L784`, `identity/service.ts:L415,574,1095`) | Gọi `storageAdapter.deleteObject(storageKey)` xóa file WebP thật trên OCI Object Storage (hoặc ổ đĩa local), sau đó cập nhật `media_assets.status = 'DELETED'` (`dispatcher.ts:L569-L633`). | Tối đa 5 lần → `DEAD_LETTER` |
| 6 | `PRICE_OFFER_RECEIVED` | Người mua bấm trả giá `-5%/-10%/-15%` ở trạng thái chờ duyệt (`catalog/offers.ts:L374`) | Bắn thông báo Telegram / Email cho người bán biết mức giá đề nghị mới (`dispatcher.ts:L635-L716`). | Tối đa 5 lần → `DEAD_LETTER` |
| 7 | `PRICE_OFFER_RESPONDED` | Người bán chấp nhận/từ chối hoặc hệ thống tự chốt theo giá sàn bí mật (`catalog/offers.ts:L571`) | Bắn thông báo kết quả trả giá cho người mua vào chốt lịch hẹn Safe-Spot (`dispatcher.ts:L718-L793`). | Tối đa 5 lần → `DEAD_LETTER` |
| 8 | `WANTED_PITCH_RECEIVED` | Người bán bấm "Chào món 1 chạm" vào tin Cần Mua (`wanted/service.ts:L657`) | Bắn thông báo Telegram / Email cho người đăng tin Cần Mua (`dispatcher.ts:L795-L859`). | Tối đa 5 lần → `DEAD_LETTER` |
| 9 | `NEW_CHAT_MESSAGE_NOTIFY` | Có tin nhắn hỏi mua mới trong hội thoại (`messaging/service.ts:L630`) | Bắn thông báo Telegram / Email kèm trích đoạn 180 ký tự và link hội thoại cho người nhận (`dispatcher.ts:L861-L940`). | Tối đa 5 lần → `DEAD_LETTER` |
| 10 | `GIVEAWAY_HOLD_EXPIRE_CHECK` | Khi người nhận bấm giữ chỗ đồ tặng 0đ (đặt `nextRetryAt = now + 15m` ngay lúc tạo claim tại `giveaway-flash.ts:L417`) | Gọi `releaseExpiredGiveawayHoldInDb`: nếu sau 15 phút chưa tạo lịch hẹn thì chuyển claim sang `EXPIRED_RELEASED`, trả món đồ `RESERVED → ACTIVE` và xóa cache (`dispatcher.ts:L942-L953`, `giveaway-flash.ts:L520-L633`). | Chạy đúng mốc `+15 phút`, tối đa 5 lần → `DEAD_LETTER` |
| 11 | **Cron 1 — Outbox & Media Sweep** (`*/1 * * * *`) | `campass-cron-worker` → `POST /api/internal/cron/outbox` (`outbox/route.ts:L57-L64`) | Gom tối đa 50 ảnh `PENDING_UPLOAD` quá hạn / mồ côi đẩy vào Outbox `MEDIA_ORPHAN_STORAGE_PURGE`, sau đó xử lý tối đa 50 sự kiện Outbox đến hạn. | Mỗi **1 phút** (`cron-outbox-and-backup.sh:L22-L35`) |
| 12 | **Cron 2 — Expire Stale Appointments** (`*/5 * * * *`) | `campass-cron-worker` → `POST /api/internal/cron/maintenance?task=expire_appointments` | Chạy `campass_expire_stale_appointments()`: hủy `PENDING_ACCEPT` > 24h (cứu đồ tặng 0đ kẹt `RESERVED`), hoàn cọc CamCoin & đóng `CONFIRMED_RESERVED` quá 48h sau giờ hẹn (`0013:L201-L424`). | Mỗi **5 phút** (`cron-outbox-and-backup.sh:L37-L49`) |
| 13 | **Cron 3 — Nightly Lifecycle Cleanup** (`0 2 * * *`) | `campass-cron-worker` → `POST /api/internal/cron/maintenance?task=nightly_cleanup` | Chạy `campass_nightly_cleanup()`: xóa `edu_otps` & `rate_limits` (gồm cả khóa idempotency) hết hạn, xóa `outbox_events` cũ (14d/60d), `giveaway_claims` & `media_assets` đã xóa > 30d; đóng `price_offers` > 24h, `wanted_requests` quá `expires_at`, `listing_bundles` quá `move_out_deadline` (`0013:L426-L545`). | **02:00 UTC** hằng đêm (`cron-outbox-and-backup.sh:L51-L63`) |
| 14 | **Cron 4 — Encrypted DB Backup** (`30 2 * * *` + Chủ nhật) | `campass-cron-worker` nội bộ (`cron-outbox-and-backup.sh:L77-L148`) & `.github/workflows/weekly-backup.yml` | Chạy `pg_dump -Fc` → luồng mã hóa `CAMPASS_BK_V2` (`AES-256-GCM` chunked stream) → upload S3 SigV4 lên bucket `campass-backups` + giữ bản cục bộ 7 ngày. | **02:30 UTC** hằng đêm + **03:15 UTC Chủ nhật** |

> **Lưu ý kiến trúc quan trọng về mốc `T-2h` mở khóa SĐT & PIN bàn giao:** Khác với nhiều hệ thống phải dùng Cronjob quét DB để đổi cột `is_unlocked = true` đúng mốc 2 tiếng trước giờ hẹn, CamPass thiết kế cơ chế mở khóa `T-2h` theo kiểu **Just-In-Time (Lazy Evaluation tại thời điểm đọc)**: hàm `isWithinTwoHoursBeforeMeetup(now, meetupScheduledAt)` (`src/modules/appointments/dto.ts`) tính trực tiếp `now >= meetupScheduledAt - 2h` ngay khi người mua hoặc người bán tải trang `/appointments/[id]` (hoặc gọi action xem SĐT), kết hợp ghi nhật ký `appointment_phone_reveal_logs` ngay trong lượt đọc đó — nhờ vậy mốc mở khóa chính xác tới từng mili-giây mà **không bị trễ theo chu kỳ quét 1–5 phút của Cron Worker**.

---

## 3.4. Thành phần `(7) Full text search service`

- **Phân loại trạng thái thực tế:** **`[GỘP THÔNG MINH (CONSOLIDATED)]`**
- **Hạ tầng lựa chọn:** Không chạy Elasticsearch, OpenSearch, Meilisearch hay Typesense. Toàn bộ công cụ tìm kiếm tiếng Việt, mở rộng từ lóng sinh viên Hà Nội, tính khoảng cách GPS và xếp hạng đều được **gộp vào PostgreSQL 16 `(4)`** kết hợp bộ chuẩn hóa/mở rộng truy vấn ở tầng TypeScript (`src/modules/search/service.ts:L1-L911`, `src/modules/search/hanoi-slang-dictionary.ts:L1-L579`, `src/lib/search/normalize-vi.ts:L1-L197`).

- **Giải phẫu Sự Thật Cơ chế Tìm kiếm Trong Code (Không suy diễn từ tên extension):**
  1. **Sự thật về thuật toán so khớp (`pg_trgm` GIN + `ILIKE` trên cột khử dấu trước, KHÔNG dùng `to_tsvector` / `ts_rank`):**
     - Dù migration `0001_phase2_core_mvp.sql:L6-L9` có bật cả `CREATE EXTENSION IF NOT EXISTS "unaccent"` lẫn `"pg_trgm"`, hàm tìm kiếm thực tế `searchListings()` **không hề gọi `to_tsvector`, `plainto_tsquery`, `ts_rank`, hàm SQL `unaccent(...)` lúc đọc, hay toán tử độ tương đồng mờ `%` / `similarity()` của `pg_trgm`**!
     - Thay vào đó, kiến trúc sư chọn hướng **tiền xử lý lúc ghi (Write-Time Normalization & Alias Injection)** để giảm tải CPU cho PostgreSQL lúc đọc:
       - *Lúc tạo/sửa tin đăng (`src/modules/catalog/service.ts` → `buildListingSearchDocument` tại `src/lib/search/normalize-vi.ts:L166-L196`):* Hệ thống khử dấu tiếng Việt ở Node.js (`normalizeVietnameseAscii`: đổi `đ/Đ → d`, tách Unicode `NFD` xóa dấu thanh/dấu mũ, gộp khoảng trắng), ghép `title + courseCode + university + textbookAuthor + các cụm từ đồng nghĩa trích từ từ điển tiếng lóng` rồi lưu sẵn xuống cột **`listings.search_text`**. Cột này được đánh chỉ mục **`GIN (search_text gin_trgm_ops)`** (`idx_listings_search_trgm`, `src/db/schema.ts:L551-L554`).
       - *Lúc người dùng gõ tìm kiếm (`buildTokenAndAliasesPredicate` tại `src/modules/search/service.ts:L140-L246`):*
         - Từ khóa được khử dấu qua `normalizeVietnameseAscii(q)` và tách thành tối đa `6` token, đồng thời bộ nhận diện `extractCourseCodeVariants` (`hanoi-slang-dictionary.ts:L495-L558`) tự hàn gắn các mã môn học bị gõ rời (ví dụ sinh viên Bách Khoa gõ `"mi 1111"` hoặc `"it 3080"` được nhận diện thành `"mi1111"`, `"it3080"`).
         - Tra cứu **Từ điển Tiếng lóng Sinh viên Hà Nội hơn 300 mục** (`src/modules/search/hanoi-slang-dictionary.ts:L32-L485`): tự động dịch hai chiều các viết tắt môn học (`"gt1" → "giai tich 1"`, `"ktct" → "kinh te chinh tri"`, `"vl1" → "vat ly dai cuong 1"`), biệt danh trường (`"bk"/"hust" → "bach khoa"`, `"neu" → "kinh te quoc dan"`), và đồ trọ sinh viên (`"ca nau mi" → "noi lau dien mini"`, `"fx580" → "casio fx 580vn x"`, `"ban bet" → "ban hoc gap gon"`).
         - Sinh mệnh đề SQL: Giữa các nhóm từ khóa dùng phép giao **`AND`**, bên trong mỗi nhóm biến thể đồng nghĩa dùng phép hợp **`OR`** của biểu thức `listings.search_text ILIKE '%<variant>%' ESCAPE '\'`. Với các chuỗi con dài từ **3 ký tự trở lên**, PostgreSQL tự động khai thác chỉ mục **`idx_listings_search_trgm` (`gin_trgm_ops`)** để lọc bitmap cực nhanh mà không phải quét tuần tự toàn bảng.
       - *Giới hạn thực tế của cơ chế này:* (a) Vì dùng `ILIKE '%variant%'` chứ không bật toán tử mờ `similarity(search_text, q) > 0.3`, nếu người dùng gõ **sai chính tả ngẫu nhiên không nằm trong từ điển 300 từ lóng** (ví dụ gõ `"tu lanhh"` thừa chữ `h` hoặc `"giaii tich"`), câu lệnh `ILIKE` sẽ trả về `0` kết quả; (b) Với các token ngắn 1–2 ký tự (như `"c"`, `"r"`), chỉ mục trigram 3 ký tự không cắt được trigram đặc trưng nên Postgres phải dựa vào các điều kiện lọc đi kèm (`status = 'ACTIVE'`) và recheck dòng.

  2. **Công thức Trọng số Xếp hạng (`src/modules/search/service.ts:L480-L598`):**
     Hệ thống xếp hạng kết quả theo **thứ tự ưu tiên bậc thang xác định (Deterministic Tiered Ranking)** thay vì điểm số thực `ts_rank`:
     - **Bậc 1 (`boostRankExpr` — `1` hoặc `0`):** Tin đang trong thời hạn đẩy top 24h bằng CamCoin (`listings.boosted_until > snapshotNow`).
     - **Bậc 2 (`exactPhraseRankExpr` — `1` hoặc `0`, chỉ bật khi có từ khóa `q`):** Cột `search_text` chứa nguyên cụm từ khóa khử dấu hoặc nguyên cụm đồng nghĩa từ từ điển tiếng lóng.
     - **Bậc 3 (`eduVerifiedRankExpr` — `1` hoặc `0`, bật ở chế độ sắp xếp mặc định `newest`):** Người bán đã xác thực email sinh viên `.edu.vn` (`users.is_edu_verified = true`).
     - **Bậc 4 (Tiêu chí `sort` người dùng chọn):**
       - `newest`: `listings.created_at DESC`
       - `price_asc` / `price_desc`: `listings.price_vnd ASC` / `DESC`, sau đó `created_at DESC`
       - `nearest` (khi có tọa độ `lat`, `lng`): Khoảng cách mặt cầu **Haversine (`distanceMetersExpr ASC`)**, sau đó `created_at DESC`
     - **Bậc 5 (Tie-breaker chống trùng/nhảy dòng):** `listings.id DESC`.

  3. **Tối ưu Lọc Bán kính Địa lý 2 Tầng & Phân trang Con trỏ Keyset Ký HMAC (`src/modules/search/service.ts:L248-L478,L810-L827`):**
     - **Lọc bán kính GPS quanh KTX/Trường học (`L447-L478`):** Khi người dùng lọc trong bán kính `radiusKm` (`0.2..50 km`), hệ thống không chạy ngay hàm lượng giác đắt đỏ trên mọi dòng mà cắt trước **Khung chữ nhật Bounding-Box** (`latDelta = radiusKm / 110.574`, `lngDelta = radiusKm / (111.32 * cos(lat))`) trên `hanoi_landmarks.lat/lng`, rồi mới tính chính xác khoảng cách mét bằng công thức **Haversine** `6371000 * 2 * ASIN(SQRT(...)) <= radiusMeters`.
     - **Phân trang Keyset Cursor Chống Giả mạo (`L248-L355`):** Tuyệt đối **không dùng `OFFSET`** (tránh hiện tượng càng lướt trang sâu càng chậm và bị lặp tin khi có bài mới đăng). Con trỏ `nextCursor` đóng gói trọn bộ tuple tại dòng cuối cùng `(v: 1, shape, snapIso, boost, phrase, edu, priceVnd, distanceMeters, createdAtIso, id)` thành Base64URL và **ký chữ ký `HMAC-SHA256` rút gọn 32 hex** (`signCursorPayload`, `L271-L279`). Khi tải trang kế tiếp, server kiểm tra chữ ký bằng `crypto.timingSafeEqual`, khóa cố định mốc `snapIso` để các tin hết hạn Boost giữa chừng không làm xáo trộn thứ tự phân trang, và sinh mệnh đề so sánh tuple lexicographical `(rank1, rank2, ..., created_at, id) < (...)` chuẩn xác 100%.

  4. **Độ vênh Phạm vi Tìm kiếm Giữa Món Lẻ (`listings`) và Combo Chuyển Trọ (`listing_bundles`):**
     - Cả `searchListings()` (`/search`) lẫn `GET /api/search/quick` đều **chỉ truy vấn bảng `public.listings`**. Nếu một món lẻ nằm trong một Combo thì kết quả trả về có kèm `bundleId` để hiển thị nhãn thuộc Combo, nhưng **bảng `public.listing_bundles` không có cột `search_text` và không nằm trong truy vấn tìm kiếm**. Nếu người mua gõ trực tiếp tên một gói Combo (ví dụ *"Combo thanh lý trọn phòng KTX Bách Khoa"*) mà không trùng tên món lẻ con bên trong, thanh tìm kiếm toàn trang sẽ không trả về thẻ Combo cha đó (người dùng phải tự vào trang `/bundles` duyệt danh sách 50 combo mới nhất).


---

# CHƯƠNG 4: GIẢI PHẪU NỬA PHẢI SƠ ĐỒ — `(8) SERVICES`, `(9a) DATA "FIREHOSE"`, `(9b) COPY OF DATA`, `(9c) DATA WAREHOUSE` & `(10) CLOUD STORAGE` (CHECKPOINT 3)

Chương này mổ xẻ tổ chức mô-đun nghiệp vụ nội bộ, độ an toàn của mọi kết nối ra dịch vụ đối tác bên ngoài, luồng nhật ký/kiểm toán/sao lưu thảm họa và đường ống xử lý tệp nhị phân của CamPass.

---

## 4.1. Thành phần `(8) Services` (Hệ sinh thái Domain Modules, Kênh Thông Báo & Dịch Vụ Tích Hợp Ngoài)

- **Phân loại trạng thái thực tế:** **`[GỘP THÔNG MINH (CONSOLIDATED)]`** — Tổ chức theo kiến trúc **Modular Monolith** chặt chẽ (17 mô-đun miền nghiệp vụ đặt trong `src/modules/*` + tầng truy xuất đọc `src/lib/dal/*`, biên dịch và chạy chung trong tiến trình `(3) Web App`, không tách microservice vật lý).

### 8A — Bản đồ 17 Domain Services Nội bộ & Kiểm định Biên giới Giao tiếp

- **Kiểm định Kỷ luật Phân lớp (Zero Direct-DB Leakage ở Tầng Giao diện):**
  Quét tĩnh toàn bộ `src/app/**` và `src/components/**` xác nhận: **`0/30` Pages, `0/5` Layouts, `0/13` API Routes và `0` Client/Server UI Components import runtime `db` từ `@/db`** (`src/components/**` chỉ có `import type` cho kiểu TypeScript `ListingImageItem` và `AcademicTerm` bị xóa hoàn toàn lúc compile). Tầng `src/actions/*.actions.ts` chỉ import đối tượng `db` để truyền kiểu Dependency Injection xuống các hàm trong `src/modules/<domain>`, tuyệt đối không viết câu lệnh SQL rời rạc ở tầng giao diện hay controller.

- **Danh mục 17 Domain Modules trong `src/modules/`:**

| # | Module (`src/modules/*`) | Trách nhiệm cốt lõi & Giao diện hàm Public tiêu biểu |
| :--- | :--- | :--- |
| 1 | `identity` (`service.ts`) | Onboarding hồ sơ & kiểm tra tuổi động (`completeOnboardingForIdentity`), cập nhật hồ sơ/SĐT mã hóa (`updateUserProfileForUser`), quy trình OTP `.edu.vn` + Tombstone HMAC, và xóa/ẩn danh tài khoản toàn diện theo PDPL (`deleteOwnAccountPermanentlyForUser`). |
| 2 | `catalog` (`service.ts`, `categories.ts`, `pricing-engine.ts`, `offers.ts`, `giveaway-flash.ts`) | Đăng/sửa/ẩn/đánh dấu đã pass/báo cáo tin lẻ (`createListingForUser`, `updateListingStatusForSeller`, `reportListingForUser`), gợi ý khung giá khấu hao sinh viên (`suggestStudentReferencePrice`), trả giá 1 chạm & tự chốt giá sàn (`createPriceOfferForBuyer`, `respondToPriceOfferForSeller`), giữ chỗ 15 phút đồ tặng 0đ Giờ Vàng (`claimFlashGiveawayListingForBuyer`, `releaseExpiredGiveawayHoldInDb`), đếm view chống F5 (`recordListingViewIfEligible`). |
| 3 | `bundles` (`service.ts`) | Tạo/cập nhật/tách món/đóng gói Combo Chuyển Trọ (`createBundleForSeller`, `updateBundleForSeller`, `detachItemFromBundleForSeller`, `closeBundleForSeller`), truy vấn kệ Combo công khai không N+1 (`queryPublicActiveBundles`, `getPublicBundleDetailBySlug`). |
| 4 | `books` (`swap-matcher.ts`) | Đối khớp chéo 2 chiều giữa tin bán/tặng giáo trình và tin Cần Mua theo mã học phần (`courseCode`) & trường đại học (`getBookSwapHubData`, `findMatchingWantedRequestsForCourse`). |
| 5 | `wanted` (`service.ts`) | Bảng tin Cần Mua (tối đa 5 tin `OPEN`/user) và cơ chế người bán "Chào món 1 chạm" (`createWantedRequestForBuyer`, `closeWantedRequestForBuyer`, `createWantedPitchForSeller`, `queryPublicOpenWantedRequests`). |
| 6 | `wishlist` (`service.ts`, `matching.ts`) | Lưu món đồ yêu thích gom theo người bán (`favorites`), đăng ký từ khóa săn đồ/trọn bộ giáo trình học kỳ (`listing_wishlists`) và bộ đối khớp tự động bắn thông báo qua Outbox (`dispatchWishlistAlertsForListing`). |
| 7 | `messaging` (`service.ts`) | Khởi tạo hội thoại gắn với món đồ, gửi tin nhắn có bộ lọc chống lừa đảo đặt cọc (`sendMessageInConversation`), đồng bộ Delta Polling theo tuple `(created_at, id)` (`queryConversationDeltaForUser`), hộp thư gom tin cuối `DISTINCT ON` (`listMyConversationsPreviewForUser`). |
| 8 | `appointments` (`service.ts`, `dto.ts`, `metro-midpoint.ts`, `qr-handshake.ts`, `reminder.ts`) | Đặt lịch hẹn Safe-Spot, gợi ý Ga Metro trung điểm giữa 2 cụm trường (`suggestMetroMidpointLandmark`), xác nhận/đổi giờ/hủy lịch/báo bùng hẹn (`createMeetupAppointmentForBuyer`, `respondToAppointmentForSeller`, `reportNoShowForAppointment`), mở khóa SĐT `T-2h`, bàn giao bằng Mã PIN 6 số / Mã QR chữ ký HMAC (`verifyQrHandshakeAndCompleteAppointment`) / Xác nhận chéo `<= 150.000đ`. |
| 9 | `payments` (`vietqr-emvco.ts`, `service.ts`) | Lưu cấu hình ngân hàng nhận tiền mã hóa `AES-256-GCM` (`saveSellerPayoutBankForUser`), sinh chuỗi EMVCo TLV + CRC16 và vẽ mã SVG VietQR P2P Napas 247 cho đúng lịch hẹn đã chốt (`getAppointmentVietQrForParticipant`). |
| 10 | `camcoin` (`service.ts`) | Sổ cái điểm cộng đồng bất biến: thưởng xác thực `.edu.vn` (+150), đẩy top tin đăng 24h (`boostListingWithCamCoin` -50), khóa/hoàn/tịch thu cọc lịch hẹn và quyết toán thưởng hoàn tất giao dịch chống cày điểm vòng tròn (`settleCompletedAppointmentCamCoinInTx`, `refundAppointmentStakeIfAnyInTx`). |
| 11 | `trust` (`manner-temp.ts`, `service.ts`) | Công thức biến thiên Nhiệt độ Uy tín `36.5°C` (`applyDealCompletedMannerTempInTx`, `applyNoShowPenaltyMannerTempInTx`), đánh giá mù 2 chiều mở sau khi cả hai cùng chấm hoặc sau 7 ngày (`submitDoubleBlindReviewForAppointment`), hộ chiếu uy tín công khai `/u/[username]`. |
| 12 | `media` (`service.ts`, `storage.ts`, `webp-riff-sanitizer.ts`, `webp-thumbnail.ts`) | Lọc nhị phân WebP RIFF cắt EXIF, sinh biến thể thẻ `<= 480px`, upload/xóa trên OCI S3 hoặc ImageKit, khóa quyền sở hữu chống IDOR (`verifyAndAttachMediaAssetsInTx`) và quét dọn ảnh mồ côi (`enqueuePendingAndStaleMediaPurgeToOutbox`). |
| 13 | `ai` (`circuit-breaker.ts`, `snap-to-bundle.ts`) | Phân tích 1 bức ảnh góc phòng trọ thành danh sách tối đa 8 món đồ gợi ý tạo Combo (`snapRoomPhotoToBundleItemsForUser`) dùng chung cầu dao ngắt mạch `circuit-breaker.ts` với `analyze-photo.ts`. |
| 14 | `search` (`service.ts`, `hanoi-slang-dictionary.ts`) | Mở rộng truy vấn từ điển tiếng lóng sinh viên Hà Nội, tìm kiếm `pg_trgm` + lọc bán kính Haversine + phân trang con trỏ Keyset ký HMAC (`searchListings`). |
| 15 | `notifications` (`router.ts`, `telegram.ts`) | Liên kết Telegram 1 chạm qua mã nhị phân 48 ký tự, xử lý Telegram Webhook (`processTelegramWebhookUpdate`) và bộ định tuyến ưu tiên Telegram 0đ → fallback Email có tiết lưu 2 giờ (`routeUserNotification`). |
| 16 | `moderation` (`service.ts`, `audit.ts`) | Duyệt/gỡ tin vi phạm hoàn cọc tự động (`moderateListingAsStaff`), gỡ Combo, cảnh cáo/khóa tài khoản bảo vệ Admin cuối cùng (`toggleBanUserAsAdmin`, `changeUserRoleAsAdmin`), bật/tắt điểm hẹn an toàn và ghi nhật ký `admin_audit_logs`. |
| 17 | `outbox` (`service.ts`, `dispatcher.ts`) | Cổng phát hành và thực thi bất đồng bộ 10 loại sự kiện nghiệp vụ từ bảng `outbox_events` (`dispatchPendingOutboxBatch`). |

- **Sự thật về cách giao tiếp chéo giữa các Module:**
  - Đồ thị import giữa 17 module là **đồ thị có hướng không chu trình (DAG — `0` Circular Dependencies)**: các module hạt nhân cấp thấp (`camcoin`, `media`, `notifications`, `payments`, `ai`) hoàn toàn độc lập, còn các module điều phối giao dịch (`appointments`, `catalog`, `identity`, `moderation`, `outbox`) gọi xuống module hạt nhân thông qua các hàm giao diện truyền chung `tx` (`*InTx`) để bảo toàn tính nguyên tử ACID trong một transaction duy nhất.
  - Về mặt dữ liệu, đây là **Shared-Schema Modular Monolith**: tất cả các module đều import chung định nghĩa bảng từ `src/db/schema.ts` để thực hiện các câu `SELECT ... INNER JOIN` gộp nhiều bảng (ví dụ `search` join `listings + users + categories + hanoi_landmarks`), đánh đổi tính cô lập schema riêng để lấy hiệu năng 1-roundtrip SQL trên máy chủ đơn.

### 8B — Bản đồ Toàn bộ Dịch vụ Tích hợp Ngoài (External Services): Timeout, Retry, Circuit-Breaker & Chế độ Suy giảm

| Dịch vụ / Kênh Tích hợp Ngoài | Mục đích & File thực thi | Timeout cứng | Retry & Circuit-Breaker | Hành vi khi đối tác sập / chậm (có kéo treo `(3) Web App` không?) |
| :--- | :--- | :--- | :--- | :--- |
| **1. Cloudflare Turnstile API** (`challenges.cloudflare.com`) | Xác thực chống bot cho đăng tin, upload ảnh đầu tiên, OTP, đặt hẹn (`src/lib/turnstile.ts:L98-L162`) | **`3.500 ms`** (`AbortSignal.timeout(3500)`) | `0` retry đồng bộ (tránh giữ request lâu) | **Không kéo treo server** (cắt sau 3.5s), nhưng thiết kế **`Fail-Closed`** trên Production: nếu Turnstile sập, khách vẫn lướt web/xem bài bình thường nhưng các thao tác ghi yêu cầu chống bot sẽ tạm trả lỗi `403` cho tới khi Turnstile hồi phục (riêng tải ảnh thứ 2..6 trong 10 phút vẫn chạy nhờ cookie `campass_upload_pass`). |
| **2. Email Đa Nhà Cung Cấp** (`OCI Email Delivery SMTP` / `Brevo REST` / `Resend REST`) | Gửi OTP `.edu.vn`, nhắc lịch hẹn, thông báo trả giá/chat/wishlist (`src/lib/email/index.ts:L236-L1106`) | REST: **`3.500 ms`**; SMTP: kết nối **`4.000 ms`**, cứng **`5.500 ms`** (`raceWithAbortAndTimeout`) | Tối đa `2` lần trực tiếp + **`5` lần qua Outbox** (`15s → 3840s`); tự đóng SMTP Pool khi lỗi socket | **Không kéo treo Web Request chính 100%** vì mọi lệnh gửi email nghiệp vụ đều được đẩy qua bảng `outbox_events` chạy ngầm! Có bộ gác hạn ngạch ngày nguyên tử trong Postgres (`180/240/300`) và **tự động Failover sang Resend hoặc OCI SMTP** khi Brevo trả `HTTP 429` hoặc vượt mốc `250` email/ngày. |
| **3. Telegram Bot API** (`api.telegram.org`) | Thông báo tức thì 0đ (hỗ trợ thông báo đẩy trên iPhone) & nhận lệnh `/start`, `/stop` (`src/modules/notifications/telegram.ts:L279-L365`) | **`3.500 ms`** (`TELEGRAM_API_TIMEOUT_MS`) | Retry tối đa **`5` lần qua Outbox**; nếu trả `400/403` (user chặn bot) thì ngắt `is_active = false` ngay | **Không kéo treo Web App**: chạy ngầm trong Outbox Worker. Khi người dùng chặn bot hoặc chưa kết nối Telegram, `routeUserNotification` (`router.ts:L95-L178`) **tự động fallback sang gửi Email** kèm bộ tiết lưu gộp tin nhắn chat 2 giờ/lần. |
| **4. Google Gemini 2.0 Flash Vision** (`generativelanguage.googleapis.com`) | Gợi ý điền tin từ 1 ảnh (`analyze-photo.ts`) & quét ảnh góc phòng tách 8 món Combo (`snap-to-bundle.ts`) | **`3.500 ms`** (`AbortSignal.timeout(3500)`) | **Shared In-Memory Circuit Breaker**: mở mạch nghỉ **`30 giây`** ngay sau **`3` lỗi liên tiếp** (`circuit-breaker.ts:L9-L29`) | **Graceful Degradation hoàn hảo 100%**: Khi thiếu API key, quá hạn 3.5s, dính `HTTP 429` hay Gemini sập, hàm trả về `{ ok: true, degraded: true }` trong `0ms` (khi mạch đang mở) để người dùng điền form thủ công bình thường, **không bao giờ ném lỗi 500**. |
| **5. OCI Object Storage S3 API** (hoặc **ImageKit API**) | Lưu trữ ảnh WebP sản phẩm/avatar & bản sao lưu DB (`src/lib/oci/s3-sigv4.ts:L154-L221`, `storage.ts:L366-L376`) | OCI PUT: **`12.000 ms`**, DELETE: **`8.000 ms`**; ImageKit: `8s` / `3.5s` | Tác vụ xóa file chạy ngầm qua Outbox retry **`5` lần**; nếu insert DB lỗi sau khi PUT thì gọi xóa hoàn tác ngay | Không làm treo tiến trình vô hạn nhờ `AbortSignal.timeout`. Nếu OCI S3 chập chờn lúc người dùng đang tải ảnh mới, bước upload ảnh báo lỗi rõ ràng để bấm thử lại, không làm hỏng dữ liệu DB. |
| **6. Supabase Auth Cloud** (`*.supabase.co`) | Xác thực OAuth Google / Magic Link & làm tươi JWT cookie (`src/lib/supabase/server.ts`, `src/proxy.ts`) | Theo timeout fetch mặc định của Node/Supabase SDK *(chưa bọc `AbortSignal.timeout` riêng)* | Không có circuit-breaker riêng; hỗ trợ cookie dự phòng `campass_local_session` cho môi trường dev/CI | Khách vãng lai không mang cookie `sb-*` đi qua `proxy.ts` trong `0ms` mà **không gọi Supabase** (`proxy.ts:L74-L81`). Tuy nhiên nếu Supabase Auth Cloud chậm với user đã đăng nhập, `supabase.auth.getUser()` chưa có hard timeout ngắn `3.5s` như các tích hợp khác. |
| **7. VietQR P2P Napas 247 & Kênh Web Push / SMS / Zalo** | Sinh mã QR chuyển khoản lúc bàn giao (`src/modules/payments/vietqr-emvco.ts`) | **`0 ms` gọi mạng** (100% tính toán nội bộ) | Không cần retry mạng | **Điểm sáng kiến trúc:** VietQR được lập trình **100% offline chuẩn EMVCo TLV + CRC-16/CCITT-FALSE + vẽ SVG nội bộ**, không phụ thuộc `api.vietqr.io`! *(Ghi nhận trung thực: Dự án hiện **không có** tích hợp Web Push VAPID, SMS Gateway hay Zalo ZNS).* |

---

## 4.2. Cụm Dữ liệu, Đo lường & Sao lưu: `(9a) Data "firehose"`, `(9b) Copy of data` & `(9c) Data warehouse`

### 1. Thành phần `(9a) Data "firehose"` (Nhật ký Kỹ thuật, Sổ cái Kiểm toán & Đo lường Hành vi)

- **Phân loại trạng thái thực tế:** **`[GỘP THÔNG MINH (CONSOLIDATED)]`** *(Kết hợp Docker JSON Logs + In-Memory Bounded Metrics + 4 Bảng Kiểm toán Bất biến trong PostgreSQL + Sentry SDK tùy chọn; không dùng Kafka/Kinesis/ClickHouse)*.
- **Tầng Kỹ thuật & Kiểm toán (Technical Telemetry & Immutable Audit Trail):**
  1. **Structured JSON Logs & In-Memory Metrics (`src/lib/telemetry.ts:L1-L325`):**
     - `logStructuredEvent(level, event, meta)` xuất dòng JSON chuẩn `{ ts, level, event, meta }` ra `stdout`/`stderr` của container Docker (được cấu hình xoay vòng log `json-file` tối đa `10MB x 3 files` trên mỗi container trong `deploy/oracle/docker-compose.prod.yml`).
     - `recordMetric(name, value, tags)` gom số liệu (`count`, `sum`, `min`, `max`, `lastValue`) ngay trên RAM (`globalThis.__campassTelemetryStore`), khóa cứng trần **`MAX_METRIC_KEYS = 500`** (khi đầy tự xóa khóa cũ nhất theo FIFO và tăng `droppedKeys`) để chạy 24/7 không bao giờ rò rỉ bộ nhớ. Snapshot này được xuất qua `GET /api/health?deep=1` (khi có `x-health-secret`) cho máy chủ giám sát đọc.
  2. **4 Bảng Nhật ký Kiểm toán Bất biến Cấp Hạt nhân DB + Bảng Sự kiện `outbox_events`:**
     - `public.admin_audit_logs` (`src/modules/moderation/audit.ts`): Lưu mọi thao tác kiểm duyệt tin, khóa/mở user, đổi role, bật/tắt Safe-Spot kèm `actor_id`, `action`, `target_type`, `target_id`, `reason`, `metadata` JSONB và `ip_hash` (`HMAC-SHA256`, không lưu IP thô).
     - `public.camcoin_ledger_entries`: Lưu bất biến toàn bộ biến động cộng/trừ/đặt cọc/hoàn cọc/tịch thu CamCoin kèm `balance_after` và `idempotency_key`.
     - `public.user_trust_events`: Lưu lịch sử biến thiên Nhiệt độ Uy tín `36.5°C`.
     - `public.phone_reveal_audit_logs`: Lưu dấu vết mỗi lần người mua hoặc người bán mở khóa xem SĐT đối tác ở cửa sổ `T-2h` (kèm `ip_hash` và `user_agent_summary`).
     - Cả 4 bảng trên đều được gắn **Trigger PostgreSQL chặn cứng `UPDATE` và `DELETE`** (`trg_admin_audit_logs_immutable`, `trg_prevent_camcoin_ledger_mutation`, `trg_user_trust_events_immutable`, `trg_phone_reveal_audit_logs_immutable`) và tước quyền sửa/xóa khỏi tài khoản `campass_runtime` (`0013_kernel_hardening_indexes_and_audit.sql:L580-L620`).
  3. **Kiểm chứng Tự động Che mờ Dữ liệu Nhạy cảm (PII Redaction) & Sự thật về `requestId` / `correlationId`:**
     - *PII Redaction đạt mức rất nghiêm ngặt:* Mọi chuỗi và object đi qua `logStructuredEvent`, `recordMetric` hay `beforeSend` của Sentry (`src/lib/sentry.ts:L9-L89`, `src/lib/telemetry.ts:L39-L68,L160-L204`) đều bị quét đệ quy tối đa độ sâu `4`:
       - Nếu tên trường khớp biểu thức `/phone|email|otp|pin|token|secret|cookie|password|encrypted|authorization|apikey|api_key|bank|account_?number|stk/i` → ghi đè thành `"[REDACTED]"`.
       - Nếu giá trị là chuỗi văn bản chứa SĐT Việt Nam, Email, bản mã `v1:...`/`v2:...`, Bearer Token, Google API Key (`AIza...`) hay Telegram Bot Token (`bot...:...`) → hàm `scrubPiiText` tự động cắt thay bằng `[REDACTED_PHONE]`, `[REDACTED_EMAIL]`, `[REDACTED_CIPHER]`, `[REDACTED_TOKEN]`.
       - Cấu hình `Sentry.init` tắt hoàn toàn thu thập tự động `cookies: false`, `httpHeaders: false`, `httpBodies: []`, `databaseQueryData: false` (`src/lib/sentry.ts:L96-L104`).
     - *Sự thật về `requestId` / `correlationId`:* Hệ thống hiện **chưa sử dụng `AsyncLocalStorage` để sinh và đính kèm mã `requestId`/`correlationId` xuyên suốt từng dòng log của một HTTP request** (chỉ đọc `cf-ray` ở `/api/health` và truyền thủ công ngữ cảnh `{ action, route, stage, userId }` vào `captureServerException`). Khi cần truy vết một giao dịch phức tạp qua nhiều hàm, kỹ sư phải đối chiếu theo `timestamp` + `action` + `aggregateId` trong `outbox_events`.
- **Tầng Product Analytics (Đo lường Hành vi trên Website & Chống Spam Lượt Xem):**
  - Dự án **không nhúng bất kỳ script theo dõi bên thứ ba nào** (không Google Analytics, không Facebook Pixel, không PostHog/Mixpanel — giúp trang tải nhẹ và không cần xin consent cookie quảng cáo theo PDPL).
  - Đo lường sản phẩm hiện tập trung vào **bộ đếm lượt xem tin đăng `listings.views_count`** qua endpoint `POST /api/listings/[listingId]/view` (`src/app/api/listings/[listingId]/view/route.ts:L10-L60` → `recordListingViewIfEligible` tại `src/modules/catalog/service.ts:L930-L993`):
    - **3 lớp chống spam F5 & lượt xem ảo:** (1) Chặn ngay `HTTP 204` với mọi request prefetch của Next.js Router (`purpose: prefetch`, `next-router-prefetch`) và 16 họ User-Agent bot/crawler/Lighthouse/Playwright; (2) Không tính lượt xem khi chính người bán tự mở xem tin của mình (`ne(listings.sellerId, normalizedViewerId)`) hoặc tin không còn `ACTIVE`; (3) Khử trùng lặp F5 trong **30 phút** bằng `listingViewDedupeMap` trên RAM (`max 25.000 entries`) theo mã băm `sha256((viewerUserId ?? verifiedClientIp) + ':' + listingId)`.
    - **Tối ưu hiệu năng:** Câu `UPDATE listings SET views_count = views_count + 1` chủ đích **không gọi xóa cache Storefront** để tránh làm vỡ bộ đệm 128 MB mỗi khi có người xem bài. *(Khoảng trống nhỏ: Bảng `listing_bundles` chưa có cột `views_count` riêng cho trang chi tiết Combo, và chưa có bảng phễu chuyển đổi `impression → click → chat → appointment`).*

### 2. Thành phần `(9b) Copy of data` (Sao lưu Dữ liệu & Khôi phục Thảm họa — Backup Pipeline)

- **Phân loại trạng thái thực tế:** **`[CÓ HẠ TẦNG ĐỘC LẬP]`** *(Tiến trình sao lưu chạy trên `campass-cron-worker` + GitHub Actions Runner độc lập, lưu trữ từ xa trên bucket OCI Object Storage riêng biệt `campass-backups` và OCI Block Volume Snapshots)*.
- **Giải phẫu Đường ống Sao lưu, Định dạng Mã hóa `CAMPASS_BK_V2` & Diễn tập Khôi phục:**
  1. **Luồng Sao lưu Nhị phân Hằng đêm (`02:30 UTC` — `deploy/oracle/cron-outbox-and-backup.sh:L77-L148`):**
     - Kết nối tới `campass-postgres` xuất bản chụp nhất quán ở định dạng nén tùy chỉnh của PostgreSQL (`pg_dump -Fc`, có nén zlib nội bộ).
     - Đẩy luồng dữ liệu qua bộ mã hóa xác thực dạng luồng **`CAMPASS_BK_V2`** (`scripts/lib/authenticated-backup-stream.mjs:L1-L380`, viết thuần `node:crypto`, ngốn cố định `< 16 MB RAM`):
       - **Header 50 bytes:** Magic `"CAMPASS_BK_V2\0"` (14B) + `ChunkSize` `65.536` bytes (`64 KiB`, 4B) + `Salt` ngẫu nhiên 32 bytes.
       - **Dẫn xuất khóa:** `HKDF-SHA256(ikm = BACKUP_ENCRYPTION_KEY, salt, info = "campass-authenticated-backup-v2", 32 bytes)`. (Cấm truyền khóa qua tham số dòng lệnh `--key` để không lộ trong `ps aux`, `L440-L444`).
       - **Mã hóa & Toàn vẹn từng khung 64 KiB (Per-Chunk Authenticated Encryption):** Mỗi khung 64 KiB dùng **`AES-256-GCM`** với `IV` ngẫu nhiên 12 bytes riêng, `AuthTag` 16 bytes, và gắn **`AAD` 9 bytes = `chunkIndex (uint64BE) || isFinalChunk (uint8)`**. Thiết kế mật mã học này thay thế hoàn toàn checksum rời: nếu file backup bị sửa 1 bit, bị đảo thứ tự 2 khung, bị nối rác vào cuối hay **bị cắt cụt thiếu khung cuối cùng (`isFinalChunk = 1`)**, bộ giải mã sẽ phát hiện và báo lỗi ngay lập tức!
     - **Tự kiểm chứng trước khi đẩy lên mây:** Ngay sau khi ghi file `.dump.cbk2`, script chạy giải mã thử toàn bộ luồng ra `/dev/null` và kiểm tra chữ ký đầu file giải mã khớp đúng `"PGDMP"` của `pg_dump -Fc` (`--expect-magic PGDMP`), rồi mới dùng `deploy/oracle/oci-s3-upload.mjs` (hỗ trợ S3 Multipart Upload ký AWS SigV4) đẩy lên bucket riêng tư **`campass-backups`** (`daily/campass-YYYY-MM-DD.dump.cbk2`).
  2. **Luồng Sao lưu Độc lập Đám mây Thứ hai Hằng tuần (`.github/workflows/weekly-backup.yml` + `scripts/backup-encrypted-snapshot.ts:L1-L242`):**
     - Mỗi sáng Chủ nhật `03:15 UTC`, GitHub Actions xuất toàn bộ **26/26 bảng nghiệp vụ** theo đúng thứ tự phụ thuộc khóa ngoại (`TABLES_IN_BACKUP_ORDER`), nén `gzip`, mã hóa `CAMPASS_BK_V2`, chạy kiểm chứng giải mã vòng tròn đối chiếu tổng số dòng của cả 26 bảng (`verifyEncryptedSnapshotFile`), rồi cất vào **GitHub Actions Artifact (giữ 90 ngày)** đồng thời đẩy lên `campass-backups` (`snapshots/...`).
  3. **Chính sách Lưu giữ (Retention) & Quy trình Diễn tập Khôi phục (`scripts/dr-restore-drill.ts:L1-L308`):**
     - *Retention:* Bản local trên VM giữ **7 ngày**; bản trên bucket OCI `campass-backups` được Terraform Lifecycle Rule tự động xóa sau **35 ngày** (`infra/oci-terraform/storage_email_security.tf`); bản snapshot tuần trên GitHub giữ **90 ngày**; đi kèm OCI Block Volume Backup Policy cấp ổ đĩa ảo.
     - *Restore Drill tự động (`pnpm run verify:dr-drill`):* Script `dr-restore-drill.ts` giải mã `.dump.cbk2` (kiểm chứng toàn bộ các chunk GCM + magic `PGDMP`), gọi `pg_restore --clean --if-exists --no-owner --no-privileges` nạp vào một DB PostgreSQL đích cô lập (`DR_TARGET_DIRECT_URL`), sau đó tự động truy vấn `pg_tables` và `pg_trigger` xác nhận: **(a) Đủ 26/26 bảng nghiệp vụ tồn tại và đếm được dòng, (b) 100% bảng đều đang bật Row-Level Security (`rowsecurity = true`), (c) Đủ 5/5 Trigger bất biến sổ cái hoạt động**, rồi in báo cáo `Measured RTO` thực tế.
  4. **Khoảng trống Thực tế Cần Lưu ý ở `(9b)`:**
     - Hiện tại chỉ có **PostgreSQL `(4)`** có đường ống sao lưu mã hóa sang bucket/đám mây độc lập. Kho chứa ảnh sản phẩm **`campass-media`** trên OCI Object Storage chưa có kịch bản đồng bộ sao lưu sang bucket dự phòng thứ hai (nếu khóa S3 của `campass-runtime` bị lộ và kẻ tấn công gọi lệnh `DELETE` hàng loạt trên `campass-media`, file `.dump.cbk2` chỉ khôi phục được bảng `media_assets` chứ không khôi phục được byte ảnh WebP nếu chưa bật OCI Object Versioning).

### 3. Thành phần `(9c) Data warehouse` (Kho Dữ liệu Phân tích & Báo cáo Quản trị)

- **Phân loại trạng thái thực tế:** **`[CHƯA CÓ TRONG DỰ ÁN]`**
- **Sự thật vận hành & Đánh giá rủi ro hiệu năng:**
  - Dự án **hoàn toàn không có Data Warehouse riêng** (như BigQuery, ClickHouse, DuckDB/Parquet) và **không có PostgreSQL Read-Replica**.
  - Toàn bộ số liệu thống kê trên trang Quản trị `/admin` (`getAdminOverviewData` tại `src/lib/dal/admin.ts:L185-L319`) chạy **trực tiếp 10 truy vấn song song vào máy chủ PostgreSQL giao dịch chính `(4)`** ở mỗi lần tải trang (do `/admin` đặt `Cache-Control: private, no-store` và không bọc `'use cache'`), bao gồm:
    - 5 câu `SELECT count(*)::int` trực tiếp trên `listings`, `meetup_appointments`, `users` + 1 câu `loadModerationCounts` (gồm 3 subquery `COUNT` và `UNION`).
    - 2 câu đọc trực tiếp từ SQL View `public.vw_analytics_by_district` và `public.vw_analytics_by_landmark` (`0004_phase9_cron_and_views.sql:L158-L193`). Cần nhấn mạnh đây là **Standard SQL Views** (không phải `MATERIALIZED VIEW`), nên mỗi lần Admin mở `/admin`, PostgreSQL phải thực hiện `LEFT JOIN` và `GROUP BY` trực tiếp trên bảng `listings` và `meetup_appointments` thật.
  - **Đánh giá nguy cơ làm chậm giao dịch chính:** Ở quy mô vài chục nghìn tin đăng trên 4 OCPU ARM và `statement_timeout = '15s'`, các câu `COUNT` và View trên vẫn chạy nhanh nhờ chỉ mục. Tuy nhiên khi dữ liệu phình lên hàng trăm nghìn – hàng triệu dòng, việc nhiều Moderator cùng F5 `/admin` hoặc tìm kiếm `ILIKE '%q%'` kết hợp phân trang `OFFSET` trên `/admin/listings` và `/admin/users` (`src/lib/dal/admin.ts:L538-L586,L723-L775`) sẽ gây quét bảng lặp lại, ăn vào `shared_buffers = 1024MB` của giao dịch đặt hẹn/mua bán chính. Chuyển `vw_analytics_*` sang `MATERIALIZED VIEW` làm mới mỗi 15 phút hoặc bọc `cacheLife('minutes')` cho KPI tổng quan Admin sẽ triệt tiêu điểm nghẽn này ngay trên 1 VM.

---

## 4.3. Thành phần `(10) Cloud storage`

- **Phân loại trạng thái thực tế:** **`[CẤU HÌNH NGOÀI CODE / EDGE CLOUD]`** *(Kho lưu trữ đối tượng đám mây độc lập qua giao thức S3 HTTP — mặc định Production là **Oracle Cloud Infrastructure Object Storage** đứng sau Cloudflare Media CDN, có Adapter chuyển mạch sang **ImageKit** hoặc **Local Base64 Stub**).*
- **Bản đồ Lưu trữ Thực tế Theo Từng Loại Tệp:**
  1. **Ảnh món đồ lẻ (`LISTING`) & Ảnh đại diện (`USER_AVATAR`):** Lưu trên bucket **`campass-media`** của OCI Object Storage (`infra/oci-terraform/storage_email_security.tf`, `src/modules/media/storage.ts:L218-L331`), định danh theo không gian chủ sở hữu `users/<ownerId>/<assetId>-dv.webp` (ảnh đầy đủ) và `users/<ownerId>/<assetId>-dv.card.webp` (thumbnail thẻ `<= 480px`). *(Các gói Combo `listing_bundles` không lưu tệp ảnh riêng mà kế thừa mảng `previewImages` từ các món đồ con bên trong).*
  2. **Tệp sao lưu DB mã hóa (`9b`):** Lưu trên bucket riêng tư **`campass-backups`** cùng vùng OCI (`ap-singapore-1`), tách biệt hoàn toàn với bucket ảnh công khai.
  3. **Sự thật về Ảnh Đính kèm Chat & Bằng chứng Bàn giao / Khiếu nại:** Khảo sát lược đồ `messages`, `meetup_appointments` và `reports` (`src/db/schema.ts`) xác nhận: **hệ thống hiện KHÔNG hỗ trợ gửi tệp ảnh trong khung Chat, trong đơn Khiếu nại hay tải ảnh bằng chứng Bàn giao**. Mọi xác nhận bàn giao dựa trên Mã PIN 6 số / Mã QR ký HMAC / xác nhận 2 chiều. Vì vậy dự án hiện không có kho ảnh riêng tư cho người dùng cuối và không sinh Presigned GET URL ngắn hạn.

- **Giải phẫu Đường ống Xử lý Tệp Nhị Phân Từ Đầu Đến Cuối (Zero-Trust Media Pipeline):**
  1. **Nén trước tại Trình duyệt (`src/lib/media/client-compress.ts` → `upload-media-batch.ts`):** Thu nhỏ khung hình, vẽ qua Canvas để bóc lớp EXIF đầu tiên và xuất file `image/webp` mục tiêu `<= 300–512 KB` trước khi gửi lên server.
  2. **Chốt chặn Cửa ngõ `POST /api/media/upload` (`src/app/api/media/upload/route.ts:L47-L336`):**
     - Đọc luồng byte qua `readBodyWithinLimit` khóa cứng trần **`544 KB`** (`512 KB` ảnh + `32 KB` vỏ multipart); nếu vượt ngưỡng, server gọi `reader.cancel()` ngắt socket ngay lập tức mà không nạp hết body vào RAM.
     - Kiểm tra phiên đăng nhập tươi `requireUser()`, áp Rate Limit kép trên PostgreSQL (`15 ảnh/giờ/user` và `120 ảnh/giờ/IP`), và yêu cầu vượt qua Cloudflare Turnstile (ảnh đầu tiên) hoặc xuất trình cookie HttpOnly `campass_upload_pass` ký HMAC gắn chặt với `user.id` trong 10 phút (các ảnh tiếp theo trong lô).
  3. **Phẫu thuật Nhị phân RIFF, Cắt sạch 100% EXIF/GPS & Chống Bom Giải nén (`src/modules/media/webp-riff-sanitizer.ts:L153-L361`):**
     - Không tin tưởng đuôi file hay header `Content-Type` từ client: hàm `sanitizeWebpRiffBuffer` (viết thuần TypeScript theo chuẩn RFC 9649) kiểm tra chính xác chữ ký **Magic Bytes `RIFF` + kích thước tệp 32-bit + `WEBP`** (triệt tiêu 100% khả năng giả mạo file `.svg` chứa Stored XSS, `.html` hay video `.mp4` đổi tên thành `.webp`).
     - Duyệt từng chunk RIFF từ byte thứ 12: **từ chối ngay ảnh động (`ANIM`, `ANMF`, cờ Animation `0x02`)**, đọc thẳng header bitstream `VP8 ` (start code `0x9D012A`) và `VP8L` (byte `0x2F`), đối chiếu chéo với kích thước trong `VP8X` và khóa trần **`width <= 2560`, `height <= 2560`, tổng điểm ảnh `<= 6.553.600` pixels** (~26 MB RGBA tối đa — chặn đứng tấn công **Image Decompression Bomb** ảnh 50 KB nhưng khai báo 65000x65000 px làm sập RAM server!).
     - **Cắt bỏ vật lý mọi siêu dữ liệu định vị:** Áp dụng danh sách trắng tuyệt đối chỉ giữ lại `['VP8X', 'VP8 ', 'VP8L', 'ALPH']` — toàn bộ các chunk **`EXIF` (chứa tọa độ GPS phòng trọ sinh viên), `XMP `, `ICCP`** và chunk lạ đều bị loại bỏ khỏi mảng byte, xóa luôn các bit cờ `0x20 | 0x08 | 0x04` trong byte đầu của `VP8X`, rồi lắp ráp lại file WebP sạch tinh khiết. *(Ở nhánh gợi ý ảnh `/api/listings/analyze-photo`, `src/lib/media/validate-upload.ts:L75-L134` cũng kiểm tra Magic Bytes cho JPEG/PNG/WebP/HEIC và chặn cụ thể các major brand video `isom`, `mp41`, `mp42`, `qt  ` dùng chung hộp `ftyp` với HEIC).*
  4. **Sinh Biến thể Thumbnail Thẻ Sản phẩm Bằng `sharp` (`src/modules/media/webp-thumbnail.ts:L54-L99`):**
     - Với các ảnh có cạnh lớn hơn `480px`, server dùng thư viện **`sharp`** (`limitInputPixels: 6_553_600, animated: false`) co kích thước về khung **`480x480 px` (`fit: 'inside'`, WebP `quality: 74`)**, chạy lại qua `sanitizeWebpRiffBuffer` một lần nữa để đảm bảo `0` byte metadata thừa, và chỉ lưu nếu dung lượng nhỏ hơn ảnh gốc.
     - Ký request chuẩn **AWS Signature Version 4** bằng `node:crypto` thuần (`src/lib/oci/s3-sigv4.ts:L70-L191`, không cần gánh gói `@aws-sdk/client-s3` nặng nề) để `PUT` song song cả ảnh gốc `-dv.webp` lẫn ảnh thẻ `-dv.card.webp` lên OCI Object Storage kèm header `Cache-Control: public, max-age=31536000, immutable`. Khi hiển thị lưới thẻ sản phẩm trên Trang chủ / Tìm kiếm, hàm rewrite URL tự động trỏ trình duyệt tải bản `-dv.card.webp` siêu nhẹ qua `(11) CDN` Cloudflare mà tốn **\$0 phí Image Transformation**.
  5. **Thu gom Rác Ảnh Mồ Côi Tự Động (Orphan Garbage Collection — `src/modules/media/service.ts:L175-L805`):**
     - Mọi ảnh tải lên đều bắt đầu ở trạng thái `media_assets.status = 'STAGED'`. Chỉ khi người dùng hoàn tất bấm Đăng tin hoặc Lưu hồ sơ, `verifyAndAttachMediaAssetsInTx` mới khóa `FOR UPDATE`, kiểm tra `owner_id === actorUserId` (chống IDOR gắn trộm `assetId` của người khác hoặc tái sử dụng 1 ảnh cho 2 tin khác nhau) và nâng lên `'ATTACHED'`.
     - Nếu người dùng tải ảnh lên rồi đóng tab bỏ ngang: ngoài hàm dọn tức thời `cleanupOrphanedDraftImagesForUser`, cứ mỗi **1 phút** Cron Outbox chạy `enqueuePendingAndStaleMediaPurgeToOutbox` quét tối đa 50 ảnh `'STAGED'` quá **24 giờ** (cùng các ảnh `'PENDING_DELETE'` do gỡ bài/đổi avatar/xóa tài khoản PDPL), đẩy sự kiện lũy đẳng `media-purge:<assetId>` vào Outbox để gọi `DELETE` đồng bộ cả bản gốc `-dv.webp` và bản thẻ `-dv.card.webp` trên OCI Object Storage trước khi đánh dấu `'DELETED'`.


---

# CHƯƠNG 5: PHẦN LINH HỒN SẢN PHẨM — GIẢI PHẪU SỰ THẬT 11 PHÂN HỆ NGHIỆP VỤ CỐT LÕI (CHECKPOINT 4)

Toàn bộ kho mã nguồn CamPass hiện thực hóa **11 phân hệ nghiệp vụ đặc thù** dành riêng cho thị trường thanh lý đồ trọ, đổi giáo trình và tặng đồ `0đ` giữa sinh viên các cụm trường đại học Hà Nội. Dưới đây là **Hồ Sơ Giải Phẫu 7 Mục** không tô hồng cho từng phân hệ.

---

## 5.1. Nghiệp vụ 1 — Đăng Bán Món Đồ Lẻ, Động Cơ Định Giá Khấu Hao Sinh Viên & Kiểm Duyệt Tự Động 2 Tầng

1. **Bài toán thực tế & Luật chơi bất biến (Core Business Rules & Invariants):**
   - CamPass vận hành theo mô hình **Bảng tin kết nối trực tiếp phi trung gian (`COMMUNITY_P2P_ZERO_FEE` — 0% phí hoa hồng, không thu hộ tiền)**. Giá trên tin đăng là `price_vnd` (số nguyên `0 .. 50.000.000 VNĐ`); khi `is_giveaway = true` thì bất biến cấp DB ép `price_vnd = 0` và `is_negotiable = false`.
   - **Động cơ gợi ý khung giá 3 mức (`fastSellVnd <= balancedVnd <= patientVnd`):** Chạy phân vị thực tế `PERCENTILE_CONT(0.25 / 0.50 / 0.75)` trên các tin `ACTIVE`/`PASSED` cùng danh mục + tình trạng trong **90 ngày** gần nhất tại Hà Nội; nếu cỡ mẫu `< 5`, tự động fallback về bảng giá tham khảo cố định `REFERENCE_PRICE_TABLE` cho 10 danh mục x 4 mức độ mới, làm tròn bội số `5.000đ`.
   - **Bộ lọc hàng cấm không chặn oan (`moderateListingContent`):** Tẩy chữ lách luật (`v.a.p.e`, `p-0-d`, `@`, `$`), **xóa trước 20 cụm từ hợp pháp dễ trùng âm** (`AirPods`, `EarPods`, `Tripod`, `tinh dầu sả/bưởi/tràm`, `không phải sách scan`) rồi mới quét:
     - `HARD_BLOCK`: Vape/Pod/IQOS/bóng cười, pháo/vũ khí, sách scan lậu/mua bán CCCD/bằng giả → từ chối ngay và **tự động thu hồi xóa luôn các ảnh nháp vừa tải lên**.
     - `FLAG_FOR_REVIEW`: Từ khóa gạ `"chuyển khoản cọc trước"`, `"rượu ngâm"`, `"thuốc kê đơn"` → vẫn cho lưu DB nhưng đẩy vào `status = 'PENDING_REVIEW'` ẩn khỏi bảng tin công khai chờ Moderator duyệt.

2. **Cấu trúc Bảng DB & Máy trạng thái (Tables, Columns & Exact State Machine):**
   - **Bảng tham gia:** `public.listings`, `public.categories`, `public.hanoi_landmarks`, `public.media_assets`, `public.outbox_events`.
   - **Máy trạng thái `listing_status` (được khóa cứng bởi Trigger hạt nhân `trg_enforce_listing_moderation_fsm` tại `0007_phase0_security_and_rls_hardening.sql`):**
     - Khởi tạo: `(Mới đăng sạch) → ACTIVE` | `(Dính từ khóa nhạy cảm) → PENDING_REVIEW`.
     - Vòng đời giao dịch: `ACTIVE ↔ RESERVED` (khi có lịch hẹn `CONFIRMED_RESERVED` hoặc giữ suất 0đ `HOLDING`) → `PASSED` (hoàn tất bàn giao) hoặc `PAUSED_EXPIRED` (lịch hẹn quá 48h không ai xác nhận / chủ tài khoản bị tạm khóa).
     - Vòng đời kiểm duyệt & xóa: `ACTIVE / PENDING_REVIEW → HIDDEN_REPORTED` (đủ 3 báo cáo uy tín hoặc Staff ẩn) → `ACTIVE` (chỉ khi Staff bật biến phiên `SET LOCAL campass.staff_moderation = 'on'`) hoặc `REMOVED` (trạng thái kết thúc vĩnh viễn kèm `deleted_at = NOW()`, `images = '[]'`). Trigger DB chặn cứng không cho người bán thường tự đổi tin `PENDING_REVIEW` / `HIDDEN_REPORTED` / `REMOVED` về lại `ACTIVE`.

3. **Đường đi của dữ liệu từ Giao diện Trình duyệt xuyên qua sơ đồ `(1)` → `(11)`:**
   - Sinh viên mở `/sell` (`SellListingForm.tsx`) → chọn ảnh điện thoại → trình duyệt nén Canvas WebP (`client-compress.ts`) → gửi `POST /api/media/upload` qua `(1) DNS` → `(11)/(2) Cloudflare + Caddy` → `(3) Web App` lọc nhị phân RIFF cắt EXIF + `sharp` tạo bản `.card.webp` → đẩy lên `(10) OCI Object Storage` + ghi `media_assets (STAGED)` ở `(4) PostgreSQL`.
   - Nếu người dùng bấm gợi ý AI hoặc chọn danh mục: gọi `POST /api/listings/analyze-photo` hoặc `estimateListingPriceAction` qua `(8) Pricing/AI Service`.
   - Khi bấm **"Đăng tin"**: `useSellListingSubmit.ts` sinh khóa `idempotencyKey` → gọi `createListingAction` (`src/actions/listing.actions.ts:L63-L121`) → qua `ActionGateway` (RAM Shield + Auth DB + Zod + SQL Rate Limit `15 tin/giờ/user` + `(4)` Transactional Idempotency) → khóa và chuyển `media_assets` sang `ATTACHED`, ghi `listings` + ghi sự kiện `LISTING_PUBLISHED_MATCH_WISHLIST` vào `(6a) outbox_events` trong cùng 1 transaction → gọi `updateStorefrontCacheTags` xóa RAM cache `(5)` → `(6b) Cron Worker` kích Outbox sau `<= 60s` bắn thông báo khớp Wishlist.

4. **Cơ chế Chống Đụng Độ Đồng Thời, Khóa Dòng & Lũy Đẳng:**
   - Bọc toàn bộ `createListingForUser` trong `runWithTransactionalIdempotency` (`scope: 'catalog.create_listing'`, khóa nguyên tử trên `public.rate_limits` TTL 15 phút): bấm đúp nút Đăng tin không bao giờ sinh 2 bài trùng.
   - Bên trong transaction tạo bài, `verifyAndAttachMediaAssetsInTx` khóa `SELECT ... FROM media_assets WHERE ... FOR UPDATE` (`media/service.ts:L255-L270`), chặn tuyệt đối 2 request song song gắn cùng 1 `assetId` vào 2 tin đăng khác nhau.
   - Khi người bán bấm xóa tin (`deleteMyListingForUser`, `catalog/service.ts:L518-L692`), hệ thống khóa `listings FOR UPDATE`, tự động tìm mọi `meetup_appointments` đang mở để hoàn trả cọc `CamCoin` (`refundAppointmentStakeIfAnyInTx`), hủy lịch hẹn và xếp lịch xóa file ảnh trên `(10)` qua Outbox.

5. **Chốt chặn Bảo mật & Quyền riêng tư riêng của luồng này:**
   - **Chống IDOR gắn trộm Combo & Ảnh:** Kiểm tra `targetBundle.sellerId === seller.id` (`catalog/service.ts:L241-L255`) và `asset.ownerId === seller.id` (`media/service.ts:L307-L312`).
   - **Chống chèn URL ảnh ngoài / SSRF / Lộ GPS `.heic`:** `isAllowedListingImageUrl` (`catalog/service.ts:L61-L99`) chỉ cho phép đúng hostname `ik.imagekit.io` hoặc `NEXT_PUBLIC_OCI_MEDIA_CDN_URL` qua `https:` cổng `443` và chặn cứng đuôi `.heic`/`.heif`.
   - **Bảo vệ trẻ vị thành niên `MINOR_16_17`:** Chặn đăng danh mục `18+`, khóa trần giá `<= 3.000.000đ` và bắt buộc chọn điểm hẹn có `is_minor_safe_spot = true` (`catalog/service.ts:L282-L298`).
   - **Bảo mật Giá sàn Bí mật:** Cột `listings.auto_accept_floor_price_vnd` không bao giờ được `SELECT` trong `searchListings` hay `getListingDetailBySlug` (`search/service.ts:L844-L887`), nên không bao giờ rò rỉ xuống RSC payload hay JSON-LD phía người mua.

6. **Sự thật trần trụi — Các trường hợp biên chưa kín hoặc độ vênh giữa Backend và Frontend:**
   - **Thiếu hoàn toàn tính năng Chỉnh sửa Tin đăng (No Edit Listing Flow):** Khảo sát toàn bộ `src/actions/listing.actions.ts` và `src/modules/catalog/service.ts` xác nhận dự án **chỉ có Tạo mới (`createListingAction`) và Xóa vĩnh viễn (`deleteMyListingAction`), chưa có hàm hay màn hình sửa tiêu đề, mô tả, ảnh hoặc hạ giá tin đã đăng**! Nếu sinh viên gõ sai 1 chữ hoặc muốn giảm giá để pass nhanh hơn, cách duy nhất hiện tại là xóa bài cũ (làm mất toàn bộ `views_count`, `favorites_count` và các phòng chat đang hỏi dở) rồi đăng lại bài mới.
   - Trong `deleteMyListingForUser` (`catalog/service.ts:L540-L595`), code khóa `listings FOR UPDATE` ở dòng `545` **trước** khi gọi `refundAppointmentStakeIfAnyInTx` (khóa `users`) và `UPDATE meetup_appointments` ở dòng `598` — ngược thứ tự `meetup_appointments → listings` của `moderateListingAsStaff` (`moderation/service.ts:L226-L257`), tiềm ẩn nguy cơ deadlock hiếm gặp nếu người bán bấm xóa tin đúng mili-giây người mua/hệ thống đang chuyển trạng thái lịch hẹn của chính tin đó.

7. **Bằng chứng mã nguồn:**
   - Backend & Schema: `src/modules/catalog/service.ts:L138-L692`, `src/modules/catalog/pricing-engine.ts:L51-L292`, `src/lib/moderation.ts:L14-L141`, `src/actions/listing.actions.ts:L57-L216`.
   - Frontend: `src/app/(storefront)/sell/page.tsx:L1-L82`, `src/components/listings/SellListingForm.tsx`, `src/components/listings/sell/useSellListingSubmit.ts`.

---

## 5.2. Nghiệp vụ 2 — Gom Combo / Bundle Thanh Lý Chuyển Trọ & Quét Ảnh Góc Phòng AI Snap-to-Bundle

1. **Bài toán thực tế & Luật chơi bất biến:**
   - Sinh viên cuối khóa trả phòng trọ thường cần thanh lý 3–15 món lặt vặt cùng lúc trước ngày trả chìa khóa (`move_out_deadline`, bắt buộc ở tương lai) để chia sẻ **1 đường link duy nhất** lên nhóm Facebook trường thay vì đăng 10 bài lẻ bị trôi.
   - **Sự thật cốt lõi về Mô hình Quan hệ Cha – Con giữa Combo và Món lẻ:**
     - Gói Combo (`listing_bundles`) đóng vai trò là **Kệ Gom Nhóm Động (Dynamic Grouped Showcase)** chứa tối thiểu `2` món đồ con (`listings.bundle_id → listing_bundles.id`, tối đa `15` món khi tạo nhanh).
     - **Combo KHÔNG có giỏ hàng hay nút "Đặt mua trọn gói 1 giao dịch" riêng:** Bảng `meetup_appointments` và `price_offers` chỉ nối khóa ngoại vào từng `listings.id` đơn lẻ! Trên giao diện `/bundles/[slug]` (`BundleItemsGrid.tsx:L234-L249`), người mua bấm *"Hỏi mua"* hoặc *"Đặt lịch xem"* trên từng món đồ con đang `ACTIVE` (hoặc bấm nút liên hệ chung trỏ về `firstActiveItemId`, `BundleDetailInteractive.tsx:L103,L231`).
     - **Ràng buộc sống-còn tự động:** Khi bất kỳ món đồ con nào bên trong chuyển sang `RESERVED` (có người chốt lịch hẹn) hoặc `PASSED` (đã bàn giao hoặc chủ phòng bấm gạch ngang 1 chạm), trang Combo tự động gạch ngang món đó (`isCrossedOut = status !== 'ACTIVE'`), trừ ngay `remainingActiveCount`, trừ `remainingReferencePriceVnd`, nâng thanh tiến độ `% đã pass`, và đổi `updated_at` của Combo để làm mới tức thì tấm ảnh Poster OpenGraph `1200x630` khi chia sẻ link!
   - **Luật An toàn cho `MINOR_16_17` trên Combo:** Không chỉ từng món lẻ phải `<= 3.000.000đ` và không thuộc danh mục `18+`, mà **tổng giá trị tham khảo cộng gộp của toàn bộ các món trong Combo cũng bị khóa cứng `<= 3.000.000đ`** (`bundles/service.ts:L287-L303,L568-L579`).

2. **Cấu trúc Bảng DB & Máy trạng thái:**
   - **Bảng tham gia:** `public.listing_bundles` (`status`: `'ACTIVE' | 'CLOSED'`), `public.listings` (khóa ngoại `bundle_id ON DELETE SET NULL`).
   - **Máy trạng thái Combo cha (`bundle_status`):**
     - `ACTIVE → CLOSED`: Khi chủ phòng tự đóng (`toggleMyBundleStatusAction`), Admin đóng (`setBundleStatusAsStaff`), chủ phòng bị khóa/xóa tài khoản, hoặc Cron `campass_nightly_cleanup()` quét thấy `move_out_deadline < NOW()` lúc `02:00` sáng (`0013:L492-L501`).
     - `CLOSED → ACTIVE`: Khi chủ phòng hoặc Staff mở lại. Khi Combo ở trạng thái `CLOSED`, trang `/bundles/[slug]` ẩn khỏi khách vãng lai (`404` + `noindex`), chỉ hiển thị bản xem trước riêng tư không cache cho chính chủ hoặc Staff (`bundles/[slug]/page.tsx:L124-L207`).
   - **Máy trạng thái gạch ngang 1 chạm của chủ phòng (`toggleBundleItemPassedForSeller`):** Chỉ cho phép lật `ACTIVE ↔ PASSED`; **chặn cứng** việc mở lại `PASSED → ACTIVE` nếu món đồ đó đã từng hoàn tất qua một lịch hẹn chính thức `COMPLETED_PASSED` (chống gian lận bán 1 món nhiều lần hoặc phá lịch sử uy tín, `bundles/service.ts:L802-L822`), và chặn can thiệp khi món đang `RESERVED`, `PENDING_REVIEW`, `HIDDEN_REPORTED`, `REMOVED`.

3. **Đường đi của dữ liệu xuyên qua sơ đồ `(1)` → `(11)`:**
   - *Nhánh AI Snap-to-Bundle (`/bundles/new` → `BundleAiRoomScanner.tsx`):* Người bán tải 1 ảnh chụp toàn cảnh góc phòng → gọi `analyzeRoomPhotoForBundleAction` (`bundle.actions.ts:L207-L288`, giới hạn `15 lượt/ngày/user`) → `(8) AI Service` kiểm tra quyền sở hữu `assetId` / lọc RIFF WebP, kiểm tra cầu dao `isGeminiCircuitOpen`, gọi Gemini 2.0 Flash (`timeout 3.5s`) tách tối đa `8` món đồ → lọc cạo sạch URL/SĐT/STK + lọc hàng cấm → chạy song song `estimateMarketPriceBand` trên `(4) DB` đính khung giá gợi ý cho từng món → đổ sẵn vào form tạo Combo.
   - *Nhánh Lưu Combo:* Hỗ trợ 2 chế độ: (a) Gom các tin lẻ `ACTIVE` sẵn có (`createRoomClearingBundleAction`) hoặc (b) Tạo mới đồng thời 1 Combo + 2..15 tin lẻ con trong 1 lần bấm (`createQuickBundleWithItemsAction`) → ghi nguyên tử vào `(4) PostgreSQL` → xóa tag `'bundles-feed'`, `'home-storefront'`, `'listings-feed'` ở `(5) RAM Cache`.

4. **Cơ chế Chống Đụng Độ Đồng Thời, Khóa Dòng & Lũy Đẳng:**
   - Khi gom nhiều tin lẻ có sẵn vào Combo (`createRoomClearingBundleForUser`, `bundles/service.ts:L183-L350`), hệ thống chạy `runWithTransactionalIdempotency` và **khóa toàn bộ các dòng `listings` được chọn theo thứ tự UUID tăng dần `.orderBy(asc(listings.id)).for('update')`**, kiểm tra không có món nào vừa bị người khác đặt giữ chỗ hoặc vừa được đưa vào một Combo `ACTIVE` khác, rồi mới `INSERT listing_bundles` và `UPDATE listings SET bundle_id = ...`.

5. **Chốt chặn Bảo mật & Quyền riêng tư:**
   - **Chống SSRF & Prompt Injection trên AI Snap-to-Bundle (`snap-to-bundle.ts:L62-L95,L141-L146,L248-L291`):** Từ chối tuyệt đối mọi chuỗi URL từ client; nếu truyền `assetId` thì bắt buộc `asset.ownerId === actorUserId` và hostname khớp đúng `NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT` với `redirect: 'error'`; ghi chú `userNote` của người dùng bị escape XML nhốt trong thẻ `<user_note>` kèm chỉ thị chống ghi đè luật hệ thống; đầu ra AI bị Zod cắt sạch mọi SĐT/STK/link lừa đảo.

6. **Sự thật trần trụi — Các trường hợp biên chưa kín hoặc độ vênh giữa Backend và Frontend:**
   - **Tạo Combo Nhanh (`createQuickBundleWithItemsForUser`) không hỗ trợ gắn ảnh cho từng món con và bỏ sót bắn thông báo Wishlist:** Tại `bundles/service.ts:L612-L631`, toàn bộ 2..15 món con sinh ra từ luồng Tạo Combo Nhanh đều bị gán cứng `images: []` (rỗng ảnh!) và không gọi `enqueueOutboxEvent(LISTING_PUBLISHED_MATCH_WISHLIST)`. Kết hợp với việc chưa có tính năng Sửa tin đăng (mục 5.1), các món đồ tạo từ AI Snap-to-Bundle / Quick Bundle **sẽ vĩnh viễn không có ảnh sản phẩm riêng** trừ khi xóa đi đăng lẻ từng món ở `/sell` rồi mới gom lại!
   - **Đóng Combo cha (`CLOSED`) không tự động ẩn các món lẻ con:** Khi chủ phòng hoặc Cron đêm chuyển `listing_bundles.status = 'CLOSED'`, các món đồ con bên trong vẫn giữ nguyên `listings.status = 'ACTIVE'` và vẫn tiếp tục xuất hiện bình thường trên trang `/search` như các món lẻ độc lập.
   - Chưa có chức năng sửa thông tin Combo (đổi hạn trả phòng `move_out_deadline`, sửa ghi chú ưu đãi) hay thêm/bớt món khỏi một Combo đã tạo.

7. **Bằng chứng mã nguồn:**
   - Backend: `src/modules/bundles/service.ts:L181-L1200`, `src/modules/ai/snap-to-bundle.ts:L130-L616`, `src/actions/bundle.actions.ts:L61-L288`.
   - Frontend: `src/app/(storefront)/bundles/[slug]/page.tsx:L1-L288`, `src/components/bundles/BundleDetailInteractive.tsx:L1-L250`, `src/components/bundles/detail/BundleItemsGrid.tsx:L1-L280`, `src/components/bundles/BundleAiRoomScanner.tsx`.

---

## 5.3. Nghiệp vụ 3 — Phiên Chợ Tặng Đồ `0đ` Giờ Vàng (`Flash-Drop`) & Cửa Sổ Ưu Tiên 15 Phút Đầu Cho Sinh Viên `.edu.vn`

1. **Bài toán thực tế & Luật chơi bất biến:**
   - Đồ tặng miễn phí `0đ` (giáo trình cũ, quạt, bàn học) rất dễ bị phe gom đồ (scalpers) hoặc tài khoản ảo càn quét sạch trong vài giây để mang đi bán lại. CamPass giải bài toán này bằng **4 tầng luật bất biến**:
     1. *Cửa sổ Ưu tiên 15 phút đầu sau khi đăng (`evaluateGiveawayEarlyAccess`):* Trong 15 phút đầu tiên tính từ `listings.created_at`, chỉ sinh viên đã xác thực **`.edu.vn`** VÀ không có cờ bùng hẹn (`no_show_flags === 0`) VÀ đạt ngưỡng đóng góp (`trust_score >= 110` hoặc `completed_passes_count >= 1`) mới được nhắn tin hỏi xin hoặc đặt lịch hẹn.
     2. *Khung giờ mở phiên Flash-Drop (`flash_drop_starts_at`):* Nếu tin tặng có ấn định giờ mở phiên, sinh viên đã xác thực `.edu.vn` được mở nút bấm nhận suất **sớm hơn 15 phút** so với tài khoản thường (`giveaway-flash.ts:L317-L335`).
     3. *Ngưỡng Nhiệt độ Uy tín Tối thiểu:* Tài khoản từng bùng hẹn bị tụt `manner_temp_celsius < 34.0°C` bị khóa hoàn toàn quyền nhận đồ tặng `0đ` (`canClaimGiveaway`, `giveaway-flash.ts:L216-L223`).
     4. *Hạn ngạch Công bằng & Giữ chỗ 15 phút:* Mỗi sinh viên chỉ được giữ/nhận tối đa **`2` món đồ `0đ`/ngày** (tính theo mốc `00:00 – 24:00` giờ `Asia/Ho_Chi_Minh`, `giveaway-flash.ts:L79-L92,L338-L365`). Khi bấm **"Giữ suất 0đ"**, món đồ lập tức khóa sang `RESERVED` cho người đó trong **15 phút** để kịp chọn điểm hẹn Safe-Spot; nếu sau 15 phút không chốt lịch hẹn, hệ thống tự động thu hồi suất và mở lại `ACTIVE` cho cộng đồng.

2. **Cấu trúc Bảng DB & Máy trạng thái:**
   - **Bảng tham gia:** `public.giveaway_claims`, `public.listings`, `public.meetup_appointments`, `public.outbox_events`.
   - **Máy trạng thái `giveaway_claim_status`:**
     - `HOLDING` (vừa bấm giữ suất, hiệu lực `expires_at = now + 15m`) → `CONVERTED_TO_APPOINTMENT` (khi người nhận gửi đặt lịch hẹn `createAppointmentInDatabase` trong vòng 15 phút).
     - `HOLDING → EXPIRED_RELEASED` (khi Outbox `GIVEAWAY_HOLD_EXPIRE_CHECK` chạy ở phút thứ 15 hoặc Cron `campass_expire_stale_appointments` quét thấy quá hạn mà chưa có lịch hẹn mở, trả `listings.status` từ `RESERVED → ACTIVE`).
     - `HOLDING / CONVERTED_TO_APPOINTMENT → CANCELLED` (khi hủy lịch hẹn, gặp không lấy `MET_NO_DEAL`, bị báo bùng hẹn `NO_SHOW_FLAGGED`, hoặc xóa tài khoản).

3. **Đường đi của dữ liệu xuyên qua sơ đồ `(1)` → `(11)`:**
   - Người mua xem `/items/[slug]` → bấm nút giữ suất trên `FlashGiveawayBox.tsx` → gọi `claimGiveawayFlashAction` (`listing.actions.ts:L276-L330`, Rate Limit `12 lần/phút/user`) → `(4) PostgreSQL` chạy transaction `claimFlashGiveawayInDomain` khóa dòng, đổi `listings.status = 'RESERVED'`, ghi `giveaway_claims (HOLDING)` và xếp sẵn 1 sự kiện hẹn giờ `GIVEAWAY_HOLD_EXPIRE_CHECK` (`next_retry_at = now + 15m`) vào `(6a) outbox_events` → xóa cache `(5)` → sau 15 phút `(6b) Cron Worker` gọi Outbox chạy `releaseExpiredGiveawayHoldInDb` nhả khóa nếu người nhận bỏ ngang.

4. **Cơ chế Chống Đụng Độ Đồng Thời, Khóa Dòng & Lũy Đẳng:**
   - Khi 50 sinh viên cùng bấm nhận 1 chiếc quạt `0đ` ở đúng giây mở phiên:
     1. Tuân thủ Hiến pháp khóa dòng: `SELECT ... FROM listings WHERE id = $1 FOR UPDATE` **trước**, sau đó mới `SELECT ... FROM users WHERE id = $2 FOR UPDATE` (`giveaway-flash.ts:L178-L206`).
     2. Chốt chặn kép bằng câu lệnh `UPDATE listings SET status = 'RESERVED' WHERE id = $1 AND status = 'ACTIVE' AND is_giveaway = true RETURNING id` (`L368-L386`) CỘNG VỚI Partial Unique Index vật lý **`idx_giveaway_claims_one_active_hold` (`UNIQUE (listing_id) WHERE status = 'HOLDING'`)** (`0011_phase_e4_giveaway_flash_claims.sql`). Người thứ nhất thắng trong `< 20ms`; 49 người còn lại nhận kết quả lịch sự `ALREADY_CLAIMED` (`0` lỗi 500, `0` overselling).
     3. Hỗ trợ replay lũy đẳng kép: nếu chính người thắng bấm đúp (trùng `idempotency_key` hoặc đang có `HOLDING` còn hạn trên cùng `listing_id`), hàm trả về lại ngay suất giữ chỗ hiện có (`IDEMPOTENT_REPLAY`, `L226-L289`).

5. **Chốt chặn Bảo mật & Quyền riêng tư:**
   - Cổng `evaluateGiveawayEarlyAccess` không chỉ ẩn nút trên giao diện mà được **cưỡng chế lại ở tầng Server trên cả 3 lối vào**: tạo phòng chat (`messaging/service.ts:L306-L329`), gửi tin nhắn chat (`messaging/service.ts:L551-L565`) và tạo lịch hẹn (`appointments/service.ts:L339-L367`) — kẻ gom đồ dùng `curl`/script gọi thẳng Action cũng không thể lách qua 15 phút ưu tiên `.edu.vn`.

6. **Sự thật trần trụi — Các trường hợp biên chưa kín hoặc độ vênh giữa Backend và Frontend:**
   - **Độ vênh trường `flash_drop_starts_at` khi Đăng tin:** Cột `listings.flash_drop_starts_at` đã được thiết kế đầy đủ trong DB Schema, trong `claimFlashGiveawayInDomain` (`giveaway-flash.ts:L317-L335`) và trên widget hiển thị `FlashGiveawayBox.tsx`, **nhưng `createListingSchema` (`src/modules/catalog/service.ts:L138-L186`) và form đăng bán `/sell` hiện chưa có ô nhập `flashDropStartsAt` cho người bán chọn giờ mở phiên**! Do đó mọi tin tặng `0đ` do người dùng thật đăng hiện nay đều có `flash_drop_starts_at = NULL` (mở nhận ngay kèm luật ưu tiên 15 phút `.edu.vn` từ `created_at`, chỉ dữ liệu seed/DB mới có mốc hẹn giờ tương lai).

7. **Bằng chứng mã nguồn:**
   - Backend: `src/modules/catalog/giveaway-flash.ts:L144-L633`, `src/lib/early-access-guard.ts:L44-L136`, `src/db/migrations/0011_phase_e4_giveaway_flash_claims.sql:L1-L51`, `src/db/migrations/0013_kernel_hardening_indexes_and_audit.sql:L287-L329`.
   - Frontend: `src/components/listings/detail/FlashGiveawayBox.tsx`, `src/app/(storefront)/items/[slug]/page.tsx`.

---

## 5.4. Nghiệp vụ 4 — Trả Giá Văn Minh 1 Chạm (`-5% / -10% / -15%`) & Cơ Chế Giá Sàn Tự Chốt Bí Mật

1. **Bài toán thực tế & Luật chơi bất biến:**
   - Để loại bỏ văn hóa mặc cả ép giá vô lý ("trả 1/3 giá") làm nản lòng sinh viên pass đồ, CamPass **cấm nhập số tiền trả giá tự do từ bàn phím**. Người mua chỉ được chọn đúng 1 trong 3 nút chiết khấu văn minh: **`-5%`**, **`-10%`** hoặc **`-15%`** (chỉ áp dụng cho tin bán `price_vnd >= 20.000đ` và `is_negotiable = true`).
   - Server tự tính `offeredPriceVnd` làm tròn về bội số `5.000đ` và đảm bảo luôn nhỏ hơn giá niêm yết (`computeOfferedPriceVnd`, `offers.ts:L155-L169`).
   - **Cơ chế Giá sàn Tự chốt Bí mật (`auto_accept_floor_price_vnd`):** Lúc đăng bài, người bán có thể cài trước mức giá sàn chấp nhận được (nằm trong khoảng `[50% giá niêm yết, < 100% giá niêm yết]`). Nếu mức trả giá của người mua `>= auto_accept_floor_price_vnd`, hệ thống **tự động chốt ngay lập tức (`AUTO_ACCEPTED`) trong `0` giây** mà không cần chờ người bán online bấm duyệt!
   - Mỗi cặp `(buyer_id, listing_id)` chỉ được có tối đa **1** đề nghị `PENDING` trong vòng **24 giờ**. Đề nghị đã được duyệt (`ACCEPTED` / `AUTO_ACCEPTED`) có hiệu lực trong **24 giờ** kể từ lúc phản hồi để người mua đặt lịch hẹn với mức giá ưu đãi đó.

2. **Cấu trúc Bảng DB & Máy trạng thái:**
   - **Bảng tham gia:** `public.price_offers`, `public.listings`, `public.conversations`, `public.messages`, `public.outbox_events`.
   - **Máy trạng thái `price_offer_status`:**
     - Lúc gửi: `(Khớp giá sàn bí mật) → AUTO_ACCEPTED` | `(Thấp hơn giá sàn / không cài giá sàn) → PENDING`.
     - Người bán phản hồi trong 24h: `PENDING → ACCEPTED` | `PENDING → REJECTED`.
     - Quá hạn 24h: `PENDING → EXPIRED` (khi người bán bấm duyệt muộn tại `offers.ts:L498-L512`, khi chạy `campass_nightly_cleanup`, hoặc khi chủ tài khoản xóa tài khoản PDPL).

3. **Đường đi của dữ liệu xuyên qua sơ đồ `(1)` → `(11)`:**
   - Người mua bấm chip `-5% / -10% / -15%` trên `/items/[slug]` hoặc trong phòng chat `/messages` → gọi `submitPriceOfferAction` (`listing.actions.ts:L218-L247`) → `(4) PostgreSQL` chạy transaction khóa tin đăng, tính giá, ghi `price_offers`, tự động `UPSERT` phòng chat `conversations` + chèn tin nhắn thẻ hệ thống `message_type = 'PRICE_OFFER'` và đẩy `PRICE_OFFER_RECEIVED` vào `(6a) outbox_events` (nếu `PENDING`) → người bán nhận Telegram/Email qua `(6b) + (8)` → bấm **Đồng ý / Từ chối** ngay trên bong bóng chat (`respondPriceOfferAction`) → ghi tin nhắn phản hồi + bắn `PRICE_OFFER_RESPONDED` cho người mua vào đặt lịch hẹn.

4. **Cơ chế Chống Đụng Độ Đồng Thời, Khóa Dòng & Lũy Đẳng:**
   - Yêu cầu client truyền `idempotencyKey` định dạng UUID bắt buộc (`submitPriceOfferSchema`, `offers.ts:L123`), có Unique Index trên `price_offers.idempotency_key` để replay kết quả nếu mạng chập chờn.
   - Thứ tự khóa chống Deadlock khi người bán phản hồi: khóa `listings FOR UPDATE` trước → khóa `price_offers FOR UPDATE` sau (`offers.ts:L452-L470`), cộng thêm Partial Unique Index `uq_price_offers_one_pending_per_buyer_listing` dưới PostgreSQL.

5. **Chốt chặn Bảo mật & Quyền riêng tư:**
   - Server tuyệt đối không nhận số tiền `offeredPriceVnd` từ client (chỉ nhận `discountPercent` thuộc `5 | 10 | 15`).
   - Khi người mua tiến hành Đặt lịch hẹn (`createAppointmentInDatabase`, `appointments/service.ts:L373-L408,L437-L475`), Server kiểm tra lại lần 2 ngay bên trong Transaction tạo lịch hẹn xem người mua đó có thực sự sở hữu một bản ghi `price_offers` ở trạng thái `ACCEPTED` / `AUTO_ACCEPTED` chưa quá hạn 24h khớp đúng số tiền hay không — chặn hoàn toàn trò sửa tay `agreedReferencePriceVnd` thấp hơn giá niêm yết!

6. **Sự thật trần trụi — Các trường hợp biên chưa kín hoặc độ vênh giữa Backend và Frontend:**
   - **Không có cơ chế Tự động Hủy các Offer cạnh tranh khi chốt đơn:**
     - Khi Người bán bấm `ACCEPT` lời trả giá của Người mua A, món đồ **vẫn ở trạng thái `ACTIVE`** (chưa giữ chỗ) và các lời trả giá `PENDING` của Người mua B, C **không bị tự động từ chối** (Người bán thậm chí có thể bấm `ACCEPT` cho cả A và B, ai đặt lịch hẹn và được Người bán bấm `ACCEPT_RESERVE` trước thì người đó thắng giữ chỗ).
     - Ngay cả khi Người bán đã chốt giữ chỗ lịch hẹn `CONFIRMED_RESERVED` với Người mua A (đổi `listings.status = 'RESERVED'`), hệ thống cũng **không chạy câu lệnh `UPDATE` đóng các `price_offers` hay các `meetup_appointments (PENDING_ACCEPT)` cạnh tranh đang treo của Người mua B, C** — các bản ghi cạnh tranh đó vẫn nằm ở trạng thái chờ (nhưng bị chặn không cho duyệt thêm nhờ chốt `listing.status !== 'ACTIVE'`) cho đến khi Cron 24h quét sang `EXPIRED` / `EXPIRED_NO_RESPONSE`.
   - **Bỏ quên kiểm tra cờ `listing.isNegotiable` ở Backend:** Trong `submitPriceOfferForBuyer` (`src/modules/catalog/offers.ts:L230-L274`), câu `SELECT` và khối `if` kiểm tra `isGiveaway` và `priceVnd >= 20_000`, nhưng **quên kiểm tra `if (!listing.isNegotiable)`**! Dù trên giao diện `/items/[slug]` có ẩn hộp trả giá khi người bán tắt thương lượng (`isNegotiable = false`), nếu gọi trực tiếp Server Action `submitPriceOfferAction` với `listingId` có `is_negotiable = false`, Backend vẫn cho phép tạo đề nghị trả giá (và nếu tin không cài giá sàn thì vẫn bắn thông báo làm phiền người bán).

7. **Bằng chứng mã nguồn:**
   - Backend: `src/modules/catalog/offers.ts:L35-L593`, `src/modules/appointments/service.ts:L373-L475`, `src/actions/listing.actions.ts:L218-L274`.
   - Frontend: `src/components/listings/detail/CivilizedPriceOfferBox.tsx`, `src/components/chat/RealtimeChatRoom.tsx`.

---

## 5.5. Nghiệp vụ 5 — Đặt Lịch Hẹn Safe-Spot / Ga Metro, Cọc `CamCoin`, Mở Khóa Bàn Giao `T-2h`, QR/PIN/VietQR & Xử Lý Bùng Hẹn (`No-Show`)

1. **Bài toán thực tế & Luật chơi bất biến:**
   - CamPass không vận chuyển COD mà tối ưu cho **gặp mặt kiểm tra đồ trực tiếp tại các Điểm hẹn An toàn (`Safe-Spots`)**: cổng trường đại học có bảo vệ, sảnh KTX, thư viện, nhà sách lớn và các nhà ga tuyến Metro 2A (Cát Linh – Hà Đông) & Metro 3 (Nhổn – Cầu Giấy).
   - **Thuật toán gợi ý 3 Điểm hẹn Trung điểm (`recommendMidpointSafeSpots`):** Nếu người mua và người bán cách nhau `> 12 km` (ví dụ Nội thành ↔ Hòa Lạc / Gia Lâm), thuật toán **không lấy trung điểm đường chim bay giữa đồng không mông quạnh** mà ưu tiên thẳng cổng trường gần nơi giữ đồ nhất (`SELLER_CAMPUS_GATE`); nếu cả hai cùng nội thành `<= 12 km`, thuật toán tính trung điểm địa lý và cộng điểm thưởng `-0.25 km` cho các Ga Metro nằm trong bán kính `<= 6 km` của cả hai bên (`METRO_CORRIDOR_MIDPOINT`).
   - **Chống tài khoản hay bùng hẹn:** Bất kỳ ai bị từ **`>= 2` đối tác khác nhau** báo cáo bùng hẹn (`NO_SHOW_FLAGGED`) trong 30 ngày gần nhất sẽ bị khóa quyền tạo lịch hẹn mới (`countDistinctNoShowReportersLast30Days`, `appointments/service.ts:L174-L199,L242-L252`).
   - **Luật Mở khóa theo Mốc Thời gian (`CONFIRMED_RESERVED` vs Cửa sổ `T-2h`):**
     - *Số điện thoại liên hệ (`Click-to-Reveal`):* Mở quyền bấm xem ngay khi Người bán chấp nhận giữ chỗ (`status === 'CONFIRMED_RESERVED'`), có ghi sổ kiểm toán từng lần bấm.
     - *Cửa sổ Bàn giao `T-2h` (`now >= meetup_scheduled_at - 2 giờ`):* Đúng 2 tiếng trước giờ hẹn, hệ thống đồng loạt: (1) bắn thông báo nhắc hẹn `APPOINTMENT_REMINDER_2H` qua Outbox, (2) mở khóa hiển thị **Mã PIN 6 số** và **Mã QR Handshake động xoay vòng mỗi 60 giây** trên màn hình Người mua, (3) mở khóa **Mã VietQR P2P Napas 247** đúng số tiền chốt và nội dung `CP <mã hẹn>`, (4) mở khóa nút **Xác nhận bàn giao** (chặn tuyệt đối chốt đơn ảo từ xa sớm hơn 2 tiếng trước giờ hẹn!).
   - **Phân tầng phương thức xác nhận bàn giao:**
     - Nếu món đồ `> 150.000đ` HOẶC có bật đặt cọc `15 CamCoin` mỗi bên HOẶC có thành viên `16–17 tuổi`: **Bắt buộc Người bán quét QR động 60s (hoặc nhập Mã PIN 6 số / mã dự phòng 6 số)** do Người mua đưa trực tiếp tại điểm hẹn (nhập sai `5` lần khóa cứng chống brute-force).
     - Nếu món đồ `<= 150.000đ`, không cọc CamCoin và cả hai `>= 18 tuổi`: Cho phép **Xác nhận 1 chạm chéo từ cả 2 phía** (`buyer_confirmed_passed_at` + `seller_confirmed_passed_at`) hoặc quét QR/PIN để chốt tức thì.

2. **Cấu trúc Bảng DB & Máy trạng thái:**
   - **Bảng tham gia:** `public.meetup_appointments`, `public.listings`, `public.hanoi_landmarks`, `public.users`, `public.camcoin_ledger_entries`, `public.user_trust_events`, `public.phone_reveal_audit_logs`, `public.giveaway_claims`, `public.outbox_events`.
   - **Máy trạng thái `appointment_status` (8 trạng thái):**
     - `PENDING_ACCEPT` (Người mua gửi lời mời hẹn) →
       - Người bán duyệt: `CONFIRMED_RESERVED` (sinh PIN 6 số mã hóa AES-256-GCM, đổi `listings.status → RESERVED`, khóa cọc `15 CamCoin`/bên nếu chọn, hẹn giờ Outbox `T-2h`).
       - Hủy khi đang chờ: `CANCELLED_EARLY`.
       - Quá 24h người bán không trả lời (Cron 5 phút): `EXPIRED_NO_RESPONSE` (cứu tin tặng 0đ về lại `ACTIVE`).
     - Từ `CONFIRMED_RESERVED` →
       - Hoàn tất bàn giao (từ `T-2h` trở đi, đủ QR/PIN hoặc 2 bên cùng bấm): `COMPLETED_PASSED` (`listings.status → PASSED`, hoàn cọc + thưởng CamCoin + tăng `manner_temp_celsius` + `+5 trust_score` cho cả 2 bên).
       - Đã gặp xem đồ nhưng không ưng (`MET_NO_DEAL`): Hoàn cọc 100% cho cả 2 bên, `0` phạt uy tín, mở lại `listings.status → ACTIVE`.
       - Hủy trước giờ hẹn (`CANCEL_EARLY`): Hoàn cọc CamCoin; nếu hủy sát giờ `< 2h` trước giờ hẹn thì phạt người hủy `-0.8°C` nhiệt độ uy tín (`LATE_CANCEL`), mở lại `listings.status → ACTIVE`.
       - Báo cáo đối phương không đến sau giờ hẹn (`FLAG_NO_SHOW`, khi `now >= meetup_scheduled_at`): `NO_SHOW_FLAGGED` — hoàn cọc cho người đến đúng hẹn, **tịch thu cọc `15 CamCoin` của kẻ bùng hẹn**, cộng `no_show_flags + 1`, phạt nặng **`-2.5°C`** nhiệt độ uy tín, mở lại `listings.status → ACTIVE`.
       - Quá 48h sau giờ hẹn không bên nào bấm gì (Cron 5 phút): `EXPIRED_UNCONFIRMED` (hoàn cọc tự động cho cả 2 bên, chuyển tin sang `PAUSED_EXPIRED`).

3. **Đường đi của dữ liệu xuyên qua sơ đồ `(1)` → `(11)`:**
   - Người mua chọn điểm hẹn & giờ trên `/appointments?newListing=...` hoặc `MeetupProposalSheet.tsx` trong khung chat → vượt Cloudflare Turnstile → gọi `createMeetupAppointmentAction` (`appointment.actions.ts:L61-L121`) → `(4) PostgreSQL` ghi `meetup_appointments (PENDING_ACCEPT)` + tin nhắn thẻ `MEETUP_PROPOSAL` + Outbox `APPOINTMENT_NOTIFY` → Người bán nhận Telegram/Email bấm chấp nhận (`transitionAppointmentAction('ACCEPT_RESERVE')`) → Tới mốc `T-2h`, Người mua mở `/appointments/[id]` lấy mã VietQR P2P (`getBuyerMeetupVietQrAction`) chuyển khoản trực tiếp vào STK ngân hàng người bán và đưa màn hình QR động 60s (`getBuyerHandshakeQrAction`) cho Người bán quét (`completeAppointmentWithHandshakeAction`) → chốt đơn nguyên tử và xóa cache `(5)`.

4. **Cơ chế Chống Đụng Độ Đồng Thời, Khóa Dòng & Lũy Đẳng:**
   - Chống tạo lịch hẹn trùng bằng `meetup_appointments.idempotency_key` (Unique Index) + Partial Unique Index `uq_appointments_one_pending_per_buyer_listing`.
   - Chống 2 lịch hẹn cùng khóa 1 món đồ bằng khóa dòng `meetup_appointments FOR UPDATE` → `listings FOR UPDATE` kết hợp Partial Unique Index vật lý **`uq_appointments_one_confirmed_per_listing` (`UNIQUE (listing_id) WHERE status = 'CONFIRMED_RESERVED'`)**.
   - Trước mọi bước cộng/trừ cọc CamCoin và nhiệt độ uy tín của 2 bên, code luôn gom `[buyerId, sellerId].sort()` khóa dòng `users FOR UPDATE` theo thứ tự từ điển UUID tăng dần (`appointments/service.ts:L911-L920,L1114-L1123,L1244-L1253`, `qr-handshake.ts:L520-L529`) — triệt tiêu 100% Deadlock `40P01`.

5. **Chốt chặn Bảo mật & Quyền riêng tư:**
   - **Strict Actor DTO Projection (`appointments/dto.ts:L141-L224`):** Hàm `toAppointmentDetailActorDTO` cắt bỏ 100% `handoverPinEncrypted`, `phoneEncrypted`, `dateOfBirth` và ép cứng `buyerHandoverPinToReadInPerson = null`, `buyerHandshakeQr = null` khi `viewerRole === 'SELLER'` (người bán không bao giờ tự đọc được PIN/QR từ DevTools để tự chốt khống một mình lấy điểm thưởng!).
   - **Stateless TOTP-style QR Handshake (`qr-handshake.ts:L55-L271`):** Ký `HMAC-SHA256` bằng khóa dẫn xuất `HKDF` tách biệt khỏi khóa mã hóa PII (`cp1.<appointmentId>.<minuteBucket>.<sig16hex>`), chỉ chấp nhận bucket phút hiện tại `t` và `t - 1` (tối đa 120 giây), so khớp bằng `crypto.timingSafeEqual`.
   - **Bảo vệ STK Ngân hàng VietQR (`payments/service.ts:L117-L162,L306-L479`):** STK người bán mã hóa `AES-256-GCM` gắn AAD `user:<id>:bank_account`; chỉ giải mã trên RAM server để vẽ mã QR SVG khi đúng người trong cuộc mở xem trong khung `T-2h` của lịch hẹn `CONFIRMED_RESERVED` có giá `> 0đ` (chống kẻ gian gạ quét QR chuyển cọc từ xa trước khi gặp).

6. **Sự thật trần trụi — Các trường hợp biên chưa kín hoặc độ vênh giữa Backend và Frontend:**
   - **Phát hiện Lỗi Logic "Vùng Chết 60 Phút `[T-3h, T-2h)` Không Thể Hủy Lịch Hẹn" (`src/modules/appointments/service.ts:L902-L908`):**
     Hãy xem chính xác 6 dòng code xử lý `CANCEL_EARLY` trên lịch hẹn `CONFIRMED_RESERVED`:
     ```ts
     const isLateCancelUnder2h = timeRemainingMs < EARLIEST_HANDOVER_LEAD_MS; // < 2 giờ
     if (!isLateCancelUnder2h && timeRemainingMs < THREE_HOURS_MS) {          // từ 2 giờ đến < 3 giờ!
       return actionErr('CONFLICT', 'Chỉ được hủy lịch không phạt trước giờ hẹn ít nhất 3 tiếng.');
     }
     ```
     Hệ quả toán học: Trước giờ hẹn `> 3 tiếng` thì hủy được (không phạt); sát giờ hẹn `< 2 tiếng` thì **cũng hủy được** (bị phạt `-0.8°C`); nhưng nếu người dùng có việc đột xuất muốn hủy ở khoảng **`2 tiếng 00 phút` đến `2 tiếng 59 phút` trước giờ hẹn**, hệ thống lại **chặn cứng không cho hủy** (bắt người dùng phải chờ thêm tới dưới 2 tiếng rồi chịu phạt `-0.8°C` mới bấm hủy được)!
   - **Chưa có tính năng Đổi giờ / Dời điểm hẹn (No Reschedule Flow):** Một khi đã tạo lịch hẹn, hai bên không thể sửa `meetup_scheduled_at` hay `meetup_landmark_id` mà phải bấm hủy lịch cũ rồi tạo lại lịch mới.
   - **Báo cáo Bùng hẹn (`FLAG_NO_SHOW`) là đơn phương tức thì ngay phút `T+0`:** Ngay khi đồng hồ điểm `now >= meetup_scheduled_at` (chưa có khoảng đệm chờ 15–30 phút trễ xe/tắc đường Hà Nội), bất kỳ bên nào bấm `FLAG_NO_SHOW` trước sẽ ngay lập tức tịch thu `15 CamCoin` và trừ `-2.5°C` của đối phương mà chưa có bước khiếu nại/đối chứng hai chiều.

7. **Bằng chứng mã nguồn:**
   - Backend: `src/modules/appointments/service.ts:L86-L1771`, `src/modules/appointments/qr-handshake.ts:L55-L615`, `src/modules/appointments/metro-midpoint.ts:L69-L140`, `src/modules/appointments/dto.ts:L141-L224`, `src/modules/payments/service.ts:L191-L479`, `src/modules/payments/vietqr-emvco.ts:L157-L272`.
   - Frontend: `src/app/(account)/appointments/page.tsx`, `src/app/(account)/appointments/[id]/page.tsx`, `src/components/appointments/CreateAppointmentCard.tsx`, `src/components/chat/MeetupProposalSheet.tsx`.

---

## 5.6. Nghiệp vụ 6 — Sàn Đổi Giáo Trình Theo Mã Môn (`Book Swap`) & Bảng Tin Cần Mua / Chào Món 1 Chạm (`Wanted Board`)

1. **Bài toán thực tế & Luật chơi bất biến:**
   - Đầu mỗi học kỳ, tân sinh viên cần tìm cùng lúc 4–8 cuốn giáo trình đại cương theo mã học phần (ví dụ Bách Khoa `MI1111`, `MI1121`, `IT1110`, `PH1110`). Mua lẻ từ 6 người khác nhau tốn 6 chuyến đi; trong khi các anh chị khóa trên vừa qua môn lại đang giữ nguyên bộ sách đó và cần tìm sách kỳ sau.
   - **Động cơ Ghép cặp Đổi Giáo trình (`findBookSwapMatches`):**
     1. *Gom trọn túi sách theo Đàn anh (`sellerBundles`):* Tìm các tin `ACTIVE` cùng trường (`university_code`) khớp danh sách tối đa `10` mã môn cần tìm (`neededCourseCodes`), tự động chọn cuốn rẻ nhất mỗi môn của từng người bán, tính tổng tiền trọn bộ, chọn điểm hẹn Safe-Spot phổ biến nhất của đàn anh đó và xếp hạng theo: **`Số môn khớp nhiều nhất DESC` → `Nhiệt độ uy tín DESC` → `Tổng giá rẻ nhất ASC`**.
     2. *Phát hiện Đổi chéo 1-1 (`mutualSwaps`):* Đối chiếu xem trong số các đàn anh đang có sách mình cần, có ai đồng thời đang mở tin `wanted_requests (OPEN)` tìm đúng mã môn mình đang muốn pass đi (`offeringCourseCodes`) hay không → gắn huy hiệu **`"Khớp đổi chéo 1-1!"`**.
   - **Luật Bảng tin Cần Mua (`wanted_requests`) & Chào món 1 chạm (`wanted_pitches`):**
     - Mỗi sinh viên chỉ được mở đồng thời tối đa **`5` tin Cần Mua (`OPEN`)**, tự động hết hạn sau **`14 ngày`**.
     - Người bán chỉ được bấm **"Chào món 1 chạm"** bằng một tin đăng `ACTIVE` thuộc chính quyền sở hữu của mình, không được tự chào vào bài của mình, và mỗi tin đăng chỉ được chào 1 lần duy nhất vào 1 yêu cầu Cần Mua.

2. **Cấu trúc Bảng DB & Máy trạng thái:**
   - **Bảng tham gia:** `public.wanted_requests` (`status`: `'OPEN' | 'FULFILLED' | 'EXPIRED' | 'CLOSED'`), `public.wanted_pitches` (`status`: `'SENT' | 'VIEWED' | 'ACCEPTED' | 'DISMISSED'`), `public.listings`, `public.outbox_events`.
   - **Máy trạng thái thực tế:**
     - `wanted_requests`: `OPEN → FULFILLED / CLOSED` (chủ bài tự đóng qua `closeWantedRequestAction` hoặc xóa tài khoản) | `OPEN → EXPIRED` (khi quá hạn 14 ngày — được dọn tự động ngay lúc user đăng tin mới tại `wanted/service.ts:L439-L448` và trong Cron đêm `campass_nightly_cleanup`).
     - `wanted_pitches`: Khởi tạo ở trạng thái `'SENT'`.

3. **Đường đi của dữ liệu xuyên qua sơ đồ `(1)` → `(11)`:**
   - Sinh viên vào `/book-swap` gõ mã môn cần tìm + mã môn đang có → SSR/Action chạy `findBookSwapMatches` trên `(4) PostgreSQL` (kết hợp cache kệ sách mẫu ở `(5)`) trả về danh sách túi sách gom theo đàn anh & kèo đổi chéo 1-1.
   - Nếu chưa có sách, sinh viên sang `/wanted` đăng tin Cần Mua (`createWantedRequestAction`) → Người bán có sách lướt `/wanted` bấm **"Chào món có sẵn"** chọn tin đăng của mình (`pitchListingToWantedAction`) → ghi `wanted_pitches` + đẩy `WANTED_PITCH_RECEIVED` vào `(6a) outbox_events` → `(6b) + (8)` bắn Telegram/Email báo cho người mua mở xem link món đồ để đặt hẹn.

4. **Cơ chế Chống Đụng Độ Đồng Thời, Khóa Dòng & Lũy Đẳng:**
   - Chống lách trần 5 tin Cần Mua bằng cách bọc trong `runWithTransactionalIdempotency` và **khóa dòng `users FOR UPDATE`** (`wanted/service.ts:L388-L397`) trước khi hết hạn tin cũ và đếm `COUNT(*) WHERE status = 'OPEN'`.
   - Khi Chào món (`pitchListingToWantedForSeller`, `L548-L693`), hệ thống khóa dòng `wanted_requests FOR UPDATE` để đảm bảo tin Cần Mua chưa bị đóng ở mili-giây trước đó, đồng thời dựa vào ràng buộc cứng `UNIQUE (wanted_request_id, listing_id)` chặn tuyệt đối 2 request song song chào trùng 1 món.

5. **Chốt chặn Bảo mật & Quyền riêng tư:**
   - Chống IDOR tuyệt đối khi chào món: kiểm tra `listing.sellerId === actorUserId` (`wanted/service.ts:L604-L609`) để kẻ xấu không thể lấy `listingId` của người khác đi spam chào hàng.
   - Áp đầy đủ cổng độ tuổi động `MINOR_16_17` lên tin Cần Mua (cấm tìm danh mục `18+`, trần ngân sách `max_budget_vnd <= 3.000.000đ`, bắt buộc chọn điểm mốc `is_minor_safe_spot = true`, `wanted/service.ts:L417-L436`) và phân trang bảng `/wanted` bằng con trỏ Keyset ký `HMAC-SHA256` (`encodeWantedCursor`, `L70-L104`).

6. **Sự thật trần trụi — Các trường hợp biên chưa kín hoặc độ vênh giữa Backend và Frontend:**
   - **3 trên 4 trạng thái của `wanted_pitches` chưa được nối dây (Partial State Machine):** Dù enum `wantedPitchStatusEnum` trong `src/db/schema.ts` khai báo 4 trạng thái `('SENT', 'VIEWED', 'ACCEPTED', 'DISMISSED')`, toàn bộ codebase hiện **chỉ ghi `'SENT'` lúc tạo pitch**, chưa có bất kỳ Server Action hay nút giao diện nào chuyển trạng thái sang `'VIEWED'`, `'ACCEPTED'` hay `'DISMISSED'` (người mua xem danh sách món được chào rồi bấm thẳng sang trang `/items/[slug]` để chat/đặt hẹn).
   - **"Khớp đổi chéo 1-1" trên `/book-swap` là ghép cặp khám phá (Discovery Matching), chưa có giao dịch Hoán đổi Barter Kép:** Khi hệ thống phát hiện A có sách B cần và B có sách A cần, giao diện dẫn A sang hồ sơ / tin đăng của B để tự nhắn tin hẹn gặp chứ chưa có loại lịch hẹn hoán đổi khóa nguyên tử cả 2 cuốn sách trong cùng 1 `meetup_appointment`.

7. **Bằng chứng mã nguồn:**
   - Backend: `src/modules/books/swap-matcher.ts:L125-L571`, `src/modules/wanted/service.ts:L307-L1084`, `src/actions/wanted.actions.ts:L1-L130`.
   - Frontend: `src/app/(storefront)/book-swap/page.tsx`, `src/app/(storefront)/wanted/page.tsx`.

---

## 5.7. Nghiệp vụ 7 — Danh Sách Yêu Thích (`Favorites`), Săn Từ Khóa Học Kỳ (`Wishlists`) & Hệ Thống Thông Báo Đa Kênh

1. **Bài toán thực tế & Luật chơi bất biến:**
   - Hệ thống tách bạch rõ ràng 2 nhu cầu "yêu thích / săn đồ" của sinh viên thành 2 bảng và 2 luồng riêng biệt:
     1. **Lưu tin đang bán (`public.favorites` — trang `/dashboard/saved`):** Cho phép cả khách chưa đăng nhập bấm thả tim lưu tạm tối đa `50` món đồ trên `localStorage` (`SavedItemsContext.tsx`), tự động gộp lên PostgreSQL ngay khi đăng nhập (`syncGuestFavoritesForUser`) và **gom nhóm danh sách đã lưu theo từng Người bán** trên giao diện để sinh viên tiện hẹn mua nhiều món trong 1 lần gặp.
     2. **Đăng ký Săn đồ / Săn giáo trình học kỳ (`public.listing_wishlists` — trang `/dashboard/wishlist`):** Người dùng cài đặt bộ lọc `(keyword, courseCode, district, maxPriceVnd)` hoặc dán nguyên thời khóa biểu học kỳ vào công cụ `huntSemesterTextbooks` (`src/lib/wishlist/semester-book-hunter.ts`). Ngay khi có người bán khác đăng một tin mới `ACTIVE` khớp điều kiện, hệ thống tự động bắn cảnh báo cho người đang săn (khử trùng lặp theo `user_id` để mỗi người chỉ nhận tối đa **1 thông báo duy nhất** cho 1 tin mới dù có nhiều từ khóa cùng khớp).
   - **Luật Định tuyến Thông báo Đa kênh Bảo vệ Quota (`routeUserNotification`):**
     - *Ưu tiên 1 — Telegram Bot 1-Chạm (`0đ`, không giới hạn, cứu thông báo đẩy trên iPhone iOS):* Nếu người nhận có kênh `TELEGRAM` đang `is_active = true`, gửi ngay qua Telegram Bot API (`timeout 3.5s`) và **không gửi Email trùng**. Nếu người dùng đã chặn Bot (`HTTP 400/403`), hệ thống tự động hạ `is_active = false` rồi chuyển tiếp sang kênh Email.
     - *Ưu tiên 2 — Email Có Tiết lưu & Phân tầng Quota (`300 email/ngày`):* Chặn gộp tối đa **1 email thông báo Chat mỗi `2 giờ`** (`EMAIL_CHAT_THROTTLE_WINDOW_MS`), cắt thông báo Wishlist qua Email khi `ENABLE_WISHLIST_EMAILS=false` hoặc khi tổng email trong ngày chạm mốc `180`, cắt email Chat/Reminder ở mốc `240` để dành trọn `60` suất dự phòng cuối cùng trong ngày cho mã xác thực `EDU_OTP` (hoặc tự động failover sang Resend / OCI SMTP).

2. **Cấu trúc Bảng DB & Máy trạng thái:**
   - **Bảng tham gia:** `public.favorites` (khóa chính kép `(user_id, listing_id)`), `public.listing_wishlists` (`is_active`, `last_notified_at`), `public.notification_channels` (`channel_type`: `'TELEGRAM' | 'EMAIL_PREFS'`, `destination`, `is_active`, `last_notified_at`), `public.listings` (`favorites_count`).
   - **Chú ý trung thực về Kiến trúc Thông báo:** Dự án **KHÔNG có bảng `in_app_notifications` và KHÔNG có biểu tượng "Chuông thông báo In-App" lưu danh sách thông báo trên thanh Header**. Toàn bộ thông báo sự kiện được đẩy ra ngoài qua **Telegram + Email**, còn trên giao diện Web chỉ hiển thị huy hiệu số tin chưa đọc của Hộp thư Chat (`conversations.unread_count_*`) và huy hiệu số báo cáo chờ duyệt của Admin.

3. **Đường đi của dữ liệu xuyên qua sơ đồ `(1)` → `(11)`:**
   - *Liên kết Telegram 1 chạm (`/dashboard/profile` → `TelegramNotificationCard.tsx`):* Server đóng gói nhị phân `36 bytes` (`16B UUID + 4B uint32 expiresAt + 16B HMAC-SHA256` dẫn xuất qua HKDF) thành chuỗi Base64URL đúng `48` ký tự (`<= 64` ký tự giới hạn `/start` của Telegram, hạn dùng 10 phút) → Sinh viên bấm mở ứng dụng Telegram ấn `Start` → Máy chủ Telegram gọi `POST /api/webhooks/telegram` xuyên qua `(1)/(2)` vào `(3)` → xác thực header `x-telegram-bot-api-secret-token` bằng `timingSafeEqual`, ngắt liên kết cũ nếu `chat_id` từng gắn tài khoản khác và bật `notification_channels (TELEGRAM, is_active = true)` ở `(4) DB`.
   - *Luồng bắn cảnh báo Wishlist:* Tin đăng mới `ACTIVE` ghi sự kiện `LISTING_PUBLISHED_MATCH_WISHLIST` vào `(6a) outbox_events` → `(6b) Cron Worker` kích hoạt `notifyMatchingWishlistsForNewListing` quét bảng `listing_wishlists` theo từng lô Keyset `250` dòng (`id ASC`, trần an toàn `2.500` dòng/sự kiện), mở rộng từ khóa qua Từ điển Tiếng lóng Hà Nội rồi gọi `(8) Notification Router`.

4. **Cơ chế Chống Đụng Độ Đồng Thời, Khóa Dòng & Lũy Đẳng:**
   - Thao tác bấm/bỏ Thả tim (`toggleFavoriteListingForUser` và `syncGuestFavoritesForUser`, `wishlist/service.ts:L108-L267`) dùng `INSERT ... ON CONFLICT (user_id, listing_id) DO NOTHING RETURNING listing_id` và `DELETE ... RETURNING listing_id` trong cùng Transaction; **chỉ khi mảng `RETURNING` có phần tử thực sự thay đổi mới cộng/trừ `listings.favorites_count`** (`GREATEST(0, favorites_count - 1)`), đảm bảo bấm đúp thả tim nhiều luồng không bao giờ làm lệch số đếm `favorites_count`!

5. **Chốt chặn Bảo mật & Quyền riêng tư:**
   - **Không lộ Telegram `chat_id` xuống trình duyệt:** Hàm `getNotificationStatusForUser` (`telegram.ts:L387-L413`) chỉ `SELECT channel_type, is_active` và trả boolean `{ telegramConnected, emailThrottledEnabled }`, tuyệt đối không bao giờ đọc hay serialize cột `destination` (`chat_id` cá nhân trên Telegram) xuống Client Component.

6. **Sự thật trần trụi — Các trường hợp biên chưa kín hoặc độ vênh giữa Backend và Frontend:**
   - **Chưa có thông báo khi món đồ trong `favorites` bị bán mất, sắp hết hạn hoặc giảm giá:** Hệ thống Wishlist Alert hiện **chỉ chạy 1 chiều duy nhất lúc một tin lẻ mới được đăng (`LISTING_PUBLISHED_MATCH_WISHLIST`)** (và như đã chỉ ra ở mục 5.1 & 5.2, hệ thống chưa có luồng sửa giảm giá tin cũ cũng như bỏ sót bắn sự kiện Wishlist khi đăng Combo nhanh). Những người đã bấm lưu tim một món đồ trong `/dashboard/saved` sẽ thấy nhãn `"Đã pass"` khi tự mở lại trang `/dashboard/saved`, chứ hệ thống không bắn Telegram/Email báo *"Món bạn thích vừa có người đặt hẹn / đã bán mất"*.
   - Bảng `listing_wishlists` chưa áp giới hạn số lượng bản ghi tối đa trên mỗi người dùng (khác với `wanted_requests` khóa cứng 5 tin/user), dù đã có Rate Limit ở `ActionGateway` và trần quét `2.500` dòng ở Worker.

7. **Bằng chứng mã nguồn:**
   - Backend: `src/modules/wishlist/service.ts:L56-L375`, `src/modules/wishlist/matching.ts:L58-L238`, `src/modules/notifications/router.ts:L69-L224`, `src/modules/notifications/telegram.ts:L122-L569`, `src/app/api/webhooks/telegram/route.ts`.
   - Frontend: `src/context/SavedItemsContext.tsx`, `src/app/(account)/dashboard/saved/page.tsx`, `src/app/(account)/dashboard/wishlist/page.tsx`, `src/components/notifications/TelegramNotificationCard.tsx`.

---

## 5.8. Nghiệp vụ 8 — Nhắn Tin / Chat Giữa Người Mua – Người Bán, Lá Chắn Chống Lừa Đảo Đặt Cọc & Tự Ẩn Tin Khi Đủ 3 Báo Cáo Uy Tín

1. **Bài toán thực tế & Luật chơi bất biến:**
   - Mỗi cuộc hội thoại (`conversations`) được định danh duy nhất cho một cặp **`(listing_id, buyer_id)`** (cùng 1 người mua hỏi cùng 1 món đồ chỉ có đúng 1 phòng chat xuyên suốt).
   - **Tối ưu "Zero-DB-Write trên GET" (`resolveConversationOrDraftListingForBuyer`):** Khi người mua bấm *"Hỏi mua"* dẫn tới `GET /messages?listingId=...`, Server **tuyệt đối không tự tạo dòng `conversations` rỗng trong DB** (chống bot/crawler quét link sinh hàng vạn phòng chat rác); chỉ khi người mua thực sự gõ và bấm gửi tin nhắn (hoặc gửi trả giá / đặt hẹn), phòng chat mới được `UPSERT` nguyên tử.
   - **Lá chắn An toàn Nội dung Chat 3 Lớp (`inspectChatMessageSafety` tại `src/lib/moderation.ts:L151-L188`):**
     1. *Chặn link rút gọn & tên miền lừa đảo cọc tiền:* Chặn ngay `bit.ly`, `tinyurl.com`, `t.me`, link IP trần `http://1.2.3.4`, tên miền rác `.xyz / .top / .click / .loan / .work`.
     2. *Chặn gạ mua bán hàng cấm trong chat:* Chặn `vape / pod / iqos / pháo nổ` (vẫn miễn trừ `AirPods`).
     3. *PIN Leak Guard chống lừa lấy mã bàn giao từ xa:* Ngay khi món đồ của phòng chat đó đang có lịch hẹn `CONFIRMED_RESERVED`, bộ lọc tự động bật `enforcePinLeakGuard: true` (`messaging/service.ts:L569-L586`) — **chặn đứng mọi tin nhắn chứa chuỗi 6 chữ số độc lập hoặc `"mã pin: 123456"`** để người mua không bị kẻ gian dụ nhắn mã PIN qua mạng làm mất cọc CamCoin!
   - **Cơ chế Báo cáo Vi phạm Chống "Weaponized Reporting" (`submitListingReportForUser`):** Một tin đăng bị báo cáo **chỉ tự động chuyển sang ẩn tạm thời (`HIDDEN_REPORTED`)** khi tích lũy đủ **`>= 3` báo cáo từ các tài khoản KHÁC NHAU**, mà mỗi tài khoản báo cáo đó phải thỏa mãn đồng thời: **(a) không bị khóa/xóa, (b) tuổi tài khoản `>= 3 ngày` VÀ (c) đã xác thực `.edu.vn` HOẶC đã có `>= 1` giao dịch hoàn tất thật** (`catalog/service.ts:L712-L865`). Nhờ vậy, kẻ xấu tạo 10 nick clone mới trong đêm để bấm report dìm bài đối thủ sẽ không bao giờ làm ẩn được bài của sinh viên thật!

2. **Cấu trúc Bảng DB & Máy trạng thái:**
   - **Bảng tham gia:** `public.conversations`, `public.messages` (`message_type`: `'TEXT' | 'PRICE_OFFER' | 'MEETUP_PROPOSAL'`), `public.reports` (`status`: `'OPEN' | 'RESOLVED_REMOVED' | 'DISMISSED'`).
   - **Máy trạng thái Báo cáo `report_status`:** `OPEN` (mới gửi; nếu đủ 3 người báo cáo đạt chuẩn uy tín thì đẩy `listings.status` từ `ACTIVE → HIDDEN_REPORTED`) → Moderator xử lý trên `/admin/moderation`: `RESOLVED_REMOVED` (gỡ bài vĩnh viễn) hoặc `DISMISSED` (khôi phục bài về `ACTIVE`).

3. **Đường đi của dữ liệu xuyên qua sơ đồ `(1)` → `(11)`:**
   - Người dùng gửi tin nhắn trong `RealtimeChatRoom.tsx` → gọi `sendChatMessageAction` (`chat.actions.ts`, Rate Limit `40 tin/phút/user`) → `(4) PostgreSQL` kiểm tra `inspectChatMessageSafety`, chạy `runWithTransactionalIdempotency` chèn `messages`, tăng `unread_count_*` trên `conversations` và ghi `NEW_CHAT_MESSAGE_NOTIFY` vào `(6a) outbox_events`.
   - Ở đầu bên kia, hook `useChatRoomSync.ts` chạy **Adaptive HTTP Delta Polling** (`3.5 giây/lần` khi mở tab, `12 giây/lần` khi rảnh > 45s, `0 req/s` khi ẩn tab) gọi `GET /api/conversations/[id]/delta?afterIso=...&afterId=...` lấy về đồng thời: **(1) các tin nhắn mới không trùng lặp, (2) trạng thái lịch hẹn mới nhất, (3) đề nghị trả giá đang hoạt động** để cập nhật thanh công cụ đầu phòng chat theo thời gian thực.

4. **Cơ chế Chống Đụng Độ Đồng Thời, Khóa Dòng & Lũy Đẳng:**
   - `UPSERT` phòng chat dùng `ON CONFLICT (listing_id, buyer_id) DO UPDATE` nên 2 request mở hội thoại cùng lúc không bao giờ lỗi `23505`.
   - Gửi tin nhắn bọc `runWithTransactionalIdempotency` (`scope: 'messaging.send_message'`).
   - Con trỏ Delta Sync so khớp cặp thứ tự toàn phần `(created_at > afterIso) OR (created_at = afterIso AND id > afterId)` (`messaging/service.ts:L741-L755`), đảm bảo 2 tin nhắn ghi cùng đúng 1 mili-giây không bao giờ bị nuốt mất tin thứ hai.
   - Báo cáo vi phạm khóa `listings FOR UPDATE` ngay đầu transaction (`catalog/service.ts:L747-L760`) và chặn trùng bằng kiểm tra `(listing_id, reporter_id)`.

5. **Chốt chặn Bảo mật & Quyền riêng tư:**
   - Mọi truy vấn đọc tin nhắn (`syncConversationMessagesForUser`, `queryConversationDeltaForUser`) đều kiểm tra cứng `buyer_id = viewerUserId OR seller_id = viewerUserId` (chống IDOR đọc trộm phòng chat người khác) và chạy `sanitizePublicMessageMetadata` cắt sạch mọi khóa lạ trong cột JSONB `messages.metadata`.
   - Nội dung tin nhắn hiển thị qua React JSX text escaping tự nhiên (không dùng `dangerouslySetInnerHTML`), triệt tiêu Stored XSS.

6. **Sự thật trần trụi — Các trường hợp biên chưa kín hoặc độ vênh giữa Backend và Frontend:**
   - **Khung Chat chưa hỗ trợ gửi ảnh chụp thực tế tình trạng món đồ:** Như đã kiểm chứng ở Chương 4 (`10 Cloud storage`), `sendMessageSchema` chỉ nhận chuỗi văn bản `content` (`1..1000` ký tự), chưa có đính kèm ảnh trong phòng chat.
   - **PIN Leak Guard có thể chặn nhầm khi nhắn số tiền chẵn 6 chữ số viết rời:** Biểu thức `/(?:^|\s)\d{6}(?:\s|$)/` (`src/lib/moderation.ts:L176`) được kích hoạt khi đang có lịch hẹn `CONFIRMED_RESERVED`; nếu sinh viên gõ câu `"Mình bớt còn 150000 nhé"` (viết số `150000` có khoảng trắng hai bên, không gắn chữ `đ` hay dấu chấm `150.000`), tin nhắn sẽ bị chặn nhầm bởi thông báo `[PIN Leak Guard]`.

7. **Bằng chứng mã nguồn:**
   - Backend: `src/modules/messaging/service.ts:L214-L1190`, `src/lib/moderation.ts:L143-L188`, `src/modules/catalog/service.ts:L694-L875`, `src/app/api/conversations/[conversationId]/delta/route.ts:L1-L115`.
   - Frontend: `src/components/chat/RealtimeChatRoom.tsx`, `src/components/chat/useChatRoomSync.ts`, `src/app/(account)/messages/page.tsx`.

---

## 5.9. Nghiệp vụ 9 — Nhiệt Độ Uy Tín `36.5°C` (`Manner Temp`), Thuật Toán Bắt Đồ Thị Cày Điểm `Sybil Ring`, Đánh Giá Mù 2 Chiều 7 Ngày & Sổ Cái `CamCoin`

1. **Bài toán thực tế & Luật chơi bất biến:**
   - Lấy cảm hứng từ chỉ số thân nhiệt con người `36.5°C`, mỗi tài khoản khởi đầu ở **`36.5°C`** (`[0.0°C .. 99.0°C]`) và **`100` điểm `trust_score`**, cùng ví điểm cộng đồng phi tiền mặt **`CamCoin`** (tuyệt đối không nạp/rút bằng tiền thật để không trở thành ví điện tử trung gian thanh toán).
   - **Công thức Toán học & Chống Cày Điểm Vòng Tròn (`manner-temp.ts:L87-L295`):**
     - *Xác thực `.edu.vn` lần đầu:* Cộng duy nhất 1 lần **`+1.5°C`**, **`+25 trust_score`** và thưởng **`+150 CamCoin`**.
     - *Hoàn tất bàn giao (`COMPLETED_PASSED`):* Mức tăng nhiệt độ suy giảm theo số lần giao dịch lặp lại $c$ giữa cùng 1 cặp và tăng theo logarit giá trị món đồ $P$:
       $$\Delta T = \text{round}_{0.1}\!\left(\frac{0.4}{1 + 2c} \cdot \min\!\left(2.0,\; \ln\!\left(1 + \frac{\max(P, 20000)}{50000}\right)\right)\right)$$
       Kèm trần tăng tối đa **`+2.0°C / 7 ngày`** cho mỗi cá nhân.
     - *Thuật toán Đồ thị Phát hiện Vòng Tròn Cày Điểm Khép Kín (`detectSybilRingInDb`):* Trước khi cộng nhiệt độ, hệ thống dựng đồ thị vô hướng từ lịch sử `COMPLETED_PASSED` trong **30 ngày** gần nhất quanh 2 bên tối đa `3` bước nhảy (`LIMIT 100` cạnh). Nếu giao dịch mới khép kín một chu trình độ dài `>= 3` (ví dụ `A → B → C → A`) VÀ thành phần liên thông đó chỉ gồm **`<= 5` tài khoản chơi khép kín với nhau không hề giao dịch với bất kỳ người ngoài nào**, hệ thống nhận diện đây là **Sybil Ring**, ép `deltaCelsius = 0` và đóng dấu kiểm toán `'SYBIL_RING_SUPPRESSED'`!
     - *Phạt phi đối xứng rất nặng:* Hủy hẹn sát giờ `< 2h` bị trừ **`-0.8°C`**; Bùng hẹn `NO_SHOW` bị trừ **`-2.5°C`** (gấp ~6 lần một giao dịch tốt!). Dưới `34.0°C` bị khóa quyền nhận đồ tặng `0đ`.
   - **Quy tắc Kinh tế Sổ cái `CamCoin` (`camcoin/service.ts:L16-L23,L514-L641`):**
     - Kiếm điểm: Xác thực `.edu.vn` (`+150`), Hoàn tất giao dịch thường (`+15` cho cả người mua & người bán), Hoàn tất tặng đồ `0đ` (`+30` cho người tặng, `+15` cho người nhận) — bị chặn bởi luật Anti-Sybil **tối đa 1 lần thưởng CamCoin / 7 ngày giữa cùng 1 cặp tài khoản**.
     - Tiêu điểm & Đặt cọc: Đẩy tin lên đầu bảng tìm kiếm Quận trong **24 giờ** (`-20 CamCoin`); Đặt cọc cam kết đúng hẹn (`15 CamCoin` mỗi bên — hoàn lại 100% khi hoàn tất/gặp không ưng/hủy sớm, tịch thu vĩnh viễn của bên bùng hẹn).
   - **Đánh giá Mù 2 Chiều 7 Ngày (`submitAppointmentReviewForUser`):** Chỉ mở sau khi đã gặp mặt (`COMPLETED_PASSED` hoặc `MET_NO_DEAL`). Nhận xét của bên chấm trước được lưu ở trạng thái ẩn **`published_at = NULL`** (đối phương không thể xem trước rằng mình bị chấm mấy sao để trả đũa!). Nhận xét chỉ đồng loạt mở công khai (`published_at = NOW()`) khi **cả 2 bên đã hoàn tất đánh giá**, hoặc tự động mở sau **7 ngày** qua sự kiện hẹn giờ `REVIEW_BLIND_WINDOW_PUBLISH` trong Outbox!

2. **Cấu trúc Bảng DB & Máy trạng thái:**
   - **Bảng tham gia:** `public.users` (`trust_score`, `manner_temp_celsius`, `camcoin_balance`, `camcoin_staked`), `public.user_trust_events` (sổ cái nhiệt độ bất biến), `public.camcoin_ledger_entries` (sổ cái CamCoin bất biến), `public.reviews` (`published_at: NULL → TIMESTAMPTZ`).

3. **Đường đi của dữ liệu xuyên qua sơ đồ `(1)` → `(11)`:**
   - *Đẩy top tin 24h:* Người bán mở `/dashboard/listings` hoặc `/dashboard/camcoin` bấm **"Đẩy tin 24h (-20 CamCoin)"** → gọi `boostListingWithCamCoinAction` (`camcoin.actions.ts`) → `(4) PostgreSQL` khóa `listings → users`, trừ `20 CamCoin`, ghi dòng sổ cái `BOOST_LISTING_DEBIT`, đặt `boosted_until = now + 24h` → xóa cache `(5)` → đưa tin lên Bậc 1 (`boostRankExpr = 1`) của `(7) Search`.
   - *Đánh giá mù 2 chiều:* Trên `/appointments/[id]` bấm gửi sao & nhận xét (`submitReviewAction` tại `review.actions.ts`) → ghi `reviews` + cập nhật `trust_score` (`+3` / `+1` / `-4`) + xếp Outbox `REVIEW_BLIND_WINDOW_PUBLISH` (`+7 ngày`) nếu mới có 1 bên chấm → hiển thị công khai trên Hộ chiếu Uy tín `/u/[username]`.

4. **Cơ chế Chống Đụng Độ Đồng Thời, Khóa Dòng & Lũy Đẳng:**
   - `boostListingWithCamCoin` khóa `listings FOR UPDATE` → `users FOR UPDATE`, kiểm tra `idempotency_key` trên `camcoin_ledger_entries` VÀ kiểm tra `boosted_until > now` (`camcoin/service.ts:L131-L188`): bắn đồng thời 10 request Boost cùng lúc chỉ trừ đúng `20 CamCoin` 1 lần duy nhất.
   - Ràng buộc cứng cấp DB `CHECK (camcoin_balance >= 0 AND camcoin_staked >= 0)` đảm bảo không bao giờ âm ví trong mọi kịch bản đua luồng.
   - `submitAppointmentReviewForUser` khóa `meetup_appointments FOR UPDATE` trước khi chèn `reviews` và kiểm tra đối phương đã chấm chưa (`trust/service.ts:L106-L156`), đảm bảo nếu cả 2 bên bấm gửi đánh giá ở cùng 1 mili-giây thì luồng thứ 2 luôn thấy bản ghi của luồng thứ 1 và mở khóa `published_at = NOW()` cho cả hai!

5. **Chốt chặn Bảo mật & Quyền riêng tư:**
   - Cả `user_trust_events` và `camcoin_ledger_entries` đều được bảo vệ bởi **Trigger bất biến hạt nhân PostgreSQL** chặn tuyệt đối mọi lệnh `UPDATE` và `DELETE` ngay cả từ code runtime.
   - Nhận xét đang trong thời gian mù (`published_at IS NULL`) bị lọc cứng `isNotNull(reviews.publishedAt)` ở mọi truy vấn đọc hồ sơ `/u/[username]` (`trust/service.ts:L240`, `cached-storefront.ts:L1085`), không bao giờ rò rỉ ra ngoài trước hạn.

6. **Sự thật trần trụi — Các trường hợp biên chưa kín hoặc độ vênh giữa Backend và Frontend:**
   - **Tác động `trust_score` lộ sớm trước khi hết cửa sổ mù 7 ngày:** Trong `submitAppointmentReviewForUser` (`src/modules/trust/service.ts:L126-L133`), dù nội dung nhận xét `reviews.comment` và số sao `rating` được giấu kín (`published_at = NULL`), câu lệnh `UPDATE users SET trust_score = trust_score + trustDelta` lại được cộng/trừ **ngay lập tức lúc bên thứ nhất vừa bấm gửi**! Nếu người bị đánh giá để ý thấy `trust_score` trên hồ sơ của mình vừa tụt `-4` điểm ngay sau buổi gặp, họ vẫn có thể đoán được đối phương vừa chấm mình `<= 2 sao` trước khi mình kịp chấm lại.

7. **Bằng chứng mã nguồn:**
   - Backend: `src/modules/trust/manner-temp.ts:L47-L608`, `src/modules/trust/service.ts:L41-L349`, `src/modules/camcoin/service.ts:L33-L667`, `src/modules/outbox/dispatcher.ts:L765-L793`.
   - Frontend: `src/app/(storefront)/u/[username]/page.tsx`, `src/app/(account)/dashboard/camcoin/page.tsx`, `src/actions/camcoin.actions.ts`, `src/actions/review.actions.ts`.

---

## 5.10. Nghiệp vụ 10 — Định Danh Hybrid Auth, Cổng Độ Tuổi Động (`16–17 Tuổi`), Xác Thực `.edu.vn` Zero-ID-Card + Tombstone HMAC, Quyền Xóa Dữ Liệu PDPL & Hệ Thống Trang Pháp Lý

1. **Bài toán thực tế & Luật chơi bất biến:**
   - **Nguyên tắc Thu thập Tối thiểu & Zero-ID-Card (PDPL 2025):** CamPass **tuyệt đối không thu thập ảnh chụp CCCD hay Thẻ sinh viên vật lý** (tránh rủi ro lộ lọt giấy tờ định danh nhạy cảm). Việc xác minh sinh viên chỉ dùng mã OTP 6 số gửi thẳng vào hộp thư học thuật chính thức có đuôi **`.edu.vn`** của các trường tại Việt Nam (`isValidVietnameseEduEmail`).
   - **Cổng Độ tuổi Động Không Lưu Cờ Tĩnh (`evaluateDynamicAgeTier` — Luật Trẻ em & Điều 21 BLDS 2015):** Hệ thống chỉ lưu `date_of_birth` và tính toán tuổi thực theo múi giờ `Asia/Ho_Chi_Minh` tại mọi thời điểm truy cập:
     - `< 16 tuổi` (`UNDER_16`): Chặn hoàn toàn từ bước Onboarding và tại `ActionGateway` (`requireUser`).
     - `16–17 tuổi` (`MINOR_16_17`): Khóa danh mục `18+` (xe máy/thiết bị giá trị cao), khóa giá trần `<= 3.000.000đ` (cả món lẻ, tổng gói Combo và tin Cần Mua), bắt buộc giao dịch tại điểm hẹn có bảo vệ (`is_minor_safe_spot = true`), chỉ cho phép đặt giờ hẹn ban ngày **`07:00 – 19:00` giờ Việt Nam** và bắt buộc chốt bàn giao bằng Mã PIN/QR trực tiếp. Đúng `00:00` ngày sinh nhật tuổi 18, tài khoản tự động mở khóa lên `ADULT_18_PLUS` mà không cần chạy bất kỳ Cronjob cập nhật DB nào!
   - **Quyền Xóa & Ẩn danh Hóa Tài khoản Toàn diện (`deleteUserAccountPermanently` + Chống Cày Lại Điểm Thưởng Bằng `Tombstone HMAC`):**
     - Khi người dùng thực hiện quyền yêu cầu xóa dữ liệu cá nhân: hệ thống hoàn trả toàn bộ cọc CamCoin đang treo cho đối tác, mở khóa các món đồ đang giữ chỗ của người khác về `ACTIVE`, xóa vật lý các bảng phụ (`favorites`, `listing_wishlists`, `notification_channels`, `edu_otps`), xếp lịch xóa 100% file ảnh trên OCI Object Storage qua Outbox, **ẩn danh hóa toàn bộ tin nhắn cũ đã gửi** và **ghi đè ẩn danh dòng `public.users`** (`deleted_<12hex>@anonymized.campass.local`, xóa sạch SĐT/STK mã hóa, ngày sinh về `'1970-01-01'`, đóng dấu `deleted_at = NOW()`) rồi xóa tài khoản trên Supabase Auth Cloud — vừa xóa sạch 100% PII theo luật định, vừa **không làm gãy khóa ngoại lịch sử sổ cái/giao dịch của đối tác cũ**!
     - Đồng thời, trước khi xóa `edu_email`, hệ thống băm một chiều `HMAC-SHA256(edu_email)` lưu vào bảng **`edu_verification_tombstones`** để nếu người đó lập tài khoản mới dùng lại đúng email `.edu.vn` cũ thì bị chặn không thể cày lặp lại phần thưởng `+150 CamCoin`!

2. **Cấu trúc Bảng DB & Máy trạng thái:**
   - **Bảng tham gia:** `auth.users`, `public.users` (`deleted_at`, `terms_accepted_at`, `is_edu_verified`, `is_banned`), `public.edu_otps` (`attempts`, `verified_at`, `expires_at`), `public.edu_verification_tombstones` (`email_hmac_sha256`), cùng toàn bộ 22 bảng nghiệp vụ liên đới trong quy trình xóa PDPL.

3. **Đường đi của dữ liệu xuyên qua sơ đồ `(1)` → `(11)`:**
   - *Đăng nhập & Onboarding:* Người dùng đăng nhập Google OAuth / Magic Link qua `/login` → callback `/auth/callback/route.ts` đổi mã phiên với Supabase Auth, kiểm tra nếu `deleted_at !== null` hoặc `is_banned` thì từ chối ngay, nếu chưa có dòng `public.users` thì chuyển hướng tới `/onboarding` → người dùng tích chọn đồng ý Điều khoản & Chính sách PDPL, nhập ngày sinh, SĐT (được mã hóa `AES-256-GCM` gắn AAD trước khi chạm đĩa `(4) DB`) → ghi `terms_accepted_at = NOW()`.
   - *Xác thực `.edu.vn` (`/dashboard/verification`):* Nhập email trường + Turnstile → `requestEduVerificationOtpAction` kiểm tra Tombstone, ghi `edu_otps (otp_hash)` và gửi email OTP → nhập 6 số qua `verifyEduVerificationOtpAction` → khóa `users FOR UPDATE`, cập nhật nguyên tử `is_edu_verified = true` + `+25 trust_score` + `+1.5°C` + `+150 CamCoin`.
   - *Xóa dữ liệu cá nhân (`/dashboard/privacy`):* Gõ xác nhận xóa → `deleteMyAccountPermanentlyAction` dọn dẹp xuyên 26 bảng trong 1 Transaction ở `(4) DB`, gọi Admin API xóa user trên Supabase, bắn sự kiện xóa ảnh sang `(6a)/(10)` và quét sạch cache `(5)`.

4. **Cơ chế Chống Đụng Độ Đồng Thời, Khóa Dòng & Lũy Đẳng:**
   - `verifyEduVerificationOtpForUser` (`identity/service.ts:L1335-L1523`) khóa `users FOR UPDATE` → khóa `edu_otps FOR UPDATE` → chạy `UPDATE edu_otps SET verified_at = NOW() WHERE id = $1 AND verified_at IS NULL AND attempts < 5 AND expires_at > NOW() RETURNING id` → chạy `UPDATE users SET is_edu_verified = true ... WHERE id = $1 AND is_edu_verified = false RETURNING id`: bắn 20 request xác thực cùng 1 mã OTP song song chỉ nhận thưởng `+150 CamCoin` đúng 1 lần duy nhất!
   - `deleteUserAccountPermanently` (`identity/service.ts:L701-L788`) tuân thủ tuyệt đối Hiến pháp Thứ tự Khóa Toàn cục xuyên toàn bộ hệ thống: `(1) meetup_appointments ORDER BY id ASC FOR UPDATE` → `(2) listings ORDER BY id ASC FOR UPDATE` → `(3) users ORDER BY id ASC FOR UPDATE`, đồng thời chặn không cho tài khoản `ADMIN` cuối cùng tự xóa mình (`isLastActiveAdminInTx`).

5. **Chốt chặn Bảo mật & Quyền riêng tư:**
   - Chống hồi sinh tài khoản đã xóa hoặc bị khóa tại cả 3 chốt: `/auth/callback`, `completeOnboardingForIdentity` (`setWhere: isNull(users.deletedAt)`, `identity/service.ts:L257`) và `requireUser()`.
   - Công khai đầy đủ **5 trang Pháp lý & An toàn TMĐT** trên Storefront: `/legal/terms` (Điều khoản sử dụng & Bản chất bảng tin phi trung gian), `/legal/privacy` (Chính sách Bảo vệ Dữ liệu Cá nhân PDPL), `/legal/prohibited-items` (Danh mục hàng hóa cấm), `/safety` (Cẩm nang giao dịch Safe-Spot chống lừa đảo), cùng trung tâm tự phục vụ `/dashboard/privacy`.

6. **Sự thật trần trụi — Các trường hợp biên chưa kín hoặc độ vênh giữa Backend và Frontend:**
   - **Chưa có tính năng Tự Trích xuất / Tải về Dữ liệu Cá nhân (PDPL Data Portability / Export JSON):** Trang `/dashboard/privacy` và module `identity/service.ts` đã làm cực kỳ triệt để quyền **Xóa & Ẩn danh dữ liệu**, nhưng hiện **chưa có nút bấm hay API/Action cho phép người dùng tải xuống bản sao dữ liệu cá nhân của mình (JSON/CSV)** (hồ sơ, danh sách bài đăng, lịch sử hẹn, sổ cái CamCoin) một cách tự động (hiện phải liên hệ qua email hỗ trợ DPO `privacy@campass.vn`).
   - **Chỉ lưu dấu thời gian đồng ý (`terms_accepted_at`), chưa lưu chuỗi phiên bản chính sách (`terms_version`):** Bảng `public.users` có cột `terms_accepted_at` nhưng chưa có cột `consent_version` (ví dụ `'v2026.1'`) để bắt buộc người dùng cũ xác nhận lại khi nền tảng cập nhật bản Chính sách Bảo mật mới.
   - Hai lỗi giao diện nhỏ đã phát hiện ở Chương 2 & Chương 3 thuộc phân hệ này: (a) `DashboardProfilePage` (`src/app/(account)/dashboard/profile/page.tsx:L43`) giải mã SĐT quên truyền `aad` nên luôn hiển thị `***`; (b) `EduVerificationForm.tsx:L38-L57,L122` chưa gắn `resetKey` cho widget Cloudflare Turnstile khi gửi OTP thất bại.
   - Trong `requestEduVerificationOtpForUser` (`identity/service.ts:L1280-L1292`), lệnh gửi email OTP gọi trực tiếp `sendTransactionalEmail` đồng bộ trong request (để trả ngay trạng thái `mode` cho UI) thay vì đẩy qua Outbox `EDU_OTP_EMAIL` (dù Outbox Dispatcher đã viết sẵn handler `EDU_OTP_EMAIL` tại `dispatcher.ts:L224-L246`!).

7. **Bằng chứng mã nguồn:**
   - Backend: `src/modules/identity/service.ts:L135-L1690`, `src/lib/age-guard.ts:L1-L234`, `src/lib/crypto.ts:L71-L330`, `src/app/auth/callback/route.ts`.
   - Frontend: `src/app/(auth)/login/page.tsx`, `src/app/(auth)/onboarding/page.tsx`, `src/app/(account)/dashboard/profile/page.tsx`, `src/app/(account)/dashboard/verification/page.tsx`, `src/app/(account)/dashboard/privacy/page.tsx`, `src/app/(storefront)/legal/{terms,privacy,prohibited-items}/page.tsx`, `src/app/(storefront)/safety/page.tsx`.

---

## 5.11. Nghiệp vụ 11 — Quản Trị Hệ Thống (`Admin Back-Office`), Kiểm Duyệt Hoàn Cọc Liên Hoàn, Bảo Vệ Admin Cuối Cùng & Bộ 3 Cổng Kiểm Định Tự Động (`Release Gates`)

1. **Bài toán thực tế & Luật chơi bất biến:**
   - Hệ thống phân quyền 3 cấp (`USER` → `MODERATOR` → `ADMIN`) với **Ma trận Chống Leo thang Đặc quyền Bất biến (`moderation/service.ts:L694-L700,L917-L937,L1107-L1165`):**
     - Không ai được tự cảnh cáo, tự khóa/mở khóa hoặc tự hạ quyền của chính mình (`targetUserId === actor.id` → từ chối & ghi ngay dòng `ACCESS_DENIED` vào `admin_audit_logs`!).
     - `MODERATOR` chỉ được kiểm duyệt tin/Combo và cảnh cáo/khóa tài khoản `USER` thường; bị chặn cứng nếu chạm vào tài khoản `MODERATOR` khác hoặc `ADMIN`.
     - Chỉ `ADMIN` mới được bổ nhiệm/bãi nhiệm `MODERATOR`, bật/tắt điểm hẹn an toàn `Safe-Spot`, gửi email kiểm thử SPF/DKIM/DMARC và kích hoạt tác vụ bảo trì DB thủ công.
     - **Chốt chặn chống đảo chính & chống tự khóa hệ thống:** Schema `changeRoleSchema` (`moderation/service.ts:L1110`) **chủ đích cấm thăng cấp lên `ADMIN` qua giao diện web** (`z.enum(['USER', 'MODERATOR'])`), và hàm `isLastActiveAdminInTx` chặn tuyệt đối việc khóa, hạ quyền hoặc xóa tài khoản `ADMIN` đang hoạt động cuối cùng của hệ thống!
   - **Luật Kiểm duyệt Liên hoàn Không Giam Cọc:** Khi Staff gỡ tin vi phạm (`REMOVE_VIOLATION`) hoặc khóa một tài khoản (`USER_BAN`), hệ thống bắt buộc tự động tìm toàn bộ các lịch hẹn đang mở liên quan để **hoàn trả đầy đủ cọc `CamCoin` cho đối tác vô tội**, mở khóa các món đồ mà người bị khóa đang giữ chỗ của người khác về `ACTIVE`, đóng toàn bộ tin/Combo của người bị khóa, thu hồi phiên đăng nhập toàn cục trên Supabase Auth và quét sạch cache Storefront.

2. **Cấu trúc Bảng DB & Máy trạng thái:**
   - **Bảng tham gia:** `public.admin_audit_logs` (bất biến), `public.reports`, `public.users`, `public.listings`, `public.listing_bundles`, `public.meetup_appointments`, `public.hanoi_landmarks`.

3. **Đường đi của dữ liệu xuyên qua sơ đồ `(1)` → `(11)`:**
   - Staff mở `/admin` (hoặc `/admin/moderation`, `/admin/listings`, `/admin/users`, `/admin/safe-spots`) → Chốt chặn 3 lớp Defense-in-Depth: (1) `proxy.ts` gắn `Cache-Control: private, no-store` + `X-Robots-Tag: noindex`, (2) `admin/layout.tsx` gọi `getAdminShellSummary()` kiểm tra RBAC từ DB tươi, (3) Từng hàm đọc trong `src/lib/dal/admin.ts` và từng hàm ghi trong `src/modules/moderation/service.ts` tự gọi lại `requireRole` độc lập.
   - Khi bấm thao tác quản trị (`src/actions/admin.actions.ts`) → qua `ActionGateway` (`allowedRoles: ['ADMIN', 'MODERATOR']` hoặc `['ADMIN']`) → thực thi Transaction + bật biến phiên `SELECT set_config('campass.staff_moderation', 'on', true)` để vượt qua Trigger FSM hạt nhân hợp lệ + ghi `admin_audit_logs` trong cùng Transaction → thu hồi phiên Supabase (nếu Ban) → xóa cache `(5)`.

4. **Cơ chế Chống Đụng Độ Đồng Thời, Khóa Dòng & Lũy Đẳng:**
   - Chặn race condition *"Admin A vừa bị Admin B giáng quyền nhưng vẫn kịp bấm khóa người khác"*: hàm `lockActorAndTarget` (`moderation/service.ts:L592-L628`) khóa `FOR UPDATE` đồng thời cả dòng của `actor` lẫn `target` theo `ORDER BY id ASC` rồi **đọc lại `actorRow.role` và `actorRow.isBanned` tươi ngay bên trong Transaction** trước khi cho phép ghi!
   - Chặn race condition *"2 Admin cuối cùng bấm khóa/hạ quyền lẫn nhau cùng một mili-giây"*: `isLastActiveAdminInTx` (`L118-L137`) khóa `SELECT id FROM users WHERE role = 'ADMIN' AND is_banned = false AND deleted_at IS NULL FOR UPDATE` trên toàn tập Admin đang hoạt động, tuần tự hóa 2 giao dịch nên người thứ hai chắc chắn bị chặn bởi `LAST_ADMIN_MESSAGE`.

5. **Chốt chặn Bảo mật & Quyền riêng tư + Bộ 3 Cổng Kiểm Định Tự Động (`Release Gates`):**
   - Tầng đọc `src/lib/dal/admin.ts` chỉ `SELECT` danh sách cột tường minh, tuyệt đối **không đọc `phoneEncrypted`, `bankAccountEncrypted`, `handoverPinEncrypted`, `otpHash`** (ngay cả Admin cũng không xem trộm được SĐT/STK hay mã PIN bàn giao của sinh viên!).
   - Dự án tích hợp **3 Cổng Kiểm định Tự động bằng Code (`scripts/`)** chặn ngay trên CI/CD trước khi deploy:
     1. **`scripts/verify-security-ast.ts` (`pnpm verify:security-ast`):** Dùng TypeScript Compiler AST quét 100% file nguồn `src/`, cưỡng chế: cấm chỉ thị inline `"use server"`, bắt buộc 100% hàm trong `src/actions/*.actions.ts` kết thúc bằng `*Action`, đi qua `ActionGateway`, cấm tuyệt đối nhận tham số `userId / actorUserId / sellerId / buyerId / db` từ client (triệt tiêu lỗ hổng IDOR do truyền nhầm ID!), cấm biến môi trường Placebo giữa `.env.example` và `env.ts`, và cấm tuyệt đối `any` / `@ts-ignore` / `@ts-nocheck`!
     2. **`scripts/verify-supabase-postgrest-pentest.ts` (`pnpm verify:pentest`):** Bắn **58 mũi tấn công HTTP thật** dùng `ANON_KEY` vào toàn bộ `26 + 1` bảng, 2 Views thống kê và 2 hàm RPC bảo trì để chứng minh 100% đều bị chặn `401/403/404`.
     3. **`scripts/dr-restore-drill.ts` (`pnpm verify:dr-drill`):** Diễn tập giải mã luồng `CAMPASS_BK_V2` + `pg_restore` + kiểm chứng đủ 26 bảng, 100% RLS và 5 Trigger bất biến hạt nhân.

6. **Sự thật trần trụi — Các trường hợp biên chưa kín hoặc độ vênh giữa Backend và Frontend:**
   - **Chưa có trang giao diện xem bảng `admin_audit_logs` và `outbox_events (DEAD_LETTER)` trên `/admin`:** Dù hệ thống ghi nhật ký kiểm toán bất biến rất bài bản vào `public.admin_audit_logs` và lưu các job lỗi vào `outbox_events WHERE status = 'DEAD_LETTER'`, trên 5 tab của `/admin` hiện tại (`/admin`, `/admin/moderation`, `/admin/listings`, `/admin/users`, `/admin/safe-spots`) **chưa có bảng UI hiển thị lịch sử `admin_audit_logs` hay danh sách/nút chạy lại `DEAD_LETTER` Outbox** (Admin phải truy vấn SQL trực tiếp khi cần tra cứu).
   - **Cờ cấu hình (Feature Flags) là tĩnh qua Biến môi trường:** Các cờ `ENABLE_EDU_OTP_UI`, `ENABLE_WISHLIST_EMAILS`, `ENABLE_LOCAL_DEMO_AUTH` được đọc từ `process.env` qua `src/lib/env.ts` (muốn bật/tắt phải sửa `.env.production` và restart container `campass-web`, chưa có bảng Feature Flags động bật/tắt nóng trên `/admin`).
   - Khi Admin bấm nút chạy bảo trì thủ công `runMaintenanceAsAdmin` (`moderation/service.ts:L1327-L1369` → `admin.actions.ts:L265-L276`), hàm chỉ `revalidatePath('/admin')` mà cũng quên gọi `updateStorefrontCacheTags` / `invalidateListingCaches` tương tự endpoint `/api/internal/cron/maintenance`.

7. **Bằng chứng mã nguồn:**
   - Backend & Gates: `src/modules/moderation/service.ts:L118-L1369`, `src/modules/moderation/audit.ts:L1-L85`, `src/lib/dal/admin.ts:L61-L877`, `src/actions/admin.actions.ts:L1-L280`, `scripts/verify-security-ast.ts:L1-L570`, `scripts/verify-supabase-postgrest-pentest.ts:L1-L176`, `scripts/dr-restore-drill.ts:L1-L308`.
   - Frontend: `src/app/admin/layout.tsx`, `src/app/admin/page.tsx`, `src/app/admin/{moderation,listings,users,safe-spots}/page.tsx`.


---

# CHƯƠNG 6: KIỂM ĐỊNH THỰC CHỨNG 9 BỘ TIÊU CHUẨN SỐNG CÒN CỦA WEBSITE THƯƠNG MẠI (CHECKPOINT 5)

Chương này chấm điểm định lượng và đối chiếu trực tiếp mã nguồn CamPass với **9 Bộ Tiêu Chuẩn Kỹ Thuật, Bảo Mật, Vận Hành & Pháp Lý** của một website thương mại thực thụ. Mỗi tiêu chuẩn được gán đúng 1 trong 4 mức thực chứng: `[ĐẠT CHUẨN PRODUCTION]`, `[ĐẠT CƠ BẢN — CẦN TỐI ƯU]`, `[NGUY CƠ NGHẼN / LỖI KHI MỞ RỘNG]`, hoặc `[CHƯA CÓ / VI PHẠM CHUẨN]`.

---

## 6.1. Tiêu chuẩn 1 — SEO Kỹ Thuật, Ngữ Nghĩa & Khả Năng Khám Phá (Technical & Semantic SEO)

- **Mức đánh giá thực chứng:** **`[ĐẠT CƠ BẢN — CẦN TỐI ƯU]`**
- **Bằng chứng những gì đã làm rất tốt trong code:**
  1. **SSR HTML hoàn chỉnh & Cấu trúc URL thân thiện tiếng Việt:** Toàn bộ trang công khai (`/`, `/search`, `/items/[slug]`, `/bundles`, `/bundles/[slug]`, `/book-swap`, `/wanted`, `/u/[username]`) đều render HTML đầy đủ nội dung sản phẩm ngay từ Server Component cho bot tìm kiếm. URL dùng slug tiếng Việt không dấu kèm hậu tố hex 6 ký tự chống đụng độ (`slugifyVietnamese` tại `src/modules/catalog/service.ts:L383-L384`), không phơi UUID thô lên thanh địa chỉ.
  2. **Metadata Động & Poster OpenGraph `1200x630` Tự Sinh Cho Zalo / Facebook:**
     - `RootLayout` (`src/app/layout.tsx:L21-L29`) thiết lập `metadataBase` chuẩn từ `NEXT_PUBLIC_APP_URL` và mẫu tiêu đề `%s | CamPass Hà Nội`.
     - Các trang chi tiết `/items/[slug]/page.tsx:L78-L110`, `/bundles/[slug]/page.tsx:L21-L51` và `/u/[username]/page.tsx` đều cài đặt `generateMetadata` kèm route sinh ảnh động Satori `opengraph-image.tsx` gắn tham số chống lưu ảnh cũ `?v=${updatedAtMs}` (khi chủ phòng gạch ngang 1 món trong Combo, link dán lên Zalo/Facebook tự động cập nhật số món còn lại ngay lập tức!).
     - Các trang Combo đã đóng (`CLOSED`) tự động gắn `robots: { index: false, follow: false }` (`bundles/[slug]/page.tsx:L28-L33`); toàn bộ nhánh `/admin*` được `src/proxy.ts:L39-L44` gắn header cứng `X-Robots-Tag: noindex, nofollow`.
  3. **Dữ liệu Có Cấu trúc JSON-LD (`schema.org`) An toàn Chống XSS (`src/lib/seo/json-ld.ts:L73-L211`):**
     - Trang món lẻ nhúng `Product` + `Offer` (`priceCurrency: 'VND'`, giá số nguyên, `InStock` vs `SoldOut`, `UsedCondition`/`NewCondition`, tên `Person` người bán).
     - Trang Combo nhúng đồ thị `@graph` kết hợp `Product` (trọn gói các món còn lại) và `ItemList` liệt kê từng `ListItem` con kèm trạng thái còn/hết riêng biệt.
     - Toàn bộ chuỗi JSON-LD đi qua `serializeSafeJsonLd` (`json-ld.ts:L73-L80`) mã hóa `<`, `>`, `&`, `U+2028`, `U+2029` thành chuỗi Unicode escape để tiêu đề bài đăng chứa `</script>` không bao giờ thoát thẻ gây Stored XSS.
  4. **HTML Ngữ nghĩa:** Thẻ `<html lang="vi">`, mỗi trang có thẻ `<h1>` rõ ràng, thẻ `<article>` cho từng `ListingCard` (`src/components/listings/ListingCard.tsx:L198`), và 100% ảnh sản phẩm đều có thuộc tính `alt` mô tả đúng tên món đồ thật (`ListingCard.tsx:L88`, `ListingGallery.tsx:L98,L167,L188`).

- **Lỗ hổng & Điểm thiếu sót thực tế cần khắc phục:**
  1. **Thiếu hoàn toàn `robots.ts` (`robots.txt`) và `sitemap.ts` (`sitemap.xml`):** Kiểm tra toàn bộ cây `src/app/` và `public/` xác nhận **cả hai tệp này chưa tồn tại**. Hệ quả: Googlebot/Bingbot không có sơ đồ XML tự động liệt kê hàng nghìn URL `/items/[slug]` và `/bundles/[slug]` đang `ACTIVE` từ PostgreSQL, đồng thời chưa có tệp `/robots.txt` chặn bot cào vào `/api/`, `/dashboard/`, `/appointments/`, `/messages/`, `/onboarding`.
  2. **Thiếu thẻ `alternates.canonical` trên 100% trang (`0` lần khai báo trong toàn bộ `src/`):**
     - Trang `/search` nhận hàng loạt query lọc (`?q=...&district=...&sort=...&cursor=...`) nhưng không đặt `canonical` chuẩn hóa.
     - Đặc biệt, nút *"Copy Link real-time"* trên trang Combo (`src/components/bundles/BundleDetailInteractive.tsx:L147-L151`) chủ động gắn thêm `?v=${versionStamp}` vào URL chia sẻ (`/bundles/don-phong-abc?v=1734412000`); vì `/bundles/[slug]/page.tsx:L21-L51` chưa khai báo `alternates: { canonical: '/bundles/' + slug }`, mỗi lần chủ phòng gạch ngang 1 món rồi chia sẻ link mới sẽ tạo ra một biến thể URL trùng lặp nội dung đối với bộ máy tìm kiếm!
  3. **Thiếu Schema `BreadcrumbList` và thẻ `twitter` tường minh:** Tệp `src/lib/seo/json-ld.ts` mới xuất `Product` và `ItemList`, chưa xuất `BreadcrumbList` (Trang chủ → Danh mục / Quận → Tên món đồ) để hiển thị đường dẫn phân cấp trên SERP Google.

---

## 6.2. Tiêu chuẩn 2 — Khả Năng Mở Rộng Hạ Tầng & Mở Rộng Tính Năng (Scalability & Extensibility)

- **Mức đánh giá thực chứng:** **`[NGUY CƠ NGHẼN / LỖI KHI MỞ RỘNG]`** *(Rất tối ưu cho 1 VM đơn lẻ hiện tại, nhưng sẽ lệch dữ liệu và vấp trần kết nối ngay nếu nhân bản nhiều container Web mà chưa tách trạng thái RAM)*
- **1. Horizontal Scalability — Điểm danh toàn bộ Trạng thái Cục bộ Trong RAM Node.js (`(3) Web App`):**
  Nếu ngày mai tăng từ `1` lên `3` container `campass-web` đứng sau Load Balancer Caddy/Cloudflare, **6 tính năng sau đây sẽ chạy lệch hoặc sai dữ liệu**:
  - **Lệch Cache Storefront `'use cache'` (`next.config.ts:L17-L20`, `src/lib/dal/cached-storefront.ts`):** Bộ đệm `128 MB` nằm riêng trong RAM từng tiến trình Node.js và chưa gắn Redis Custom Cache Handler. Khi người bán xóa tin, chốt lịch hẹn `RESERVED` hoặc gạch ngang món trong Combo ở `Container 1`, lệnh `updateTag` / `revalidateTag` chỉ xóa RAM của `Container 1`; khách hàng rơi vào `Container 2` và `Container 3` vẫn nhìn thấy món đồ đó còn hàng (`ACTIVE`) tới khi tự hết hạn `cacheLife('minutes')`!
  - **Nhân 3 lần ngưỡng Rate Limit chỉ dùng RAM:** Endpoint gợi ý tìm kiếm `GET /api/search/quick` (`quickSearchRamRateMap` tối đa 10.000 khóa tại `src/app/api/search/quick/route.ts:L15`) và đồng bộ tin nhắn `GET /api/conversations/[id]/delta` (`chatPollMemoryMap` tối đa 20.000 khóa tại `src/modules/messaging/service.ts:L835`) chỉ đếm trên RAM nội bộ nên kẻ cào dữ liệu đi qua Load Balancer xoay vòng sẽ được phép bắn gấp $3\times$ giới hạn thiết kế (các Server Actions vẫn an toàn ở tầng 2 nhờ đếm nguyên tử trong bảng SQL `public.rate_limits`, chỉ bị mất tác dụng chắn sớm `0ms` của `defaultMemoryFloodShield` ở `src/lib/rate-limit.ts:L12`).
  - **Đếm trùng Lượt xem bài đăng (`views_count`):** `listingViewDedupeMap` (TTL 30 phút, 25.000 khóa tại `src/modules/catalog/service.ts:L950`) nằm trên RAM từng container nên khách F5 3 lần qua 3 container sẽ cộng `+3` lượt xem thay vì `+1`.
  - **Chia mảnh Cầu dao AI & Số liệu Giám sát:** Cầu dao `circuitOpenUntilMs` của Gemini (`src/modules/ai/circuit-breaker.ts:L12-L13`), bộ đệm `recentDeliveryLogs` 50 email gần nhất hiển thị trên `/admin` (`src/lib/email/index.ts:L102`), cờ cooldown 30s của `/api/health?deep=1` (`src/app/api/health/route.ts:L15`) và kho metrics `__campassTelemetryStore` (`src/lib/telemetry.ts:L42`) đều chỉ phản ánh 1/3 lưu lượng của container vừa trả lời request.
  - *(Điểm sáng đã tránh được bẫy đa container):* Tiến trình Web không ghi bất kỳ tệp người dùng nào xuống ổ đĩa container trên Production (đẩy thẳng lên OCI S3), và lịch `crond` nằm ở container riêng `campass-cron-worker` (cộng với `FOR UPDATE SKIP LOCKED` ở bảng `outbox_events`) nên nhân 3 container Web **không làm chạy trùng Cronjob hay gửi đúp Email/Telegram**.

- **2. Database & Data Volume Scalability:**
  - **Điểm nghẽn Trần Kết nối (`max_connections = 40`):** `deploy/oracle/postgres/postgresql.conf:L7` khóa `max_connections = 40`, trong khi mỗi tiến trình Next.js nối trực tiếp cổng `:5432` mở pool `max: 15` (`src/db/index.ts:L307`). Với `1` container Web (`15` kết nối) thì rất dư dả, nhưng nếu nâng lên `3` container Web (`3 x 15 = 45 > 40`) cộng thêm `campass-cron-worker` và `pg_dump` mà chưa chèn **PgBouncer** ở giữa, container thứ 3 sẽ sập kết nối `FATAL: sorry, too many clients already`.
  - **Vòng đời các bảng phình dữ liệu nhanh nhất:** Thủ tục `campass_nightly_cleanup()` (`0013_kernel_hardening_indexes_and_audit.sql:L426-L545`) **đã giải quyết rất tốt** việc dọn rác tự động cho 5 bảng nóng: `rate_limits`, `edu_otps`, `outbox_events` (xóa `PROCESSED > 14 ngày`, `DEAD_LETTER > 60 ngày`), `giveaway_claims` (`> 30 ngày`) và `media_assets` đã xóa (`> 30 ngày`). **Tuy nhiên**, bảng phình nhanh nhất theo tương tác người dùng là **`public.messages`** cùng 4 bảng sổ cái bất biến (`camcoin_ledger_entries`, `user_trust_events`, `phone_reveal_audit_logs`, `admin_audit_logs`) hiện **chưa có chiến lược Range Partitioning theo tháng/quý hay kết xuất lưu trữ lạnh (Cold Archiving)**.

- **3. Feature Extensibility (Độ sạch kiến trúc khi mở rộng nghiệp vụ):**
  - Nhờ kiến trúc 17 Domain Modules tách Adapter rõ ràng:
    - *Thêm cụm trường / khu vực mới (ví dụ mở rộng vào TP.HCM — Làng Đại học Thủ Đức):* Phải sửa **3 nơi** vì hiện tại enum `hanoiDistrictEnum` đang khóa cứng 12 quận/huyện Hà Nội ở cả cấp PostgreSQL `pgEnum` (`src/db/schema.ts`), hằng số `src/lib/constants/hanoi.ts` & `academics.ts`, và từ điển `hanoi-slang-dictionary.ts` (cần 1 migration `ALTER TYPE hanoi_district ADD VALUE` hoặc chuyển sang bảng `regions/districts` động).
    - *Thêm kênh thông báo mới (Web Push VAPID hoặc Zalo ZNS):* Rất dễ — chỉ cần thêm 1 giá trị vào `notificationChannelTypeEnum` và gắn thêm 1 nhánh ưu tiên tại đúng **1 file trung tâm** `src/modules/notifications/router.ts:L69-L224` là toàn bộ 10 luồng Outbox tự động hưởng lợi.
    - *Tích hợp Cổng thanh toán Tự động / Escrow (VietQR Webhook SePay/Casso):* Module `src/modules/payments/` đã tách riêng, nhưng vì toàn bộ máy trạng thái `meetup_appointments` hiện thiết kế cho P2P trực tiếp không giữ tiền hộ, nếu chuyển sang mô hình Sàn giữ tiền Escrow sẽ phải thêm bảng sổ cái tiền thật `escrow_transactions`, webhook đối soát chữ ký ngân hàng và trạng thái `PAID_IN_ESCROW / DISPUTED / REFUNDED` (cũng như xin giấy phép Sàn TMĐT/Trung gian thanh toán).

---

## 6.3. Tiêu chuẩn 3 — Hiệu Năng Web & Core Web Vitals (Performance & CWV Readiness)

- **Mức đánh giá thực chứng:** **`[ĐẠT CƠ BẢN — CẦN TỐI ƯU]`**
- **1. LCP (Largest Contentful Paint):**
  - *Font tiếng Việt:* Nhúng `Be_Vietnam_Pro` qua `next/font/google` với `subsets: ['vietnamese', 'latin']`, `display: 'swap'`, tự host tệp `.woff2` ngay tại build-time (`src/app/layout.tsx:L8-L13`) — `0` request chặn render ra `fonts.googleapis.com`.
  - *TTFB:* Các trang cửa hàng công khai tận dụng `proxy.ts` Fast-Path `0ms` cho khách vãng lai + Next.js 16 `'use cache'` (`cached-storefront.ts`) + truy vấn SQL đơn không N+1 nên TTFB từ RAM cache đạt `< 20ms`.
  - *Tải ảnh LCP:* Dự án chủ đích **không dùng `next/image`** (`0` import `next/image` trong `src/`) để không tốn CPU resize on-the-fly trên máy chủ; thay vào đó hệ thống sinh sẵn cặp biến thể tĩnh `-dv.webp` (chi tiết) và `-dv.card.webp` (`<= 480px`, ~25–35 KB cho thẻ danh sách) đẩy qua Cloudflare CDN `immutable` 1 năm (`src/lib/imagekit-url.ts:L28-L115`). Trên trang chi tiết `/items/[slug]`, ảnh đầu tiên trong `ListingGallery.tsx:L97-L102` đã gắn chuẩn `loading="eager"`, `fetchPriority="high"`, `decoding="sync"`. **Điểm trừ LCP trên Trang chủ & Trang Tìm kiếm:** Trong `src/components/listings/ListingCard.tsx:L84-L90`, toàn bộ thẻ sản phẩm đều bị gán cứng `loading="lazy"` mà chưa có prop `priority?: boolean` để bật `loading="eager" fetchPriority="high"` cho 2–4 thẻ đầu tiên nằm trong màn hình đầu (Above-the-Fold), khiến trình duyệt trì hoãn tải ảnh LCP trên lưới danh sách cho tới khi tính xong layout!
- **2. CLS (Cumulative Layout Shift):**
  - **Đạt mức rất xuất sắc:** 100% khung ảnh sản phẩm đều khóa cứng tỷ lệ khung hình trước khi ảnh tải xong (`aspect-[4/3]` trên `ListingCard.tsx:L200`, `aspect-square sm:aspect-[4/3]` trên `ListingGallery.tsx:L92`, `h-20 w-24` trên `BundleItemsGrid.tsx:L137`); tiêu đề và dòng giá khóa `min-h-[2.5rem]` / `min-h-[24px]` kèm `tabular-nums`; slot tài khoản trên Header có `HeaderAuthSkeleton.tsx` cố định kích thước trong `<Suspense>` nên khi stream xong tên người dùng thanh điều hướng không bị giật ngang.
- **3. INP & Kích thước Client JS Bundle:**
  - *Kỷ luật ranh giới `"use client"`:* Toàn bộ **`30/30` tệp `page.tsx`** và **`5/5` tệp `layout.tsx`** đều là **Server Components** thuần túy. Trong `333` tệp mã nguồn, có `116` tệp gắn `"use client"`, chủ yếu là các nút/khung tương tác lá (`FavoriteHeartButton`, `TurnstileWidget`, `CivilizedPriceOfferBox`, `RealtimeChatRoom`) và các primitive UI.
  - *Điểm thiếu tối ưu Code-Splitting:* Toàn bộ codebase hiện có **`0` lần sử dụng `next/dynamic`** (`ssr: false` hoặc lazy import). Các thư viện/component tương tác nặng không cần thiết ở giây đầu tiên như `embla-carousel-react` + Lightbox Dialog (`ListingGallery.tsx`), thư viện hoạt ảnh `motion/react` (`BundleItemsGrid.tsx:L5`), hộp quét AI `BundleAiRoomScanner.tsx` hay `MeetupProposalSheet.tsx` vẫn bị đóng gói tĩnh vào bundle JS ban đầu của trang tương ứng.

---

## 6.4. Tiêu chuẩn 4 — Giao Diện Đa Thiết Bị, Trải Nghiệm Người Dùng & Khả Năng Tiếp Cận (Responsive UX, WCAG A11y & PWA)

- **Mức đánh giá thực chứng:** **`[ĐẠT CƠ BẢN — CẦN TỐI ƯU]`**
- **1. Mobile-First & Responsive (`360px – 430px`):**
  - Giao diện được thiết kế xoay quanh thói quen cầm điện thoại 1 tay của sinh viên: lưới sản phẩm 2 cột trên mobile (`grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4`), thanh điều hướng đáy `MobileBottomNav.tsx` tự động nhường chỗ cho thanh hành động dính đáy `item-mobile-action-bar` (Hỏi mua / Trả giá / Đặt lịch hẹn) khi vào `/items/[slug]` để không chồng chéo 2 thanh đáy (`tests/e2e/mobile-core-flow.spec.ts:L50-L53`).
  - Bộ lọc tìm kiếm nhiều tiêu chí tự động chuyển thành ngăn kéo Bottom Sheet (`Dialog`) trên di động; kích thước nút bấm hành động chính tuân thủ vùng chạm `min-h-11` (`44px`), cấu hình `viewport` cho phép phóng đại `maximumScale: 5` (không khóa zoom gây vi phạm WCAG, `src/app/layout.tsx:L31-L36`), và có bài test Playwright kiểm tra cứng `0px` tràn ngang (`assertNoHorizontalOverflow`).
- **2. Độ phủ 4 Trạng thái Giao diện (`Loading → Empty → Success → Error`):**
  - *Loading:* Có `9` tệp `loading.tsx` cấp route cộng thêm các Skeleton chuyên biệt (`ListingPageSkeleton`, `BundleDetailSkeleton`, `HeaderAuthSkeleton`).
  - *Empty State:* Mọi danh sách rỗng (Tìm kiếm không thấy món, Combo đã bán hết 100%, Hộp thư chưa có tin nhắn, Chưa lưu món yêu thích) đều có thông báo tiếng Việt thân thiện kèm hành động gợi ý tiếp theo (ví dụ gợi ý đăng tin Cần Mua `/wanted` khi tìm không thấy sách).
  - *Success & Optimistic Feedback:* Tích hợp `sonner` (`<Toaster richColors closeButton />`) kèm Optimistic UI phản hồi `0ms` và nút **"Hoàn tác"** ngay trên Toast khi gạch ngang món trong Combo (`BundleDetailInteractive.tsx:L200-L209`) hoặc khi bấm lưu tim (`SavedItemsContext.tsx`).
  - *Error Boundaries:* Phủ đủ **4 tầng Error Boundary** (`src/app/global-error.tsx`, `src/app/(storefront)/error.tsx`, `src/app/(account)/error.tsx`, `src/app/admin/error.tsx`) cùng `src/app/not-found.tsx`, đều hiển thị nút *"Tải lại trang / Thử lại"* rõ ràng và gửi lỗi ẩn danh lên Sentry.
- **3. Accessibility (WCAG 2.1 AA) & PWA:**
  - *A11y:* Tận dụng bộ `radix-ui` chuẩn cho toàn bộ Modal, Sheet, Tabs, Tooltip, Select (tự động bẫy focus trong hộp thoại, trả focus khi đóng bằng `Escape`, gắn `DialogTitle`/`DialogDescription` `sr-only` cho trình đọc màn hình tại `ListingGallery.tsx:L181-L184`). Ghi nhận **`96` thuộc tính `aria-label`** trên các nút chỉ chứa biểu tượng SVG và `role="status"` trên các dải thông báo động.
  - *Khoảng trống PWA:* Dự án **chưa có tệp `manifest.ts` / `manifest.json`**, chưa khai báo bộ biểu tượng cài đặt PWA (`192x192`, `512x512`, `apple-touch-icon`) trong `public/` và chưa có Service Worker hỗ trợ cài icon CamPass ra màn hình chính iOS/Android.

---

## 6.5. Tiêu chuẩn 5 — Bảo Mật Ứng Dụng Web Toàn Diện (Web Security — OWASP ASVS L2 & Next.js Security)

- **Mức đánh giá thực chứng:** **`[ĐẠT CHUẨN PRODUCTION]`**
- **1. Kiểm định 100% Server Actions (`53/53`) & API Routes (`13/13`):**
  - Không dựa vào trí nhớ lập trình viên: Cổng kiểm định biên dịch AST **`scripts/verify-security-ast.ts:L129-L352`** ép buộc **100% hàm trong `src/actions/*.actions.ts`** phải ủy quyền qua `ActionGateway` (`src/lib/security/action-gateway.ts:L128-L280`), tự động thực thi: kiểm tra Origin chống CSRF → Tier-1 RAM Flood Shield → đọc `requireUser()`/`requireRole()` tươi từ PostgreSQL (chặn tức thì user vừa bị Ban/Xóa hoặc `< 16 tuổi`) → Zod `.safeParse()` → CGNAT SQL Rate Limit → Cloudflare Turnstile `fail-closed`.
  - Đặc biệt, AST Gate **cấm tuyệt đối** mọi Server Action khai báo tham số `userId`, `actorUserId`, `sellerId`, `buyerId`, `reporterId`, `reviewerId`, `db` từ phía Client (`verify-security-ast.ts:L40-L51`) — triệt tiêu từ gốc lớp lỗ hổng kinh điển *Client-Controlled Actor IDOR*!
  - Ở tầng Domain Services, mọi truy vấn đọc/sửa tài nguyên riêng tư đều khóa điều kiện sở hữu (`seller_id = actorUserId`, `buyer_id = actorUserId OR seller_id = actorUserId`), kèm ma trận chống leo thang quyền và `isLastActiveAdminInTx` ở phân hệ Admin. *(Chỉ có duy nhất 1 sơ suất nghiệp vụ mức thấp đã chỉ ra ở Chương 5.4: `submitPriceOfferForBuyer` trong `src/modules/catalog/offers.ts:L230-L274` chưa kiểm tra cột `listing.isNegotiable === true` ở phía Server).*
  - Toàn bộ các API nội bộ (`/api/internal/cron/outbox`, `/api/internal/cron/maintenance`, `/api/webhooks/telegram`, `/api/health?deep=1`) đều chỉ nhận khóa bí mật qua HTTP Header (cấm truyền qua URL query string tránh lộ trong access logs) và đối chiếu bằng **`crypto.timingSafeEqual`** chống Timing Attack.
- **2. Kiểm định Lỗ hổng Rò rỉ Dữ liệu RSC Serialization (`__NEXT_DATA__` / Flight Payload Leak):**
  - Rà soát toàn bộ các trang Server Component xác nhận: **Không có bất kỳ trang nào truyền nguyên dòng ORM `users`, `listings` hay `meetupAppointments` xuống props của Client Component!**
  - `requireUser()` (`src/lib/dal/auth.ts:L101-L165`) chủ động loại bỏ `phoneEncrypted`, `bankAccountEncrypted`; `getListingDetailBySlug` (`src/modules/search/service.ts:L844-L887`) không chọn cột bí mật `autoAcceptFloorPriceVnd`; `toAppointmentDetailActorDTO` (`src/modules/appointments/dto.ts:L141-L224`) lọc sạch `handoverPinEncrypted`, `phoneRevealAuditLog` và ẩn `buyerHandoverPinToReadInPerson` / `buyerHandshakeQr` khỏi phía người bán; `getNotificationStatusForUser` (`telegram.ts:L387-L413`) không đọc `chat_id`.
- **3. Chống XSS, SQLi, CSRF, SSRF, Decompression Bomb & Bộ Security Headers:**
  - **XSS:** **`0` lần gọi `dangerouslySetInnerHTML`** trong toàn bộ `333` tệp `src/`; JSON-LD thoát ký tự `<` bằng `\u003c`; từ chối 100% upload ảnh `.svg` và gọt sạch các chunk lạ của WebP ở mức nhị phân RIFF (`webp-riff-sanitizer.ts`).
  - **SQL Injection & PostgREST Exposure:** 100% truy vấn người dùng tham số hóa qua Drizzle ORM; `26+1` bảng đều bật RLS + `REVOKE ALL FROM PUBLIC, anon, authenticated`, được kiểm chứng tự động bằng 58 mũi bắn PenTest trong `scripts/verify-supabase-postgrest-pentest.ts`.
  - **SSRF & Bom ảnh:** Chặn hoàn toàn URL ảnh tự do từ client trong AI Snap-to-Bundle (`redirect: 'error'` + hostname allowlist); chặn ảnh vượt `2560x2560` pixels ngay từ header bitstream VP8/VP8L trước khi đưa vào `sharp`.
  - **Security Headers (`src/lib/security-headers.ts:L26-L124`):** Đầy đủ HSTS 2 năm `preload`, `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `object-src 'none'`, `X-Content-Type-Options: nosniff`, `COOP: same-origin`, `Permissions-Policy`, và đã xóa sạch `'unsafe-eval'` trên Production HTTPS. *(Đánh đổi kiến trúc có chủ đích: `script-src` vẫn dùng `'self' 'unsafe-inline'` thay vì `nonce` động mỗi request, bởi trong Next.js App Router việc gắn CSP `nonce` động sẽ ép mọi trang mất khả năng Static/Cache Components `'use cache'`).*

---

## 6.6. Tiêu chuẩn 6 — Độ Tin Cậy, Chịu Lỗi & Phục Hồi Thảm Họa (Reliability, Resilience & RPO/RTO)

- **Mức đánh giá thực chứng:** **`[ĐẠT CHUẨN PRODUCTION]`**
- **1. Graceful Shutdown khi Deploy phiên bản mới:**
  - Tầng kết nối DB (`src/db/index.ts:L197-L198,L296-L297`) đã đăng ký bắt `SIGTERM` và `SIGINT` để gọi `client.end({ timeout: 5 })` đóng kết nối PostgreSQL êm ái; SMTP Pool có `closeSmtpTransportPool()`.
  - *Điểm nhỏ cần hoàn thiện thêm ở tầng Docker:* `Dockerfile:L109` chạy trực tiếp `CMD ["node", "server.js"]` ở PID 1 (chưa bọc `init: true` hoặc `tini` trong `docker-compose.prod.yml`) và khi chạy `docker compose up -d` trên 1 VM đơn lẻ sẽ có khoảng trễ vài giây lúc Caddy chuyển sang container `campass-web` mới.
- **2. Graceful Degradation khi Dịch vụ Ngoài Gặp Sự Cố:**
  - *SMTP / Brevo / Resend hoặc Telegram Bot chết:* Nhờ 100% thông báo nghiệp vụ đi qua Transactional Outbox (`src/lib/outbox/index.ts`), luồng đặt lịch hẹn / trả giá / gửi tin nhắn của người dùng **không bị ảnh hưởng dù chỉ 1ms**; Outbox tự động giữ lại thử lại 5 lần với backoff tới ~64 phút và tự chuyển mạch giữa Brevo ↔ Resend ↔ OCI SMTP. (Riêng thao tác xin mã OTP `.edu.vn` gọi gửi mail trực tiếp sẽ báo lỗi tạm thời cho sinh viên bấm gửi lại).
  - *Google Gemini AI sập hoặc quá tải:* Cầu dao `circuit-breaker.ts` cắt mạch 30 giây sau 3 lỗi liên tiếp, trả form nhập thủ công ngay lập tức (`0` lỗi 500).
  - *OCI Object Storage chập chờn:* Người dùng vẫn lướt xem các bài cũ đang nằm trên cache `(11) Cloudflare CDN` bình thường; chỉ bước tải ảnh mới ở `/sell` báo lỗi thử lại, không làm rác DB nhờ khối `catch` hoàn tác và trình dọn rác Outbox.
  - *Cloudflare Turnstile sập:* Thiết kế `fail-closed` trên Production (`src/lib/turnstile.ts:L98-L162`) — người dùng vẫn xem web, chat và duyệt đơn đã tạo bình thường, nhưng tạm dừng tạo tài khoản demo / tạo lịch hẹn mới / tải ảnh đầu tiên để không mở cửa cho bot tấn công lúc mất khiên.
- **3. Định lượng Thực tế RPO & RTO từ Cấu hình `(9b)` Hiện Có:**
  - **RPO (Mức mất dữ liệu tối đa nếu cháy ổ cứng VM ngay lúc này):** **`<= 24 giờ`** đối với PostgreSQL (bản sao lưu `pg_dump -Fc` mã hóa xác thực từng khung `64 KiB` chuẩn `CAMPASS_BK_V2` chạy tự động lúc `02:30 UTC` hằng đêm đẩy thẳng lên bucket từ xa `campass-backups`, cộng thêm bản snapshot 26 bảng hằng tuần trên GitHub Vault và chính sách snapshot OCI Block Volume). *Muốn ép RPO xuống `< 5 phút`, cần bật thêm WAL Archiving liên tục (`archive_command` / `pgBackRest`) đẩy WAL segments lên OCI S3.* Với kho ảnh `campass-media`, cần bật thêm Object Versioning hoặc đồng bộ sang bucket dự phòng để chống rủi ro xóa nhầm từ tầng ứng dụng.
  - **RTO (Thời gian dựng lại toàn bộ website hoạt động bình thường):** **`~3 – 5 phút`** nếu khôi phục DB trên VM đang chạy (script `scripts/dr-restore-drill.ts` tự động giải mã luồng `CAMPASS_BK_V2`, chạy `pg_restore` và kiểm chứng đủ 26 bảng + RLS + 5 Triggers chỉ trong vài chục giây); hoặc **`~25 – 35 phút`** nếu mất trắng cả vùng máy chủ phải chạy `terraform apply` cấp phát lại VM ARM + nạp Vault secrets + kéo image từ GHCR + `pg_restore`.

---

## 6.7. Tiêu chuẩn 7 — Chất Lượng Mã Nguồn, An Toàn Kiểu & Khả Năng Bảo Trì (Code Quality & Maintainability)

- **Mức đánh giá thực chứng:** **`[ĐẠT CHUẨN PRODUCTION]`**
- **1. Cấu hình `tsconfig.json` & Thống kê Thực chứng `any` / `@ts-ignore`:**
  - `tsconfig.json:L7-L11` bật chế độ nghiêm ngặt tối đa của TypeScript: **`"strict": true`**, **`"noUncheckedIndexedAccess": true`** (mọi phép truy cập mảng `arr[0]` bắt buộc kiểm tra `undefined`!) và **`"noImplicitOverride": true`**.
  - Kết quả quét định lượng trên toàn bộ **`333` tệp mã nguồn trong `src/`** VÀ **`45` tệp kiểm thử trong `tests/`**:
    - Số lần dùng `any` tường minh: **`0`**
    - Số lần dùng `@ts-ignore` / `@ts-nocheck`: **`0`**
    - Số lần dùng `@ts-expect-error`: **`0`**
    - Số lần ép kiểu bắc cầu `as unknown as`: Chỉ đúng **`5` vị trí** (dùng để tương thích kiểu giao dịch `tx` của Drizzle/PGlite với `AppDatabase`).
    - Kỷ luật này không bị thoái hóa theo thời gian vì được khóa tự động trong CI bởi `scripts/verify-security-ast.ts:L354-L393`!
- **2. Tính Nhất quán Kiến trúc, Chống Phụ thuộc Vòng & Chuẩn hóa Lỗi Nghiệp vụ:**
  - Ranh giới `server-only` được gắn ở đầu tất cả các module nhạy cảm (`src/db`, `src/lib/dal/*`, `src/modules/*`) để trình biên dịch Next.js báo lỗi build ngay lập tức nếu bất kỳ Client Component nào vô tình import nhầm code server.
  - 17 Domain Modules tổ chức theo đồ thị DAG một chiều (`0` Circular Dependencies), đồng nhất mẫu trả về `ActionResult<T>` (`{ ok: true, data: T } | { ok: false, code: ActionErrorCode, message: string }` tại `src/types/actions.ts`) giúp tầng UI xử lý thông báo lỗi tiếng Việt nhất quán mà không bao giờ văng Unhandled Exception.

---

## 6.8. Tiêu chuẩn 8 — Vận Hành, Quan Sát Hệ Thống, Kiểm Thử & CI/CD (Observability, Testing & DevSecOps)

- **Mức đánh giá thực chứng:** **`[ĐẠT CHUẨN PRODUCTION]`**
- **1. Giải phẫu Thực chất 45 Tệp Kiểm thử (`196` Kịch bản Test — Tỷ lệ Thực chất 100%):**
  - Khác hẳn các dự án gắn file test rỗng hoặc mock toàn bộ DB khiến test xanh giả tạo, bộ test của CamPass dùng **`@electric-sql/pglite` chạy PostgreSQL thật trong bộ nhớ nạp đủ 13 file SQL migrations thật**:
    - *Kiểm thử Tích hợp, Đua luồng & Chống Deadlock (`tests/integration/prompt01..prompt10` + `postgres-core` + `tests/phase*`):* Trực tiếp bắn `Promise.all` kiểm chứng 10–20 luồng tranh chấp đồng thời trên Flash-Drop 0đ, Boost CamCoin, OTP `.edu.vn`, khóa dòng chống Deadlock `40P01`, kiểm chứng Trigger chặn sửa sổ cái `camcoin_ledger_entries` / `admin_audit_logs`, kiểm chứng xóa tài khoản PDPL sạch xuyên 26 bảng và giải mã luồng backup `CAMPASS_BK_V2`. Toàn bộ 45 file test chỉ có đúng `11` lệnh `vi.mock()` (chỉ dùng để giả lập biên HTTP ngoài như Turnstile/SMTP hoặc `next/cache`).
    - *Kiểm thử E2E Trình duyệt Thật (`tests/e2e/{mobile-core-flow,admin-isolation}.spec.ts`):* Khởi động server thật qua `scripts/run-e2e.mjs`, dùng Playwright kiểm tra luồng mobile `390x844`, tạo Poster PNG Satori và kiểm tra chặn truy cập trái phép vào `/admin`.
- **2. Đường ống CI/CD, Release Gates & Độ an toàn DB Migration:**
  - `.github/workflows/ci.yml` chặn cứng mọi Pull Request qua 6 trạm kiểm định: `AST Security Gate` → `ESLint` → `TypeScript Typecheck` → `Vitest Unit/Integration (PGlite)` → `Production Next.js Build` → `Playwright E2E`.
  - `.github/workflows/deploy-oracle.yml` xác thực OIDC lấy khóa từ OCI Vault (`fetch-vault-secrets.sh` không lưu khóa tĩnh dài hạn trên đĩa repo), build image ARM64, chạy `deploy/oracle/run-migrations.mjs` có khóa độc quyền **`pg_advisory_lock(74829104)`** và kiểm tra bảng `_campass_migrations` trong transaction cho từng file `.sql`, sau đó mới khởi động lại `campass-web` và gọi chốt chặn hậu kiểm `GET /api/health?deep=1`.
- **3. Khả năng Phát hiện Sự cố Sớm & Điểm cần bổ sung:**
  - Đã tách hẳn **máy chủ canh gác thứ 2 (`VM 2 — AMD E2.1.Micro`)** chạy `deploy/oracle/ops-monitor.sh` độc lập với VM chính để cứ mỗi **2 phút** thăm dò `/api/health?deep=1` từ ngoài Internet và bắn báo động đỏ về **Telegram Ops** ngay khi VM chính mất mạng, Caddy lỗi SSL hoặc Postgres ngừng phản hồi.
  - **Khoảng trống cảnh báo chủ động cần nâng cấp:** Hiện tại `ops-monitor.sh` và `/api/health?deep=1` chưa kiểm tra **3 chỉ số suy giảm âm thầm**: (a) Số lượng sự kiện rơi vào `outbox_events.status = 'DEAD_LETTER'` hoặc tồn đọng `PENDING` quá 10 phút (khi SMTP/Telegram lỗi kéo dài), (b) Phần trăm ổ đĩa Block Volume của VM chính đã dùng (`df -h` > 85%), và (c) Tỷ lệ tăng đột biến của metric `campass.server.exceptions` trên RAM.

---

## 6.9. Tiêu chuẩn 9 — Tuân Thủ Pháp Lý TMĐT & Bảo Vệ Dữ Liệu Cá Nhân (E-Commerce Legal & PDPL Compliance)

- **Mức đánh giá thực chứng:** **`[ĐẠT CƠ BẢN — CẦN TỐI ƯU]`**
- **1. Đối chiếu Quy định Bảo vệ Dữ liệu Cá nhân (Nghị định 13/2023/NĐ-CP & Luật BVDLCN 2025/2026):**
  - **Đã thực thi xuất sắc ở tầng kiến trúc kỹ thuật (Privacy-by-Design):**
    - *Thu thập tối thiểu:* Chính sách Zero-ID-Card (chỉ xác thực OTP qua hộp thư `.edu.vn`, không giữ ảnh CCCD/thẻ SV); bóc sạch 100% siêu dữ liệu định vị GPS EXIF/XMP khỏi mọi ảnh tải lên (`webp-riff-sanitizer.ts`); không nhúng pixel quảng cáo bên thứ ba.
    - *Bảo vệ dữ liệu nhạy cảm & trẻ vị thành niên:* Mã hóa `AES-256-GCM` có AAD cho SĐT và STK ngân hàng; chặn hoàn toàn trẻ em `< 16 tuổi` và áp dụng chế độ bảo vệ đặc biệt cho người từ `16 đến dưới 18 tuổi` (`src/lib/age-guard.ts`); che mờ PII tự động trên toàn bộ hệ thống log/Sentry; kiểm soát và ghi sổ bất biến từng lượt mở xem SĐT đối tác.
    - *Quyền yêu cầu xóa dữ liệu:* Hoàn chỉnh quy trình tự xóa & ẩn danh hóa xuyên 26 bảng tại `/dashboard/privacy` (`deleteUserAccountPermanently`), cân bằng hoàn hảo giữa quyền được lãng quên và nghĩa vụ giữ toàn vẹn sổ cái giao dịch của đối tác liên quan.
  - **2 Khoảng trống PDPL cần hoàn thiện:**
    - *Thiếu công cụ Tự trích xuất dữ liệu cá nhân (Data Portability Export):* Người dùng chưa có nút tải về tệp JSON/CSV chứa toàn bộ dữ liệu cá nhân mà hệ thống đang lưu giữ về mình ngay trên `/dashboard/privacy`.
    - *Thiếu định danh phiên bản Sự đồng ý (`consent_version`):* Lúc Onboarding mới lưu `users.terms_accepted_at` (dấu thời gian UTC), chưa lưu mã phiên bản văn bản pháp lý (ví dụ `'terms_v1.0_privacy_v1.0'`) và địa chỉ IP băm tại thời điểm bấm đồng ý để làm bằng chứng kiểm toán pháp lý khi cập nhật điều khoản mới.
- **2. Đối chiếu Quy định Website / Nền tảng TMĐT tại Việt Nam:**
  - Giao diện đã công khai minh bạch bản chất **Bảng tin kết nối cộng đồng sinh viên phi trung gian (`0` thu phí, `0` giữ tiền hộ, hai bên tự kiểm tra hàng và thanh toán trực tiếp tại điểm hẹn Safe-Spot)** qua dải `LegalNoticeBanner.tsx` dưới chân mọi trang giao dịch và bộ 4 trang `/legal/terms`, `/legal/privacy`, `/legal/prohibited-items`, `/safety`.
  - Đã trang bị đầy đủ công cụ kỹ thuật ngăn chặn và loại bỏ hàng hóa vi phạm pháp luật Việt Nam (bộ lọc từ khóa cấm tự động `moderateListingContent`, cơ chế cộng đồng báo cáo 3 gậy tự ẩn bài, trang quản trị Staff gỡ bài trong 1 chạm).
  - **Hạng mục bắt buộc trước ngày vận hành thương mại chính thức:** Chủ dự án cần cập nhật đầy đủ thông tin pháp lý của chủ thể sở hữu website (Tên doanh nghiệp/tổ chức chủ quản, Mã số thuế/Quyết định thành lập, Địa chỉ trụ sở thực tế, Số điện thoại đường dây nóng tiếp nhận phản ánh và thông tin hồ sơ thông báo/đăng ký với Bộ Công Thương theo quy định hiện hành) vào `StorefrontFooter.tsx` và `/legal/terms`.


---

# CHƯƠNG 7: SƠ ĐỒ TUẦN TỰ GIAO DỊCH PHỨC TẠP, BÀI TOÁN MÔ PHỎNG TĂNG TẢI & LỘ TRÌNH THƯƠNG MẠI HÓA `P0`–`P3` (CHECKPOINT 6 — PHẦN CUỐI)

## 7.1. Sơ Đồ Tuần Tự (`Mermaid` Sequence Diagrams) Cho 2 Luồng Giao Dịch Phức Tạp Nhất Hệ Thống

### 7.1.1. Luồng 1 — Xung Đột Đồng Thời Giữa Chốt Giữ Chỗ Món Đồ Nằm Trong Combo vs Đối Thủ Cạnh Tranh Ở Cùng Mili-Giây

Sơ đồ dưới đây giải phẫu cơ chế bảo vệ đa tầng của CamPass khi **Người mua A** và **Người mua B** cùng tranh mua một món đồ lẻ (`Listing X` — vốn đang nằm bên trong một **Combo thanh lý phòng trọ `/bundles/[id]`**), trong thời điểm **Người bán** bấm chấp nhận giữ chỗ (`ACCEPT_RESERVE`) có đặt cọc `CamCoin`:

```mermaid
sequenceDiagram
    autonumber
    actor BuyerA as "Người mua A (Đã gửi Lịch hẹn #1)"
    actor BuyerB as "Người mua B (Bấm Trả giá / Đặt hẹn #2 cùng lúc)"
    actor Seller as "Người bán (Bấm ACCEPT_RESERVE cho #1)"
    participant GW as "(3) ActionGateway 7 Trạm"
    participant PG as "(4) PostgreSQL 16 (ACID + Lock Hierarchy)"
    participant Outbox as "(6a) Bảng outbox_events"
    participant Cache as "(5) Next.js RAM Cache"

    par Xung đột ở cùng một mili-giây
        Seller->>GW: respondToAppointmentAction(appt1, ACCEPT_RESERVE, IdempotencyKey)
        BuyerB->>GW: submitPriceOfferAction / proposeAppointmentAction(listingX)
    end

    GW->>GW: Rate Limit -> Turnstile -> Auth/Age Gate -> Zod -> Check Idempotency
    GW->>PG: BEGIN TRANSACTION (campass_runtime, statement_timeout=15s)

    Note over PG: BƯỚC KHÓA 1 — Theo đúng Thứ tự Khóa Toàn cục chống Deadlock 40P01
    PG->>PG: 1. SELECT meetup_appointments (#1) FOR UPDATE
    PG->>PG: 2. SELECT listings (listingX) FOR UPDATE (Buyer B bị xếp hàng chờ tại dòng này!)
    PG->>PG: 3. SELECT users WHERE id IN (sortUUID(sellerId, buyerAId)) FOR UPDATE

    Note over PG: BƯỚC KIỂM TRA BẤT BIẾN & ĐẶT CỌC CAMCOIN
    PG->>PG: Kiểm tra listingX.status == 'ACTIVE' & số dư CamCoin >= commitmentStake
    PG->>PG: UPDATE users SET camcoin_balance = camcoin_balance - stake
    PG->>PG: INSERT camcoin_ledger_entries (STAKE_LOCK — khóa bằng Trigger bất biến)

    Note over PG: BƯỚC CHỐT GIỮ CHỖ & CHỐT CHẶN CẤP CƠ SỞ DỮ LIỆU
    PG->>PG: UPDATE meetup_appointments (#1) SET status = 'CONFIRMED'
    Note right of PG: Partial Unique Index uq_appointments_one_confirmed_per_listing\nđảm bảo vật lý không bao giờ có 2 lịch CONFIRMED cho cùng 1 món!
    PG->>PG: UPDATE listings (listingX) SET status = 'RESERVED'

    Note over PG: BƯỚC DỌN DẸP DÂY CHUYỀN (COMBO CHA + OFFER/HẸN CẠNH TRANH)
    PG->>PG: Tự động hủy các lịch hẹn PROPOSED khác & vô hiệu hóa price_offers đang PENDING
    Note right of PG: Combo cha (/bundles/[id]) đọc trực tiếp trạng thái món con:\nlistingX lập tức hiển thị gạch ngang ĐÃ GIỮ CHỖ và trừ khỏi tổng giá Combo còn lại!
    PG->>Outbox: enqueueOutboxEvent(tx, APPOINTMENT_CONFIRMED + thông báo cho Buyer A)
    PG-->>GW: COMMIT TRANSACTION thành công

    GW->>Cache: invalidateListingCaches(listingX) + revalidateTag(bundles, storefront)
    GW-->>Seller: ActionResult { ok: true, status: CONFIRMED }

    Note over BuyerB,PG: Luồng của Người mua B vừa được nhả khóa dòng listings (listingX)
    PG->>PG: Đọc lại listingX.status thấy đã chuyển sang 'RESERVED' != 'ACTIVE'
    PG-->>GW: ROLLBACK & trả mã lỗi CONFLICT ("Món đồ đã có người đặt giữ chỗ")
    GW-->>BuyerB: Hiển thị thông báo lịch sự & gợi ý xem các món tương tự quanh trường
```

---

### 7.1.2. Luồng 2 — Vòng Đời Bàn Giao Định Thời `T-2h`, Mở Khóa Just-In-Time & Quyết Toán Song Phương Chống Bơm Uy Tín Ảo

Sơ đồ dưới đây mô tả đường đi khép kín từ lúc `campass-cron-worker` quét hàng đợi nhắc hẹn ở mốc **`T-2h` trước giờ gặp**, mở khóa thông tin thanh toán P2P & mã bắt tay động 60 giây, cho đến lúc hai bên quét QR hoàn tất giao dịch tại điểm hẹn an toàn (`Safe-Spot`):

```mermaid
sequenceDiagram
    autonumber
    participant Cron as "(6b) campass-cron-worker"
    participant Web as "(3) Web Server (/api/internal/cron/outbox)"
    participant PG as "(4) PostgreSQL + (6a) outbox_events"
    participant Notify as "Telegram Bot 1-Tap / Email Failover"
    actor Buyer as "Người mua (Tại điểm hẹn Safe-Spot)"
    actor Seller as "Người bán (Tại điểm hẹn Safe-Spot)"

    Note over Cron,Notify: GIAI ĐOẠN 1 — Đánh thức định thời qua Transactional Outbox ở mốc T-2h
    Cron->>Web: POST /api/internal/cron/outbox (Header x-cron-secret, mỗi 1 phút)
    Web->>PG: SELECT outbox_events WHERE status IN ('PENDING','RETRY') AND available_at <= now()\nFOR UPDATE SKIP LOCKED LIMIT 25
    PG-->>Web: Trả sự kiện APPOINTMENT_REMINDER_2H (đặt khóa tạm LOCKED 5 phút)
    Web->>Notify: Ưu tiên bắn Telegram 1-Tap (nếu lỗi/chưa nối -> tự động Failover sang OCI SMTP/Brevo)
    Web->>PG: UPDATE outbox_events SET status = 'PROCESSED'

    Note over Buyer,Seller: GIAI ĐOẠN 2 — Cửa sổ Bàn giao Just-In-Time (now >= meetupTime - 2h)
    Buyer->>Web: Mở chi tiết Lịch hẹn bàn giao
    Web->>PG: Kiểm tra chính chủ (Buyer/Seller) & mốc thời gian cửa sổ T-2h
    Note right of Web: Chỉ trong cửa sổ hợp lệ mới giải mã AES-256-GCM (có AAD) STK ngân hàng\nđể dựng mã VietQR EMVCo CRC-16 offline 100% (0 giữ tiền hộ, 0 lộ STK sớm!)
    Web-->>Buyer: Hiển thị điểm hẹn Safe-Spot + Mã VietQR P2P đúng số tiền chốt
    Seller->>Web: Bấm mở Mã QR / PIN Bàn giao tại điểm hẹn
    Web-->>Seller: Sinh token QR ký HMAC-SHA256 xoay vòng mỗi 60 giây + mã PIN 6 số dự phòng

    Note over Buyer,PG: GIAI ĐOẠN 3 — Bắt tay xác nhận & Quyết toán nguyên tử chống Sybil-Ring
    Buyer->>Web: Quét QR của Người bán -> completeAppointmentAction(apptId, token/pin)
    Web->>PG: BEGIN TRANSACTION + Khóa dòng meetup_appointments -> listings -> users (sort UUID)
    PG->>PG: Xác thực chữ ký HMAC 60s / mã PIN khớp 100% và lịch đang ở trạng thái CONFIRMED
    PG->>PG: 1. UPDATE meetup_appointments SET status = 'COMPLETED_PASSED'
    PG->>PG: 2. UPDATE listings SET status = 'SOLD'
    PG->>PG: 3. Hoàn cọc CamCoin + cộng thưởng hoàn tất vào camcoin_ledger_entries
    PG->>PG: 4. Chạy thuật toán đồ thị BFS Sybil-Ring kiểm tra cặp giao dịch lặp/vòng tròn:\náp hệ số giảm dần rồi cộng Nhiệt độ uy tín (gốc 36.5°C) cho cả hai bên
    PG->>PG: 5. Mở quyền gửi Đánh giá Mù đôi (Double-Blind Review — ẩn đến khi cả 2 cùng chấm hoặc sau 7 ngày)
    PG->>PG: 6. enqueueOutboxEvent(tx, APPOINTMENT_COMPLETED)
    PG-->>Web: COMMIT TRANSACTION & xóa cache bài đăng / combo liên quan
    Web-->>Buyer: Màn hình chúc mừng bàn giao thành công & mời chấm điểm mù đôi
```

---

## 7.2. Bài Toán Mô Phỏng Tăng Tải Thực Tế (Scale-Up Stress Simulation)

Dựa trên cấu trúc bộ nhớ, cấu hình kết nối và thuật toán thực tế đang viết trong mã nguồn, dưới đây là diễn biến kỹ thuật chính xác ở **3 mốc tăng trưởng tải**:

### 7.2.1. Mốc 1 — Hiện Tại: `1` Máy Chủ ARM (`2–4 OCPU / 12–24 GB RAM` trên Oracle Always Free, Lưu lượng vừa `~1.000 – 5.000 DAU`)
- **Bài toán phân bổ tài nguyên vật lý hiện tại (`deploy/oracle/docker-compose.prod.yml`):**
  - `campass-postgres`: giới hạn `4 GB` RAM (`shared_buffers = 1024MB`, `effective_cache_size = 3072MB`, `max_connections = 40`).
  - `campass-web`: giới hạn `4 GB` RAM (`--max-old-space-size=3072`, trong đó Next.js `'use cache'` chiếm tối đa `128 MB`).
  - `campass-caddy` (`512 MB`) + `campass-cron-worker` (`512 MB`) + Hệ điều hành Ubuntu & Linux Page Cache (`~3 GB` trên cấu hình `12 GB`, hoặc dư thêm `12 GB` nếu bật tối đa `24 GB` Always Free).
- **Vì sao kiến trúc gộp thông minh hiện tại đạt hiệu quả kinh tế – kỹ thuật tối đa ở Mốc 1:**
  1. **Chi phí vận hành hạ tầng bằng `\$0/tháng`** (Oracle Cloud ARM + Cloudflare CDN/DNS/Turnstile + VM 2 AMD Micro giám sát độc lập + OCI Object Storage 20 GB + OCI Email 3.000 thư/tháng).
  2. **Độ trễ cực thấp:** Cache trang chủ/danh mục nằm ngay trong RAM V8 (`128 MB`) của tiến trình Next.js có độ trễ truy xuất `< 0.2ms` (nhanh hơn gọi Redis qua socket mạng `1–2ms`).
  3. **Không bao giờ mất sự kiện nền:** Gộp hàng đợi vào bảng `outbox_events` trong cùng PostgreSQL giúp toàn bộ thao tác chốt đơn + đặt lịch + phát thông báo đạt chuẩn ACID tuyệt đối mà không phải nuôi thêm cụm Redis/RabbitMQ ngốn RAM.

---

### 7.2.2. Mốc 2 — Tăng Gấp `5` Lần Người Dùng Đồng Thời: Tách `2–3` Container `(3) Web App` Đứng Sau `(2) Caddy / Load Balancer`

Nếu ngày mai lưu lượng mùa tựu trường tăng vọt và đội vận hành gõ lệnh nhân `campass-web` từ `1` lên **`3` containers** đứng sau `campass-caddy` mà **không sửa code**, **chính xác 5 hiện tượng lỗi/lệch sau đây sẽ xảy ra** (kèm tọa độ file phải sửa đầu tiên):

| Thứ tự phải sửa | Hiện tượng lỗi khi chạy `3` container `campass-web` | Tệp mã nguồn gây ra trực tiếp | Phẫu thuật kỹ thuật tối thiểu để chạy đa container sạch 100% |
| :--- | :--- | :--- | :--- |
| **1. Kết nối DB** | **Vỡ trần `FATAL: sorry, too many clients already`:** Mỗi container Web mở pool `max: 15` (`3 x 15 = 45`), cộng thêm `campass-cron-worker` và `campass-migrator` vượt ngay trần cứng `max_connections = 40` của PostgreSQL! | `src/db/index.ts:L72-L95`, `deploy/oracle/postgres/postgresql.conf:L11` | Chèn `1` container nhẹ **`pgbouncer`** (`64 MB` RAM, chế độ `pool_mode = transaction`, `default_pool_size = 25`, `max_client_conn = 300`) đứng giữa các container `campass-web` và `campass-postgres` (cấu hình `prepare: false` đã được viết sẵn tương thích PgBouncer trong `src/db/index.ts`!). |
| **2. Bộ đệm trang** | **Hiển thị dữ liệu cũ lệch giữa các lần F5 (`Stale Read Split-Brain`):** Người bán sửa giá/chốt giữ chỗ ở Container #1 gọi `invalidateListingCaches()` chỉ xóa `128 MB` RAM của Container #1; khách F5 rơi sang Container #2 và #3 vẫn thấy món đồ còn chữ *"Đang bán"* suốt `60s–300s` tới khi hết TTL! | `next.config.ts:L17-L20`, `src/lib/cache.ts:L22-L95`, `src/lib/dal/cached-storefront.ts` | Triển khai `1` container **`valkey:8-alpine`** (`256 MB` RAM) và khai báo Custom `cacheHandlers` trong `next.config.ts` để cả 3 container Web đọc/xóa chung một không gian `cacheTag`. |
| **3. Chống Spam / Rate Limit** | **Hạn mức Rate Limit bị nới lỏng gấp `3` lần ở các nhánh RAM:** Các bộ đếm tốc độ gõ gợi ý tìm kiếm, tốc độ nhắn tin chat và nhánh dự phòng của `rate-limit.ts` lưu trên `Map` cục bộ của từng container nên kẻ spam đi qua Load Balancer Round-Robin sẽ gửi được gấp `3` lần ngưỡng cho phép. | `src/lib/rate-limit.ts:L48-L115`, `src/app/api/search/quick/route.ts:L19`, `src/modules/messaging/service.ts:L42` | Chuyển toàn bộ bộ đếm trượt (Sliding Window Counter) sang chạy tập trung trên cùng instance `valkey` (hoặc ép dùng nhánh bảng Postgres rate-limit sẵn có cho các tác vụ tần suất thấp). |
| **4. Đếm lượt xem & Cầu dao AI** | **Đếm trùng tối đa `3` lượt xem/người và ngắt mạch AI chậm hơn:** `listingViewDedupeMap` và biến đếm `consecutiveFailures` của Gemini nằm riêng lẻ trên từng tiến trình Node.js. | `src/modules/catalog/service.ts:L932-L968`, `src/modules/ai-copilot/gemini-vision.ts:L38-L82` | Đưa khóa khử trùng `view:{listingId}:{viewerHash}` (`SET NX EX 1800`) và trạng thái Circuit Breaker lên `valkey`. |
| **5. Rolling Deploy & Cron** | **Đứt ngang request đang chạy khi thay container mới:** Node.js mặc định trong container standalone tắt ngay khi nhận `SIGTERM` mà chưa chờ truy vấn DB đang dở hoàn tất. *(Lưu ý: Riêng Outbox Worker chạy qua `FOR UPDATE SKIP LOCKED` tại `src/lib/outbox/index.ts:L118` nên đã an toàn tuyệt đối 100% khi chạy đa container, không bao giờ gửi trùng Email/Telegram!).* | `Dockerfile:L95-L109`, `src/db/index.ts` | Thêm wrapper khởi động mỏng bắt `SIGTERM`: ngắt nhận kết nối mới từ Caddy healthcheck, chờ `5s` cho request đang bay hoàn tất rồi gọi `sql.end({ timeout: 5 })`. |

---

### 7.2.3. Mốc 3 — Tăng Gấp `20` Lần Dữ Liệu: Hàng Trăm Nghìn Bài Đăng, Hàng Triệu Tin Nhắn Chat & Hàng Trăm Nghìn Ảnh

Khi cơ sở dữ liệu tích lũy qua nhiều học kỳ đạt mốc `> 300.000` bài đăng, `> 5.000.000` tin nhắn chat và `> 600.000` tệp ảnh, **4 điểm nghẽn tầng sâu sau đây sẽ xuất hiện theo đúng thứ tự**:

1. **Điểm nghẽn #1 — Tải Polling Khung Chat trên PostgreSQL (`src/components/messaging/ChatRoomClient.tsx:L115-L162` & bảng `messages`):**
   - *Cơ chế gây nghẽn:* Nếu `1.500` cặp mua-bán mở tab chat cùng lúc, chu kỳ HTTP Delta Polling `3.5 giây/lần` tạo ra `~430 RPS` truy vấn vào `src/app/api/conversations/[id]/messages/route.ts` (mỗi request đều phải xác thực phiên + kiểm tra thành viên hội thoại + đọc chỉ mục `messages`). Đồng thời bảng `messages` và 4 bảng sổ cái kiểm toán (`security_audit_events`, `phone_reveal_audit_logs`...) phình hàng triệu dòng làm phình B-Tree Index ra khỏi `1 GB shared_buffers`.
   - *Hướng giải quyết:* (a) Tận dụng ngay SDK `@supabase/supabase-js` đã cài sẵn trong dự án để phát tín hiệu **Realtime Broadcast mỏng** (chỉ bắn sự kiện *"có tin mới ở room X"* để trình duyệt khi đó mới gọi API kéo delta, giảm `95%` số request polling rỗng); (b) Áp dụng **PostgreSQL Declarative Range Partitioning theo tháng/quý** cho `messages`, `outbox_events` (đã `PROCESSED`) và `security_audit_events`, nén các phân vùng cũ `> 6 tháng` đẩy sang OCI Archive Storage.
2. **Điểm nghẽn #2 — Tìm kiếm Toàn văn tiếng Việt & Thống kê Quản trị (`src/modules/search/service.ts` & `src/lib/dal/admin.ts`):**
   - *Cơ chế gây nghẽn:* Truy vấn `search_text ILIKE '%keyword%'` dựa trên `gin_trgm_ops` hoạt động nhanh với cụm từ dài, nhưng với từ khóa ngắn `< 3 ký tự` (như `"tu"`, `"xe"`, `"ao"`) PostgreSQL không thể trích xuất trigram nên buộc phải quét tuần tự (`Seq Scan`) trên hàng trăm nghìn dòng và không có điểm xếp hạng độ khớp (`ts_rank`). Song song đó, mỗi lần Staff mở `/admin`, 2 Standard SQL Views `vw_analytics_by_district` và `vw_analytics_by_landmark` (`0004_phase9_cron_and_views.sql`) phải `GROUP BY` trực tiếp trên bảng thật, còn danh sách quản trị dùng `OFFSET` + `ILIKE`.
   - *Hướng giải quyết:* (a) Thêm cột `search_tsv tsvector GENERATED ALWAYS AS (to_tsvector('simple', search_text)) STORED` + GIN Index kết hợp `ts_rank_cd` cho cả `listings` lẫn `listing_bundles` (giữ `pg_trgm` `word_similarity()` làm nhánh tìm mờ khi gõ sai chính tả); (b) Đổi 2 View thống kê sang **`MATERIALIZED VIEW`** có `UNIQUE INDEX` và cho `campass-cron-worker` chạy `REFRESH MATERIALIZED VIEW CONCURRENTLY` mỗi `15 phút`.
3. **Điểm nghẽn #3 — Hạn mức API Requests của Kho Ảnh Đám mây `(10)` & Dung lượng Sao lưu `(9b)`:**
   - *Cơ chế gây nghẽn:* Lượt xem ảnh của khách đã được **Cloudflare CDN `(11)`** gánh nhờ `Cache-Control: immutable` 1 năm, nhưng số lệnh `PUT`/`DELETE`/`HEAD` (mỗi bài đăng ghi `2` biến thể ảnh gốc + ảnh thẻ `-dv.card.webp`, cộng job GC xóa ảnh mồ côi) sẽ nhanh chóng vượt hạn mức miễn phí **`50.000` Object Storage API requests/tháng** và **`20 GB` dung lượng** của gói OCI Always Free.
   - *Hướng giải quyết:* Nâng tài khoản OCI lên Pay-As-You-Go (chi phí lưu trữ thực tế cho `100 GB` ảnh chỉ khoảng `~2.5 USD/tháng`) hoặc chuyển biến cấu hình `MEDIA_STORAGE_PROVIDER` sang **Cloudflare R2** (`0` phí băng thông ra, `10 GB` đầu miễn phí và `1.000.000` lệnh ghi Class A miễn phí/tháng), đồng thời thiết lập job đồng bộ sao lưu gia tăng (`incremental sync`) cho bucket `campass-media`.
4. **Điểm nghẽn #4 — Đóng băng Luồng Xử lý Ảnh `sharp` trên Tiến trình Web `(3)`:**
   - *Cơ chế gây nghẽn:* Hiện tại `/api/media/upload` chạy bộ lọc RIFF và `sharp` sinh thumbnail ngay trên cùng container `campass-web`. Khi hàng trăm người cùng tải chùm 5 ảnh đăng bài một lúc, threadpool `libuv` của Node.js sẽ cạnh tranh CPU với luồng render SSR của khách mua hàng.
   - *Hướng giải quyết:* Tách riêng `1` service/container mỏng `campass-media-worker` hoặc dùng Cloudflare Images Transform ở biên khi lưu lượng upload đồng thời vượt ngưỡng `50 ảnh/giây`.

---

## 7.3. Danh Mục Rủi Ro, Lỗi Logic Ngầm & Khoảng Trống Trước Khi Thương Mại Hóa (`P0` → `P3`)

Dưới đây là bảng phân loại **trực diện, không tô hồng** toàn bộ các vấn đề thực tế được phát hiện trong quá trình giải phẫu mã nguồn, sắp xếp theo mức độ ưu tiên xử lý:

### Mức `P0` — Chặn Đứng Lỗi Nghiệp Vụ & Hạng Mục Bắt Buộc Trước Ngày Mở Bán Chính Thức

1. **`[P0 - Lỗi Giải Mã Mật Mã Học]` Trang Hồ sơ `/dashboard/profile` luôn giải mã thất bại SĐT của chính chủ (hiển thị `'***'`):**
   - *Bằng chứng:* Khi lưu SĐT tại `src/modules/identity/service.ts:L169,L321`, hệ thống mã hóa `AES-256-GCM` kèm dữ liệu xác thực bổ sung `{ aad: buildUserPhoneAad(userId) }`. Tuy nhiên tại `src/app/(account)/dashboard/profile/page.tsx:L43`, trang Hồ sơ lại gọi `decryptSensitiveText(profile.phoneEncrypted)` **không truyền tham số `{ aad }`**, khiến phép kiểm tra thẻ xác thực GCM luôn văng lỗi rơi vào `catch { maskedPhone = '***' }`.
   - *Cách sửa:* Truyền đúng `{ aad: buildUserPhoneAad(user.id) }` tại `dashboard/profile/page.tsx:L43` và bổ sung Integration Test cho trang Hồ sơ.
2. **`[P0 - Lỗi Máy Trạng Thái Thời Gian]` "Vùng chết 60 phút" `[T-3h, T-2h)` không thể hủy lịch hẹn bàn giao:**
   - *Bằng chứng:* Tại `src/modules/appointments/service.ts:L896-L914`, hàm hủy hẹn cho phép hủy miễn phí khi còn `> 3 giờ` trước giờ gặp, và cho phép hủy chịu phạt `-0.8°C` khi còn `< 2 giờ` trước giờ gặp; nhưng nếu người dùng bấm hủy trong khoảng **từ đủ `2 giờ` đến dưới `3 giờ` trước giờ hẹn**, code rơi vào nhánh `else` ném lỗi `CONFLICT` chặn cứng không cho hủy!
   - *Cách sửa:* Nối liền biên thời gian thành `< 3 giờ` (hoặc tách rõ `[T-3h, T-2h)` áp mức phạt nhẹ `-0.3°C` và `< T-2h` áp mức phạt `-0.8°C`).
3. **`[P0 - Độ Vênh Tính Năng Lõi]` Tính năng "Tạo Nhanh Combo / AI Snap-to-Bundle" tạo ra các món đồ con rỗng ảnh `images: []` trong khi hệ thống chưa có trang/hàm Sửa Bài Đăng (`Edit Listing`):**
   - *Bằng chứng:* `createQuickBundleWithItemsForUser` tại `src/modules/bundles/service.ts:L612-L638` gán cứng `images: []` cho toàn bộ các món đồ con được tách ra từ ảnh chụp phòng trọ và bỏ qua sự kiện `LISTING_PUBLISHED_MATCH_WISHLIST`. Nghiêm trọng hơn, toàn bộ `src/actions/listing.actions.ts` và `src/app/` **chưa có chức năng Chỉnh sửa bài đăng đã tạo** (`updateListingAction` chưa tồn tại — người dùng chỉ có thể đổi trạng thái hoặc xóa đăng lại), khiến các món đồ con sinh từ Quick Bundle vĩnh viễn không có ảnh riêng!
   - *Cách sửa:* Cho phép gắn ảnh gốc/ảnh cắt vào từng món con ngay trong luồng Quick Bundle VÀ xây dựng trang/action Chỉnh sửa bài đăng (`/sell/[id]/edit` + `updateListingAction` có gọi `invalidateListingCaches`).
4. **`[P0 - Lỗ Hổng Luật Nghiệp Vụ]` Backend quên chặn gửi Trả giá (`Price Offer`) vào bài đăng đã tắt thương lượng (`isNegotiable === false`):**
   - *Bằng chứng:* Giao diện ẩn nút trả giá khi `isNegotiable = false`, nhưng hàm xử lý phía server `submitPriceOfferForBuyer` tại `src/modules/catalog/offers.ts:L230-L274` không kiểm tra `if (!listing.isNegotiable)`, cho phép gọi trực tiếp Action để ép gửi lời trả giá vào món đồ bán đúng giá niêm yết.
   - *Cách sửa:* Thêm chốt chặn `if (!listing.isNegotiable) return err('FORBIDDEN', ...)` ngay sau khi khóa/đọc dòng `listings` trong `offers.ts`.
5. **`[P0 - Pháp Lý Vận Hành Thương Mại]` Cập nhật thông tin pháp nhân chủ quản chính thức & đầu mối tiếp nhận phản ánh:**
   - *Bằng chứng:* `src/components/layout/StorefrontFooter.tsx` và `src/app/(storefront)/legal/terms/page.tsx` đã nêu rõ mô hình bảng tin kết nối sinh viên phi trung gian, nhưng trước ngày mở chạy thương mại chính thức cần điền đầy đủ thông tin định danh chủ thể sở hữu tên miền, địa chỉ liên hệ thực tế, đường dây nóng xử lý khiếu nại/gỡ bài vi phạm và thực hiện thủ tục thông báo/đăng ký với cơ quan quản lý theo quy định pháp luật hiện hành.

---

### Mức `P1` — Cần Hoàn Thiện Sớm Cho Trải Nghiệm Thực Tế, SEO Tự Nhiên & Khép Kín Bộ Đệm

1. **`[P1 - Lỗi Kẹt Nút Gửi Lại OTP]` Không reset token Cloudflare Turnstile sau khi nhập sai/lỗi trên màn hình Xác thực `.edu.vn`:**
   - *Bằng chứng:* Token Turnstile chỉ có giá trị sử dụng `1` lần duy nhất. Khác với các form khác đã có biến đếm `resetKey`, tệp `src/components/auth/EduVerificationForm.tsx:L38-L57,L122` không truyền/tăng `resetKey` xuống `TurnstileWidget` khi request trả về lỗi, khiến lần bấm gửi lại tiếp theo luôn bị chặn lỗi bot cho tới khi F5 tải lại trang.
2. **`[P1 - Lệch Cache Sau Khi Cron SQL Chạy]` API bảo trì định kỳ sửa trực tiếp bảng DB nhưng quên xóa bộ đệm RAM Next.js:**
   - *Bằng chứng:* `src/app/api/internal/cron/maintenance/route.ts:L123-L137` gọi các thủ tục SQL `campass_expire_stale_appointments()` và `campass_nightly_cleanup()` làm thay đổi trạng thái `listings`, `listing_bundles`, `wanted_requests` trong PostgreSQL nhưng không gọi `revalidateTag()` / `invalidateListingCaches()`, làm giao diện công khai lưu giữ trạng thái cũ cho đến khi hết hạn TTL.
3. **`[P1 - Bộ Khung SEO Kỹ Thuật Bắt Buộc]` Bổ sung `robots.ts`, `sitemap.ts`, thẻ `alternates.canonical` và `generateMetadata` cho trang Combo:**
   - *Bằng chứng:* Dự án hiện chưa có `src/app/robots.ts` (để chặn bot quét `/admin`, `/dashboard`, `/api`, `/auth`), chưa có `src/app/sitemap.ts` xuất danh sách bài đăng/combo `ACTIVE` + trang khu vực `/khu-vuc/*`, chưa gắn `alternates: { canonical }` trong các hàm `generateMetadata` và trang `/bundles/[id]/page.tsx` đang thiếu `generateMetadata` động + JSON-LD `BreadcrumbList`.
4. **`[P1 - Hoàn Thiện Quyền PDPL]` Nút tự trích xuất dữ liệu cá nhân (`Export My Data`) & lưu phiên bản điều khoản (`consent_version`):**
   - *Bằng chứng:* Trang `/dashboard/privacy` (`src/app/(account)/dashboard/privacy/page.tsx`) đã làm rất tốt phần xóa/ẩn danh tài khoản xuyên 26 bảng, chỉ cần bổ sung thêm 1 Server Action cho phép người dùng tải tệp JSON trích xuất toàn bộ hồ sơ/lịch sử của chính họ và lưu thêm mã phiên bản điều khoản khi Onboarding (`src/modules/identity/service.ts`).
5. **`[P1 - Cảnh Báo Sớm Outbox & Ổ Đĩa]` Mở rộng đầu dò giám sát sang `DEAD_LETTER` và dung lượng đĩa:**
   - *Bằng chứng:* Bổ sung chỉ số đếm `SELECT count(*) FROM outbox_events WHERE status = 'DEAD_LETTER'` và kiểm tra phần trăm ổ đĩa `/mnt/campass-pgdata` vào `/api/health?deep=1` + `deploy/oracle/ops-monitor.sh` để chủ dự án nhận ngay tin nhắn Telegram nếu kênh gửi thư/thông báo bị nghẽn ngầm.

---

### Mức `P2` — Nâng Cấp Core Web Vitals, PWA & Sẵn Sàng Mở Rộng Ngang (`Horizontal Scale Readiness`)

1. **`[P2 - Tối Ưu Điểm LCP Đầu Trang]` Tắt `loading="lazy"` cho 4–6 thẻ sản phẩm đầu tiên Above-the-Fold & tách tải lười `next/dynamic`:**
   - *Bằng chứng:* Thêm cờ `priority` cho hàng đầu tiên của `src/components/listings/ListingCard.tsx:L131-L138` (`loading="eager"` + `fetchPriority="high"`), đồng thời dùng `next/dynamic` tách các thành phần tương tác nặng (`PosterDownloadModal`, `AiSnapDrawer`, hộp thoại QR bàn giao) khỏi gói JS tải lần đầu.
2. **`[P2 - Trải Nghiệm Cài Đặt Di Động PWA & Đồng Bộ Đồng Hồ Đếm Ngược]`:**
   - Tạo `src/app/manifest.ts` + bộ icon `192x192` / `512x512` để cài đặt ra màn hình chính điện thoại; truyền thêm `serverNowMs` từ Server Component xuống các bộ đếm ngược Flash-Drop 15 phút & QR 60 giây để tính độ lệch `clockOffsetMs = serverNowMs - Date.now()`, triệt tiêu lỗi hiển thị sai giây đếm ngược trên điện thoại đặt sai giờ hệ thống.
3. **`[P2 - Mở Khóa Đa Container `campass-web`]` Chèn `PgBouncer` + `Valkey` dùng chung + `SIGTERM` Graceful Shutdown:**
   - Thực hiện đúng 5 bước phẫu thuật tại **Bảng `7.2.2`** ngay trước thời điểm cần nâng từ `1` lên `2–3` container `campass-web`.

---

### Mức `P3` — Tối Ưu Chiều Sâu Dài Hạn Khi Quy Mô Vượt Hàng Trăm Nghìn Bản Ghi

1. **`[P3 - Tầng Tìm Kiếm & Thống Kê Quy Mô Lớn]`:** Nâng cấp tìm kiếm `listings` + `listing_bundles` lên kết hợp `tsvector` (`ts_rank_cd`) + `pg_trgm` tìm mờ chống gõ sai chính tả; chuyển `vw_analytics_by_district` và `vw_analytics_by_landmark` sang `MATERIALIZED VIEW CONCURRENTLY`.
2. **`[P3 - Phân Vùng Dữ Liệu Lịch Sử & Tín Hiệu Chat Push]`:** Phân vùng theo quý (`RANGE PARTITION`) cho bảng `messages` và 4 bảng sổ cái kiểm toán; dùng tín hiệu Realtime Broadcast nhẹ đánh thức client thay cho HTTP Polling `3.5s` cố định; bổ sung job sao lưu định kỳ chéo vùng cho bucket ảnh `campass-media` và gắn `requestId` tự động qua `AsyncLocalStorage` cho toàn bộ dòng log JSON.

---

## 7.4. Biên Bản Khóa Sổ Kiểm Toán Độc Lập (Strict Read-Only Attestation)

- **Phạm vi đối chiếu:** Đã giải phẫu toàn diện từ tầng cấu hình đám mây (`infra/oci-terraform/*`, `deploy/oracle/*`, `.github/workflows/*`, `Dockerfile*`), tầng giao diện trình duyệt (`30` `page.tsx`, `5` `layout.tsx`, `116` Client Islands), đường ống bảo mật (`src/proxy.ts`, `ActionGateway`, `verify-security-ast.ts`), toàn bộ `26` bảng nghiệp vụ + `13` tệp SQL migrations + Triggers/RLS, `17` Domain Modules, cho tới `45` tệp kiểm thử tự động (`196` test cases).
- **Cam kết toàn vẹn mã nguồn:** Phiên làm việc tuân thủ tuyệt đối hợp đồng **Strict Read-Only** — **`0` tệp mã nguồn, cấu hình, giao diện hay migration của dự án bị sửa đổi**; chỉ duy nhất hồ sơ kiểm toán này (`docs/SYSTEM_ARCHITECTURE_AND_LOGIC_TRUTH.md`) được khởi tạo và ghi nhận.
