'use client';

import React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  Clock,
  Lock,
  MapPin,
  ShieldCheck,
} from 'lucide-react';
import { useCamPassStore } from '@/components/shared/CamPassInteractiveContext';
import { Button } from '@/components/ui/button';
import { ResponsiveSheet } from '@/components/ui/responsive-sheet';

const SAFETY_RULES = [
  {
    icon: ShieldCheck,
    color: 'bg-[#ECFDF5] text-[#059669]',
    title: '100% Phi lợi nhuận — Tuyệt đối KHÔNG cọc tiền trước',
    body: 'CamPass không thu phí trung gian và không giữ tiền hộ. Nếu ai yêu cầu chuyển khoản đặt cọc giữ đồ trước khi gặp mặt, hãy dừng giao dịch và bấm Báo cáo tin ngay.',
  },
  {
    icon: MapPin,
    color: 'bg-sky-50 text-sky-700',
    title: 'Luôn gặp trực tiếp tại điểm hẹn công cộng có bảo vệ',
    body: 'Ưu tiên cổng trường Đại học (Cổng Parabol BKHN, Sảnh A1 NEU, Cổng 144 Xuân Thủy, Sảnh Alpha FPT Hòa Lạc), sảnh KTX, nhà sách lớn hoặc các nhà ga Metro 2A & 3.',
  },
  {
    icon: Lock,
    color: 'bg-[#EEF2FF] text-[#4F46E5]',
    title: 'Ẩn số điện thoại AES-256 chống spam & gọi rác',
    body: 'SĐT của cả người đăng và người hỏi mua được bảo vệ kín, chỉ tự động mở khóa cho đúng 2 bên ngay khi lịch hẹn xem đồ đã được chốt.',
  },
  {
    icon: Clock,
    color: 'bg-amber-50 text-[#B45309]',
    title: 'Bảo vệ đặc biệt cho học sinh THPT 16–17 tuổi',
    body: 'Khung giờ hẹn an toàn từ 07:00 – 19:00 ban ngày, chỉ chọn điểm công cộng có bảo vệ/camera và khuyến khích đi cùng bạn bè hoặc người thân.',
  },
  {
    icon: BadgeCheck,
    color: 'bg-emerald-50 text-[#047857]',
    title: 'Kiểm tra hiện trạng thực tế & Ưu tiên Huy hiệu .edu.vn',
    body: 'Với đồ điện gia dụng (quạt, đèn, ấm siêu tốc) hoặc máy tính Casio/phụ kiện, hãy thử nguồn và kiểm tra kỹ ngay tại điểm hẹn trước khi xác nhận pass xong.',
  },
];

export function SafetyRulesModal(): React.JSX.Element {
  const { safetyModalOpen, setSafetyModalOpen } = useCamPassStore();

  return (
    <ResponsiveSheet
      open={safetyModalOpen}
      onOpenChange={setSafetyModalOpen}
      title="Quy tắc An toàn Cộng đồng CamPass Hà Nội"
      description="5 nguyên tắc cốt lõi giúp sinh viên & học sinh 16+ gặp mặt xem đồ trực tiếp an toàn tuyệt đối."
      desktopClassName="max-w-xl"
    >
      <div className="space-y-3">
        {SAFETY_RULES.map(({ icon: Icon, color, title, body }) => (
          <div
            key={title}
            className="flex items-start gap-3 rounded-2xl border border-slate-200/80 bg-[#F6F8FA] p-3.5"
          >
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${color}`}
            >
              <Icon className="h-4 w-4" />
            </span>
            <div className="space-y-0.5">
              <p className="text-xs font-bold text-slate-900 sm:text-[13px]">
                {title}
              </p>
              <p className="text-xs leading-relaxed text-slate-600">{body}</p>
            </div>
          </div>
        ))}

        <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-xs text-amber-950">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
          <span>
            Mọi tin đăng hàng cấm học đường (Vape/Pod, pháo, sách scan lậu) hoặc dụ cọc tiền đều bị
            gỡ vĩnh viễn.
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <Button
            type="button"
            variant="default"
            onClick={() => setSafetyModalOpen(false)}
          >
            Đã hiểu quy tắc an toàn
          </Button>
          <Link
            href="/safety"
            onClick={() => setSafetyModalOpen(false)}
            className="inline-flex items-center gap-1 text-xs font-bold text-[#059669] hover:underline"
          >
            Xem cẩm nang chi tiết
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
    </ResponsiveSheet>
  );
}
