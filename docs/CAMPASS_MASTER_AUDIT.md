# CAMPASS — BÁO CÁO KHẢO SÁT, GIẢI PHẪU KIẾN TRÚC & KIỂM TOÁN MÃ NGUỒN TOÀN DIỆN (ZERO-TRUST FULL-SPECTRUM CODEBASE AUDIT)

- **Đối tượng kiểm toán:** Toàn bộ kho mã nguồn dự án **CamPass** (`package.json` khai báo `v4.1.0`, hạ tầng & env thực tế tiến hóa lên `v5.1` + nhánh mở rộng `Phase E1–E5`)
- **Phạm vi quét thực tế:** `257` tệp nguồn TypeScript/TSX trong `src/`, `12` bản SQL migrations + `cron.sql` + `views/analytics.sql` (`25` bảng nghiệp vụ + `2` bảng hệ thống + `2` SQL Views), `7` scripts vận hành/bảo mật, `35` tệp kiểm thử (`32` Vitest + `3` Playwright, `11.676` LOC), `15` tệp triển khai Oracle Docker/Caddy/Shell, `7` tệp Terraform IaC và `3` workflows GitHub Actions CI/CD.
- **Chế độ kiểm toán:** **100% Read-Only trên mã nguồn sản phẩm** — mọi nhận định đều đối chiếu trực tiếp tới từng đường dẫn tệp, hàm/component, câu lệnh SQL và dòng mã cụ thể.
- **Ngày thực hiện:** `2026-12-16` (Múi giờ `Asia/Ho_Chi_Minh`, `UTC+7`)

---

## PHẦN 1: EXECUTIVE SCORECARD & SYSTEM BLUEPRINT

### 1.1. Bảng Chấm Điểm Thực Chất (Zero-Trust Architectural Scorecard)

> **Điểm Tổng Thể Toàn Hệ Thống: `61 / 100` — Chưa sẵn sàng vận hành Production thương mại nếu chưa vá nhóm `12 lỗi P0`.**
>
> **Nghịch lý cốt lõi của mã nguồn CamPass:** Đây không phải một dự án "vibecode" cẩu thả thông thường — trái lại, từng mô-đun đơn lẻ có hàm lượng kỹ thuật rất cao (TypeScript `strict` + `noUncheckedIndexedAccess`, `0 any`, cổng AST `verify-security-ast.ts`, khóa hàng `FOR UPDATE SKIP LOCKED`, RIFF WebP binary parser thuần TS, EMVCo VietQR CRC-16 thuần TS, Sybil BFS 3-hop trên Manner Temp). **Tuy nhiên**, do được phát triển bồi đắp qua ít nhất **4 thế hệ AI Agent khác nhau** (từ MVP `v4.0` Vercel/Supabase → Hardening `v4.1` → Modular/Expansion `Phase 1A–1D & E1–E5` → Hạ tầng tự host `Oracle Cloud ARM v5.1`), các điểm nối liên tầng (**Cross-Layer Seams**) bị đứt gãy nghiêm trọng: tính năng bật ở Server nhưng thiếu widget ở Client làm chặn 100% giao dịch; chuyển DB sang tự host trên Docker nhưng giữ nguyên giả định `pg_cron` và `Supabase Realtime postgres_changes` của Cloud DB; viết 3 cơ chế sao lưu/phục hồi không thể giải mã lẫn nhau; và để lộ IP gốc máy chủ làm sụp đổ mô hình tin cậy biên Cloudflare.

| Tầng khảo sát | Điểm (`/100`) | Xếp loại | Căn cứ định lượng & Sự thật kỹ thuật cốt lõi |
| :--- | :---: | :---: | :--- |
| **Tầng 1: Kiến trúc Vĩ mô & Đồ thị Phụ thuộc** | **62 / 100** | *Fragmented Hybrid* | Kiến trúc Modular Monolith trên Next.js 16.5.1 bị lai ghép nửa vời: `eslint-plugin-boundaries` bị vô hiệu hóa thực chất bởi các "barrel vỏ rỗng" (`src/modules/appointments/service.ts` 5 dòng re-export ngược về `src/services/appointment.service.ts` 1.374 dòng, tạo vòng lặp phụ thuộc 2 chiều). Tồn tại 5 dependency runtime thừa không dùng (`cmdk`, `@radix-ui/react-label/select/switch/separator`) và `@electric-sql/pglite` nằm nhầm trong `dependencies` production. |
| **Tầng 2: Nghiệp vụ Cốt lõi & Độ hoàn thiện Tính năng** | **64 / 100** | *Deep Core, Broken Seams* | Các luồng lõi (Đăng tin, Combo, Search tiếng Việt + từ lóng Hà Nội, Outbox, VietQR `T-2h`) sâu sắc, nhưng có nhiều nhánh đứt đoạn: `PENDING` Price Offers là ngõ cụt (`respondPriceOfferAction` có **0 caller** trên UI); 2 mã 6 số (QR Handshake động vs PIN tĩnh) đụng chung cột khóa 5 lần `pinFailedAttempts`; thiếu nút UI `FLAG_NO_SHOW`; đồ tặng `0đ` Flash-Drop bị kẹt vĩnh viễn ở `RESERVED` nếu lịch hẹn `PENDING_ACCEPT` bị hủy/quá hạn; `/book-swap` trộn 12 nhân vật giả lập gắn huy hiệu `.edu.vn` thật. |
| **Tầng 3: Cơ sở Dữ liệu, Giao dịch & Truy vấn** | **66 / 100** | *Strong Kernel, Dangerous Drift* | Schema thực tế `25` bảng với Trigger bất biến sổ cái, Partial Unique Index chống đặt trùng giữ chỗ/nhận đồ 0đ rất tốt. Điểm trừ nặng: **15+ điểm lệch** giữa `src/db/schema.ts` và SQL `0001..0012` (mất cả FK lẫn GIN Index trong `schema.ts`); **4 kịch bản Deadlock AB/BA (`40P01`)**; lỗi cắt cụt dữ liệu ngầm `.limit(120)` trên danh sách Combo 50×15 món và `.limit(50)` không `ORDER BY` trên Wishlist; `postgresql.conf` đặt `statement_timeout = 15000` (15s) làm gãy `pg_dump -Z9`; `pg_cron` không tồn tại trên image `postgres:16-alpine`. |
| **Tầng 4: Backend, API, Integrations & Độ bền** | **58 / 100** | *P0 Production Blockers* | Cổng `action-gateway.ts` chuẩn hóa tốt, **nhưng**: (1) `MeetupProposalSheet.tsx` quên gắn Turnstile khiến `createMeetupAppointmentAction` (`requireTurnstile: true`) từ chối `403` **100% lượt đặt hẹn trên Production**; (2) `ImageUploader.tsx` gửi lại 1 token Turnstile đơn dụng cho ảnh thứ 2–5 làm gãy upload đa ảnh; (3) `action-gateway.ts:138-149` nuốt mọi lỗi sập DB thành `401 UNAUTHORIZED` không gửi Sentry; (4) `consumeRateLimit` bị race condition reset ngược bộ đếm về `1`; (5) OCI SMTP không dùng connection pool. |
| **Tầng 5: Frontend, State Management & UI/UX** | **59 / 100** | *God Files & Split-Brain* | **10 God Components** từ `618` đến `1.505` LOC; **Realtime Chat tê liệt 100% trên Oracle ARM v5.1** vì lắng nghe `postgres_changes` trên Supabase Cloud rỗng đồng thời tắt luôn polling 5s; `MessagesPage` thực hiện `INSERT INTO conversations` ngay trong luồng HTTP `GET`; Unread badge lệch pha vĩnh viễn giữa `localStorage` và cột DB (không bao giờ reset về `0`); **0 tệp `not-found.tsx`**, **0 tệp segment `error.tsx`**; tắt tối ưu thumbnail ảnh khi chạy `MEDIA_STORAGE_PROVIDER=oci_s3`; bỏ sót khóa tuổi `16–17` ở `CreateBundleForm` & `WantedBoardClient`. |
| **Tầng 6: Bảo mật (AppSec), AuthN/AuthZ & PDPL 2025** | **54 / 100** | *Critical Edge & Legal Gaps* | App-level RBAC/Anti-IDOR và AES-256-GCM làm kỹ, nhưng sập ở biên hạ tầng & pháp lý: (1) Mở port `80/443` `0.0.0.0/0` trên NLB + lộ IP gốc `<REDACTED_ORIGIN_NLB_IP>` & OCIDs trong Git + không bật Cloudflare mTLS → kẻ tấn công đi thẳng vào Origin giả mạo `CF-Connecting-IP` hoặc bỏ trống để **tắt toàn bộ IP Rate-Limit** (`clientIp !== 'unknown'`); (2) Next.js kết nối DB bằng quyền **`SUPERUSER`** `campass_app`; (3) Admin `REMOVE_VIOLATION` gọi nhầm `deleteImageKitFiles` làm rò ảnh vi phạm trên OCI S3; (4) Lộ công khai Combo đã `CLOSED`; (5) Vi phạm Luật BVDLCN 2025 trên `/privacy` (ẩn 4 nhà xử lý nước ngoài + STK ngân hàng, trỏ email về miền không sở hữu `support@campass.vn`, xóa tài khoản bỏ sót `notification_channels` Telegram ID). |
| **Tầng 7: Nợ Kỹ thuật & Vệ sinh Mã nguồn (AI Hygiene)** | **67 / 100** | *Strict Types, High Duplication* | Điểm sáng hiếm có: `0` lỗi `tsc --noEmit`, `0` lỗi `eslint`, `0` kiểu `any` hay `@ts-ignore` trên toàn bộ `257` tệp. Tuy nhiên di chứng bồi đắp qua nhiều phiên AI rất rõ: **8 cụm logic viết lặp 2–3 phiên bản** (2 bộ phân tích ảnh Gemini, 2 bộ gửi nhắc hẹn 2h bắn đúp email, 3 hàm chuẩn hóa `search_text`, 2 pipeline xóa media, 2 bộ đếm tin chưa đọc), `85` khối `catch {` không tham số, nhiều cột DB và Server Actions mồ côi. |
| **Tầng 8: Hiệu năng, Testing, Observability & Ops** | **57 / 100** | *Broken CI/DR & Scale Cliff* | Bộ test PGlite viết sâu cho tầng SQL (`32` tệp, `130` tests) nhưng **đang fail thực tế (`129/130`, exit `1`)** vì ngày cứng `2026-12-15` trong `phase-e4-notifications-and-flashdrop.test.ts:439`; `ci.yml` trên PR bỏ sót **toàn bộ 10 tệp `tests/phase*.test.ts` (`59` suites)** và chạy `node-version: '26'`; **0 test component React**; **3 công cụ Backup/DR bất tương thích** (`dr-restore-drill.ts` dùng GPG không mở được file `.dump.enc` OpenSSL AES-CBC của Oracle); `deploy-oracle.yml` SSH thẳng port 22 mâu thuẫn với Terraform khóa port 22 chỉ cho Bastion. |

### 1.2. Kết Quả Thực Thi Kiểm Chứng Tĩnh & Kiểm Thử Thực Tế (Live Audit Gate Telemetry)

Đã chạy trực tiếp trên workspace ở chế độ không biến đổi mã nguồn:
1. **`pnpm run verify:security-ast`** → **`PASS (Exit 0)`**: Quét AST `257` tệp nguồn (`12` tệp `'use server'`), xác nhận 100% hàm export trong tệp `'use server'` đi qua `ActionGateway`, không nhận tham số IDOR (`userId`, `sellerId`, `buyerId`, `db`...), `0` biến env Placebo trong `.env.example`, `0` `any` / `@ts-ignore`.
2. **`pnpm run typecheck` (`tsc --noEmit`)** → **`PASS (Exit 0)`**: Tuân thủ hoàn toàn `strict: true`, `noImplicitAny: true`, `strictNullChecks: true`, `noUncheckedIndexedAccess: true`.
3. **`pnpm run lint` (`eslint src tests scripts`)** → **`PASS (Exit 0)`**: Không có vi phạm cú pháp hoặc import trực tiếp xuyên qua barrel `src/modules/*/index.ts` (dù chính các barrel đang dùng thủ thuật re-export ngược về `src/services/*` và `src/lib/*`).
4. **`pnpm test` (`vitest run`)** → **`FAIL (Exit 1 — 1 failed | 129 passed / 130 tests; 31/32 files passed)`**:
   - Cảnh báo cấu hình Vite 8 / Vitest 5: `vitest.config.ts:1:1` nạp cú pháp ESM dưới chế độ CommonJS (`package.json` thiếu `"type": "module"` hoặc đuôi `.mts`/`.mjs`).
   - Lỗi gãy test thực tế tại `tests/phase-e4-notifications-and-flashdrop.test.ts:439-450`: Hằng số thời gian cứng `const t0 = new Date('2026-12-15T08:00:00.000Z')` nhỏ hơn `listingEmail.createdAt` (sinh theo `new Date()` ngày `2026-12-16`), khiến `evaluateGiveawayEarlyAccess` trong `src/modules/messaging/service.ts:264-279` chặn người mua chưa xác thực `.edu.vn` (`FORBIDDEN`), trả `msgEmail1.ok === false`.

---

### 1.3. Sơ Đồ Kiến Trúc Thực Tế & Các Điểm Đứt Gãy Liên Tầng (Actual System Blueprint)

#### A. Sơ đồ Hạ tầng Triển khai Lai Ghép & Điểm Gãy Split-Brain (Oracle ARM v5.1 vs Supabase Cloud)

```mermaid
flowchart TD
  subgraph Internet["Người dùng & Kẻ tấn công (Internet)"]
    Student["Trình duyệt Mobile / In-App WebView (Zalo, Messenger)"]
    Attacker["Attacker kết nối thẳng IP gốc NLB <REDACTED_ORIGIN_NLB_IP>"]
  end

  subgraph Cloudflare["Cloudflare Edge (doantunanghy.dpdns.org)"]
    CFProxy["Cloudflare WAF / DNS Proxy (campass.* & status.*)"]
    CFMedia["Cloudflare Media CDN (media.* -> OCI Bucket Rewrite, Cache 1 năm)"]
    Turnstile["Cloudflare Turnstile API"]
  end

  subgraph OCI["Oracle Cloud ap-singapore-1 (VM.Standard.A1.Flex 2 OCPU / 12GB RAM)"]
    NLB["OCI Network Load Balancer (80/443 mở 0.0.0.0/0, is_preserve_source=true)"]
    Caddy["campass-caddy (Caddy 2, Origin Cert KHÔNG có mTLS, giữ nguyên CF-Connecting-IP)"]
    Web["campass-web (Next.js 16.5.1 Standalone, Heap 3GB / Limit 4GB)"]
    PG["campass-postgres (postgres:16-alpine, Limit 4GB, User campass_app=SUPERUSER, KHÔNG có pg_cron)"]
    Cron["campass-cron-worker (apk add lúc boot, 1m Outbox HTTP + 02:30 pg_dump OpenSSL AES-CBC)"]
    Kuma["campass-uptime-kuma (Chạy chung trên cùng VM đang cần giám sát)"]
    OCIS3["OCI Object Storage S3 (campass-media & campass-backups)"]
    OCISMTP["OCI Email Delivery SMTP (Port 587, không pooling)"]
  end

  subgraph ExternalCloud["Dịch vụ Đám mây Bên thứ ba"]
    SupaAuth["Supabase Cloud GoTrue Auth"]
    SupaRT["Supabase Cloud Realtime (postgres_changes trên DB rỗng!)"]
    Gemini["Google Gemini 2.0 Flash API (?key= trong URL)"]
    Telegram["Telegram Bot API & Webhook"]
    BrevoResend["Brevo REST / Resend Failover"]
    LegacyIK["ImageKit.io (Cấu hình cũ v4.1 — Admin REMOVE_VIOLATION vẫn gọi nhầm vào đây!)"]
  end

  Student --> CFProxy --> NLB
  Student --> CFMedia --> OCIS3
  Attacker -. "P0 SEC-01: Vượt WAF + Giả mạo CF-Connecting-IP / Tắt IP Rate-Limit" .-> NLB
  NLB --> Caddy --> Web
  Caddy --> Kuma
  Web -->|"TCP nội bộ (prepare:false, max:10, statement_timeout:15s)"| PG
  Cron -->|"GET /api/internal/cron/outbox"| Web
  Cron -->|"pg_dump -Z9 (>15s sẽ bị statement_timeout giết!)"| PG
  Cron -->|"fs.readFileSync (nguy cơ OOM 512MB)"| OCIS3
  Web --> SupaAuth
  Student -. "P0 SPLIT-BRAIN: Lắng nghe WAL trên Supabase rỗng + Tắt Polling 5s" .-> SupaRT
  Web --> OCIS3
  Web --> OCISMTP
  Web --> Turnstile
  Web --> Gemini
  Web --> Telegram
  Web --> BrevoResend
  Web -. "P0 SEC-03: moderateListingAsStaff gọi nhầm khi xóa ảnh vi phạm" .-> LegacyIK
```

#### B. Sơ đồ Luồng Dữ liệu Nội bộ & Sự Chồng Lấn Kiến trúc 3 Tầng (`modules` ↔ `services` ↔ `lib`)

```mermaid
flowchart LR
  subgraph Presentation["Tầng Giao diện & Định tuyến (src/app & src/components)"]
    ProxyTS["src/proxy.ts (Chỉ khớp 7 prefix bảo vệ)"]
    StorefrontRSC["Storefront RSC + 'use cache' (src/app/(storefront)/**)"]
    AccountRSC["Account & Admin RSC (src/app/(account)/**, src/app/admin/**)"]
    GodClients["10 God Client Components (577 -> 1.505 LOC)"]
    APIRoutes["9 Route Handlers (src/app/api/**/route.ts)"]
  end

  subgraph Boundary["Tầng Cổng Bảo mật & Actions"]
    ServerActions["12 Tệp 'use server' (src/actions/*.actions.ts)"]
    ActionGW["Action Gateway (src/lib/security/action-gateway.ts)"]
    RateLimitPG["PostgreSQL Rate Limiter (src/lib/rate-limit.ts — 2 Tx/Action trước cả Zod)"]
  end

  subgraph DomainSpaghetti["Tầng Nghiệp vụ Chồng Lấn Đa Thế Hệ"]
    Modules["16 Domain Modules (src/modules/*)"]
    FakeShims["3 Barrel Vỏ Rỗng (appointments, moderation, categories)"]
    LegacySvc["7 Legacy Services (src/services/*.service.ts)"]
    LibDAL["DAL & Admin Mutations (src/lib/dal/*, src/lib/admin/*)"]
  end

  subgraph DataPersistence["Tầng Lưu trữ & Bất đồng bộ"]
    DrizzleProxy["Drizzle Singleton Proxy (src/db/index.ts: postgres-js | PGlite)"]
    PG25["25 Bảng Nghiệp vụ + Triggers + RLS"]
    OutboxTbl["outbox_events (FOR UPDATE SKIP LOCKED)"]
  end

  ProxyTS --> AccountRSC
  StorefrontRSC --> LibDAL
  StorefrontRSC --> Modules
  StorefrontRSC --> LegacySvc
  AccountRSC --> LibDAL
  AccountRSC --> Modules
  AccountRSC --> LegacySvc
  GodClients --> ServerActions --> ActionGW
  ActionGW --> RateLimitPG --> PG25
  ActionGW --> Modules
  ActionGW --> LegacySvc
  APIRoutes --> Modules
  APIRoutes --> LegacySvc
  Modules --> FakeShims
  FakeShims <-->|"Phụ thuộc vòng 2 chiều"| LegacySvc
  FakeShims --> LibDAL
  Modules --> LegacySvc
  Modules --> DrizzleProxy --> PG25
  LegacySvc --> DrizzleProxy
  LibDAL --> DrizzleProxy
  Modules --> OutboxTbl
  LegacySvc --> OutboxTbl
```

---

## PHẦN 2: CAMPASS FEATURE & MODULE REALITY MAP

### 2.1. Bảng Kiểm Kê Toàn Bộ 26 Phân Hệ & Trạng Thái Thực Tế Trong Code

| # | Phân hệ / Tính năng | Trạng thái thực tế | Tệp mã nguồn chính | Sự thật kỹ thuật & Điểm khuyết trong code |
| :- | :--- | :---: | :--- | :--- |
| 1 | **Xác thực Supabase SSR & Local Demo Kill-Switch** | `[PRODUCTION-READY]` | `src/proxy.ts`, `src/lib/auth/session.ts`, `src/lib/auth/local-session.ts`, `src/lib/env.ts:289-306` | Hoạt động chặt kèm khóa cứng `isLocalDemoAuthEnabled()`. Lưu ý: `proxy.ts` không chạy trên Storefront nên không ghi lại cookie refresh JWT khi token hết hạn lúc lướt trang chủ/tìm kiếm; `<TurnstileWidget />` ở `LoginForm.tsx:305` là placebo (không kiểm chứng ở cả client lẫn server). |
| 2 | **Onboarding & Cổng Tuổi Động (`16–17` vs `18+`)** | `[PARTIAL / FRAGMENTED]` | `src/lib/age-guard.ts`, `src/components/auth/OnboardingForm.tsx`, `src/modules/identity/service.ts:101-235` | Tính tuổi động theo `Asia/Ho_Chi_Minh` chặn `<16` và áp trần `3.000.000đ` / `07:00–19:00` ở backend cho tin lẻ + lịch hẹn. **Nhưng UI bỏ sót kiểm tra `MINOR_16_17`** tại `CreateBundleForm.tsx` và `WantedBoardClient.tsx` (vẫn cho chọn danh mục 18+, ngân sách 50 triệu, điểm hẹn không an toàn). |
| 3 | **Xác thực Sinh viên `.edu.vn` OTP & Tombstone** | `[PRODUCTION-READY]` | `src/modules/identity/service.ts:911-1234`, `src/components/auth/EduVerificationForm.tsx` | Khóa dòng `FOR UPDATE`, giới hạn 5 lần sai, chống farm lại huy hiệu sau xóa tài khoản bằng HMAC-SHA256 `edu_verification_tombstones`. Lỗi phụ: thưởng `+1.5°C` và `+150 CamCoin` chạy **ngoài** transaction chính trong `catch {}` rỗng (`lines 1217-1230`). |
| 4 | **Tự Xóa Tài Khoản Vĩnh Viễn (PDPL 2025 Erasure)** | `[PARTIAL / FRAGMENTED]` | `src/modules/identity/service.ts:584-899`, `src/actions/auth.actions.ts:144-182` | Ẩn danh hóa dòng `users` và xóa `auth.users`, **nhưng bỏ sót không xóa** `notification_channels` (lộ nguyên Telegram `chat_id` & Web Push keys), `wanted_requests`, `price_offers`, `giveaway_claims`, `messages.content` và cắt cụt ở `.limit(100)`. |
| 5 | **Đăng / Sửa / Xóa Tin Lẻ & Kiểm Duyệt Từ Cấm** | `[PRODUCTION-READY]` | `src/modules/catalog/service.ts`, `src/lib/moderation.ts`, `src/components/listings/SellListingForm.tsx` | Đầy đủ CRUD, Word-Boundary Regex chống hàng cấm/cọc lừa đảo, Kernel Trigger PostgreSQL `trg_enforce_listing_moderation_fsm` chống người bán tự mở lại tin bị Staff khóa. Thiếu `idempotencyKey` khi bấm đúp tạo tin. |
| 6 | **Zero-Trust WebP Media Pipeline (`oci_s3` / `imagekit`)** | `[PARTIAL / FRAGMENTED]` | `src/app/api/media/upload/route.ts`, `src/modules/media/webp-riff-sanitizer.ts`, `src/modules/media/service.ts`, `src/components/upload/ImageUploader.tsx` | Backend bóc EXIF/XMP cấp độ RIFF chunk và khóa direct upload (`410 Gone`). **Tuy nhiên trên Production bị gãy P0 từ ảnh thứ 2 trở đi** do `ImageUploader.tsx:137` gửi lại cùng 1 `turnstileToken` đơn dụng; đồng thời thiếu giới hạn kích thước pixel (`16383x16383` decompression bomb) và cho phép gắn trùng 1 `ATTACHED` asset vào nhiều tin. |
| 7 | **AI Gợi Ý Đăng Tin Lẻ Từ 1 Ảnh (`/api/listings/analyze-photo`)** | `[PRODUCTION-READY]` | `src/app/api/listings/analyze-photo/route.ts`, `src/lib/media/analyze-photo.ts` | Gọi Gemini 2.0 Flash với fallback thủ công mượt khi không có `GEMINI_API_KEY`. Thiếu lọc SĐT/URL/STK đầu ra (khác với `snap-to-bundle.ts`) và gửi ảnh gốc chưa bóc EXIF GPS sang Google. |
| 8 | **Combo Chuyển Trọ / Ra Trường (`/bundles/[slug]`)** | `[PARTIAL / FRAGMENTED]` | `src/modules/bundles/service.ts`, `src/lib/dal/cached-storefront.ts:247-371`, `src/components/bundles/CreateBundleForm.tsx`, `BundleDetailInteractive.tsx` | Tự gạch món đã pass và tính tổng giá còn lại, **nhưng có 2 lỗi nặng**: (1) `queryPublicActiveBundles` giới hạn cứng `.limit(120)` món cho tổng 50 combo khiến các combo mới hiển thị **0 món / 0đ**; (2) `getBundleDetailBySlug` không lọc `status = 'ACTIVE'`, làm lộ công khai combo đã đóng/bị khóa. |
| 9 | **AI Snap-to-Bundle & Định Giá Thị Trường SQL (`PERCENTILE_CONT`)** | `[PRODUCTION-READY]` | `src/modules/ai/snap-to-bundle.ts`, `src/modules/catalog/pricing-engine.ts`, `src/actions/bundle.actions.ts:207-280` | Có circuit breaker 3 lỗi / 30s, lọc chống prompt injection trên ảnh và gợi ý dải giá trung vị `p25/p50/p75` từ dữ liệu thật. Điểm nghẽn nhỏ: chạy vòng lặp `Promise.all` tối đa 16 truy vấn `PERCENTILE_CONT` trong 1 action. |
| 10 | **Dynamic OpenGraph Cards & Poster In Dán Bảng Tin 4:5 QR** | `[PRODUCTION-READY]` | `src/app/(storefront)/**/opengraph-image.tsx`, `src/app/api/og/bundle-poster/[slug]/route.tsx`, `src/lib/og/*` | Sinh ảnh PNG tiếng Việt Satori + QR SVG không phụ thuộc dịch vụ ngoài, có chống SSRF khi tải ảnh con. Cần bổ sung rate-limit và lọc `bundle.status === 'ACTIVE'`. |
| 11 | **Tìm Kiếm Tiếng Việt Không Dấu, Từ Lóng HN & Bán Kính GPS** | `[PRODUCTION-READY]` | `src/services/search.service.ts`, `src/modules/search/hanoi-slang-dictionary.ts`, `src/components/search/SearchFilterPanels.tsx` | Tìm kiếm `unaccent + pg_trgm`, từ điển biệt ngữ sinh viên Hà Nội (`bk`, `ktqd`, `ulis`...), phân trang con trỏ ký HMAC qua 5 kiểu sắp xếp, lọc bán kính Haversine. Endpoint phụ `/api/search/quick` thiếu rate-limit & cache. |
| 12 | **Trả Giá Văn Minh 1 Chạm (`-5% / -10% / -15%`)** | `[PARTIAL / FRAGMENTED]` *(Luồng Seller: `[BROKEN / DEAD]`)* | `src/modules/catalog/offers.ts`, `src/actions/listing.actions.ts:188-238`, `src/components/listing/ItemActionColumn.tsx:214-253` | Chỉ nhánh `AUTO_ACCEPTED` dùng tạm được trên state cục bộ (F5 trang là mất giá chốt, và `createAppointmentInDatabase` không hề kiểm tra bảng `price_offers`). **Nhánh `PENDING` chết hoàn toàn**: `respondPriceOfferAction` có **0 UI caller**, người bán nhận thông báo Telegram/Email báo vào duyệt giá nhưng **không có bất kỳ màn hình hay nút bấm nào để xem/chấp nhận/từ chối**. |
| 13 | **Giữ Suất Đồ Tặng `0đ` Flash-Drop Nguyên Tử 15 Phút** | `[PARTIAL / FRAGMENTED]` | `src/modules/catalog/giveaway-flash.ts`, `src/services/appointment.service.ts:177-197,290-318` | Chống tranh chấp 20 người bấm cùng lúc bằng Partial Unique Index `idx_giveaway_claims_one_active_hold` + cổng `.edu.vn` 15 phút đầu + Manner Temp `>= 34.0°C`. **Lỗi kẹt trạng thái:** khi giữ chỗ đã chuyển sang lịch hẹn `PENDING_ACCEPT` mà bị hủy sớm hoặc quá 24h không phản hồi, món đồ bị kẹt vĩnh viễn ở `RESERVED`. |
| 14 | **Đổi Giáo Trình & Săn Sách Đầu Kỳ (`/book-swap` & Textbook Hunter)** | `[PARTIAL / FRAGMENTED]` *(Kèm phần `[MOCKED / STUBBED]`)* | `src/modules/books/swap-matcher.ts`, `src/lib/wishlist/semester-book-hunter.ts`, `src/components/books/BookSwapClient.tsx` | Truy vấn ghép chéo mã học phần chỉ là gợi ý đọc (không có giao dịch swap 2 món nguyên tử). Nghiêm trọng hơn, `BookSwapClient.tsx:100,427-449` trộn cứng **12 nhân vật hư cấu `CURATED_FEATURED_BOOK_SENIORS`** gắn nhãn xác thực `.edu.vn` và nhiệt độ uy tín giả cạnh người dùng thật. |
| 15 | **Bảng Cần Mua / Săn Đồ Gấp (`/wanted` & 1-Tap Pitch)** | `[PRODUCTION-READY]` | `src/modules/wanted/service.ts`, `src/actions/wanted.actions.ts`, `src/components/wanted/WantedBoardClient.tsx` | CRUD + chào món có sẵn 1 chạm + thông báo Outbox hoạt động thật. Lỗi UI: đổi bộ lọc trường/quận trên `WantedBoardClient.tsx:111-131` làm mất từ khóa `?q=`; 2 trạng thái enum `'ACCEPTED' \| 'DECLINED'` của `wanted_pitches` là dead states. |
| 16 | **Wishlist Thông Báo Tự Động & Lưu Tin Yêu Thích (`Favorites`)** | `[PARTIAL / FRAGMENTED]` | `src/services/wishlist.service.ts`, `src/modules/wishlist/service.ts`, `src/components/shared/SavedItemsContext.tsx` | Lưu tin & gom nhóm theo người bán hoạt động, nhưng: (1) `notifyMatchingWishlistsForNewListing` (`src/services/wishlist.service.ts:54-70`) chỉ `SELECT ... LIMIT 50` không `ORDER BY` rồi lọc trong RAM → **bỏ đói vĩnh viễn mọi wishlist từ dòng 51 trở đi**; (2) Deep-link từ trang chủ sang `/dashboard/wishlist?district=...` không nhận query param; (3) `SavedItemsContext` bị race condition khi hydrate auth chậm. |
| 17 | **Nhắn Tin Trực Tuyến (`RealtimeChatRoom`)** | `[BROKEN / DEAD]` *(trên Oracle v5.1 Realtime)* / `[PARTIAL]` *(trên Supabase DB)* | `src/app/(account)/messages/page.tsx`, `src/components/chat/RealtimeChatRoom.tsx`, `src/modules/messaging/service.ts` | **Trên kiến trúc thương mại Oracle ARM v5.1:** `supabaseRealtimeEnabled = true` kết nối WebSocket vào DB rỗng trên Supabase Cloud trong khi tin nhắn ghi vào Docker Postgres cục bộ, đồng thời **tắt luôn timer polling 5 giây** → tin nhắn đến không bao giờ tự hiển thị. Ngoài ra `GET /messages?listingId=...` ghi DB sai chuẩn HTTP và bộ đếm tin chưa đọc trong DB không bao giờ reset về `0`. |
| 18 | **Đặt Lịch Hẹn Xem Đồ & Gợi Ý Điểm Hẹn Trung Điểm Metro** | `[BROKEN / DEAD]` *(trên Prod có bật Turnstile)* | `src/components/appointments/MeetupProposalSheet.tsx`, `src/actions/appointment.actions.ts:61-120`, `src/services/appointment.service.ts`, `metro-midpoint.service.ts` | Thuật toán Haversine Metro 2A/3 và state machine 8 trạng thái viết rất kỹ, **nhưng `MeetupProposalSheet.tsx` không gắn `<TurnstileWidget />` và không truyền `turnstileToken`**, dẫn đến `createMeetupAppointmentAction` (`requireTurnstile: true`) chặn **`403 FORBIDDEN` trên 100% lượt đặt hẹn chính khi bật `TURNSTILE_SECRET_KEY`**. |
| 19 | **Xác Nhận Bàn Giao (QR Handshake 60s vs PIN 6 Số vs 1-Tap) & Mở Khóa SĐT** | `[PARTIAL / FRAGMENTED]` | `src/modules/appointments/qr-handshake.ts`, `src/services/appointment.service.ts:716-1230`, `src/components/appointments/AppointmentActionPanel.tsx`, `HandshakeQrPanel.tsx`, `RevealPhonePanel.tsx` | Click-to-Reveal Phone có mã hóa AES-256-GCM, rate-limit và nhật ký kiểm toán. Tuy nhiên màn hình chốt hẹn hiển thị **2 mã 6 số khác nhau cùng lúc** (mã HMAC 60s của QR và mã PIN tĩnh) dùng chung bộ đếm khóa cứng 5 lần `pinFailedAttempts`; PIN tĩnh lộ cho Buyer ngay khi vừa duyệt hẹn (trước cửa sổ `T-2h`); và **thiếu hoàn toàn nút bấm UI cho hành động `FLAG_NO_SHOW`**. |
| 20 | **Thanh Toán Chuyển Khoản P2P VietQR Napas 247 (`T - 2h`)** | `[PRODUCTION-READY]` | `src/modules/payments/vietqr-emvco.ts`, `src/modules/payments/service.ts`, `src/components/appointments/MeetupVietQrPanel.tsx`, `PayoutBankCard.tsx` | Mã hóa STK bằng AES-256-GCM, che số tài khoản trên DTO, tự dựng chuỗi EMVCo + CRC-16 chuẩn xác và khóa cứng chỉ mở cho Buyer trong vòng 2 giờ trước giờ hẹn. Khuyết điểm duy nhất nằm ở pháp lý: chưa khai báo thu thập STK trong `/privacy` & `/terms`. |
| 21 | **Nhiệt Độ Uy Tín `36.5°C` (Manner Temp) & Đánh Giá Mù Đôi 7 Ngày** | `[PRODUCTION-READY]` | `src/modules/trust/manner-temp.ts`, `src/modules/trust/service.ts`, `src/components/reviews/AppointmentReviewBox.tsx` | Chống bơm điểm vòng tròn bằng đồ thị BFS 3-hop, trần `+2.0°C/tuần`, giữ bí mật đánh giá 2 chiều cho tới khi cả 2 bên cùng gửi hoặc hết 7 ngày qua Outbox. Riêng sự kiện phạt `LATE_CANCEL` (`-0.8°C`) là dead code chưa gắn vào luồng hủy. |
| 22 | **Sổ Cái Điểm Uy Tín `CamCoin`, Đẩy Tin 24h & Đặt Cọc Hẹn** | `[PARTIAL / FRAGMENTED]` | `src/services/camcoin.service.ts`, `src/actions/camcoin.actions.ts`, `src/app/(account)/dashboard/camcoin/page.tsx` | Trái với `ADR-0003` nói đã đóng băng toàn bộ CamCoin, **Sổ cái & Đẩy tin 24h (`-20 CC`) đang mở và chạy thật trên UI** (`/dashboard/listings` & `/dashboard/camcoin`), chỉ có **Đặt cọc 15 CC khi hẹn** bị hardcode `false` trên UI (nhưng vẫn mở ở Action và hoàn trả nhầm cọc cho người bùng hẹn khi `FLAG_NO_SHOW`). |
| 23 | **Transactional Outbox & Định Tuyến Thông Báo Telegram / Email** | `[PRODUCTION-READY]` | `src/modules/outbox/service.ts`, `dispatcher.ts`, `src/modules/notifications/router.ts`, `telegram.ts`, `src/lib/email/index.ts` | Outbox dùng `FOR UPDATE SKIP LOCKED`, hồi phục lease treo 5 phút, ưu tiên Telegram 1-Tap rồi mới fallback Email có tiết lưu 2h cho tin chat. Điểm thiếu nhất quán: `APPOINTMENT_NOTIFY` và `WISHLIST_MATCH` gọi thẳng `emailSender` bỏ qua Telegram; hủy hẹn sớm không bắn `APPOINTMENT_NOTIFY`. |
| 24 | **Back-Office Quản Trị & Kiểm Duyệt 3 Lớp RBAC (`/admin`)** | `[PARTIAL / FRAGMENTED]` | `src/app/admin/**`, `src/lib/dal/admin.ts`, `src/lib/admin/admin-mutations.ts`, `src/lib/admin/audit.ts` | Phân tách `USER` / `MODERATOR` / `ADMIN`, chống tự khóa mình và bảo vệ Admin cuối cùng (`isLastActiveAdminInTx`), nhật ký `admin_audit_logs` bất biến. **Lỗi P0:** `REMOVE_VIOLATION` gọi `deleteImageKitFiles` ngoài transaction làm rò ảnh vi phạm trên OCI S3 và có thể văng lỗi làm mất ghi `admin_audit_logs`; `getAdminModerationQueue` truy vấn không giới hạn `.limit()`. |
| 25 | **Thống Kê Lượt Xem Tin Đăng (`listings.views_count`)** | `[BROKEN / DEAD]` | `src/db/schema.ts:234`, `src/lib/dal/cached-storefront.ts:574` | Cột `views_count` tồn tại trong DB và được đọc vào 4 DTO nhưng **không có bất kỳ dòng code nào tăng `views_count`** trong toàn dự án (luôn bằng `0`). |
| 26 | **Vận Hành Định Kỳ, Sao Lưu Mã Hóa, Phục Hồi Thảm Họa (DR) & CI/CD** | `[BROKEN / DEAD]` *(nhiều mắt xích gãy)* | `deploy/oracle/**`, `infra/oci-terraform/**`, `.github/workflows/**`, `scripts/backup-*.ts`, `scripts/dr-restore-drill.ts` | `pg_cron` không chạy trên `postgres:16-alpine`; `pg_dump -Z9` đụng trần `statement_timeout = 15s`; `oci-s3-upload.mjs` nạp toàn bộ file dump vào RAM `512MB` và `exit 0` giả khi thiếu cấu hình bucket; 3 kịch bản backup/restore lệch chuẩn mã hóa không đọc được nhau; `deploy-oracle.yml` kẹt SSH port 22. |

---

### 2.2. Giải Phẫu 5 Luồng Nghiệp Vụ Sống Còn (Critical User Journeys — End-to-End Trace)

#### CUJ-1: Người bán chụp ảnh & đăng tin mới (`/sell` → `POST /api/media/upload` → `createListingAction`)
1. **Trình duyệt (`SellListingForm.tsx` + `ImageUploader.tsx:79-174`):** Nén từng ảnh sang WebP `<= 250KB`, xóa EXIF bằng Canvas (`src/lib/media/client-compress.ts`), tùy chọn gửi ảnh đầu tiên tới `POST /api/listings/analyze-photo` để Gemini điền nháp tiêu đề/danh mục.
2. **Tải ảnh lên vùng đệm (`POST /api/media/upload` tại `src/app/api/media/upload/route.ts:68-311`):** Kiểm tra `requireUser()` tươi từ DB → giới hạn stream `<= 544KB` → kiểm chứng Cloudflare Turnstile → `consumeRateLimit` (`15 ảnh/giờ/user`, `120/giờ/IP`) → `sanitizeWebpRiffBuffer` cắt chunk `EXIF`/`XMP ` → đẩy file lên OCI S3 (`PUT` ký SigV4) hoặc ImageKit → `INSERT INTO media_assets (status = 'STAGED')`.
   - **Điểm gãy thực tế:** Khi người bán chọn `2–5` ảnh cùng lúc, ảnh #1 tiêu thụ xong `turnstileToken`; vòng lặp `for (const rawFile of batch)` ở `ImageUploader.tsx:95,137` gửi lại đúng token đã tiêu thụ đó cho ảnh #2 → Cloudflare trả thất bại → người bán bị chặn `403 FORBIDDEN` từ ảnh thứ 2.
3. **Chốt đăng tin (`createListingAction` tại `src/actions/listing.actions.ts:52-97` → `createListingForUser` tại `src/modules/catalog/service.ts:276-514`):** Qua `executeAuthenticatedAction` → kiểm tra `ageTier` (`MINOR_16_17` bị chặn danh mục `18+` và giá `> 3.000.000đ`) → chạy `moderateListingContent` (`ALLOW` → `'ACTIVE'`, `FLAG_FOR_REVIEW` → `'PENDING_REVIEW'`, `BLOCK` → từ chối) → mở `db.transaction()`: chuyển `media_assets` từ `'STAGED'` sang `'ATTACHED'`, `INSERT INTO listings`, và đẩy sự kiện `LISTING_PUBLISHED_MATCH_WISHLIST` vào `outbox_events` → gọi `updateStorefrontCacheTags` làm tươi cache Next.js 16.

#### CUJ-2: Người mua tìm kiếm, mở phòng chat & thương lượng (`/search` → `/items/[slug]` → `/messages`)
1. **Tìm kiếm (`src/app/(storefront)/search/page.tsx` → `searchListings` tại `src/services/search.service.ts:488-785`):** Mở rộng từ lóng Hà Nội (`expandHanoiSearchQuery`), lọc theo quận / bán kính Haversine / mã môn / giá / `.edu.vn`, phân trang keyset cursor ký HMAC.
2. **Mở hội thoại từ trang chi tiết (`ItemActionColumn.tsx:438` → `GET /messages?listingId=...` tại `src/app/(account)/messages/page.tsx:94-105`):**
   - **Điểm lệch chuẩn kiến trúc:** Ngay khi Next.js prefetch hoặc render `GET /messages?listingId=...`, RSC gọi thẳng `getOrCreateConversationForBuyer` để `INSERT INTO conversations` trên một request đọc `GET`.
3. **Gửi & nhận tin nhắn (`RealtimeChatRoom.tsx:339-415` → `sendChatMessageAction` → `sendChatMessageForUser` tại `src/modules/messaging/service.ts:196-365`):** Kiểm tra cổng ưu tiên 15 phút đầu cho `.edu.vn` nếu là đồ `0đ` → quét chống rò mã PIN 6 số trong nội dung chat → mở `db.transaction()` ghi `messages`, cộng `conversations.unread_count_*` và ghi `NEW_CHAT_MESSAGE_NOTIFY` vào `outbox_events`.
   - **Điểm gãy kép trên Production v5.1:** Người nhận đang mở tab chat trên Oracle ARM sẽ **không nhận được tin mới qua WebSocket** (vì `RealtimeChatRoom.tsx:251-260` lắng nghe Supabase Cloud DB rỗng và dòng `315` tắt luôn polling 5s), còn khi đọc tin xong chỉ lưu vào `localStorage` nên sang thiết bị khác vẫn báo chấm đỏ chưa đọc vĩnh viễn.

#### CUJ-3: Đặt lịch hẹn, duyệt giữ chỗ, mở khóa SĐT & VietQR P2P (`MeetupProposalSheet` → `/appointments/[id]`)
1. **Người mua gửi lời mời hẹn (`MeetupProposalSheet.tsx:115-141` → `createMeetupAppointmentAction`):**
   - **Điểm gãy chặn đứng P0:** `createMeetupAppointmentAction` (`src/actions/appointment.actions.ts:80`) bật `requireTurnstile: true`, nhưng `MeetupProposalSheet.tsx` không có `<TurnstileWidget />` → **100% thất bại `403 FORBIDDEN` khi Production có `TURNSTILE_SECRET_KEY`**.
2. **Người bán chấp nhận giữ chỗ (`transitionAppointmentAction('ACCEPT_RESERVE')` → `src/services/appointment.service.ts:509-656`):** Khóa `meetup_appointments` `FOR UPDATE` + `listings` `FOR UPDATE` → sinh mã PIN 6 số mã hóa AES-256-GCM → chuyển lịch hẹn sang `'CONFIRMED_RESERVED'` (được bảo vệ chống đua bằng Partial Unique Index `uniq_active_reserved_listing`) → chuyển `listings.status = 'RESERVED'` → ghi `APPOINTMENT_REMINDER_2H` và `APPOINTMENT_NOTIFY` vào `outbox_events`.
3. **Mở khóa SĐT & VietQR trước giờ hẹn 2 tiếng (`RevealPhonePanel.tsx` & `MeetupVietQrPanel.tsx`):**
   - SĐT đối phương chỉ giải mã trên Server khi bấm nút (`revealAppointmentPhoneAction`), có rate-limit `15 lần/giờ` và lưu vết `clientIpHash` vào `phone_reveal_audit_log`.
   - Mã chuyển khoản VietQR EMVCo (`getBuyerMeetupVietQrForViewer` tại `src/modules/payments/service.ts:272-439`) khóa cứng chỉ trả SVG cho đúng `buyerId` khi `status === 'CONFIRMED_RESERVED'` và `now >= meetupScheduledAt - 2h`.

#### CUJ-4: Bàn giao tại điểm hẹn, cộng nhiệt độ uy tín `36.5°C`, thưởng `CamCoin` & đánh giá mù đôi
1. **Chốt hoàn tất (`AppointmentActionPanel.tsx` / `HandshakeQrPanel.tsx`):** Chỉ mở từ `meetupScheduledAt - 2h` trở đi. Hỗ trợ quét QR HMAC xoay vòng 60s (`completeAppointmentWithHandshakeAction`), nhập PIN tĩnh 6 số, hoặc xác nhận chéo 2 bên (với món `<= 150.000đ` và cả 2 bên `>= 18` tuổi).
   - **Điểm xung đột UX:** Giao diện hiển thị đồng thời 2 mã 6 số khác nhau dùng chung trần khóa 5 lần sai `pinFailedAttempts`.
2. **Thanh quyết toán nguyên tử trong 1 Transaction (`appointment.service.ts:851-898` / `qr-handshake.ts:482-535`):** Cập nhật `meetup_appointments.status = 'COMPLETED_PASSED'`, `listings.status = 'PASSED'`, cộng `completedPassesCount + 1` & `trustScore + 5`, gọi `applyDealCompletedMannerTempInTx` (kiểm tra BFS 3-hop chống Sybil Ring trước khi cộng nhiệt độ) và `settleCompletedAppointmentCamCoinInTx` (hoàn cọc nếu có + ghi sổ cái bất biến `+15` / `+30` CamCoin giới hạn 1 cặp/7 ngày).
3. **Đánh giá 2 chiều mù đôi (`submitReviewAction` → `src/modules/trust/service.ts:41-171`):** Đánh giá đầu tiên lưu với `published_at = NULL` và hẹn sự kiện Outbox `REVIEW_BLIND_WINDOW_PUBLISH` sau 7 ngày; ngay khi phía bên kia cũng gửi đánh giá, cả 2 bản ghi được xuất bản đồng thời trong cùng transaction.

#### CUJ-5: Vòng đời Xử lý Ngầm (Outbox Worker, Thu Hồi Ảnh Rác, Hết Hạn Hẹn & Sao Lưu Đêm)
1. **Outbox & Media GC mỗi 1 phút (`campass-cron-worker` → `GET /api/internal/cron/outbox`):** Quét tối đa 50 `media_assets` ở trạng thái `'PENDING_DELETE'` hoặc `'STAGED' > 24h` đẩy vào `outbox_events`, sau đó `claimPendingOutboxBatch` dùng `FOR UPDATE SKIP LOCKED` lấy 50 sự kiện `'PENDING'` để gửi Telegram/Email, xóa file S3/ImageKit, nhả giữ chỗ 0đ quá 15 phút và mở đánh giá mù sau 7 ngày.
2. **Hủy hẹn treo & dọn rác bảng (`campass_expire_stale_appointments` & `campass_nightly_cleanup`):**
   - **Điểm đứt gãy vận hành P0:** Trên Oracle ARM (`postgres:16-alpine`), không có `pg_cron` và `campass-cron-worker` cũng không gọi 2 hàm SQL này → **không bao giờ tự động chạy** trừ khi Admin vào `/admin` bấm tay nút bảo trì!
3. **Sao lưu đêm 02:30 (`cron-outbox-and-backup.sh backup`):** Chạy `pg_dump -Fc -Z9` → mã hóa OpenSSL `aes-256-cbc` → tải lên OCI S3 bằng `oci-s3-upload.mjs` (đang mang rủi ro đụng `statement_timeout = 15s`, OOM `512MB`, và lệch chuẩn GPG với `dr-restore-drill.ts`).

---

## PHẦN 3: DEEP-DIVE TECHNICAL FINDINGS (GIẢI PHẪU CHUYÊN SÂU 8 TẦNG)

---

### TẦNG 1: Bản Đồ Kiến Trúc Vĩ Mô & Đồ Thị Phụ Thuộc (System Topology & Tech Stack)

#### 1.1. Mô hình Kiến trúc Thực tế & Ngăn xếp Công nghệ Đang Chạy
- **Mô hình kiến trúc:** **Hybrid Modular Monolith** xây dựng trên **Next.js `16.5.1` App Router** (`React 19.3.1`, `TypeScript 5.9.3`), kết hợp **Partial Prerendering / Cache Components** (`cacheComponents: true`, `partialPrefetching: true`, `cacheMaxMemorySize: 128 MB` tại `next.config.ts:65-67`), **Server Actions** (`12` tệp `'use server'`) làm lớp RPC ghi dữ liệu, **Route Handlers** (`9` endpoints tại `src/app/api/**`) cho binary upload / AI vision / OpenGraph PNG / webhook / cron, và **Transactional Outbox** trên PostgreSQL thay cho message broker ngoài.
- **Tech Stack thực tế đang vận hành:**
  - **Runtime & Build:** Node.js `22` trên Docker ARM64 (`Dockerfile:5`, `deploy-oracle.yml:41`) — nhưng `ci.yml:50` lại cấu hình lệch sang `node-version: '26'`; trình đóng gói bị ép về Webpack (`"build": "next build --webpack"` tại `package.json:8`) thay vì Turbopack mặc định của Next.js 16.
  - **ORM & Database Drivers:** `drizzle-orm@^0.45.4` chạy chế độ **Dual-Driver** trong `src/db/index.ts:240-258`: dùng `postgres@^3.4.8` (`prepare: false, max: 10, idle_timeout: 20`) cho PostgreSQL 16 thật, và `@electric-sql/pglite@^0.6.3` (kèm extension WASM `pg_trgm` + `unaccent`) cho dev cục bộ và Vitest.
  - **Auth & Realtime:** `@supabase/ssr@^0.9.0` + `@supabase/supabase-js@^2.99.0` kết hợp phiên ký HMAC cục bộ `campass_local_session` (`src/lib/auth/local-session.ts`).
  - **UI & Styling:** Tailwind CSS `v4.3.5` (`@tailwindcss/postcss`), các primitive `@radix-ui/*`, `vaul` (bottom drawer), `embla-carousel-react`, `motion@^15.0.2`, `sonner` (toast), `lucide-react`, `nuqs` (URL query state), `@tanstack/react-virtual` (ảo hóa phòng chat).
  - **Hạ tầng Tích hợp Ngoài (Multi-Adapter):** Lưu trữ ảnh qua **OCI Object Storage S3** (ký tay AWS SigV4 thuần Node `crypto` tại `src/lib/oci/s3-sigv4.ts`) hoặc **ImageKit**; gửi email qua **OCI SMTP** (`nodemailer@^10.6.7`), **Brevo REST**, hoặc **Resend REST** (`src/lib/email/index.ts`); AI thị giác qua **Google Gemini 2.0 Flash REST** (không dùng SDK nặng); cảnh báo qua **Telegram Bot API**; chống bot qua **Cloudflare Turnstile**; giám sát qua **`@sentry/nextjs@^11.27.0`**, **`@vercel/functions`** và **`@vercel/analytics`**.

#### 1.2. Đánh Giá Ranh Giới Thư Mục: "Vỏ Bọc Modular Monolith" Trên Nền Spaghetti Đa Thế Hệ
Dự án thiết lập `eslint-plugin-boundaries` rất bài bản trong `eslint.config.mjs:31-124`, buộc mọi truy cập từ `actions`, `app`, `services`, `components` vào `src/modules/<domain>` phải đi qua barrel công khai `src/modules/<domain>/index.ts`. **Tuy nhiên, kiểm toán thực tế bên trong từng module cho thấy ranh giới Domain / Application / Infrastructure / Presentation vẫn bị trộn lẫn và lách luật nghiêm trọng:**
1. **3 "Barrel Vỏ Rỗng" (Fake Domain Modules) lách luật ESLint:**
   - `src/modules/appointments/service.ts:1-5`: Chỉ vỏn vẹn 5 dòng, không chứa logic miền mà `export * from '@/services/appointment.service'` (tệp God service cũ dài `1.374` dòng ở `src/services/`).
   - `src/modules/moderation/service.ts:1-3`: Chỉ 3 dòng `export * from '@/lib/admin/admin-mutations'` (`1.039` dòng ở `src/lib/admin/`).
   - `src/modules/catalog/categories.ts:1-17`: Chỉ re-export hằng số từ `src/lib/constants/categories.ts`.
2. **Hiện tượng Phụ thuộc Ngược & Phụ thuộc Vòng (Circular & Reverse Dependencies):**
   - **Vòng lặp phụ thuộc trực tiếp (`Circular Dependency`):** `src/modules/appointments/index.ts` → `src/modules/appointments/service.ts:5` (`export * from '@/services/appointment.service'`) ↔ `src/services/appointment.service.ts:34-40` (`import { buildBuyerHandshakeQrForViewer, toAppointmentActorDTO, toAppointmentDetailActorDTO } from '@/modules/appointments'`).
   - **8 module miền mới (`src/modules/*`) phụ thuộc ngược về tầng `src/services/*` cũ** (vốn không bị `eslint.config.mjs:70` cấm vì `default: 'allow'` chỉ cấm chiều gọi vào `module-internal`): `qr-handshake.ts:19` → `camcoin.service`; `bundles/service.ts:36` & `trust/service.ts:17` → `search.service`; `identity/service.ts:53,685,1224` → `imagekit.service` & `camcoin.service`; `catalog/service.ts:586` → `camcoin.service`; `media/storage.ts:10` → `imagekit.service`; `outbox/dispatcher.ts:41-45` → `imagekit.service` & `wishlist.service`.
   - **Tầng Presentation (`src/app/**`) chọc thẳng xuống Database qua mặt cả `modules` lẫn `dal`:** Ví dụ `src/app/(account)/messages/page.tsx:111-237`, `appointments/page.tsx:42-95`, `dashboard/listings/page.tsx:22-45`, `dashboard/page.tsx:45-130` viết trực tiếp hàng trăm dòng truy vấn Drizzle `db.select()...innerJoin()` ngay trong tệp `page.tsx`.

#### 1.3. Kiểm Toán Phụ Thuộc `package.json`: Thư Viện Thừa, Đặt Sai Nhóm & Vendor Lock-in Ngầm
Quét toàn bộ câu lệnh `import` / `require` trên `src/`, `tests/`, `scripts/` và `deploy/` phát hiện:
1. **5 Thư viện Runtime trong `dependencies` hoàn toàn không được sử dụng (Dead Dependencies):**
   - `cmdk` (`^1.1.1`, `package.json:46`): `0` lượt import trên toàn repo (các ô gợi ý mã môn và cụm trường tự viết tay trong `CourseCodeCombobox.tsx` & `StorefrontHeaderInteractive.tsx`).
   - `@radix-ui/react-label` (`^2.1.8`, `package.json:31`): `0` lượt import.
   - `@radix-ui/react-select` (`^2.2.6`, `package.json:32`): `0` lượt import (toàn bộ biểu mẫu dùng thẻ `<select>` HTML thuần).
   - `@radix-ui/react-switch` (`^1.2.6`, `package.json:35`): `0` lượt import (`AdminUsersTable.tsx` tự viết `<button role="switch">`).
   - `@radix-ui/react-separator` (`^1.2.3`, `package.json:33`): Chỉ được import duy nhất bởi `src/components/ui/separator.tsx`, mà bản thân `separator.tsx` có **`0` lượt import** trên toàn dự án.
2. **Thư viện Dev/Test nặng nằm nhầm trong Production `dependencies`:**
   - `@electric-sql/pglite` (`^0.6.3`, `package.json:27`): Chỉ phục vụ chạy dev cục bộ không cần cài Postgres và chạy Vitest, nhưng đặt trong `dependencies` khiến image production standalone phải gánh gói WASM Postgres và buộc `next.config.ts:71` phải khai báo `serverExternalPackages: ['@electric-sql/pglite']`.
3. **Thư viện gắn chặt Vercel còn sót lại trên kiến trúc tự host Oracle Docker:**
   - `@vercel/functions` (`metric()` được gọi `17` nơi trong `src/app/api/**` và `src/modules/**`) và `@vercel/analytics` (`<Analytics />` gắn cứng ở `src/app/layout.tsx:4,49`): Khi tự host trên container Node.js của Oracle ARM, toàn bộ `metric(...)` trở thành no-op vô tác dụng (không xuất ra Prometheus/OpenTelemetry hay stdout), còn `<Analytics />` bắn request `/_vercel/insights/script.js` trả `404` trên mọi lượt tải trang của người dùng!
4. **Thiếu khai báo tường minh `sharp` cho môi trường Standalone Alpine ARM64:**
   - `Dockerfile` dùng `node:22-alpine` (`musl libc` ARM64) nhưng `sharp` không được khai báo trực tiếp trong `package.json` `dependencies` mà chỉ ăn theo transitive lockfile, gây rủi ro thiếu native binary nếu gọi `/_next/image`.

---

### TẦNG 2: Giải Phẫu Nghiệp Vụ Cốt Lõi Của Campass (Domain Logic & Feature Inventory)

Bên cạnh Ma trận 26 phân hệ ở Phần 2.1, việc đi sâu vào mã nguồn miền phơi bày **7 đứt gãy logic nghiệp vụ đặc trưng của quá trình AI viết nối tiếp qua nhiều phiên**:

1. **Xung đột 2 Cơ chế Chốt Bàn Giao 6 Số Dùng Chung Bộ Đếm Khóa Vĩnh Viễn (`qr-handshake.ts` vs `appointment.service.ts`):**
   - Thế hệ MVP/v4.1 xây dựng cơ chế **Mã PIN tĩnh 6 số** mã hóa AES-256-GCM lưu trong `meetup_appointments.handover_pin_encrypted` (`src/services/appointment.service.ts:583-595, 734-792`).
   - Thế hệ Phase E2 xây dựng thêm **QR Handshake xoay vòng 60 giây** kèm mã dự phòng 6 số băm HMAC động `fallbackCode6` (`src/modules/appointments/qr-handshake.ts:118-165, 370-561`).
   - Trên trang `/appointments/[id]`, `AppointmentActionPanel.tsx:120-301` gắn **cả hai bảng điều khiển lên cùng một màn hình**: Buyer thấy 2 mã 6 số hoàn toàn khác nhau, Seller thấy 2 ô nhập mã 6 số khác nhau. Nguy hiểm nhất: **cả hai hàm kiểm chứng** (`qr-handshake.ts:436-460` và `appointment.service.ts:755-785`) đều cộng dồn lỗi sai vào **cùng một cột `meetup_appointments.pin_failed_attempts` (khóa cứng vĩnh viễn ở lần sai thứ 5)**! Người bán chỉ cần gõ nhầm mã PIN tĩnh vào ô mã động 60s vài lần là toàn bộ lịch hẹn bị khóa bàn giao vĩnh viễn không có cơ chế mở khóa.
   - Ngoài ra, trong khi QR Handshake khóa chặt chỉ hiển thị trong vòng `2 giờ` trước giờ hẹn (`qr-handshake.ts:294-299`), hàm `getAppointmentDetailForParticipant` (`src/services/appointment.service.ts:1280-1292`) lại **giải mã và trả thẳng PIN tĩnh `buyerHandoverPinToReadInPerson` xuống Client ngay giây phút Seller vừa bấm `ACCEPT_RESERVE`** (dù lịch hẹn còn cách nhiều ngày), phá vỡ nguyên tắc chỉ mở mã tại điểm gặp mặt.

2. **Ngõ Cụt Nghiệp Vụ Ở Tính Năng Trả Giá Văn Minh 1 Chạm (`src/modules/catalog/offers.ts`):**
   - Người mua bấm trả giá `-5% / -10% / -15%` trên `ItemActionColumn.tsx:214-253` → gọi `submitPriceOfferAction` (`src/actions/listing.actions.ts:195`).
   - Nếu giá trả thấp hơn `autoAcceptFloorPriceVnd` (hoặc người bán không cài giá sàn tự duyệt), bản ghi `price_offers` lưu trạng thái `'PENDING'` và Outbox bắn thông báo Telegram/Email tới người bán (`src/modules/outbox/dispatcher.ts:516`) mời người bán vào duyệt giá.
   - **Sự thật trong code:** Server Action `respondPriceOfferAction` (`src/actions/listing.actions.ts:234`) và hàm miền `respondPriceOfferForSeller` (`src/modules/catalog/offers.ts:267`) **có đúng `0` lượt import trên toàn bộ `src/app/**` và `src/components/**`**! Không có trang quản lý trả giá, không có thẻ hiển thị lời trả giá trong phòng chat (`messages.messageType = 'PRICE_OFFER'` ở `schema.ts:68` bị bỏ hoang), và khi người bán gọi hàm duyệt (nếu gọi qua API), hệ thống cũng không gửi thông báo nào quay lại cho người mua, đồng thời không kiểm tra xem tin đăng đã bị xóa hay pass xong chưa (`offers.ts:285-321`). Ngay cả với nhánh `AUTO_ACCEPTED`, mức giá được duyệt chỉ nằm trên biến `useState` tạm của `ItemActionColumn.tsx:101` — F5 trình duyệt là mất, còn `createAppointmentInDatabase` (`src/services/appointment.service.ts:260-261`) tin tưởng bất kỳ con số `agreedReferencePriceVnd` nào Client gửi lên mà không đối chiếu bảng `price_offers`.

3. **Lỗi "Zombie `RESERVED`" Khóa Chết Đồ Tặng `0đ` Sau Flash-Drop (`giveaway-flash.ts` + `appointment.service.ts`):**
   - Với tin bán thông thường, khi lịch hẹn ở `PENDING_ACCEPT`, `listings.status` vẫn là `'ACTIVE'`; chỉ khi Seller bấm `ACCEPT_RESERVE` thì tin mới chuyển sang `'RESERVED'`. Do đó nhánh `CANCEL_EARLY` khi `appt.status === 'PENDING_ACCEPT'` (`src/services/appointment.service.ts:660-672`) và nhánh hết hạn 24h `PENDING_ACCEPT -> EXPIRED_NO_RESPONSE` (`0007_phase0_security_and_rls_hardening.sql:113-121`) đều **không cập nhật lại `listings.status`**.
   - Thế nhưng ở Phase E4, khi sinh viên bấm giữ suất `0đ` Flash-Drop (`claimFlashGiveawayInDomain` tại `src/modules/catalog/giveaway-flash.ts:366-425`), hệ thống lập tức đổi `listings.status = 'RESERVED'`. Khi sinh viên đặt giờ hẹn, `createAppointmentInDatabase` (`appointment.service.ts:290-318`) chuyển `giveaway_claims.status` từ `'HOLDING'` sang `'CONVERTED_TO_APPOINTMENT'` và tạo lịch hẹn `'PENDING_ACCEPT'`. Lúc này job Outbox 15 phút `releaseExpiredGiveawayHoldInDb` (`giveaway-flash.ts:538`) thấy trạng thái không còn là `'HOLDING'` nên bỏ qua. Nếu sau đó một trong hai bên hủy lời mời `PENDING_ACCEPT` hoặc người tặng quên bấm duyệt sau 24h, **món đồ `0đ` bị kẹt vĩnh viễn ở `listings.status = 'RESERVED'`** — không ai khác nhận được, người tặng cũng không thấy lịch hẹn nào đang giữ chỗ!

4. **Thiếu Nút Bấm Giao Diện Cho Nghiệp Vụ Báo Bùng Hẹn (`FLAG_NO_SHOW`) & Hoàn Cọc Ngược:**
   - Backend xây dựng rất kỹ hệ thống chống bùng hẹn: phạt `-2.5°C` Manner Temp (`applyNoShowMannerTempPenaltyInTx`), tăng `users.noShowFlags`, và khóa đặt lịch hẹn mới 30 ngày nếu bị `>= 2` người khác nhau báo bùng hẹn (`countDistinctNoShowReportersLast30Days` tại `src/services/appointment.service.ts:65-90, 956-1018`).
   - Thế nhưng trên Frontend, kiểu hành động trong `AppointmentActionPanel.tsx:60-66` và `RealtimeChatRoom.tsx:423` chỉ khai báo `'ACCEPT_RESERVE' | 'CANCEL_EARLY' | 'COMPLETE_PASSED' | 'MET_NO_DEAL'` — **bỏ quên hoàn toàn nút `'FLAG_NO_SHOW'`**. Người dùng bị leo cây tại điểm hẹn không có cách nào bấm báo cáo bùng hẹn trên giao diện! Thêm vào đó, ở dòng `appointment.service.ts:972-974`, nếu lịch hẹn có đặt cọc CamCoin, `FLAG_NO_SHOW` lại gọi `refundAppointmentStakeIfAnyInTx` hoàn trả nguyên vẹn 15 CamCoin về ví cho chính kẻ bùng hẹn.

5. **Mâu Thuẫn Giữa Tài Liệu Kiến Trúc (`ADR-0003` / `SPEC_v4.0`) Và Trạng Thái Bật/Tắt CamCoin & VietQR Thực Tế:**
   - `docs/adr/0003-append-only-ledger-and-uuid-ordered-locking.md:13-16` và `.github/workflows/ci.yml:34` tuyên bố tắt nền kinh tế CamCoin ở giai đoạn Cold-Start qua biến `ENABLE_CAMCOIN_ECONOMY=false`. Thực tế biến này đã bị xóa khỏi `src/lib/env.ts`, trang `/dashboard/camcoin` và nút `"Đẩy tin 24h (-20 CC)"` trong `MyListingsManager.tsx:113-135, 326-343` **đang hoạt động công khai 100%**, trong khi phần đặt cọc hẹn 15 CC lại bị đóng cứng nửa vời ở Client (`stakeCamCoin: false`) mà không đóng ở Server Action.
   - Tương tự, `docs/SPEC_v4.0.md:9-12, 37` và `src/app/api/health/route.ts:68` vẫn tuyên bố *"0 thanh toán"* trong khi Phase E5 đã vận hành lưu trữ STK ngân hàng và sinh mã chuyển khoản VietQR Napas 247.

6. **Dữ Liệu Cứng Giả Lập Đội Lốt Sinh Viên Đã Xác Thực `.edu.vn` (`BookSwapClient.tsx`):**
   - Trong `src/lib/constants/academics.ts:446` khai báo mảng cứng 12 hồ sơ sinh viên khóa trên hư cấu (`CURATED_FEATURED_BOOK_SENIORS`), và `src/components/books/BookSwapClient.tsx:77-122, 427-449` trộn trực tiếp các hồ sơ giả này chung danh sách với dữ liệu DB thật `featuredSeniors`, gắn đầy đủ huy hiệu đã xác thực `.edu.vn` và `MannerTempBadge` uy tín. Khi người dùng bấm vào thẻ nhân vật giả, giao diện không mở được trang cá nhân `/u/[username]` mà chỉ bật một hộp thoại tìm kiếm chung. Đây là điển hình của *"mock/hardcoded data đội lốt logic thật"* làm tổn hại niềm tin cộng đồng.

---

### TẦNG 3: Cơ Sở Dữ Liệu, Toàn Vẹn Giao Dịch & Truy Vấn (Data Layer & Persistence)

#### 3.1. Giải Phẫu Mô Hình 25 Bảng, 48 Khóa Ngoại (`ON DELETE`) & 7 Cột JSONB
Hệ thống lưu trữ thực tế gồm **25 bảng nghiệp vụ** (tăng thêm 10 bảng so với con số 15 trong `SPEC_v4.0.md`), **2 bảng hạ tầng** (`public._campass_migrations`, `auth.users` stub) và **2 Analytical Views** (`vw_analytics_by_district`, `vw_analytics_by_landmark`):
- **Nhóm Danh mục & Địa điểm (2 bảng):** `hanoi_landmarks` (56 trường ĐH/THPT, ga Metro 2A/3, điểm hẹn an toàn kèm tọa độ GPS), `categories` (`is_academic`, `requires_adult_18_plus`).
- **Nhóm Định danh & Tuân thủ (3 bảng):** `users` (tuổi động từ `date_of_birth`, `phone_encrypted`, `bank_bin`, `bank_account_encrypted`, `manner_temp_celsius`, `camcoin_balance/staked`), `edu_otps`, `edu_verification_tombstones`.
- **Nhóm Tin đăng, Combo, Trả giá & Giữ suất 0đ (4 bảng):** `listings` (gắn Trigger FSM `trg_enforce_listing_moderation_fsm` ở `0007:55`), `listing_bundles`, `price_offers`, `giveaway_claims` (Partial Unique Index `WHERE status = 'HOLDING'`).
- **Nhóm Chợ Ngược & Tương tác Mua (4 bảng):** `wanted_requests`, `wanted_pitches` (`UNIQUE(wanted_request_id, listing_id)`), `favorites` (bảng nối `n-n` khóa chính kép `(user_id, listing_id)`), `listing_wishlists`.
- **Nhóm Nhắn tin, Lịch hẹn, Uy tín & Sổ cái (6 bảng):** `conversations` (`UNIQUE(listing_id, buyer_id)`), `messages`, `meetup_appointments` (Partial Unique Index `uniq_active_reserved_listing WHERE status = 'CONFIRMED_RESERVED'`), `reviews` (mù đôi 7 ngày), `camcoin_ledger_entries` (khóa bất biến bởi Trigger `trg_prevent_camcoin_ledger_mutation`), `user_trust_events` *(lưu ý: bảng lịch sử nhiệt độ uy tín này lại **thiếu** Trigger chống sửa/xóa!)*.
- **Nhóm Kiểm duyệt, Kiểm toán, Media & Outbox (6 bảng):** `reports`, `rate_limits`, `admin_audit_logs` (khóa bất biến bởi Trigger `trg_admin_audit_logs_immutable`), `media_assets` (liên kết đa hình `attached_entity_type` + `attached_entity_id` không có FK vật lý), `outbox_events` (`BIGSERIAL`), `notification_channels` (`keys_jsonb` lưu khóa Web Push dạng **plaintext chưa mã hóa**).
- **Rủi ro từ quy tắc `ON DELETE` trên 48 Foreign Keys:** Có `14` FK đặt `ON DELETE CASCADE`, `1` FK đặt `ON DELETE SET NULL` (`listings.bundle_id`), và **`33` FK để mặc định `ON DELETE NO ACTION`** (trong đó `21` FK trỏ về `users.id`). Vì không thể `DELETE` vật lý dòng `public.users`, hàm xóa tài khoản `eraseAccountPiiInDatabase` phải dùng chiến lược **Soft-Delete + Ẩn danh hóa (`UPDATE public.users`)** — dẫn đến hệ quả chí mạng là **toàn bộ `14` FK `ON DELETE CASCADE` (như `notification_channels`, `wanted_requests`, `giveaway_claims`) KHÔNG BAO GIỜ tự động kích hoạt khi người dùng xóa tài khoản!**
- **Thiếu ràng buộc khóa ngoại/kiểu dữ liệu ở bảng mới:** `wanted_requests.hanoi_district` (`schema.ts:903`, `0010:87`) dùng `VARCHAR(64)` tự do thay vì enum `public.hanoi_district`, và `wanted_requests.category_slug` (`0010:84`) không có FK tham chiếu `categories(slug)`.

#### 3.2. Độ Lệch Nghiêm Trọng Giữa `src/db/schema.ts` Và 12 Tệp SQL Migrations (`0001`–`0012`)
Vì `migrate-runner.ts` và `deploy/oracle/run-migrations.mjs` chạy trực tiếp các tệp `.sql` viết tay chứ không chạy từ `schema.ts`, hai nguồn định nghĩa schema đã trôi dạt khỏi nhau ở **hơn 15 vị trí**:

| Bảng | Thành phần bị lệch | Trong SQL thực tế (`0001..0012.sql`) | Trong `src/db/schema.ts` | Hậu quả kỹ thuật |
| :--- | :--- | :--- | :--- | :--- |
| `listings` | Khóa ngoại `bundle_id` | `fk_listings_bundle_id REFERENCES listing_bundles(id) ON DELETE SET NULL` (`0002:31-34`) | `bundleId: uuid('bundle_id')` (`schema.ts:208`) — **Mất hẳn `.references()`** | Drizzle không biết quan hệ FK; nếu chạy `pnpm db:generate` sẽ sinh migration xóa FK thật! |
| `listings` | `idx_listings_bundle_id` | Partial Index `WHERE bundle_id IS NOT NULL` (`0002:39-41`) | **Không tồn tại** | Mất index tra cứu món trong Combo nếu đồng bộ qua Drizzle Kit. |
| `listings` | `idx_listings_search_trgm` | `USING GIN (search_text gin_trgm_ops)` (`0001:279-280`) | **Không tồn tại** | Mất GIN Trigram Index cốt lõi của công cụ tìm kiếm tiếng Việt. |
| `listing_wishlists` | `idx_wishlists_active` | `ON (is_active, district)` (`0002:81-82`) | **Không tồn tại** | Lệch cấu trúc index. |
| `camcoin_ledger_entries` | `idx_camcoin_ledger_sybil_pair` | Partial Index chống cày điểm cặp 7 ngày (`0003:47-49`) | **Không tồn tại** | Mất index bảo vệ Anti-Sybil trong định nghĩa ORM. |
| `users`, `meetup_appointments`, `reviews` | `7` ràng buộc `CHECK` | `camcoin_balance >= 0`, `camcoin_staked >= 0`, `manner_temp 0..99`, `staked_camcoin_each >= 0`, `pin_failed_attempts >= 0`, `phone_reveal_count >= 0`, `reviewer_id <> reviewee_id` | **Thiếu cả 7 `check()`** | Bất đồng bộ quy tắc toàn vẹn giữa ORM và DB. |
| `messages`, `edu_otps`, `reviews`, `favorites` (×2), `listing_wishlists` | `6` cấu hình `ON DELETE CASCADE` | Đều khai báo `ON DELETE CASCADE` ở `0001` & `0002` | **Thiếu `{ onDelete: 'cascade' }`** ở cả 6 cột (`schema.ts:352,475,524,555,558,569`) | Ký sinh nhận thức sai khi đọc `schema.ts` (chỉ các bảng từ `0008` trở đi mới ghi `onDelete`). |
| `listings`, `messages`, `camcoin_ledger_entries` | Chiều sắp xếp Index (`DESC` vs `ASC`) | `idx_listings_feed`, `idx_messages_conversation_created`, `idx_camcoin_ledger_user_created` dùng `DESC` | Khai báo mặc định `ASC` (`schema.ts:251,362,614`) | Lệch hướng quét B-Tree. |

- **Lỗ hổng trong trình chạy Migration (`src/db/migrate-runner.ts:105-107` & `deploy/oracle/run-migrations.mjs:60-62`):** Cả hai runner đều **không bọc từng tệp `.sql` trong `BEGIN ... COMMIT`**, không dùng `pg_advisory_lock` chống 2 container chạy đè nhau lúc rollout, không kiểm tra checksum nội dung file, và bỏ qua tệp `src/db/migrations/cron.sql` (vốn đang chứa phiên bản hàm `campass_expire_stale_appointments` cũ từ trước bản vá Deadlock `0007`!).
- **Cạm bẫy `src/db/seed.ts:346-384` trên Production sau Migration `0007`:** Trước đây `seed.ts` dựa vào lỗi vi phạm khóa ngoại `public.users -> auth.users` trên Supabase Prod để tự bỏ qua việc tạo tài khoản mẫu `campass_admin` (`role: 'ADMIN'`). Nhưng Migration `0007:28` đã `DROP CONSTRAINT users_id_fkey`, còn Migration `0001:21` lại tạo sẵn bảng `auth.users` cục bộ trên Postgres tự host → nếu ai đó vô tình chạy `pnpm db:seed` trên môi trường Production tự host, **tài khoản `campass_admin` quyền `ADMIN` và 27 tin mẫu sẽ bị chèn thẳng vào DB thật!**

#### 3.3. Kiểm Toán Tính Toàn Vẹn Giao Dịch & 4 Kịch Bản Deadlock AB/BA (`40P01`)
Điểm cộng lớn là **100% thao tác ghi DB không chứa lời gọi HTTP ra mạng ngoài bên trong `db.transaction()`** (không giữ lock DB trong lúc chờ S3/SMTP/Gemini). Tuy nhiên vẫn tồn tại các lỗ hổng giao dịch và khóa hàng sau:
1. **Thiếu `db.transaction()` và `FOR UPDATE` dẫn tới ghi đè trạng thái:**
   - `submitListingReportForUser` (`src/modules/catalog/service.ts:718-828`): Chạy rời rạc 4 câu lệnh `SELECT` → `INSERT reports` → `SELECT count` → `UPDATE listings SET status = 'HIDDEN_REPORTED'` không có transaction và không khóa dòng tin đăng, có thể ghi đè một tin vừa chuyển sang `'RESERVED'` hoặc `'PASSED'` mà không hoàn cọc hay hủy hẹn.
   - `verifyEduVerificationOtpForUser` (`src/modules/identity/service.ts:1033-1231`): Tách việc đánh dấu `isEduVerified = true` (Tx 1) khỏi việc thưởng `+1.5°C` (Tx 2) và `+150 CamCoin` (Tx 3); nếu lỗi ở bước 2–3 thì nuốt lỗi trong `catch {}`, sinh viên mất vĩnh viễn điểm thưởng khởi đầu.
   - `createRoomClearingBundleForUser` (`src/modules/bundles/service.ts:105-163`): Kiểm tra quyền sở hữu danh sách tin đăng ngoài transaction, lúc vào trong transaction cập nhật `WHERE status = 'ACTIVE'` mà không kiểm tra số dòng `.returning()`, có thể tạo ra Combo rỗng hoặc chỉ có `< 2` món.
   - `moderateListingAsStaff` (`src/lib/admin/admin-mutations.ts:180-334`): Đọc trạng thái tin ngoài transaction và không khóa `FOR UPDATE` khi `HIDE_LISTING` / `APPROVE_RESTORE`.
   - `verifyAndAttachMediaAssetsInTx` (`src/modules/media/service.ts:299-325`): Cho phép đính kèm cả `media_assets` đã ở trạng thái `'ATTACHED'` mà không kiểm tra `attachedEntityId === null || attachedEntityId === params.entityId` → bấm đúp tạo tin làm 2 tin dùng chung 1 ảnh; xóa 1 tin sẽ xóa luôn file ảnh trên S3 của tin còn lại!
2. **4 Kịch bản Deadlock AB/BA (`40P01`) dưới tải đồng thời:**
   - **Deadlock #1 (Khóa 2 dòng `users` ngược thứ tự ngay trong `COMPLETE_PASSED`):** Tại `src/services/appointment.service.ts:870-879`, câu lệnh `UPDATE users ... WHERE id = sellerId OR id = buyerId` khóa 2 dòng theo thứ tự vật lý `ctid` trên đĩa **trước khi** dòng `882` và `891` gọi `FOR UPDATE` theo thứ tự `[buyerId, sellerId].sort()`.
   - **Deadlock #2 (Đảo chiều khóa liên bảng `users` ↔ `listings`):** `boostListingWithCamCoin` (`src/services/camcoin.service.ts:113-128`) và `claimFlashGiveawayInDomain` (`giveaway-flash.ts:178,366`) khóa **`users` → `listings`**, trong khi `transitionAppointmentState` (`appointment.service.ts:431,452,607`) khóa **`meetup_appointments` → `listings` → `users`**, còn `setUserBanStatusAsStaff` (`admin-mutations.ts:624,699,725`) lại khóa **`users` → `listings` → `meetup_appointments`**.
   - **Deadlock #3 (Tích lũy khóa qua vòng lặp nhiều lịch hẹn trong `0007:123-196`):** Hàm SQL `campass_expire_stale_appointments` giữ khóa `users` xuyên suốt một transaction lớn lặp qua nhiều lịch hẹn quá hạn: vòng 1 khóa cặp `(User B, User C)`, vòng 2 khóa cặp `(User A, User B)` → vi phạm thứ tự toàn cục `A -> B`.
   - **Deadlock #4 (Tệp `src/db/migrations/cron.sql:39-63` chưa được cập nhật theo `0007`):** Vẫn khóa cứng `buyer_id` trước `seller_id`.

#### 3.4. Điểm Nghẽn Truy Vấn: Cắt Cụm Ngầm (Silent Truncation), N+1, Unbounded Queries & Thiếu Index
1. **2 Lỗi Cắt Cụt Dữ Liệu Ngầm Nghiêm Trọng (Silent Data Truncation):**
   - **Combo 0 món trên `/bundles` (`src/lib/dal/cached-storefront.ts:254-315` & `src/modules/bundles/service.ts:773-836`):** Tải tối đa `50` Combo mới nhất (`DESC`), rồi tải toàn bộ món con của cả 50 Combo đó bằng một câu truy vấn duy nhất gắn **`.limit(120)` sắp xếp `ASC` theo ngày tạo**! Chỉ cần ~12–15 Combo cũ đầu tiên chiếm hết 120 dòng, **toàn bộ 35+ Combo mới nhất trên kệ công khai bị trả về `totalItemsCount: 0`, `remainingReferencePriceVnd: 0` và mất sạch ảnh preview!**
   - **Bỏ đói Wishlist từ dòng 51 (`src/services/wishlist.service.ts:54-103`):** `SELECT ... FROM listing_wishlists WHERE is_active = true LIMIT 50` không có `ORDER BY`, không đẩy điều kiện lọc quận/giá/mã môn xuống SQL mà mang 50 dòng ngẫu nhiên lên Node.js lọc bằng vòng lặp. Khi hệ thống có 500 sinh viên đăng ký săn sách, **90% đăng ký bị bỏ qua vĩnh viễn**.
2. **Truy Vấn Không Giới Hạn (Unbounded Queries lấy toàn bảng ra RAM):**
   - `getAdminModerationQueue` (`src/lib/dal/admin.ts:364-422`): 3 câu `SELECT` không có `.limit()` lôi toàn bộ tin bị gắn cờ và toàn bộ báo cáo `OPEN` (kèm cột JSONB `images` và `description`) lên bộ nhớ Node.js để gộp nhóm.
   - `StorefrontHeaderAuthSlot.tsx:30-33`: `SELECT listing_id FROM favorites WHERE user_id = $1` không `.limit()` chạy trên **mọi lượt tải trang** của user đã đăng nhập.
   - `dashboard/listings/page.tsx:22-26` và `listMyBundles` (`src/lib/bundles/my-bundles.ts:30-63`): Không phân trang / không `.limit()`.
3. **Truy Vấn N+1 & Bảng Phình To Vô Hạn (Unbounded Table Growth):**
   - `dispatchUpcomingAppointmentReminders` (`src/services/reminder.service.ts:50-108`) chạy vòng lặp N+1 truy vấn `buyer`, `seller`, 2× `consumeRateLimit` và gửi email tuần tự từng dòng; `analyzeRoomPhotoForBundleGateway` (`src/actions/bundle.actions.ts:259-264`) bắn tới 16 câu `PERCENTILE_CONT` song song; `storage.ts:98-138, 188-197` xóa từng file S3/ImageKit tuần tự.
   - **Thiếu Index trọng yếu:** `listing_bundles` (**0 index phụ** nào ngoài PK/slug!), `edu_otps` (**0 index phụ** trên `(user_id, created_at)` và `expires_at`), `listing_wishlists` (thiếu index trên FK `user_id`), `favorites` (thiếu index chiều ngược `listing_id`), `rate_limits` (thiếu index `reset_at`), `listings` (thiếu index trên FK `landmark_id`), `wanted_requests` (chạy `ILIKE '%token%'` trên `normalized_query` nhưng không có GIN `pg_trgm` index), `camcoin_ledger_entries` (thiếu index `created_at DESC` khiến trang Admin quét toàn bảng sổ cái tại `dal/admin.ts:791-805`).
   - **6 bảng không bao giờ được dọn rác định kỳ:** `outbox_events` (`PROCESSED` / `DEAD_LETTER`), `price_offers` (`PENDING` quá 24h không bao giờ chuyển sang `EXPIRED`), `wanted_requests` (`OPEN` quá 14 ngày nếu user không đăng bài mới sẽ nằm vĩnh viễn trong Partial Index `WHERE status = 'OPEN'`), `giveaway_claims`, `media_assets` (`DELETED`), và `listing_bundles` (quá `move_out_deadline`).
   - **Pha cấu hình `postgresql.conf` nguy hiểm (`deploy/oracle/postgres/postgresql.conf:47`):** Đặt `statement_timeout = 15000` (15 giây) ở cấp toàn cụm làm giết tiến trình `pg_dump --compress=9` và migration lớn; đồng thời `max_connections = 100` × `work_mem = 16MB` + `shared_buffers = 1536MB` dễ vượt trần cgroup `memory: 4G` gây OOM-kill Postgres.

---

### TẦNG 4: Kiến Trúc Backend, API & Độ Bền Hệ Thống (API, Integrations & Resilience)

#### 4.1. Thiết Kế Server Actions, API Routes & Validation Đầu Vào
- **Chuẩn hóa tốt ở tầng Cổng:** Tất cả `12` tệp trong `src/actions/*.actions.ts` đều bị khóa chặt bằng kiểm định AST (`scripts/verify-security-ast.ts`), trả về kiểu hợp nhất đóng `ActionResult<T>` (`{ ok: true, data } | { ok: false, code, message }` tại `src/types/actions.ts`), dùng Zod kiểm chứng UUID/ràng buộc đầu vào và không bao giờ nhận `userId`/`sellerId` từ Client.
- **2 Lỗi Phối Hợp Turnstile Cấp P0 Giữa Frontend & Backend Làm Tê Liệt Nghiệp Vụ Trên Production:**
  1. **Tê liệt 100% đặt lịch hẹn chính:** `createMeetupAppointmentAction` (`src/actions/appointment.actions.ts:80-81`) yêu cầu `requireTurnstile: true`, nhưng `MeetupProposalSheet.tsx:119-126` (gắn ở `/items/[slug]` và `/messages`) không nhúng `<TurnstileWidget />` và gửi `turnstileToken = undefined`.
  2. **Tê liệt upload từ ảnh thứ 2 và mọi lần bấm gửi lại form sau lỗi validate:** `POST /api/media/upload` (`src/app/api/media/upload/route.ts:161-176`) gọi `verifyCloudflareTurnstileToken` cho từng file ảnh lẻ, trong khi `ImageUploader.tsx:73,137` và `CreateBundleForm.tsx:222` dùng lại mãi 1 token đơn dụng đã hết hiệu lực, còn `TurnstileWidget.tsx:61-138` không hề cung cấp hàm `reset()` khi submit lỗi.

#### 4.2. Race Conditions, Thiếu Idempotency & Khuếch Đại Giao Dịch Ở Rate Limiter
1. **Lỗi Lost-Update Race Condition & Đốt Kết Nối DB Trong `consumeRateLimit` (`src/lib/rate-limit.ts:32-83`):**
   - Trong `executeAuthenticatedAction` (`src/lib/security/action-gateway.ts:154-194`), hệ thống chạy tới **2 transaction ghi DB tuần tự** (`userRl` rồi `ipRl`) **trước cả bước `schema.safeParse(rawInput)`** (gửi payload rác sai Zod cũng tốn 2 transaction khóa ghi PostgreSQL!).
   - Khi 2 request đồng thời chạm một khóa rate-limit mới (hoặc khóa vừa hết hạn `resetAt <= now`), `SELECT ... FOR UPDATE` ở dòng `34-37` không khóa được dòng nào (vì dòng chưa tồn tại), sau đó cả 2 cùng chạy `INSERT ... ON CONFLICT (key) DO UPDATE SET count = 1, reset_at = nextResetAt` (`lines 42-55`) — request thứ hai **ghi đè `count` lùi về `1`** thay vì cộng nguyên tử `count = CASE WHEN rate_limits.reset_at <= $now THEN 1 ELSE rate_limits.count + 1 END` bằng 1 câu Upsert SQL duy nhất không cần mở Transaction!
2. **Các Server Action Thiếu `idempotencyKey` Chống Bấm Đúp / Mạng Chập Chờn:**
   - `createListingAction`, `createRoomClearingBundleAction`, `createQuickBundleWithItemsAction`, `sendChatMessageAction`, `createWantedRequestAction`, `createWishlistAlertAction` đều không có `idempotencyKey`. Mạng 4G ký túc xá retry hoặc người dùng bấm đúp sẽ nhân đôi tin đăng, nhân đôi 15 món trong Combo, nhân đôi tin nhắn chat và làm hỏng liên kết `media_assets.attachedEntityId`.
   - `boostMyListingAction` (`src/actions/camcoin.actions.ts:39`) cho phép `clientIdempotencyKey` là tùy chọn rồi tự sinh `crypto.randomUUID()` mới trên server nếu thiếu, làm mất tác dụng chống retry theo khóa.

#### 4.3. Vạch Trần 85 Khối `catch {` Không Tham Số & Các Khối Silent Failures Nguy Hiểm Nhất
Quét tĩnh toàn bộ `src/` ghi nhận **`85` khối `catch {` trơn**. Dù một số khối là hợp lý (như gọi `updateTag` trong môi trường Vitest ở `src/lib/cache.ts:69,92` hoặc đọc `localStorage` ở chế độ ẩn danh), có **6 điểm nuốt lỗi gây hậu quả nghiêm trọng**:
1. **Biến mọi sự cố sập Database thành lỗi "Chưa đăng nhập" và mù hoàn toàn trên Sentry (`src/lib/security/action-gateway.ts:133-149`):**
   ```ts
   try {
     user = config.allowedRoles?.length ? await requireRole(...) : await requireUser();
   } catch (authErr) {
     if (isDalAuthorizationError(authErr)) { ... }
     return actionErr('UNAUTHORIZED', 'Vui lòng đăng nhập để thực hiện thao tác này.');
   }
   ```
   Vì `requireUser()` truy vấn PostgreSQL (`db.select().from(users)`), khi Postgres quá tải pool `max: 10`, đứt mạng hoặc timeout 15s, ngoại lệ DB bị bắt ngay tại đây, **không gọi `captureServerException(authErr)`**, và trả về `UNAUTHORIZED` lừa giao diện bắt sinh viên đăng nhập lại trong khi Sentry báo `0` lỗi!
2. **Nuốt lỗi mất vĩnh viễn thưởng xác thực `.edu.vn` (`src/modules/identity/service.ts:1217-1230`):** Hai khối `try { ... } catch {}` nuốt sạch lỗi DB khi cộng `+1.5°C` Manner Temp và `+150 CamCoin`.
3. **Nuốt lỗi truy vấn làm giữ nguyên Cache bẩn của tin vi phạm / user bị khóa (`src/lib/dal/cache-targets.ts:48,73,125,146`):** Cả 4 hàm `resolve*CacheTarget` đều `catch { return { listingSlug: null, ... }; }` không log, khiến lệnh xóa cache `updateStorefrontCacheTags` âm thầm bỏ qua tag của tin vừa bị xóa.
4. **Trả HTTP `200 OK` giả khi DB hoặc hệ thống gặp sự cố:** `GET /api/search/quick` (`src/app/api/search/quick/route.ts:33` → trả `{ items: [] }` HTTP 200 khi DB chết) và `POST /api/listings/analyze-photo` (`src/app/api/listings/analyze-photo/route.ts:215` → trả `{ ok: true, mode: 'manual_fallback' }` HTTP 200 không log Sentry kể cả khi lỗi DB).
5. **Nuốt lỗi giải mã PIN bàn giao & STK ngân hàng (`src/services/appointment.service.ts:1289`, `src/modules/payments/service.ts:127`):** Nếu lệch khóa mã hóa `ENCRYPTION_KEY_V1_HEX`, hệ thống âm thầm trả `buyerHandoverPinToReadInPerson = null` không cảnh báo, khiến Buyer đứng tại điểm hẹn nhìn giao diện hướng dẫn *"đọc mã PIN ở trên"* nhưng không có mã nào hiển thị.
6. **Báo cáo Backup thành công giả khi thiếu cấu hình S3 (`deploy/oracle/oci-s3-upload.mjs:25-30`):** Nếu biến môi trường `OCI_S3_BACKUP_BUCKET` hoặc key bị rỗng trong container `cron-worker`, script in dòng skip rồi **`process.exit(0)`**, lừa `cron-outbox-and-backup.sh:73` ghi nhận *"Verified & uploaded"* mà không gửi cảnh báo Telegram!

#### 4.4. Độ An Toàn, Timeout, Retry & Circuit-Breaking Khi Gọi Dịch Vụ Bên Ngoài
- **Điểm tốt:** Brevo REST (`3.5s` timeout, 2 lần thử), Gemini Vision (`3.5s` timeout + circuit breaker 3 lỗi/30s trong `snap-to-bundle.ts:53-73`), Telegram (`3.5s` timeout + tự tắt kênh khi gặp HTTP `400/403` tại `notifications/router.ts:117-122`), OCI S3 (`12s` PUT / `8s` DELETE).
- **Điểm lỗi cần khắc phục ngay:**
  - **OCI SMTP (`src/lib/email/index.ts:317-350, 586-626`):** Khởi tạo `nodemailer.createTransport` mới tinh (không bật `pool: true`) và đóng kết nối TCP + STARTTLS trên **từng bức thư một**, bỏ qua `AbortSignal` `3.5s` của Outbox Dispatcher. Với tổng timeout socket `8s + 8s + 10s = 26s` × 2 lần thử = `52s/thư`, chỉ 1 kết nối SMTP treo sẽ làm nổ mốc `curl -m 25` của `cron-outbox-and-backup.sh:27`.
  - **ImageKit Delete Lookup (`src/modules/media/storage.ts:125`):** Khi gọi API tìm `fileId` để xóa mà gặp lỗi `429` hoặc `5xx`, câu lệnh `if (!response.ok) continue;` bỏ qua lỗi và trả mảng rỗng, khiến `outbox/dispatcher.ts:440` đánh dấu nhầm `media_assets.status = 'DELETED'` trong khi ảnh vẫn nằm vĩnh viễn trên ImageKit.
  - **Lộ khóa bí mật trong URL khi văng ngoại lệ mạng:** Cả Gemini (`?key=${apiKey}` tại `analyze-photo.ts:227` và `snap-to-bundle.ts:529`) lẫn Telegram (`/bot${botToken}/sendMessage` tại `telegram.ts:298`) đều nhúng khóa bí mật vào URL, nhưng bộ lọc `scrubPiiText` của Sentry (`src/lib/sentry.ts:27-32`) chưa có regex xóa `key=AIza...` hay `bot<id>:<token>`.

---

### TẦNG 5: Kiến Trúc Frontend, State Management & UI/UX Kỹ Thuật

#### 5.1. Kiến Trúc Component, Design System & Sự Sao Chép Giao Diện Rải Rác
- Thư mục `src/components/ui/` chỉ dựng `13` primitive cơ bản (`avatar`, `badge`, `button`, `card`, `dialog`, `drawer`, `dropdown-menu`, `input`, `responsive-sheet`, `separator` [mồ côi], `skeleton`, `tabs`, `tooltip`).
- **Tình trạng bỏ qua Design System để copy-paste UI thủ công:**
  - Dù đã có `src/components/ui/drawer.tsx` bọc `vaul`, hai tệp `SearchFilterPanels.tsx:5,1114` và `WantedBoardClient.tsx:7` vẫn import thẳng `vaul` thô và tự dựng lại lớp phủ/cổng/thanh kéo bằng tay.
  - Dù đã có `src/components/ui/tabs.tsx` bọc `@radix-ui/react-tabs` chuẩn WAI-ARIA, 4 tệp (`WishlistManager.tsx:97`, `SavedListingsGroupedView.tsx:65`, `BundlesCatalogClient.tsx:72`, `BundleDetailInteractive.tsx:410`) tự chế `<button role="tab">` thiếu `aria-controls`, thiếu `role="tabpanel"` và mất điều hướng phím mũi tên.
  - Bộ chọn liên hoàn **Quận/Huyện → Trường/Điểm hẹn (`<select>`)** bị copy-paste ở `4` nơi khác nhau (`SellListingForm.tsx:848`, `CreateBundleForm.tsx:545`, `ProfileManager.tsx:167`, `OnboardingForm.tsx:629`).
  - Luồng nén ảnh + đẩy lên `/api/media/upload` của `ImageUploader.tsx:78-174` bị viết lặp lại từ đầu bên trong `CreateBundleForm.tsx:206-254`.
  - Tồn tại đồng thời 2 hộp đặt lịch hẹn: `CreateAppointmentCard.tsx` (có Turnstile, chỉ dùng ở nhánh phụ `/appointments?listing=...`) và `MeetupProposalSheet.tsx` (thiếu Turnstile, dùng ở luồng chính `/items/[slug]` & `/messages`).
  - Thư mục component bị chia đôi tên số ít và số nhiều: `src/components/listing/` (`ItemActionColumn.tsx`, `ListingGallery.tsx`) song hành cùng `src/components/listings/` (`ListingCard.tsx`, `SellListingForm.tsx`, `MyListingsManager.tsx`...).

#### 5.2. Danh Sách 10 "God Components" (`> 500` Dòng) Ôm Đồ Nghiệp Vụ, API & UI

| # | Đường dẫn tệp | Số dòng thực | Các trách nhiệm bị nhồi nhét chung 1 tệp & Lỗi nội tại |
| :- | :--- | :---: | :--- |
| 1 | `src/components/search/SearchFilterPanels.tsx` | **1.505** | Chứa `5` component xuất khẩu, bộ giải mã mã môn phía client, schema `nuqs`, và nhân đôi toàn bộ cây JSX bộ lọc giữa Sidebar Desktop (`lines 601-1019`) với Drawer Mobile (`lines 1143-1365`). Nút `"Áp dụng ({resultCount} kết quả)"` ở dòng `1376` hiển thị số đếm cũ từ Server dù người dùng đã tích chọn bộ lọc nháp khác. |
| 2 | `src/components/chat/RealtimeChatRoom.tsx` | **995** | Gánh đồng thời kết nối Supabase WebSocket, timer polling 5s, danh sách ảo hóa `@tanstack/react-virtual`, hàng đợi tin nhắn optimistic, quét link lừa đảo, thanh chuyển trạng thái lịch hẹn, `RevealPhonePanel` và `MeetupProposalSheet`. Chứa lỗi P0 tắt polling khi nối nhầm Supabase Cloud và lỗi không gọi `markConversationReadAction`. |
| 3 | `src/components/listings/SellListingForm.tsx` | **984** | Trộn tải ảnh, gọi AI `/api/listings/analyze-photo`, kiểm duyệt từ cấm trực tiếp, giá sàn tự duyệt, metadata học phần, chọn điểm hẹn và thẻ xem trước trực tiếp. Lỗi: khi đổi quận (`lines 856-861, 880-883`), tra cứu trên mảng `landmarks` gốc thay vì `safeLandmarks`, làm lọt điểm hẹn không an toàn cho học sinh `16–17` tuổi. |
| 4 | `src/components/books/BookSwapClient.tsx` | **948** | Ghép 2 combobox mã môn, tự đồng bộ `URLSearchParams` (không dùng `nuqs`), danh sách khớp 1-1, gom sách theo người bán, và trộn **12 nhân vật giả lập `CURATED_FEATURED_BOOK_SENIORS`** gắn huy hiệu `.edu.vn` giả. |
| 5 | `src/components/bundles/CreateBundleForm.tsx` | **879** | Tự viết lại trình nén/upload ảnh, gọi AI `analyzeRoomPhotoForBundleAction`, lặp 15 thẻ món đồ hoặc chọn tin có sẵn. Lỗi: bỏ sót hoàn toàn rào chắn tuổi `MINOR_16_17` (`lines 574, 732, 764`); định dạng hạn chuyển trọ bằng `.toISOString().slice(0, 16)` (`line 112`) bị lệch lùi **7 tiếng** theo giờ UTC; dùng lại 1 token Turnstile làm gãy tải ảnh thứ 2. |
| 6 | `src/components/layout/StorefrontHeaderInteractive.tsx` | **808** | Chứa 4 component header, bộ chọn cụm trường khớp từ lóng, ô tìm kiếm nhanh `/api/search/quick` và thanh cuộn danh mục `ResizeObserver`. Lỗi UX di động: dòng `344` đặt `hidden shrink-0 md:block` ẩn hoàn toàn nút đổi cụm trường trên màn hình `< 768px`; trên desktop nếu chọn cụm trường khi đang ở `/bundles` hay `/wanted` thì bị ép nhảy sang `/search` (`line 339`). |
| 7 | `src/components/wanted/WantedBoardClient.tsx` | **795** | Ôm thanh lọc, danh sách tin cần mua, hộp thư chào hàng và 2 `vaul` Drawer thô. Lỗi: `buildFilterUrl` (`lines 111-131`) bỏ quên tham số `q` nên hễ chọn trường/quận là mất sạch từ khóa đang tìm; bỏ sót khóa tuổi `MINOR_16_17`. |
| 8 | `src/components/auth/OnboardingForm.tsx` | **746** | Wizard 2 bước `motion/react`, bộ nhập ngày sinh 3 ô tự nhảy, bảng 32 trường học riêng (`LOCAL_HANOI_SCHOOLS` ở `lines 51-162` trùng lặp với `academics.ts` & `hanoi.ts`), không reset Turnstile khi nhập sai. |
| 9 | `src/components/listing/ItemActionColumn.tsx` | **725** | Bộ đếm giây Flash-Drop `setInterval` 1s, giữ suất `0đ`, tính giá trả 1 chạm `-5%/-10%/-15%`, thẻ uy tín người bán, trung điểm Metro, báo cáo vi phạm và thanh neo đáy mobile. Khi khách chưa đăng nhập bấm trả giá hoặc nhận đồ `0đ` (`lines 166, 214`), mở nhầm sheet điền form rồi mới báo lỗi thay vì chuyển hướng `/login?next=...`. |
| 10 | `src/components/bundles/BundleDetailInteractive.tsx` | **618** | Đếm ngược chuyển trọ, tải poster 4:5, sinh văn bản đăng Facebook, tab lọc `motion` và gạch món có nút Hoàn tác. Lỗi: `useState(initialItems)` (`line 83`) không đồng bộ lại khi RSC làm tươi `initialItems`; bị mount **2 lần** (1 lần làm `<Suspense fallback>` với `isOwner={false}` và 1 lần thật ở `bundles/[slug]/page.tsx:133-139`). |

*Ngoài ra ở tầng Backend/Lib cũng có **9 God Files > 800 dòng**: `src/services/appointment.service.ts` (`1.374` LOC), `src/lib/constants/academics.ts` (`1.326` LOC), `src/modules/identity/service.ts` (`1.334` LOC), `src/db/seed.ts` (`1.108` LOC), `src/lib/dal/cached-storefront.ts` (`1.060` LOC), `src/lib/admin/admin-mutations.ts` (`1.039` LOC), `src/db/schema.ts` (`1.036` LOC), `src/lib/email/index.ts` (`925` LOC), `src/modules/wanted/service.ts` (`965` LOC).*

#### 5.3. Giải Phẫu Chiến Lược Quản Lý State & 4 Điểm Lệch Pha Dữ Liệu (Split-Brain State)
1. **Đứt gãy P0 Realtime Chat trên Oracle ARM v5.1 (`src/app/(account)/messages/page.tsx:329-331` + `RealtimeChatRoom.tsx:247-318`):**
   - `MessagesPage` tính cờ `const supabaseRealtimeEnabled = !env.NEXT_PUBLIC_SUPABASE_URL.includes('campass-demo.supabase.co');`.
   - Trên hạ tầng thương mại v5.1, `NEXT_PUBLIC_SUPABASE_URL` trỏ vào dự án Supabase thật để đăng nhập OAuth/Email, nhưng `DATABASE_URL` lại trỏ vào container `postgres:16-alpine` trên máy chủ Oracle ARM. Do đó `supabaseRealtimeEnabled === true`, khiến `RealtimeChatRoom` lắng nghe sự kiện WAL `postgres_changes` trên bảng `public.messages` của Supabase Cloud (nơi có **0 bản ghi**), đồng thời câu điều kiện `if (document.visibilityState === 'visible' && !supabaseRealtimeEnabled)` ở dòng `315` **tắt luôn cơ chế fallback polling 5 giây**! Người dùng mở phòng chat không bao giờ thấy tin nhắn mới của đối phương cho đến khi F5 hoặc chuyển tab đi rồi quay lại.
2. **Ghi Database (`INSERT INTO conversations`) ngay trong lúc Render HTTP `GET` (`src/app/(account)/messages/page.tsx:94-105`):**
   - Mọi nút `"Nhắn tin"` trên toàn sàn đều là thẻ `<Link href="/messages?listingId=...">`. Khi Next.js prefetch hoặc người dùng truy cập URL `GET` này, Server Component tự động gọi `getOrCreateConversationForBuyer` chèn bản ghi mới vào `public.conversations`, bỏ hoang Server Action chuẩn `startConversationForListingAction` (`src/actions/chat.actions.ts:117`).
3. **Lệch pha vĩnh viễn Chấm đỏ Tin nhắn Chưa đọc (`localStorage` vs PostgreSQL):**
   - Khi mở phòng chat, `RealtimeChatRoom.tsx:226-233` chỉ lưu mốc thời gian đọc vào `localStorage` của trình duyệt hiện tại (`markConversationAsRead`), **không bao giờ gọi `markConversationReadAction`** (`src/actions/chat.actions.ts:64`). Cột `unread_count_buyer` / `unread_count_seller` trong PostgreSQL chỉ có cộng thêm mà không bao giờ về `0`. Hễ sinh viên đăng nhập trên điện thoại hoặc xóa bộ nhớ trình duyệt, toàn bộ hội thoại cũ từ nhiều tháng trước đồng loạt hiện lại báo hiệu chưa đọc. Chưa kể `StorefrontHeaderAuthSlot.tsx:29-36` bắn song song 2 câu SQL gần như giống hệt nhau (`countUnreadConversationsForUser` và `getUnreadChatCandidatesForUser`) trên mọi lượt tải trang.
4. **Race Condition Hydrate Danh sách Yêu thích (`src/components/shared/SavedItemsContext.tsx:52, 96-156`):**
   - Layout tĩnh khởi tạo `<SavedItemsProvider isAuthenticated={false} initialSavedIds={[]}>` rồi chờ `HeaderAuthControls` stream xong mới gọi `hydrateAuthState(true, savedIds)`. Nếu người dùng đã đăng nhập bấm tim lưu bài trong vài trăm ms đầu khi header chưa stream xong, trạng thái bị ghi nhầm vào `localStorage` của khách vãng lai rồi bị `syncGuestFavoritesAction` trộn ngược lên tài khoản; đồng thời `useEffect` ở dòng `96-107` ghi đè mất thao tác optimistic đang bay.

#### 5.4. Tính Hoàn Thiện UI/UX, Lỗi Múi Giờ, Tắt Nén Ảnh Trên OCI S3 & Phình Kích Thước Bundle
- **Thiếu hoàn toàn Boundary Lỗi & 404 tùy biến:** Toàn bộ cây `src/app/**` có **`0` tệp `not-found.tsx`** và **`0` tệp segment `error.tsx`** (chỉ có duy nhất `global-error.tsx` cấp gốc xóa trắng toàn bộ khung Header/Footer khi có lỗi, và `notFound()` trả về trang 404 tiếng Anh mặc định của Next.js). Toàn bộ `14` route trong `(account)/**` và `4` route trong `admin/**` có **`0` tệp `loading.tsx`**, chỉ hiện khung nền trống khi chuyển trang.
- **Tắt hoàn toàn tối ưu ảnh Thumbnail khi chạy `MEDIA_STORAGE_PROVIDER=oci_s3` (`src/lib/imagekit-url.ts:38-43`):**
  - Hàm `getOptimizedImageKitUrl(rawUrl, preset)` kiểm tra `if (!parsed.hostname.endsWith('imagekit.io')) return trimmed;`. Khi chạy trên Oracle Cloud (`media.doantunanghy.dpdns.org`), mọi lời gọi lấy ảnh `'thumb'` (`160px`) hay `'card'` (`400px`) đều trả về **ảnh gốc 1280px (~200–300 KB)**, trong khi toàn dự án có **`0` lần sử dụng `next/image`** (16 vị trí đều dùng `<img>` trần không có `srcset`/`sizes`), khiến 1 trang danh sách 24 món ngốn `5–8 MB` dữ liệu 4G di động! Thêm vào đó `ImageUploader.tsx:323` hướng dẫn người bán căn ảnh bìa vuông `1:1`, nhưng `ListingCard.tsx:198` lại cắt khung chữ nhật `aspect-[4/3]`.
- **Lỗi lệch 7 tiếng Múi giờ (`UTC` vs `Asia/Ho_Chi_Minh`) trên Server Components:** `dashboard/camcoin/page.tsx:145`, `appointments/page.tsx:214`, `admin/page.tsx:116`, `AdminModerationPanel.tsx:253`, `AdminUsersTable.tsx:287` và `WishlistManager.tsx:240` gọi `.toLocaleString('vi-VN')` không truyền `{ timeZone: 'Asia/Ho_Chi_Minh' }` — khi chạy trên container Linux UTC sẽ hiển thị sai lùi 7 giờ và gây hydration mismatch.
- **Deep-link bị đứt:** Nút `"Tạo thông báo tìm đồ tự động"` trên trang chủ (`HomepageExperience.tsx:236`) dẫn tới `/dashboard/wishlist?district=...`, nhưng `dashboard/wishlist/page.tsx:12` không đọc `searchParams` mà mở mặc định tab săn giáo trình với ô quận rỗng.
- **Bundle Bloat ở Client Root:**
  - `src/components/shared/AppProviders.tsx:4` (bọc quanh `src/app/layout.tsx:47`) import tĩnh `MotionConfig` từ `'motion/react'`, kéo runtime Framer Motion vào **100% mọi trang** (kể cả `/privacy`, `/terms`, `/admin`), dù chỉ có đúng 3 component lá dùng hiệu ứng `motion`.
  - `StorefrontHeaderInteractive.tsx:22` (gắn trên mọi trang) import `getLandmarkDistrictBySlug` từ `src/lib/constants/hanoi.ts`, nơi dòng `574-576` khởi tạo `new Map(HANOI_LANDMARKS_SEED.map(...))` ở top-level khiến Webpack không thể tree-shake mảng dữ liệu `23.2 KB` tọa độ/bán kính 56 địa điểm khỏi bundle JS gốc. Tương tự, `SearchFilterPanels.tsx:20` kéo nguyên tệp `academics.ts` (`39.5 KB`, chứa cả mảng 12 sinh viên giả của trang `/book-swap`) vào bundle trang `/search`.

---

### TẦNG 6: Bảo Mật Toàn Diện, Phân Quyền & Tuân Thủ Pháp Lý (AppSec, AuthN, AuthZ & PDPL 2025)

#### 6.1. Giải Phẫu Xác Thực (AuthN), Cookie Phiên & Mật Mã Học (`crypto.ts`)
- **Chống Open Redirect đạt chuẩn tốt:** `/auth/callback/route.ts:12-15` và `/login/page.tsx:28-32` đều đi qua `sanitizeInternalRedirectPath` (`src/lib/utils.ts:111-136`), chặn sạch `//evil.com`, `/\evil.com`, ký tự điều khiển CRLF/tab và xác minh `parsed.origin === 'http://campass.internal'`.
- **Các lỗ hổng AuthN & Mật mã thực tế:**
  1. **Placebo Turnstile tại `/login` & Fail-Open trên toàn hệ thống:** `LoginForm.tsx:305` hiển thị `<TurnstileWidget />` nhưng `supabase.auth.signUp` (`line 109`), `signInWithPassword` (`line 124`) và `signInLocalDemoAccountAction` (`src/actions/auth.actions.ts:266`) **đều không gửi/kiểm tra `turnstileToken`**. Nguy hiểm hơn, `src/lib/turnstile.ts:21-26` trả về `{ success: true, mode: 'disabled_noop' }` nếu `TURNSTILE_SECRET_KEY` để trống (và `src/lib/env.ts:103` không bắt buộc biến này khi `NODE_ENV === 'production'`).
  2. **Bẫy biến `NEXT_PUBLIC_*` rỗng lúc build Docker (`Dockerfile:38-41`, `deploy-oracle.yml:109-112`, `src/lib/supabase/client.ts:4-8`):** Nếu quên khai báo GitHub `vars.NEXT_PUBLIC_SUPABASE_URL`, Docker truyền chuỗi rỗng `""` vào build; biểu thức `process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'https://...'` dùng toán tử `??` nên giữ nguyên chuỗi rỗng `""`, đánh sập toàn bộ đăng nhập phía trình duyệt.
  3. **Hồi sinh tài khoản đã xóa (`src/app/auth/callback/route.ts:46-48` & `identity/service.ts:204-219`):** Nếu `SUPABASE_SERVICE_ROLE_KEY` để trống (được phép rỗng ở `env.ts:53`), tài khoản xóa xong vẫn còn trong GoTrue; khi đăng nhập lại sẽ bị đẩy về `/onboarding` và câu lệnh `.onConflictDoUpdate` gán `deletedAt: null`, hồi sinh lại chính UUID cũ! Cookie `campass_local_session` (`identity/service.ts:1267`) cũng thiếu cờ `secure: true`.
  4. **Lỗ hổng xoay khóa `crypto.ts` & Mã hóa Backup không xác thực:** `src/lib/crypto.ts` dùng AES-256-GCM 12-byte IV + kiểm tra cứng 16-byte Auth Tag và dẫn xuất khóa HMAC tách biệt qua `crypto.hkdfSync` rất chuẩn. Tuy nhiên: (a) `identity/service.ts:142,273` vẫn ép cứng `{ preferredVersion: 'v1' }` khi mã hóa SĐT khiến khóa `ENCRYPTION_KEY_V2_HEX` không bao giờ có tác dụng cho SĐT và hàm `rotateEncryptedPayload` (`crypto.ts:156`) là dead code; (b) thiếu gắn `cipher.setAAD(...)` theo cột/chủ sở hữu nên ciphertext giữa `phone_encrypted`, `bank_account_encrypted`, `handover_pin_encrypted` có thể tráo chéo; (c) script backup đêm `cron-outbox-and-backup.sh:39,52` tái sử dụng `ENCRYPTION_KEY_V1_HEX` làm mật khẩu cho `openssl enc -aes-256-cbc` (chế độ CBC không có MAC xác thực toàn vẹn).

#### 6.2. Lỗ Hổng P0 Biên Mạng: Vượt Mặt Cloudflare Trực Tiếp Vào IP Gốc NLB, Giả Mạo `CF-Connecting-IP` & Tắt Sạch IP Rate-Limit
Đối chiếu chéo `infra/oci-terraform/network.tf`, `compute.tf`, `deploy/oracle/Caddyfile` và `src/lib/client-ip.ts` phát hiện sự sụp đổ hoàn toàn của ranh giới tin cậy IP trên Oracle Cloud:
1. `infra/oci-terraform/network.tf:48-84` và `deploy/oracle/init-arm-vm.sh:78-80` mở toang cổng `80/443` cho **`0.0.0.0/0`** (thay vì giới hạn theo dải CIDR của Cloudflare), đồng thời `compute.tf:57` cấp thêm một Public IPv4 trực tiếp trên máy ảo ARM.
2. Địa chỉ IPv4 tĩnh thực tế của Production NLB (**`<REDACTED_ORIGIN_NLB_IP>`**) cùng hàng loạt OCID thật của Tenancy/Subnet/Block Volume bị **commit công khai trong Git** tại `deploy/oracle/Caddyfile:75`, `deploy/oracle/retry-arm-fd-sniper.sh:10,18-24` và `retry-orm-apply.sh:12`!
3. `Caddyfile:30-32, 58-66` **không bật Cloudflare Authenticated Origin Pulls (mTLS)** và không xóa header `CF-Connecting-IP` trên các kết nối đi thẳng không qua Cloudflare.
4. Khi `TRUST_CLOUDFLARE_PROXY=true` (`deploy/oracle/env.production.template:71`), `resolveClientIp()` (`src/lib/client-ip.ts:70-84`) tin tưởng tuyệt đối giá trị trong header `cf-connecting-ip`. Tệ hơn nữa, nếu kẻ tấn công gọi thẳng vào `https://<REDACTED_ORIGIN_NLB_IP>` và **không gửi header `CF-Connecting-IP`**, hàm trả về `ip: 'unknown'` (`line 98`), khiến `src/lib/security/action-gateway.ts:171,321,411` và `src/app/api/media/upload/route.ts:201` (`if (... && clientIp !== 'unknown')`) **bỏ qua 100% kiểm tra giới hạn tốc độ theo IP**! Kẻ tấn công có thể vừa vượt WAF, vừa tắt sạch IP Rate-Limit, vừa giả mạo IP ký túc xá để khóa nghẽn mạng trường học hoặc đầu độc `ip_hash` trong `admin_audit_logs` và `phone_reveal_audit_log`.

#### 6.3. Kiểm Toán Phân Quyền (AuthZ / RBAC / IDOR), Đặc Quyền DB `SUPERUSER` & Rò Rỉ Dữ Liệu
- **Điểm mạnh chống IDOR cấp ứng dụng:** Toàn bộ các thao tác sửa/xóa tin, đóng combo, đọc SĐT hẹn gặp, lấy mã VietQR, chuyển trạng thái hẹn và quản trị `/admin` (`requireRole(['MODERATOR', 'ADMIN'])`) đều kiểm tra quyền sở hữu `eq(table.sellerId, user.id)` hoặc vai trò tươi từ DB ở phía Server (không chỉ ẩn nút ở UI).
- **4 Lỗ hổng Phân quyền & Rò rỉ Dữ liệu Thực tế:**
  1. **Ứng dụng Web chạy quyền `SUPERUSER` trên PostgreSQL (`deploy/oracle/docker-compose.prod.yml:18` & `env.production.template:16`):** Biến `POSTGRES_USER: campass_app` biến tài khoản runtime của Next.js thành **Bootstrap `SUPERUSER` (`rolsuper = true, rolbypassrls = true`)** kiêm chủ sở hữu mọi bảng. Mọi chính sách RLS đều bị bỏ qua hoàn toàn, và bất kỳ lỗi tiêm SQL nào cũng có thể `DROP TRIGGER` xóa sổ cái bất biến `camcoin_ledger_entries` / `admin_audit_logs` hoặc chạy lệnh hệ điều hành qua `COPY ... TO PROGRAM`. Ngoài ra bảng `public._campass_migrations` và `auth.users` chưa bật RLS, còn script `verify-supabase-postgrest-pentest.ts` chỉ kiểm tra đúng `2/25` bảng (`users`, `listings`) bằng `anonKey`.
  2. **Lộ công khai các Combo đã Đóng hoặc bị Kiểm duyệt Khóa (`CLOSED`) trên Storefront & cả 3 Route OG (`P1`):** Cả `getBundleDetailBySlug` (`src/modules/bundles/service.ts:680-685`) lẫn `getCachedBundleDetailBySlug` (`src/lib/dal/cached-storefront.ts:747-752`) đều **quên điều kiện `eq(listingBundles.status, 'ACTIVE')`** (và `setBundleStatusAsStaff` ở `admin-mutations.ts:386` cũng quên xóa tag `bundle-${slug}`). Combo đã đóng vẫn xem và tải poster QR bình thường tại `/bundles/[slug]`, `/bundles/[slug]/opengraph-image`, `/api/og/bundle/[slug]` và `/api/og/bundle-poster/[slug]`.
  3. **Rò rỉ vĩnh viễn ảnh vi phạm pháp luật trên OCI S3 khi Admin gỡ bài (`src/lib/admin/admin-mutations.ts:281, 333`):** Nhánh `REMOVE_VIOLATION` vẫn gọi hàm thế hệ cũ `await deleteImageKitFiles(fileIds)` thay vì đánh dấu `media_assets` sang `'PENDING_DELETE'` và đẩy vào Outbox `MEDIA_STORAGE_PURGE`. Trên hạ tầng Oracle S3 (`MEDIA_STORAGE_PROVIDER=oci_s3`), **0 byte ảnh vi phạm nào bị xóa khỏi bucket `campass-media`**! Chưa kể `deleteImageKitFiles` nằm ngoài `try/catch` sau khi DB đã commit: nếu ImageKit trả lỗi HTTP, hàm văng ngoại lệ bỏ qua luôn cả bước xóa cache và bước ghi nhật ký `writeAdminAuditLog` (`lines 334-347`).
  4. **Lộ thông tin cấu hình nội bộ tại `GET /api/health` (`src/app/api/health/route.ts:19, 62-91`):** Không cần `x-health-secret` vẫn trả công khai `stagingHost`, `emailMode`, `emailSender`, `mediaStorageProvider`, `clientIpSource`, và chấp nhận truyền bí mật qua query string `?token=...` dễ lộ vào access logs.

#### 6.4. Kiểm Tra Phòng Vệ XSS, Upload Decompression Bomb & Tuân Thủ Luật BVDLCN 2025 (PDPL)
- **Phòng vệ XSS tốt:** Toàn bộ `257` tệp nguồn có **`0` lần dùng `dangerouslySetInnerHTML` hay `.innerHTML`**; mã SVG QR/VietQR đều nhúng an toàn qua thẻ `<img src="data:image/svg+xml;charset=utf-8,..." />` (context cô lập không thực thi script). Lưu ý nhỏ: CSP trong `next.config.ts:22-25, 111-120` bị đóng băng cứng vào `.next/routes-manifest.json` tại thời điểm `next build` (nếu build không truyền URL `https://`, CSP sẽ dính `'unsafe-eval'`).
- **Lỗ hổng Bom Giải Nén Ảnh WebP (`WebP Pixel-Flood / Decompression Bomb`) gây OOM Server (`src/modules/media/webp-riff-sanitizer.ts:67-97, 190-238`):** Bộ lọc RIFF kiểm tra dung lượng `<= 512 KB` rất chặt chống tràn số nguyên, nhưng **không kiểm tra trần `width`, `height` hay tổng số điểm ảnh `width * height`** (cho phép khung ảnh VP8L `16.383 × 16.383 = 268 Megapixels` tốn `> 1 GB RAM` RGBA khi giải mã dù file nén chỉ `< 40 KB`), đồng thời dùng cơ chế **denylist** (chỉ cắt `EXIF`/`XMP `, cho lọt qua các chunk ảnh động `ANIM`/`ANMF` hàng nghìn khung hình và `ICCP`). Khi kẻ tấn công gắn 8 ảnh bomb này vào 1 Combo rồi gọi liên tục endpoint công khai không rate-limit `GET /api/og/bundle-poster/[slug]` (trên OCI S3 không có proxy thu nhỏ ảnh như ImageKit), trình dựng ảnh Satori/resvg sẽ giải mã cả 8 tấm cùng lúc và đánh sập `campass-web` vì tràn bộ nhớ (`OOM-Kill`).
- **4 Vi Phạm Tuân Thủ Pháp Lý (Luật Bảo Vệ Dữ Liệu Cá Nhân 2025 & Nghị Định 147/2024):**
  1. **Khai báo sai lệch danh sách nhà xử lý dữ liệu xuyên biên giới (`/privacy/page.tsx:15-52, 115`):** Khẳng định *"chỉ kết nối đúng 6 đối tác"* cũ của v4.1 (Cloudflare, Vercel, Supabase, ImageKit, Brevo, Sentry), **che giấu 4 đối tác đang nhận dữ liệu thật ở v5.1**: **Oracle Cloud Singapore** (giữ toàn bộ DB & ảnh), **Google Gemini AI** (nhận ảnh chụp phòng/đồ vật còn nguyên tọa độ EXIF GPS ở `/api/listings/analyze-photo`), **Telegram** (nhận tên, nội dung tin nhắn chat) và **Resend**.
  2. **Không công bố thu thập/lưu trữ dữ liệu tài chính nhạy cảm:** Thu thập và lưu `bank_bin`, `bank_account_encrypted`, `bank_account_holder_name` và nhúng STK giải mã vào mã QR cho người mua quét nhưng hoàn toàn không đề cập trong `/privacy` hay `/terms`.
  3. **Ghi đè hỏng địa chỉ Email tiếp nhận yêu cầu pháp lý (`src/lib/domain.ts:35-43`):** Hàm `resolvePublicSupportEmail()` tự động đổi mọi email đuôi `.dpdns.org` thành **`support@campass.vn`** (tên miền dự án chưa sở hữu!), làm hỏng toàn bộ liên kết khiếu nại/yêu cầu xóa dữ liệu trên `/privacy:172`, `/terms:145`, `/safety:116`.
  4. **Xóa dữ liệu cá nhân không triệt để (`eraseAccountPiiInDatabase`):** Bỏ sót `notification_channels` (Telegram `chat_id` + khóa Web Push), `date_of_birth`, `wanted_requests`, `giveaway_claims`, `messages.content`, cắt cụt `.limit(100)`, và giữ cache ảnh đã xóa trên Cloudflare Edge suốt `1 năm` (`max-age=31536000, immutable` ở `storage.ts:164`) mà không gọi API Purge Cache.

---

### TẦNG 7: Nợ Kỹ Thuật & "Di Chứng AI-Coding" (Tech Debt & Code Hygiene)

#### 7.1. Truy Quét 8 Cụm Logic Trùng Lặp Đa Thế Hệ (Multi-Session AI Duplicate Logic)
1. **3 cơ chế Sao lưu & Phục hồi Thảm họa không đọc được nhau:** `scripts/backup-encrypted-snapshot.ts` (Node `AES-256-GCM` JSON chỉ lấy **15 bảng cũ**, không có script restore) vs `deploy/oracle/cron-outbox-and-backup.sh` (`pg_dump -Fc` + OpenSSL `aes-256-cbc` `.dump.enc`) vs `scripts/dr-restore-drill.ts` + `.github/workflows/weekly-backup.yml` (`gpg --decrypt` `.dump.gpg`).
2. **2 mô-đun AI phân tích ảnh Gemini riêng biệt:** `src/lib/media/analyze-photo.ts` (cho tin lẻ, thiếu circuit breaker, thiếu lọc SĐT/URL đầu ra, không bóc EXIF) vs `src/modules/ai/snap-to-bundle.ts` (cho Combo, có circuit breaker & bộ lọc đầy đủ).
3. **2 trình gửi thông báo nhắc hẹn 2 giờ gây bắn đúp Email:** `src/services/reminder.service.ts` (khử trùng trên bảng `rate_limits`) vs `OUTBOX_TOPICS.APPOINTMENT_REMINDER_2H` trong `src/modules/outbox/dispatcher.ts:251` (khử trùng trên `outbox_events`). Khi Admin bấm nút bảo trì trong vòng 2h trước giờ hẹn, sinh viên bị nhận **2 email nhắc hẹn trùng nhau**.
4. **3 hàm tạo văn bản tìm kiếm không dấu khác nhau:** `buildListingSearchText` (`src/lib/utils.ts` dùng cho Combo) vs `buildNormalizedListingSearchText` (`src/lib/search/normalize-vi.ts` dùng cho tin lẻ) vs `expandHanoiSearchQuery` (`src/modules/search/hanoi-slang-dictionary.ts` dùng cho Wanted & Search).
5. **2 pipeline xóa tệp Media:** `deleteImageKitFiles` (`src/services/imagekit.service.ts`) vs `MediaStorageAdapter` + Outbox (`src/modules/media/storage.ts`).
6. **2 hệ thống theo dõi tin nhắn chưa đọc & preview hội thoại:** Cột DB `conversations.unread_count_*` / `last_message_preview` vs `localStorage` (`src/lib/chat-read-state.ts`) + truy vấn `SELECT DISTINCT ON` (`messaging/service.ts:504`).
7. **2 bản sao câu lệnh truy vấn chi tiết Combo & Hồ sơ công khai:** Viết lặp gần như nguyên văn giữa `src/modules/bundles/service.ts:652,766,879` / `src/modules/trust/service.ts:173` và `src/lib/dal/cached-storefront.ts:247,708,839,879` (cùng mắc chung lỗi quên lọc `status = 'ACTIVE'` và lỗi cắt cụt `.limit(100)` / `.limit(120)`!).
8. **2 bộ chạy SQL Migration riêng rẽ:** `src/db/migrate-runner.ts` (TypeScript) và `deploy/oracle/run-migrations.mjs` (ESM độc lập).

#### 7.2. Kiểm Kê Toàn Bộ Dead Code, Tệp Mồ Côi, Export Mồ Côi & Cột DB Chết
- **Tệp nguồn & Route mồ côi (`0` người gọi trong ứng dụng):**
  - `src/components/layout/InAppWebViewBanner.tsx` (shim 4 dòng, `0` import).
  - `src/components/ui/separator.tsx` (`0` import).
  - `src/db/migrations/cron.sql` & `src/db/views/analytics.sql` (không được bất kỳ migration runner nào đọc; `cron.sql` còn chứa lỗi Deadlock cũ).
  - `src/app/api/upload/imagekit-auth/route.ts` (endpoint đã khóa cứng trả `410 Gone`, `0` caller trong `src/`).
- **Server Actions mồ côi (`0` UI caller trong `src/`):**
  - `respondPriceOfferAction` (`src/actions/listing.actions.ts:234`)
  - `markConversationReadAction` (`src/actions/chat.actions.ts:64`)
  - `listMyConversationsPreviewAction` (`src/actions/chat.actions.ts:103`)
  - `startConversationForListingAction` (`src/actions/chat.actions.ts:117`)
- **Hàm Domain / DAL / Utility mồ côi (`0` caller trong `src/`):**
  - `getCachedDistrictActiveCounts` (`src/lib/dal/cached-storefront.ts:515`)
  - `rotateEncryptedPayload` (`src/lib/crypto.ts:156`)
  - `updateUserAvatarForUser` (`src/modules/identity/service.ts:439`)
  - `applyLateCancelMannerTempPenaltyInTx` & `applyLateCancelMannerTempPenalty` (`src/modules/trust/manner-temp.ts:590,649`)
  - `cleanupStaleStagedMediaAssets` (`src/modules/media/service.ts:582`), `createImageKitUploadSignature` (`src/services/imagekit.service.ts:29`)
  - `MAX_IMAGE_DIMENSION_PX`, `calculateResizedDimensions`, `isHeicFile` (`src/components/upload/ImageUploader.tsx:26-43` — chỉ giữ để chiều lòng tệp test cũ `phase4-moderation-and-media.test.ts`!).
- **Cột DB & Trạng thái Enum chết:**
  - `listings.views_count` (luôn bằng `0`, không bao giờ được cộng).
  - `conversations.last_message_preview` & `conversations.last_message_sender_id` (chỉ ghi, không bao giờ được đọc).
  - `WantedPitchStatus`: `'ACCEPTED'` và `'DECLINED'` (`src/db/schema.ts:888` — không có hàm nào chuyển sang 2 trạng thái này).
  - `MessageType`: `'PRICE_OFFER'` (`src/db/schema.ts:68` — không kết nối với bảng `price_offers`).

#### 7.3. Kiểm Toán Type Safety & Tính Nhất Quán Quy Ước Mã Nguồn
- **Type Safety cực kỳ kỷ luật:** `0` từ khóa `any`, `0` `@ts-ignore` / `@ts-nocheck` / `@ts-expect-error` trên toàn bộ `257` tệp `src/`. Chỉ có đúng **7 vị trí ép kiểu `as unknown`** có chủ đích: `2` vị trí hợp nhất kiểu trả về Dual-Driver Drizzle (`drizzlePglite` vs `drizzlePostgres` tại `src/db/index.ts:243,257`) và `5` vị trí bọc `JSON.parse(...) as unknown` trước khi đưa vào Zod schema (`SavedItemsContext.tsx:45`, `chat-read-state.ts:13`, `analyze-photo.ts:133`, `snap-to-bundle.ts:368,374`, `search.service.ts:178`).
- **Sự bất nhất quy ước xuyên phiên:** Trộn lẫn 3 phong cách truy cập dữ liệu trên RSC (`requireUser()` của DAL mới vs `getAuthenticatedIdentity() + getCurrentUserProfile()` cũ vs viết thẳng `db.select()` trong `page.tsx`); trộn lẫn `nuqs` (4 tệp) với `new URLSearchParams() + router.push` thủ công (2 tệp); gọi chồng chéo cả `invalidateListingCaches` (trong Service) lẫn `updateStorefrontCacheTags` (trong Action) trên cùng một thao tác ghi.

---

### TẦNG 8: Hiệu Năng, Testing, Observability & Độ Sẵn Sàng Production

#### 8.1. Chiến Lược Caching Hiện Tại (Next.js 16 `'use cache'`, CDN & In-Memory)
- Ứng dụng đã áp dụng kiến trúc `'use cache'` + `cacheLife` + `cacheTag` mới của Next.js 16 trong `src/lib/dal/cached-storefront.ts` (cache 128 MB RAM trên container standalone) kết hợp `updateTag()` cho Read-Your-Own-Writes trong Server Actions và Cloudflare CDN 1 năm cho ảnh tĩnh.
- **4 Điểm nghẽn làm suy giảm hiệu quả Caching:**
  1. Lệnh `"build": "next build --webpack"` (`package.json:8`) làm mất khả năng băm theo thân hàm của Turbopack cho `'use cache'`, khiến **100% cache bị xóa sạch mỗi lần deploy bản mới**.
  2. Trang `/book-swap` (`book-swap/page.tsx:41`) và `/wanted` (`wanted/page.tsx:41`) gọi `await getOptionalUser()` (`cookies()`) ở đầu hàm trước khi truy vấn danh sách công khai → biến toàn bộ lưu lượng khách vãng lai thành dynamic render đánh thẳng xuống Postgres.
  3. Trang `/items/[slug]/page.tsx:505-526` chạy waterfall tuần tự (đợi tải xong chi tiết tin rồi mới gọi `getCachedListingRelatedItems`), và cả 3 trang động `[slug]` / `[username]` đều thiếu `generateStaticParams`.
  4. Khi khóa tài khoản hoặc xóa tài khoản (`admin-mutations.ts:766`, `identity/service.ts:890`), hàm `invalidateListingCaches()` được gọi không tham số nên **không xóa các cache tag `listing-*`, `bundle-*`, `profile-*`**, đồng thời header OG `stale-while-revalidate=604800` giữ ảnh thẻ cũ trên biên CDN tới 7 ngày.

#### 8.2. Thực Trạng Automated Testing: Sâu Ở Tầng SQL PGlite, Mù Ở Tầng Giao Diện & Thủng Ở CI
- **Điểm mạnh thực chất:** `26 / 32` tệp Vitest khởi chạy PostgreSQL WASM (`PGlite`) có thật `pg_trgm`, `unaccent`, Triggers và RLS (`SET LOCAL ROLE authenticated`), kiểm thử đua tranh `Promise.all` 30 luồng OTP và 20 luồng giành đồ `0đ` rất nghiêm túc (chỉ có 2 tệp dùng `fs.readFileSync` quét chuỗi tĩnh).
- **4 Lỗ hổng Chí mạng của Hệ thống Kiểm thử & CI:**
  1. **Bộ test hiện tại ĐANG ĐỎ (`1 failed / 130 tests`)** vì lỗi ngày cứng `2026-12-15` trong `tests/phase-e4-notifications-and-flashdrop.test.ts:439`.
  2. **`.github/workflows/ci.yml:68,71` bỏ sót 59 test suites quan trọng nhất trên mọi Pull Request:** `ci.yml` chỉ gọi `pnpm test:unit` (`tests/unit`) và `pnpm test:integration` (`tests/integration`), bỏ qua hoàn toàn **10 tệp `tests/phase*.test.ts` (`5.982` LOC)** nằm ở thư mục gốc `tests/`, bỏ qua `pnpm verify:security-ast`, bỏ qua Playwright E2E, dùng `pnpm install --frozen-lockfile || pnpm install` (vô hiệu hóa khóa lockfile!) và chạy trên `node-version: '26'`.
  3. **`0` bài kiểm thử React Component (`0 / 85` tệp `.tsx`):** Vitest chỉ cấu hình `environment: 'node'`, không có `@testing-library/react`. Kết hợp với việc `scripts/run-e2e.mjs` tắt `TURNSTILE_SECRET_KEY`, cả **2 lỗi P0 chặn 100% đặt lịch hẹn (`MeetupProposalSheet`) và upload ảnh thứ 2 (`ImageUploader`)** đều lọt lưới 100% các bài test!
  4. **Workflow `deploy-oracle.yml:132-173` vừa kẹt mạng vừa nuốt lỗi:** Chạy `ssh` trực tiếp từ GitHub Runner vào cổng 22 (mâu thuẫn với `network.tf:87-97` chỉ mở cổng 22 cho mạng nội bộ VCN/Bastion), và vòng lặp kiểm tra healthcheck 15 lần (`lines 162-170`) **không có `exit 1` khi thất bại**, vẫn báo deploy xanh kể cả khi container `web` crash liên tục!

#### 8.3. Hệ Thống Logging, Monitoring & Observability
- **Điểm tốt:** `src/lib/sentry.ts` khóa chặt thu thập PII mặc định của Sentry v11 và lọc regex SĐT Việt Nam, email, chuỗi mã hóa `v1:`/`v2:` trước khi gửi sự kiện; có bảng `admin_audit_logs` bất biến và `phone_reveal_audit_log` (dù bị cắt vòng tròn ở 20 lượt mở gần nhất tại `appointment.service.ts:58,1171`).
- **Điểm mù khi chạy thật trên Oracle Production:**
  - Toàn bộ `17` điểm đo `metric('campass....')` dùng `@vercel/functions` bị câm hoàn toàn ngoài hạ tầng Vercel; không có structured JSON logger (như Pino) cho ứng dụng Node.js và không giới hạn `logging.options.max-size` trong `docker-compose.prod.yml` (dễ tràn ổ Boot Volume 50 GB).
  - Lỗi sập/nghẽn kết nối PostgreSQL trong mọi Server Action bị `action-gateway.ts:138-149` bắt và biến thành phản hồi `UNAUTHORIZED` mà **không gọi `captureServerException`**.
  - Container giám sát `campass-uptime-kuma` (`docker-compose.prod.yml:145`) được đặt nằm chung trên chính máy ảo ARM cần giám sát (`variables.tf:74` tắt máy AMD Monitor mặc định) → máy ARM sập hoặc đứt mạng là trang trạng thái và cảnh báo chết theo cùng lúc.

#### 8.4. Dự Báo Điểm Gãy Hệ Thống (System Breaking Points: `100` → `1.000` → `10.000` → `100.000` CCU)

| Mốc tải đồng thời (CCU) | Thành phần gãy đầu tiên | Cơ chế sập cụ thể trong mã nguồn hiện tại |
| :--- | :--- | :--- |
| **Ngay ngày đầu ra mắt (`1–50` CCU)** | **Đặt hẹn, Upload đa ảnh & Chat Realtime** | (1) `MeetupProposalSheet.tsx` thiếu Turnstile trả `403` cho 100% đơn hẹn; (2) `ImageUploader.tsx` trả `403` từ ảnh thứ 2; (3) Chat trên Oracle ARM câm lặng vì lắng nghe nhầm Supabase Cloud WAL và tắt polling 5s; (4) `wishlist.service.ts` bỏ lọt thông báo từ bản ghi thứ 51; (5) `/bundles` hiển thị combo mới 0 món khi tổng số món vượt 120. |
| **`500 – 1.500` CCU** | **OCI Email Quota, Băng thông Di động & Hàng đợi Outbox** | (1) Hạn mức miễn phí `3.000 email/tháng` (~100 thư/ngày) của OCI Email Delivery cạn sạch chỉ sau vài chục lượt đăng ký `.edu.vn` + chat; (2) `nodemailer` không dùng connection pool mở/đóng TCP+STARTTLS từng thư làm nghẽn chu kỳ cron 1 phút của `outbox`; (3) `getOptimizedImageKitUrl` trả ảnh gốc 1280px trên `oci_s3` làm nghẽn băng thông 4G của sinh viên; (4) `pg_dump -Z9` vượt ngưỡng `statement_timeout = 15000` (15s) làm hỏng toàn bộ bản sao lưu đêm. |
| **`3.000 – 10.000` CCU** | **Cạn kiệt Pool Kết nối PostgreSQL (`max: 10`) & Nút cổ chai Bảng `rate_limits`** | (1) `src/db/index.ts:250` chỉ mở `max: 10` kết nối từ Node.js tới Postgres, nhưng mỗi Server Action thực hiện **2 transaction khóa ghi `SELECT FOR UPDATE` trên bảng `rate_limits`** (`action-gateway.ts:158-184`) + 1 truy vấn `requireUser()` + 1 transaction nghiệp vụ → chỉ cần ~150–250 thao tác bấm đồng thời/giây là hàng đợi 10 kết nối nghẽn cứng, và `action-gateway.ts:145` biến toàn bộ lỗi chờ pool thành làn sóng báo lỗi giả `401 Vui lòng đăng nhập`! (2) Các trang `/book-swap`, `/wanted`, `/api/search/quick` không cache đánh sập 2 vCPU ARM bằng truy vấn `ILIKE` + sort trên bảng nối `users`. |
| **`10.000 – 100.000` CCU** | **Sập OOM Máy chủ Đơn Nút ARM `12 GB`, Deadlock `40P01` & Satori CPU Starvation** | (1) Một container Next.js đơn lẻ (`--max-old-space-size=3072`) gánh cả SSR, Server Actions, nén/lọc binary WebP RIFF lẫn dựng ảnh PNG Satori `1080x1350` sẽ cháy sạch 2 nhân ARM và bị Linux OOM-Killer giết (đặc biệt nếu `postgres` chạm ngưỡng `100 connections × 16MB work_mem` vượt `4G`); (2) Xung đột thứ tự khóa `users ↔ listings ↔ meetup_appointments` gây bão Deadlock `40P01`; (3) Bảng `outbox_events` và `rate_limits` phình hàng chục triệu tuple chết làm suy thoái autovacuum và IOPS trên Block Volume 100 GB. |

---

## PHẦN 4: MA TRẬN RỦI RO & LỖI HỆ THỐNG (PRIORITIZED RISK MATRIX `P0` → `P3`)

### 4.1. Nhóm `P0` — Chí Mạng (Critical Production Blockers: Bảo mật, Mất dữ liệu, Đứt gãy Luồng Cốt lõi)

| Mã | Phân hệ | Bằng chứng mã nguồn (`file:line`) | Mô tả lỗi & Hậu quả thực tế | Hướng khắc phục kỹ thuật dứt điểm |
| :- | :--- | :--- | :--- | :--- |
| **P0-01** | Đặt lịch hẹn / Turnstile | `src/actions/appointment.actions.ts:80-81`<br>`src/components/appointments/MeetupProposalSheet.tsx:119-126` | Action bật `requireTurnstile: true` nhưng Drawer đặt hẹn chính không gắn `<TurnstileWidget />` → **100% lượt đặt hẹn, chốt trả giá và chốt đồ `0đ` bị chặn `403 FORBIDDEN` trên Production**. | Nhúng `<TurnstileWidget />` vào `MeetupProposalSheet.tsx`, truyền `turnstileToken` và gọi `reset()` mỗi khi submit thất bại. |
| **P0-02** | Upload ảnh / Turnstile | `src/app/api/media/upload/route.ts:161-176`<br>`src/components/upload/ImageUploader.tsx:73,95,137`<br>`src/components/security/TurnstileWidget.tsx:61-138` | Token Turnstile chỉ dùng được 1 lần nhưng vòng lặp tải lô `2–5` ảnh gửi lại cùng 1 token cũ, và widget không có hàm `reset()` → **100% lỗi `403` từ tấm ảnh thứ 2 hoặc khi gửi lại form**. | Cấp `forwardRef` (`reset()`) cho `TurnstileWidget`; đổi cơ chế `/api/media/upload` xác thực bằng phiên đăng nhập + rate-limit chặt theo `user.id` (hoặc cấp upload-ticket ngắn hạn 5 phút sau 1 lần giải Turnstile cho cả lô 5 ảnh). |
| **P0-03** | Realtime Chat Split-Brain | `src/app/(account)/messages/page.tsx:329-331`<br>`src/components/chat/RealtimeChatRoom.tsx:247-318` | Trên Oracle ARM v5.1, `supabaseRealtimeEnabled = true` lắng nghe WAL `postgres_changes` trên Supabase Cloud rỗng (tin ghi ở Docker Postgres nội bộ) và tắt luôn polling 5s → **Chat trực tuyến tê liệt 100%**. | Tách cờ `ENABLE_SUPABASE_POSTGRES_REALTIME` (chỉ bật khi `DATABASE_URL` thực sự nằm trên cùng cụm Supabase), hoặc chuyển sang **Supabase Realtime Broadcast** phát tín hiệu từ Server Action kết hợp giữ polling/SSE dự phòng. |
| **P0-04** | Biên mạng / Giả mạo IP | `infra/oci-terraform/network.tf:48-84`<br>`deploy/oracle/Caddyfile:30-75`<br>`src/lib/client-ip.ts:70-105`<br>`src/lib/security/action-gateway.ts:171,321,411` | Lộ IP gốc `<REDACTED_ORIGIN_NLB_IP>` & OCID trong Git, mở `80/443` `0.0.0.0/0`, thiếu Cloudflare mTLS, tin mù quáng `CF-Connecting-IP` và **tắt sạch IP Rate-Limit khi `clientIp === 'unknown'`**. | Khóa Security List `80/443` chỉ nhận 15 dải CIDR Cloudflare + VCN `10.0.0.0/16`; bỏ `assign_public_ip` trên ARM VM; bật Cloudflare Authenticated Origin Pulls (mTLS) ở Caddy; áp bucket chung nghiêm ngặt khi `clientIp === 'unknown'`; xoay IP NLB & xóa OCID khỏi Git. |
| **P0-05** | PostgreSQL `SUPERUSER` | `deploy/oracle/docker-compose.prod.yml:18`<br>`deploy/oracle/env.production.template:16` | Next.js chạy dưới tài khoản `campass_app` là Bootstrap `SUPERUSER` + chủ bảng → vô hiệu hóa mọi RLS và cho phép xóa Trigger sổ cái bất biến nếu có lỗ hổng truy vấn. | Tách 2 role: `campass_migrator` (`NOSUPERUSER`, sở hữu bảng để chạy migration) và `campass_runtime` (`NOSUPERUSER NOBYPASSRLS`, bị `REVOKE UPDATE, DELETE` trên `camcoin_ledger_entries` & `admin_audit_logs`). |
| **P0-06** | Mất Cron Hủy hẹn & Dọn rác | `deploy/oracle/docker-compose.prod.yml:12,135`<br>`src/db/migrations/0004_phase9_cron_and_views.sql:139` | `postgres:16-alpine` không có `pg_cron` và `campass-cron-worker` không gọi hàm dọn dẹp → **lịch hẹn treo (kèm cọc CamCoin), OTP cũ và `rate_limits` không bao giờ tự hết hạn/dọn rác trên Oracle Prod**. | Mở rộng endpoint `/api/internal/cron/outbox` (hoặc thêm lịch `*/15 * * * *` và `0 2 * * *` trong `campass-cron-worker`) gọi thực thi `campass_expire_stale_appointments()` và hàm dọn rác mở rộng cho cả 25 bảng. |
| **P0-07** | Timeout giết Backup Đêm | `deploy/oracle/postgres/postgresql.conf:47`<br>`deploy/oracle/cron-outbox-and-backup.sh:47`<br>`deploy/oracle/run-migrations.mjs:60` | `statement_timeout = 15000` (15s) áp toàn cụm sẽ cắt đứt lệnh `COPY` của `pg_dump --compress=9` và các migration lớn ngay khi dữ liệu vượt vài trăm MB. | Giữ `15s` cho role `campass_runtime`, nhưng đặt `PGOPTIONS="-c statement_timeout=0"` trong `cron-outbox-and-backup.sh` và `SET statement_timeout = 0` đầu phiên `run-migrations.mjs`. |
| **P0-08** | 3 Chuẩn Backup/DR Vỡ Nhau | `deploy/oracle/cron-outbox-and-backup.sh:52`<br>`deploy/oracle/oci-s3-upload.mjs:25-30,47`<br>`scripts/dr-restore-drill.ts:34,138`<br>`scripts/backup-encrypted-snapshot.ts:18-34` | Backup đêm dùng OpenSSL `aes-256-cbc` (không xác thực MAC), script diễn tập DR lại đòi `gpg --decrypt`, uploader S3 đọc toàn file vào RAM `512MB` và `exit 0` giả khi thiếu bucket, còn snapshot TS chỉ lấy 15/25 bảng. | Thống nhất **1 chuẩn duy nhất**: `pg_dump -Fc` + mã hóa có xác thực (`age` hoặc `gpg --batch --cipher-algo AES256` với khóa riêng `BACKUP_ENCRYPTION_KEY`), stream multipart lên OCI S3, `exit 1` khi thiếu cấu hình, và cập nhật `dr-restore-drill.ts` kiểm chứng đúng file `.dump` chuẩn này trên đủ 25 bảng. |
| **P0-09** | Admin Gỡ Vi Phạm Rò Ảnh S3 | `src/lib/admin/admin-mutations.ts:281,333` | `moderateListingAsStaff` (`REMOVE_VIOLATION`) gọi hàm cũ `deleteImageKitFiles` ngoài transaction → **không xóa ảnh cấm trên OCI S3**, và nếu lỗi HTTP sẽ làm mất bước xóa cache + mất ghi `admin_audit_logs`. | Chuyển vào trong transaction: cập nhật `media_assets.status = 'PENDING_DELETE'` và đẩy `OUTBOX_TOPICS.MEDIA_STORAGE_PURGE` giống luồng `deleteMyListingForUser`. |
| **P0-10** | Tuân thủ Luật BVDLCN 2025 | `src/app/(storefront)/privacy/page.tsx:15-52,158-175`<br>`src/lib/domain.ts:35-43`<br>`src/modules/identity/service.ts:584-899` | `/privacy` giấu 4 nhà xử lý nước ngoài (Oracle, Gemini, Telegram, Resend) + giấu việc lưu STK ngân hàng VietQR; đổi email hỗ trợ sang miền không sở hữu `support@campass.vn`; xóa tài khoản bỏ sót `notification_channels` (Telegram ID), `wanted_requests`, `giveaway_claims`. | Cập nhật trung thực bảng đối tác hạ tầng & dữ liệu STK VietQR trên `/privacy` và `/terms`; bỏ dòng ép `support@campass.vn` trong `domain.ts`; bổ sung xóa sạch `notification_channels`, đóng `wanted_requests`/`price_offers`, nhả `giveaway_claims`, bỏ trần `.limit(100)` và gọi Cloudflare Cache Purge khi xóa tài khoản. |
| **P0-11** | CI/CD Đỏ, Thủng Test & Kẹt SSH | `.github/workflows/ci.yml:50,54,68,71`<br>`.github/workflows/deploy-oracle.yml:132-173`<br>`tests/phase-e4-notifications-and-flashdrop.test.ts:439` | `pnpm test` đang **FAIL (`exit 1`)** vì ngày cứng `2026-12-15`; `ci.yml` bỏ sót cả 10 tệp `tests/phase*.test.ts` (59 suites) trên PR; `deploy-oracle.yml` SSH thẳng port 22 (bị Terraform chặn) và vòng lặp healthcheck 15 lần không `exit 1` khi lỗi. | Sửa `t0` trong `phase-e4` thành mốc thời gian tương đối sau `listingEmail.createdAt`; đổi `ci.yml` sang `Node 22`, khóa cứng `--frozen-lockfile`, chạy `pnpm verify:security-ast` + `pnpm test`; sửa `deploy-oracle.yml` đi qua OCI Bastion tunnel và `exit 1` ngay khi container không healthy. |
| **P0-12** | Cắt Cụt Dữ Liệu Combo Công Khai | `src/lib/dal/cached-storefront.ts:254-315`<br>`src/modules/bundles/service.ts:773-836` | Tải 50 Combo mới nhất nhưng truy vấn món con chung chỉ `.limit(120)` theo thứ tự cũ → **mọi Combo mới từ thứ ~15 trở đi hiển thị 0 món, 0đ, trắng ảnh trên `/bundles`**. | Bỏ `.limit(120)` cắt ngang hoặc dùng `LATERAL` / tổng hợp `COUNT` & `SUM` dưới SQL kết hợp lấy top 4 ảnh preview mỗi combo bằng hàm cửa sổ `ROW_NUMBER() OVER (PARTITION BY bundle_id ...) <= 4`. |

---

### 4.2. Nhóm `P1` — Nghiêm Trọng (Architectural Flaws: Deadlocks, Lệch Trạng thái, Nghẽn Hiệu năng, Lộ dữ liệu)

| Mã | Phân hệ | Bằng chứng mã nguồn (`file:line`) | Vấn đề kiến trúc & Giải pháp |
| :- | :--- | :--- | :--- |
| **P1-01** | Action Gateway Observability | `src/lib/security/action-gateway.ts:138-149` | Mọi lỗi sập/nghẽn kết nối PostgreSQL khi chạy `requireUser()` bị nuốt thành lỗi `UNAUTHORIZED` không gửi Sentry. **Fix:** Chỉ trả `401/403` khi `isDalAuthorizationError(authErr)`, còn lại phải `throw authErr` xuống `catch` ngoài để log Sentry và trả `INTERNAL_ERROR`. |
| **P1-02** | Price Offers Ngõ Cụt | `src/modules/catalog/offers.ts:78-328`<br>`src/actions/listing.actions.ts:234` | `respondPriceOfferAction` có `0` caller trên UI; người bán không thể xem/duyệt lời trả giá `PENDING`, người mua F5 là mất giá `AUTO_ACCEPTED`, và `createAppointmentInDatabase` không đối chiếu bảng `price_offers`. **Fix:** Tích hợp thẻ trả giá trực tiếp vào phòng chat `RealtimeChatRoom` + đối chiếu `price_offers` đã duyệt khi tạo lịch hẹn. |
| **P1-03** | Zombie `RESERVED` Đồ `0đ` | `src/modules/catalog/giveaway-flash.ts:366-425`<br>`src/services/appointment.service.ts:660-672`<br>`0007_...sql:113-121` | Hủy hoặc hết hạn 24h trên lịch hẹn `PENDING_ACCEPT` được chuyển tiếp từ giữ suất `0đ` làm món đồ kẹt chết ở `listings.status = 'RESERVED'`. **Fix:** Khi hủy/expire `PENDING_ACCEPT`, nếu `listing.isGiveaway && listing.status === 'RESERVED'` và không có lịch `CONFIRMED_RESERVED` nào khác thì mở lại `listings.status = 'ACTIVE'`. |
| **P1-04** | Xung đột 2 Mã 6 Số & Thiếu Nút Bùng Hẹn | `src/modules/appointments/qr-handshake.ts:436-460`<br>`src/services/appointment.service.ts:755-785,1280-1292`<br>`src/components/appointments/AppointmentActionPanel.tsx:60-66` | Hiển thị cùng lúc 2 mã 6 số khác nhau đụng chung cột khóa `pinFailedAttempts`; lộ PIN tĩnh trước `T-2h`; thiếu nút `FLAG_NO_SHOW` trên UI. **Fix:** Hợp nhất về **1 giao thức duy nhất** (QR + mã 6 số của Handshake trong khung `T-2h`) và bổ sung nút báo bùng hẹn sau giờ hẹn. |
| **P1-05** | 4 Kịch Bản Deadlock `40P01` | `src/services/appointment.service.ts:431,452,870`<br>`src/services/camcoin.service.ts:113-128`<br>`src/lib/admin/admin-mutations.ts:624,699`<br>`0007_...sql:123-196` | Đảo thứ tự khóa liên bảng (`users` ↔ `listings` ↔ `meetup_appointments`) và `UPDATE users WHERE seller OR buyer` không sắp xếp UUID. **Fix:** Áp hiến pháp khóa toàn cục cố định **`meetup_appointments` → `listings` → `users` (sắp xếp UUID tăng dần)** ở mọi transaction và tách mỗi lịch hẹn hết hạn thành 1 sub-batch nhỏ. |
| **P1-06** | Wishlist Cắt Ngầm 50 Dòng | `src/services/wishlist.service.ts:54-103` | `LIMIT 50` không `ORDER BY` rồi lọc từ khóa trong JS bỏ đói 100% wishlist từ dòng 51. **Fix:** Đẩy điều kiện lọc `district`, `max_price_vnd`, `course_code` và `ILIKE` xuống thẳng câu lệnh SQL có Index + quét phân trang theo con trỏ `id`. |
| **P1-07** | Rate Limiter Race & Đốt Pool | `src/lib/rate-limit.ts:32-83`<br>`src/lib/security/action-gateway.ts:154-194`<br>`src/db/index.ts:250` | Chạy 2 transaction trước cả bước kiểm chứng Zod và bị lỗi Lost-Update reset `count = 1` khi đua khóa mới trên pool `max: 10`. **Fix:** Đưa `schema.safeParse` lên **trước** bước Rate-Limit; gộp Rate-Limit thành **1 câu Upsert nguyên tử không cần `SELECT FOR UPDATE`** (`INSERT ... ON CONFLICT (key) DO UPDATE SET count = CASE WHEN rate_limits.reset_at <= EXCLUDED.reset_at THEN 1 ELSE rate_limits.count + 1 END ... RETURNING count, reset_at`). |
| **P1-08** | Lộ Công Khai Combo `CLOSED` | `src/modules/bundles/service.ts:680-685`<br>`src/lib/dal/cached-storefront.ts:747-752`<br>`src/lib/admin/admin-mutations.ts:386` | Không lọc `eq(listingBundles.status, 'ACTIVE')` khiến Combo đã đóng/bị khóa vẫn xem được trên web và 3 route ảnh OG. **Fix:** Lọc cứng `status = 'ACTIVE'` cho khách công khai (chỉ chủ sở hữu/Staff mới xem được bản đóng ở trang quản lý) và truyền `{ bundleSlug }` khi xóa cache. |
| **P1-09** | WebP Decompression Bomb OOM | `src/modules/media/webp-riff-sanitizer.ts:67-97,190-238`<br>`src/app/api/og/bundle-poster/[slug]/route.tsx` | Không giới hạn chiều rộng/cao pixel (`16383x16383`) và cho lọt chunk `ANIM`/`ANMF`, gây tràn RAM Satori khi gọi route poster không rate-limit. **Fix:** Khóa trần `width <= 2560 && height <= 2560 && width * height <= 6_553_600`, chuyển sang **allowlist** FourCC (`'VP8 '`, `'VP8L'`, `'VP8X'`, `'ALPH'`), bắt buộc có chunk bitstream ảnh, và gắn rate-limit cho `/api/og/**`. |
| **P1-10** | Lệch `schema.ts` vs SQL & Lỗ Hổng `seed.ts` | `src/db/schema.ts` vs `src/db/migrations/0001..0012.sql`<br>`src/db/seed.ts:346-384`<br>`src/db/migrate-runner.ts:105` | Hơn 15 điểm lệch FK/Index/CHECK; `migrate-runner` không bọc transaction + `pg_advisory_lock`; `seed.ts` có thể chèn `campass_admin` vào Prod tự host. **Fix:** Đồng bộ 100% `schema.ts` khớp SQL; chặn cứng `seed.ts` nếu `NODE_ENV === 'production'` trừ khi có cờ `CONFIRM_PROD_SEED=1`; bọc mỗi file migration trong transaction + `pg_advisory_lock`. |
| **P1-11** | Ghi DB Trên HTTP `GET` & Unread Split-Brain | `src/app/(account)/messages/page.tsx:94-105`<br>`src/components/chat/RealtimeChatRoom.tsx:226-233`<br>`src/components/layout/StorefrontHeaderAuthSlot.tsx:29-36` | `GET /messages?listingId=...` tự `INSERT INTO conversations`; đọc tin xong không gọi `markConversationReadAction` làm treo chấm đỏ vĩnh viễn trên thiết bị khác. **Fix:** Chỉ tạo hội thoại qua POST `startConversationForListingAction` (hoặc khi bấm gửi tin đầu tiên); gọi debounced `markConversationReadAction` để reset `unread_count_* = 0` trong DB và bỏ câu SQL đếm trùng trên Header. |
| **P1-12** | Bỏ Sót Khóa Tuổi `16–17` Trên UI | `src/components/bundles/CreateBundleForm.tsx:574,732`<br>`src/components/wanted/WantedBoardClient.tsx:284,574`<br>`src/components/listings/SellListingForm.tsx:856,881` | UI tạo Combo và Cần mua cho phép học sinh `16–17` tuổi chọn danh mục `18+`, giá `> 3 triệu` và điểm hẹn không an toàn. **Fix:** Truyền `ageTier` xuống dùng chung một hook/component lọc danh mục, trần giá `3.000.000đ` và `isMinorSafeSpot`. |
| **P1-13** | Tắt Nén Ảnh Thumbnail Trên OCI S3 | `src/lib/imagekit-url.ts:38-43` | Trên `oci_s3`, mọi thẻ danh sách tải nguyên ảnh gốc `1280px` (`200–300 KB`) thay vì thumbnail `25–35 KB`. **Fix:** Dùng Cloudflare Image Transformations (`/cdn-cgi/image/width=400,quality=75,format=webp/...`), hoặc sinh kèm bản `_thumb.webp` `400px` ngay lúc upload lên `campass-media`, hoặc dùng `next/image` có cài `sharp` chuẩn. |
| **P1-14** | OCI SMTP Không Pool & Vượt Timeout Outbox | `src/lib/email/index.ts:317-350,586-626` | Mở kết nối TCP + STARTTLS mới cho từng email với tổng timeout tới `52s`, làm treo worker Outbox `curl -m 25`. **Fix:** Dùng singleton `nodemailer` transport với `pool: true, maxConnections: 3` và gắn cứng `Promise.race` theo `AbortSignal` của Outbox. |
| **P1-15** | Turnstile Fail-Open & Placebo `/login` | `src/lib/turnstile.ts:21-26`<br>`src/lib/env.ts:103`<br>`src/components/auth/LoginForm.tsx:109,124,305` | Quên biến `TURNSTILE_SECRET_KEY` trên Prod sẽ tắt sạch chống bot âm thầm; widget trên `/login` không xác thực. **Fix:** Bắt buộc `TURNSTILE_SECRET_KEY` và `NEXT_PUBLIC_TURNSTILE_SITE_KEY` trong `env.ts` `superRefine` khi `NODE_ENV === 'production'`; truyền `captchaToken` vào Supabase Auth. |
| **P1-16** | OOM Trên Cấu Hình Hạ Cấp `6 GB` & `postgresql.conf` | `deploy/oracle/docker-compose.prod.yml:42,59,133`<br>`deploy/oracle/postgres/postgresql.conf:10-16`<br>`deploy/oracle/retry-arm-fd-sniper.sh:77` | Tổng limit container `9.375 GB` + `apk add` lúc khởi động sẽ nổ OOM ngay nếu script sniper hạ xuống máy `1 OCPU / 6 GB RAM` hoặc khi Postgres mở 100 kết nối. **Fix:** Đóng sẵn image cho `cron-worker` (bỏ `apk add` runtime), hạ `max_connections = 40`, `work_mem = 8MB`, `effective_cache_size = 2GB`, và bỏ cấu hình fallback `"1:6"` khỏi sniper script (hoặc tách tệp compose riêng cho 6GB). |

---

### 4.3. Nhóm `P2` — Nợ Kỹ Thuật & Vệ Sinh Mã Nguồn (Tech Debt, Hygiene, UX & Performance Gaps)

- **P2-01 (Hồ sơ giả đội lốt `.edu.vn`):** Gỡ bỏ hoặc tách riêng khu vực "Ví dụ minh họa" có nhãn rõ ràng cho `CURATED_FEATURED_BOOK_SENIORS` trong `src/components/books/BookSwapClient.tsx:100,427-449`, tuyệt đối không gắn huy hiệu `.edu.vn` thật lên dữ liệu giả.
- **P2-02 (Phá vỡ vòng lặp `modules` ↔ `services`):** Di chuyển dứt điểm 7 tệp `src/services/*.service.ts` và `src/lib/admin/admin-mutations.ts` vào đúng các domain `src/modules/<domain>/`, xóa 3 barrel vỏ rỗng và bật luật `boundaries/dependencies` cấm `modules` import từ `services`/`app`/`components`.
- **P2-03 (Thiếu `not-found.tsx`, `error.tsx`, `loading.tsx`):** Bổ sung `src/app/not-found.tsx`, `error.tsx` cho `(storefront)`, `(account)`, `admin`, và `loading.tsx` skeleton cho các nhánh tài khoản/quản trị.
- **P2-04 (Phá God Components > 800–1.500 LOC):** Tách `SearchFilterPanels.tsx` (dùng chung 1 thân form lọc cho cả Desktop & Mobile Drawer), `RealtimeChatRoom.tsx`, `SellListingForm.tsx`, `CreateBundleForm.tsx` (tái sử dụng `ImageUploader` & `DistrictLandmarkSelect`), `StorefrontHeaderInteractive.tsx` (mở lại nút chọn cụm trường trên mobile `< 768px`) và `WantedBoardClient.tsx` (chuyển sang `nuqs` để không mất `?q=`).
- **P2-05 (Bắn đúp Email nhắc hẹn & Bỏ qua Telegram):** Xóa `src/services/reminder.service.ts` cũ, hợp nhất 100% về Outbox; chuyển `APPOINTMENT_NOTIFY` (bổ sung cả sự kiện `CANCELLED_EARLY`) và `WISHLIST_MATCH` đi qua `routeUserNotification` để ưu tiên gửi Telegram.
- **P2-06 (Thiếu Transaction & Chia sẻ nhầm `media_assets`):** Bọc `submitListingReportForUser` và `moderateListingAsStaff` trong `db.transaction()` có `FOR UPDATE`; sửa `verifyAndAttachMediaAssetsInTx` (`src/modules/media/service.ts:299`) chỉ cho phép đính kèm ảnh `'STAGED'` hoặc ảnh `'ATTACHED'` có cùng `attachedEntityId === params.entityId`; gộp thưởng `.edu.vn` (`+1.5°C` & `+150 CC`) vào chung 1 transaction với bước xác thực OTP.
- **P2-07 (Unbounded Queries & Bảng phình vô hạn):** Thêm phân trang `.limit()` cho `getAdminModerationQueue`, `StorefrontHeaderAuthSlot` (`favorites`), `dashboard/listings`, `listMyBundles`; bổ sung index cho `listing_bundles`, `edu_otps`, `listing_wishlists(user_id)`, `favorites(listing_id)`, `wanted_requests` GIN trigram; mở rộng job dọn rác đêm xóa `outbox_events` (`PROCESSED > 14d`), hết hạn `price_offers` (>24h), `wanted_requests` (>14d) và đóng `listing_bundles` quá hạn chuyển trọ.
- **P2-08 (Tối ưu Next.js 16 `'use cache'` & Proxy Auth Refresh):** Tách `getOptionalUser()` ra khỏi phần đọc dữ liệu công khai trên `/book-swap` và `/wanted` để bật `'use cache'`; bỏ cờ `--webpack` trong `package.json:8` (nếu tương thích Sentry/font) để giữ cache xuyên các bản deploy; mở rộng `proxy.ts` làm tươi cookie Supabase nhẹ nhàng hoặc xử lý refresh ở client để tránh gọi GoTrue lặp lại mỗi trang.
- **P2-09 (Client Bundle Bloat):** Gỡ `MotionConfig` khỏi `AppProviders.tsx:4`; tách bảng tra mỏng `LANDMARK_DISTRICT_BY_SLUG` ra khỏi tệp `hanoi.ts` `23.2 KB` và tách `CURATED_FEATURED_BOOK_SENIORS` ra khỏi `academics.ts` `39.5 KB`.
- **P2-10 (Dọn sạch Thư viện & Mã chết):** Gỡ 5 gói không dùng khỏi `package.json` (`cmdk`, `@radix-ui/react-label`, `react-select`, `react-switch`, `react-separator`), chuyển `@electric-sql/pglite` sang `devDependencies`, gỡ `<Analytics />` của Vercel khi tự host Oracle, xóa `InAppWebViewBanner.tsx`, `ui/separator.tsx`, `cron.sql`, `views/analytics.sql` và xử lý cột chết `listings.views_count` / `conversations.last_message_preview`.
- **P2-11 (Lỗi Múi giờ UTC & Deep-link Wishlist):** Truyền cứng `timeZone: 'Asia/Ho_Chi_Minh'` vào toàn bộ `.toLocaleString('vi-VN')` và input hạn chuyển trọ `CreateBundleForm.tsx:112`; đọc `searchParams.district` tại `dashboard/wishlist/page.tsx`.
- **P2-12 (Xoay khóa Mã hóa `v2` & Che khóa API trong Sentry):** Bỏ `{ preferredVersion: 'v1' }` ở `identity/service.ts:142,273`, thêm `AAD` cho bản mã v2, chuyển `GEMINI_API_KEY` sang header `x-goog-api-key`, bóc EXIF trước khi gửi ảnh sang Gemini ở `analyze-photo.ts`, và thêm regex lọc `bot<id>:<token>` / `key=AIza...` trong `src/lib/sentry.ts`.
- **P2-13 (Cô lập Giám sát & Mạng Docker):** Đặt `internal: true` cho mạng `campass_internal` (tách riêng container cần ra Internet sang `campass_egress`), thêm giới hạn `max-size: "20m"` cho Docker JSON logs, và chuyển `uptime-kuma` sang máy ảo AMD Micro độc lập đúng như thiết kế.
- **P2-14 (Race Condition `SavedItemsContext` & Bấm đúp tạo bản ghi):** Khóa nút tim cho đến khi `HeaderAuthControls` hydrate xong (hoặc truyền trạng thái từ Server), và bổ sung `idempotencyKey` sinh từ client cho `createListingAction`, `createBundleAction`, `sendChatMessageAction`, `createWantedRequestAction`.

### 4.4. Nhóm `P3` — Tối Ưu Nâng Cao (Polish, Accessibility, SEO & Scale Readiness)

- **P3-01:** Chuẩn hóa WAI-ARIA `combobox`/`listbox` hỗ trợ phím mũi tên cho ô tìm kiếm nhanh trên `StorefrontHeaderInteractive.tsx` và dùng `@radix-ui/react-tabs` thay cho các tablist tự chế.
- **P3-02:** Đồng bộ tỷ lệ khung ảnh bìa giữa hướng dẫn upload (`1:1` trong `ImageUploader.tsx`) và khung hiển thị thẻ tin (`4:3` trong `ListingCard.tsx`).
- **P3-03:** Bổ sung dữ liệu có cấu trúc SEO `application/ld+json` (có escape `.replace(/</g, '\\u003c')` chống XSS) cho `/items/[slug]` và `/bundles/[slug]`.
- **P3-04:** Chuyển `phone_reveal_audit_log` từ mảng JSONB cắt vòng tròn 20 phần tử sang bảng nhật ký append-only riêng (hoặc ghi vào bảng audit chung) để không mất lịch sử khi mở khóa SĐT > 20 lần.
- **P3-05:** Bật `prepare: true` có điều kiện trong `src/db/index.ts` khi kết nối trực tiếp PostgreSQL tự host cổng `5432` (chỉ tắt `prepare: false` khi URL dùng cổng pooler `6543`) và gắn hook đóng kết nối `SIGINT`/`SIGTERM` cho `__campassPostgresClient`.
- **P3-06:** Cài đặt `pg_stat_statements` trên PostgreSQL tự host và thay thế các lời gọi `metric()` của `@vercel/functions` bằng bộ thu thập OpenTelemetry / Prometheus hoặc structured JSON logs có thể truy vấn được trên Oracle ARM.
- **P3-07:** Mở rộng `scripts/verify-supabase-postgrest-pentest.ts` kiểm tra tự động đủ 25/25 bảng với cả `anon` lẫn JWT `authenticated` thật.

---

## PHẦN 5: LỘ TRÌNH TÁI CẤU TRÚC CHIẾN LƯỢC KHÔNG GIÁN ĐOẠN (ZERO-REGRESSION REFACTORING ROADMAP)

Lộ trình dưới đây được sắp xếp theo nguyên tắc **Khóa máu chảy ở Biên & Luồng sống còn trước → Gia cố Toàn vẹn Dữ liệu & Vận hành Ngầm → Hợp nhất Nghiệp vụ & Dọn Nợ Kiến trúc → Tối ưu Quy mô lớn**, đảm bảo sau mỗi Phase hệ thống đều build xanh, pass 100% test và không làm vỡ bất kỳ tính năng nào đang chạy ổn định.

```mermaid
flowchart LR
  P1["Phase 1 (Ngày 1-3): Khẩn cấp P0 — Mở khóa Đặt hẹn/Upload/Chat, Khóa Biên Cloudflare/DB & Vá CI"]
  P2["Phase 2 (Ngày 4-7): Toàn vẹn DB, Thống nhất Backup/DR, Cron 25 Bảng & Tuân thủ PDPL 2025"]
  P3["Phase 3 (Tuần 2): Hoàn thiện Nghiệp vụ Đứt đoạn (Offers, Handshake, Flash-Drop) & Dọn Kiến trúc Module"]
  P4["Phase 4 (Tuần 3-4): Phân rã God Components, Tối ưu Thumbnail/Cache/Pool cho 10k-100k CCU"]

  P1 --> P2 --> P3 --> P4
```

### Phase 1: Cấp Cứu Chặn Đứng Lỗi P0 Trên Production & Phục Hồi Cổng CI (48–72 Giờ Đầu)
- **Mục tiêu:** Mở khóa 100% các luồng người dùng đang bị gãy cứng trên Production, bịt lỗ hổng vượt tường lửa Cloudflare/giả mạo IP và đưa bộ test/CI về trạng thái xanh trung thực.
- **Danh mục can thiệp:**
  1. **Vá ngay lỗi Turnstile chặn người dùng (`P0-01`, `P0-02`, `P1-15`):** Thêm `reset()` vào `TurnstileWidget.tsx`; gắn Turnstile vào `MeetupProposalSheet.tsx`; sửa `/api/media/upload` + `ImageUploader.tsx` / `CreateBundleForm.tsx` không bắt giải lại cùng 1 token đơn dụng cho từng tấm ảnh lẻ trong cùng phiên đăng tin; bắt buộc `TURNSTILE_SECRET_KEY` trên Production trong `env.ts` và nối `captchaToken` cho `LoginForm.tsx`.
  2. **Khôi phục Realtime Chat & Kệ Combo (`P0-03`, `P0-12`, `P1-08`):** Sửa điều kiện `supabaseRealtimeEnabled` trong `messages/page.tsx` để bật lại cơ chế đồng bộ delta/SSE hoặc Realtime Broadcast khi dùng Postgres tự host; gỡ trần `.limit(120)` cắt cụt món con trong `cached-storefront.ts` & `bundles/service.ts` và thêm bộ lọc `eq(listingBundles.status, 'ACTIVE')`.
  3. **Khóa chặt Biên Mạng Oracle & Quyền DB (`P0-04`, `P0-05`, `P0-09`):** Thu hẹp `network.tf` cổng `80/443` về đúng 15 CIDR Cloudflare + VCN; bật Cloudflare Authenticated Origin Pulls (mTLS) trên `Caddyfile`; sửa `action-gateway.ts` không bỏ qua rate-limit khi `clientIp === 'unknown'`; xóa IP/OCID cứng khỏi repo; chuyển Admin `REMOVE_VIOLATION` sang xóa ảnh qua `media_assets` + Outbox `MEDIA_STORAGE_PURGE`; tách role PostgreSQL `campass_runtime` (`NOSUPERUSER NOBYPASSRLS`).
  4. **Phục hồi CI/CD & Logging Lỗi DB (`P0-11`, `P1-01`):** Sửa mốc thời gian `t0` trong `tests/phase-e4-notifications-and-flashdrop.test.ts:439`; nâng cấp `ci.yml` chạy `Node 22` + `--frozen-lockfile` + `pnpm verify:security-ast` + `pnpm test` (đủ 32 tệp) + job Playwright E2E với Cloudflare Turnstile Test Key; sửa `action-gateway.ts:138-149` không nuốt lỗi DB thành `401`; sửa `deploy-oracle.yml` đi qua Bastion và `exit 1` khi healthcheck lỗi.
- **Tiêu chí nghiệm thu (Exit Criteria Phase 1):** `pnpm verify:security-ast`, `pnpm typecheck`, `pnpm lint`, `pnpm test` (`130/130` xanh) và Playwright E2E đặt lịch hẹn + upload 5 ảnh liên tiếp chạy xanh với `TURNSTILE_SECRET_KEY` bật thật; gọi trực tiếp IP NLB không có chứng chỉ Cloudflare mTLS bị từ chối ngay ở tầng TLS/TCP.

### Phase 2: Gia Cố Toàn Vẹn Dữ Liệu, Vận Hành Định Kỳ, Backup/DR & Pháp Lý PDPL 2025
- **Mục tiêu:** Chấm dứt rủi ro hỏng sao lưu đêm, mất job dọn dẹp ngầm, Deadlock giao dịch và rủi ro pháp lý Luật BVDLCN 2025.
- **Danh mục can thiệp:**
  1. **Đồng bộ Schema, Index & Chống Deadlock (`P1-05`, `P1-07`, `P1-10`, `P2-07`):** Viết Migration `0013` bổ sung các index còn thiếu (`listing_bundles`, `edu_otps`, `listing_wishlists(user_id)`, `favorites(listing_id)`, `wanted_requests` GIN trigram, `camcoin_ledger_entries(created_at DESC)`), đồng bộ 1-1 `src/db/schema.ts`, bọc `migrate-runner` trong transaction + `pg_advisory_lock`, khóa `seed.ts` trên Prod; chuẩn hóa thứ tự khóa toàn cục `meetup_appointments → listings → users (sorted UUID)` và chuyển `consumeRateLimit` sang 1 câu Upsert nguyên tử chạy **sau** bước kiểm chứng Zod.
  2. **Khôi phục Cron 25 Bảng & Thống nhất Backup/DR (`P0-06`, `P0-07`, `P0-08`, `P1-14`, `P1-16`):** Gắn `statement_timeout=0` cho tiến trình backup & migration; thống nhất `cron-outbox-and-backup.sh` và `dr-restore-drill.ts` về 1 chuẩn mã hóa có xác thực (`age` / `gpg AES256`) + stream upload S3 (`exit 1` nếu thiếu bucket); tích hợp lịch chạy `campass_expire_stale_appointments` (15 phút/lần) và hàm dọn rác mở rộng cho đủ 25 bảng vào `campass-cron-worker`; bật `pool: true` cho `nodemailer` OCI SMTP và đóng sẵn Dockerfile cho `cron-worker`.
  3. **Chuẩn hóa Pháp lý & Quyền Xóa Dữ Liệu (`P0-10`):** Cập nhật đầy đủ `/privacy` và `/terms` (khai báo Oracle Singapore, Gemini AI, Telegram, Resend và dữ liệu STK VietQR); sửa `resolvePublicSupportEmail()` trong `src/lib/domain.ts`; nâng cấp `eraseAccountPiiInDatabase` xóa sạch `notification_channels`, đóng `wanted_requests`/`price_offers`, nhả `giveaway_claims`, bỏ trần `.limit(100)` và gọi xóa cache CDN.
- **Tiêu chí nghiệm thu (Exit Criteria Phase 2):** Chạy thực nghiệm `cron-outbox-and-backup.sh backup` tạo file sao lưu và truyền thẳng file đó vào `pnpm verify:dr-drill` khôi phục thành công đủ 25 bảng; test tải đồng thời 50 luồng hỗn hợp Boost + Chốt hẹn + Hết hạn hẹn đạt `0` lỗi Deadlock `40P01`.

### Phase 3: Khép Kín Các Luồng Nghiệp Vụ Đứt Đoạn & Tái Cấu Trúc Ranh Giới Modular Monolith
- **Mục tiêu:** Biến mọi tính năng đang làm dở dang (`[PARTIAL]` / `[BROKEN]`) thành luồng khép kín hoàn chỉnh và dọn sạch cấu trúc chồng lấn `modules` ↔ `services` ↔ `lib`.
- **Danh mục can thiệp:**
  1. **Khép kín 5 điểm đứt nghiệp vụ (`P1-02`, `P1-03`, `P1-04`, `P1-06`, `P1-11`, `P1-12`, `P2-01`):**
     - Nối bảng `price_offers` vào phòng chat để người bán duyệt/từ chối trả giá 1 chạm và khóa `agreedReferencePriceVnd` khi tạo lịch hẹn.
     - Vá lỗi Zombie `RESERVED` cho đồ tặng `0đ` khi hủy/quá hạn lịch hẹn `PENDING_ACCEPT`.
     - Hợp nhất 2 mã bàn giao 6 số về 1 giao thức duy nhất trong khung `T - 2h` và mở nút báo cáo bùng hẹn `FLAG_NO_SHOW` trên giao diện.
     - Viết lại truy vấn SQL có Index cho `wishlist.service.ts` (xóa giới hạn mù 50 dòng).
     - Bỏ ghi DB trong `GET /messages`, nối `markConversationReadAction` để đồng bộ chấm đỏ đa thiết bị, áp khóa tuổi `16–17` đồng bộ lên Combo & Cần mua, và gỡ huy hiệu `.edu.vn` giả khỏi dữ liệu mẫu trang `/book-swap`.
  2. **Hợp nhất Kiến trúc Module & Dọn Rác (`P2-02`, `P2-05`, `P2-06`, `P2-10`):** Sát nhập toàn bộ `src/services/*` và `src/lib/admin/admin-mutations.ts` vào các domain chuẩn trong `src/modules/*`; siết `eslint-plugin-boundaries` cấm phụ thuộc vòng; hợp nhất 2 bộ nhắc hẹn 2h, 2 bộ phân tích ảnh AI và 3 hàm chuẩn hóa `search_text`; gỡ bỏ 5 dependency thừa, các tệp/hàm mồ côi và chuyển `@electric-sql/pglite` sang `devDependencies`.
- **Tiêu chí nghiệm thu (Exit Criteria Phase 3):** `src/services/` được giải thể hoàn toàn (`0` vòng lặp phụ thuộc trên đồ thị `madge --circular src`); E2E test phủ trọn vẹn luồng Trả giá → Seller duyệt → Đặt hẹn → Handshake → Review và luồng Giữ suất 0đ → Hủy hẹn → Người khác nhận lại được.

### Phase 4: Phân Rã God Components, Tối Ưu Media/Bundle/Cache & Chuẩn Bị Tải Lớn (`10k–100k` CCU)
- **Mục tiêu:** Đưa trải nghiệm tải trang di động 4G, khả năng bảo trì Frontend và sức chịu tải Database lên chuẩn mở rộng quy mô lớn.
- **Danh mục can thiệp:**
  1. **Hạ tầng Media, Bảo mật RIFF & Caching (`P1-09`, `P1-13`, `P2-08`, `P2-09`):** Khóa kích thước pixel & allowlist chunk trong `webp-riff-sanitizer.ts`; triển khai sinh ảnh thumbnail thật (`400px` & `160px`) hoặc Cloudflare Image Transform cho `oci_s3`; tách `getOptionalUser()` khỏi `/book-swap` và `/wanted` để bật `'use cache'`; cắt giảm JS bundle gốc (`AppProviders` `MotionConfig`, tách bảng tra mỏng khỏi `hanoi.ts` & `academics.ts`).
  2. **Phân rã 10 God Components & Chuẩn hóa UX/A11y (`P2-03`, `P2-04`, `P2-11`, `P3-01..03`):** Tách nhỏ các tệp `> 500` dòng theo ranh giới Sub-component + Custom Hook, bổ sung đầy đủ `not-found.tsx`, `error.tsx`, `loading.tsx`, chuẩn hóa múi giờ `Asia/Ho_Chi_Minh` và điều hướng bàn phím WAI-ARIA.
  3. **Sẵn sàng Scale-out (`P3-05..07`):** Tách Rate Limiter sang Redis/Upstash (hoặc in-memory LRU kết hợp Postgres), nâng cấp hệ thống đo lường OpenTelemetry/Prometheus thay cho `@vercel/functions`, bật `prepare: true` trên kết nối Postgres trực tiếp (hoặc đặt PgBouncer trước Postgres tự host) để vượt ngưỡng `10.000+` người dùng đồng thời.
- **Tiêu chí nghiệm thu (Exit Criteria Phase 4):** Không còn component UI nào vượt quá `400` LOC; dung lượng tải ảnh trang chủ/tìm kiếm trên mạng 4G giảm `>= 75%`; chạy `pnpm verify:benchmark -- --count=50000` giữ độ trễ tìm kiếm `p95 < 25ms` và chịu tải burst không nghẽn connection pool.
