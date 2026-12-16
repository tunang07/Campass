import React, { Suspense } from 'react';
import Link from 'next/link';
import { ArrowLeftRight, BookOpen, Plus } from 'lucide-react';
import {
  normalizeCourseCodeList,
  normalizeUniversityCode,
  type HanoiUniversityCode,
} from '@/lib/constants/academics';
import { getOptionalUser } from '@/lib/dal/auth';
import {
  getCachedBookSwapMatches,
  getCachedFeaturedBookSeniors,
} from '@/lib/dal/cached-storefront';
import { BookSwapClient } from '@/components/books/BookSwapClient';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

type BookSwapSearchParams = Promise<{
  uni?: string;
  need?: string;
  offer?: string;
}>;

function BookSwapSkeleton(): React.JSX.Element {
  return (
    <div className="space-y-4">
      <Skeleton className="h-52 w-full rounded-xl" />
      <div className="grid gap-3.5 sm:grid-cols-2">
        <Skeleton className="h-40 w-full rounded-xl" />
        <Skeleton className="h-40 w-full rounded-xl" />
      </div>
    </div>
  );
}

async function BookSwapContent({
  searchParams,
}: {
  searchParams: BookSwapSearchParams;
}): Promise<React.JSX.Element> {
  const params = await searchParams;

  const uniCode: HanoiUniversityCode =
    normalizeUniversityCode(params.uni) ?? 'HUST';
  const neededCodes = params.need
    ? normalizeCourseCodeList(params.need.split(','), 10)
    : [];
  const offeringCodes = params.offer
    ? normalizeCourseCodeList(params.offer.split(','), 10)
    : [];

  // Đọc dữ liệu công khai từ Next.js 16 `'use cache'` song song với thông tin người xem
  const [viewer, cachedResult, cachedFeaturedSeniors] = await Promise.all([
    getOptionalUser(),
    neededCodes.length > 0
      ? getCachedBookSwapMatches(
          uniCode,
          neededCodes.join(','),
          offeringCodes.join(',')
        )
      : Promise.resolve(null),
    getCachedFeaturedBookSeniors(80),
  ]);

  const viewerUsernameLower = viewer?.username.toLowerCase() ?? null;
  const realFeaturedSeniors = viewerUsernameLower
    ? cachedFeaturedSeniors.filter(
        (senior) => senior.username.toLowerCase() !== viewerUsernameLower
      )
    : cachedFeaturedSeniors;

  const result =
    cachedResult && viewer
      ? (() => {
          const sellerBundles = cachedResult.sellerBundles.filter(
            (b) => b.seller.id !== viewer.id
          );
          const mutualSwaps = cachedResult.mutualSwaps.filter(
            (m) => m.partner.id !== viewer.id
          );
          const totalMatchedListings = sellerBundles.reduce(
            (acc, b) => acc + b.listings.length,
            0
          );
          return {
            ...cachedResult,
            sellerBundles,
            mutualSwaps,
            totalMatchedListings,
          };
        })()
      : cachedResult;

  return (
    <BookSwapClient
      initialUniversityCode={uniCode}
      initialNeededCodes={neededCodes}
      initialOfferingCodes={offeringCodes}
      initialResult={result}
      realFeaturedSeniors={realFeaturedSeniors}
    />
  );
}

export default function BookSwapPage({
  searchParams,
}: {
  searchParams: BookSwapSearchParams;
}): React.JSX.Element {
  return (
    <div className="mx-auto max-w-5xl space-y-5 px-3.5 py-5 sm:px-6 sm:py-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
        <div className="max-w-2xl space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="default"
              className="gap-1 border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]"
            >
              <ArrowLeftRight className="h-3 w-3" />
              Đổi Giáo Trình Theo Mã Môn
            </Badge>
            <Badge
              variant="neutral"
              className="border-[#E7E5E0] bg-[#F5F4F0] text-[#57534E]"
            >
              Gom 1 lần gặp tại Safe-Spot
            </Badge>
          </div>
          <h1 className="text-xl font-bold tracking-tight text-[#1C1917] sm:text-2xl">
            Gom trọn túi sách kỳ mới từ 1 đàn anh cùng trường
          </h1>
          <p className="text-xs leading-relaxed text-[#57534E]">
            Gõ tên môn, tiếng lóng hoặc mã học phần kỳ tới để hệ thống tìm đàn anh đang có nhiều cuốn nhất và phát hiện khớp đổi chéo 1-1.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-nowrap">
          <Button
            asChild
            size="sm"
            variant="outline"
            className="border-[#E7E5E0] bg-white text-[#57534E] hover:bg-[#F5F4F0] hover:text-[#1C1917]"
          >
            <Link href="/wanted">
              <BookOpen className="h-3.5 w-3.5" />
              Bảng tin Cần tìm
            </Link>
          </Button>
          <Button
            asChild
            size="sm"
            variant="outline"
            className="border border-[#D6D3CD] bg-white text-[#1C1917] hover:bg-[#F5F4F0]"
          >
            <Link href="/sell">
              <Plus className="h-3.5 w-3.5" />
              Đăng pass sách
            </Link>
          </Button>
        </div>
      </div>

      <Suspense fallback={<BookSwapSkeleton />}>
        <BookSwapContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
