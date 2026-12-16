'use client';

import React from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'motion/react';
import {
  CalendarCheck,
  CheckCircle2,
  Copy,
  MessageSquare,
  PackageOpen,
  RotateCcw,
} from 'lucide-react';
import type { ListingImageItem } from '@/db/schema';
import { getOptimizedImageKitUrl } from '@/lib/imagekit-url';
import {
  cn,
  formatReferencePriceVnd,
  stripGiveawayTitlePrefix,
} from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

export interface BundleItemView {
  id: string;
  slug: string;
  title: string;
  priceVnd: number;
  originalPriceVnd: number | null;
  isGiveaway: boolean;
  status: string;
  condition: string;
  images: ListingImageItem[];
}

export type BundleFilterMode = 'active' | 'all' | 'passed';

export function BundleItemsGrid({
  orderedItems,
  filterMode,
  onFilterModeChange,
  remainingActiveCount,
  totalCount,
  passedCount,
  isOwner,
  pendingItemId,
  onToggleItemPassed,
  onCopyCleanCaption,
}: {
  orderedItems: readonly BundleItemView[];
  filterMode: BundleFilterMode;
  onFilterModeChange: (mode: BundleFilterMode) => void;
  remainingActiveCount: number;
  totalCount: number;
  passedCount: number;
  isOwner: boolean;
  pendingItemId: string | null;
  onToggleItemPassed: (item: BundleItemView, markAsPassed: boolean) => void;
  onCopyCleanCaption: () => void;
}): React.JSX.Element {
  return (
    <section className="space-y-4">
      <Tabs
        value={filterMode}
        onValueChange={(next) =>
          onFilterModeChange(
            next === 'active' || next === 'passed' ? next : 'all'
          )
        }
        className="space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold tracking-tight text-slate-900">
            Danh sách món đồ trong Combo
          </h2>

          <TabsList
            aria-label="Lọc trạng thái món trong Combo"
            className="border border-slate-200/80 bg-white p-1"
          >
            <TabsTrigger
              value="active"
              className="text-xs font-bold tabular-nums data-[state=active]:bg-slate-900 data-[state=active]:text-white"
            >
              Còn hàng ({remainingActiveCount})
            </TabsTrigger>
            <TabsTrigger
              value="all"
              className="text-xs font-bold tabular-nums data-[state=active]:bg-slate-900 data-[state=active]:text-white"
            >
              Tất cả ({totalCount})
            </TabsTrigger>
            <TabsTrigger
              value="passed"
              className="text-xs font-bold tabular-nums data-[state=active]:bg-slate-900 data-[state=active]:text-white"
            >
              Đã pass ({passedCount})
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value={filterMode} className="mt-0">
          {orderedItems.length === 0 ? (
            <div className="surface-card rounded-2xl p-8 text-center text-sm text-slate-500">
              {filterMode === 'active'
                ? 'Tất cả món đồ trong Combo này đã có chủ mới!'
                : 'Chưa có món đồ nào ở trạng thái này.'}
            </div>
          ) : (
            <div className="grid gap-3">
              <AnimatePresence initial={false}>
                {orderedItems.map((item) => {
                  const isCrossedOut = item.status !== 'ACTIVE';
                  const isReserved = item.status === 'RESERVED';
                  const thumbUrl = item.images[0]?.url
                    ? getOptimizedImageKitUrl(item.images[0].url, 'card420')
                    : null;
                  const isUpdating = pendingItemId === item.id;

                  return (
                    <motion.div
                      key={item.id}
                      layout
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: isCrossedOut ? 0.58 : 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.98 }}
                      transition={{ duration: 0.2 }}
                      className={cn(
                        'surface-card flex flex-col justify-between gap-3.5 rounded-2xl p-3.5 sm:flex-row sm:items-center sm:p-4',
                        isCrossedOut && 'bg-slate-50/90'
                      )}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3.5">
                        <Link
                          href={`/items/${item.slug}`}
                          className="relative h-20 w-24 shrink-0 overflow-hidden rounded-xl bg-[#EEF2F6]"
                        >
                          {thumbUrl ? (
                            <img
                              src={thumbUrl}
                              alt={item.title}
                              loading="lazy"
                              decoding="async"
                              className={cn(
                                'h-full w-full object-cover',
                                isCrossedOut && 'grayscale'
                              )}
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-slate-400">
                              <PackageOpen className="h-6 w-6" />
                            </div>
                          )}
                        </Link>

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {item.status === 'PASSED' ? (
                              <Badge variant="neutral">
                                <CheckCircle2 className="h-3 w-3" />
                                Đã có chủ mới
                              </Badge>
                            ) : isReserved ? (
                              <Badge variant="warning">Đang có người hẹn</Badge>
                            ) : item.isGiveaway ? (
                              <Badge variant="giveaway">Tặng 0đ</Badge>
                            ) : (
                              <Badge variant="default">Còn hàng</Badge>
                            )}
                          </div>

                          <Link
                            href={`/items/${item.slug}`}
                            className={cn(
                              'block truncate text-[15px] font-bold transition-colors',
                              isCrossedOut
                                ? 'text-slate-500 line-through decoration-slate-400 decoration-2'
                                : 'text-slate-900 hover:text-[#047857]'
                            )}
                          >
                            {stripGiveawayTitlePrefix(item.title)}
                          </Link>

                          <p
                            className={cn(
                              'text-[15px] font-bold tabular-nums',
                              isCrossedOut
                                ? 'text-slate-500 line-through'
                                : item.isGiveaway
                                  ? 'text-[#059669]'
                                  : 'text-slate-900'
                            )}
                          >
                            {item.isGiveaway
                              ? '0đ • Tặng'
                              : formatReferencePriceVnd(item.priceVnd)}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {isOwner ? (
                          isReserved ? (
                            <Button asChild variant="outline" size="sm">
                              <Link href="/appointments">
                                Xem lịch hẹn đang giữ
                              </Link>
                            </Button>
                          ) : item.status === 'PASSED' ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={isUpdating}
                              onClick={() => onToggleItemPassed(item, false)}
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              Mở lại món này
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              variant="subtle"
                              size="sm"
                              disabled={isUpdating}
                              onClick={() => onToggleItemPassed(item, true)}
                              className="border border-emerald-200/80 font-bold"
                            >
                              <CheckCircle2 className="h-4 w-4" />
                              Đánh dấu đã pass
                            </Button>
                          )
                        ) : !isCrossedOut ? (
                          <>
                            <Button asChild variant="outline" size="sm">
                              <Link href={`/messages?listingId=${item.id}`}>
                                <MessageSquare className="h-3.5 w-3.5" />
                                Hỏi mua
                              </Link>
                            </Button>
                            <Button asChild size="sm">
                              <Link href={`/appointments?newListing=${item.id}`}>
                                <CalendarCheck className="h-3.5 w-3.5" />
                                Đặt lịch xem
                              </Link>
                            </Button>
                          </>
                        ) : null}
                      </div>
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>
          )}
        </TabsContent>
      </Tabs>

      {isOwner ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200/80 bg-[#EEF2FF]/70 p-4 text-xs text-indigo-950">
          <p className="leading-relaxed">
            <strong>Mẹo kéo khách nhanh:</strong> Dán 1 link Combo này lên nhóm sinh viên trường.
            Pass xong món nào chỉ cần bấm <strong>&ldquo;Đánh dấu đã pass&rdquo;</strong> — bạn
            không cần phải trả lời &ldquo;món này còn không?&rdquo; nữa!
          </p>
          <Button
            type="button"
            size="sm"
            variant="edu"
            onClick={onCopyCleanCaption}
          >
            <Copy className="h-3.5 w-3.5" />
            Copy Caption sạch đăng Facebook
          </Button>
        </div>
      ) : null}
    </section>
  );
}
