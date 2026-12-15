'use client';

import React, { useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import {
  BadgeCheck,
  CalendarCheck,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Link2,
  MapPin,
  MessageSquare,
  PackageOpen,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { toggleBundleItemPassedAction } from '@/actions/bundle.actions';
import type { ListingImageItem } from '@/db/schema';
import { getOptimizedImageKitUrl } from '@/lib/imagekit-url';
import {
  cn,
  formatReferencePriceVnd,
  formatUsernameHandle,
  getInitials,
  stripGiveawayTitlePrefix,
} from '@/lib/utils';
import { MoveOutCountdown } from '@/components/bundles/MoveOutCountdown';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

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

type FilterMode = 'active' | 'all' | 'passed';

export function BundleDetailInteractive({
  bundle,
  seller,
  location,
  initialItems,
  isOwner,
}: {
  bundle: {
    id: string;
    slug: string;
    title: string;
    description: string;
    moveOutDeadlineIso: string;
    bundleDiscountNote: string | null;
    updatedAtMs?: number;
  };
  seller: {
    username: string;
    fullName: string;
    avatarUrl: string | null;
    isEduVerified: boolean;
    trustScore: number;
    completedPasses: number;
  };
  location: {
    landmarkName: string;
    landmarkShortName: string;
    districtLabel: string;
    safeSpotHint: string;
  };
  initialItems: BundleItemView[];
  isOwner: boolean;
}): React.JSX.Element {
  const [items, setItems] = useState<BundleItemView[]>(initialItems);
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [copiedCaption, setCopiedCaption] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [versionStamp, setVersionStamp] = useState<number>(
    () => bundle.updatedAtMs ?? Date.now()
  );
  const [pendingItemId, setPendingItemId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const totalCount = items.length;
  const activeItems = useMemo(
    () => items.filter((it) => it.status === 'ACTIVE'),
    [items]
  );
  const passedOrReservedItems = useMemo(
    () => items.filter((it) => it.status !== 'ACTIVE'),
    [items]
  );

  const remainingActiveCount = activeItems.length;
  const passedCount = totalCount - remainingActiveCount;
  const progressPercent =
    totalCount > 0 ? Math.round((passedCount / totalCount) * 100) : 0;

  const remainingTotalVnd = useMemo(
    () =>
      activeItems.reduce(
        (acc, it) => acc + (it.isGiveaway ? 0 : it.priceVnd),
        0
      ),
    [activeItems]
  );

  // Luôn đẩy món đã pass xuống cuối danh sách
  const orderedItems = useMemo(() => {
    const activeFirst = [...activeItems, ...passedOrReservedItems];
    if (filterMode === 'active') return activeItems;
    if (filterMode === 'passed') return passedOrReservedItems;
    return activeFirst;
  }, [activeItems, passedOrReservedItems, filterMode]);

  const firstActiveItem = activeItems[0] ?? items[0] ?? null;

  const buildCleanShareCaption = (): string => {
    const lines = items.map((it, idx) => {
      const num = `#${String(idx + 1).padStart(2, '0')}`;
      const priceStr = formatReferencePriceVnd(it.priceVnd, it.isGiveaway);
      const cleanTitle = stripGiveawayTitlePrefix(it.title);
      if (it.status === 'PASSED') {
        return `${num} [ĐÃ PASS] ${cleanTitle} — ${priceStr}`;
      }
      if (it.status === 'RESERVED') {
        return `${num} [ĐANG GIỮ HẸN] ${cleanTitle} — ${priceStr}`;
      }
      return `${num} ${cleanTitle} — ${priceStr}`;
    });

    const parts = [
      `🔥 ${bundle.title}`,
      `📍 Khu vực: ${location.landmarkShortName} (${location.districtLabel})`,
      `✅ Hiện còn ${remainingActiveCount}/${totalCount} món:`,
      ...lines,
      bundle.bundleDiscountNote ? `🎁 ${bundle.bundleDiscountNote}` : '',
      'Mình để link cập nhật món còn/hết real-time dưới bình luận nhé!',
    ].filter(Boolean);

    return parts.join('\n');
  };

  const handleCopyCleanCaption = async () => {
    const caption = buildCleanShareCaption();
    try {
      await navigator.clipboard.writeText(caption);
      setCopiedCaption(true);
      toast.success(
        'Đã sao chép Caption sạch (không dính link)! Dán thẳng lên Facebook không lo bóp reach.'
      );
      window.setTimeout(() => setCopiedCaption(false), 3000);
    } catch {
      toast.info(
        'Trình duyệt chặn tự động sao chép — bạn hãy thử lại hoặc copy thủ công.'
      );
    }
  };

  const handleCopyCommentLink = async () => {
    const shareUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}/bundles/${bundle.slug}?v=${versionStamp}`
        : `/bundles/${bundle.slug}?v=${versionStamp}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      toast.success(
        'Đã sao chép Link real-time! Dán dưới bình luận Facebook hoặc gửi qua Zalo.'
      );
      window.setTimeout(() => setCopiedLink(false), 3000);
    } catch {
      toast.info('Không thể tự động sao chép — bạn hãy copy link trên thanh địa chỉ.');
    }
  };

  const handleToggleItemPassed = (item: BundleItemView, markAsPassed: boolean) => {
    const prevStatus = item.status;
    const optimisticStatus = markAsPassed ? 'PASSED' : 'ACTIVE';

    setPendingItemId(item.id);
    setItems((prev) =>
      prev.map((it) =>
        it.id === item.id ? { ...it, status: optimisticStatus } : it
      )
    );

    startTransition(async () => {
      const res = await toggleBundleItemPassedAction({
        listingId: item.id,
        bundleSlug: bundle.slug,
        markAsPassed,
      });

      setPendingItemId(null);

      if (!res.ok) {
        // Rollback optimistic update
        setItems((prev) =>
          prev.map((it) =>
            it.id === item.id ? { ...it, status: prevStatus } : it
          )
        );
        toast.error(res.message);
        return;
      }

      setVersionStamp(Date.now());
      if (markAsPassed) {
        toast.success(`Đã gạch ngang "${item.title.slice(0, 36)}" khỏi danh sách còn hàng`, {
          action: {
            label: 'Hoàn tác',
            onClick: () => handleToggleItemPassed(item, false),
          },
        });
      } else {
        toast.success(`Đã mở lại "${item.title.slice(0, 36)}"`);
      }
    });
  };

  return (
    <div className="space-y-6">
      {/* 1. Bundle Header Card */}
      <section className="rounded-xl border border-zinc-200 bg-white">
        <div className="space-y-5 p-5 sm:p-6">
          {/* Top metadata + Countdown */}
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
            <div className="min-w-0 flex-1 space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="neutral">Combo dọn phòng</Badge>
                <Badge variant="default" className="tabular-nums">
                  Còn {remainingActiveCount}/{totalCount} món
                </Badge>
                {isOwner ? (
                  <Badge variant="neutral">Chế độ chủ phòng</Badge>
                ) : null}
              </div>

              <h1 className="text-xl font-bold leading-[1.3] tracking-tight text-zinc-900 sm:text-2xl">
                {bundle.title}
              </h1>

              <p className="text-sm leading-relaxed text-zinc-600">
                {bundle.description}
              </p>

              <p className="flex items-center gap-1.5 text-xs font-medium text-zinc-600">
                <MapPin className="h-4 w-4 shrink-0 text-[#047857]" />
                <span>
                  <strong className="text-zinc-900">{location.landmarkName}</strong> (
                  {location.districtLabel})
                </span>
              </p>
            </div>

            <div className="shrink-0 rounded-lg border border-zinc-200 bg-zinc-50 p-3.5">
              <MoveOutCountdown
                deadlineIso={bundle.moveOutDeadlineIso}
                variant="hero"
              />
            </div>
          </div>

          {bundle.bundleDiscountNote ? (
            <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-200/80 bg-[#ECFDF5] p-3.5 text-xs font-semibold text-[#065F46]">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[#059669]" />
              <span>{bundle.bundleDiscountNote}</span>
            </div>
          ) : null}

          {/* Thanh tiến độ dọn phòng Realtime */}
          <div className="space-y-2 rounded-2xl bg-[#F6F8FA] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-slate-900 tabular-nums">
                Đã pass {passedCount}/{totalCount} món — Còn {remainingActiveCount} món đang chờ
              </span>
              <span className="font-bold text-[#059669] tabular-nums">
                Tổng giá tham khảo món còn lại: {formatReferencePriceVnd(remainingTotalVnd)}
              </span>
            </div>
            <div
              role="progressbar"
              aria-valuenow={progressPercent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Tiến độ dọn phòng"
              className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200/80"
            >
              <motion.div
                initial={false}
                animate={{ width: `${passedCount > 0 ? Math.max(progressPercent, 8) : 0}%` }}
                transition={{ type: 'spring', stiffness: 260, damping: 28 }}
                className="h-full rounded-full bg-gradient-to-r from-[#059669] to-[#10B981]"
              />
            </div>
          </div>

          {/* Thông tin Chủ phòng + Thanh hành động 1 chạm */}
          <div className="flex flex-col justify-between gap-4 border-t border-slate-100 pt-4 sm:flex-row sm:items-center">
            <Link
              href={`/u/${seller.username.toLowerCase()}`}
              className="group flex items-center gap-3"
            >
              <Avatar className="h-11 w-11">
                {seller.avatarUrl ? (
                  <AvatarImage src={seller.avatarUrl} alt={seller.fullName} />
                ) : null}
                <AvatarFallback>{getInitials(seller.fullName)}</AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-bold text-slate-900 group-hover:text-[#047857]">
                    {seller.fullName}
                  </span>
                  {seller.isEduVerified ? (
                    <Badge variant="edu">
                      <BadgeCheck className="h-3 w-3" />
                      Sinh viên .edu.vn
                    </Badge>
                  ) : null}
                </div>
                <p className="text-xs text-slate-600 tabular-nums">
                  {formatUsernameHandle(seller.username)} • Uy tín {seller.trustScore} • Đã pass{' '}
                  {seller.completedPasses} món
                </p>
              </div>
            </Link>

            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline" className="flex-1 sm:flex-none">
                <a
                  href={`/api/og/bundle-poster/${bundle.slug}?v=${versionStamp}&download=1`}
                  download={`campass-${bundle.slug}.png`}
                >
                  <Download className="h-4 w-4 text-[#047857]" />
                  Tải ảnh Poster 4:5 đăng Facebook
                </a>
              </Button>

              <Button
                type="button"
                variant="outline"
                onClick={handleCopyCleanCaption}
                className="flex-1 sm:flex-none"
              >
                {copiedCaption ? (
                  <>
                    <Check className="h-4 w-4 text-[#047857]" />
                    Đã copy Caption sạch!
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4 text-[#047857]" />
                    Copy Caption sạch (không dính link)
                  </>
                )}
              </Button>

              <Button
                type="button"
                variant="outline"
                onClick={handleCopyCommentLink}
                className="flex-1 sm:flex-none"
              >
                {copiedLink ? (
                  <>
                    <Check className="h-4 w-4 text-[#047857]" />
                    Đã copy Link!
                  </>
                ) : (
                  <>
                    <Link2 className="h-4 w-4 text-[#047857]" />
                    Copy Link dán bình luận / Zalo
                  </>
                )}
              </Button>

              {!isOwner && firstActiveItem ? (
                <Button asChild className="flex-1 sm:flex-none">
                  <Link href={`/messages?listingId=${firstActiveItem.id}`}>
                    <MessageSquare className="h-4 w-4" />
                    Nhắn hỏi mua nhiều món
                  </Link>
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      {/* 2. Danh sách Món đồ trong Combo (Interactive Checklist Grid) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold tracking-tight text-slate-900">
            Danh sách món đồ trong Combo
          </h2>

          {/* Filter Pills */}
          <div
            role="tablist"
            aria-label="Lọc trạng thái món trong Combo"
            className="inline-flex items-center gap-1 rounded-full border border-slate-200/80 bg-white p-1"
          >
            {(
              [
                { key: 'active', label: `Còn hàng (${remainingActiveCount})` },
                { key: 'all', label: `Tất cả (${totalCount})` },
                { key: 'passed', label: `Đã pass (${passedCount})` },
              ] as const
            ).map((tab) => {
              const selected = filterMode === tab.key;
              return (
                <button
                  key={tab.key}
                  role="tab"
                  aria-selected={selected}
                  type="button"
                  onClick={() => setFilterMode(tab.key)}
                  className={cn(
                    'relative inline-flex min-h-9 items-center rounded-full px-3 text-xs font-bold transition-colors tabular-nums cursor-pointer',
                    selected ? 'text-white' : 'text-slate-600 hover:text-slate-900'
                  )}
                >
                  {selected ? (
                    <motion.span
                      layoutId="bundle-filter-tab"
                      transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                      className="absolute inset-0 rounded-full bg-slate-900"
                    />
                  ) : null}
                  <span className="relative z-10">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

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
                      {/* Thumbnail 4:3 */}
                      <Link
                        href={`/items/${item.slug}`}
                        className="relative h-20 w-24 shrink-0 overflow-hidden rounded-xl bg-[#EEF2F6]"
                      >
                        {thumbUrl ? (
                          <img
                            src={thumbUrl}
                            alt={item.title}
                            loading="lazy"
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

                    {/* Right actions: Owner Quick-Bar OR Buyer 1-tap buttons */}
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {isOwner ? (
                        isReserved ? (
                          <Button asChild variant="outline" size="sm">
                            <Link href="/appointments">Xem lịch hẹn đang giữ</Link>
                          </Button>
                        ) : item.status === 'PASSED' ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={isUpdating}
                            onClick={() => handleToggleItemPassed(item, false)}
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
                            onClick={() => handleToggleItemPassed(item, true)}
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

        {/* Mẹo copy caption nhanh cho chủ phòng */}
        {isOwner ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200/80 bg-[#EEF2FF]/70 p-4 text-xs text-indigo-950">
            <p className="leading-relaxed">
              <strong>Mẹo kéo khách nhanh:</strong> Dán 1 link Combo này lên nhóm sinh viên trường.
              Pass xong món nào chỉ cần bấm <strong>&ldquo;Đánh dấu đã pass&rdquo;</strong> — bạn
              không cần phải trả lời &ldquo;món này còn không?&rdquo; nữa!
            </p>
            <Button type="button" size="sm" variant="edu" onClick={handleCopyCleanCaption}>
              <Copy className="h-3.5 w-3.5" />
              Copy Caption sạch đăng Facebook
            </Button>
          </div>
        ) : null}
      </section>
    </div>
  );
}
