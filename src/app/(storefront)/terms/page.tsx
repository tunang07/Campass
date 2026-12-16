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
  title: 'Điều khoản sử dụng cộng đồng',
  description:
    'Quy chế vận hành bảng tin cộng đồng sinh viên phi lợi nhuận CamPass tại Hà Nội.',
};

export default function TermsPage(): React.JSX.Element {
  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
      <div className="space-y-2">
        <Badge variant="default">Cộng đồng sinh viên Hà Nội</Badge>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
          Điều khoản sử dụng và quy chế cộng đồng phi lợi nhuận
        </h1>
        <p className="text-sm leading-relaxed text-slate-600">
          CamPass là{' '}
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
            đối <strong>không giữ tiền hộ dưới bất kỳ hình thức nào</strong>.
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
            • <strong>Dưới 16 tuổi:</strong> Không đủ điều kiện đăng ký tài khoản theo Luật Bảo vệ
            Dữ liệu Cá nhân 2025.
          </p>
          <p>
            • <strong>Từ đủ 16 đến dưới 18 tuổi (tính tự động theo ngày sinh và giờ Việt Nam):</strong>{' '}
            Tự động giới hạn các danh mục chỉ dành cho người đủ 18 tuổi (như xe máy &gt; 50cc, tài
            sản cần đăng ký quyền sở hữu), giới hạn Giá pass tham khảo tối đa{' '}
            <strong>3.000.000 VNĐ/tin</strong>, và yêu cầu hẹn gặp trong khung giờ{' '}
            <strong>07:00 – 19:00</strong> tại các điểm hẹn công cộng an toàn kèm khuyến nghị đi
            cùng bạn bè hoặc người thân.
          </p>
          <p>
            • Khi thành viên đủ 18 tuổi theo ngày sinh và giờ Việt Nam, quyền thành viên từ 18 tuổi
            trở lên được mở tự động.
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
              <strong>Tự động tạm ẩn khi có nhiều báo cáo:</strong> Bất kỳ tin đăng nào nhận từ{' '}
              <strong>&ge; 3 báo cáo</strong> từ các tài khoản riêng biệt (đã hoạt động &ge; 3 ngày)
              sẽ tự động tạm ẩn khỏi bảng tin và chuyển cho Ban quản trị kiểm tra trong 24 giờ.
            </span>
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <QrCode className="h-5 w-5 text-emerald-700" />
            4. Thanh toán P2P Trực tiếp qua Mã VietQR Napas 247 tại Điểm hẹn
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2.5 text-sm leading-relaxed text-slate-700">
          <p>
            • CamPass là nền tảng bảng tin kết nối thông tin cộng đồng,{' '}
            <strong>
              không phải trung gian thanh toán, không phải ví điện tử và không nhận/giữ tiền hộ
            </strong>{' '}
            cho bất kỳ bên nào.
          </p>
          <p>
            • Tính năng sinh mã <strong>VietQR Napas 247</strong> chỉ là công cụ hỗ trợ điền sẵn số
            tài khoản người bán và nội dung đối soát cho giao dịch chuyển khoản ngân hàng trực tiếp
            giữa hai cá nhân (P2P), và chỉ mở trong khung{' '}
            <strong>&le; 2 giờ trước giờ hẹn (<code>T - 2h</code>)</strong> trên lịch hẹn đã chốt để
            phòng chống lừa đảo gạ chuyển cọc từ xa.
          </p>
          <p>
            • Hai bên có trách nhiệm <strong>gặp mặt tại điểm hẹn công cộng an toàn, kiểm tra kỹ đúng
            hiện trạng đồ vật thực tế</strong> rồi mới tự thực hiện quét mã QR chuyển khoản trên ứng
            dụng ngân hàng của mình và xác nhận bàn giao.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Coins className="h-5 w-5 text-amber-600" />
            5. Nhiệt độ Uy tín 36.5°C &amp; Sổ cái Điểm Cộng đồng CamCoin (Phi Tiền tệ)
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm leading-relaxed text-slate-700">
          <p>
            • <strong>Nhiệt độ uy tín (khởi điểm 36.5°C):</strong> Phản ánh lịch sử giữ chữ tín thực
            tế của thành viên — tăng khi xác thực hộp thư <code>.edu.vn</code> và hoàn tất giao dịch
            đúng hẹn; giảm khi hủy lịch sát giờ (&lt; 2 giờ) hoặc bị xác nhận bùng hẹn (No-Show).
            Tài khoản có nhiệt độ dưới <strong>34.0°C</strong> sẽ bị tạm hạn chế đặt nhận đồ tặng{' '}
            <code>0đ</code> để bảo vệ cộng đồng.
          </p>
          <p>
            • <strong>Sổ cái CamCoin:</strong> Là sổ cái điểm uy tín cộng đồng bất biến (thưởng khi
            xác thực email <code>.edu.vn</code>, tặng giáo trình <code>0đ</code>, hoàn tất lịch hẹn
            đúng giờ), dùng để đẩy tin ưu tiên theo Quận hoặc đặt cam kết giữ hẹn chống bùng lịch.
          </p>
          <p>
            • CamCoin <strong>không thể nạp/mua bằng tiền mặt</strong>, không thể rút hoặc quy đổi
            thành tiền mặt (VNĐ) và không có giá trị thanh toán ngoài hệ thống CamPass.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Mail className="h-5 w-5 text-emerald-600" />
            6. Kênh Tiếp nhận Khiếu nại, Báo cáo Vi phạm &amp; Yêu cầu Gỡ nội dung
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm leading-relaxed text-slate-700">
          <p>
            Mọi phản ánh vi phạm bản quyền, tin đăng hàng cấm hoặc yêu cầu hỗ trợ pháp lý xin gửi về
            hộp thư điều phối chính thức (được định tuyến qua Cloudflare Email Routing):{' '}
            <a
              href={`mailto:${PUBLIC_SUPPORT_EMAIL}`}
              className="font-semibold text-emerald-700 underline underline-offset-2"
            >
              {PUBLIC_SUPPORT_EMAIL}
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
