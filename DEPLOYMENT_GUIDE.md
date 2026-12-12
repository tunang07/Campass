# Cẩm Nang Triển Khai Production, Tên Miền Cloudflare & Chiến Dịch Cold-Start — CamPass v4.1

Tài liệu này áp dụng đầy đủ các khuyến nghị từ **Hội đồng Thẩm định 6 Chuyên gia** để đưa CamPass v4.1 lên Production an toàn tuyệt đối (0 lỗ hổng P0), tiết kiệm tối đa hạn mức Free Tier và có người dùng sinh viên thật tại Hà Nội.

---

## Phần 1: Khuyến Nghị Tên Miền Đáng Tin Cậy & Cấu Hình Cloudflare DNS

> **Bài học UX & Bảo mật quan trọng:** Tên miền miễn phí cộng đồng dạng `campass.doantunanghy.dpdns.org` rất tốt để chạy **Staging / Kiểm thử kỹ thuật**, nhưng trước khi mời sinh viên thật đăng nhập và xác thực `.edu.vn`, hãy ưu tiên gắn tên miền ngắn gọn đáng tin cậy như **`campass.id.vn`** (*miễn phí 0 VNĐ trong 2 năm cho công dân Việt Nam 18–23 tuổi qua chương trình VNNIC*) hoặc `.vn` / `.com`. Mã nguồn CamPass v4.1 hoàn toàn độc lập tên miền — chỉ cần cập nhật 3 biến `NEXT_PUBLIC_APP_URL`, `BREVO_SENDER_EMAIL`, `NEXT_PUBLIC_SUPPORT_EMAIL`.

### Bảng Bản Ghi DNS Chuẩn Trên Cloudflare (Áp dụng cho `doantunanghy.dpdns.org` hoặc `campass.id.vn`)

| Loại | Tên (Host) | Giá trị (Target) | Proxy Cloudflare | Mục đích |
| :--- | :--- | :--- | :---: | :--- |
| `CNAME` | `campass` (hoặc `@`) | `cname.vercel-dns.com` | Proxied (hoặc DNS-only theo Vercel SSL) | Production App |
| `CNAME` | `staging.campass` | `cname.vercel-dns.com` | Proxied | Môi trường Staging kiểm thử Supabase thật |
| `MX` / `TXT` | `@` | Bản ghi Cloudflare Email Routing | DNS-only | Nhận thư `support@...` (Khiếu nại, PDPL 2025) miễn phí |
| `TXT` | `@` | `v=spf1 include:spf.brevo.com ~all` | DNS-only | Xác thực **SPF** cho Brevo (`noreply@...`) |
| `TXT` | `mail._domainkey` | Khóa công khai DKIM từ Brevo Dashboard | DNS-only | Xác thực **DKIM** tránh Spam máy chủ `.edu.vn` |
| `TXT` | `_dmarc` | `v=DMARC1; p=quarantine; rua=mailto:support@...` | DNS-only | Bảo vệ **DMARC** chống giả mạo tên miền |

### Bảo Vệ Biên Cloudflare WAF & Turnstile (Không Chặn Nhầm Wifi Ký Túc Xá)
1. Bật **Cloudflare Turnstile** (miễn phí, chế độ *Managed / Invisible*) và điền `NEXT_PUBLIC_TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY` vào Vercel.
2. Không đặt ngưỡng IP quá thấp ở WAF (vì hàng trăm sinh viên KTX Bách Khoa / Hòa Lạc dùng chung 1 IPv4 CGNAT). Ứng dụng đã cài sẵn ngưỡng chịu tải NAT: `60 OTP/giờ/IP` & `120 upload/giờ/IP` kết hợp giới hạn chặt theo tài khoản (`5 OTP/giờ/user`, `10 upload/giờ/user`).

---

## Phần 2: Triển Khai Supabase Singapore + Vá Cứng P0 PostgREST

1. Tạo dự án Supabase tại **Region `ap-southeast-1` (Singapore)** (độ trễ về Hà Nội ~35ms).
2. Lấy chuỗi **Transaction Pooler (Port `6543`)** gán vào `DATABASE_URL` và **Direct Connection (Port `5432`)** gán vào `DIRECT_URL`.
3. Chạy trọn bộ 5 bản migration (gồm `0005_v41_security_ux_finops_hardening.sql` khóa `REVOKE ALL` trên PostgREST Views & `pg_cron` RPC và thêm cột chống brute-force `pin_failed_attempts`):
   ```bash
   pnpm db:migrate
   pnpm db:seed
   ```
4. **Bắt buộc chạy kiểm thử xâm nhập PostgREST thật trước khi mở public:**
   ```bash
   pnpm run verify:pentest
   ```
   Xác nhận cả **6/6 đầu dò** (`/rest/v1/listings`, `/rest/v1/users`, `/rest/v1/vw_analytics_*`, `/rest/v1/rpc/campass_*`) trả về `HTTP 401/403/404`.
5. Trong **Supabase → Database → Replication**, chỉ bật Realtime cho `public.conversations` và `public.messages`.

---

## Phần 3: Cấu Hình Biến Môi Trường Production Trên Vercel & Chống Vỡ Free Tier

1. Sinh khóa mật mã 32-byte (64 hex) độc lập cho Production:
   ```bash
   node -e "const c=require('crypto'); console.log('ENCRYPTION_KEY_V1_HEX='+c.randomBytes(32).toString('hex')); console.log('HEALTHCHECK_SECRET='+c.randomBytes(24).toString('hex'));"
   ```
2. Cấu hình các cờ tối ưu giai đoạn Cold-Start trên Vercel:
   ```env
   EMAIL_MODE=brevo_live
   ENABLE_CAMCOIN_ECONOMY=false       # Tắt cọc CamCoin & PIN 6 số -> luồng hẹn 3 bước 1 chạm
   ENABLE_WISHLIST_EMAILS=false       # Không đốt hạn ngạch 300 email/ngày cho Wishlist
   ENABLE_FULL_HANOI_EXPANSION=false  # Gom thanh khoản vào 2 cụm thí điểm Bách-Kinh-Xây & Hòa Lạc
   ALLOW_LOCAL_DEMO_AUTH=false        # Đã khóa cứng ở tầng code khi VERCEL_ENV bật
   RESEND_API_KEY=re_...              # (Khuyến nghị) Tự động chuyển mạch khi Brevo > 250/ngày hoặc 429
   ```
3. Đăng nhập tài khoản `ADMIN` → mở **`/admin/email-test`** để bắn thư kiểm tra thực tế vào hộp thư `@sis.hust.edu.vn`, `@vnu.edu.vn`, `@fpt.edu.vn` và xác nhận `SPF/DKIM/DMARC = PASS`.
4. Trên GitHub Repository → **Settings → Secrets → Actions**, cấu hình 4 biến cho `.github/workflows/weekly-backup.yml`:
   - `NEXT_PUBLIC_APP_URL`
   - `HEALTHCHECK_SECRET` (cho lệnh ping `/api/health?deep=1` thực thi `SELECT 1` chống Supabase tự pause sau 7 ngày)
   - `DIRECT_URL`
   - `BACKUP_GPG_PASSPHRASE` (`>= 32` ký tự)

---

## Phần 4: Diễn Tập Khôi Phục Thảm Họa (DR Drill) & Benchmark Tải Thật

- **Diễn tập Restore Drill định kỳ 1 tháng/lần** trên DB Staging trống để đo chính xác RTO/RPO:
  ```bash
  BACKUP_GPG_FILE=backups/campass_latest.dump.gpg \
  BACKUP_GPG_PASSPHRASE="your-passphrase" \
  DR_TARGET_DIRECT_URL="postgresql://postgres:...@staging-db:5432/postgres" \
  pnpm run verify:dr-drill
  ```
- **Chạy Benchmark 50.000 tin đăng tiếng Việt** trên DB Staging để lấy số liệu `p50/p95/p99` & `EXPLAIN ANALYZE` thật:
  ```bash
  DATABASE_URL="postgresql://..." pnpm run verify:benchmark -- --count=50000
  ```

---

## Phần 5: Kịch Bản Cold-Start 500 Người Dùng Thật Đầu Tiên ("Vũ Khí `/bundles/[slug]`")

1. **Siết chặt đúng 1–2 cụm trường thí điểm** (`Bách – Kinh – Xây` hoặc `Khu ĐH Hòa Lạc FPT – ĐHQG`) cho đến khi cụm đầu đạt `>= 150` tin đăng hoạt động cùng lúc.
2. **Concierge Seeding (Gieo hạt thủ công trước khi mở rộng):** Trực tiếp hỗ trợ 20–30 sinh viên năm cuối / chuyển trọ tạo **15–20 Combo Chuyển Trọ thật** (`/bundles/[slug]`, ~100–120 món giáo trình & đồ gia dụng giá 20k–500k).
3. **Vòng lặp lan truyền Facebook Groups:** Sinh viên dán link `/bundles/[slug]` vào nhóm KTX/trường học; thẻ OpenGraph `1200x630` (đã cache biên `s-maxage=86400`) tự hiển thị số món còn lại; người xem từ Facebook mở trong In-App WebView sẽ thấy thanh hướng dẫn 1 chạm mở Chrome/Safari, tạo ra lưu lượng tự nhiên `0đ` quảng cáo.
4. **Mở rộng có kiểm soát:** Chỉ bật `ENABLE_CAMCOIN_ECONOMY=true` khi tỷ lệ bùng hẹn thực tế vượt `15%`, và chỉ bật `ENABLE_FULL_HANOI_EXPANSION=true` khi cụm thí điểm đã đạt thanh khoản ổn định.
