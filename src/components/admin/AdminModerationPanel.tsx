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
  Play,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  adminModerateListingAction,
  adminRunMaintenanceAndRemindersAction,
} from '@/actions/admin.actions';
import type { ListingImageItem } from '@/db/schema';
import { HANOI_DISTRICT_LABELS, type HanoiDistrict } from '@/lib/constants/hanoi';
import { getOptimizedImageKitUrl } from '@/lib/imagekit-url';
import { cn, formatReferencePriceVnd } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

export interface AdminFlaggedItem {
  id: string;
  slug: string;
  title: string;
  description: string;
  images: ListingImageItem[];
  status: string;
  priceVnd: number;
  hanoiDistrict: HanoiDistrict;
  sellerUsername: string;
}

export interface AdminOpenReport {
  id: string;
  listingId: string;
  reason: string;
  detail: string;
  listingTitle: string;
  listingStatus: string;
  reporterUsername: string;
}

interface UnifiedQueueEntry {
  key: string;
  listingId: string;
  slug?: string;
  title: string;
  description?: string;
  images?: ListingImageItem[];
  status: string;
  priceVnd?: number;
  hanoiDistrict?: HanoiDistrict;
  sellerUsername?: string;
  source: 'FLAGGED_LISTING' | 'COMMUNITY_REPORT';
  reportReason?: string;
  reportDetail?: string;
  reporterUsername?: string;
}

export function AdminModerationPanel({
  flaggedListings,
  openReports,
}: {
  flaggedListings: AdminFlaggedItem[];
  openReports: AdminOpenReport[];
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const queue = useMemo<UnifiedQueueEntry[]>(() => {
    const byListing = new Map<string, UnifiedQueueEntry>();

    for (const item of flaggedListings) {
      byListing.set(item.id, {
        key: `flag-${item.id}`,
        listingId: item.id,
        slug: item.slug,
        title: item.title,
        description: item.description,
        images: item.images,
        status: item.status,
        priceVnd: item.priceVnd,
        hanoiDistrict: item.hanoiDistrict,
        sellerUsername: item.sellerUsername,
        source: 'FLAGGED_LISTING',
      });
    }

    for (const rep of openReports) {
      const existing = byListing.get(rep.listingId);
      if (existing) {
        existing.reportReason = rep.reason;
        existing.reportDetail = rep.detail;
        existing.reporterUsername = rep.reporterUsername;
      } else {
        byListing.set(rep.listingId, {
          key: `rep-${rep.id}`,
          listingId: rep.listingId,
          title: rep.listingTitle,
          status: rep.listingStatus,
          source: 'COMMUNITY_REPORT',
          reportReason: rep.reason,
          reportDetail: rep.detail,
          reporterUsername: rep.reporterUsername,
        });
      }
    }

    return Array.from(byListing.values());
  }, [flaggedListings, openReports]);

  const [selectedIndex, setSelectedIndex] = useState(0);
  const clampedIndex = Math.min(selectedIndex, Math.max(0, queue.length - 1));
  const activeEntry = queue[clampedIndex] ?? null;

  const handleModerate = useCallback(
    (listingId: string, decision: 'APPROVE_RESTORE' | 'REMOVE_VIOLATION') => {
      startTransition(async () => {
        const res = await adminModerateListingAction({ listingId, decision });
        if (!res.ok) {
          toast.error(res.message);
          return;
        }
        toast.success(
          decision === 'APPROVE_RESTORE'
            ? '[A] Đã duyệt giữ bài & khôi phục hiển thị (ACTIVE)'
            : '[R] Đã gỡ bài vi phạm & xóa sạch ảnh gốc trên ImageKit'
        );
        router.refresh();
      });
    },
    [router]
  );

  const handleWarnSeller = useCallback(
    (entry: UnifiedQueueEntry) => {
      toast.warning(
        `[B] Đã ghi nhận cảnh cáo nhắc nhở cho @${entry.sellerUsername ?? 'nguoi_dang'} về tin "${entry.title.slice(0, 36)}".`
      );
    },
    []
  );

  // Phím tắt Linear-style: [A] Duyệt giữ bài | [R] Gỡ bài & Xóa ảnh | [B] Cảnh cáo | Up/Down di chuyển
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (!activeEntry || isPending) return;

      const key = e.key.toLowerCase();
      if (key === 'a') {
        e.preventDefault();
        handleModerate(activeEntry.listingId, 'APPROVE_RESTORE');
      } else if (key === 'r') {
        e.preventDefault();
        handleModerate(activeEntry.listingId, 'REMOVE_VIOLATION');
      } else if (key === 'b') {
        e.preventDefault();
        handleWarnSeller(activeEntry);
      } else if (e.key === 'ArrowDown' || key === 'j') {
        e.preventDefault();
        setSelectedIndex((prev) => Math.min(queue.length - 1, prev + 1));
      } else if (e.key === 'ArrowUp' || key === 'k') {
        e.preventDefault();
        setSelectedIndex((prev) => Math.max(0, prev - 1));
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeEntry, isPending, handleModerate, handleWarnSeller, queue.length]);

  const handleRunMaintenance = () => {
    startTransition(async () => {
      const res = await adminRunMaintenanceAndRemindersAction();
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(
        `Đã chạy bảo trì: Hủy ${res.data.expiredPendingCount} hẹn quá 24h, ẩn ${res.data.expiredUnconfirmedCount} hẹn quá 48h, gửi ${res.data.emailsDispatched} email nhắc hẹn.`
      );
      router.refresh();
    });
  };

  return (
    <div className="space-y-5">
      {/* Thanh tác vụ Cron + Phím tắt */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
          <span className="font-bold text-slate-900">Phím tắt duyệt nhanh:</span>
          <kbd className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#059669]">
            A
          </kbd>
          <span>Duyệt giữ</span>
          <kbd className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#DC2626]">
            R
          </kbd>
          <span>Gỡ &amp; Xóa ảnh</span>
          <kbd className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] font-bold text-amber-700">
            B
          </kbd>
          <span>Cảnh cáo</span>
        </div>

        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={isPending}
          onClick={handleRunMaintenance}
        >
          <Play className="h-3.5 w-3.5 text-[#059669]" />
          Chạy Cron &amp; Nhắc hẹn ngay
        </Button>
      </div>

      {/* Bảng duyệt bài 2 khung chuẩn Linear */}
      {queue.length === 0 ? (
        <div className="surface-card flex flex-col items-center justify-center gap-2 rounded-2xl p-10 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#ECFDF5] text-[#059669]">
            <ShieldCheck className="h-6 w-6" />
          </span>
          <p className="text-sm font-bold text-slate-900">
            Hàng đợi kiểm duyệt trống sạch (Inbox Zero)
          </p>
          <p className="text-xs text-slate-500">
            Không có bài viết nào bị gắn cờ FLAG_FOR_REVIEW, tự ẩn hoặc báo cáo cộng đồng đang mở.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-12">
          {/* Khung trái: Danh sách hàng đợi */}
          <div className="surface-card overflow-hidden rounded-2xl lg:col-span-5">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Hàng đợi xử lý ({queue.length})
              </h2>
              <span className="text-[11px] text-slate-400">↑ / ↓ chọn mục</span>
            </div>
            <div className="max-h-[540px] divide-y divide-slate-100 overflow-y-auto">
              {queue.map((entry, idx) => {
                const selected = idx === clampedIndex;
                return (
                  <button
                    key={entry.key}
                    type="button"
                    onClick={() => setSelectedIndex(idx)}
                    className={cn(
                      'flex w-full flex-col gap-1.5 px-4 py-3 text-left transition-colors cursor-pointer',
                      selected
                        ? 'bg-[#ECFDF5]/70'
                        : 'bg-white hover:bg-slate-50'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          variant={
                            entry.status === 'HIDDEN_REPORTED'
                              ? 'danger'
                              : 'warning'
                          }
                        >
                          {entry.status}
                        </Badge>
                        {entry.reportReason ? (
                          <Badge variant="danger">{entry.reportReason}</Badge>
                        ) : null}
                      </div>
                      {entry.priceVnd !== undefined ? (
                        <span className="text-xs font-bold text-slate-700 tabular-nums">
                          {formatReferencePriceVnd(entry.priceVnd)}
                        </span>
                      ) : null}
                    </div>
                    <p className="line-clamp-1 text-sm font-bold text-slate-900">
                      {entry.title}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {entry.sellerUsername ? `@${entry.sellerUsername}` : ''}
                      {entry.hanoiDistrict
                        ? ` • ${HANOI_DISTRICT_LABELS[entry.hanoiDistrict]}`
                        : ''}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Khung phải: Xem trước ảnh, lý do cờ + 3 nút phím tắt */}
          {activeEntry ? (
            <div className="surface-card flex flex-col justify-between gap-5 rounded-2xl p-5 lg:col-span-7">
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="warning">{activeEntry.status}</Badge>
                      {activeEntry.hanoiDistrict ? (
                        <Badge variant="neutral">
                          {HANOI_DISTRICT_LABELS[activeEntry.hanoiDistrict]}
                        </Badge>
                      ) : null}
                    </div>
                    <h3 className="text-base font-bold text-slate-900">
                      {activeEntry.title}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {activeEntry.sellerUsername
                        ? `Người đăng: @${activeEntry.sellerUsername}`
                        : 'Từ báo cáo cộng đồng'}
                      {activeEntry.priceVnd !== undefined
                        ? ` • Giá pass tham khảo: ${formatReferencePriceVnd(activeEntry.priceVnd)}`
                        : ''}
                    </p>
                  </div>
                  {activeEntry.slug ? (
                    <Button asChild variant="ghost" size="sm">
                      <Link href={`/items/${activeEntry.slug}`} target="_blank">
                        Mở tin
                        <ExternalLink className="h-3.5 w-3.5" />
                      </Link>
                    </Button>
                  ) : null}
                </div>

                {/* Lý do báo cáo / Cờ tự động */}
                {activeEntry.reportDetail ? (
                  <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50/70 p-3.5 text-xs text-red-950">
                    <Flag className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
                    <div>
                      <p className="font-bold">
                        Lý do cờ: {activeEntry.reportReason} (Báo bởi @
                        {activeEntry.reporterUsername})
                      </p>
                      <p className="mt-0.5 leading-relaxed">
                        {activeEntry.reportDetail}
                      </p>
                    </div>
                  </div>
                ) : null}

                {/* Ảnh đính kèm */}
                {activeEntry.images && activeEntry.images.length > 0 ? (
                  <div className="grid grid-cols-3 gap-2">
                    {activeEntry.images.slice(0, 3).map((img) => (
                      <img
                        key={img.fileId}
                        src={getOptimizedImageKitUrl(img.url, 'card420')}
                        alt={activeEntry.title}
                        className="aspect-[4/3] w-full rounded-xl border border-slate-200 object-cover"
                      />
                    ))}
                  </div>
                ) : null}

                {/* Mô tả bài đăng */}
                {activeEntry.description ? (
                  <div className="rounded-xl bg-[#F6F8FA] p-3.5 text-xs leading-relaxed text-slate-700">
                    <p className="mb-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Nội dung mô tả
                    </p>
                    <p className="whitespace-pre-line">{activeEntry.description}</p>
                  </div>
                ) : null}
              </div>

              {/* 3 Nút hành động Phím tắt */}
              <div className="grid gap-2 border-t border-slate-100 pt-4 sm:grid-cols-3">
                <Button
                  type="button"
                  disabled={isPending}
                  onClick={() =>
                    handleModerate(activeEntry.listingId, 'APPROVE_RESTORE')
                  }
                >
                  <CheckCircle2 className="h-4 w-4" />
                  [A] Duyệt giữ bài
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={isPending}
                  onClick={() =>
                    handleModerate(activeEntry.listingId, 'REMOVE_VIOLATION')
                  }
                >
                  <Trash2 className="h-4 w-4" />
                  [R] Gỡ &amp; Xóa ảnh
                </Button>
                <Button
                  type="button"
                  variant="amber"
                  disabled={isPending}
                  onClick={() => handleWarnSeller(activeEntry)}
                >
                  <AlertTriangle className="h-4 w-4" />
                  [B] Cảnh cáo
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
