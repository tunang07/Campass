'use client';

import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { MarketPriceBand } from '@/actions/listing.actions';
import { PriceBandChips } from '@/components/listings/PriceBandChips';
import { MINOR_16_17_MAX_PRICE_VND } from '@/lib/age-guard';
import type { ValidCategorySlug } from '@/lib/constants/categories';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';

export type DraftCondition = 'LIKE_NEW' | 'GOOD' | 'FAIR' | 'WELL_USED';

export interface DraftBundleItem {
  localId: string;
  title: string;
  categorySlug: ValidCategorySlug;
  condition: DraftCondition;
  priceVnd: string;
  isGiveaway: boolean;
  shortDescription: string;
  confidence?: number;
  initialBand?: MarketPriceBand | null;
}

const CONDITION_OPTIONS: Array<{ value: DraftCondition; label: string }> = [
  { value: 'LIKE_NEW', label: 'Như mới 95–99%' },
  { value: 'GOOD', label: 'Còn tốt' },
  { value: 'FAIR', label: 'Khá ổn' },
  { value: 'WELL_USED', label: 'Dùng nhiều' },
];

export function createEmptyDraftItem(index: number): DraftBundleItem {
  return {
    localId: `draft-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 7)}`,
    title: '',
    categorySlug: 'noi-that-phong-tro',
    condition: 'GOOD',
    priceVnd: '120000',
    isGiveaway: false,
    shortDescription: '',
    initialBand: null,
  };
}

export function BundleDraftItemList({
  draftItems,
  allowedCategories,
  isMinor,
  onAddDraftItem,
  onUpdateDraftItem,
  onRemoveDraftItem,
}: {
  draftItems: DraftBundleItem[];
  allowedCategories: readonly { slug: ValidCategorySlug; name: string }[];
  isMinor: boolean;
  onAddDraftItem: () => void;
  onUpdateDraftItem: (localId: string, patch: Partial<DraftBundleItem>) => void;
  onRemoveDraftItem: (localId: string) => void;
}): React.JSX.Element {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label>
          Danh sách thẻ món trong Combo ({draftItems.length}/15 món — tối thiểu 2 món)
        </Label>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onAddDraftItem}
          disabled={draftItems.length >= 15}
        >
          <Plus className="h-3.5 w-3.5" />
          Thêm món
        </Button>
      </div>

      <div className="space-y-3">
        {draftItems.map((item, idx) => (
          <div
            key={item.localId}
            className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-6 min-w-8 items-center justify-center rounded-full bg-slate-900 px-2 text-xs font-bold text-white tabular-nums">
                  #{String(idx + 1).padStart(2, '0')}
                </span>
                {typeof item.confidence === 'number' ? (
                  <Badge variant="default" className="text-[10px]">
                    AI {Math.round(item.confidence * 100)}%
                  </Badge>
                ) : null}
              </div>

              <button
                type="button"
                onClick={() => onRemoveDraftItem(item.localId)}
                disabled={draftItems.length <= 2}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-40 cursor-pointer"
                aria-label={`Xóa món #${idx + 1}`}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Xóa
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label className="text-xs">Tên món đồ</Label>
                <Input
                  required
                  minLength={3}
                  maxLength={80}
                  value={item.title}
                  onChange={(e) =>
                    onUpdateDraftItem(item.localId, { title: e.target.value })
                  }
                  placeholder="VD: Quạt lửng Senko 3 cánh"
                  className="bg-white"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Danh mục</Label>
                <select
                  value={item.categorySlug}
                  onChange={(e) =>
                    onUpdateDraftItem(item.localId, {
                      categorySlug: e.target.value as ValidCategorySlug,
                      initialBand: null,
                    })
                  }
                  className="flex min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                >
                  {allowedCategories.map((cat) => (
                    <option key={cat.slug} value={cat.slug}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label className="text-xs">Tình trạng</Label>
                <select
                  value={item.condition}
                  onChange={(e) =>
                    onUpdateDraftItem(item.localId, {
                      condition: e.target.value as DraftCondition,
                      initialBand: null,
                    })
                  }
                  className="flex min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                >
                  {CONDITION_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Giá tham khảo (VNĐ)</Label>
                <Input
                  type="number"
                  min={0}
                  max={isMinor ? MINOR_16_17_MAX_PRICE_VND : 50000000}
                  step={5000}
                  disabled={item.isGiveaway}
                  value={item.isGiveaway ? '0' : item.priceVnd}
                  onChange={(e) =>
                    onUpdateDraftItem(item.localId, {
                      priceVnd: e.target.value,
                    })
                  }
                  className="bg-white font-bold tabular-nums"
                />
              </div>

              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateDraftItem(item.localId, {
                      isGiveaway: !item.isGiveaway,
                    })
                  }
                  className={cn(
                    'flex min-h-11 w-full items-center justify-center rounded-xl border text-xs font-semibold transition-colors cursor-pointer',
                    item.isGiveaway
                      ? 'border-emerald-400 bg-[#ECFDF5] text-[#047857]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  )}
                >
                  {item.isGiveaway
                    ? 'Đang tặng miễn phí 0đ'
                    : 'Đặt thành Tặng 0đ'}
                </button>
              </div>
            </div>

            {!item.isGiveaway ? (
              <PriceBandChips
                compact
                categorySlug={item.categorySlug}
                condition={item.condition}
                selectedPriceVnd={Number(item.priceVnd || '0')}
                initialBand={item.initialBand}
                onSelectPrice={(val) =>
                  onUpdateDraftItem(item.localId, { priceVnd: String(val) })
                }
              />
            ) : null}

            <div className="space-y-1">
              <Label className="text-xs">Mô tả ngắn (tùy chọn)</Label>
              <Input
                maxLength={160}
                value={item.shortDescription}
                onChange={(e) =>
                  onUpdateDraftItem(item.localId, {
                    shortDescription: e.target.value,
                  })
                }
                placeholder="VD: Dùng 1 học kỳ, còn hộp và chạy êm..."
                className="bg-white text-xs"
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
