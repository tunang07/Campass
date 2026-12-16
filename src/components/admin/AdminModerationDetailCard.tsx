'use client';

import React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Flag,
  Trash2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { AdminModerationEntry } from '@/lib/dal/admin-types';
import { HANOI_DISTRICT_LABELS } from '@/lib/constants/hanoi';
import { formatVnDateTime } from '@/lib/datetime-vn';
import { getOptimizedImageKitUrl } from '@/lib/imagekit-url';
import {
  formatListingStatusVi,
  formatReferencePriceVnd,
  formatReportReasonVi,
} from '@/lib/utils';

export function AdminModerationDetailCard({
  active,
  canWarnSeller,
  isPending,
  onApprove,
  onOpenRemove,
  onOpenWarn,
}: {
  active: AdminModerationEntry;
  canWarnSeller: boolean;
  isPending: boolean;
  onApprove: () => void;
  onOpenRemove: () => void;
  onOpenWarn: () => void;
}): React.JSX.Element {
  return (
    <div className="space-y-3.5 rounded-lg border border-zinc-200 bg-white p-4 lg:col-span-7">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-zinc-100 pb-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="warning">
              {formatListingStatusVi(active.status)}
            </Badge>
            <Badge variant="neutral">
              {HANOI_DISTRICT_LABELS[active.hanoiDistrict]}
            </Badge>
          </div>
          <h3 className="text-sm font-semibold text-zinc-900">
            {active.title}
          </h3>
          <p className="text-xs text-zinc-500">
            Giá pass tham khảo:{' '}
            {formatReferencePriceVnd(active.priceVnd, active.isGiveaway)} • Đăng{' '}
            {formatVnDateTime(active.createdAtIso)}
          </p>
        </div>
        <Button asChild variant="ghost" size="sm">
          <Link href={`/items/${active.slug}`} target="_blank">
            Mở tin
            <ExternalLink className="h-3.5 w-3.5" />
          </Link>
        </Button>
      </div>

      <div className="rounded-md border border-zinc-200 bg-zinc-50 p-3 text-xs">
        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
          Người bán &amp; lịch sử vi phạm
        </p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="font-medium text-zinc-900">
            @{active.seller.username} ({active.seller.role})
          </span>
          {active.seller.isEduVerified ? (
            <Badge variant="edu">.edu.vn</Badge>
          ) : null}
          {active.seller.isBanned ? (
            <Badge variant="danger">Đã khóa</Badge>
          ) : null}
        </div>
        <dl className="mt-2 grid grid-cols-2 gap-2 tabular-nums sm:grid-cols-4">
          <div>
            <dt className="text-zinc-500">Trust score</dt>
            <dd className="text-sm font-semibold">{active.seller.trustScore}</dd>
          </div>
          <div>
            <dt className="text-zinc-500">Cờ bùng hẹn</dt>
            <dd className="text-sm font-semibold">
              {active.seller.noShowFlags}
            </dd>
          </div>
          <div>
            <dt className="text-zinc-500">Báo cáo đang mở</dt>
            <dd className="text-sm font-semibold">
              {active.seller.openReportsCount}
            </dd>
          </div>
          <div>
            <dt className="text-zinc-500">Tin đã bị gỡ</dt>
            <dd className="text-sm font-semibold">
              {active.seller.removedListingsCount}
            </dd>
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
                  {formatReportReasonVi(report.reason)} • báo bởi @
                  {report.reporterUsername}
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
        <Button type="button" size="sm" disabled={isPending} onClick={onApprove}>
          <CheckCircle2 className="h-4 w-4" />
          [A] Khôi phục
        </Button>
        <Button
          type="button"
          size="sm"
          variant="destructive"
          disabled={isPending}
          onClick={onOpenRemove}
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
          onClick={onOpenWarn}
        >
          <AlertTriangle className="h-4 w-4" />
          [W] Cảnh cáo trừ điểm
        </Button>
      </div>
    </div>
  );
}
