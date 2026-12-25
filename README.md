# CamPass Hà Nội — Nền tảng Trao đổi Giáo trình & Đồ Sinh viên

**CamPass** là ứng dụng web thương mại hóa phục vụ học sinh THPT (16+), sinh viên Đại học và người đi làm trẻ tại TP. Hà Nội để trao đổi giáo trình theo mã học phần, đồ dùng phòng trọ, đồ tặng `0đ` và **Combo dọn phòng / ra trường (`/bundles/[slug]`)** thông qua hẹn gặp trực tiếp tại các điểm công cộng an toàn quanh cụm trường và nhà ga Metro.

---

## Kiến Trúc Sản Xuất (Managed Cloud)

Toàn bộ mã nguồn vận hành theo kiến trúc **Modular Monolith** trên một ngăn xếp đám mây duy nhất, không chứa hạ tầng thử nghiệm song song:

- **Web & Compute:** Next.js `16.5.1` (App Router, Cache Components `'use cache'`, Partial Prerendering), React `19.3.1`, TypeScript strict (`noUncheckedIndexedAccess: true`), Tailwind CSS v4 (hệ màu **Warm Campus Minimalism**), `next/font/local` (`Be Vietnam Pro`).
- **Database, Auth & Realtime:** Supabase PostgreSQL 16 + Drizzle ORM (`30` bảng dữ liệu, `21` migration chuẩn `0001..0021`), tìm kiếm tiếng Việt không dấu `unaccent + pg_trgm + tsvector GIN`, khóa PostgREST bằng RLS `DENY ALL`, xác thực Supabase SSR + Native Argon2id/scrypt dự phòng, Supabase Realtime kèm tự động chuyển sang Adaptive HTTP Delta Polling khi kênh gặp sự cố.
- **Media Storage & Anti-EXIF:** Cloudflare R2 (SigV4) hoặc ImageKit CDN. Mọi ảnh tải lên bắt buộc là WebP đã tách sạch siêu dữ liệu vị trí `EXIF GPS / XMP` ngay tại máy chủ, giới hạn `<= 512KB` và thu hồi ảnh mồ côi qua Outbox.
- **Email & Thông báo:** Transactional Outbox (`FOR UPDATE SKIP LOCKED`), hỗ trợ ưu tiên Telegram Bot (`Tùy chọn`, webhook có xác thực secret) và Email giao dịch qua Resend / Brevo (có đếm hạn ngạch nguyên tử bảo vệ OTP `.edu.vn`).
- **Bảo mật & Quan sát vận hành:** Action Gateway 7 lớp Zero-Trust, Fail-Fast `.env` validation (`src/lib/env.ts`), Cloudflare Turnstile, mã hóa `AES-256-GCM` gắn `AAD` cho SĐT & tài khoản VietQR, Structured JSON Logging (`src/lib/logger.ts`) gắn `x-request-id` và bộ lọc PII đệ quy đồng nhất với Sentry v11.

---

## Luồng Nghiệp Vụ Thực Thi Đầu-Cuối (End-to-End)

| Phân hệ | Route / Module | Cơ chế bảo đảm thực tế |
| --- | --- | --- |
| **Tìm kiếm & Khám phá** | `/`, `/search`, `/api/search/quick` | Full-text GIN `search_tsv`, từ điển tiếng lóng ĐH Hà Nội, bán kính Haversine trước `LIMIT`, phân trang keyset server-side |
| **Đăng tin & Đổi sách** | `/sell`, `/sell/[listingId]/edit`, `/book-swap` | Ràng buộc tuổi `16–17` động (`Asia/Ho_Chi_Minh`), chặn vượt trần `3.000.000đ`, AI gợi ý từ ảnh (tùy chọn, đã bóc EXIF) |
| **Combo dọn phòng** | `/bundles`, `/bundles/[slug]`, `/api/og/bundle-poster/[slug]` | Tự động gạch ngang món đã pass, sinh poster PNG `4:5` có mã QR trỏ về link cập nhật thời gian thực |
| **Bảng tin Cần tìm** | `/wanted`, `/dashboard/wishlist` | Giới hạn 5 tin `OPEN` / tài khoản, chào món 1 chạm chống IDOR, tối đa 20 bộ lọc Wishlist tự động |
| **Trả giá & Tặng 0đ** | `src/modules/catalog/offers.ts`, `giveaway-flash.ts` | Trả giá 1 chạm (`-5%/-10%/-15%`), khóa phiên tặng `0đ` ưu tiên `.edu.vn` 15 phút đầu, giữ suất nguyên tử 15 phút |
| **Lịch hẹn & Bàn giao** | `/appointments/[id]`, `src/modules/appointments/` | ACID transaction + `FOR UPDATE`, ảnh chụp lịch sử giá/tên món/điểm hẹn, PIN/QR động 60s cửa sổ `T-2h`, VietQR P2P trực tiếp |
| **Nhắn tin & Uy tín** | `/messages`, `/u/[username]`, `/dashboard/camcoin` | Chống gửi giả loại tin hệ thống, đánh giá mù hai chiều (chỉ cộng `trustScore` khi mở khóa), sổ cái CamCoin bất biến |
| **Quản trị & PDPL 2025** | `/admin/*`, `/dashboard/privacy`, `/privacy` | Kiểm tra quyền RBAC tươi từ DB, tự phục vụ xóa vĩnh viễn tài khoản nguyên tử và xếp hàng xóa vật lý ảnh trên storage |

---

## Khởi Chạy Cục Bộ (PGlite — Không Cần Dịch Vụ Ngoài)

Yêu cầu: Node.js `>= 20` và `pnpm`.

```bash
pnpm install
cp .env.example .env.local
# Chỉnh DATABASE_URL=pglite://./.local-pgdata và ALLOW_LOCAL_DEMO_AUTH=true cho môi trường dev cục bộ
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Ứng dụng chạy tại `http://localhost:3000`.

---

## Bộ Lệnh Kiểm Định Chất Lượng

```bash
# 1. Kiểm tra ranh giới bảo mật, biến môi trường, cấm any/@ts-ignore
pnpm verify:security-ast

# 2. Kiểm tra kiểu TypeScript nghiêm ngặt & ESLint (bao gồm luật biên module)
pnpm typecheck
pnpm lint

# 3. Toàn bộ Unit & Integration Test trên PGlite (51 tệp test)
pnpm test

# 4. Build Production (Next.js 16.5 Webpack + Cache Components)
pnpm build

# 5. Kiểm thử đầu-cuối Playwright (Mobile 390x844 & Desktop 1440x900)
pnpm test:e2e
```

Các kịch bản kiểm định thực địa trên Staging/Production PostgreSQL:

- `pnpm verify:pentest` — Kiểm chứng PostgREST với `NEXT_PUBLIC_SUPABASE_ANON_KEY` bị chặn hoàn toàn bởi RLS.
- `pnpm verify:benchmark -- --count=50000` — Đo độ trễ tìm kiếm ở quy mô 50.000 tin đăng.
- `pnpm verify:dr-drill` — Diễn tập khôi phục bản sao lưu mã hóa GPG + `pg_restore`.

Xem hướng dẫn triển khai vận hành đầy đủ tại [DEPLOYMENT_CHECKLIST.md](./DEPLOYMENT_CHECKLIST.md).
