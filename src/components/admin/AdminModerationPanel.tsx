'use client';

import React, { useCallback, useEffect, useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Flag,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  adminModerateListingAction,
  adminWarnUserAction,
} from '@/actions/admin.actions';
import { ReasonDialog } from '@/components/admin/ReasonDialog';
import { resolveModerationShortcut } from '@/components/admin/moderation-shortcuts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { AdminModerationEntry, AdminStaffRole } from '@/lib/dal/admin-types';
import { HANOI_DISTRICT_LABELS } from '@/lib/constants/hanoi';
import { getOptimizedImageKitUrl } from '@/lib/imagekit-url';
import {
  cn,
  formatListingStatusVi,
  formatReferencePriceVnd,
  formatReportReasonVi,
} from '@/lib/utils';

type PendingDialog = 'REMOVE' | 'WARN' | null;

export function AdminModerationPanel({
  entries,
  viewerId,
  viewerRole,
}: {
  entries: AdminModerationEntry[];
  viewerId: string;
  viewerRole: AdminStaffRole;
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [dialog, setDialog] = useState<PendingDialog>(null);
  const [penaltyPoints, setPenaltyPoints] = useState(15);

  const clampedIndex = Math.min(selectedIndex, Math.max(0, entries.length - 1));
  const active = entries[clampedIndex] ?? null;

  const canWarnSeller = useMemo(() => {
    if (!active) return false;
    if (active.seller.id === viewerId) return false;
    if (viewerRole === 'MODERATOR' && active.seller.role !== 'USER') return false;
    return true;
  }, [active, viewerId, viewerRole]);

  const handleApprove = useCallback(
    (entry: AdminModerationEntry) => {
      startTransition(async () => {
        const res = await adminModerateListingAction({
          listingId: entry.listingId,
          decision: 'APPROVE_RESTORE',
        });
        if (!res.ok) {
          toast.error(res.message);
          return;
        }
        toast.success('Đã duyệt giữ bài, đóng các báo cáo đang mở.');
        router.refresh();
      });
    },
    [router]
  );

  const handleRemove = useCallback(
    (entry: AdminModerationEntry, reason: string) => {
      startTransition(async () => {
        const res = await adminModerateListingAction({
          listingId: entry.listingId,
          decision: 'REMOVE_VIOLATION',
          reason,
        });
        if (!res.ok) {
          toast.error(res.message);
          return;
        }
        setDialog(null);
        toast.success('Đã gỡ bài vi phạm và xóa sạch ảnh gốc trên ImageKit.');
        router.refresh();
      });
    },
    [router]
  );

  const handleWarn = useCallback(
    (entry: AdminModerationEntry, reason: string) => {
      startTransition(async () => {
        const res = await adminWarnUserAction({
          targetUserId: entry.seller.id,
          penaltyPoints,
          reason,
          listingId: entry.listingId,
        });
        if (!res.ok) {
          toast.error(res.message);
          return;
        }
        setDialog(null);
        toast.success(
          `Đã cảnh cáo @${entry.seller.username}: điểm tin cậy ${res.data.previousTrustScore} → ${res.data.newTrustScore}.`
        );
        router.refresh();
      });
    },
    [penaltyPoints, router]
  );

  // Phím tắt: A duyệt giữ | R gỡ bài | W cảnh cáo | J/K hoặc ↑/↓ di chuyển.
  // Tự vô hiệu hóa khi focus ở input/textarea/select/contentEditable hoặc khi hộp thoại đang mở.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (dialog !== null || isPending || !active) return;

      const shortcut = resolveModerationShortcut({
        key: event.key,
        target: event.target,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        isComposing: event.isComposing,
      });
      if (!shortcut) return;

      event.preventDefault();
      switch (shortcut) {
        case 'APPROVE':
          handleApprove(active);
          break;
        case 'REMOVE':
          setDialog('REMOVE');
          break;
        case 'WARN':
          if (canWarnSeller) setDialog('WARN');
          break;
        case 'NEXT':
          setSelectedIndex((prev) => Math.min(entries.length - 1, prev + 1));
          break;
        case 'PREV':
          setSelectedIndex((prev) => Math.max(0, prev - 1));
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, canWarnSeller, dialog, entries.length, handleApprove, isPending]);

  if (entries.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-zinc-200 bg-white p-10 text-center">
        <span className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#ECFDF5] text-[#059669]">
          <ShieldCheck className="h-5 w-5" />
        </span>
        <p className="text-sm font-semibold text-zinc-900">
          Hàng đợi kiểm duyệt trống sạch (Inbox Zero)
        </p>
        <p className="text-xs text-zinc-500">
          Không có tin bị gắn cờ tự động, tự ẩn hoặc có báo cáo cộng đồng đang mở.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-600">
        <span className="font-semibold text-zinc-900">Phím tắt:</span>
        <kbd className="rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 font-mono font-bold text-[#059669]">
          A
        </kbd>
        <span>Duyệt giữ</span>
        <kbd className="rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 font-mono font-bold text-[#DC2626]">
          R
        </kbd>
        <span>Gỡ bài</span>
        <kbd className="rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 font-mono font-bold text-amber-700">
          W
        </kbd>
        <span>Cảnh cáo</span>
        <span className="text-zinc-400">• ↑/↓ hoặc J/K chọn mục • tự tắt khi đang gõ chữ</span>
      </div>

      <div className="grid gap-3 lg:grid-cols-12">
        {/* Khung trái: hàng đợi */}
        <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white lg:col-span-5">
          <div className="border-b border-zinc-100 px-3.5 py-2.5 text-[12px] font-semibold uppercase tracking-wide text-zinc-500">
            Hàng đợi xử lý ({entries.length})
          </div>
          <ul className="max-h-[560px] divide-y divide-zinc-100 overflow-y-auto">
            {entries.map((entry, idx) => (
              <li key={entry.listingId}>
                <button
                  type="button"
                  onClick={() => setSelectedIndex(idx)}
                  className={cn(
                    'flex w-full flex-col gap-1 px-3.5 py-2.5 text-left transition-colors',
                    idx === clampedIndex ? 'bg-[#ECFDF5]/70' : 'hover:bg-zinc-50'
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1">
                      <Badge
                        variant={entry.status === 'HIDDEN_REPORTED' ? 'danger' : 'warning'}
                      >
                        {formatListingStatusVi(entry.status)}
                      </Badge>
                      {entry.reports.length > 0 ? (
                        <Badge variant="danger">{entry.reports.length} báo cáo</Badge>
                      ) : null}
                    </div>
                    <span className="text-xs font-semibold tabular-nums text-zinc-700">
                      {formatReferencePriceVnd(entry.priceVnd, entry.isGiveaway)}
                    </span>
                  </div>
                  <p className="line-clamp-1 font-medium text-zinc-900">{entry.title}</p>
                  <p className="text-[11px] text-zinc-500">
                    @{entry.seller.username} • {HANOI_DISTRICT_LABELS[entry.hanoiDistrict]}
                  </p>
                </button>
              </li>
            ))}
          </ul>
        </div>

        {/* Khung phải: chi tiết + hồ sơ người bán */}
        {active ? (
          <div className="space-y-3.5 rounded-lg border border-zinc-200 bg-white p-4 lg:col-span-7">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-zinc-100 pb-3">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="warning">
                    {formatListingStatusVi(active.status)}
                  </Badge>
                  <Badge variant="neutral">{HANOI_DISTRICT_LABELS[active.hanoiDistrict]}</Badge>
                </div>
                <h3 className="text-sm font-semibold text-zinc-900">{active.title}</h3>
                <p className="text-xs text-zinc-500">
                  Giá pass tham khảo:{' '}
                  {formatReferencePriceVnd(active.priceVnd, active.isGiveaway)} • Đăng{' '}
                  {new Date(active.createdAtIso).toLocaleString('vi-VN')}
                </p>
              </div>
              <Button asChild variant="ghost" size="sm">
                <Link href={`/items/${active.slug}`} target="_blank">
                  Mở tin
                  <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              </Button>
            </div>

            {/* Hồ sơ & lịch sử vi phạm người bán */}
            <div className="rounded-md border border-zinc-200 bg-zinc-50 p-3 text-xs">
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                Người bán &amp; lịch sử vi phạm
              </p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="font-medium text-zinc-900">
                  @{active.seller.username} ({active.seller.role})
                </span>
                {active.seller.isEduVerified ? <Badge variant="edu">.edu.vn</Badge> : null}
                {active.seller.isBanned ? <Badge variant="danger">Đã khóa</Badge> : null}
              </div>
              <dl className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4 tabular-nums">
                <div>
                  <dt className="text-zinc-500">Trust score</dt>
                  <dd className="text-sm font-semibold">{active.seller.trustScore}</dd>
                </div>
                <div>
                  <dt className="text-zinc-500">Cờ bùng hẹn</dt>
                  <dd className="text-sm font-semibold">{active.seller.noShowFlags}</dd>
                </div>
                <div>
                  <dt className="text-zinc-500">Báo cáo đang mở</dt>
                  <dd className="text-sm font-semibold">{active.seller.openReportsCount}</dd>
                </div>
                <div>
                  <dt className="text-zinc-500">Tin đã bị gỡ</dt>
                  <dd className="text-sm font-semibold">{active.seller.removedListingsCount}</dd>
                </div>
              </dl>
            </div>

            {active.reports.length > 0 ? (
              <div className="space-y-1.5">
                {active.reports.map((report) => (
                  <div
                    key={report.id}
                    className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50/70 p-2.5 text-xs text-red-950"
                  >
                    <Flag className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#DC2626]" />
                    <div>
                      <p className="font-semibold">
                        {formatReportReasonVi(report.reason)} • báo bởi @{report.reporterUsername}
                      </p>
                      <p className="mt-0.5 leading-relaxed">{report.detail}</p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                Tin bị bộ lọc tự động gắn cờ để rà soát (chưa có báo cáo cộng đồng).
              </p>
            )}

            {active.images.length > 0 ? (
              <div className="grid grid-cols-3 gap-2">
                {active.images.slice(0, 3).map((img) => (
                  <img
                    key={img.fileId}
                    src={getOptimizedImageKitUrl(img.url, 'card420')}
                    alt={active.title}
                    className="aspect-[4/3] w-full rounded-md border border-zinc-200 object-cover"
                  />
                ))}
              </div>
            ) : null}

            <div className="rounded-md bg-zinc-50 p-3 text-xs leading-relaxed text-zinc-700">
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                Nội dung mô tả
              </p>
              <p className="whitespace-pre-line">{active.description}</p>
            </div>

            <div className="grid gap-2 border-t border-zinc-100 pt-3 sm:grid-cols-3">
              <Button
                type="button"
                size="sm"
                disabled={isPending}
                onClick={() => handleApprove(active)}
              >
                <CheckCircle2 className="h-4 w-4" />
                [A] Khôi phục
              </Button>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={isPending}
                onClick={() => setDialog('REMOVE')}
              >
                <Trash2 className="h-4 w-4" />
                [R] Gỡ bài &amp; xóa ảnh
              </Button>
              <Button
                type="button"
                size="sm"
                variant="amber"
                disabled={isPending || !canWarnSeller}
                title={
                  canWarnSeller
                    ? undefined
                    : 'Bạn không có quyền cảnh cáo tài khoản này (ADMIN/MODERATOR hoặc chính bạn).'
                }
                onClick={() => setDialog('WARN')}
              >
                <AlertTriangle className="h-4 w-4" />
                [W] Cảnh cáo trừ điểm
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      <ReasonDialog
        open={dialog === 'REMOVE'}
        onOpenChange={(open) => setDialog(open ? 'REMOVE' : null)}
        title="Gỡ bài vi phạm"
        description="Tin sẽ chuyển sang REMOVED, toàn bộ ảnh gốc trên ImageKit bị xóa vĩnh viễn và mọi báo cáo mở được đóng. Không thể hoàn tác."
        confirmLabel="Xác nhận gỡ bài"
        destructive
        pending={isPending}
        onConfirm={(reason) => active && handleRemove(active, reason)}
      />

      <ReasonDialog
        open={dialog === 'WARN'}
        onOpenChange={(open) => setDialog(open ? 'WARN' : null)}
        title={`Cảnh cáo @${active?.seller.username ?? ''}`}
        description="Trừ điểm tin cậy (trust score) thật trong cơ sở dữ liệu; điểm không bao giờ xuống dưới 0."
        confirmLabel="Xác nhận cảnh cáo"
        pending={isPending}
        onConfirm={(reason) => active && handleWarn(active, reason)}
      >
        <div className="space-y-1.5">
          <label htmlFor="penalty-points" className="text-xs font-medium text-zinc-700">
            Số điểm trừ
          </label>
          <select
            id="penalty-points"
            value={penaltyPoints}
            onChange={(e) => setPenaltyPoints(Number(e.target.value))}
            className="h-10 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm"
          >
            {[5, 10, 15, 25, 50].map((points) => (
              <option key={points} value={points}>
                −{points} điểm
              </option>
            ))}
          </select>
        </div>
      </ReasonDialog>
    </div>
  );
}
