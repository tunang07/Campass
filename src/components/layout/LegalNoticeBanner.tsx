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
      <div className="rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] px-4 py-2.5 text-xs text-[#57534E]">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[#065F46]" />
          <p>
            Kiểm tra đồ trực tiếp tại điểm hẹn trước khi thanh toán.{' '}
            <Link
              href="/safety"
              className="font-medium text-[#065F46] hover:underline"
            >
              Lưu ý an toàn
            </Link>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 p-3.5 text-xs text-[#1C1917]">
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" />
        <p className="leading-relaxed text-[#57534E]">
          <strong className="text-[#1C1917]">Không chuyển cọc trước:</strong> Gặp
          trực tiếp tại cổng trường, sảnh KTX hoặc ga Metro để kiểm tra đồ trước
          khi thanh toán.
        </p>
      </div>
    </div>
  );
}
