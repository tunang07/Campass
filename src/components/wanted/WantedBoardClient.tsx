'use client';

import React, { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  ArrowRight,
  CheckCircle2,
  HandCoins,
  MapPin,
  Plus,
  Search,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { closeWantedRequestAction } from '@/actions/wanted.actions';
import { ConfirmActionDialog } from '@/components/shared/ConfirmActionDialog';
import { CreateWantedRequestDrawer } from '@/components/wanted/CreateWantedRequestDrawer';
import { PitchExistingListingDrawer } from '@/components/wanted/PitchExistingListingDrawer';
import {
  WantedFilterBar,
  buildWantedFilterUrl,
  type WantedBoardFilterValues,
} from '@/components/wanted/WantedFilterBar';
import { MannerTempBadge } from '@/components/shared/MannerTempBadge';
import type { AgeTier } from '@/lib/age-guard';
import { getUniversityLabel } from '@/lib/constants/academics';
import { getCategoryLabel } from '@/lib/constants/categories';
import {
  HANOI_DISTRICT_LABELS,
  type HanoiDistrict,
} from '@/lib/constants/locations';
import { formatVnDate } from '@/lib/datetime-vn';
import { formatReferencePriceVnd } from '@/lib/utils';
import type {
  BuyerReceivedPitchDto,
  ViewerActiveListingOptionDto,
  WantedRequestCardDto,
} from '@/modules/wanted';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export function WantedBoardClient({
  viewerId,
  viewerAgeTier = null,
  viewerDefaultDistrict,
  viewerActiveListings,
  receivedPitchesByRequestId,
  items,
  nextCursor,
  filters,
}: {
  viewerId: string | null;
  viewerAgeTier?: AgeTier | null;
  viewerDefaultDistrict: HanoiDistrict;
  viewerActiveListings: ViewerActiveListingOptionDto[];
  receivedPitchesByRequestId: Record<string, BuyerReceivedPitchDto[]>;
  items: WantedRequestCardDto[];
  nextCursor: string | null;
  filters: WantedBoardFilterValues;
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [createOpen, setCreateOpen] = useState(false);
  const [pitchTarget, setPitchTarget] = useState<WantedRequestCardDto | null>(null);
  const [closeTarget, setCloseTarget] = useState<WantedRequestCardDto | null>(null);

  const handleCloseRequest = (
    wantedRequestId: string,
    nextStatus: 'FULFILLED' | 'CLOSED'
  ) => {
    startTransition(async () => {
      try {
        const res = await closeWantedRequestAction({ wantedRequestId, nextStatus });
        if (!res.ok) {
          toast.error(res.message);
          return;
        }
        setCloseTarget(null);
        toast.success(
          nextStatus === 'FULFILLED'
            ? 'Chúc mừng bạn đã tìm được món đồ cần mua!'
            : 'Đã đóng tin cần tìm.'
        );
        router.refresh();
      } catch {
        toast.error('Mất kết nối tạm thời khi cập nhật tin cần tìm.');
      }
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Bảng tin cần mua
          </h1>
          <p className="text-xs text-slate-600">
            Đăng món bạn cần tìm hoặc chào đồ sẵn có quanh trường.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {viewerId ? (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              Đăng tin cần tìm
            </Button>
          ) : (
            <Button asChild size="sm">
              <Link href="/login">
                <Plus className="h-4 w-4" />
                Đăng nhập để đăng tin cần tìm
              </Link>
            </Button>
          )}
        </div>
      </div>

      <WantedFilterBar
        filters={filters}
        onNavigate={(url) => router.push(url)}
      />

      {items.length === 0 ? (
        <div className="surface-card flex flex-col items-center gap-3 rounded-xl p-10 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#F5F3EE] text-[#78716C]">
            <Search className="h-6 w-6" />
          </span>
          <div className="max-w-md space-y-1">
            <p className="text-sm font-semibold text-slate-900">
              Chưa có yêu cầu cần tìm nào khớp bộ lọc này
            </p>
            <p className="text-xs text-slate-600">
              Hãy là người đầu tiên đăng món bạn cần tìm để các bạn sinh viên quanh trường chào đồ
              ngay!
            </p>
          </div>
          {viewerId ? (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              Đăng tin cần tìm đầu tiên
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="grid gap-3.5 md:grid-cols-2">
          {items.map((req) => {
            const isOwner = viewerId === req.buyerId;
            const receivedPitches = isOwner
              ? (receivedPitchesByRequestId[req.id] ?? [])
              : [];

            return (
              <article
                key={req.id}
                className="surface-card flex flex-col justify-between gap-3 rounded-xl p-4"
              >
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="neutral" className="gap-1 text-[11px]">
                        <MapPin className="h-3 w-3 text-[#047857]" />
                        {req.landmarkShortName ??
                          HANOI_DISTRICT_LABELS[req.hanoiDistrict]}
                      </Badge>
                      {req.universityCode ? (
                        <Badge variant="neutral" className="text-[11px]">
                          {getUniversityLabel(req.universityCode)}
                        </Badge>
                      ) : null}
                      {req.courseCode ? (
                        <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                          {req.courseCode}
                        </span>
                      ) : null}
                      {req.categorySlug ? (
                        <span className="text-[11px] text-slate-500">
                          {getCategoryLabel(req.categorySlug)}
                        </span>
                      ) : null}
                    </div>

                    <span className="text-[11px] font-semibold text-[#047857] tabular-nums">
                      Ngân sách ≤{' '}
                      {req.maxBudgetVnd === 0
                        ? 'Xin tặng 0đ'
                        : formatReferencePriceVnd(req.maxBudgetVnd, false)}
                    </span>
                  </div>

                  <div className="space-y-1">
                    <h2 className="text-sm font-bold leading-snug text-slate-900">
                      {req.title}
                    </h2>
                    {req.note ? (
                      <p className="text-xs leading-relaxed text-slate-600">
                        {req.note}
                      </p>
                    ) : null}
                  </div>

                  {isOwner && receivedPitches.length > 0 ? (
                    <div className="space-y-1.5 rounded-lg border border-emerald-200 bg-[#ECFDF5]/60 p-2.5">
                      <p className="text-[11px] font-semibold text-[#047857]">
                        Đã nhận {receivedPitches.length} lượt chào món:
                      </p>
                      <div className="space-y-1.5">
                        {receivedPitches.map((p) => (
                          <Link
                            key={p.pitchId}
                            href={`/items/${p.listingSlug}`}
                            className="flex items-center justify-between gap-2 rounded-md border border-white bg-white px-2.5 py-1.5 text-xs hover:border-emerald-300"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="truncate font-semibold text-slate-900">
                                {p.listingTitle}
                              </p>
                              <p className="truncate text-[11px] text-slate-500">
                                {p.sellerFullName}
                                {p.message ? ` • "${p.message}"` : ''}
                              </p>
                            </div>
                            <span className="shrink-0 font-bold text-[#047857] tabular-nums">
                              {p.listingIsGiveaway || p.listingPriceVnd === 0
                                ? '0đ'
                                : formatReferencePriceVnd(
                                    p.listingPriceVnd,
                                    false
                                  )}
                            </span>
                          </Link>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                  <div className="flex items-center gap-1.5 text-xs text-slate-600">
                    <Link
                      href={`/u/${req.buyerUsername.toLowerCase()}`}
                      className="font-medium text-slate-800 hover:text-[#047857]"
                    >
                      {req.buyerFullName}
                    </Link>
                    <MannerTempBadge
                      celsius={req.buyerMannerTempCelsius}
                      size="xs"
                    />
                    {req.buyerIsEduVerified ? (
                      <ShieldCheck className="h-3.5 w-3.5 text-[#047857]" />
                    ) : null}
                    <span className="text-[11px] text-slate-400">
                      • {req.pitchCount} lượt chào • hết hạn{' '}
                      {formatVnDate(req.expiresAt)}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {isOwner ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isPending}
                          onClick={() => handleCloseRequest(req.id, 'FULFILLED')}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 text-[#047857]" />
                          Đã tìm được
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={isPending}
                          onClick={() => setCloseTarget(req)}
                        >
                          <XCircle className="h-3.5 w-3.5 text-slate-500" />
                          Đóng
                        </Button>
                      </>
                    ) : viewerId ? (
                      <Button
                        type="button"
                        size="sm"
                        variant={req.viewerHasPitched ? 'outline' : 'default'}
                        onClick={() => setPitchTarget(req)}
                      >
                        <HandCoins className="h-3.5 w-3.5" />
                        {req.viewerHasPitched
                          ? 'Chào thêm món'
                          : 'Chào món của tôi'}
                      </Button>
                    ) : (
                      <Button asChild size="sm" variant="outline">
                        <Link href="/login">
                          <HandCoins className="h-3.5 w-3.5" />
                          Chào món của tôi
                        </Link>
                      </Button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {nextCursor ? (
        <div className="flex justify-center pt-2">
          <Button asChild variant="outline">
            <Link href={buildWantedFilterUrl(filters, { cursor: nextCursor })}>
              Xem thêm yêu cầu cần tìm
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
        </div>
      ) : null}

      <CreateWantedRequestDrawer
        open={createOpen}
        onOpenChange={setCreateOpen}
        viewerAgeTier={viewerAgeTier}
        viewerDefaultDistrict={viewerDefaultDistrict}
        isPending={isPending}
        startTransition={startTransition}
        onCreated={() => router.refresh()}
      />

      <PitchExistingListingDrawer
        pitchTarget={pitchTarget}
        viewerActiveListings={viewerActiveListings}
        isPending={isPending}
        startTransition={startTransition}
        onClose={() => setPitchTarget(null)}
        onPitched={() => router.refresh()}
      />

      <ConfirmActionDialog
        open={closeTarget !== null}
        onOpenChange={(open) => { if (!open) setCloseTarget(null); }}
        title="Đóng tin cần tìm này?"
        description={closeTarget ? `Tin "${closeTarget.title}" sẽ ngừng nhận lượt chào món mới từ cộng đồng.` : ''}
        confirmLabel="Đóng tin"
        cancelLabel="Giữ lại"
        variant="danger"
        pending={isPending}
        onConfirm={() => { if (closeTarget) handleCloseRequest(closeTarget.id, 'CLOSED'); }}
      />
    </div>
  );
}
