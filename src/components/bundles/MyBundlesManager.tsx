'use client';

import React, { useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Download, ExternalLink, Lock, Unlock } from 'lucide-react';
import { toggleMyBundleStatusAction } from '@/actions/bundle.actions';
import type { MyBundleRow } from '@/lib/bundles/my-bundles';
import { HANOI_DISTRICT_LABELS } from '@/lib/constants/hanoi';
import { formatVnDate } from '@/lib/datetime-vn';
import { formatReferencePriceVnd } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export function MyBundlesManager({
  bundles,
}: {
  bundles: MyBundleRow[];
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const handleToggle = (bundle: MyBundleRow) => {
    const nextStatus = bundle.status === 'ACTIVE' ? 'CLOSED' : 'ACTIVE';
    startTransition(async () => {
      const res = await toggleMyBundleStatusAction({
        bundleId: bundle.id,
        nextStatus,
      });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(
        nextStatus === 'CLOSED' ? 'Đã đóng Combo.' : 'Đã mở lại Combo.'
      );
      router.refresh();
    });
  };

  if (bundles.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-zinc-300 bg-white p-8 text-center">
        <p className="text-sm font-semibold text-zinc-900">Bạn chưa có Combo dọn phòng nào</p>
        <p className="mt-1 text-xs text-zinc-500">
          Gom từ 2–15 món đồ trước hạn trả phòng để người mua hẹn xem 1 lượt.
        </p>
        <Button asChild size="sm" className="mt-4">
          <Link href="/bundles/new">+ Tạo Combo mới</Link>
        </Button>
      </div>
    );
  }

  return (
    <ul className="space-y-3">
      {bundles.map((bundle) => (
        <li
          key={bundle.id}
          className="rounded-xl border border-zinc-200 bg-white p-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <h2 className="text-sm font-semibold text-zinc-900">{bundle.title}</h2>
                <Badge variant={bundle.status === 'ACTIVE' ? 'default' : 'neutral'}>
                  {bundle.status === 'ACTIVE' ? 'Đang mở' : 'Đã đóng'}
                </Badge>
              </div>
              <p className="text-xs text-zinc-500">
                {bundle.landmarkShortName} • {HANOI_DISTRICT_LABELS[bundle.hanoiDistrict]} • Hạn
                trả phòng{' '}
                {formatVnDate(bundle.moveOutDeadline)}
              </p>
              <p className="text-xs text-zinc-700 tabular-nums">
                Còn <strong>{bundle.remainingActiveCount}</strong>/{bundle.totalItemsCount} món •
                Giá pass tham khảo còn lại{' '}
                <strong>{formatReferencePriceVnd(bundle.remainingReferencePriceVnd)}</strong>
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm" variant="outline">
                <Link href={`/bundles/${bundle.slug}`}>
                  <ExternalLink className="h-3.5 w-3.5" />
                  Xem
                </Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <a
                  href={`/api/og/bundle/${bundle.slug}?format=square`}
                  download={`combo-${bundle.slug}-1x1.png`}
                >
                  <Download className="h-3.5 w-3.5" />
                  Poster 1:1
                </a>
              </Button>
              <Button asChild size="sm" variant="outline">
                <a
                  href={`/api/og/bundle/${bundle.slug}?format=story`}
                  download={`combo-${bundle.slug}-story.png`}
                >
                  <Download className="h-3.5 w-3.5" />
                  Story 9:16
                </a>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={isPending}
                onClick={() => handleToggle(bundle)}
              >
                {bundle.status === 'ACTIVE' ? (
                  <>
                    <Lock className="h-3.5 w-3.5" />
                    Đóng Combo
                  </>
                ) : (
                  <>
                    <Unlock className="h-3.5 w-3.5" />
                    Mở lại
                  </>
                )}
              </Button>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
