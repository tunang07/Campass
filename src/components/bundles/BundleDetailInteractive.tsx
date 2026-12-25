'use client';

import React, { useMemo, useState, useTransition } from 'react';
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
  const [statusOverrides, setStatusOverrides] = useState<
    Record<
      string,
      {
        status: BundleItemView['status'];
        baseStatus: BundleItemView['status'];
      }
    >
  >({});
  const [filterMode, setFilterMode] = useState<BundleFilterMode>('all');
  const [copiedCaption, setCopiedCaption] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [fallbackStamp] = useState<number>(
    () => bundle.updatedAtMs ?? Date.now()
  );
  const [localVersionStamp, setLocalVersionStamp] = useState<number>(0);
  const [pendingItemId, setPendingItemId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const items = useMemo(
    () =>
      initialItems.map((it) => {
        const override = statusOverrides[it.id];
        if (override && override.baseStatus === it.status) {
          return { ...it, status: override.status };
        }
        return it;
      }),
    [initialItems, statusOverrides]
  );

  const versionStamp = Math.max(
    bundle.updatedAtMs ?? fallbackStamp,
    localVersionStamp
  );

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
      `[Thanh lý dọn phòng] ${bundle.title}`,
      `Khu vực: ${location.landmarkShortName} (${location.districtLabel})`,
      `Hiện còn ${remainingActiveCount}/${totalCount} món:`,
      ...lines,
      bundle.bundleDiscountNote ? `Ưu đãi combo: ${bundle.bundleDiscountNote}` : '',
      'Mình để link cập nhật món còn/hết tự động dưới bình luận nhé!',
    ].filter(Boolean);

    return parts.join('\n');
  };

  const handleCopyCleanCaption = async () => {
    const caption = buildCleanShareCaption();
    try {
      await navigator.clipboard.writeText(caption);
      setCopiedCaption(true);
      toast.success('Đã sao chép danh sách món đồ.');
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
      toast.success('Đã sao chép liên kết combo.');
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
    const serverBaseStatus =
      initialItems.find((it) => it.id === item.id)?.status ?? item.status;
    const prevOverride = statusOverrides[item.id];
    const optimisticStatus: BundleItemView['status'] = markAsPassed
      ? 'PASSED'
      : 'ACTIVE';

    setPendingItemId(item.id);
    setStatusOverrides((prev) => ({
      ...prev,
      [item.id]: {
        status: optimisticStatus,
        baseStatus: serverBaseStatus,
      },
    }));

    const rollbackOverride = () => {
      setStatusOverrides((prev) => {
        const next = { ...prev };
        if (prevOverride) {
          next[item.id] = prevOverride;
        } else {
          delete next[item.id];
        }
        return next;
      });
    };

    startTransition(async () => {
      try {
        const res = await toggleBundleItemPassedAction({
          listingId: item.id,
          bundleSlug: bundle.slug,
          markAsPassed,
        });

        setPendingItemId(null);

        if (!res.ok) {
          rollbackOverride();
          toast.error(res.message);
          return;
        }

        setLocalVersionStamp(Date.now());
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
      } catch {
        setPendingItemId(null);
        rollbackOverride();
        toast.error(
          'Mất kết nối tạm thời — chưa thể cập nhật trạng thái món trong combo.'
        );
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
