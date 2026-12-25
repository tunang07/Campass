import type { Metadata } from 'next';
import Link from 'next/link';
import {
  Scale,
  ShieldAlert,
  Users,
  Ban,
  Coins,
  Mail,
  Flag,
  QrCode,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { PUBLIC_SUPPORT_EMAIL } from '@/lib/domain';

export const metadata: Metadata = {
  title: 'Điều khoản sử dụng',
  description:
    'Điều khoản sử dụng, quy định độ tuổi, danh mục hàng cấm và hướng dẫn giao dịch an toàn trên CamPass Hà Nội.',
  alternates: { canonical: '/terms' },
};

export default function TermsPage(): React.JSX.Element {
  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
      <div className="space-y-2">
        <Badge variant="default">Điều khoản sử dụng</Badge>
        <h1 className="text-2xl font-bold tracking-tight text-[#1C1917] sm:text-3xl">
          Điều khoản sử dụng CamPass
        </h1>
        <p className="text-sm leading-relaxed text-[#57534E]">
          Áp dụng cho toàn bộ thành viên sử dụng nền tảng trao đổi giáo trình, đồ học tập và đồ
          phòng trọ tại Hà Nội.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Scale className="h-5 w-5 text-[#065F46]" />
            1. Phạm vi hoạt động
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm leading-relaxed text-[#57534E]">
          <p>
            • CamPass kết nối người mua và người bán gặp mặt trực tiếp tại Hà Nội, không thu phí
            hoa hồng và không giữ tiền hộ.
          </p>
          <p>
            • Hai bên tự kiểm tra tình trạng món đồ và thỏa thuận giao dịch trực tiếp khi gặp mặt.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Users className="h-5 w-5 text-[#065F46]" />
            2. Điều kiện độ tuổi
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm leading-relaxed text-[#57534E]">
          <p>
            • Thành viên cần từ đủ <strong>16 tuổi</strong> trở lên để đăng ký tài khoản.
          </p>
          <p>
            • Thành viên <strong>16–17 tuổi</strong> được áp dụng giới hạn an toàn: giá trị tin đăng
            tối đa 3.000.000đ, không hiển thị danh mục 18+ và hẹn gặp ban ngày (07:00 – 19:00) tại
            điểm công cộng có bảo vệ.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Ban className="h-5 w-5 text-rose-600" />
            3. Hàng hóa không được phép đăng
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2.5 text-sm leading-relaxed text-[#57534E]">
          <ul className="list-disc space-y-1 pl-5">
            <li>Thuốc lá điện tử, Vape, Pod, tinh dầu, rượu bia và đồ uống có cồn.</li>
            <li>Pháo nổ, vũ khí, thuốc kê đơn không phép và hóa chất nguy hiểm.</li>
            <li>Tài liệu scan lậu, khóa học vi phạm bản quyền, đề thi mật.</li>
            <li>Giấy tờ tùy thân, thẻ sinh viên, tài khoản ngân hàng và SIM không chính chủ.</li>
          </ul>
          <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-950">
            <Flag className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" />
            <span>
              Các tin đăng vi phạm hoặc nhận nhiều phản ánh sẽ bị tạm ẩn để Ban quản trị xử lý trong
              24 giờ.
            </span>
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <QrCode className="h-5 w-5 text-[#065F46]" />
            4. Thanh toán trực tiếp
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm leading-relaxed text-[#57534E]">
          <p>
            • Mã VietQR hỗ trợ chuyển khoản trực tiếp giữa người mua và người bán tại điểm hẹn,
            không qua trung gian.
          </p>
          <p>
            • Không chuyển khoản đặt cọc trước khi gặp mặt và kiểm tra trực tiếp món đồ.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Coins className="h-5 w-5 text-[#B45309]" />
            5. Điểm uy tín &amp; CamCoin
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm leading-relaxed text-[#57534E]">
          <p>
            • Độ tin cậy tăng khi bạn xác thực email <code>.edu.vn</code> và giao dịch đúng hẹn;
            giảm nếu hủy sát giờ hoặc không đến điểm hẹn.
          </p>
          <p>
            • CamCoin là điểm thưởng nội bộ dùng để đẩy tin ưu tiên, không nạp bằng tiền mặt và
            không quy đổi ra tiền.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Mail className="h-5 w-5 text-[#065F46]" />
            6. Liên hệ &amp; Khiếu nại
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm leading-relaxed text-[#57534E]">
          <p>
            Mọi phản ánh vi phạm hoặc yêu cầu hỗ trợ xin gửi về:{' '}
            <a
              href={`mailto:${PUBLIC_SUPPORT_EMAIL}`}
              className="font-semibold text-[#065F46] underline underline-offset-2"
            >
              {PUBLIC_SUPPORT_EMAIL}
            </a>
            .
          </p>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E7E5E0] bg-white p-4 text-xs text-[#57534E]">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-[#065F46]" />
          <span>Tài liệu liên quan</span>
        </div>
        <div className="flex gap-4 font-semibold text-[#065F46]">
          <Link href="/privacy" className="hover:underline">
            Chính sách bảo mật
          </Link>
          <Link href="/safety" className="hover:underline">
            Hướng dẫn an toàn
          </Link>
        </div>
      </div>
    </div>
  );
}
