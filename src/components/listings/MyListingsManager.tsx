'use client';

import React, { useMemo, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Coins, PlusCircle } from 'lucide-react';
import { boostMyListingAction } from '@/actions/camcoin.actions';
import { deleteMyListingAction } from '@/actions/listing.actions';
import {
  MyListingRowCard,
  type MyListingSummary,
} from '@/components/listings/MyListingRowCard';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

export type { MyListingSummary };

function createBoostClientKey(listingId: string): string {
  const token =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `ui_boost:${listingId}:${token}`;
}

const BOOST_COST_CAMCOIN = 20;

type StatusTab = 'ALL' | 'ACTIVE' | 'RESERVED' | 'PASSED';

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
  const boostIdempotencyKeysRef = useRef<Map<string, string>>(new Map());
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

  const handleBoost = (listingId: string) => {
    if (isPending && pendingId === listingId) return;
    setPendingId(listingId);
    let clientIdempotencyKey = boostIdempotencyKeysRef.current.get(listingId);
    if (!clientIdempotencyKey) {
      clientIdempotencyKey = createBoostClientKey(listingId);
      boostIdempotencyKeysRef.current.set(listingId, clientIdempotencyKey);
    }
    startTransition(async () => {
      const res = await boostMyListingAction(listingId, clientIdempotencyKey);
      setPendingId(null);
      if (!res.ok) {
        if (res.code !== 'CONFLICT') {
          boostIdempotencyKeysRef.current.delete(listingId);
        }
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
          {filteredItems.map((item) => (
            <MyListingRowCard
              key={item.id}
              item={item}
              effectiveBoostUntil={
                boostOverrides[item.id] ?? item.boostedUntil
              }
              liveBalance={liveBalance}
              boostCostCamCoin={BOOST_COST_CAMCOIN}
              itemBusy={isPending && pendingId === item.id}
              isConfirmingDelete={confirmDeleteId === item.id}
              onBoost={() => handleBoost(item.id)}
              onStartConfirmDelete={() => setConfirmDeleteId(item.id)}
              onConfirmDelete={() => handleDelete(item.id)}
              onCancelDelete={() => setConfirmDeleteId(null)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
