'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import {
  ArrowRight,
  BadgeCheck,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Heart,
  MapPin,
  MessageSquare,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { MoveOutCountdown } from '@/components/bundles/MoveOutCountdown';
import { useCamPassStore } from '@/components/shared/CamPassInteractiveContext';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ResponsiveSheet } from '@/components/ui/responsive-sheet';
import { HANOI_DISTRICT_LABELS } from '@/lib/constants/hanoi';
import { cn, formatReferencePriceVnd } from '@/lib/utils';

export function BundleDetailDrawer(): React.JSX.Element {
  const {
    viewer,
    allBundles,
    activeBundleId,
    closeBundleDetail,
    openListingDetail,
    toggleBundleItemPassed,
    savedBundleIds,
    toggleSaveBundle,
    allListings,
    startOrOpenChat,
  } = useCamPassStore();

  const [tabFilter, setTabFilter] = useState<'all' | 'active' | 'passed'>('all');
  const [copied, setCopied] = useState(false);

  const bundle = useMemo(
    () =>
      allBundles.find(
        (b) => b.id === activeBundleId || b.slug === activeBundleId
      ) ?? null,
    [allBundles, activeBundleId]
  );

  const isOwner = Boolean(viewer && bundle && viewer.id === bundle.sellerId);
  const isSaved = bundle ? savedBundleIds.includes(bundle.id) : false;

  const activeItems = useMemo(
    () => (bundle ? bundle.items.filter((i) => !i.isPassed) : []),
    [bundle]
  );
  const passedItems = useMemo(
    () => (bundle ? bundle.items.filter((i) => i.isPassed) : []),
    [bundle]
  );
  const visibleItems = useMemo(() => {
    if (!bundle) return [];
    if (tabFilter === 'active') return activeItems;
    if (tabFilter === 'passed') return passedItems;
    return [...activeItems, ...passedItems];
  }, [bundle, tabFilter, activeItems, passedItems]);

  const totalItems = bundle?.items.length ?? 0;
  const remainingCount = activeItems.length;
  const passedCount = passedItems.length;
  const remainingTotalVnd = activeItems.reduce(
    (sum, it) => sum + (it.isGiveaway ? 0 : it.priceVnd),
    0
  );
  const progressPct =
    totalItems > 0 ? Math.round((passedCount / totalItems) * 100) : 0;

  const handleCopyShareCaption = async () => {
    if (!bundle) return;
    const shareUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}/bundles/${bundle.slug}`
        : `https://campass.doantunanghy.dpdns.org/bundles/${bundle.slug}`;

    const itemLines = activeItems.map(
      (it, idx) =>
        `${idx + 1}. ${it.title} — ${
          it.isGiveaway || it.priceVnd <= 0
            ? 'Tặng 0đ'
            : formatReferencePriceVnd(it.priceVnd)
        }`
    );

    const text = [
      `🔥 ${bundle.title}`,
      `📍 Điểm hẹn an toàn: ${bundle.landmarkShortName} (${HANOI_DISTRICT_LABELS[bundle.hanoiDistrict]})`,
      `✅ Còn ${remainingCount}/${totalItems} món (Tổng tham khảo: ${formatReferencePriceVnd(remainingTotalVnd)}):`,
      ...itemLines,
      bundle.bundleDiscountNote ? `🎁 ${bundle.bundleDiscountNote}` : '',
      `👉 Xem chi tiết & đặt lịch hẹn 0đ trung gian tại: ${shareUrl}`,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast.success(
        'Đã sao chép bài đăng kèm đường dẫn Combo thật! Chỉ cần Dán (Paste) vào Facebook / Zalo.'
      );
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.info(
        'Trình duyệt không cho phép copy tự động — hãy mở trang riêng để copy link.'
      );
    }
  };

  const handleChatAboutBundle = () => {
    if (!bundle) return;
    const firstActive = activeItems[0] ?? bundle.items[0];
    if (!firstActive) return;

    const matchedListing = allListings.find((l) => l.id === firstActive.id);
    if (matchedListing) {
      closeBundleDetail();
      void startOrOpenChat(
        matchedListing,
        `Chào ${bundle.sellerFullName}, mình quan tâm Combo "${bundle.title.slice(0, 45)}" (còn ${remainingCount} món). Khi nào mình qua xem được?`
      );
      return;
    }

    // Fallback direct navigation to real /messages?listingId=...
    closeBundleDetail();
    window.location.href = `/messages?listingId=${encodeURIComponent(firstActive.id)}`;
  };

  return (
    <ResponsiveSheet
      open={Boolean(bundle)}
      onOpenChange={(open) => {
        if (!open) closeBundleDetail();
      }}
      title={bundle?.title ?? 'Chi tiết Combo Chuyển Trọ'}
      description={
        bundle
          ? `${bundle.landmarkName} (${HANOI_DISTRICT_LABELS[bundle.hanoiDistrict]}) • @${bundle.sellerUsername}`
          : undefined
      }
      desktopClassName="max-w-2xl"
    >
      {bundle ? (
        <div className="space-y-4">
          {/* Top Countdown + Status */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-orange-200/80 bg-orange-50/50 p-3.5">
            <MoveOutCountdown
              deadlineIso={bundle.moveOutDeadlineIso}
              variant="hero"
            />
            <div className="flex flex-col items-start gap-1.5 sm:items-end">
              <div className="flex items-center gap-1.5">
                {isOwner ? (
                  <Badge variant="edu">Chế độ Chủ phòng</Badge>
                ) : null}
                <Badge variant="default" className="tabular-nums">
                  Còn {remainingCount}/{totalItems} món
                </Badge>
              </div>
              <p className="text-sm font-bold text-[#047857] tabular-nums">
                Tổng còn lại: {formatReferencePriceVnd(remainingTotalVnd)}
              </p>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600">
                <MapPin className="h-3.5 w-3.5 text-[#059669]" />
                {bundle.landmarkShortName}
                {bundle.sellerIsEduVerified ? (
                  <BadgeCheck className="h-3.5 w-3.5 text-[#4F46E5]" />
                ) : null}
              </span>
            </div>
          </div>

          {/* Live Progress Bar */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="text-slate-700 tabular-nums">
                Tiến độ dọn phòng: Đã pass {passedCount}/{totalItems} món
              </span>
              <span className="text-[#059669] tabular-nums">{progressPct}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#059669] to-[#10B981] transition-all duration-300"
                style={{
                  width: `${Math.max(progressPct, passedCount > 0 ? 10 : 4)}%`,
                }}
              />
            </div>
          </div>

          {bundle.bundleDiscountNote ? (
            <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-[#ECFDF5] p-3 text-xs font-semibold text-[#065F46]">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[#059669]" />
              <span>{bundle.bundleDiscountNote}</span>
            </div>
          ) : null}

          {/* 3 Action Buttons: Copy FB/Zalo Caption + Lưu Combo + Nhắn hỏi */}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="default"
              size="sm"
              className="flex-1"
              onClick={handleCopyShareCaption}
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4" />
                  Đã copy bài đăng!
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" />
                  Copy bài đăng Facebook / Zalo
                </>
              )}
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => toggleSaveBundle(bundle.id, bundle.title)}
              className={cn(
                isSaved && 'border-rose-200 bg-rose-50 text-rose-600'
              )}
            >
              <Heart className={cn('h-4 w-4', isSaved && 'fill-rose-500')} />
              {isSaved ? 'Đã lưu' : 'Lưu Combo'}
            </Button>

            {!isOwner && bundle.items.length > 0 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleChatAboutBundle}
              >
                <MessageSquare className="h-4 w-4 text-[#059669]" />
                Nhắn hỏi
              </Button>
            ) : null}
          </div>

          {/* Filter Pills cho món trong Combo */}
          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="inline-flex rounded-full bg-[#EEF2F6] p-0.5 text-xs font-semibold">
              {(
                [
                  { k: 'all', l: `Tất cả (${totalItems})` },
                  { k: 'active', l: `Còn hàng (${remainingCount})` },
                  { k: 'passed', l: `Đã pass (${passedCount})` },
                ] as const
              ).map((t) => (
                <button
                  key={t.k}
                  type="button"
                  onClick={() => setTabFilter(t.k)}
                  className={cn(
                    'rounded-full px-3 py-1 tabular-nums transition-colors cursor-pointer',
                    tabFilter === t.k
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  )}
                >
                  {t.l}
                </button>
              ))}
            </div>
            <Link
              href={`/bundles/${bundle.slug}`}
              onClick={closeBundleDetail}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#059669] hover:underline"
            >
              Mở trang riêng
              <ExternalLink className="h-3 w-3" />
            </Link>
          </div>

          {/* Danh sách món: Chủ phòng mới có quyền gạch ngang; người xem có nút Xem & Đặt hẹn thật */}
          <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {visibleItems.map((item) => (
              <div
                key={item.id}
                className={cn(
                  'flex flex-col justify-between gap-2 rounded-xl border p-3 transition-all sm:flex-row sm:items-center',
                  item.isPassed
                    ? 'border-slate-200/70 bg-slate-50 opacity-60'
                    : 'border-slate-200 bg-white'
                )}
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <Link
                    href={`/items/${item.slug}`}
                    onClick={closeBundleDetail}
                    className={cn(
                      'block text-sm font-bold hover:underline',
                      item.isPassed
                        ? 'text-slate-500 line-through'
                        : 'text-slate-900 hover:text-[#047857]'
                    )}
                  >
                    {item.title}
                  </Link>
                  <p
                    className={cn(
                      'text-xs font-bold tabular-nums',
                      item.isPassed
                        ? 'text-slate-400 line-through'
                        : item.isGiveaway || item.priceVnd <= 0
                          ? 'text-[#059669]'
                          : 'text-slate-800'
                    )}
                  >
                    {item.isGiveaway || item.priceVnd <= 0
                      ? 'Tặng miễn phí 0đ'
                      : formatReferencePriceVnd(item.priceVnd)}
                  </p>
                </div>

                {isOwner ? (
                  item.status === 'RESERVED' ? (
                    <Button
                      asChild
                      size="sm"
                      variant="outline"
                      onClick={closeBundleDetail}
                    >
                      <Link href="/appointments">Đang có hẹn</Link>
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant={item.isPassed ? 'outline' : 'subtle'}
                      onClick={() => void toggleBundleItemPassed(bundle.id, item.id)}
                      className="shrink-0"
                    >
                      {item.isPassed ? (
                        <>
                          <RotateCcw className="h-3.5 w-3.5" />
                          Mở lại món
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Gạch ngang đã pass
                        </>
                      )}
                    </Button>
                  )
                ) : !item.isPassed ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="shrink-0"
                    onClick={() => {
                      const inFeed = allListings.some((l) => l.id === item.id);
                      closeBundleDetail();
                      if (inFeed) {
                        openListingDetail(item.id);
                      } else {
                        window.location.href = `/items/${item.slug}`;
                      }
                    }}
                  >
                    <span>Xem &amp; Đặt hẹn</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                ) : (
                  <Badge variant="neutral">Đã pass</Badge>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </ResponsiveSheet>
  );
}
