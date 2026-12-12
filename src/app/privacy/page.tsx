import type { Metadata } from 'next';
import Link from 'next/link';
import { Lock, Globe2, UserX, IdCard, KeyRound, Mail } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DOMAIN_TOPOLOGY } from '@/lib/domain';

export const metadata: Metadata = {
  title: 'Chính Sách Bảo Vệ Dữ Liệu Cá Nhân (Luật BVDLCN 2025)',
  description:
    'Minh bạch dữ liệu thu thập, chính sách Zero-ID-Card, danh sách 6 đối tác hạ tầng quốc tế (Cloudflare, Vercel, Supabase, ImageKit, Brevo, Sentry) và quyền xóa vĩnh viễn tài khoản.',
};

const INFRA_SUBPROCESSORS = [
  {
    vendor: 'Cloudflare, Inc.',
    region: 'Global Edge Network (PoPs tại Việt Nam & Châu Á – Thái Bình Dương)',
    purpose:
      'Quản lý DNS tên miền doantunanghy.dpdns.org, tường lửa WAF, chống DDoS, giới hạn tốc độ biên (Rate Limiting) và Cloudflare Email Routing (support@doantunanghy.dpdns.org).',
  },
  {
    vendor: 'Vercel Inc.',
    region: 'Global Edge / Châu Á – Thái Bình Dương',
    purpose:
      'Vận hành máy chủ ứng dụng Next.js Fluid Compute, mã hóa đường truyền TLS 1.3, tiêu đề bảo mật CSP và thống kê hiệu năng ẩn danh.',
  },
  {
    vendor: 'Supabase Inc.',
    region: 'Singapore (AWS ap-southeast-1)',
    purpose:
      'Cơ sở dữ liệu PostgreSQL 16 (bật RLS 100% bảng), xác thực phiên SSR và kênh Chat Realtime giới hạn theo thành viên hội thoại.',
  },
  {
    vendor: 'ImageKit.io',
    region: 'Singapore / Global CDN',
    purpose:
      'Lưu trữ và phân phối ảnh đồ cũ đã nén WebP <= 200KB (tự động gọi API xóa ảnh gốc khi người dùng xóa tin đăng hoặc xóa tài khoản).',
  },
  {
    vendor: 'Brevo (Sendinblue)',
    region: 'Liên minh Châu Âu (EU)',
    purpose:
      'Gửi email giao dịch xác thực SPF/DKIM/DMARC từ noreply@doantunanghy.dpdns.org (OTP .edu.vn, nhắc lịch hẹn xem đồ, thông báo Wishlist).',
  },
  {
    vendor: 'Functional Software, Inc. (Sentry)',
    region: 'Hoa Kỳ (US)',
    purpose:
      'Ghi nhận lỗi kỹ thuật với cấu hình khóa thu thập PII (dataCollection tắt userInfo, cookies, httpHeaders, httpBodies) và bộ lọc beforeSend tự động ẩn SĐT, email, cookie trước khi rời máy chủ.',
  },
] as const;

export default function PrivacyPage(): React.JSX.Element {
  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
      <div className="space-y-2">
        <Badge variant="edu">
          Tuân thủ Luật BVDLCN 2025 (PDPL) &amp; NĐ 147/2024
        </Badge>
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
          Chính Sách Bảo Vệ Dữ Liệu Cá Nhân &amp; Quyền Riêng Tư
        </h1>
        <p className="text-sm leading-relaxed text-slate-600">
          CamPass v4.1 áp dụng nguyên tắc <strong>Privacy-by-Design</strong>: thu thập tối thiểu dữ
          liệu phục vụ kết nối lịch hẹn học đường tại Hà Nội, mã hóa dữ liệu nhạy cảm bằng{' '}
          <code>AES-256-GCM</code> và đảm bảo đầy đủ quyền của chủ thể dữ liệu theo Luật Bảo vệ Dữ
          liệu Cá nhân 2025.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <IdCard className="h-5 w-5 text-emerald-600" />
            1. Chính sách Zero-ID-Card (Tuyệt đối không thu thập CCCD / Thẻ Sinh viên)
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm leading-relaxed text-slate-700">
          <p>
            • CamPass <strong>tuyệt đối không yêu cầu chụp, tải lên hoặc lưu trữ ảnh CCCD, CMND hay
            Thẻ học sinh/sinh viên</strong> nhằm triệt tiêu rủi ro lộ lọt giấy tờ định danh.
          </p>
          <p>
            • Huy hiệu Sinh viên <code>.edu.vn</code> được xác thực duy nhất bằng mã OTP 6 chữ số
            gửi từ <code>{DOMAIN_TOPOLOGY.transactionalSenderEmail}</code> tới hộp thư đại học; mã
            OTP được băm một chiều bằng <code>HMAC-SHA256</code> và tự động dọn sạch sau khi hết
            hạn.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound className="h-5 w-5 text-indigo-600" />
            2. Mã hóa Số điện thoại Chuẩn AES-256-GCM &amp; Mở khóa Theo Lịch hẹn
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm leading-relaxed text-slate-700">
          <p>
            • Số điện thoại liên hệ không bao giờ lưu dưới dạng văn bản thuần mà được mã hóa bằng{' '}
            <strong>AES-256-GCM</strong> (IV ngẫu nhiên 12 bytes + AuthTag 16 bytes, định dạng xoay
            khóa <code>v1:&lt;iv&gt;:&lt;tag&gt;:&lt;cipher&gt;</code>).
          </p>
          <p>
            • Số điện thoại không hiển thị công khai trên tin đăng hay hồ sơ. Máy chủ chỉ giải mã
            riêng cho hai bên khi lịch hẹn chuyển sang trạng thái <code>CONFIRMED_RESERVED</code>.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Globe2 className="h-5 w-5 text-sky-600" />
            3. Minh bạch 6 Đối tác Hạ tầng Xử lý Dữ liệu Xuyên biên giới
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-slate-700">
          <p className="leading-relaxed">
            Theo quy định công khai chuyển dữ liệu cá nhân ra nước ngoài tại Luật Bảo vệ Dữ liệu Cá
            nhân 2025, CamPass minh bạch toàn bộ 6 nhà cung cấp hạ tầng xử lý dữ liệu đạt chứng chỉ
            bảo mật quốc tế (SOC2 / ISO 27001):
          </p>
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 text-slate-800">
                <tr>
                  <th className="px-3 py-2.5 font-bold">Đối tác Hạ tầng</th>
                  <th className="px-3 py-2.5 font-bold">Khu vực Máy chủ</th>
                  <th className="px-3 py-2.5 font-bold">Phạm vi Xử lý</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {INFRA_SUBPROCESSORS.map((row) => (
                  <tr key={row.vendor}>
                    <td className="px-3 py-2.5 font-semibold text-slate-900">{row.vendor}</td>
                    <td className="px-3 py-2.5 text-slate-600">{row.region}</td>
                    <td className="px-3 py-2.5 text-slate-700">{row.purpose}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Card className="border-rose-200 bg-rose-50/40">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base text-rose-900">
            <UserX className="h-5 w-5 text-rose-600" />
            4. Quyền Xóa Vĩnh Viễn Tài Khoản (Right to Erasure) &amp; Liên hệ DPO
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm leading-relaxed text-slate-700">
          <p>
            Bạn có toàn quyền thực hiện <strong>Xóa vĩnh viễn tài khoản</strong> tự phục vụ bất kỳ
            lúc nào mà không cần chờ duyệt thủ công. Khi kích hoạt:
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>Xóa vĩnh viễn số điện thoại đã mã hóa (<code>phone_encrypted = NULL</code>).</li>
            <li>Ẩn danh toàn bộ họ tên, email cá nhân, email <code>.edu.vn</code> và xóa ảnh đại diện trên ImageKit CDN.</li>
            <li>Thu hồi tức thì toàn bộ phiên đăng nhập và ẩn các tin đăng đang mở.</li>
            <li>Giữ toàn vẹn bút toán điểm cộng đồng dạng ẩn danh theo yêu cầu đối soát hệ thống.</li>
          </ul>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button asChild variant="destructive" size="sm">
              <Link href="/dashboard/profile#danger-zone">
                <Lock className="h-4 w-4" />
                Đến trang Quản lý &amp; Xóa tài khoản
              </Link>
            </Button>
            <a
              href={`mailto:${DOMAIN_TOPOLOGY.supportEmail}?subject=PDPL%20Data%20Request%20-%20CamPass`}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:underline"
            >
              <Mail className="h-4 w-4" />
              Gửi yêu cầu bảo vệ dữ liệu: {DOMAIN_TOPOLOGY.supportEmail}
            </a>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
