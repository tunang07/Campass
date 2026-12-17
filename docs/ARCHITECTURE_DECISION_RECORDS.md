# CamPass v6.0 — Architecture Decision Records (10 Senior ADRs & 1,000 CCU Engineering Proofs)

Tài liệu này tổng hợp **10 Quyết định Kiến trúc Cốt lõi (ADR-01 → ADR-10)** của nền tảng **CamPass v6.0**, được thiết kế để chịu tải **1.000+ CCU thực tế** với chi phí vận hành hạ tầng **\$0.00/tháng** trên Oracle Cloud PAYG Always Free + Cloudflare Free Tiers, đồng thời tuân thủ nghiêm ngặt khung pháp lý Việt Nam (Luật BVDLCN 2025, Luật Trẻ em 2016, Nghị định 52/2013/NĐ-CP & 85/2021/NĐ-CP).

---

## ADR-01: Mô hình Tách Đôi Máy Chủ ARM 2 Fault Domains (Split-VM Model B — \$0.00/tháng)

- **Bối cảnh**: Hạn mức Oracle Cloud Always Free cung cấp tối đa `4 OCPU / 24 GB RAM` (Ampere A1 ARM), `2 × AMD E2.1.Micro`, và `200 GB` Block Storage. Nếu gom Next.js + PostgreSQL + Cron chung vào 1 VM 4GB–12GB duy nhất, một đột biến GC của Node.js hoặc truy vấn FTS nặng có thể kéo sập I/O của DB.
- **Quyết định**: Tách thành **2 máy chủ ARM (`2 × 2 OCPU / 12 GB RAM`)** đặt trên 2 miền lỗi phần cứng độc lập:
  - `FAULT-DOMAIN-1` (Public Subnet qua Cloudflare mTLS Authenticated Origin Pulls): `Next.js 16.5 Standalone` (`3 GB`), `Caddy 2`, `campass-ws` WebSocket Sidecar (`512 MB`), `Valkey 8` (`512 MB`), `cron-worker`.
  - `FAULT-DOMAIN-2` (Private Subnet không có Public IP, `0` internet ingress): `PostgreSQL 16` chuyên dụng (`10 GB` container, `shared_buffers = 3GB`, `effective_cache_size = 8GB`) + `PgBouncer` Transaction Pooler (`:6543`, dồn 1.000 kết nối client xuống 45 backend).
  - `AMD E2.1.Micro` độc lập giám sát Uptime Kuma từ bên ngoài; tổng dung lượng ổ đĩa đúng bằng `4 × 50 GB = 200 GB` kèm `oci_budget_alert_rule` cảnh báo ngay từ ngưỡng `\$0.50`.
- **Hệ quả**: Tách biệt hoàn toàn CPU/RAM giữa tầng App và tầng DB, loại bỏ SPOF phần cứng vật lý mà vẫn giữ hóa đơn `\$0.00/tháng`.

---

## ADR-02: Xác thực PostgreSQL 16 Tự Chủ (`scrypt` + Cookie HMAC `< 0.05ms` + `session_version`)

- **Bối cảnh**: Gọi `supabase.auth.getUser()` qua mạng ngoại vi ở mỗi SSR request tốn `45–120ms` RTT và vướng giới hạn tốc độ của GoTrue Free Tier khi 1.000 CCU đồng loạt truy cập (`~220+ RPS`). Ngoài ra, bắn email xác nhận tự động khi đăng ký mới gây nguy cơ Hard-Bounce làm hỏng uy tín tên miền gửi thư.
- **Quyết định**: Xây dựng bảng `public.auth_accounts` lưu mật khẩu băm `scrypt` (`N=16384, r=8, p=1`, so sánh `timingSafeEqual`) và phát hành cookie `HttpOnly` `campass_session` ký bằng `HMAC-SHA256` dẫn xuất qua `HKDF`.
  - Tại `src/proxy.ts` và tầng SSR: xác thực chữ ký HMAC thuần CPU trong `< 0.05ms` (`0` gọi mạng ngoài).
  - Thu hồi phiên tức thì trên mọi thiết bị thông qua đối chiếu cột `users.session_version === cookie.sver` ngay trong cùng truy vấn DAL đọc hồ sơ người dùng (`0` truy vấn SQL phát sinh thêm).
  - **Chính sách `0%` Hard-Bounce**: Tuyệt đối không bắn email tự động tới địa chỉ chưa xác thực khi đăng ký tài khoản.

---

## ADR-03: Chống Cụm Bơm Điểm Uy Tín Lollipop bằng Độ Dẫn Đồ Thị Cục Bộ $\Phi(S) < 0.25$

- **Bối cảnh**: Kiểm tra ngây thơ `connectedComponent.size <= 5` bị đánh bại dễ dàng bởi đòn tấn công **Lollipop Sybil**: kẻ gian lập 4 tài khoản clone giao dịch vòng tròn với nhau rồi cho 1 clone mua 1 món đồ 20.000đ từ sinh viên thật để nối vào thành phần liên thông lớn toàn trường (`size > 500`).
- **Quyết định**:
  1. Chuyển sang tính **Độ dẫn Đồ thị Cục bộ (Local Subgraph Conductance)** trên đa đồ thị có trọng số giao dịch 30 ngày:
     $$\Phi(S) = \frac{|\partial S|}{\text{vol}(S)}$$
     với điều kiện mở rộng lõi biconnected (chỉ kết nạp đỉnh nối với `>= 2` thành viên trong $S$ và có `>= 50%` giao dịch nằm trong $S$). Cụm Lollipop có $\Phi(S) = 1/11 \approx 0.091 < 0.25$ bị chặn 100%, trong khi nhóm 3 bạn cùng lớp giao dịch thật với bên ngoài có $\Phi(S) \ge 0.50$ không bao giờ bị chặn oan.
  2. Chặn bơm khống giá tham chiếu khi tính nhiệt độ uy tín bằng `Math.min(agreedReferencePriceVnd, listing.priceVnd)` ở cả luồng PIN lẫn QR Handshake.

---

## ADR-04: Bus Sự Kiện WebSocket Toàn Sàn `campass-ws` (`Write-via-Action, Push-via-WS, Catchup-via-Delta`)

- **Bối cảnh**: HTTP Polling thuần ở 1.000 CCU tạo hàng trăm truy vấn `SELECT messages` mỗi giây; ngược lại gửi lệnh ghi qua WebSocket dễ làm lệch phân quyền RBAC, Turnstile và Idempotency.
- **Quyết định**:
  - **Ghi**: 100% đi qua Next.js Server Actions (`Action Gateway` + Zod + Rate-limit + Transaction). Ngay trong Transaction ghi, phát `SELECT pg_notify('campass_realtime', payload)`.
  - **Đẩy (`< 30ms`)**: Sidecar `campass-ws` (RFC 6455 thuần Node.js 22 + `postgres` `LISTEN`) xác thực cookie `campass_session` bằng HMAC cục bộ, đẩy khung tin nhắn Chat, gạch chéo món trong Combo (`bundle:<slug>`), hoàn tất QR Handshake và ngắt kết nối tức thì (`FORCE_DISCONNECT` code `4001`) khi thu hồi phiên.
  - **Bù dữ liệu**: Ngay khi `ws.onopen`, client gọi 1 lần Delta Cursor `(created_at, id)` và tạm dừng hoàn toàn HTTP Polling suốt thời gian kênh WS mở.

---

## ADR-05: Định Tuyến Lưu Trữ Kép (`OCI S3 20GB + Cloudflare R2 10GB`) & WAL PITR 5 Phút

- **Bối cảnh**: OCI Object Storage Always Free cho `20 GB` nhưng giới hạn `50.000` API requests/tháng; Cloudflare R2 Free cho `10 GB` và tới `1.000.000` Class A PUTs/tháng (`\$0` phí egress).
- **Quyết định**:
  - Xây dựng `createDualS3SmartRouterAdapter` ký AWS SigV4 thuần TypeScript: ưu tiên ghi PUT lên Cloudflare R2 để bảo toàn hạn mức request của OCI, tự động failover sang OCI S3 trong `0ms` nếu R2 trả lỗi `5xx`, kèm `Cache-Control: public, max-age=31536000, immutable` sau Cloudflare CDN.
  - Tự động thu gom rác vòng đời: ảnh đính kèm trong Chat tự chuyển `PENDING_DELETE` sau **60 ngày**, ảnh tin đăng đã `PASSED`/`REMOVED` dọn sau **30 ngày**.
  - Sao lưu thảm họa kép: Snapshot đêm `.dump.cbk2` + đẩy phân đoạn WAL 5 phút nén & mã hóa luồng `CAMPASS_BK_V2` (`AES-256-GCM` 64KB frames) lên R2 đạt **`RPO < 5 phút`**.

---

## ADR-06: Nền Tảng Kết Nối Thuần Túy, Cắt Cọc CamCoin Bậc Thang & Check-in Điểm Hẹn

- **Bối cảnh**: CamPass không thu hộ, không giữ tiền pháp định (Escrow) để không vướng giấy phép Trung gian Thanh toán và không bị kéo vào tranh chấp hậu kiểm vật lý. Tuy nhiên cần cơ chế răn đe bùng hẹn hiệu quả.
- **Quyết định**:
  - **Tự chịu trách nhiệm vật lý 100% tại điểm hẹn**: Khi hai bên đã gặp mặt trực tiếp, kiểm tra đồ và quét QR / đọc PIN hoàn tất `COMPLETED_PASSED`, nền tảng không mở khiếu nại bảo hành hay đóng băng điểm thưởng sau bàn giao.
  - **Dời hẹn đồng thuận 1 lần (`0` phạt)** (`PROPOSE_RESCHEDULE` / `ACCEPT_RESCHEDULE`).
  - **Cắt cọc CamCoin Tổng-Bằng-Không (Zero-Sum Slashing)** khi đơn phương hủy muộn lịch `CONFIRMED_RESERVED`: trước `>= 3h` hoàn 100% (`0°C`); từ `1h–3h` cắt `30%` cọc chuyển đền đối phương (`-0.4°C`); sát giờ `< 1h` cắt `100%` cọc chuyển đền đối phương (`-1.5°C`).
  - **Check-in tại điểm hẹn (`T - 15m`) & Ân hạn kẹt xe (`T + 20m`)**: Người báo cáo `FLAG_NO_SHOW` bắt buộc đã Check-in (chỉ lưu bucket khoảng cách làm tròn `50m`, tuyệt đối không lưu tọa độ GPS thô của người dùng!) và chỉ mở nút sau `T + 20 phút`.

---

## ADR-07: Mở Rộng Cộng Đồng Không Rào Cản `.edu.vn` & Hạn Ngạch Hành Vi Hai Làn

- **Bối cảnh**: Khóa cứng `.edu.vn` sẽ loại bỏ học sinh THPT 16–17 tuổi, tân sinh viên chưa được cấp mail trường và người đi làm trẻ quanh khu trọ. Nhưng mở tự do hoàn toàn lại dễ biến sàn thành chợ buôn sỉ tạp hóa.
- **Quyết định**:
  - Mở đăng tin & tạo Combo cho mọi tài khoản từ đủ 16 tuổi; `.edu.vn` trở thành huy hiệu uy tín tự nguyện vĩnh viễn.
  - Tách **2 làn sản phẩm** minh bạch: `COMMUNITY_PASS` (*Chợ Pass Cộng Đồng*) làm mặc định và `NEW_DORM_ESSENTIALS` (*Tiện Ích Trọ Mới*) bị khóa trần `<= 3` tin đang mở/tài khoản cá nhân (`<= 2` với tài khoản mới).
  - Tự động bóc link ngoài trên tài khoản mới chưa có lịch sử giao dịch và ghim vĩnh viễn cảnh báo *"Tuyệt đối không chuyển khoản đặt cọc trước"* kèm nhãn *"Tài khoản chưa xác thực"* trong khung Chat.

---

## ADR-08: Next.js 16.5 `Valkey CacheHandler` & Đồng Bộ Nhãn Cache Hậu Commit / Cron

- **Bối cảnh**: Next.js 16.5 sử dụng kiến trúc `'use cache'` (`cacheComponents: true`) với luồng `ReadableStream<Uint8Array>` đọc một lần duy nhất. Nếu gọi `invalidateListingCaches` bên trong DB Transaction trước khi `COMMIT` hoặc quên xóa nhãn khi Cron thu hồi lịch hẹn quá hạn, người dùng sẽ đọc phải trạng thái cũ (`RESERVED` / `ACTIVE` sai lệch).
- **Quyết định**:
  - Cài đặt `createValkeyCacheHandler` tiêu thụ `ReadableStream` đúng 1 lần, lưu đệm chia sẻ trên Valkey 8 kèm L1 LRU 256 mục và đồng bộ nhãn `vtag:<tag>` tức thì.
  - Đưa 100% lệnh `invalidateListingCaches` / `updateStorefrontCacheTags` ra **ngoài phạm vi DB Transaction** (hậu commit) và tích hợp xóa nhãn tự động ngay trong `/api/internal/cron/maintenance` cùng `Outbox Dispatcher`.

---

## ADR-09: Tìm Kiếm Tiếng Việt Lai (`tsvector` + `pg_trgm`) & Đệm Facet 30 Giây

- **Bối cảnh**: `ILIKE '%token%'` đơn thuần dù có `pg_trgm` vẫn tốn CPU khi kết hợp nhiều từ khóa tiếng Việt bỏ dấu và đếm `GROUP BY district` liên tục trên mọi lượt gõ tìm kiếm.
- **Quyết định**:
  - Bổ sung cột sinh tự động `search_tsv GENERATED ALWAYS AS (to_tsvector('simple', COALESCE(search_text, ''))) STORED` kèm chỉ mục `GIN (search_tsv) WHERE status = 'ACTIVE' AND deleted_at IS NULL`, kết hợp quét tiền tố từ vựng `to_tsquery('simple', 'tok:*')` với `pg_trgm` dự phòng cho từ viết tắt / tiếng lóng sinh viên Hà Nội (`bkhn`, `gt1`, `neu`) và con trỏ phân trang Keyset ký HMAC-SHA256 (`0` `OFFSET`).
  - Đệm kết quả đếm Facet theo Quận/Huyện trong 30 giây bằng bộ nhớ giới hạn 256 khóa để cắt giảm >95% tải `COUNT(*) GROUP BY` dưới ngưỡng 1.000 CCU.

---

## ADR-10: Chuỗi Tuần Hoàn Ẩn Danh `Pass-Chain` & Kiến Trúc Đa Thành Phố / Tuân Thủ BVDLCN 2025

- **Bối cảnh**: Một cuốn giáo trình Giải tích hay chiếc bàn học thường được truyền qua 3–4 thế hệ sinh viên. Hiển thị lịch sử tuần hoàn tạo bản sắc độc nhất cho CamPass, nhưng tiết lộ danh tính các chủ cũ sẽ vi phạm quyền riêng tư.
- **Quyết định**:
  - Tính năng **`1-Chạm Pass Tiếp` (`repassCompletedItemForBuyer`)** chỉ mở cho người mua thật của lịch hẹn `COMPLETED_PASSED`, tự động kế thừa thông số học thuật và tăng `pass_generation` (*"♻️ Đời chủ thứ N trên CamPass"*), đồng thời **ẩn danh 100% danh tính lẫn `media_assets` của toàn bộ các đời chủ trước**.
  - Chuẩn hóa mô hình địa lý động `cities -> districts -> safe_spot_landmarks` (cài sẵn dữ liệu mồi TP.HCM & Đà Nẵng ở trạng thái chờ bật 1 công tắc) và trang **Trung tâm Quyền riêng tư** cho phép người dùng tự tải toàn bộ dữ liệu cá nhân dạng JSON (`Export My Data`) hoặc tự xóa ẩn danh vĩnh viễn theo Luật BVDLCN 2025.
