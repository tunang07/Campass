'use client';

import React from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowLeftRight,
  BookOpen,
  CheckCircle2,
  MapPin,
  MessageSquare,
  ShieldCheck,
} from 'lucide-react';
import {
  ACADEMIC_TERM_LABELS,
  getUniversityLabel,
  type HanoiUniversityCode,
} from '@/lib/constants/academics';
import { cn, formatReferencePriceVnd } from '@/lib/utils';
import type { BookSwapMatchesResult } from '@/modules/books';
import { formatMatchProgressLabel } from '@/components/books/book-swap-helpers';
import { MannerTempBadge } from '@/components/shared/MannerTempBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export function BookSwapDirectMatches({
  result,
  universityCode,
  onResetToDiscovery,
}: {
  result: BookSwapMatchesResult;
  universityCode: HanoiUniversityCode;
  onResetToDiscovery: () => void;
}): React.JSX.Element {
  if (result.sellerBundles.length === 0) {
    return (
      <div className="surface-card flex flex-col items-center gap-3 rounded-xl p-8 text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#F5F4F0] text-[#57534E]">
          <BookOpen className="h-6 w-6" />
        </span>
        <div className="max-w-md space-y-1">
          <p className="text-sm font-semibold text-[#1C1917]">
            Chưa có đàn anh nào đang đăng đúng các mã môn này tại{' '}
            {getUniversityLabel(result.universityCode ?? universityCode)}
          </p>
          <p className="text-xs leading-relaxed text-[#57534E]">
            Bạn có thể đăng tin lên Bảng tin Cần tìm để anh chị khóa trên chủ động chào sách ngay
            cho bạn, hoặc quay lại xem các tủ sách đang mở.
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-2 pt-1">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onResetToDiscovery}
            className="border-[#D6D3CD] bg-white text-[#1C1917] hover:bg-[#F5F4F0]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Xem gợi ý học phần theo trường
          </Button>
          <Button
            asChild
            size="sm"
            variant="outline"
            className="border-[#065F46]/30 bg-[#ECFDF5] text-[#065F46] hover:bg-[#D1FAE5]"
          >
            <Link href="/wanted">Đăng tin cần tìm sách</Link>
          </Button>
          <Button
            asChild
            size="sm"
            variant="outline"
            className="border-[#D6D3CD] bg-white text-[#1C1917] hover:bg-[#F5F4F0]"
          >
            <Link href="/sell">Đăng pass sách của bạn</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-semibold text-[#1C1917]">
            Tìm thấy {result.sellerBundles.length} đàn anh có sách khớp (
            {result.totalMatchedListings} cuốn)
          </p>
          {result.mutualSwaps.length > 0 ? (
            <Badge variant="default" className="gap-1">
              <ArrowLeftRight className="h-3 w-3" />
              {result.mutualSwaps.length} khớp đổi chéo 1-1!
            </Badge>
          ) : null}
        </div>
        <button
          type="button"
          onClick={onResetToDiscovery}
          className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-[#57534E] transition-colors hover:text-[#065F46]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Gợi ý học phần theo trường
        </button>
      </div>

      <div className="space-y-4">
        {result.sellerBundles.map((bundle) => {
          const firstListing = bundle.listings[0];
          const matchPct =
            bundle.requestedCoursesCount > 0
              ? Math.round(
                  (bundle.matchedCoursesCount / bundle.requestedCoursesCount) *
                    100
                )
              : 0;
          const progressText = formatMatchProgressLabel(
            bundle.matchedCoursesCount,
            bundle.requestedCoursesCount
          );

          return (
            <article
              key={bundle.seller.id}
              className={cn(
                'surface-card space-y-3.5 rounded-xl p-4 sm:p-5',
                bundle.hasMutualSwap && 'border-[#A7F3D0] ring-1 ring-[#A7F3D0]'
              )}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/u/${bundle.seller.username.toLowerCase()}`}
                      className="text-sm font-bold text-[#1C1917] hover:text-[#065F46]"
                    >
                      {bundle.seller.fullName}
                    </Link>
                    <MannerTempBadge
                      celsius={bundle.seller.mannerTempCelsius}
                      size="xs"
                    />
                    {bundle.seller.isEduVerified ? (
                      <span className="inline-flex items-center gap-0.5 rounded-md border border-[#A7F3D0] bg-[#ECFDF5] px-1.5 py-0.5 text-[11px] font-medium text-[#065F46]">
                        <ShieldCheck className="h-3 w-3" />
                        .edu.vn
                      </span>
                    ) : null}
                    {bundle.hasMutualSwap ? (
                      <Badge variant="default" className="gap-1">
                        <ArrowLeftRight className="h-3 w-3" />
                        {bundle.mutualBadgeLabel}
                      </Badge>
                    ) : null}
                  </div>

                  <p className="flex items-center gap-1.5 text-xs font-medium text-[#57534E]">
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-[#065F46]" />
                    <span>{bundle.summaryLabel}</span>
                  </p>

                  {bundle.hasMutualSwap ? (
                    <p className="text-xs text-[#57534E]">
                      Đàn anh này cũng đang tìm mã môn:{' '}
                      <strong className="font-mono text-[#1C1917]">
                        {bundle.mutualWantedCourses.join(', ')}
                      </strong>
                    </p>
                  ) : null}
                </div>

                <div className="flex items-center gap-2.5">
                  <div className="text-right tabular-nums">
                    <p className="text-[11px] text-[#78716C]">
                      Ước tính gom {bundle.matchedCoursesCount} cuốn
                    </p>
                    <p className="text-base font-bold text-[#1C1917]">
                      {bundle.totalPriceVnd === 0
                        ? '0đ • Tặng'
                        : formatReferencePriceVnd(bundle.totalPriceVnd, false)}
                    </p>
                  </div>
                  {firstListing ? (
                    <Button
                      asChild
                      size="sm"
                      variant="outline"
                      className="border-[#065F46]/30 bg-[#ECFDF5] font-semibold text-[#065F46] hover:bg-[#065F46] hover:text-white"
                    >
                      <Link href={`/messages?listingId=${firstListing.id}`}>
                        <MessageSquare className="h-3.5 w-3.5" />
                        Nhắn gom luôn
                      </Link>
                    </Button>
                  ) : null}
                </div>
              </div>

              <div className="space-y-1.5 rounded-lg border border-[#E7E5E0] bg-[#FAF9F6] px-3 py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#065F46] tabular-nums">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    {progressText}
                  </span>
                  {bundle.missingCourseCodes.length > 0 ? (
                    <span className="text-[11px] text-[#78716C]">
                      Còn thiếu:{' '}
                      <span className="font-mono font-medium text-[#57534E]">
                        {bundle.missingCourseCodes.join(', ')}
                      </span>
                    </span>
                  ) : (
                    <span className="text-[11px] font-semibold text-[#065F46]">
                      Đủ trọn bộ 100%
                    </span>
                  )}
                </div>
                <div
                  role="progressbar"
                  aria-valuenow={matchPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={progressText}
                  className="h-2 w-full overflow-hidden rounded-full bg-[#EFECE6]"
                >
                  <div
                    className="h-full rounded-full bg-[#065F46] transition-all duration-300"
                    style={{ width: `${Math.max(matchPct, 12)}%` }}
                  />
                </div>
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                {bundle.listings.map((item) => (
                  <Link
                    key={item.id}
                    href={`/items/${item.slug}`}
                    className="flex items-center justify-between gap-3 rounded-lg border border-[#E7E5E0] bg-[#FAF9F6]/70 p-2.5 transition-colors hover:border-[#A7F3D0] hover:bg-[#ECFDF5]/40"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-[#1C1917] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                          {item.courseCode}
                        </span>
                        {item.academicTerm ? (
                          <span className="text-[10px] text-[#78716C]">
                            {ACADEMIC_TERM_LABELS[item.academicTerm]}
                          </span>
                        ) : null}
                      </div>
                      <p className="truncate text-xs font-semibold text-[#1C1917]">
                        {item.title}
                      </p>
                      <p className="truncate text-[11px] text-[#78716C]">
                        {item.landmarkShortName}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs font-bold text-[#065F46] tabular-nums">
                      {item.isGiveaway || item.priceVnd <= 0
                        ? '0đ • Tặng'
                        : formatReferencePriceVnd(item.priceVnd, false)}
                    </span>
                  </Link>
                ))}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
