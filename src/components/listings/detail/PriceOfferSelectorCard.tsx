'use client';

import React from 'react';
import { Loader2, Tag } from 'lucide-react';
import { formatReferencePriceVnd } from '@/lib/utils';

export function PriceOfferSelectorCard({
  priceVnd,
  isSubmittingOffer,
  offerPendingDiscount,
  agreedOfferPriceVnd,
  pendingOfferLabel,
  onSelectDiscount,
}: {
  priceVnd: number;
  isSubmittingOffer: boolean;
  offerPendingDiscount: 5 | 10 | 15 | null;
  agreedOfferPriceVnd: number | null;
  pendingOfferLabel: string | null;
  onSelectDiscount: (discountPercent: 5 | 10 | 15) => void;
}): React.JSX.Element {
  const computeOfferPreviewVnd = (discount: 5 | 10 | 15): number => {
    const raw = priceVnd * (1 - discount / 100);
    const rounded = Math.round(raw / 5_000) * 5_000;
    const maxStrictlyLower = Math.floor((priceVnd - 1) / 5_000) * 5_000;
    return Math.max(5_000, Math.min(maxStrictlyLower, rounded));
  };

  return (
    <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/80 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
          <Tag className="h-3.5 w-3.5 text-[#047857]" />
          Trả giá văn minh (1 chạm)
        </span>
        <span className="text-[10px] text-slate-500">Làm tròn 5.000đ</span>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        {([5, 10, 15] as const).map((pct) => {
          const previewPrice = computeOfferPreviewVnd(pct);
          const loadingThis =
            isSubmittingOffer && offerPendingDiscount === pct;
          return (
            <button
              key={pct}
              type="button"
              disabled={isSubmittingOffer}
              onClick={() => onSelectDiscount(pct)}
              className="flex flex-col items-center justify-center rounded-lg border border-slate-200 bg-white px-2 py-2 text-center transition-colors hover:border-[#047857] hover:bg-[#ECFDF5]/60 disabled:opacity-50 cursor-pointer"
            >
              <span className="inline-flex items-center gap-1 text-xs font-bold text-[#047857]">
                {loadingThis ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : null}
                -{pct}%
              </span>
              <span className="text-[11px] font-semibold text-slate-700 tabular-nums">
                {formatReferencePriceVnd(previewPrice, false)}
              </span>
            </button>
          );
        })}
      </div>

      {agreedOfferPriceVnd ? (
        <p className="rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-[#047857] tabular-nums">
          ✓ Đã tự chốt mức giá{' '}
          {formatReferencePriceVnd(agreedOfferPriceVnd, false)} — bấm Đặt lịch hẹn để giữ món!
        </p>
      ) : pendingOfferLabel ? (
        <p className="rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-600">
          {pendingOfferLabel}
        </p>
      ) : null}
    </div>
  );
}
