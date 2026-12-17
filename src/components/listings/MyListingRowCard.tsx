'use client';

import React from 'react';
import Link from 'next/link';
import {
  Clock,
  ExternalLink,
  Heart,
  PackageOpen,
  Pencil,
  Trash2,
  Zap,
} from 'lucide-react';
import { HANOI_DISTRICT_LABELS, type HanoiDistrict } from '@/lib/constants/hanoi';
import { formatVnShortDateTime } from '@/lib/datetime-vn';
import { getOptimizedImageKitUrl } from '@/lib/imagekit-url';
import {
  formatListingStatusVi,
  formatReferencePriceVnd,
} from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

export interface MyListingSummary {
  id: string;
  slug: string;
  title: string;
  priceVnd: number;
  isGiveaway: boolean;
  status: string;
  hanoiDistrict: HanoiDistrict;
  coverImageUrl: string | null;
  viewsCount: number;
  favoritesCount: number;
  boostedUntil: string | null;
  createdAt: string;
}

export function MyListingRowCard({
  item,
  effectiveBoostUntil,
  liveBalance,
  boostCostCamCoin,
  itemBusy,
  isConfirmingDelete,
  onBoost,
  onStartConfirmDelete,
  onConfirmDelete,
  onCancelDelete,
}: {
  item: MyListingSummary;
  effectiveBoostUntil: string | null;
  liveBalance: number;
  boostCostCamCoin: number;
  itemBusy: boolean;
  isConfirmingDelete: boolean;
  onBoost: () => void;
  onStartConfirmDelete: () => void;
  onConfirmDelete: () => void;
  onCancelDelete: () => void;
}): React.JSX.Element {
  const isBoosted =
    effectiveBoostUntil !== null &&
    new Date(effectiveBoostUntil).getTime() > Date.now();
  const thumb = item.coverImageUrl
    ? getOptimizedImageKitUrl(item.coverImageUrl, 'thumb')
    : null;
  const insufficientCoin = liveBalance < boostCostCamCoin;

  return (
    <Card>
      <CardContent className="flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 items-start gap-3.5">
          <Link
            href={`/items/${item.slug}`}
            className="h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-[#F4F4F5]"
          >
            {thumb ? (
              <img
                src={thumb}
                alt={item.title}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-zinc-400">
                <PackageOpen className="h-5 w-5" />
              </div>
            )}
          </Link>

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge
                variant={
                  item.status === 'ACTIVE'
                    ? 'default'
                    : item.status === 'RESERVED' ||
                        item.status === 'PENDING_REVIEW'
                      ? 'warning'
                      : item.status === 'HIDDEN_REPORTED'
                        ? 'danger'
                        : 'neutral'
                }
              >
                {formatListingStatusVi(item.status)}
              </Badge>
              <Badge variant="neutral">
                {HANOI_DISTRICT_LABELS[item.hanoiDistrict]}
              </Badge>
              {isBoosted && effectiveBoostUntil ? (
                <Badge variant="giveaway" className="tabular-nums">
                  <Zap className="h-3 w-3" />
                  Đang đẩy tin đến {formatVnShortDateTime(effectiveBoostUntil)}
                </Badge>
              ) : null}
            </div>

            <Link
              href={`/items/${item.slug}`}
              className="inline-flex items-center gap-1 text-sm font-bold text-zinc-900 hover:text-[#047857] hover:underline"
            >
              <span className="line-clamp-1">{item.title}</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
            </Link>

            <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-500">
              <span className="font-bold text-[#047857] tabular-nums">
                {formatReferencePriceVnd(item.priceVnd, item.isGiveaway)}
              </span>
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Heart className="h-3 w-3" />
                {item.favoritesCount} lưu
              </span>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {item.status === 'ACTIVE' || item.status === 'PAUSED_EXPIRED' ? (
            <Button asChild variant="outline" size="sm">
              <Link href={`/sell/${item.id}/edit`}>
                <Pencil className="h-3.5 w-3.5" />
                Sửa tin
              </Link>
            </Button>
          ) : null}

          {item.status === 'ACTIVE' ? (
            isBoosted ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled
                className="text-emerald-700"
              >
                <Clock className="h-3.5 w-3.5" />
                Đang đẩy tin (24 giờ)
              </Button>
            ) : (
              <Button
                type="button"
                variant="amber"
                size="sm"
                disabled={itemBusy || insufficientCoin}
                title={
                  insufficientCoin
                    ? `Cần ${boostCostCamCoin} CamCoin (bạn đang có ${liveBalance})`
                    : 'Đẩy tin lên đầu khu vực trong 24 giờ'
                }
                onClick={onBoost}
              >
                <Zap className="h-3.5 w-3.5" />
                {insufficientCoin
                  ? `Thiếu ${boostCostCamCoin - liveBalance} CC`
                  : `Đẩy tin 24h (-${boostCostCamCoin} CC)`}
              </Button>
            )
          ) : null}

          {isConfirmingDelete ? (
            <div className="flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1">
              <span className="text-xs font-semibold text-rose-900">
                Xác nhận gỡ vĩnh viễn?
              </span>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={itemBusy}
                onClick={onConfirmDelete}
              >
                Đồng ý gỡ
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={itemBusy}
                onClick={onCancelDelete}
              >
                Hủy
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={itemBusy}
              onClick={onStartConfirmDelete}
              className="text-rose-700 hover:bg-rose-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Gỡ tin
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
