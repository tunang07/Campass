'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  BadgeCheck,
  LayoutGrid,
  MapPin,
  MessageSquare,
  User,
  Users,
} from 'lucide-react';
import { ListingCard } from '@/components/listings/ListingCard';
import {
  formatLandmarkCardShortName,
  HANOI_DISTRICT_LABELS,
} from '@/lib/constants/locations';
import {
  cn,
  formatReferencePriceVnd,
  formatUsernameHandle,
  getInitials,
} from '@/lib/utils';
import { groupSavedListingsBySeller } from '@/lib/wishlist/group-by-seller';
import type { ListingCardDto } from '@/services/search.service';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export function SavedListingsGroupedView({
  items,
}: {
  items: ListingCardDto[];
}): React.JSX.Element {
  const [viewMode, setViewMode] = useState<'grouped' | 'grid'>('grouped');

  const sellerGroups = useMemo(
    () => groupSavedListingsBySeller(items),
    [items]
  );

  const multiItemSellersCount = useMemo(
    () => sellerGroups.filter((g) => g.hasMultipleActiveItems).length,
    [sellerGroups]
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-600">
          <span>
            <strong className="text-zinc-900 tabular-nums">
              {sellerGroups.length}
            </strong>{' '}
            người bán
          </span>
          {multiItemSellersCount > 0 ? (
            <Badge variant="default">
              {multiItemSellersCount} người bán có thể hẹn gom 1 lượt
            </Badge>
          ) : null}
        </div>

        <div
          role="tablist"
          aria-label="Chế độ xem tin đã lưu"
          className="inline-flex items-center rounded-lg border border-zinc-200 bg-white p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'grouped'}
            onClick={() => setViewMode('grouped')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer',
              viewMode === 'grouped'
                ? 'bg-zinc-900 text-white'
                : 'text-zinc-600 hover:text-zinc-900'
            )}
          >
            <Users className="h-3.5 w-3.5" />
            Gom theo người bán
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'grid'}
            onClick={() => setViewMode('grid')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer',
              viewMode === 'grid'
                ? 'bg-zinc-900 text-white'
                : 'text-zinc-600 hover:text-zinc-900'
            )}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            Lưới tất cả
          </button>
        </div>
      </div>

      {viewMode === 'grid' ? (
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 md:grid-cols-3 lg:grid-cols-4">
          {items.map((item) => (
            <ListingCard key={item.id} item={item} />
          ))}
        </div>
      ) : (
        <div className="space-y-5">
          {sellerGroups.map((group) => (
            <section
              key={group.sellerId}
              className="rounded-xl border border-zinc-200 bg-white p-4 sm:p-5"
            >
              <div className="mb-4 flex flex-col justify-between gap-3 border-b border-zinc-100 pb-4 sm:flex-row sm:items-center">
                <div className="flex items-center gap-3">
                  <Avatar className="h-10 w-10 border border-zinc-200">
                    <AvatarFallback className="bg-zinc-100 text-xs font-semibold text-zinc-700">
                      {getInitials(group.sellerFullName)}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Link
                        href={`/u/${group.sellerUsername.toLowerCase()}`}
                        className="truncate text-sm font-bold text-slate-900 hover:text-[#047857] hover:underline"
                      >
                        {group.sellerFullName}
                      </Link>
                      {group.sellerIsEduVerified ? (
                        <BadgeCheck
                          aria-label="Đã xác thực .edu.vn"
                          className="h-4 w-4 shrink-0 text-[#047857]"
                        />
                      ) : null}
                      <Badge variant="neutral" className="tabular-nums">
                        {group.totalItemsCount} món đã lưu
                      </Badge>
                    </div>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600">
                      <span>{formatUsernameHandle(group.sellerUsername)}</span>
                      <span>•</span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3 w-3 text-slate-400" />
                        {formatLandmarkCardShortName(
                          group.primaryLandmarkShortName
                        )}{' '}
                        ({HANOI_DISTRICT_LABELS[group.hanoiDistrict]})
                      </span>
                      {group.activeItemsCount > 0 ? (
                        <>
                          <span>•</span>
                          <span className="font-semibold text-[#047857] tabular-nums">
                            Tổng tham khảo:{' '}
                            {formatReferencePriceVnd(
                              group.totalReferencePriceVnd,
                              group.totalReferencePriceVnd === 0
                            )}
                          </span>
                        </>
                      ) : null}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/u/${group.sellerUsername.toLowerCase()}`}>
                      <User className="h-3.5 w-3.5" />
                      Hồ sơ
                    </Link>
                  </Button>
                  {group.primaryActiveListingId ? (
                    <Button asChild size="sm">
                      <Link
                        href={`/messages?listingId=${group.primaryActiveListingId}&draft=${encodeURIComponent(group.bundleInquiryDraft)}`}
                      >
                        <MessageSquare className="h-3.5 w-3.5" />
                        {group.hasMultipleActiveItems
                          ? `Nhắn hỏi gom ${group.activeItemsCount} món`
                          : 'Nhắn hỏi người bán'}
                      </Link>
                    </Button>
                  ) : null}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 md:grid-cols-3 lg:grid-cols-4">
                {group.items.map((item) => (
                  <ListingCard key={item.id} item={item} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
