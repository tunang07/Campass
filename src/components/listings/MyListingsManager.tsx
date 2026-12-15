'use client';

import React, { useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  Clock,
  Coins,
  ExternalLink,
  Heart,
  PackageOpen,
  PlusCircle,
  Trash2,
  Zap,
} from 'lucide-react';
import { boostMyListingAction } from '@/actions/camcoin.actions';
import { deleteMyListingAction } from '@/actions/listing.actions';
import { HANOI_DISTRICT_LABELS, type HanoiDistrict } from '@/lib/constants/hanoi';
import { getOptimizedImageKitUrl } from '@/lib/imagekit-url';
import {
  cn,
  formatListingStatusVi,
  formatReferencePriceVnd,
} from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';

const BOOST_COST_CAMCOIN = 20;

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

type StatusTab = 'ALL' | 'ACTIVE' | 'RESERVED' | 'PASSED';

function formatBoostUntilVi(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return new Intl.DateTimeFormat('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(dt);
}

export function MyListingsManager({
  items,
  camcoinBalance,
  camcoinStaked,
}: {
  items: MyListingSummary[];
  camcoinBalance: number;
  camcoinStaked: number;
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<StatusTab>('ALL');
  const [liveBalance, setLiveBalance] = useState<number>(camcoinBalance);
  const [boostOverrides, setBoostOverrides] = useState<Record<string, string>>(
    {}
  );

  const filteredItems = useMemo(() => {
    if (activeTab === 'ALL') return items;
    return items.filter((item) => item.status === activeTab);
  }, [items, activeTab]);

  const counts = useMemo(
    () => ({
      ALL: items.length,
      ACTIVE: items.filter((i) => i.status === 'ACTIVE').length,
      RESERVED: items.filter((i) => i.status === 'RESERVED').length,
      PASSED: items.filter((i) => i.status === 'PASSED').length,
    }),
    [items]
  );

  const handleDelete = (listingId: string) => {
    setConfirmDeleteId(null);
    setPendingId(listingId);
    startTransition(async () => {
      const res = await deleteMyListingAction(listingId);
      setPendingId(null);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(
        `Đã gỡ tin đăng và xóa ${res.data.removedImages} ảnh đi kèm`
      );
      router.refresh();
    });
  };

  // Tái sử dụng trực tiếp luồng Boost CamCoin hiện có (`boostMyListingAction` -> `boostListingWithCamCoin`)
  const handleBoost = (listingId: string) => {
    setPendingId(listingId);
    const idempotencyKey = `ui_boost:${listingId}:${Math.floor(Date.now() / 60_000)}`;
    startTransition(async () => {
      const res = await boostMyListingAction(listingId, idempotencyKey);
      setPendingId(null);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      setLiveBalance(res.data.balanceAfter);
      setBoostOverrides((prev) => ({
        ...prev,
        [listingId]: res.data.boostedUntil,
      }));
      toast.success(
        res.data.alreadyProcessed
          ? 'Tin đăng này đã được đẩy ưu tiên 24h trước đó.'
          : `Đã dùng ${BOOST_COST_CAMCOIN} CamCoin đẩy tin lên đầu Quận 24h! Số dư còn: ${res.data.balanceAfter} CamCoin`
      );
      router.refresh();
    });
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 tabular-nums">
            Tin đăng của tôi ({items.length})
          </h1>
          <p className="text-xs text-slate-600">
            Theo dõi trạng thái tin, đẩy tin ưu tiên 24 giờ bằng CamCoin hoặc gỡ tin khi hoàn tất.
          </p>
        </div>

        <Button asChild size="sm">
          <Link href="/sell">
            <PlusCircle className="h-4 w-4" />
            Đăng tin mới
          </Link>
        </Button>
      </div>

      {/* Thanh Ví CamCoin nối trực tiếp Sổ cái Bất biến */}
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-4 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
            <Coins className="h-5 w-5" />
          </span>
          <div>
            <p className="text-xs font-medium text-zinc-500">
              Số dư điểm uy tín CamCoin (phi tiền tệ)
            </p>
            <div className="mt-0.5 flex flex-wrap items-center gap-2.5 text-sm">
              <span className="font-bold text-[#047857] tabular-nums">
                {liveBalance} CamCoin khả dụng
              </span>
              {camcoinStaked > 0 ? (
                <span className="text-xs font-medium text-amber-700 tabular-nums">
                  • {camcoinStaked} đang khóa cọc
                </span>
              ) : null}
              <span className="text-xs text-zinc-500">
                • Phí đẩy tin 24h: {BOOST_COST_CAMCOIN} CamCoin
              </span>
            </div>
          </div>
        </div>

        <Button asChild variant="outline" size="sm">
          <Link href="/dashboard/camcoin">Xem sổ cái CamCoin →</Link>
        </Button>
      </div>

      {/* Bộ lọc trạng thái */}
      <div className="flex flex-wrap gap-1.5">
        {(
          [
            { key: 'ALL', label: `Tất cả (${counts.ALL})` },
            { key: 'ACTIVE', label: `Đang mở (${counts.ACTIVE})` },
            { key: 'RESERVED', label: `Đang hẹn (${counts.RESERVED})` },
            { key: 'PASSED', label: `Đã pass (${counts.PASSED})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            className={cn(
              'rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors tabular-nums cursor-pointer',
              activeTab === tab.key
                ? 'border-zinc-900 bg-zinc-900 text-white'
                : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50'
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {filteredItems.length === 0 ? (
        <Card>
          <CardContent className="space-y-3 p-8 text-center">
            <p className="font-bold text-zinc-900">
              {items.length === 0
                ? 'Bạn chưa có tin đăng nào'
                : 'Không có tin đăng nào ở trạng thái này'}
            </p>
            {items.length === 0 ? (
              <Button asChild size="sm">
                <Link href="/sell">Đăng món đồ đầu tiên</Link>
              </Button>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {filteredItems.map((item) => {
            const effectiveBoostUntil =
              boostOverrides[item.id] ?? item.boostedUntil;
            const isBoosted =
              effectiveBoostUntil !== null &&
              new Date(effectiveBoostUntil).getTime() > Date.now();
            const thumb = item.coverImageUrl
              ? getOptimizedImageKitUrl(item.coverImageUrl, 'thumb')
              : null;
            const itemBusy = isPending && pendingId === item.id;
            const insufficientCoin = liveBalance < BOOST_COST_CAMCOIN;

            return (
              <Card key={item.id}>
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
                            Đang đẩy tin đến {formatBoostUntilVi(effectiveBoostUntil)}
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
                              ? `Cần ${BOOST_COST_CAMCOIN} CamCoin (bạn đang có ${liveBalance})`
                              : 'Đẩy tin lên đầu khu vực trong 24 giờ'
                          }
                          onClick={() => handleBoost(item.id)}
                        >
                          <Zap className="h-3.5 w-3.5" />
                          {insufficientCoin
                            ? `Thiếu ${BOOST_COST_CAMCOIN - liveBalance} CC`
                            : `Đẩy tin 24h (-${BOOST_COST_CAMCOIN} CC)`}
                        </Button>
                      )
                    ) : null}

                    {confirmDeleteId === item.id ? (
                      <div className="flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1">
                        <span className="text-xs font-semibold text-rose-900">
                          Xác nhận gỡ vĩnh viễn?
                        </span>
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          disabled={itemBusy}
                          onClick={() => handleDelete(item.id)}
                        >
                          Đồng ý gỡ
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={itemBusy}
                          onClick={() => setConfirmDeleteId(null)}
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
                        onClick={() => setConfirmDeleteId(item.id)}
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
          })}
        </div>
      )}
    </div>
  );
}
