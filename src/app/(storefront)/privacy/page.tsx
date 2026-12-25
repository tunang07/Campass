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
  title: 'Chính sách bảo mật',
  description:
    'Chính sách bảo vệ dữ liệu cá nhân, quản lý thông tin liên hệ và quyền xóa tài khoản trên CamPass.',
  alternates: { canonical: '/privacy' },
};

const DATA_PROCESSORS = [
  {
    vendor: 'Vercel',
    region: 'Châu Á (Singapore) & Toàn cầu',
    purpose: 'Vận hành ứng dụng web và kết nối HTTPS.',
  },
  {
    vendor: 'Supabase',
    region: 'Singapore',
    purpose: 'Lưu trữ cơ sở dữ liệu, đăng nhập tài khoản và tin nhắn.',
  },
  {
    vendor: 'Cloudflare',
    region: 'Việt Nam & Châu Á – Thái Bình Dương',
    purpose: 'Bảo mật truy cập, chống spam và lưu trữ hình ảnh tin đăng.',
  },
  {
    vendor: 'ImageKit',
    region: 'Châu Á – Thái Bình Dương',
    purpose: 'Tối ưu tốc độ hiển thị hình ảnh sản phẩm.',
  },
  {
    vendor: 'Resend / Brevo & Telegram',
    region: 'Châu Á / Châu Âu / Hoa Kỳ',
    purpose: 'Gửi mã xác thực .edu.vn, email và thông báo Telegram theo tùy chọn của bạn.',
  },
  {
    vendor: 'Google Gemini',
    region: 'Châu Á – Thái Bình Dương',
    purpose: 'Gợi ý điền nhanh thông tin tin đăng từ ảnh khi bạn chủ động sử dụng.',
  },
  {
    vendor: 'Sentry',
    region: 'Hoa Kỳ',
    purpose: 'Theo dõi lỗi kỹ thuật (đã loại bỏ thông tin liên hệ cá nhân).',
  },
] as const;

export default function PrivacyPage(): React.JSX.Element {
  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
      <div className="space-y-2">
        <Badge variant="edu">Bảo vệ dữ liệu cá nhân</Badge>
        <h1 className="text-2xl font-bold tracking-tight text-[#1C1917] sm:text-3xl">
          Chính sách bảo mật
        </h1>
        <p className="text-sm leading-relaxed text-[#57534E]">
          CamPass chỉ thu thập thông tin tối thiểu cần thiết để bạn đăng tin, nhắn tin và hẹn gặp
          trao đổi đồ an toàn.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <IdCard className="h-5 w-5 text-[#065F46]" />
            1. Thông tin tài khoản và hình ảnh
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm leading-relaxed text-[#57534E]">
          <p>
            • CamPass <strong>không thu thập ảnh CCCD hay thẻ sinh viên</strong>.
          </p>
          <p>
            • Ảnh sản phẩm tải lên được gỡ bỏ thông tin vị trí chụp trước khi hiển thị.
          </p>
          <p>
            • Xác thực sinh viên thực hiện qua mã xác nhận gửi từ{' '}
            <code className="text-[#1C1917]">{DOMAIN_TOPOLOGY.transactionalSenderEmail}</code> tới
            email <code>.edu.vn</code> của bạn.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound className="h-5 w-5 text-[#065F46]" />
            2. Số điện thoại liên hệ
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm leading-relaxed text-[#57534E]">
          <p>
            • Số điện thoại được mã hóa bảo mật và không hiển thị công khai trên tin đăng hay trang
            cá nhân.
          </p>
          <p>
            • Hai bên chỉ có thể xem số điện thoại của nhau sau khi đã chốt lịch hẹn gặp mặt.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <QrCode className="h-5 w-5 text-[#065F46]" />
            3. Thông tin tài khoản ngân hàng (tùy chọn)
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm leading-relaxed text-[#57534E]">
          <p>
            • Người bán có thể thêm tài khoản ngân hàng để tạo mã VietQR nhận chuyển khoản trực tiếp
            khi gặp mặt.
          </p>
          <p>
            • CamPass không giữ tiền hộ và xóa ngay thông tin ngân hàng khi bạn gỡ khỏi hồ sơ hoặc
            xóa tài khoản.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Globe2 className="h-5 w-5 text-[#065F46]" />
            4. Đối tác hạ tầng xử lý dữ liệu
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-[#57534E]">
          <div className="overflow-x-auto rounded-xl border border-[#E7E5E0]">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#FAF9F6] text-[#1C1917]">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Đối tác</th>
                  <th className="px-3 py-2.5 font-semibold">Khu vực</th>
                  <th className="px-3 py-2.5 font-semibold">Mục đích</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E5E0] bg-white">
                {DATA_PROCESSORS.map((row) => (
                  <tr key={row.vendor}>
                    <td className="px-3 py-2.5 font-semibold text-[#1C1917]">{row.vendor}</td>
                    <td className="px-3 py-2.5 text-[#57534E]">{row.region}</td>
                    <td className="px-3 py-2.5 text-[#57534E]">{row.purpose}</td>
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
            5. Quyền tải xuống và xóa tài khoản
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm leading-relaxed text-[#57534E]">
          <p>
            Bạn có thể tải bản sao dữ liệu cá nhân hoặc yêu cầu xóa vĩnh viễn tài khoản bất cứ lúc
            nào trong phần Cài đặt. Khi xóa tài khoản, toàn bộ thông tin liên hệ, tin đăng và hình
            ảnh của bạn sẽ bị gỡ bỏ vĩnh viễn.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button asChild variant="destructive" size="sm">
              <Link href="/dashboard/privacy">
                <Lock className="h-4 w-4" />
                Quản lý quyền riêng tư
              </Link>
            </Button>
            <a
              href={`mailto:${PUBLIC_SUPPORT_EMAIL}?subject=Yeu%20cau%20bao%20ve%20du%20lieu%20-%20CamPass`}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#065F46] hover:underline"
            >
              <Mail className="h-4 w-4" />
              {PUBLIC_SUPPORT_EMAIL}
            </a>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
