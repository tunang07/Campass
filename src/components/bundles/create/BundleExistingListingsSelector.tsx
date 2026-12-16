'use client';

import React from 'react';
import Link from 'next/link';
import { Check, PackagePlus, PlusCircle, Sparkles } from 'lucide-react';
import { cn, formatReferencePriceVnd } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/input';

export function BundleModeSwitchTabs({
  mode,
  draftItemsCount,
  existingListingsCount,
  onSelectMode,
}: {
  mode: 'ai_quick' | 'existing';
  draftItemsCount: number;
  existingListingsCount: number;
  onSelectMode: (mode: 'ai_quick' | 'existing') => void;
}): React.JSX.Element {
  return (
    <div className="flex flex-wrap gap-2 border-b border-slate-100 pb-3">
      <button
        type="button"
        onClick={() => onSelectMode('ai_quick')}
        className={cn(
          'inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors cursor-pointer',
          mode === 'ai_quick'
            ? 'border-[#047857] bg-[#047857] text-white'
            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
        )}
      >
        <Sparkles className="h-3.5 w-3.5" />
        Tạo nhanh từ ảnh AI / điền thẻ ({draftItemsCount} món)
      </button>
      <button
        type="button"
        onClick={() => onSelectMode('existing')}
        className={cn(
          'inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors cursor-pointer',
          mode === 'existing'
            ? 'border-[#047857] bg-[#047857] text-white'
            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
        )}
      >
        <PackagePlus className="h-3.5 w-3.5" />
        Gom từ tin đang mở ({existingListingsCount})
      </button>
    </div>
  );
}

export function BundleInsufficientListingsNotice({
  activeCount,
  onSwitchToQuickMode,
}: {
  activeCount: number;
  onSwitchToQuickMode: () => void;
}): React.JSX.Element {
  return (
    <div className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-950">
      <p className="text-sm font-bold">
        Bạn hiện có {activeCount}/2 tin đang mở để gom vào Combo.
      </p>
      <p className="leading-relaxed">
        Bạn có thể dùng ngay nút <strong>Quét ảnh góc phòng bằng AI</strong> ở trên để tạo Combo
        mới trong 60 giây, hoặc đăng thêm món lẻ trước.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={onSwitchToQuickMode}>
          <Sparkles className="h-4 w-4" />
          Tạo Combo mới ngay tại đây
        </Button>
        <Button asChild size="sm" variant="outline">
          <Link href="/sell">
            <PlusCircle className="h-4 w-4" />
            Đăng thêm tin lẻ
          </Link>
        </Button>
      </div>
    </div>
  );
}

export function BundleExistingListingsSelector({
  myActiveListings,
  selectedIds,
  onToggleItem,
}: {
  myActiveListings: readonly { id: string; title: string; priceVnd: number }[];
  selectedIds: readonly string[];
  onToggleItem: (id: string) => void;
}): React.JSX.Element {
  return (
    <div className="space-y-2">
      <Label>
        Chọn 2–15 món đưa vào Combo (Đã chọn:{' '}
        <span className="text-[#059669] tabular-nums">
          {selectedIds.length}
        </span>
        )
      </Label>
      <div className="grid gap-2 sm:grid-cols-2">
        {myActiveListings.map((item) => {
          const checked = selectedIds.includes(item.id);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onToggleItem(item.id)}
              className={cn(
                'flex min-h-12 items-center gap-2.5 rounded-xl border p-3 text-left text-xs transition-all cursor-pointer',
                checked
                  ? 'border-[#059669] bg-[#ECFDF5]/80'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              )}
            >
              <span
                className={cn(
                  'flex h-5 w-5 shrink-0 items-center justify-center rounded-md border',
                  checked
                    ? 'border-[#059669] bg-[#059669] text-white'
                    : 'border-slate-300 bg-white'
                )}
              >
                {checked ? <Check className="h-3.5 w-3.5" /> : null}
              </span>
              <span className="line-clamp-1 flex-1 font-semibold text-slate-900">
                {item.title}
              </span>
              <span className="shrink-0 font-bold text-[#047857] tabular-nums">
                {formatReferencePriceVnd(item.priceVnd)}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
