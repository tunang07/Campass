'use client';

import React, { useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { BellPlus, BookMarked, Trash2 } from 'lucide-react';
import {
  createWishlistAlertAction,
  deleteWishlistAlertAction,
} from '@/actions/wishlist.actions';
import {
  HANOI_DISTRICTS,
  HANOI_DISTRICT_LABELS,
  type HanoiDistrict,
} from '@/lib/constants/hanoi';
import { formatVnDateTime } from '@/lib/datetime-vn';
import { formatReferencePriceVnd } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ConfirmActionDialog } from '@/components/shared/ConfirmActionDialog';
import { SemesterTextbookHunter } from '@/components/wishlist/SemesterTextbookHunter';

function createClientIdempotencyKey(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `idem-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export interface WishlistItemDto {
  id: string;
  keyword: string;
  courseCode: string | null;
  district: HanoiDistrict | null;
  maxPriceVnd: number | null;
  lastNotifiedAt: string | null;
}

export interface WishlistInitialPrefill {
  keyword?: string;
  courseCode?: string;
  district?: '' | HanoiDistrict;
  maxPrice?: string;
  tab?: 'hunt' | 'alerts';
}

export function WishlistManager({
  items,
  initialPrefill,
}: {
  items: WishlistItemDto[];
  initialPrefill?: WishlistInitialPrefill;
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const draftIdempotencyKeyRef = useRef<string>(createClientIdempotencyKey());
  const [keyword, setKeyword] = useState(initialPrefill?.keyword ?? '');
  const [courseCode, setCourseCode] = useState(
    initialPrefill?.courseCode ?? ''
  );
  const [district, setDistrict] = useState<'' | HanoiDistrict>(
    initialPrefill?.district ?? ''
  );
  const [maxPrice, setMaxPrice] = useState(initialPrefill?.maxPrice ?? '');
  const [tab, setTab] = useState<'hunt' | 'alerts'>(
    initialPrefill?.tab ?? 'hunt'
  );
  const [deleteTarget, setDeleteTarget] = useState<WishlistItemDto | null>(null);

  const handleTabChange = (next: string) => {
    const resolved: 'hunt' | 'alerts' = next === 'alerts' ? 'alerts' : 'hunt';
    setTab(resolved);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', resolved);
      window.history.replaceState(null, '', url.toString());
    }
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending) {
      return;
    }
    startTransition(async () => {
      try {
        const res = await createWishlistAlertAction({
          keyword,
          courseCode,
          district,
          maxPriceVnd: maxPrice ? Number(maxPrice) : null,
          idempotencyKey: draftIdempotencyKeyRef.current,
        });

        if (!res.ok) {
          if (res.code !== 'CONFLICT') {
            draftIdempotencyKeyRef.current = createClientIdempotencyKey();
          }
          toast.error(res.message);
          return;
        }

        draftIdempotencyKeyRef.current = createClientIdempotencyKey();
        setKeyword('');
        setCourseCode('');
        setMaxPrice('');
        toast.success(
          'Đã bật theo dõi Wishlist! Hệ thống sẽ báo email ngay khi có người đăng đúng sách/đồ.'
        );
        router.refresh();
      } catch {
        toast.error(
          'Mất kết nối tạm thời khi đăng ký theo dõi. Vui lòng thử lại.'
        );
      }
    });
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    const targetId = deleteTarget.id;
    startTransition(async () => {
      try {
        const res = await deleteWishlistAlertAction(targetId);
        if (!res.ok) {
          toast.error(res.message);
          return;
        }
        setDeleteTarget(null);
        toast.success('Đã xóa thông báo theo dõi.');
        router.refresh();
      } catch {
        toast.error('Mất kết nối tạm thời khi xóa theo dõi.');
      }
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-bold text-zinc-900">
          Săn giáo trình
        </h1>
        <Button asChild variant="outline" size="sm">
          <Link href="/dashboard/saved">Tin đã lưu</Link>
        </Button>
      </div>

      <Tabs
        value={tab}
        onValueChange={handleTabChange}
        className="space-y-4"
      >
        <TabsList
          aria-label="Săn giáo trình"
          className="rounded-lg border border-zinc-200 bg-white p-1"
        >
          <TabsTrigger
            value="hunt"
            className="rounded-md px-3 py-1.5 text-[13px] data-[state=active]:bg-[#ECFDF5] data-[state=active]:text-[#047857]"
          >
            Giỏ săn theo kỳ
          </TabsTrigger>
          <TabsTrigger
            value="alerts"
            className="rounded-md px-3 py-1.5 text-[13px] data-[state=active]:bg-[#ECFDF5] data-[state=active]:text-[#047857]"
          >
            Báo tin tự động ({items.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="hunt">
          <SemesterTextbookHunter />
        </TabsContent>

        <TabsContent value="alerts" className="space-y-5">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base font-semibold">
                <BookMarked className="h-5 w-5 text-[#047857]" />
                Tạo thông báo tìm đồ
              </CardTitle>
              <CardDescription>
                Nhận email khi có người đăng đúng môn học hoặc món đồ bạn cần.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={handleCreate}
                className="grid gap-3 sm:grid-cols-12"
              >
                <div className="space-y-1 sm:col-span-5">
                  <Label htmlFor="wl-kw" className="text-xs">
                    Tên giáo trình / món đồ cần tìm
                  </Label>
                  <Input
                    id="wl-kw"
                    required
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                    placeholder="VD: Giải tích 2, Kinh tế lượng, Tủ lạnh mini"
                  />
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor="wl-code" className="text-xs">
                    Mã môn
                  </Label>
                  <Input
                    id="wl-code"
                    value={courseCode}
                    onChange={(e) => setCourseCode(e.target.value.toUpperCase())}
                    placeholder="MI1121"
                  />
                </div>

                <div className="space-y-1 sm:col-span-3">
                  <Label htmlFor="wl-dist" className="text-xs">
                    Quận ưu tiên
                  </Label>
                  <select
                    id="wl-dist"
                    value={district}
                    onChange={(e) =>
                      setDistrict(e.target.value as '' | HanoiDistrict)
                    }
                    className="flex min-h-11 w-full rounded-xl border border-[#E7E5E0] bg-white px-3 py-2 text-base text-[#1C1917] sm:text-sm"
                  >
                    <option value="">Toàn Hà Nội</option>
                    {HANOI_DISTRICTS.map((d) => (
                      <option key={d} value={d}>
                        {HANOI_DISTRICT_LABELS[d]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor="wl-price" className="text-xs">
                    Giá tối đa (đ)
                  </Label>
                  <Input
                    id="wl-price"
                    type="number"
                    min={0}
                    step={5000}
                    value={maxPrice}
                    onChange={(e) => setMaxPrice(e.target.value)}
                    placeholder="150000"
                  />
                </div>

                <div className="sm:col-span-12">
                  <Button type="submit" disabled={isPending}>
                    <BellPlus className="h-4 w-4" />
                    Đăng ký nhận báo tin tự động
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <div className="space-y-2.5">
            <h2 className="text-sm font-semibold text-slate-900 tabular-nums">
              Theo dõi đang bật ({items.length})
            </h2>
            {items.map((w) => (
              <Card key={w.id}>
                <CardContent className="flex items-center justify-between gap-3 p-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-bold text-slate-900">
                        {w.keyword}
                      </span>
                      {w.courseCode ? (
                        <Badge variant="default">#{w.courseCode}</Badge>
                      ) : null}
                      <Badge variant="neutral">
                        {w.district
                          ? HANOI_DISTRICT_LABELS[w.district]
                          : 'Toàn Hà Nội'}
                      </Badge>
                      {typeof w.maxPriceVnd === 'number' ? (
                        <Badge variant="giveaway">
                          &lt;= {formatReferencePriceVnd(w.maxPriceVnd)}
                        </Badge>
                      ) : null}
                    </div>
                    {w.lastNotifiedAt ? (
                      <p className="text-[11px] text-emerald-700">
                        Đã gửi báo tin khớp gần nhất:{' '}
                        {formatVnDateTime(w.lastNotifiedAt)}
                      </p>
                    ) : null}
                  </div>

                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Xóa theo dõi ${w.keyword}`}
                    disabled={isPending}
                    onClick={() => setDeleteTarget(w)}
                    className="min-h-10 min-w-10 text-rose-700"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>
      </Tabs>

      <ConfirmActionDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Xóa thông báo săn đồ này?"
        description={
          deleteTarget
            ? `Bạn sẽ ngừng nhận email thông báo tự động cho từ khóa "${deleteTarget.keyword}".`
            : ''
        }
        confirmLabel="Xóa thông báo"
        cancelLabel="Giữ lại"
        variant="danger"
        pending={isPending}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
