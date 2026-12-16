# CamPass v5.5 — Cẩm Nang Triển Khai Oracle Cloud PAYG `$0` (`ap-singapore-1`)

Tài liệu vận hành thực chiến cho hạ tầng **Always Free trên tài khoản Oracle Cloud Pay-As-You-Go ($0/tháng)** tại vùng Singapore (`ap-singapore-1`, độ trễ ~35ms về Hà Nội), đạt chuẩn bảo mật biên Cloudflare mTLS, cô lập mạng cơ sở dữ liệu và sao lưu mã hóa xác thực `CAMPASS_BK_V2`.

---

## 1. Ngân Sách Tài Nguyên Always Free (`$0/tháng`)

| Tài nguyên OCI Always Free | Hạn mức miễn phí | Mô hình A (1 ARM + Kuma) | Mô hình B (2 ARM Split-VM + Kuma) |
| --- | --- | --- | --- |
| **Ampere A1 ARM (`VM.Standard.A1.Flex`)** | `4 OCPU / 24 GB RAM` | `1 × 2 OCPU / 12 GB` (dư `2C/12G`) | `2 × 2 OCPU / 12 GB` (`App` FD-1 + `DB` FD-2) |
| **AMD Micro (`VM.Standard.E2.1.Micro`)** | `2 VM` (`1 GB RAM`) | `1 VM` chạy Uptime Kuma độc lập | `1 VM` chạy Uptime Kuma độc lập |
| **Boot + Block Volumes** | `200 GB` tổng | `50 GB` (ARM) + `50 GB` (Kuma) = `100 GB` *(hoặc + `100 GB` PG Vol = `200 GB`)* | `50 GB` (App) + `50 GB` (DB) + `50 GB` (PG Vol) + `50 GB` (Kuma) = `200 GB` |
| **Object Storage + Lifecycle** | `20 GB` | `campass-media` (CDN) + `campass-backups` (`.dump.cbk2`) | Giống Mô hình A |
| **Network Load Balancer (L4), VCN, NAT/Service GW, Bastion, Vault HSM, Email 3k/tháng** | Miễn phí (`$0`) | Đầy đủ | Đầy đủ |

---

## 2. Hai Mô Hình Triển Khai

- **Mô hình A (Khởi chạy nhanh 1 máy ARM `2 OCPU / 12 GB` + 1 máy `E2.1.Micro`):**
  - ARM VM (`campass-arm-prod`, Private Subnet `10.0.2.x`, `assign_public_ip = false`): chạy `caddy` (mTLS) + `web` (`campass_runtime`) + `cron-worker` + `postgres` (`campass_db_internal`, `internal: true`).
  - AMD Micro VM (`campass-amd-monitor`): chạy `deploy/oracle/docker-compose.monitor.yml` (Uptime Kuma `384M` + Deep Probe) độc lập hoàn toàn.
- **Mô hình B (Tách tầng 2 máy ARM `2 × 2 OCPU / 12 GB` ở 2 Fault Domains khác nhau + 1 máy `E2.1.Micro`):**
  - ARM VM #1 (`FAULT-DOMAIN-1`, App Node): chạy `caddy + web + cron-worker`, trỏ `POSTGRES_HOST=<IP_PRIVATE_VM_2>` (`10.0.2.x`).
  - ARM VM #2 (`FAULT-DOMAIN-2`, Private DB Node): chỉ chạy container `postgres` (mở UFW `5432` duy nhất cho `10.0.0.0/16`, gắn `campass-pgdata-vol`).
  - **Nâng cấp từ Mô hình A → Mô hình B** chỉ cần đổi duy nhất `POSTGRES_HOST=10.0.2.x` trong `/etc/campass/.env.production` (cùng `DATABASE_URL` / `DATABASE_MIGRATOR_URL`)!

---

## 3. Săn Slot ARM `2 OCPU / 12 GB` Tại Singapore (Không Rơi Xuống 1C/6G OOM)

1. Tạo tệp cấu hình cục bộ (đã chặn bởi `.gitignore`, tuyệt đối không commit OCID):
   ```bash
   cp deploy/oracle/.env.sniper.example deploy/oracle/.env.sniper
   chmod 600 deploy/oracle/.env.sniper
   # Điền OCI_COMPARTMENT_OCID, OCI_AVAILABILITY_DOMAIN, OCI_SUBNET_OCID, OCI_ARM_IMAGE_OCID, OCI_SSH_PUBLIC_KEY...
   ```
2. Chạy sniper xoay vòng cả 3 Fault Domains (`FAULT-DOMAIN-1..3`) cho máy đầu tiên (`all-in-one` hoặc `app`):
   ```bash
   bash deploy/oracle/retry-arm-fd-sniper.sh
   ```
3. *(Tùy chọn Mô hình B)* Săn máy ARM thứ 2 chuyên dụng cho PostgreSQL ở Fault Domain khác (ví dụ bỏ qua FD-1 của máy 1):
   ```bash
   OCI_VM_ROLE=db \
   OCI_INSTANCE_DISPLAY_NAME=campass-arm-db \
   OCI_EXCLUDE_FAULT_DOMAIN=FAULT-DOMAIN-1 \
   OCI_NLB_OCID="" \
   bash deploy/oracle/retry-arm-fd-sniper.sh
   ```

---

## 4. Khóa Biên Mạng Cloudflare CIDR + Caddy mTLS

1. Áp dụng Terraform (`infra/oci-terraform/`): Security List chỉ mở TCP `80/443` cho **15 dải IPv4 chính thức của Cloudflare + VCN `10.0.0.0/16`**, SSH `22` chỉ mở từ VCN/Bastion (`10.0.0.0/16`), `arm_assign_public_ip = false`.
2. Trên ARM VM (truy cập qua OCI Bastion SSH Session), tải chứng chỉ Cloudflare Authenticated Origin Pulls CA và cài Origin Cert (chi tiết tại `deploy/oracle/certs/README.md`):
   ```bash
   sudo mkdir -p /etc/campass/certs && sudo chmod 700 /etc/campass/certs
   sudo curl -fsSL https://developers.cloudflare.com/ssl/static/authenticated_origin_pull_ca.pem \
     -o /etc/campass/certs/cloudflare-origin-pull-ca.pem
   sudo chmod 644 /etc/campass/certs/cloudflare-origin-pull-ca.pem
   # Dán origin-cert.pem (0644) và origin-key.pem (0600) vào /etc/campass/certs/
   ```
3. Trên **Cloudflare Dashboard**:
   - **SSL/TLS → Overview**: `Full (strict)`.
   - **SSL/TLS → Origin Server**: bật **Authenticated Origin Pulls = ON**.
   - **DNS**: Trỏ bản ghi `A` (Proxied / Orange Cloud) của `campass.doantunanghy.dpdns.org` về IP tĩnh của NLB.

---

## 5. Khởi Tạo 3 Tầng Role PostgreSQL (`NOSUPERUSER`) & Khởi Chạy Stack

1. Chuẩn bị `/etc/campass/.env.production` dựa trên `deploy/oracle/env.production.template` (hoặc kéo từ OCI Vault bằng `fetch-vault-secrets.sh`, giữ `chmod 600`):
   - `POSTGRES_SUPERUSER` (`campass_pg_admin`): chỉ dùng bootstrap container Postgres, bị xóa sạch khỏi môi trường runtime của `web`.
   - `DATABASE_MIGRATOR_URL` (`campass_migrator`, `NOSUPERUSER`, `statement_timeout=0`): chạy migration & `pg_dump`.
   - `DATABASE_URL` (`campass_runtime`, `NOSUPERUSER NOBYPASSRLS`, `statement_timeout=15s`, khóa `UPDATE/DELETE` trên 4 bảng sổ cái): tài khoản duy nhất của Next.js `web`.
2. Khởi chạy PostgreSQL và áp dụng role ít đặc quyền (idempotent, an toàn chạy lại nhiều lần):
   ```bash
   cd /opt/campass
   docker compose -f deploy/oracle/docker-compose.prod.yml up -d postgres
   set -a && . /etc/campass/.env.production && set +a
   sudo -E bash deploy/oracle/postgres/ensure-least-privilege-roles.sh
   ```
3. Chạy migration bằng quyền `campass_migrator`, rồi bật toàn bộ stack (`web`, `caddy`, `cron-worker`):
   ```bash
   docker compose -f deploy/oracle/docker-compose.prod.yml --profile migrate run --rm --no-deps migrator
   docker compose -f deploy/oracle/docker-compose.prod.yml up -d --build --remove-orphans
   ```
4. *(Nếu chạy Mô hình B — 2 VM ARM)*:
   - Trên **DB VM**: `POSTGRES_BIND_IP=<PRIVATE_IP_DB_VM> docker compose -f deploy/oracle/docker-compose.prod.yml up -d postgres`
   - Trên **App VM**: đặt `POSTGRES_HOST=<PRIVATE_IP_DB_VM>` trong `/etc/campass/.env.production` và chạy:
     ```bash
     docker compose -f deploy/oracle/docker-compose.prod.yml --profile migrate run --rm --no-deps migrator
     docker compose -f deploy/oracle/docker-compose.prod.yml up -d --no-deps --build web caddy cron-worker
     ```
5. Khởi chạy **Uptime Kuma độc lập** trên máy `VM.Standard.E2.1.Micro`:
   ```bash
   cd /opt/campass
   docker compose -f deploy/oracle/docker-compose.monitor.yml up -d --build
   ```

---

## 6. Lịch Cron Tự Động 26 Bảng & Diễn Tập Phục Hồi Thảm Họa (`.dump.cbk2`)

Container `campass-cron-worker` (đóng sẵn trong `Dockerfile.cron`, không chạy `apk add` lúc khởi động) tự chạy 4 tác vụ giờ Việt Nam (`Asia/Ho_Chi_Minh`):
- `* * * * *`: Đẩy Outbox & dọn ảnh mồ côi (`/api/internal/cron/outbox`).
- `*/5 * * * *`: Hết hạn lịch hẹn treo & cứu đồ tặng `0đ` (`/api/internal/cron/maintenance?task=expire_appointments`).
- `0 2 * * *`: Dọn rác đêm đủ 26 bảng (`/api/internal/cron/maintenance?task=nightly_cleanup`).
- `30 2 * * *`: `pg_dump -Fc -Z6` (`statement_timeout=0`) → mã hóa streaming `CAMPASS_BK_V2` (`AES-256-GCM` khung 64KB) → giải mã xác thực toàn luồng + header `PGDMP` → đẩy streaming lên OCI Object Storage (`oci-s3-upload.mjs`, fail-closed).

**Diễn tập khôi phục định kỳ vào DB Staging/Scratch (tuyệt đối không trỏ vào Production):**
```bash
BACKUP_FILE=/var/backups/campass/campass-YYYY-MM-DD_023000.dump.cbk2 \
BACKUP_ENCRYPTION_KEY="<your-key>" \
DR_TARGET_DIRECT_URL="postgresql://campass_migrator:<pw>@127.0.0.1:5433/campass_dr_drill" \
pnpm run verify:dr-drill
```
Lệnh sẽ giải mã luồng `CAMPASS_BK_V2`, khôi phục bằng `pg_restore`, kiểm chứng đủ **26/26 bảng nghiệp vụ**, RLS và 5 Trigger bất biến, đồng thời in thời gian RTO thực tế.
