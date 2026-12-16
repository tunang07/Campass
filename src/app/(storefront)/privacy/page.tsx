import type { Metadata } from 'next';
import Link from 'next/link';
import {
  Lock,
  Globe2,
  UserX,
  IdCard,
  KeyRound,
  Mail,
  QrCode,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DOMAIN_TOPOLOGY, PUBLIC_SUPPORT_EMAIL } from '@/lib/domain';

export const metadata: Metadata = {
  title: 'Chính sách bảo mật dữ liệu cá nhân',
  description:
    'Minh bạch dữ liệu thu thập theo Luật BVDLCN 2025, không thu ảnh CCCD/thẻ sinh viên, bảo vệ thông tin VietQR P2P, danh mục bên xử lý dữ liệu v5.1 và quyền xóa toàn diện tài khoản.',
};

const DATA_PROCESSORS_V51 = [
  {
    vendor: 'Oracle Cloud Infrastructure (OCI)',
    region: 'Cụm máy chủ Singapore (ap-singapore-1)',
    purpose:
      'Lưu trữ cơ sở dữ liệu PostgreSQL, tệp hình ảnh WebP đã cắt sạch siêu dữ liệu vị trí EXIF GPS (OCI Object Storage) và gửi thư giao dịch (OCI Email Delivery).',
  },
  {
    vendor: 'Cloudflare, Inc.',
    region: 'Mạng biên toàn cầu (PoPs tại Việt Nam & Châu Á – Thái Bình Dương)',
    purpose:
      'Tường lửa ứng dụng WAF, xác thực chống bot tự động Turnstile, phân phối nội dung CDN và định tuyến thư hỗ trợ.',
  },
  {
    vendor: 'Supabase Auth',
    region: 'Singapore (ap-southeast-1)',
    purpose:
      'Xác thực đăng nhập và bảo vệ phiên OAuth / Email (mọi truy cập bảng dữ liệu nghiệp vụ qua PostgREST đều bị khóa bởi RLS).',
  },
  {
    vendor: 'Google Gemini AI (Tùy chọn theo thao tác)',
    region: 'Châu Á – Thái Bình Dương / Global API',
    purpose:
      'Chỉ kích hoạt khi người bán chủ động bấm tính năng gợi ý AI: phân tích hình ảnh đồ vật/phòng trọ đã được máy chủ gỡ bỏ hoàn toàn siêu dữ liệu vị trí EXIF GPS để gợi ý thông tin tin đăng; tuyệt đối không gửi kèm SĐT hay email người dùng.',
  },
  {
    vendor: 'Telegram Bot API (Tùy chọn) & Email dự phòng (Brevo / Resend)',
    region: 'Châu Á / Liên minh Châu Âu (EU)',
    purpose:
      'Telegram chỉ kích hoạt khi người dùng chủ động bấm liên kết nhận tin nhanh; dịch vụ Email dự phòng gửi thông báo lịch hẹn, đề nghị trả giá, tin nhắn mới và mã OTP học thuật .edu.vn.',
  },
  {
    vendor: 'Functional Software, Inc. (Sentry)',
    region: 'Hoa Kỳ (US)',
    purpose:
      'Ghi nhận lỗi vận hành kỹ thuật với bộ lọc tự động xóa SĐT, email, số tài khoản ngân hàng, bản mã và khóa bí mật API trước khi truyền tải.',
  },
] as const;

export default function PrivacyPage(): React.JSX.Element {
  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
      <div className="space-y-2">
        <Badge variant="edu">
          Tuân thủ Luật BVDLCN 2025 (PDPL) &amp; NĐ 147/2024
        </Badge>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
          Chính sách bảo mật dữ liệu cá nhân và quyền riêng tư
        </h1>
        <p className="text-sm leading-relaxed text-slate-600">
          CamPass áp dụng nguyên tắc thu thập tối thiểu dữ liệu cần thiết để kết nối lịch hẹn học
          đường tại Hà Nội, mã hóa xác thực ngữ cảnh thông tin nhạy cảm và bảo đảm đầy đủ quyền của
          chủ thể dữ liệu theo Luật Bảo vệ Dữ liệu Cá nhân 2025.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <IdCard className="h-5 w-5 text-emerald-600" />
            1. Không thu thập ảnh CCCD hay Thẻ sinh viên &amp; Tách sạch EXIF GPS ảnh đăng
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm leading-relaxed text-slate-700">
          <p>
            • CamPass <strong>tuyệt đối không yêu cầu chụp, tải lên hoặc lưu trữ ảnh CCCD, CMND hay
            Thẻ học sinh/sinh viên</strong> nhằm triệt tiêu rủi ro lộ lọt giấy tờ định danh.
          </p>
          <p>
            • Mọi ảnh đồ vật tải lên đều được máy chủ kiểm tra cấu trúc nhị phân và bóc sạch siêu dữ
            liệu vị trí <code>EXIF GPS</code> / <code>XMP</code> trước khi lưu trữ hoặc xử lý.
          </p>
          <p>
            • Huy hiệu Sinh viên <code>.edu.vn</code> được xác thực duy nhất bằng mã 6 chữ số gửi từ{' '}
            <code>{DOMAIN_TOPOLOGY.transactionalSenderEmail}</code> tới hộp thư đại học; mã xác thực
            được băm một chiều HMAC-SHA256 và tự động xóa sau khi hết hạn.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound className="h-5 w-5 text-indigo-600" />
            2. Bảo vệ số điện thoại bằng AES-256-GCM gắn AAD và chỉ mở khi đã chốt lịch hẹn
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm leading-relaxed text-slate-700">
          <p>
            • Số điện thoại liên hệ không bao giờ lưu dưới dạng văn bản thường mà luôn được mã hóa
            <code>AES-256-GCM</code> gắn dữ liệu xác thực ngữ cảnh (<code>AAD</code>) theo từng chủ
            sở hữu.
          </p>
          <p>
            • Số điện thoại không hiển thị công khai trên tin đăng hay hồ sơ. Máy chủ chỉ cho phép
            hai bên tham gia lịch hẹn bấm mở xem riêng khi lịch hẹn đang ở trạng thái đã xác nhận
            chốt giờ và địa điểm, kèm giới hạn tần suất và nhật ký đối soát bất biến.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <QrCode className="h-5 w-5 text-emerald-700" />
            3. Dữ liệu Tài khoản Nhận Chuyển khoản P2P VietQR Napas 247 (Tùy chọn)
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm leading-relaxed text-slate-700">
          <p>
            • Người bán có thể <strong>tự nguyện</strong> cấu hình thông tin nhận chuyển khoản gồm mã
            ngân hàng (<code>bank_bin</code>), số tài khoản được mã hóa <code>AES-256-GCM</code> gắn
            ngữ cảnh xác thực <code>AAD</code> và tên chủ tài khoản in hoa không dấu.
          </p>
          <p>
            • Thông tin này chỉ được máy chủ giải mã để tạo mã QR chuyển khoản P2P trực tiếp giữa
            người mua và người bán của đúng lịch hẹn đã chốt trong khung thời gian{' '}
            <strong>&le; 2 giờ trước giờ hẹn (<code>T - 2h</code>)</strong> nhằm ngăn chặn hành vi gạ
            chuyển cọc sớm từ xa.
          </p>
          <p>
            • CamPass <strong>không giữ tiền hộ</strong>, không kết nối ví trung gian và{' '}
            <strong>xóa trắng ngay lập tức</strong> toàn bộ <code>bank_bin</code>, số tài khoản mã
            hóa và tên chủ tài khoản ngay khi người bán bấm gỡ thông tin hoặc xóa tài khoản.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Globe2 className="h-5 w-5 text-sky-600" />
            4. Minh bạch danh mục các bên xử lý dữ liệu và địa điểm lưu trữ (Kiến trúc v5.1)
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-slate-700">
          <p className="leading-relaxed">
            Theo quy định minh bạch hoạt động xử lý và chuyển dữ liệu cá nhân xuyên biên giới tại
            Luật Bảo vệ Dữ liệu Cá nhân 2025, CamPass công khai đầy đủ các bên xử lý dữ liệu và khu
            vực lưu trữ thực tế:
          </p>
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 text-slate-800">
                <tr>
                  <th className="px-3 py-2.5 font-bold">Bên Xử lý Dữ liệu</th>
                  <th className="px-3 py-2.5 font-bold">Khu vực Máy chủ</th>
                  <th className="px-3 py-2.5 font-bold">Phạm vi &amp; Điều kiện Xử lý</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {DATA_PROCESSORS_V51.map((row) => (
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
            5. Quyền xóa vĩnh viễn tài khoản toàn diện và liên hệ bảo vệ dữ liệu
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm leading-relaxed text-slate-700">
          <p>
            Bạn có toàn quyền thực hiện <strong>Xóa vĩnh viễn tài khoản</strong> tự phục vụ bất kỳ
            lúc nào mà không cần chờ duyệt thủ công. Khi kích hoạt, hệ thống thực thi nguyên tử trên
            toàn bộ cơ sở dữ liệu:
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              Xóa trắng vĩnh viễn số điện thoại mã hóa, thông tin tài khoản nhận chuyển khoản VietQR,
              mã OTP học thuật, danh sách yêu thích, từ khóa theo dõi Wishlist và toàn bộ kênh thông
              báo (Telegram <code>chat_id</code>, khóa Web Push).
            </li>
            <li>
              Hủy an toàn các lịch hẹn đang chờ (hoàn trả điểm cam kết <code>CamCoin</code> cho đối
              tác và mở khóa các món đồ <code>0đ</code> đang giữ chỗ), đóng toàn bộ yêu cầu cần mua,
              đề nghị trả giá, tin đăng và Combo chuyển trọ.
            </li>
            <li>
              Ẩn danh hóa họ tên, email, ngày sinh, nội dung tin nhắn chat cũ đã gửi và xếp hàng xóa
              vật lý toàn bộ tệp ảnh thuộc sở hữu trên kho lưu trữ đối tượng (OCI Object Storage /
              CDN), đồng thời khóa vĩnh viễn không cho kích hoạt lại tài khoản đã xóa.
            </li>
            <li>
              Giữ toàn vẹn các sổ cái điểm cộng đồng và nhật ký kiểm toán bất biến ở trạng thái ẩn
              danh để chống gian lận hệ thống.
            </li>
          </ul>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button asChild variant="destructive" size="sm">
              <Link href="/dashboard/profile#danger-zone">
                <Lock className="h-4 w-4" />
                Đến trang Quản lý &amp; Xóa tài khoản
              </Link>
            </Button>
            <a
              href={`mailto:${PUBLIC_SUPPORT_EMAIL}?subject=Yeu%20cau%20bao%20ve%20du%20lieu%20-%20CamPass`}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:underline"
            >
              <Mail className="h-4 w-4" />
              Gửi yêu cầu bảo vệ dữ liệu: {PUBLIC_SUPPORT_EMAIL}
            </a>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
