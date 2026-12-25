'use client';

import React from 'react';
import {
  CheckCircle2,
  Compass,
  Lock,
  PackageOpen,
  ShieldCheck,
} from 'lucide-react';

export function LoginBrandingColumn(): React.JSX.Element {
  return (
    <div className="relative hidden flex-col justify-between bg-[#065F46] p-8 text-white md:col-span-5 md:flex">
      <div className="space-y-4">
        <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-bold">
          <Compass className="h-4 w-4" />
          CamPass Hà Nội
        </div>
        <h2 className="text-2xl font-bold leading-snug tracking-tight">
          Chợ đồ cũ sinh viên quanh các trường Hà Nội
        </h2>
        <p className="text-xs leading-relaxed text-emerald-50/85">
          Trao đổi giáo trình, đồ học tập và đồ phòng trọ trực tiếp tại trường.
        </p>
      </div>

      <ul className="space-y-3 text-sm font-medium">
        <li className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15">
            <CheckCircle2 className="h-4 w-4" />
          </span>
          <span>Gặp trực tiếp tại trường, không phí trung gian</span>
        </li>
        <li className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15">
            <PackageOpen className="h-4 w-4" />
          </span>
          <span>Thanh lý combo phòng trọ gọn trong một liên kết</span>
        </li>
        <li className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15">
            <Lock className="h-4 w-4" />
          </span>
          <span>Bảo mật số điện thoại cá nhân</span>
        </li>
      </ul>

      <p className="flex items-center gap-1.5 text-[11px] text-emerald-100/80">
        <ShieldCheck className="h-4 w-4 shrink-0" />
        Hỗ trợ xác thực email sinh viên .edu.vn
      </p>
    </div>
  );
}
