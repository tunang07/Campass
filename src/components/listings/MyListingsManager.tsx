'use client';

import React, { useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ExternalLink, PlusCircle, Trash2, Zap } from 'lucide-react';
import { boostMyListingAction } from '@/actions/camcoin.actions';
import { deleteMyListingAction } from '@/actions/listing.actions';
import { HANOI_DISTRICT_LABELS, type HanoiDistrict } from '@/lib/constants/hanoi';
import { formatReferencePriceVnd } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';

export interface MyListingSummary {
  id: string;
  slug: string;
  title: string;
  priceVnd: number;
  isGiveaway: boolean;
  status: string;
  hanoiDistrict: HanoiDistrict;
  boostedUntil: string | null;
  createdAt: string;
}

export function MyListingsManager({
  items,
  camcoinEconomyEnabled = false,
}: {
  items: MyListingSummary[];
  camcoinEconomyEnabled?: boolean;
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const handleDelete = (listingId: string) => {
    startTransition(async () => {
      const res = await deleteMyListingAction(listingId);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(
        `Đã gỡ tin đăng và dọn sạch ${res.data.removedImages} file ảnh gốc trên ImageKit`
      );
      router.refresh();
    });
  };

  const handleBoost = (listingId: string) => {
    startTransition(async () => {
      const res = await boostMyListingAction(listingId);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(
        `Đã dùng 20 CamCoin đẩy tin lên đầu Quận 24h! Số dư còn: ${res.data.balanceAfter} CamCoin`
      );
      router.refresh();
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard/profile">← Hồ sơ</Link>
          </Button>
          <Button asChild variant="default" size="sm">
            <Link href="/dashboard/listings">Tin đăng của tôi ({items.length})</Link>
          </Button>
        </div>
        <Button asChild size="sm">
          <Link href="/sell">
            <PlusCircle className="h-4 w-4" />
            Đăng tin mới
          </Link>
        </Button>
      </div>

      {items.length === 0 ? (
        <Card>
          <CardContent className="space-y-3 p-8 text-center">
            <p className="font-bold text-slate-900">Bạn chưa có tin đăng nào</p>
            <Button asChild size="sm">
              <Link href="/sell">Đăng món đồ đầu tiên dưới 45 giây</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const isBoosted =
              item.boostedUntil !== null &&
              new Date(item.boostedUntil).getTime() > Date.now();

            return (
              <Card key={item.id}>
                <CardContent className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge
                        variant={
                          item.status === 'ACTIVE'
                            ? 'default'
                            : item.status === 'RESERVED'
                              ? 'warning'
                              : 'neutral'
                        }
                      >
                        {item.status}
                      </Badge>
                      <Badge variant="neutral">
                        {HANOI_DISTRICT_LABELS[item.hanoiDistrict]}
                      </Badge>
                      {isBoosted ? (
                        <Badge variant="giveaway">
                          <Zap className="h-3 w-3" />
                          Đang Boost 24h
                        </Badge>
                      ) : null}
                    </div>
                    <Link
                      href={`/items/${item.slug}`}
                      className="inline-flex items-center gap-1 text-sm font-bold text-slate-900 hover:text-emerald-700 hover:underline"
                    >
                      <span>{item.title}</span>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                    </Link>
                    <p className="text-xs font-bold text-emerald-700">
                      Giá pass tham khảo:{' '}
                      {formatReferencePriceVnd(item.priceVnd, item.isGiveaway)}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {camcoinEconomyEnabled && item.status === 'ACTIVE' && !isBoosted ? (
                      <Button
                        type="button"
                        variant="amber"
                        size="sm"
                        disabled={isPending}
                        onClick={() => handleBoost(item.id)}
                      >
                        <Zap className="h-3.5 w-3.5" />
                        Đẩy tin 24h (-20 CamCoin)
                      </Button>
                    ) : null}

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isPending}
                      onClick={() => handleDelete(item.id)}
                      className="text-rose-700 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Gỡ tin
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
