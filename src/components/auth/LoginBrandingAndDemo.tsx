'use client';

import React from 'react';
import {
  CheckCircle2,
  Compass,
  Lock,
  PackageOpen,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export type LocalDemoAccountKey =
  | 'minhHust'
  | 'linhFpt'
  | 'namMinor17'
  | 'adminHanoi';

export function LoginBrandingColumn(): React.JSX.Element {
  return (
    <div className="relative hidden flex-col justify-between bg-gradient-to-br from-[#047857] via-[#059669] to-[#4F46E5] p-8 text-white md:col-span-5 md:flex">
      <div className="space-y-4">
        <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-bold backdrop-blur-xs">
          <Compass className="h-4 w-4" />
          CamPass Hà Nội
        </div>
        <h2 className="text-2xl font-bold leading-snug tracking-tight">
          Bảng tin trao đổi đồ cũ của sinh viên quanh cổng trường
        </h2>
        <p className="text-xs leading-relaxed text-emerald-50/90">
          Dành cho học sinh THPT từ đủ 16 tuổi, sinh viên Đại học và người đi làm trẻ tại TP. Hà
          Nội.
        </p>
      </div>

      <ul className="space-y-3 text-sm font-medium">
        <li className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15">
            <CheckCircle2 className="h-4 w-4" />
          </span>
          <span>Gặp trực tiếp tại trường, không thu phí trung gian</span>
        </li>
        <li className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15">
            <PackageOpen className="h-4 w-4" />
          </span>
          <span>Tạo Combo dọn phòng trong 1 phút để chia sẻ nhóm trường</span>
        </li>
        <li className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15">
            <Lock className="h-4 w-4" />
          </span>
          <span>Ẩn số điện thoại công khai, chỉ mở khi hai bên chốt hẹn</span>
        </li>
      </ul>

      <p className="flex items-center gap-1.5 text-[11px] text-emerald-100/80">
        <ShieldCheck className="h-4 w-4 shrink-0" />
        Không thu ảnh CCCD hay thẻ sinh viên
      </p>
    </div>
  );
}

export function LoginLocalDemoCard({
  isPending,
  onSelectDemo,
}: {
  isPending: boolean;
  onSelectDemo: (demoKey: LocalDemoAccountKey) => void;
}): React.JSX.Element {
  return (
    <div className="surface-card space-y-3 rounded-2xl border-emerald-200/80 bg-[#ECFDF5]/60 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
          <Sparkles className="h-4 w-4 text-[#059669]" />
          Vào nhanh bằng tài khoản mẫu (Môi trường thử nghiệm)
        </p>
        <Badge variant="default">Thử nghiệm</Badge>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="justify-start bg-white text-left"
          disabled={isPending}
          onClick={() => onSelectDemo('minhHust')}
        >
          <UserCheck className="h-4 w-4 shrink-0 text-[#059669]" />
          <span className="truncate">Minh (SV Bách Khoa • .edu.vn)</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="justify-start bg-white text-left"
          disabled={isPending}
          onClick={() => onSelectDemo('linhFpt')}
        >
          <UserCheck className="h-4 w-4 shrink-0 text-[#4F46E5]" />
          <span className="truncate">Linh (SV FPT Hòa Lạc • Combo)</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="justify-start bg-white text-left"
          disabled={isPending}
          onClick={() => onSelectDemo('namMinor17')}
        >
          <UserCheck className="h-4 w-4 shrink-0 text-amber-600" />
          <span className="truncate">Nam (HS THPT Ams • 17 tuổi)</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="justify-start bg-white text-left"
          disabled={isPending}
          onClick={() => onSelectDemo('adminHanoi')}
        >
          <UserCheck className="h-4 w-4 shrink-0 text-slate-700" />
          <span className="truncate">Ban Điều Hành (ADMIN)</span>
        </Button>
      </div>
    </div>
  );
}
