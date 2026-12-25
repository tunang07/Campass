'use client';

import React, { useMemo } from 'react';
import Link from 'next/link';
import { parseAsString, useQueryState } from 'nuqs';
import { MapPin, PackageOpen, RotateCcw } from 'lucide-react';
import {
  BundleCard,
  type BundleCardData,
} from '@/components/bundles/BundleCard';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  BUNDLE_AREA_FILTER_OPTIONS,
  filterBundlesByArea,
  normalizeBundleAreaFilterKey,
  type BundleAreaFilterKey,
} from '@/lib/bundles/pricing';
import { cn } from '@/lib/utils';

export function BundlesCatalogClient({
  bundles,
}: {
  bundles: BundleCardData[];
}): React.JSX.Element {
  const [rawArea, setRawArea] = useQueryState(
    'area',
    parseAsString.withDefault('all').withOptions({
      shallow: true,
      history: 'replace',
    })
  );

  const activeArea: BundleAreaFilterKey = normalizeBundleAreaFilterKey(rawArea);

  const countsByArea = useMemo(() => {
    const map: Record<BundleAreaFilterKey, number> = {
      all: bundles.length,
      'bach-kinh-xay': 0,
      'cau-giay': 0,
      'hoa-lac': 0,
      'dong-da': 0,
      'thanh-xuan': 0,
      'ha-dong': 0,
      'gia-lam': 0,
    };
    for (const opt of BUNDLE_AREA_FILTER_OPTIONS) {
      if (!opt.district) continue;
      map[opt.key] = bundles.filter(
        (b) => b.hanoiDistrict === opt.district
      ).length;
    }
    return map;
  }, [bundles]);

  const filteredBundles = useMemo(
    () => filterBundlesByArea(bundles, activeArea),
    [bundles, activeArea]
  );

  const activeAreaOption =
    BUNDLE_AREA_FILTER_OPTIONS.find((opt) => opt.key === activeArea) ??
    BUNDLE_AREA_FILTER_OPTIONS[0]!;

  const selectArea = (key: BundleAreaFilterKey) => {
    void setRawArea(key === 'all' ? null : key);
  };

  return (
    <Tabs
      value={activeArea}
      onValueChange={(next) =>
        selectArea(normalizeBundleAreaFilterKey(next))
      }
      className="space-y-5"
    >
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <TabsList
            aria-label="Lọc combo dọn phòng theo khu vực trường"
            className="no-scrollbar flex max-w-full items-center gap-1.5 overflow-x-auto bg-transparent p-0 pb-0.5"
          >
            {BUNDLE_AREA_FILTER_OPTIONS.map((opt) => {
              const isSelected = activeArea === opt.key;
              const count = countsByArea[opt.key];

              return (
                <TabsTrigger
                  key={opt.key}
                  value={opt.key}
                  className={cn(
                    'inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-xs font-medium transition-colors',
                    isSelected
                      ? 'border-[#065F46] bg-[#065F46] text-white shadow-[0_1px_2px_rgba(6,95,70,0.18)] data-[state=active]:bg-[#065F46] data-[state=active]:text-white'
                      : 'border-[#E7E5E0] bg-white text-[#57534E] hover:border-[#D6D3CD] hover:bg-[#F5F4F0] hover:text-[#1C1917]'
                  )}
                >
                  {opt.key !== 'all' ? (
                    <MapPin
                      className={cn(
                        'h-3 w-3 shrink-0',
                        isSelected ? 'text-emerald-200' : 'text-[#78716C]'
                      )}
                    />
                  ) : null}
                  <span>{opt.label}</span>
                  {count > 0 ? (
                    <span
                      className={cn(
                        'rounded-full px-1.5 py-0.2 text-[10px] font-semibold tabular-nums',
                        isSelected
                          ? 'bg-white/20 text-white'
                          : 'bg-[#F5F4F0] text-[#57534E]'
                      )}
                    >
                      {count}
                    </span>
                  ) : null}
                </TabsTrigger>
              );
            })}
          </TabsList>

          <span className="text-xs text-[#78716C] tabular-nums">
            {filteredBundles.length} combo đang mở
          </span>
        </div>
      </div>

      <TabsContent value={activeArea} className="mt-0">
        {filteredBundles.length === 0 ? (
          <div className="surface-card flex flex-col items-center justify-center gap-3 rounded-xl p-10 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#F5F4F0] text-[#78716C]">
              <PackageOpen className="h-6 w-6" />
            </span>
            <p className="text-sm font-semibold text-[#1C1917]">
              {activeArea === 'all'
                ? 'Chưa có combo dọn phòng nào đang mở'
                : `Chưa có combo dọn phòng nào tại khu vực ${activeAreaOption.label}`}
            </p>
            <p className="max-w-md text-xs leading-relaxed text-[#57534E]">
              {activeArea === 'all'
                ? 'Bạn sắp chuyển phòng trọ hoặc tốt nghiệp? Tạo ngay danh sách thanh lý nhiều món trong 1 đường link.'
                : `Chưa có sinh viên nào đăng combo tại cụm ${activeAreaOption.label} (${activeAreaOption.areaHint}). Bạn có thể xem toàn bộ Hà Nội hoặc tạo combo đầu tiên cho khu trọ mình.`}
            </p>
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              {activeArea !== 'all' ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => selectArea('all')}
                  className="border-[#D6D3CD] bg-white text-[#1C1917] hover:bg-[#F5F4F0]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Xem tất cả khu vực
                </Button>
              ) : null}
              <Button
                asChild
                size="sm"
                className="bg-[#065F46] text-white hover:bg-[#047857]"
              >
                <Link href="/bundles/new">Tạo combo ngay</Link>
              </Button>
            </div>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {filteredBundles.map((bundle) => (
              <BundleCard key={bundle.id} bundle={bundle} />
            ))}
          </div>
        )}
      </TabsContent>
    </Tabs>
  );
}
