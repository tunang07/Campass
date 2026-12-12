import React from 'react';
import Link from 'next/link';
import { ShieldCheck, AlertTriangle } from 'lucide-react';

export function LegalNoticeBanner({
  compact = false,
}: {
  compact?: boolean;
}): React.JSX.Element {
  if (compact) {
    return (
      <div className="rounded-2xl border border-emerald-200/80 bg-[#ECFDF5] px-4 py-3 text-xs text-[#065F46]">
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#059669]" />
          <p className="leading-relaxed">
            <strong>100% Phi lợi nhuận — 0đ trung gian:</strong> CamPass không giữ tiền hộ và không
            thu phí trung gian. Hai bên tự kiểm tra hiện trạng khi{' '}
            <Link
              href="/safety"
              className="font-semibold text-[#047857] underline underline-offset-2"
            >
              gặp trực tiếp tại điểm hẹn an toàn
            </Link>
            .
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-amber-200/80 bg-amber-50/85 p-4 text-xs text-slate-800">
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
        <div className="space-y-1">
          <p className="font-bold text-slate-900">
            Nguyên tắc An toàn Cộng đồng CamPass Hà Nội
          </p>
          <p className="leading-relaxed text-slate-700">
            CamPass là bảng tin cộng đồng <strong>100% Phi lợi nhuận — 0đ trung gian</strong>.
            Tuyệt đối <strong>không chuyển khoản đặt cọc trước</strong>. Luôn gặp trực tiếp tại điểm
            hẹn an toàn (cổng trường có bảo vệ, sảnh KTX, nhà sách hoặc ga Metro 2A/3).
          </p>
        </div>
      </div>
    </div>
  );
}
