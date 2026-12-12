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
import { BorderBeam } from '@/components/magic/BorderBeam';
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
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
      {/* Header Banner */}
      <section className="relative overflow-hidden rounded-2xl border border-orange-200/80 bg-gradient-to-br from-amber-50/90 via-white to-emerald-50/70 p-5 sm:p-6">
        <BorderBeam
          size={220}
          duration={12}
          colorFrom="#F97316"
          colorTo="#059669"
        />
        <div className="relative z-10 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="max-w-2xl space-y-1.5">
            <Badge variant="urgency">Vũ khí dọn phòng sinh viên Hà Nội</Badge>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Combo Chuyển Trọ &amp; Ra Trường 1-Click
            </h1>
            <p className="text-xs leading-relaxed text-slate-600 sm:text-sm">
              Gom 3–15 món vào 1 đường link có đồng hồ đếm ngược ngày trả phòng. Pass xong món nào
              bấm 1 chạm tự gạch ngang, chia sẻ thẳng lên nhóm Facebook / Zalo trường.
            </p>
          </div>
          <Button asChild size="lg" variant="urgency" className="shrink-0">
            <Link href="/bundles/new">
              <PackagePlus className="h-4 w-4" />
              Tạo Combo 60 giây
            </Link>
          </Button>
        </div>
      </section>

      {/* Grid các Combo đang mở */}
      {bundles.length === 0 ? (
        <div className="surface-card flex flex-col items-center justify-center gap-3 rounded-2xl p-10 text-center">
          <PackageOpen className="h-10 w-10 text-slate-400" />
          <p className="text-base font-bold text-slate-900">
            Chưa có Combo Chuyển Trọ nào đang mở
          </p>
          <p className="max-w-md text-xs text-slate-600">
            Bạn sắp chuyển trọ hoặc ra trường? Tạo ngay Combo 3–15 món đầu tiên tại cụm trường của
            bạn!
          </p>
          <Button asChild>
            <Link href="/bundles/new">Tạo Combo chuyển trọ ngay</Link>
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
                className="surface-card surface-card-hover flex flex-col justify-between gap-4 rounded-2xl p-5"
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
                    <div className="grid h-24 w-24 shrink-0 grid-cols-2 grid-rows-2 gap-1 overflow-hidden rounded-xl bg-[#EEF2F6] p-1">
                      {slots.map((slot, idx) =>
                        slot?.url ? (
                          <img
                            key={idx}
                            src={getOptimizedImageKitUrl(slot.url, 'thumb')}
                            alt={slot.title}
                            loading="lazy"
                            className="h-full w-full rounded-md object-cover"
                          />
                        ) : (
                          <div
                            key={idx}
                            className="flex items-center justify-center rounded-md bg-white/90 px-1 text-center text-[9px] font-semibold text-slate-500"
                          >
                            {slot ? (
                              <span className="line-clamp-2">{slot.title}</span>
                            ) : (
                              <PackageOpen className="h-3.5 w-3.5 text-slate-300" />
                            )}
                          </div>
                        )
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <h2 className="line-clamp-2 text-base font-bold leading-snug text-slate-900">
                        {b.title}
                      </h2>
                      <p className="text-xs font-bold text-[#059669] tabular-nums">
                        Tổng tham khảo món còn lại:{' '}
                        {formatReferencePriceVnd(b.remainingReferencePriceVnd)}
                      </p>
                      <p className="flex items-center gap-1 truncate text-xs text-slate-500">
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-[#059669]" />
                        <span className="truncate">
                          {b.landmarkShortName} • {HANOI_DISTRICT_LABELS[b.hanoiDistrict]}
                        </span>
                      </p>
                    </div>
                  </div>

                  {b.bundleDiscountNote ? (
                    <p className="rounded-xl bg-[#ECFDF5] px-3 py-2 text-xs font-semibold text-[#065F46]">
                      🎁 {b.bundleDiscountNote}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-2 border-t border-slate-100 pt-3">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-[#059669]"
                      style={{ width: `${Math.max(pct, 10)}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                      @{b.sellerUsername}
                      {b.sellerIsEduVerified ? (
                        <BadgeCheck className="h-3.5 w-3.5 text-[#4F46E5]" />
                      ) : null}
                    </span>
                    <span className="inline-flex items-center gap-1 font-bold text-[#059669]">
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
