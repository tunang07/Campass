'use client';

import React from 'react';
import {
  ArrowRight,
  Heart,
  MapPin,
  PackageOpen,
  Trash2,
} from 'lucide-react';
import { cn, formatReferencePriceVnd } from '@/lib/utils';
import { useCamPassStore } from '@/components/shared/CamPassInteractiveContext';
import { Badge } from '@/components/ui/badge';
import { ResponsiveSheet } from '@/components/ui/responsive-sheet';

export function SavedItemsDrawer(): React.JSX.Element {
  const {
    savedDrawerOpen,
    savedDrawerTab,
    setSavedDrawerOpen,
    setSavedDrawerTab,
    allListings,
    allBundles,
    savedListingIds,
    savedBundleIds,
    toggleSaveListing,
    toggleSaveBundle,
    openListingDetail,
    openBundleDetail,
  } = useCamPassStore();

  const tab = savedDrawerTab;
  const setTab = setSavedDrawerTab;

  const savedListings = allListings.filter((it) =>
    savedListingIds.includes(it.id)
  );
  const savedBundles = allBundles.filter((b) => savedBundleIds.includes(b.id));

  return (
    <ResponsiveSheet
      open={savedDrawerOpen}
      onOpenChange={setSavedDrawerOpen}
      title="Danh sách đã lưu"
      description="Các món đồ pass & Combo chuyển trọ bạn đánh dấu quan tâm (tự lưu cục bộ)."
      desktopClassName="max-w-lg"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-1 rounded-2xl bg-[#EEF2F6] p-1">
          <button
            type="button"
            onClick={() => setTab('listings')}
            className={cn(
              'min-h-10 rounded-xl text-xs font-bold tabular-nums transition-all cursor-pointer',
              tab === 'listings'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600'
            )}
          >
            Món đồ ({savedListings.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('bundles')}
            className={cn(
              'min-h-10 rounded-xl text-xs font-bold tabular-nums transition-all cursor-pointer',
              tab === 'bundles'
                ? 'bg-white text-[#EA580C] shadow-xs'
                : 'text-slate-600'
            )}
          >
            Combo trọ ({savedBundles.length})
          </button>
        </div>

        {tab === 'listings' ? (
          savedListings.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-[#F6F8FA] p-8 text-center">
              <Heart className="mx-auto h-8 w-8 text-slate-300" />
              <p className="mt-2 text-sm font-bold text-slate-800">
                Chưa có món đồ nào được lưu
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Bấm biểu tượng trái tim trên bất kỳ thẻ đồ pass nào để lưu lại xem sau.
              </p>
            </div>
          ) : (
            <div className="max-h-96 space-y-2.5 overflow-y-auto pr-1">
              {savedListings.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-3"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSavedDrawerOpen(false);
                      openListingDetail(item.id);
                    }}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <p className="line-clamp-1 text-sm font-bold text-slate-900 hover:text-[#047857]">
                      {item.title}
                    </p>
                    <div className="mt-1 flex items-center gap-2 text-xs">
                      <span className="font-bold text-[#059669] tabular-nums">
                        {item.isGiveaway || item.priceVnd <= 0
                          ? 'Tặng 0đ'
                          : formatReferencePriceVnd(item.priceVnd)}
                      </span>
                      <span className="flex items-center gap-0.5 truncate text-slate-500">
                        <MapPin className="h-3 w-3 shrink-0" />
                        {item.landmarkShortName}
                      </span>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleSaveListing(item.id)}
                    aria-label="Bỏ lưu tin"
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )
        ) : (
          <div className="max-h-[420px] space-y-4 overflow-y-auto pr-1">
            {savedBundles.length > 0 ? (
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Combo bạn đã lưu ({savedBundles.length})
                </p>
                {savedBundles.map((bundle) => {
                  const rem = bundle.items.filter((i) => !i.isPassed).length;
                  return (
                    <div
                      key={bundle.id}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-orange-200/80 bg-orange-50/40 p-3"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSavedDrawerOpen(false);
                          openBundleDetail(bundle.id);
                        }}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <div className="mb-1 flex items-center gap-1.5">
                          <Badge variant="default" className="tabular-nums">
                            Còn {rem}/{bundle.items.length} món
                          </Badge>
                          <span className="truncate text-[11px] text-slate-500">
                            {bundle.landmarkShortName}
                          </span>
                        </div>
                        <p className="line-clamp-1 text-sm font-bold text-slate-900">
                          {bundle.title}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleSaveBundle(bundle.id)}
                        aria-label="Bỏ lưu Combo"
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-[#F6F8FA] p-5 text-center">
                <PackageOpen className="mx-auto h-7 w-7 text-slate-300" />
                <p className="mt-1.5 text-sm font-bold text-slate-800">
                  Chưa lưu Combo chuyển trọ nào
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  Bấm biểu tượng trái tim để lưu theo dõi tiến độ dọn phòng, hoặc chọn mở nhanh bên
                  dưới.
                </p>
              </div>
            )}

            {/* Danh sách tất cả Combo đang mở để nhảy thẳng vào 1 chạm */}
            <div className="space-y-2 border-t border-slate-100 pt-3">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Combo đang mở tại Hà Nội ({allBundles.length})
              </p>
              {allBundles.map((bundle) => {
                const rem = bundle.items.filter((i) => !i.isPassed).length;
                const isSaved = savedBundleIds.includes(bundle.id);
                return (
                  <div
                    key={`all-${bundle.id}`}
                    className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-white p-3"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSavedDrawerOpen(false);
                        openBundleDetail(bundle.id);
                      }}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <div className="mb-0.5 flex items-center gap-1.5">
                        <Badge variant="default" className="tabular-nums">
                          Còn {rem}/{bundle.items.length} món
                        </Badge>
                        <span className="truncate text-[11px] text-slate-500">
                          {bundle.landmarkShortName}
                        </span>
                      </div>
                      <p className="line-clamp-1 text-xs font-bold text-slate-900 hover:text-[#EA580C]">
                        {bundle.title}
                      </p>
                    </button>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => toggleSaveBundle(bundle.id, bundle.title)}
                        aria-label={isSaved ? 'Bỏ lưu Combo' : 'Lưu Combo'}
                        className={cn(
                          'inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors cursor-pointer',
                          isSaved
                            ? 'border-rose-200 bg-rose-50 text-rose-500'
                            : 'border-slate-200 text-slate-500 hover:bg-slate-50'
                        )}
                      >
                        <Heart className={cn('h-3.5 w-3.5', isSaved && 'fill-rose-500')} />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSavedDrawerOpen(false);
                          openBundleDetail(bundle.id);
                        }}
                        aria-label="Mở chi tiết Combo"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-orange-50 text-[#EA580C] hover:bg-orange-100 cursor-pointer"
                      >
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </ResponsiveSheet>
  );
}
