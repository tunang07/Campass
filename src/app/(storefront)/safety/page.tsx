import type { Metadata } from 'next';
import Link from 'next/link';
import { ShieldCheck, TrainFront, Clock, AlertOctagon, MapPin, Mail } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PUBLIC_SUPPORT_EMAIL } from '@/lib/domain';

export const metadata: Metadata = {
  title: 'Hướng dẫn gặp mặt an toàn tại Hà Nội',
  description:
    'Hướng dẫn chọn điểm hẹn công cộng an toàn quanh các trường ĐH/THPT, Ga Metro 2A Cát Linh – Hà Đông, Metro 3 Nhổn – Cầu Giấy và quy tắc phòng chống lừa đảo cọc tiền.',
  alternates: { canonical: '/safety' },
};

export default function SafetyPage(): React.JSX.Element {
  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
      <div className="space-y-2">
        <Badge variant="default">An toàn giao dịch</Badge>
        <h1 className="text-2xl font-bold tracking-tight text-[#1C1917] sm:text-3xl">
          Hướng dẫn gặp mặt an toàn tại Hà Nội
        </h1>
        <p className="text-sm leading-relaxed text-[#57534E]">
          Các nguyên tắc giúp bạn mua bán, trao đổi đồ cũ quanh trường an tâm và tránh rủi ro.
        </p>
      </div>

      <Card className="border-amber-200 bg-amber-50/50">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base text-amber-950">
            <AlertOctagon className="h-5 w-5 text-[#B45309]" />
            Không chuyển khoản đặt cọc trước
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm leading-relaxed text-[#1C1917]">
          <p>
            • Từ chối mọi yêu cầu chuyển khoản giữ đồ hoặc truy cập đường link thanh toán lạ.
          </p>
          <p>
            • Chỉ thanh toán trực tiếp sau khi gặp mặt và kiểm tra kỹ tình trạng món đồ.
          </p>
        </CardContent>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <TrainFront className="h-5 w-5 text-[#065F46]" />
              Chọn điểm hẹn công cộng
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm leading-relaxed text-[#57534E]">
            <ul className="list-disc space-y-1.5 pl-5">
              <li>Sảnh ga Metro 2A (Cát Linh – Hà Đông) hoặc Metro 3 (Nhổn – Cầu Giấy).</li>
              <li>Cổng chính trường đại học, thư viện hoặc sảnh ký túc xá có bảo vệ.</li>
              <li>Ưu tiên khu vực đông người, đủ ánh sáng.</li>
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Clock className="h-5 w-5 text-[#065F46]" />
              Lưu ý cho thành viên 16–17 tuổi
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm leading-relaxed text-[#57534E]">
            <ul className="list-disc space-y-1.5 pl-5">
              <li>Hẹn gặp vào ban ngày trong khung giờ <strong>07:00 – 19:00</strong>.</li>
              <li>Chọn điểm công cộng có bảo vệ hoặc camera.</li>
              <li>Nên đi cùng bạn bè hoặc người thân khi nhận đồ.</li>
            </ul>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="h-5 w-5 text-[#065F46]" />
            Báo cáo vi phạm &amp; Hỗ trợ
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm leading-relaxed text-[#57534E]">
          <p>
            Nếu gặp tin đăng hàng cấm, hành vi yêu cầu cọc trước hoặc dấu hiệu gian lận, hãy bấm{' '}
            <strong>Báo cáo tin đăng</strong> trên bài viết hoặc gửi email trực tiếp cho đội ngũ
            CamPass.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button asChild variant="default" size="sm">
              <Link href="/search">
                <MapPin className="h-4 w-4" />
                Khám phá tin đăng
              </Link>
            </Button>
            <a
              href={`mailto:${PUBLIC_SUPPORT_EMAIL}?subject=Bao%20cao%20an%20toan%20CamPass`}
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
