import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Combo dọn phòng & thanh lý trọ sinh viên Hà Nội',
  description:
    'Danh sách combo dọn phòng trọ, ký túc xá quanh các cụm trường đại học Hà Nội. Cập nhật tự động món còn/đã pass theo thời gian thực.',
  alternates: { canonical: '/bundles' },
};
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
  const bundles: CachedActiveBundleSummaryDto[] =
    await getCachedActiveBundles(50);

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
        <div className="max-w-2xl space-y-1">
          <h1 className="text-xl font-bold tracking-tight text-[#1C1917] sm:text-2xl">
            Combo dọn phòng
          </h1>
          <p className="text-xs text-[#57534E] sm:text-sm">
            Thanh lý trọn bộ đồ phòng trọ, ký túc xá quanh các trường Hà Nội.
          </p>
        </div>
        <Button
          asChild
          size="lg"
          className="shrink-0 bg-[#065F46] text-white hover:bg-[#047857]"
        >
          <Link href="/bundles/new">
            <PackagePlus className="h-4 w-4" />
            Tạo combo
          </Link>
        </Button>
      </section>

      <Suspense fallback={<BundlesStaticFallback bundles={cardItems} />}>
        <BundlesCatalogClient bundles={cardItems} />
      </Suspense>
    </div>
  );
}
