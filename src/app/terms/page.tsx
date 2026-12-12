import type { Metadata } from 'next';
import Link from 'next/link';
import { Scale, ShieldAlert, Users, Ban, Coins, Mail, Flag } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { DOMAIN_TOPOLOGY } from '@/lib/domain';

export const metadata: Metadata = {
  title: 'Điều Khoản Cộng Đồng Phi Thương Mại',
  description:
    'Quy chế vận hành Bảng tin Cộng đồng Sinh viên Phi lợi nhuận CamPass v4.1 tại Hà Nội theo Luật TMĐT 2025, NĐ 85/2021, NĐ 98/2020, BLDS 2015 và Luật BVDLCN 2025.',
};

export default function TermsPage(): React.JSX.Element {
  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
      <div className="space-y-2">
        <Badge variant="default">
          Phiên bản v4.1 • {DOMAIN_TOPOLOGY.productionHost}
        </Badge>
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
          Điều Khoản Sử Dụng & Quy Chế Bảng Tin Cộng Đồng Phi Lợi Nhuận
        </h1>
        <p className="text-sm leading-relaxed text-slate-600">
          CamPass (<em>Campus Pass &amp; Trust Passport</em>) là{' '}
          <strong>
            Bảng tin Cộng đồng Sinh viên Phi lợi nhuận — Hai bên tự kiểm tra hiện trạng và trao đổi
            trực tiếp khi gặp mặt
          </strong>
          , phục vụ học sinh THPT (từ đủ 16 tuổi), sinh viên đại học và người đi làm trẻ tại TP. Hà
          Nội.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Scale className="h-5 w-5 text-emerald-600" />
            1. Định vị Pháp lý Phi Thương mại (Luật TMĐT 2025, NĐ 85/2021 &amp; NĐ 98/2020)
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2.5 text-sm leading-relaxed text-slate-700">
          <p>
            • CamPass <strong>không thu phí hoa hồng tiền thật (VNĐ)</strong>, không thu phí đăng
            tin, không xuất hóa đơn thương mại, không tích hợp cổng thanh toán trực tuyến và tuyệt
            đối <strong>không giữ tiền hộ (Escrow / VietQR trung gian)</strong> dưới bất kỳ hình
            thức nào.
          </p>
          <p>
            • Hệ thống sử dụng nhất quán các khái niệm cộng đồng:{' '}
            <strong>&ldquo;Giá pass tham khảo&rdquo;</strong>,{' '}
            <strong>&ldquo;Tặng 0đ (Cộng đồng)&rdquo;</strong>,{' '}
            <strong>&ldquo;Đặt Lịch Hẹn Xem Đồ&rdquo;</strong> và{' '}
            <strong>&ldquo;Lịch hẹn&rdquo;</strong> — không tồn tại giỏ hàng hay luồng đặt mua/thanh
            toán thương mại điện tử.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Users className="h-5 w-5 text-sky-600" />
            2. Quy định Độ tuổi Động &amp; Bảo vệ Học sinh 16–17 Tuổi (Điều 21 Bộ luật Dân sự 2015)
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2.5 text-sm leading-relaxed text-slate-700">
          <p>
            • <strong>Dưới 16 tuổi (UNDER_16):</strong> Từ chối tuyệt đối đăng ký tài khoản ở cả
            giao diện và máy chủ theo Luật Bảo vệ Dữ liệu Cá nhân 2025.
          </p>
          <p>
            • <strong>Từ đủ 16 đến dưới 18 tuổi (MINOR_16_17 — tính động theo múi giờ
            Asia/Ho_Chi_Minh, không lưu cờ tĩnh):</strong> Tự động chặn danh mục yêu cầu đủ 18 tuổi
            (<code>requires_adult_18_plus = true</code> như xe máy &gt; 50cc, tài sản phải đăng ký
            quyền sở hữu), giới hạn Giá pass tham khảo tối đa{' '}
            <strong>3.000.000 VNĐ/tin</strong>, và bắt buộc hẹn gặp trong khung giờ{' '}
            <strong>07:00 – 19:00</strong> tại các điểm công cộng an toàn (
            <code>is_minor_safe_spot = true</code>) kèm khuyến nghị đi cùng bạn bè hoặc người thân.
          </p>
          <p>
            • Khi thành viên đủ 18 tuổi theo ngày sinh và giờ Việt Nam, quyền nhóm{' '}
            <code>ADULT_18_PLUS</code> tự động kích hoạt theo thời gian thực.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Ban className="h-5 w-5 text-rose-600" />
            3. Danh mục Hàng cấm &amp; Cơ chế Gỡ bỏ Tự động 24 Giờ (NĐ 147/2024)
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2.5 text-sm leading-relaxed text-slate-700">
          <p>
            Nghiêm cấm đăng tải hoặc trao đổi các mặt hàng vi phạm pháp luật Việt Nam và nội quy học
            đường:
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>Thuốc lá điện tử, Vape, Pod, tinh dầu pod, IQOS, rượu bia và đồ uống có cồn.</li>
            <li>Pháo nổ, vũ khí, công cụ hỗ trợ, thuốc kê đơn không phép, hóa chất nguy hiểm.</li>
            <li>Sách scan lậu PDF, khóa học lậu, đề thi mật xâm phạm quyền sở hữu trí tuệ.</li>
            <li>Giấy tờ tùy thân (CCCD/CMND), thẻ học sinh/sinh viên, tài khoản ngân hàng, SIM rác.</li>
          </ul>
          <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-950">
            <Flag className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <span>
              <strong>Quy tắc Tự động Ẩn (Auto-Takedown):</strong> Bất kỳ tin đăng nào nhận từ{' '}
              <strong>&ge; 3 báo cáo</strong> bởi các tài khoản riêng biệt (tuổi tài khoản &ge; 3
              ngày để chống tài khoản ảo phá hoại) sẽ lập tức chuyển sang trạng thái{' '}
              <code>AUTO_HIDDEN_PENDING_MOD</code> và gửi cảnh báo cho Quản trị viên xử lý trong 24h.
            </span>
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Coins className="h-5 w-5 text-amber-600" />
            4. Điểm Cộng đồng CamCoin (Phi Tiền tệ)
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm leading-relaxed text-slate-700">
          <p>
            • <strong>CamCoin</strong> là điểm đóng góp cộng đồng phi tiền tệ (thưởng khi xác thực
            email <code>.edu.vn</code>, tặng giáo trình 0đ, hoàn tất lịch hẹn đúng giờ), dùng để
            đẩy tin ưu tiên theo Quận hoặc cam kết hạn chế bom hẹn.
          </p>
          <p>
            • CamCoin <strong>không thể mua bằng tiền mặt</strong>, không thể rút/quy đổi ra VNĐ và
            không có giá trị thanh toán ngoài hệ thống CamPass.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Mail className="h-5 w-5 text-emerald-600" />
            5. Kênh Tiếp nhận Khiếu nại, Báo cáo Vi phạm &amp; Yêu cầu Gỡ nội dung
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm leading-relaxed text-slate-700">
          <p>
            Mọi phản ánh vi phạm bản quyền, tin đăng hàng cấm hoặc yêu cầu hỗ trợ pháp lý xin gửi về
            hộp thư điều phối chính thức (được định tuyến qua Cloudflare Email Routing):{' '}
            <a
              href={`mailto:${DOMAIN_TOPOLOGY.supportEmail}`}
              className="font-semibold text-emerald-700 underline underline-offset-2"
            >
              {DOMAIN_TOPOLOGY.supportEmail}
            </a>
            .
          </p>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-xs text-slate-600">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-emerald-600" />
          <span>Xem thêm Chính sách Dữ liệu Cá nhân và Cẩm nang An toàn:</span>
        </div>
        <div className="flex gap-3 font-semibold text-emerald-700">
          <Link href="/privacy" className="hover:underline">
            Chính sách Bảo mật (/privacy)
          </Link>
          <Link href="/safety" className="hover:underline">
            Cẩm nang An toàn (/safety)
          </Link>
        </div>
      </div>
    </div>
  );
}
