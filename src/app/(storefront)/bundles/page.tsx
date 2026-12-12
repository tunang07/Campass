import Link from 'next/link';
import {
  ArrowRight,
  BadgeCheck,
  MapPin,
  PackageOpen,
  PackagePlus,
} from 'lucide-react';
import { listActiveBundles } from '@/actions/bundle.actions';
import { MoveOutCountdown } from '@/components/bundles/MoveOutCountdown';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import { HANOI_DISTRICT_LABELS } from '@/lib/constants/hanoi';
import { getOptimizedImageKitUrl } from '@/lib/imagekit-url';
import { formatReferencePriceVnd } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export default async function BundlesIndexPage(): Promise<React.JSX.Element> {
  await ensureDatabaseReady();
  const bundles = await listActiveBundles(db);

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-3.5 py-5 sm:px-6">
      <section className="flex flex-col justify-between gap-4 rounded-xl border border-zinc-200 bg-white p-5 sm:flex-row sm:items-center sm:p-6">
        <div className="max-w-2xl space-y-1.5">
          <Badge variant="neutral">Thanh lý dọn trọ</Badge>
          <h1 className="text-xl font-bold tracking-tight text-zinc-900 sm:text-2xl">
            Combo dọn phòng &amp; ra trường
          </h1>
          <p className="text-xs leading-relaxed text-zinc-600 sm:text-sm">
            Gom nhiều món đồ phòng trọ vào một đường link có hạn trả phòng. Món nào pass xong
            được gạch ngang tự động, tiện chia sẻ lên nhóm lớp hoặc Zalo.
          </p>
        </div>
        <Button asChild size="lg" className="shrink-0">
          <Link href="/bundles/new">
            <PackagePlus className="h-4 w-4" />
            Tạo combo dọn phòng
          </Link>
        </Button>
      </section>

      {bundles.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-zinc-200 bg-white p-10 text-center">
          <PackageOpen className="h-9 w-9 text-zinc-400" />
          <p className="text-sm font-semibold text-zinc-900">
            Chưa có combo dọn phòng nào đang mở
          </p>
          <p className="max-w-md text-xs text-zinc-500">
            Bạn sắp chuyển phòng trọ hoặc tốt nghiệp? Tạo ngay danh sách thanh lý nhiều món trong 1 đường link.
          </p>
          <Button asChild size="sm">
            <Link href="/bundles/new">Tạo combo ngay</Link>
          </Button>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {bundles.map((b) => {
            const passed = Math.max(0, b.totalItemsCount - b.remainingActiveCount);
            const pct =
              b.totalItemsCount > 0
                ? Math.round((passed / b.totalItemsCount) * 100)
                : 0;
            const slots = Array.from({ length: 4 }).map(
              (_, i) => b.previewImages[i] ?? null
            );

            return (
              <Link
                key={b.id}
                href={`/bundles/${b.slug}`}
                className="surface-card surface-card-hover flex flex-col justify-between gap-4 rounded-xl p-5"
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <MoveOutCountdown
                      deadlineIso={b.moveOutDeadline.toISOString()}
                      variant="compact"
                    />
                    <Badge variant="default" className="tabular-nums">
                      Còn {b.remainingActiveCount}/{b.totalItemsCount} món
                    </Badge>
                  </div>

                  <div className="flex gap-3.5">
                    <div className="grid h-24 w-24 shrink-0 grid-cols-2 grid-rows-2 gap-1 overflow-hidden rounded-lg bg-[#F4F4F5] p-1">
                      {slots.map((slot, idx) =>
                        slot?.url ? (
                          <img
                            key={idx}
                            src={getOptimizedImageKitUrl(slot.url, 'thumb')}
                            alt={slot.title}
                            loading="lazy"
                            className="h-full w-full rounded-sm object-cover"
                          />
                        ) : (
                          <div
                            key={idx}
                            className="flex items-center justify-center rounded-sm bg-white px-1 text-center text-[9px] font-medium text-zinc-400"
                          >
                            <PackageOpen className="h-3.5 w-3.5 text-zinc-300" />
                          </div>
                        )
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <h2 className="line-clamp-2 text-sm font-semibold leading-snug text-zinc-900 sm:text-base">
                        {b.title}
                      </h2>
                      <p className="text-xs font-semibold text-[#047857] tabular-nums">
                        Tổng tham khảo món còn lại:{' '}
                        {formatReferencePriceVnd(b.remainingReferencePriceVnd)}
                      </p>
                      <p className="flex items-center gap-1 truncate text-xs text-zinc-500">
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                        <span className="truncate">
                          {b.landmarkShortName} • {HANOI_DISTRICT_LABELS[b.hanoiDistrict]}
                        </span>
                      </p>
                    </div>
                  </div>

                  {b.bundleDiscountNote ? (
                    <p className="rounded-lg bg-[#ECFDF5] px-3 py-2 text-xs font-medium text-[#065F46]">
                      {b.bundleDiscountNote}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-2 border-t border-zinc-100 pt-3">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-100">
                    <div
                      className="h-full rounded-full bg-[#047857]"
                      style={{ width: `${Math.max(pct, 10)}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1 font-medium text-zinc-700">
                      @{b.sellerUsername}
                      {b.sellerIsEduVerified ? (
                        <BadgeCheck className="h-3.5 w-3.5 text-[#047857]" />
                      ) : null}
                    </span>
                    <span className="inline-flex items-center gap-1 font-medium text-[#047857]">
                      Xem danh sách món
                      <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
