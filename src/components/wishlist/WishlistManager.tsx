'use client';

import React, { useState, useTransition } from 'react';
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
import { formatReferencePriceVnd } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { SemesterTextbookHunter } from '@/components/wishlist/SemesterTextbookHunter';
import { cn } from '@/lib/utils';

export interface WishlistItemDto {
  id: string;
  keyword: string;
  courseCode: string | null;
  district: HanoiDistrict | null;
  maxPriceVnd: number | null;
  lastNotifiedAt: string | null;
}

export function WishlistManager({
  items,
}: {
  items: WishlistItemDto[];
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [keyword, setKeyword] = useState('');
  const [courseCode, setCourseCode] = useState('');
  const [district, setDistrict] = useState<'' | HanoiDistrict>('');
  const [maxPrice, setMaxPrice] = useState('');
  const [tab, setTab] = useState<'hunt' | 'alerts'>('hunt');

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await createWishlistAlertAction({
        keyword,
        courseCode,
        district,
        maxPriceVnd: maxPrice ? Number(maxPrice) : null,
      });

      if (!res.ok) {
        toast.error(res.message);
        return;
      }

      setKeyword('');
      setCourseCode('');
      setMaxPrice('');
      toast.success(
        'Đã bật theo dõi Wishlist! Hệ thống sẽ báo email ngay khi có người đăng đúng sách/đồ.'
      );
      router.refresh();
    });
  };

  const handleDelete = (id: string) => {
    startTransition(async () => {
      const res = await deleteWishlistAlertAction(id);
      if (res.ok) {
        toast.success('Đã xóa Wishlist');
        router.refresh();
      }
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold text-zinc-900">Săn giáo trình theo kỳ học</h1>
          <p className="text-xs text-zinc-500">
            Tìm đồ đang có sẵn hoặc bật báo tin tự động khi có người đăng mới.
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link href="/dashboard/saved">Tin đã lưu</Link>
        </Button>
      </div>

      <div
        role="tablist"
        aria-label="Săn giáo trình"
        className="inline-flex rounded-lg border border-zinc-200 bg-white p-1 text-[13px] font-medium"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'hunt'}
          onClick={() => setTab('hunt')}
          className={cn(
            'rounded-md px-3 py-1.5 transition-colors',
            tab === 'hunt' ? 'bg-[#ECFDF5] text-[#047857]' : 'text-zinc-600 hover:text-zinc-900'
          )}
        >
          Giỏ săn theo kỳ
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'alerts'}
          onClick={() => setTab('alerts')}
          className={cn(
            'rounded-md px-3 py-1.5 transition-colors',
            tab === 'alerts' ? 'bg-[#ECFDF5] text-[#047857]' : 'text-zinc-600 hover:text-zinc-900'
          )}
        >
          Báo tin tự động ({items.length})
        </button>
      </div>

      {tab === 'hunt' ? <SemesterTextbookHunter /> : null}

      {tab === 'alerts' ? (
      <>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base font-semibold">
            <BookMarked className="h-5 w-5 text-[#047857]" />
            Báo tin săn giáo trình và đồ trọ tự động
          </CardTitle>
          <CardDescription>
            Nhận email thông báo tự động ngay khi có sinh viên tại Hà Nội đăng đúng mã học phần
            hoặc món đồ bạn đang cần tìm.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreate} className="grid gap-3 sm:grid-cols-12">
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
                onChange={(e) => setDistrict(e.target.value as '' | HanoiDistrict)}
                className="flex min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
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
                    {w.district ? HANOI_DISTRICT_LABELS[w.district] : 'Toàn Hà Nội'}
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
                    {new Date(w.lastNotifiedAt).toLocaleString('vi-VN')}
                  </p>
                ) : null}
              </div>

              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={isPending}
                onClick={() => handleDelete(w.id)}
                className="text-rose-700"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>
      </>
      ) : null}
    </div>
  );
}
