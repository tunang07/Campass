'use client';

import React, { useEffect, useMemo, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { toggleBundleItemPassedAction } from '@/actions/bundle.actions';
import { BundleCountdownAndPosterBar } from '@/components/bundles/detail/BundleCountdownAndPosterBar';
import {
  BundleItemsGrid,
  type BundleFilterMode,
  type BundleItemView,
} from '@/components/bundles/detail/BundleItemsGrid';
import {
  formatReferencePriceVnd,
  stripGiveawayTitlePrefix,
} from '@/lib/utils';

export type { BundleItemView };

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
  const [filterMode, setFilterMode] = useState<BundleFilterMode>('all');
  const [copiedCaption, setCopiedCaption] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [versionStamp, setVersionStamp] = useState<number>(
    () => bundle.updatedAtMs ?? Date.now()
  );
  const [pendingItemId, setPendingItemId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  // Vá lỗi state cũ: luôn đồng bộ lại danh sách khi prop từ Server Component cập nhật sau thao tác / refresh
  useEffect(() => {
    setItems(initialItems);
  }, [initialItems]);

  useEffect(() => {
    if (typeof bundle.updatedAtMs === 'number') {
      setVersionStamp(bundle.updatedAtMs);
    }
  }, [bundle.updatedAtMs]);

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

  const orderedItems = useMemo(() => {
    if (filterMode === 'active') return activeItems;
    if (filterMode === 'passed') return passedOrReservedItems;
    return [...activeItems, ...passedOrReservedItems];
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
      toast.info(
        'Không thể tự động sao chép — bạn hãy copy link trên thanh địa chỉ.'
      );
    }
  };

  const handleToggleItemPassed = (
    item: BundleItemView,
    markAsPassed: boolean
  ) => {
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
        toast.success(
          `Đã gạch ngang "${item.title.slice(0, 36)}" khỏi danh sách còn hàng`,
          {
            action: {
              label: 'Hoàn tác',
              onClick: () => handleToggleItemPassed(item, false),
            },
          }
        );
      } else {
        toast.success(`Đã mở lại "${item.title.slice(0, 36)}"`);
      }
    });
  };

  return (
    <div className="space-y-6">
      <BundleCountdownAndPosterBar
        bundle={bundle}
        seller={seller}
        location={location}
        isOwner={isOwner}
        remainingActiveCount={remainingActiveCount}
        passedCount={passedCount}
        totalCount={totalCount}
        progressPercent={progressPercent}
        remainingTotalVnd={remainingTotalVnd}
        versionStamp={versionStamp}
        copiedCaption={copiedCaption}
        copiedLink={copiedLink}
        firstActiveItemId={firstActiveItem?.id ?? null}
        onCopyCleanCaption={() => void handleCopyCleanCaption()}
        onCopyCommentLink={() => void handleCopyCommentLink()}
      />

      <BundleItemsGrid
        orderedItems={orderedItems}
        filterMode={filterMode}
        onFilterModeChange={setFilterMode}
        remainingActiveCount={remainingActiveCount}
        totalCount={totalCount}
        passedCount={passedCount}
        isOwner={isOwner}
        pendingItemId={pendingItemId}
        onToggleItemPassed={handleToggleItemPassed}
        onCopyCleanCaption={() => void handleCopyCleanCaption()}
      />
    </div>
  );
}
