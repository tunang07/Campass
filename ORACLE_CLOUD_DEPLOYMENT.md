# CamPass v5.1 — Cẩm nang Triển khai Thương mại trên Oracle Cloud Always Free (0đ/tháng)

Kiến trúc này khai thác triệt để **toàn bộ gói Oracle Cloud Infrastructure (OCI) Always Free** kết hợp **Cloudflare Edge/CDN** và tên miền **`campass.doantunanghy.dpdns.org`** để vận hành CamPass ở chuẩn thương mại 24/7, tải cực nhanh tại Hà Nội (region `ap-singapore-1`, RTT ~35ms), bảo mật Zero-Trust và sao lưu mã hóa tự động.

---

## 1. Sơ đồ Khai thác 100% Tài nguyên Oracle Cloud Always Free

| Tài nguyên OCI Always Free | Hạn mức miễn phí | Cách CamPass v5.1 khai thác tối ưu |
|---|---|---|
| **ARM Compute (`VM.Standard.A1.Flex`)** | 1.500 OCPU-giờ & 9.000 GB-giờ/tháng | **1 máy Production 2 OCPU + 12 GB RAM** chạy 24/7 (`1.488` OCPU-giờ & `8.928` GB-giờ/tháng — khớp 99% hạn mức). Chạy Docker Compose: Next.js 16.5 Standalone (`cacheMaxMemorySize: 128 MB`) + PostgreSQL 16 + Caddy 2 + Outbox/Backup Cron. |
| **AMD Micro (`VM.Standard.E2.1.Micro`)** | 2 máy ảo (`1/8 OCPU + 1 GB RAM`) | **Máy #1 (`campass-amd-monitor`)**: Chạy **Uptime Kuma** (`status.doantunanghy.dpdns.org`) + script giám sát sâu `/api/health?deep=1` báo Telegram tức thì.<br>**Máy #2 (tùy chọn)**: Bật cờ `enable_staging_micro_vm = true` trong Terraform nếu cần môi trường Staging riêng. |
| **Block + Boot Volume** | **200 GB** tổng + **5 bản backup** | **Chế độ Production mặc định (`200 GB` tròn):**<br>• ARM Boot Volume: `50 GB`<br>• Block Volume tách riêng cho PostgreSQL 16 (`/mnt/campass-pgdata`): **`100 GB`** + Policy Backup hàng tuần giữ 4 bản (trong hạn mức 5 bản miễn phí)<br>• AMD Micro #1 Monitor Boot: `50 GB` |
| **Object Storage & Archive (S3)** | **20 GB** gộp + **50.000 API reqs/tháng** | • Bucket `campass-media` (`ObjectReadWithoutList`): Lưu ảnh WebP đã xóa EXIF qua `MEDIA_STORAGE_PROVIDER=oci_s3`. **Bọc sau Cloudflare CDN Cache 1 năm** (`media.doantunanghy.dpdns.org`) nên 99% lượt xem ảnh trả từ Edge, không tốn API request Oracle!<br>• Bucket `campass-backups` (`NoPublicAccess`): Lưu bản `pg_dump` mã hóa AES-256 mỗi đêm, Lifecycle Policy tự chuyển sang Archive sau 30 ngày & xóa sau 180 ngày. |
| **Mạng, IPv4 & VCN** | **10 TB/tháng** outbound + IPv4 tĩnh + 2 VCN | 1 VCN riêng `10.0.0.0/16` + 1 **Reserved Public IPv4** gắn cố định vào NLB (không đổi IP kể cả khi dựng lại VM). 10 TB/tháng tương đương hàng chục triệu lượt tải trang. |
| **Network Load Balancer (NLB)** | 1 NLB full băng thông (L4) | Dùng **NLB (không dùng Flexible LB bị bóp 10 Mbps)** phân giải TCP 80/443 giữ nguyên IP gốc (`is_preserve_source = true`) về ARM node. |
| **Email Delivery** | **3.000 email/tháng** | Tích hợp trực tiếp `EMAIL_MODE=oci_smtp_live` (`nodemailer` STARTTLS port 587) cho OTP `.edu.vn`, nhắc lịch hẹn & tin nhắn chat — xác thực đầy đủ **SPF + DKIM + DMARC** cho `noreply@doantunanghy.dpdns.org`. |
| **OCI Vault (HSM)** | **150 secrets + 20 HSM key versions** | Lưu toàn bộ `.env.production` mã hóa bằng HSM AES-256; ARM VM kéo xuống `/etc/campass/.env.production` (`chmod 600`) qua Instance Principal bằng `deploy/oracle/fetch-vault-secrets.sh`. |
| **OCI Bastion** | Miễn phí | **Đóng vĩnh viễn cổng SSH 22 & Postgres 5432 khỏi Internet.** Khi cần SSH hoặc kết nối DB trực tiếp, mở phiên Bastion tạm thời (tối đa 3 giờ). |
| **OCI Monitoring + ONS** | 500 triệu điểm dữ liệu + 1.000 email cảnh báo/tháng | Terraform tự cài Alarm CPU > 85% và RAM > 85% (5 phút liên tục) gửi email cảnh báo tự động. |
| **Terraform (Resource Manager)** | Miễn phí | Toàn bộ hạ tầng nằm trong `infra/oci-terraform/` — nén `.zip` nạp thẳng vào OCI Resource Manager chạy 1-click. |

> **Tại sao KHÔNG dùng Autonomous AI DB / MySQL HeatWave / NoSQL của Oracle cho CamPass?**
> CamPass sử dụng đầy đủ sức mạnh **PostgreSQL 16** (12 bản migration chuẩn, tìm kiếm tiếng Việt không dấu `pg_trgm` + `unaccent`, khóa hàng `FOR UPDATE SKIP LOCKED` cho Transactional Outbox, Trigger và Row Level Security). Tự host PostgreSQL 16 trên nút ARM `2 OCPU / 12 GB RAM` + Block Volume `100 GB` cho độ trễ DB < 0.8 ms (nhanh gấp 20–50 lần cloud DB đi qua mạng ngoài) mà vẫn giữ nguyên Supabase Auth/Realtime ở chế độ Hybrid miễn phí.

---

## 2. Bước 1 — Khởi tạo Hạ tầng bằng OCI Resource Manager (Terraform)

1. Nén thư mục `infra/oci-terraform/` thành tệp `campass-oci-stack.zip`.
2. Vào **Oracle Cloud Console (`ap-singapore-1`) → Developer Services → Resource Manager → Stacks → Create Stack**:
   - Chọn **My Configuration → .Zip file**, tải lên `campass-oci-stack.zip`.
   - Điền biến đầu vào theo mẫu `infra/oci-terraform/terraform.tfvars.example`:
     - `ssh_public_key`: Khóa công khai `ssh-ed25519` của bạn.
     - `admin_alert_email`: Email nhận cảnh báo hệ thống.
     - `enable_staging_micro_vm`: Để `false` (giữ trọn 100 GB Block Volume + Backup cho Postgres).
3. Chạy **Plan** kiểm tra tài nguyên (xác nhận tổng Block + Boot Volume = `200 GB`), sau đó bấm **Apply**.
4. Ghi lại các giá trị **Outputs** sau khi Apply hoàn tất:
   - `cloudflare_dns_a_campass_ipv4` (IP tĩnh của NLB)
   - `cloudflare_dns_a_status_ipv4` (IP của máy AMD Monitor)
   - `oci_s3_endpoint`, `oci_media_origin_host`, `oci_media_rewrite_path_prefix`
   - `oci_smtp_host`, `oci_email_dkim_dns_subdomain`, `oci_email_dkim_cname_target`
   - `oci_vault_ocid`, `oci_bastion_ocid`, `arm_prod_instance_ocid`, `arm_prod_private_ip`

---

## 3. Bước 2 — Cấu hình Tên miền, CDN Media & Email trên Cloudflare

### 3.1. Bảng bản ghi DNS tại `doantunanghy.dpdns.org`

| Loại | Name | Target / Content | Proxy Status | Mục đích |
|---|---|---|---|---|
| `A` | `campass` | `<cloudflare_dns_a_campass_ipv4>` | **Proxied (Cam)** | Web thương mại chính (`campass.doantunanghy.dpdns.org`) |
| `A` | `status` | `<cloudflare_dns_a_status_ipv4>` | **Proxied (Cam)** | Trang giám sát Uptime Kuma (`status.doantunanghy.dpdns.org`) |
| `CNAME` | `media` | `objectstorage.ap-singapore-1.oraclecloud.com` | **Proxied (Cam)** | CDN ảnh WebP (`media.doantunanghy.dpdns.org`) |
| `CNAME` | `<oci_email_dkim_dns_subdomain>` | `<oci_email_dkim_cname_target>` | **DNS Only (Xám)** | Ký số DKIM cho OCI Email Delivery |
| `TXT` | `@` | `v=spf1 include:rp.oracleemaildelivery.com ~all` | **DNS Only (Xám)** | Xác thực SPF gửi thư từ Oracle Singapore |
| `TXT` | `_dmarc` | `v=DMARC1; p=quarantine; rua=mailto:support@doantunanghy.dpdns.org; adkim=s; aspf=r` | **DNS Only (Xám)** | Bảo vệ uy tín hộp thư `.edu.vn` & Gmail |

### 3.2. Cloudflare SSL/TLS & Origin Certificate (Bắt buộc)

1. Vào **SSL/TLS → Overview**: Chọn **Full (strict)**.
2. Vào **SSL/TLS → Origin Server → Create Certificate** (hạn 15 năm, miễn phí):
   - Hostnames: `*.doantunanghy.dpdns.org`, `doantunanghy.dpdns.org`.
   - Lưu Certificate thành `/etc/campass/certs/origin.pem` và Private Key thành `/etc/campass/certs/origin.key` (`chmod 600`) trên cả máy ARM Prod và máy AMD Monitor.

### 3.3. Cloudflare Transform Rule + Cache Rule cho `media.doantunanghy.dpdns.org` (Bí quyết tiết kiệm 50.000 API req/tháng)

1. **Rules → Transform Rules → Rewrite URL → Create rule:**
   - **When incoming requests match:** Hostname equals `media.doantunanghy.dpdns.org`
   - **Path → Rewrite to (Dynamic):**
     ```text
     concat("/n/<OBJECT_STORAGE_NAMESPACE>/b/campass-media/o", http.request.uri.path)
     ```
2. **Caching → Cache Rules → Create rule:**
   - **When:** Hostname equals `media.doantunanghy.dpdns.org`
   - **Cache eligibility:** Eligible for cache
   - **Edge TTL:** Ignore cache-control header and use this TTL → **1 year** (hoặc tôn trọng `max-age=31536000, immutable` mà CamPass đã gắn sẵn khi upload!).
   - **Browser TTL:** Respect origin.

> Kết quả: Mỗi ảnh WebP chỉ tốn đúng **1 lượt PUT** lúc đăng tin và **1 lượt GET** lần đầu về Cloudflare Edge — hàng trăm nghìn lượt xem sau đó từ sinh viên Hà Nội đều **0 API request Oracle**!

---

## 4. Bước 3 — Tạo Credentials S3, SMTP & Nạp Bí mật vào OCI Vault

1. **OCI Object Storage S3 Credentials:**
   - Vào **Profile (góc phải trên) → User Settings → Customer Secret Keys → Generate Secret Key**.
   - Ghi lại `Access Key` (`OCI_S3_ACCESS_KEY_ID`) và `Secret Key` (`OCI_S3_SECRET_ACCESS_KEY`).
2. **OCI Email Delivery SMTP Credentials:**
   - Vào **Profile → User Settings → SMTP Credentials → Generate SMTP Credentials**.
   - Ghi lại `Username` (`OCI_SMTP_USER`) và `Password` (`OCI_SMTP_PASS`).
3. **Nạp `.env.production` vào OCI Vault:**
   - Sao chép `deploy/oracle/env.production.template`, điền đầy đủ mật khẩu DB, khóa mã hóa `openssl rand -hex 32`, khóa Supabase, S3, SMTP, Turnstile.
   - Vào **Identity & Security → Vault → `campass-prod-vault` → Secrets → Create Secret**:
     - Tên: `campass-prod-env`, Encryption Key: `campass-env-master-key`, dán nội dung tệp `.env.production`.
   - Tạo **Dynamic Group** (`campass-prod-nodes`) khớp `instance.id = '<arm_prod_instance_ocid>'` và **IAM Policy**:
     ```text
     Allow dynamic-group campass-prod-nodes to read secret-family in compartment <TEN_COMPARTMENT>
     ```

---

## 5. Bước 4 — Khởi chạy Nút Production ARM & Nút Monitor AMD

### 5.1. Truy cập SSH Zero-Trust qua OCI Bastion (không mở port 22 ra Internet)

```bash
# Tạo phiên Bastion Managed SSH (hoặc Port Forwarding) từ OCI CLI:
oci bastion session create-managed-ssh \
  --bastion-id <OCI_BASTION_OCID> \
  --target-resource-id <ARM_PROD_INSTANCE_OCID> \
  --target-os-username ubuntu \
  --ssh-public-key-file ~/.ssh/id_ed25519.pub \
  --session-ttl 3600
```

### 5.2. Bootstrap máy ARM Production (`campass-arm-prod`)

```bash
git clone https://github.com/<USER>/campass.git /opt/campass
cd /opt/campass

# 1. Cài Docker ARM64, tạo Swap 4 GB, mount 100 GB Block Volume Postgres & bật UFW
sudo bash deploy/oracle/init-arm-vm.sh /dev/oracleoci/oraclevdb

# 2. Chép Cloudflare Origin Cert vào /etc/campass/certs/origin.pem & origin.key (chmod 600)

# 3. Kéo .env.production trực tiếp từ OCI Vault (chế độ 0600)
sudo bash deploy/oracle/fetch-vault-secrets.sh <OCI_SECRET_OCID> /etc/campass/.env.production

# 4. Bật toàn bộ stack (PostgreSQL 16 + Next.js 16.5 ARM64 + Caddy 2 + Cron Outbox/Backup)
docker compose -f deploy/oracle/docker-compose.prod.yml up -d --build

# 5. Chạy idempotent toàn bộ 12 bản SQL migrations
docker compose -f deploy/oracle/docker-compose.prod.yml exec -T web \
  node /app/deploy/oracle/run-migrations.mjs
```

### 5.3. Bootstrap máy AMD Micro #1 Monitor (`campass-amd-monitor`)

```bash
git clone https://github.com/<USER>/campass.git /opt/campass
cd /opt/campass
sudo bash deploy/oracle/init-monitor-vm.sh

# Tạo /etc/campass/.env.monitor (chmod 600):
cat << 'EOF' | sudo tee /etc/campass/.env.monitor >/dev/null
TARGET_HEALTH_URL=https://campass.doantunanghy.dpdns.org/api/health?deep=1
HEALTHCHECK_SECRET=<SAME_AS_PROD>
TELEGRAM_BOT_TOKEN=<BOT_TOKEN>
TELEGRAM_ADMIN_CHAT_ID=<CHAT_ID>
EOF
sudo chmod 600 /etc/campass/.env.monitor

# Chép origin.pem & origin.key vào /etc/campass/certs/ rồi bật Uptime Kuma + Probe
docker compose -f deploy/oracle/docker-compose.monitor.yml up -d
```

---

## 6. Bước 5 — Bật CI/CD Tự động & Nghiệm thu Thương mại

### 6.1. Cấu hình GitHub Actions (`.github/workflows/deploy-oracle.yml`)

Vào **GitHub Repo → Settings → Secrets and variables → Actions**:
- **Variables:** `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SUPPORT_EMAIL`, `NEXT_PUBLIC_OCI_MEDIA_CDN_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `NEXT_PUBLIC_SENTRY_DSN`.
- **Secrets:** `ORACLE_SSH_HOST`, `ORACLE_SSH_USER` (`ubuntu`), `ORACLE_SSH_PRIVATE_KEY`, `HEALTHCHECK_SECRET`.

Mỗi khi push lên `main`, GitHub Actions tự động:
1. Chạy đủ 4 cổng kiểm định (`verify:security-ast`, `typecheck`, `lint`, `test`).
2. Cross-compile image `linux/arm64` và đẩy lên **GHCR** (`ghcr.io/<owner>/campass:latest`).
3. Đồng bộ manifest, rollout không mất dữ liệu, chạy SQL migrations và kiểm tra `/api/health?deep=1`.

### 6.2. Checklist Nghiệm thu Sau Triển khai

```bash
# 1. Xác minh Web + PostgreSQL 16 + OCI S3 + OCI SMTP đang hoạt động
curl -fsS -H "x-health-secret: <HEALTHCHECK_SECRET>" \
  "https://campass.doantunanghy.dpdns.org/api/health?deep=1" | jq .
# Kỳ vọng: "status": "ok", "database.alive": true, "emailMode": "oci_smtp_live", "mediaStorageProvider": "oci_s3"

# 2. Kiểm tra HTTPS Strict & Security Headers (0 'unsafe-eval', HSTS 2 năm)
curl -sI https://campass.doantunanghy.dpdns.org | grep -iE "strict-transport|content-security-policy|x-frame-options"

# 3. Chạy thử 1 bản Backup mã hóa ngay lập tức và kiểm chứng file trên bucket campass-backups
docker compose -f deploy/oracle/docker-compose.prod.yml exec -T cron-worker \
  /usr/local/bin/campass-cron.sh backup

# 4. Chạy thử giải mã phục hồi (Disaster Recovery Drill)
CAMPASS_ENC_PASS="<BACKUP_ENCRYPTION_KEY>" openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 \
  -in /var/backups/campass/campass-*.dump.enc | pg_restore --list | head -n 20
```
