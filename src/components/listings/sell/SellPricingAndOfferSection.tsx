'use client';

import React from 'react';
import { Check, Gift } from 'lucide-react';
import { PriceBandChips } from '@/components/listings/PriceBandChips';
import { MINOR_MAX_LISTING_PRICE_VND } from '@/lib/age-guard';
import { cn } from '@/lib/utils';
import { Input, Label } from '@/components/ui/input';

const QUICK_PRICE_CHIPS = [
  { label: '20k', value: 20000 },
  { label: '50k', value: 50000 },
  { label: '100k', value: 100000 },
  { label: '150k', value: 150000 },
  { label: '250k', value: 250000 },
] as const;

export type SellConditionValue = 'LIKE_NEW' | 'GOOD' | 'FAIR' | 'WELL_USED';

const CONDITION_CHIPS: Array<{ value: SellConditionValue; label: string }> = [
  { value: 'LIKE_NEW', label: 'Như mới 95–99%' },
  { value: 'GOOD', label: 'Còn tốt' },
  { value: 'FAIR', label: 'Khá ổn' },
  { value: 'WELL_USED', label: 'Dùng nhiều' },
];

export function SellPricingAndOfferSection({
  isMinor,
  isGiveaway,
  priceVnd,
  originalPriceVnd,
  autoAcceptFloorPriceVnd,
  condition,
  selectedCategorySlug,
  onToggleGiveaway,
  onPriceChange,
  onOriginalPriceChange,
  onAutoAcceptFloorChange,
  onConditionChange,
}: {
  isMinor: boolean;
  isGiveaway: boolean;
  priceVnd: string;
  originalPriceVnd: string;
  autoAcceptFloorPriceVnd: string;
  condition: SellConditionValue;
  selectedCategorySlug?: string;
  onToggleGiveaway: () => void;
  onPriceChange: (val: string) => void;
  onOriginalPriceChange: (val: string) => void;
  onAutoAcceptFloorChange: (val: string) => void;
  onConditionChange: (val: SellConditionValue) => void;
}): React.JSX.Element {
  const numericPrice = Number(priceVnd || '0');

  return (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={isGiveaway}
        onClick={onToggleGiveaway}
        className={cn(
          'flex w-full items-center justify-between gap-3 rounded-xl border p-4 text-left transition-all cursor-pointer',
          isGiveaway
            ? 'border-emerald-400 bg-[#ECFDF5]'
            : 'border-slate-200 bg-slate-50 hover:border-emerald-300'
        )}
      >
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#ECFDF5] text-[#047857]">
            <Gift className="h-5 w-5" />
          </span>
          <div>
            <p className="text-sm font-semibold text-slate-900">
              Tặng miễn phí 0đ cho khóa dưới
            </p>
            <p className="text-xs text-slate-600">
              Đặt giá 0đ và ưu tiên sinh viên .edu.vn trong 15 phút đầu
            </p>
          </div>
        </div>
        <span
          className={cn(
            'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors',
            isGiveaway ? 'bg-[#047857]' : 'bg-slate-300'
          )}
        >
          <span
            className={cn(
              'inline-block h-5 w-5 transform rounded-full bg-white transition-transform',
              isGiveaway ? 'translate-x-6' : 'translate-x-1'
            )}
          />
        </span>
      </button>

      {!isGiveaway ? (
        <div className="space-y-3">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="sell-price">
                Giá tham khảo (VNĐ) {isMinor ? '(tối đa 3.000.000đ)' : ''}
              </Label>
              <Input
                id="sell-price"
                type="number"
                min={0}
                max={isMinor ? MINOR_MAX_LISTING_PRICE_VND : 50000000}
                step={1000}
                required
                value={priceVnd}
                onChange={(e) => onPriceChange(e.target.value)}
                className="font-bold tabular-nums"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sell-orig-price">
                Giá mua mới ban đầu (tùy chọn)
              </Label>
              <Input
                id="sell-orig-price"
                type="number"
                min={0}
                step={1000}
                value={originalPriceVnd}
                onChange={(e) => onOriginalPriceChange(e.target.value)}
                placeholder="VD: 150000"
                className="tabular-nums"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-slate-600">
              Chọn nhanh:
            </span>
            {QUICK_PRICE_CHIPS.map((chip) => {
              const active = numericPrice === chip.value;
              return (
                <button
                  key={chip.value}
                  type="button"
                  onClick={() => onPriceChange(String(chip.value))}
                  className={cn(
                    'min-h-9 rounded-full border px-3 text-xs font-semibold transition-colors tabular-nums cursor-pointer',
                    active
                      ? 'border-[#047857] bg-[#ECFDF5] text-[#047857]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  )}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>

          <PriceBandChips
            categorySlug={selectedCategorySlug}
            condition={condition}
            selectedPriceVnd={numericPrice}
            maxPriceVnd={isMinor ? MINOR_MAX_LISTING_PRICE_VND : undefined}
            onSelectPrice={(val) => onPriceChange(String(val))}
          />

          {numericPrice >= 20_000 ? (
            <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <Label htmlFor="sell-secret-floor" className="text-xs">
                Giá sàn tự chốt bí mật (tùy chọn — ẩn hoàn toàn với người mua)
              </Label>
              <Input
                id="sell-secret-floor"
                type="number"
                min={Math.ceil(numericPrice * 0.5)}
                max={Math.max(0, numericPrice - 1000)}
                step={5000}
                value={autoAcceptFloorPriceVnd}
                onChange={(e) => onAutoAcceptFloorChange(e.target.value)}
                placeholder={`VD: ${Math.max(
                  Math.ceil(numericPrice * 0.5),
                  Math.round((numericPrice * 0.9) / 5000) * 5000
                )}`}
                className="bg-white tabular-nums"
              />
              <p className="text-[11px] text-slate-500">
                Khi người mua bấm trả giá 1 chạm (-5% / -10% / -15%) đạt từ mức này trở lên, hệ
                thống tự chốt hẹn ngay (50% đến &lt; 100% giá niêm yết).
              </p>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="space-y-2">
        <Label>Tình trạng thực tế</Label>
        <div className="flex flex-wrap gap-2">
          {CONDITION_CHIPS.map((opt) => {
            const active = condition === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => onConditionChange(opt.value)}
                className={cn(
                  'inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors cursor-pointer',
                  active
                    ? 'border-[#047857] bg-[#ECFDF5] text-[#047857]'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                )}
              >
                {active ? <Check className="h-3.5 w-3.5" /> : null}
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}
