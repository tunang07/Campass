'use client';

import React, { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  adminModerateListingAction,
  adminSetBundleStatusAction,
} from '@/actions/admin.actions';
import { ReasonDialog } from '@/components/admin/ReasonDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { AdminBundleRow, AdminListingRow } from '@/lib/dal/admin-types';
import { HANOI_DISTRICT_LABELS } from '@/lib/constants/hanoi';
import { formatVnDate } from '@/lib/datetime-vn';
import {
  formatListingStatusVi,
  formatReferencePriceVnd,
} from '@/lib/utils';

function statusVariant(status: string): 'default' | 'warning' | 'danger' | 'neutral' {
  switch (status) {
    case 'ACTIVE':
      return 'default';
    case 'PENDING_REVIEW':
    case 'RESERVED':
      return 'warning';
    case 'HIDDEN_REPORTED':
    case 'REMOVED':
      return 'danger';
    default:
      return 'neutral';
  }
}

type RowDialog = { listing: AdminListingRow; decision: 'HIDE_LISTING' | 'REMOVE_VIOLATION' } | null;

export function AdminListingsTable({
  rows,
}: {
  rows: AdminListingRow[];
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [dialog, setDialog] = useState<RowDialog>(null);

  const run = (
    listingId: string,
    decision: 'APPROVE_RESTORE' | 'HIDE_LISTING' | 'REMOVE_VIOLATION',
    reason?: string
  ) => {
    startTransition(async () => {
      try {
        const res = await adminModerateListingAction({ listingId, decision, reason });
        if (!res.ok) {
          toast.error(res.message);
          return;
        }
        setDialog(null);
        toast.success(`Đã cập nhật tin → ${res.data.newStatus}`);
        router.refresh();
      } catch {
        toast.error('Mất kết nối máy chủ khi cập nhật trạng thái tin.');
      }
    });
  };

  if (rows.length === 0) {
    return (
      <p className="px-3.5 py-8 text-center text-[13px] text-zinc-500">
        Không có tin đăng nào khớp bộ lọc.
      </p>
    );
  }

  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-[12px]">
          <thead className="border-b border-zinc-100 text-zinc-500">
            <tr>
              <th className="px-3.5 py-2 font-medium">Tin đăng</th>
              <th className="px-2 py-2 font-medium">Trạng thái</th>
              <th className="px-2 py-2 font-medium">Quận</th>
              <th className="px-2 py-2 text-right font-medium">Giá tham khảo</th>
              <th className="px-2 py-2 text-right font-medium">BC mở</th>
              <th className="px-3.5 py-2 text-right font-medium">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 tabular-nums">
            {rows.map((row) => {
              const canHide = row.status === 'ACTIVE' || row.status === 'PENDING_REVIEW';
              const canRestore =
                row.status === 'PENDING_REVIEW' ||
                row.status === 'HIDDEN_REPORTED' ||
                row.openReportsCount > 0;
              const canRemove = row.status !== 'REMOVED';
              return (
                <tr key={row.id}>
                  <td className="max-w-[260px] px-3.5 py-2">
                    <Link
                      href={`/items/${row.slug}`}
                      target="_blank"
                      prefetch={false}
                      className="line-clamp-1 font-medium text-zinc-900 hover:underline"
                    >
                      {row.title}
                    </Link>
                    <span className="text-[11px] text-zinc-500">@{row.sellerUsername}</span>
                  </td>
                  <td className="px-2 py-2">
                    <Badge variant={statusVariant(row.status)}>
                      {formatListingStatusVi(row.status)}
                    </Badge>
                  </td>
                  <td className="px-2 py-2">{HANOI_DISTRICT_LABELS[row.hanoiDistrict]}</td>
                  <td className="px-2 py-2 text-right">
                    {formatReferencePriceVnd(row.priceVnd, row.isGiveaway)}
                  </td>
                  <td className="px-2 py-2 text-right">{row.openReportsCount}</td>
                  <td className="px-3.5 py-2">
                    <div className="flex justify-end gap-1">
                      {canRestore ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isPending}
                          onClick={() => run(row.id, 'APPROVE_RESTORE')}
                        >
                          Khôi phục
                        </Button>
                      ) : null}
                      {canHide ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="amber"
                          disabled={isPending}
                          onClick={() => setDialog({ listing: row, decision: 'HIDE_LISTING' })}
                        >
                          Ẩn
                        </Button>
                      ) : null}
                      {canRemove ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          disabled={isPending}
                          onClick={() =>
                            setDialog({ listing: row, decision: 'REMOVE_VIOLATION' })
                          }
                        >
                          Gỡ
                        </Button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <ReasonDialog
        open={dialog !== null}
        onOpenChange={(open) => {
          if (!open) setDialog(null);
        }}
        title={dialog?.decision === 'REMOVE_VIOLATION' ? 'Gỡ tin vi phạm' : 'Ẩn tin khỏi Storefront'}
        description={
          dialog?.decision === 'REMOVE_VIOLATION'
            ? `Gỡ vĩnh viễn "${dialog.listing.title}" và xóa toàn bộ ảnh gốc. Không thể hoàn tác.`
            : `Tạm ẩn "${dialog?.listing.title ?? ''}" để rà soát an toàn. Có thể khôi phục sau.`
        }
        confirmLabel={dialog?.decision === 'REMOVE_VIOLATION' ? 'Xác nhận gỡ' : 'Xác nhận ẩn'}
        destructive={dialog?.decision === 'REMOVE_VIOLATION'}
        pending={isPending}
        onConfirm={(reason) => {
          if (dialog) run(dialog.listing.id, dialog.decision, reason);
        }}
      />
    </>
  );
}

export function AdminBundlesTable({
  rows,
}: {
  rows: AdminBundleRow[];
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const toggle = (row: AdminBundleRow) => {
    const nextStatus = row.status === 'ACTIVE' ? 'CLOSED' : 'ACTIVE';
    startTransition(async () => {
      try {
        const res = await adminSetBundleStatusAction({ bundleId: row.id, nextStatus });
        if (!res.ok) {
          toast.error(res.message);
          return;
        }
        toast.success(nextStatus === 'CLOSED' ? 'Đã đóng Combo.' : 'Đã mở lại Combo.');
        router.refresh();
      } catch {
        toast.error('Mất kết nối máy chủ khi cập nhật trạng thái Combo.');
      }
    });
  };

  if (rows.length === 0) {
    return (
      <p className="px-3.5 py-8 text-center text-[13px] text-zinc-500">
        Không có Combo nào khớp bộ lọc.
      </p>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-[12px]">
        <thead className="border-b border-zinc-100 text-zinc-500">
          <tr>
            <th className="px-3.5 py-2 font-medium">Combo</th>
            <th className="px-2 py-2 font-medium">Trạng thái</th>
            <th className="px-2 py-2 font-medium">Quận</th>
            <th className="px-2 py-2 text-right font-medium">Còn / Tổng</th>
            <th className="px-2 py-2 font-medium">Hạn trả phòng</th>
            <th className="px-3.5 py-2 text-right font-medium">Thao tác</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100 tabular-nums">
          {rows.map((row) => (
            <tr key={row.id}>
              <td className="max-w-[260px] px-3.5 py-2">
                <Link
                  href={`/bundles/${row.slug}`}
                  target="_blank"
                  prefetch={false}
                  className="line-clamp-1 font-medium text-zinc-900 hover:underline"
                >
                  {row.title}
                </Link>
                <span className="text-[11px] text-zinc-500">@{row.sellerUsername}</span>
              </td>
              <td className="px-2 py-2">
                <Badge variant={row.status === 'ACTIVE' ? 'default' : 'neutral'}>
                  {row.status}
                </Badge>
              </td>
              <td className="px-2 py-2">{HANOI_DISTRICT_LABELS[row.hanoiDistrict]}</td>
              <td className="px-2 py-2 text-right">
                {row.remainingActiveCount} / {row.totalItemsCount}
              </td>
              <td className="px-2 py-2">
                {formatVnDate(row.moveOutDeadlineIso)}
              </td>
              <td className="px-3.5 py-2 text-right">
                <Button
                  type="button"
                  size="sm"
                  variant={row.status === 'ACTIVE' ? 'amber' : 'outline'}
                  disabled={isPending}
                  onClick={() => toggle(row)}
                >
                  {row.status === 'ACTIVE' ? 'Đóng Combo' : 'Mở lại'}
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
