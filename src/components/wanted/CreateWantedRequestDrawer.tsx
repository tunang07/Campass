'use client';

import React, { useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Loader2, Send, ShieldAlert, X } from 'lucide-react';
import { createWantedRequestAction } from '@/actions/wanted.actions';
import {
  filterCategoriesForAgeTier,
  MINOR_16_17_MAX_PRICE_VND,
  type AgeTier,
} from '@/lib/age-guard';
import {
  HANOI_UNIVERSITIES,
  normalizeCourseCode,
  type HanoiUniversityCode,
} from '@/lib/constants/academics';
import {
  CAMPASS_CATEGORIES,
  type ValidCategorySlug,
} from '@/lib/constants/categories';
import {
  HANOI_DISTRICTS,
  HANOI_DISTRICT_LABELS,
  type HanoiDistrict,
} from '@/lib/constants/locations';
import { Button } from '@/components/ui/button';
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from '@/components/ui/drawer';
import { Input, Label, Textarea } from '@/components/ui/input';

function createClientIdempotencyKey(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `idem-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export function CreateWantedRequestDrawer({
  open,
  onOpenChange,
  viewerAgeTier,
  viewerDefaultDistrict,
  isPending,
  startTransition,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  viewerAgeTier: AgeTier | null;
  viewerDefaultDistrict: HanoiDistrict;
  isPending: boolean;
  startTransition: React.TransitionStartFunction;
  onCreated: () => void;
}): React.JSX.Element {
  const draftIdempotencyKeyRef = useRef<string>(createClientIdempotencyKey());
  const isMinorViewer = viewerAgeTier === 'MINOR_16_17';
  const drawerCategories = useMemo(
    () => filterCategoriesForAgeTier(CAMPASS_CATEGORIES, viewerAgeTier),
    [viewerAgeTier]
  );

  const [title, setTitle] = useState('');
  const [hanoiDistrict, setHanoiDistrict] = useState<HanoiDistrict>(
    viewerDefaultDistrict
  );
  const [maxBudgetVnd, setMaxBudgetVnd] = useState('150000');
  const [categorySlug, setCategorySlug] = useState<'' | ValidCategorySlug>('');
  const [universityCode, setUniversityCode] = useState<
    '' | HanoiUniversityCode
  >('');
  const [courseCode, setCourseCode] = useState('');
  const [note, setNote] = useState('');

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending) return;

    startTransition(async () => {
      const res = await createWantedRequestAction({
        title,
        hanoiDistrict,
        maxBudgetVnd: Math.max(0, Number(maxBudgetVnd || '0')),
        categorySlug: categorySlug || null,
        universityCode: universityCode || null,
        courseCode: normalizeCourseCode(courseCode),
        note: note.trim() || null,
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
      toast.success(
        'Đã đăng tin cần tìm lên bảng tin Hà Nội (hiệu lực 14 ngày)'
      );
      onOpenChange(false);
      setTitle('');
      setCourseCode('');
      setNote('');
      onCreated();
    });
  };

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent
        unstyledBody
        className="mx-auto max-h-[88dvh] max-w-xl rounded-t-2xl border-slate-200"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <DrawerTitle className="text-sm font-bold text-slate-900">
            Đăng tin cần tìm gấp (hiệu lực 14 ngày)
          </DrawerTitle>
          <DrawerDescription className="sr-only">
            Nhập món đồ bạn cần mua, ngân sách tối đa và khu vực Hà Nội
          </DrawerDescription>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label="Đóng"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={handleCreateSubmit}
          className="bottom-safe min-h-0 flex-1 space-y-3.5 overflow-y-auto px-4 py-4"
        >
          {isMinorViewer ? (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <p className="leading-relaxed">
                <strong>Thành viên 16–17 tuổi:</strong> hỗ trợ đăng tìm các danh mục học tập, giáo
                trình &amp; đồ trọ phổ thông với ngân sách tối đa <strong>3.000.000đ</strong>.
              </p>
            </div>
          ) : null}

          <div className="space-y-1">
            <Label htmlFor="wanted-title" className="text-xs">
              Bạn đang cần tìm món gì?
            </Label>
            <Input
              id="wanted-title"
              required
              minLength={5}
              maxLength={100}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="VD: Cần mua gấp giáo trình Giải tích 1 MI1111 hoặc Casio 580"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="wanted-district" className="text-xs">
                Khu vực Hà Nội
              </Label>
              <select
                id="wanted-district"
                value={hanoiDistrict}
                onChange={(e) =>
                  setHanoiDistrict(e.target.value as HanoiDistrict)
                }
                className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900"
              >
                {HANOI_DISTRICTS.map((dist) => (
                  <option key={dist} value={dist}>
                    {HANOI_DISTRICT_LABELS[dist]}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="wanted-budget" className="text-xs">
                Ngân sách tối đa (VNĐ, 0 = xin tặng)
              </Label>
              <Input
                id="wanted-budget"
                type="number"
                required
                min={0}
                max={isMinorViewer ? MINOR_16_17_MAX_PRICE_VND : 50000000}
                step={5000}
                value={maxBudgetVnd}
                onChange={(e) => setMaxBudgetVnd(e.target.value)}
                className="font-semibold tabular-nums"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="wanted-category" className="text-xs">
                Danh mục (tùy chọn)
              </Label>
              <select
                id="wanted-category"
                value={categorySlug}
                onChange={(e) =>
                  setCategorySlug(e.target.value as '' | ValidCategorySlug)
                }
                className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-900"
              >
                <option value="">Không chọn</option>
                {drawerCategories.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="wanted-uni" className="text-xs">
                Trường ĐH (tùy chọn)
              </Label>
              <select
                id="wanted-uni"
                value={universityCode}
                onChange={(e) =>
                  setUniversityCode(
                    e.target.value as '' | HanoiUniversityCode
                  )
                }
                className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-900"
              >
                <option value="">Không chọn</option>
                {HANOI_UNIVERSITIES.map((u) => (
                  <option key={u.code} value={u.code}>
                    {u.shortName}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="wanted-course" className="text-xs">
                Mã môn (tùy chọn)
              </Label>
              <Input
                id="wanted-course"
                maxLength={32}
                value={courseCode}
                onChange={(e) => setCourseCode(e.target.value.toUpperCase())}
                placeholder="MI1111"
                className="h-10 font-mono text-xs uppercase"
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="wanted-note" className="text-xs">
              Ghi chú thêm (tùy chọn, tối đa 280 ký tự)
            </Label>
            <Textarea
              id="wanted-note"
              rows={2}
              maxLength={280}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="VD: Cần lấy trong tuần này ở cổng Parabol Bách Khoa hoặc Ga Metro..."
            />
          </div>

          <Button type="submit" className="w-full" disabled={isPending}>
            {isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            Đăng tin cần tìm
          </Button>
        </form>
      </DrawerContent>
    </Drawer>
  );
}
