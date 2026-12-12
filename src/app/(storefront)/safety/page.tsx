import type { Metadata } from 'next';
import Link from 'next/link';
import { ShieldCheck, TrainFront, Clock, AlertOctagon, MapPin, Mail } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DOMAIN_TOPOLOGY } from '@/lib/domain';

export const metadata: Metadata = {
  title: 'Cẩm Nang Hẹn Gặp An Toàn Học Đường Hà Nội',
  description:
    'Hướng dẫn chọn điểm hẹn công cộng an toàn quanh các trường ĐH/THPT, Ga Metro 2A Cát Linh – Hà Đông, Metro 3 Nhổn – Cầu Giấy và quy tắc phòng chống lừa đảo cọc tiền.',
};

export default function SafetyPage(): React.JSX.Element {
  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
      <div className="space-y-2">
        <Badge variant="metro">An toàn Học đường Hà Nội • CamPass v4.1</Badge>
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
          Cẩm Nang Hẹn Gặp Xem Đồ An Toàn Tại TP. Hà Nội
        </h1>
        <p className="text-sm leading-relaxed text-slate-600">
          CamPass là <strong>Bảng tin Cộng đồng Sinh viên Phi lợi nhuận</strong> — hai bên tự kiểm
          tra hiện trạng và trao đổi trực tiếp tại điểm công cộng an toàn ở Hà Nội để tiết kiệm 100%
          phí ship và loại bỏ lừa đảo chuyển khoản.
        </p>
      </div>

      <Card className="border-amber-300 bg-amber-50/50">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base text-amber-950">
            <AlertOctagon className="h-5 w-5 text-amber-600" />
            Quy tắc Số 1: Tuyệt đối KHÔNG Chuyển khoản Đặt cọc Tiền mặt Trước
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm leading-relaxed text-slate-800">
          <p>
            • Tuyệt đối từ chối mọi yêu cầu chuyển khoản &ldquo;cọc giữ đồ&rdquo; qua ngân hàng hoặc
            đường link thanh toán lạ. Trên CamPass, việc giữ lịch hẹn hoàn toàn{' '}
            <strong>0 VNĐ</strong> nhờ cơ chế khóa trạng thái <code>RESERVED</code> tự động (hoặc
            dùng điểm cộng đồng <code>CamCoin</code> phi tiền tệ).
          </p>
          <p>
            • Chỉ trao đổi trực tiếp sau khi bạn đã gặp mặt và kiểm tra kỹ tình trạng món đồ.
          </p>
        </CardContent>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <TrainFront className="h-5 w-5 text-indigo-600" />
              Ưu tiên Ga Metro 2A, Metro 3 &amp; Cổng Trường
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm leading-relaxed text-slate-700">
            <p>
              CamPass tích hợp gợi ý điểm hẹn trung gian an toàn dọc tuyến Metro và các cụm trường
              lớn tại Hà Nội:
            </p>
            <ul className="list-disc space-y-1 pl-5">
              <li>Sảnh ga Tuyến Metro 2A (Cát Linh – La Thành – Thượng Đình – Hà Đông...).</li>
              <li>Sảnh ga Tuyến Metro 3 (Nhổn – Minh Khai – Cầu Diễn – ĐHQGHN – Cầu Giấy).</li>
              <li>Cổng chính trường ĐH/THPT có chốt bảo vệ, camera an ninh hoặc khu Hòa Lạc.</li>
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Clock className="h-5 w-5 text-emerald-600" />
              Bảo vệ Bắt buộc Cho Học sinh THPT (16–17 Tuổi)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm leading-relaxed text-slate-700">
            <p>
              Khi bất kỳ bên nào thuộc nhóm <code>MINOR_16_17</code> (tính động theo giờ Việt Nam),
              hệ thống tự động áp dụng quy chuẩn bảo vệ:
            </p>
            <ul className="list-disc space-y-1 pl-5">
              <li>Chỉ cho phép đặt lịch hẹn ban ngày từ <strong>07:00 đến 19:00</strong>.</li>
              <li>
                Chỉ cho phép địa điểm thuộc danh sách <strong>Safe Public Spot</strong> (
                <code>is_minor_safe_spot = true</code>).
              </li>
              <li>Khuyến nghị đi cùng bạn bè hoặc người thân khi đi xem và nhận đồ.</li>
            </ul>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="h-5 w-5 text-emerald-600" />
            Báo cáo Khẩn cấp &amp; Hỗ trợ An toàn Cộng đồng
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm leading-relaxed text-slate-700">
          <p>
            • Nếu phát hiện tin đăng hàng cấm, hành vi đòi cọc tiền trước hoặc dấu hiệu không an
            toàn, hãy nhấn nút <strong>Báo cáo tin đăng</strong> trên bài viết (3 báo cáo độc lập từ
            tài khoản &ge; 3 ngày tuổi sẽ tự động ẩn tin ngay lập tức) hoặc liên hệ trực tiếp đội
            điều phối.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button asChild variant="default" size="sm">
              <Link href="/search">
                <MapPin className="h-4 w-4" />
                Khám phá Tin đăng An toàn Quanh Trường
              </Link>
            </Button>
            <a
              href={`mailto:${DOMAIN_TOPOLOGY.supportEmail}?subject=Bao%20cao%20an%20toan%20CamPass`}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:underline"
            >
              <Mail className="h-4 w-4" />
              Hỗ trợ &amp; Báo cáo: {DOMAIN_TOPOLOGY.supportEmail}
            </a>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
