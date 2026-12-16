import React, { Suspense } from 'react';
import Link from 'next/link';
import { PackagePlus } from 'lucide-react';
import { BundlesCatalogClient } from '@/components/bundles/BundlesCatalogClient';
import {
  BundleCard,
  type BundleCardData,
} from '@/components/bundles/BundleCard';
import {
  getCachedActiveBundles,
  type CachedActiveBundleSummaryDto,
} from '@/lib/dal/cached-storefront';
import { BUNDLE_AREA_FILTER_OPTIONS } from '@/lib/bundles/pricing';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

function BundlesStaticFallback({
  bundles,
}: {
  bundles: BundleCardData[];
}): React.JSX.Element {
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {BUNDLE_AREA_FILTER_OPTIONS.map((opt, idx) => (
          <span
            key={opt.key}
            className={
              idx === 0
                ? 'inline-flex h-9 shrink-0 items-center rounded-full border border-[#065F46] bg-[#065F46] px-3.5 text-xs font-medium text-white'
                : 'inline-flex h-9 shrink-0 items-center rounded-full border border-[#E7E5E0] bg-white px-3.5 text-xs font-medium text-[#57534E]'
            }
          >
            {opt.label}
          </span>
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {bundles.map((b) => (
          <BundleCard key={b.id} bundle={b} />
        ))}
      </div>
    </div>
  );
}

export default async function BundlesIndexPage(): Promise<React.JSX.Element> {
  let bundles: CachedActiveBundleSummaryDto[] = [];
  try {
    bundles = await getCachedActiveBundles(50);
  } catch {
    bundles = [];
  }

  const cardItems: BundleCardData[] = bundles.map((b) => ({
    id: b.id,
    slug: b.slug,
    title: b.title,
    hanoiDistrict: b.hanoiDistrict,
    landmarkShortName: b.landmarkShortName,
    moveOutDeadlineIso: b.moveOutDeadlineIso,
    bundleDiscountNote: b.bundleDiscountNote,
    sellerUsername: b.sellerUsername,
    sellerIsEduVerified: b.sellerIsEduVerified,
    totalItemsCount: b.totalItemsCount,
    remainingActiveCount: b.remainingActiveCount,
    remainingReferencePriceVnd: b.remainingReferencePriceVnd,
    previewImages: b.previewImages,
  }));

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-3.5 py-5 sm:px-6 sm:py-6">
      <section className="surface-card flex flex-col justify-between gap-4 rounded-xl p-5 sm:flex-row sm:items-center sm:p-6">
        <div className="max-w-2xl space-y-1.5">
          <Badge
            variant="neutral"
            className="border-[#E7E5E0] bg-[#F5F4F0] text-[#57534E]"
          >
            Thanh lý dọn trọ
          </Badge>
          <h1 className="text-xl font-bold tracking-tight text-[#1C1917] sm:text-2xl">
            Combo dọn phòng &amp; ra trường
          </h1>
          <p className="text-xs leading-relaxed text-[#57534E] sm:text-sm">
            Gom nhiều món đồ phòng trọ vào một đường link có hạn trả phòng. Món nào pass xong
            được gạch ngang tự động, tiện chia sẻ lên nhóm lớp hoặc Zalo.
          </p>
        </div>
        <Button
          asChild
          size="lg"
          className="shrink-0 bg-[#065F46] text-white hover:bg-[#047857]"
        >
          <Link href="/bundles/new">
            <PackagePlus className="h-4 w-4" />
            Tạo combo dọn phòng
          </Link>
        </Button>
      </section>

      <Suspense fallback={<BundlesStaticFallback bundles={cardItems} />}>
        <BundlesCatalogClient bundles={cardItems} />
      </Suspense>
    </div>
  );
}
