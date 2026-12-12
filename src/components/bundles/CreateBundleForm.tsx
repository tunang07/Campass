'use client';

import React, { useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Check, PackagePlus, PlusCircle } from 'lucide-react';
import { createRoomClearingBundleAction } from '@/actions/bundle.actions';
import {
  HANOI_DISTRICTS,
  HANOI_DISTRICT_LABELS,
  type HanoiDistrict,
} from '@/lib/constants/hanoi';
import { cn, formatReferencePriceVnd } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Label, Textarea } from '@/components/ui/input';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

export function CreateBundleForm({
  myActiveListings,
  landmarks,
  defaultDistrict,
  defaultLandmarkId,
  defaultOpen = false,
}: {
  myActiveListings: Array<{ id: string; title: string; priceVnd: number }>;
  landmarks: Array<{ id: number; name: string; district: HanoiDistrict }>;
  defaultDistrict: HanoiDistrict;
  defaultLandmarkId: number;
  defaultOpen?: boolean;
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [open, setOpen] = useState(defaultOpen);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [hanoiDistrict, setHanoiDistrict] = useState<HanoiDistrict>(defaultDistrict);
  const [landmarkId, setLandmarkId] = useState<number>(defaultLandmarkId);
  const [discountNote, setDiscountNote] = useState(
    'Lấy từ 3 món trở lên giảm thêm 50.000đ, hỗ trợ mang ra cổng trọ!'
  );

  const nextWeek = useMemo(() => new Date(Date.now() + 7 * 24 * 3600 * 1000), []);
  const [deadlineLocal, setDeadlineLocal] = useState(
    nextWeek.toISOString().slice(0, 16)
  );
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    myActiveListings.slice(0, Math.min(myActiveListings.length, 5)).map((i) => i.id)
  );

  const districtLandmarks = useMemo(
    () => landmarks.filter((l) => l.district === hanoiDistrict),
    [landmarks, hanoiDistrict]
  );

  const toggleItem = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  if (!open) {
    return (
      <Button type="button" variant="urgency" onClick={() => setOpen(true)}>
        <PackagePlus className="h-4 w-4" />
        Tạo Combo Chuyển Trọ 1-Click (3–15 món)
      </Button>
    );
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await createRoomClearingBundleAction({
        title,
        description,
        hanoiDistrict,
        landmarkId,
        moveOutDeadlineIso: new Date(deadlineLocal).toISOString(),
        bundleDiscountNote: discountNote,
        listingIds: selectedIds,
      });

      if (!res.ok) {
        toast.error(res.message);
        return;
      }

      toast.success('Đã tạo link Combo Chuyển Trọ thành công!');
      router.push(`/bundles/${res.data.slug}`);
      router.refresh();
    });
  };

  return (
    <Card className="overflow-hidden border-orange-200/80">
      <div
        aria-hidden="true"
        className="h-1.5 w-full bg-gradient-to-r from-[#F97316] to-[#059669]"
      />
      <CardHeader>
        <Badge variant="urgency" className="w-fit">
          Hoàn tất trong 60 giây • 0đ trung gian
        </Badge>
        <CardTitle className="mt-1">Tạo Combo Chuyển Trọ / Ra Trường 1-Click</CardTitle>
        <CardDescription>
          Gom từ 3 đến 15 món đồ đang mở của bạn vào 1 link duy nhất có đồng hồ đếm ngược ngày trả
          phòng để dán lên nhóm Facebook / Zalo trường.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {myActiveListings.length < 3 ? (
          <div className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-950">
            <p className="text-sm font-bold">
              Bạn hiện có {myActiveListings.length}/3 món đang mở để gom vào Combo.
            </p>
            <p className="leading-relaxed">
              Hãy đăng thêm ít nhất {3 - myActiveListings.length} món đồ nữa (mỗi món chỉ mất chưa
              đến 45 giây), sau đó quay lại chọn 1 chạm để tạo trang Combo dọn phòng!
            </p>
            <Button asChild size="sm">
              <Link href="/sell">
                <PlusCircle className="h-4 w-4" />
                Đăng thêm món đồ ngay (&lt; 45s)
              </Link>
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="space-y-1.5">
              <Label htmlFor="bd-title">Tiêu đề Combo Chuyển Trọ</Label>
              <Input
                id="bd-title"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="VD: Dọn phòng KTX B7 Bách Khoa trước khi về quê — Pass nhanh 6 món"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="bd-dist">Quận / Cụm trường</Label>
                <select
                  id="bd-dist"
                  value={hanoiDistrict}
                  onChange={(e) => {
                    const nextDist = e.target.value as HanoiDistrict;
                    setHanoiDistrict(nextDist);
                    const first = landmarks.find((l) => l.district === nextDist);
                    if (first) setLandmarkId(first.id);
                  }}
                  className="flex min-h-11 w-full rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-sm"
                >
                  {HANOI_DISTRICTS.map((d) => (
                    <option key={d} value={d}>
                      {HANOI_DISTRICT_LABELS[d]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="bd-lm">Điểm hẹn gần trọ</Label>
                <select
                  id="bd-lm"
                  value={landmarkId}
                  onChange={(e) => setLandmarkId(Number(e.target.value))}
                  className="flex min-h-11 w-full rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-sm"
                >
                  {(districtLandmarks.length > 0 ? districtLandmarks : landmarks).map(
                    (lm) => (
                      <option key={lm.id} value={lm.id}>
                        {lm.name}
                      </option>
                    )
                  )}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="bd-deadline">Hạn chót trả phòng</Label>
                <Input
                  id="bd-deadline"
                  type="datetime-local"
                  required
                  value={deadlineLocal}
                  onChange={(e) => setDeadlineLocal(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="bd-discount">Ưu đãi khi lấy nhiều món (Tùy chọn)</Label>
              <Input
                id="bd-discount"
                maxLength={140}
                value={discountNote}
                onChange={(e) => setDiscountNote(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label>
                Chọn 3–15 món đưa vào Combo (Đã chọn:{' '}
                <span className="text-[#059669] tabular-nums">{selectedIds.length}</span>)
              </Label>
              <div className="grid gap-2 sm:grid-cols-2">
                {myActiveListings.map((item) => {
                  const checked = selectedIds.includes(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => toggleItem(item.id)}
                      className={cn(
                        'flex min-h-12 items-center gap-2.5 rounded-xl border p-3 text-left text-xs transition-all cursor-pointer',
                        checked
                          ? 'border-[#059669] bg-[#ECFDF5]/80'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      )}
                    >
                      <span
                        className={cn(
                          'flex h-5 w-5 shrink-0 items-center justify-center rounded-md border',
                          checked
                            ? 'border-[#059669] bg-[#059669] text-white'
                            : 'border-slate-300 bg-white'
                        )}
                      >
                        {checked ? <Check className="h-3.5 w-3.5" /> : null}
                      </span>
                      <span className="line-clamp-1 flex-1 font-semibold text-slate-900">
                        {item.title}
                      </span>
                      <span className="shrink-0 font-bold text-[#047857] tabular-nums">
                        {formatReferencePriceVnd(item.priceVnd)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="bd-desc">Lời nhắn cho các bạn qua xem đồ</Label>
              <Textarea
                id="bd-desc"
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ghi rõ khung giờ có mặt ở trọ/KTX, lưu ý mang túi đựng hoặc hỗ trợ bê ra cổng trường..."
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                type="submit"
                size="lg"
                disabled={isPending || selectedIds.length < 3}
              >
                <PackagePlus className="h-4 w-4" />
                Xuất bản link Combo Chuyển Trọ
              </Button>
              {!defaultOpen ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setOpen(false)}
                >
                  Đóng
                </Button>
              ) : null}
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
