'use client';

import React, { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Drawer as DrawerPrimitive } from 'vaul';
import {
  ArrowRight,
  CheckCircle2,
  HandCoins,
  Loader2,
  MapPin,
  Megaphone,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import {
  closeWantedRequestAction,
  createWantedRequestAction,
  pitchListingToWantedAction,
} from '@/actions/wanted.actions';
import {
  HANOI_UNIVERSITIES,
  getUniversityLabel,
  normalizeCourseCode,
  type HanoiUniversityCode,
} from '@/lib/constants/academics';
import {
  CAMPASS_CATEGORIES,
  getCategoryLabel,
  type ValidCategorySlug,
} from '@/lib/constants/categories';
import {
  HANOI_DISTRICTS,
  HANOI_DISTRICT_LABELS,
  type HanoiDistrict,
} from '@/lib/constants/locations';
import { cn, formatReferencePriceVnd } from '@/lib/utils';
import type {
  BuyerReceivedPitchDto,
  ViewerActiveListingOptionDto,
  WantedRequestCardDto,
} from '@/modules/wanted';
import { MannerTempBadge } from '@/components/shared/MannerTempBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Label, Textarea } from '@/components/ui/input';

function formatShortDateVi(input: Date | string): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(date);
}

export function WantedBoardClient({
  viewerId,
  viewerDefaultDistrict,
  viewerActiveListings,
  receivedPitchesByRequestId,
  items,
  nextCursor,
  filters,
}: {
  viewerId: string | null;
  viewerDefaultDistrict: HanoiDistrict;
  viewerActiveListings: ViewerActiveListingOptionDto[];
  receivedPitchesByRequestId: Record<string, BuyerReceivedPitchDto[]>;
  items: WantedRequestCardDto[];
  nextCursor: string | null;
  filters: {
    district?: HanoiDistrict;
    universityCode?: string;
    categorySlug?: string;
    q?: string;
  };
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  // Create Wanted Drawer state
  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [hanoiDistrict, setHanoiDistrict] =
    useState<HanoiDistrict>(viewerDefaultDistrict);
  const [maxBudgetVnd, setMaxBudgetVnd] = useState('150000');
  const [categorySlug, setCategorySlug] = useState<'' | ValidCategorySlug>('');
  const [universityCode, setUniversityCode] = useState<
    '' | HanoiUniversityCode
  >('');
  const [courseCode, setCourseCode] = useState('');
  const [note, setNote] = useState('');

  // Pitch Drawer state
  const [pitchTarget, setPitchTarget] = useState<WantedRequestCardDto | null>(
    null
  );
  const [selectedListingId, setSelectedListingId] = useState<string>(
    viewerActiveListings[0]?.id ?? ''
  );
  const [pitchMessage, setPitchMessage] = useState('');

  const buildFilterUrl = (
    next: Partial<{
      district: string;
      uni: string;
      category: string;
      cursor: string;
    }>
  ): string => {
    const qs = new URLSearchParams();
    const dist =
      next.district !== undefined ? next.district : (filters.district ?? '');
    const uni =
      next.uni !== undefined ? next.uni : (filters.universityCode ?? '');
    const cat =
      next.category !== undefined ? next.category : (filters.categorySlug ?? '');
    if (dist) qs.set('district', dist);
    if (uni) qs.set('uni', uni);
    if (cat) qs.set('category', cat);
    if (next.cursor) qs.set('cursor', next.cursor);
    return qs.toString() ? `/wanted?${qs.toString()}` : '/wanted';
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await createWantedRequestAction({
        title,
        hanoiDistrict,
        maxBudgetVnd: Math.max(0, Number(maxBudgetVnd || '0')),
        categorySlug: categorySlug || null,
        universityCode: universityCode || null,
        courseCode: normalizeCourseCode(courseCode),
        note: note.trim() || null,
      });

      if (!res.ok) {
        toast.error(res.message);
        return;
      }

      toast.success('Đã đăng tin cần tìm lên bảng tin Hà Nội (hiệu lực 14 ngày)');
      setCreateOpen(false);
      setTitle('');
      setCourseCode('');
      setNote('');
      router.refresh();
    });
  };

  const handlePitchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pitchTarget || !selectedListingId) return;
    startTransition(async () => {
      const res = await pitchListingToWantedAction({
        wantedRequestId: pitchTarget.id,
        listingId: selectedListingId,
        message: pitchMessage.trim() || null,
      });

      if (!res.ok) {
        toast.error(res.message);
        return;
      }

      toast.success('Đã gửi chào món của bạn thành công!');
      setPitchTarget(null);
      setPitchMessage('');
      router.refresh();
    });
  };

  const handleCloseRequest = (
    wantedRequestId: string,
    nextStatus: 'FULFILLED' | 'CLOSED'
  ) => {
    startTransition(async () => {
      const res = await closeWantedRequestAction({
        wantedRequestId,
        nextStatus,
      });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(
        nextStatus === 'FULFILLED'
          ? 'Chúc mừng bạn đã tìm được món đồ cần mua!'
          : 'Đã đóng tin cần tìm.'
      );
      router.refresh();
    });
  };

  return (
    <div className="space-y-5">
      {/* Header + Nút đăng tin cần tìm */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="default" className="gap-1">
              <Megaphone className="h-3 w-3" />
              Bảng tin Cần Mua / Săn Đồ Gấp
            </Badge>
            <Badge variant="neutral">Tối đa 5 tin mở • Chào món 1 chạm</Badge>
          </div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Cần tìm gấp quanh trường Hà Nội
          </h1>
          <p className="text-xs leading-relaxed text-slate-600">
            Đăng món đồ bạn cần mua gấp (giáo trình, đồ trọ, Casio...) hoặc chọn nhanh tin đăng có sẵn của bạn để chào món trong 1 chạm.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {viewerId ? (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              Đăng tin cần tìm
            </Button>
          ) : (
            <Button asChild size="sm">
              <Link href="/login">
                <Plus className="h-4 w-4" />
                Đăng nhập để đăng tin cần tìm
              </Link>
            </Button>
          )}
        </div>
      </div>

      {/* Bộ lọc nhanh Quận / Trường / Danh mục */}
      <div className="surface-card grid gap-2.5 rounded-xl p-3 sm:grid-cols-3">
        <select
          aria-label="Lọc theo khu vực Hà Nội"
          value={filters.district ?? ''}
          onChange={(e) =>
            router.push(buildFilterUrl({ district: e.target.value, cursor: '' }))
          }
          className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 focus:border-[#047857] focus:outline-none"
        >
          <option value="">Tất cả khu vực Hà Nội</option>
          {HANOI_DISTRICTS.map((dist) => (
            <option key={dist} value={dist}>
              {HANOI_DISTRICT_LABELS[dist]}
            </option>
          ))}
        </select>

        <select
          aria-label="Lọc theo trường Đại học"
          value={filters.universityCode ?? ''}
          onChange={(e) =>
            router.push(buildFilterUrl({ uni: e.target.value, cursor: '' }))
          }
          className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 focus:border-[#047857] focus:outline-none"
        >
          <option value="">Tất cả trường Đại học</option>
          {HANOI_UNIVERSITIES.map((u) => (
            <option key={u.code} value={u.code}>
              {u.shortName}
            </option>
          ))}
        </select>

        <select
          aria-label="Lọc theo danh mục"
          value={filters.categorySlug ?? ''}
          onChange={(e) =>
            router.push(buildFilterUrl({ category: e.target.value, cursor: '' }))
          }
          className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 focus:border-[#047857] focus:outline-none"
        >
          <option value="">Tất cả danh mục</option>
          {CAMPASS_CATEGORIES.map((c) => (
            <option key={c.slug} value={c.slug}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      {/* Danh sách tin cần tìm đang OPEN */}
      {items.length === 0 ? (
        <div className="surface-card flex flex-col items-center gap-3 rounded-xl p-10 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
            <Sparkles className="h-6 w-6" />
          </span>
          <div className="max-w-md space-y-1">
            <p className="text-sm font-semibold text-slate-900">
              Chưa có yêu cầu cần tìm nào khớp bộ lọc này
            </p>
            <p className="text-xs text-slate-600">
              Hãy là người đầu tiên đăng món bạn cần tìm để các bạn sinh viên quanh trường chào đồ ngay!
            </p>
          </div>
          {viewerId ? (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              Đăng tin cần tìm đầu tiên
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="grid gap-3.5 md:grid-cols-2">
          {items.map((req) => {
            const isOwner = viewerId === req.buyerId;
            const receivedPitches = isOwner
              ? (receivedPitchesByRequestId[req.id] ?? [])
              : [];

            return (
              <article
                key={req.id}
                className="surface-card flex flex-col justify-between gap-3 rounded-xl p-4"
              >
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="neutral" className="gap-1 text-[11px]">
                        <MapPin className="h-3 w-3 text-[#047857]" />
                        {req.landmarkShortName ??
                          HANOI_DISTRICT_LABELS[req.hanoiDistrict]}
                      </Badge>
                      {req.universityCode ? (
                        <Badge variant="neutral" className="text-[11px]">
                          {getUniversityLabel(req.universityCode)}
                        </Badge>
                      ) : null}
                      {req.courseCode ? (
                        <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                          {req.courseCode}
                        </span>
                      ) : null}
                      {req.categorySlug ? (
                        <span className="text-[11px] text-slate-500">
                          {getCategoryLabel(req.categorySlug)}
                        </span>
                      ) : null}
                    </div>

                    <span className="text-[11px] font-semibold text-[#047857] tabular-nums">
                      Ngân sách ≤{' '}
                      {req.maxBudgetVnd === 0
                        ? 'Xin tặng 0đ'
                        : formatReferencePriceVnd(req.maxBudgetVnd, false)}
                    </span>
                  </div>

                  <div className="space-y-1">
                    <h2 className="text-sm font-bold leading-snug text-slate-900">
                      {req.title}
                    </h2>
                    {req.note ? (
                      <p className="text-xs leading-relaxed text-slate-600">
                        {req.note}
                      </p>
                    ) : null}
                  </div>

                  {/* Các lượt chào món nhận được (chỉ chủ bài thấy) */}
                  {isOwner && receivedPitches.length > 0 ? (
                    <div className="space-y-1.5 rounded-lg border border-emerald-200 bg-[#ECFDF5]/60 p-2.5">
                      <p className="text-[11px] font-semibold text-[#047857]">
                        Đã nhận {receivedPitches.length} lượt chào món:
                      </p>
                      <div className="space-y-1.5">
                        {receivedPitches.map((p) => (
                          <Link
                            key={p.pitchId}
                            href={`/items/${p.listingSlug}`}
                            className="flex items-center justify-between gap-2 rounded-md border border-white bg-white px-2.5 py-1.5 text-xs hover:border-emerald-300"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="truncate font-semibold text-slate-900">
                                {p.listingTitle}
                              </p>
                              <p className="truncate text-[11px] text-slate-500">
                                {p.sellerFullName}
                                {p.message ? ` • "${p.message}"` : ''}
                              </p>
                            </div>
                            <span className="shrink-0 font-bold text-[#047857] tabular-nums">
                              {p.listingIsGiveaway || p.listingPriceVnd === 0
                                ? '0đ'
                                : formatReferencePriceVnd(
                                    p.listingPriceVnd,
                                    false
                                  )}
                            </span>
                          </Link>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                  <div className="flex items-center gap-1.5 text-xs text-slate-600">
                    <Link
                      href={`/u/${req.buyerUsername.toLowerCase()}`}
                      className="font-medium text-slate-800 hover:text-[#047857]"
                    >
                      {req.buyerFullName}
                    </Link>
                    <MannerTempBadge
                      celsius={req.buyerMannerTempCelsius}
                      size="xs"
                    />
                    {req.buyerIsEduVerified ? (
                      <ShieldCheck className="h-3.5 w-3.5 text-[#047857]" />
                    ) : null}
                    <span className="text-[11px] text-slate-400">
                      • {req.pitchCount} lượt chào • hết hạn{' '}
                      {formatShortDateVi(req.expiresAt)}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {isOwner ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isPending}
                          onClick={() => handleCloseRequest(req.id, 'FULFILLED')}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 text-[#047857]" />
                          Đã tìm được
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={isPending}
                          onClick={() => handleCloseRequest(req.id, 'CLOSED')}
                        >
                          <XCircle className="h-3.5 w-3.5 text-slate-500" />
                          Đóng
                        </Button>
                      </>
                    ) : viewerId ? (
                      <Button
                        type="button"
                        size="sm"
                        variant={req.viewerHasPitched ? 'outline' : 'default'}
                        onClick={() => {
                          setPitchTarget(req);
                          if (
                            !selectedListingId &&
                            viewerActiveListings[0]?.id
                          ) {
                            setSelectedListingId(viewerActiveListings[0].id);
                          }
                        }}
                      >
                        <HandCoins className="h-3.5 w-3.5" />
                        {req.viewerHasPitched
                          ? 'Chào thêm món'
                          : 'Chào món của tôi'}
                      </Button>
                    ) : (
                      <Button asChild size="sm" variant="outline">
                        <Link href="/login">
                          <HandCoins className="h-3.5 w-3.5" />
                          Chào món của tôi
                        </Link>
                      </Button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {nextCursor ? (
        <div className="flex justify-center pt-2">
          <Button asChild variant="outline">
            <Link href={buildFilterUrl({ cursor: nextCursor })}>
              Xem thêm yêu cầu cần tìm
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
        </div>
      ) : null}

      {/* Bottom Sheet / Drawer: Đăng tin cần tìm */}
      <DrawerPrimitive.Root open={createOpen} onOpenChange={setCreateOpen}>
        <DrawerPrimitive.Portal>
          <DrawerPrimitive.Overlay className="fixed inset-0 z-50 bg-slate-950/45" />
          <DrawerPrimitive.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[88dvh] max-w-xl flex-col rounded-t-2xl border-t border-slate-200 bg-white outline-none">
            <div
              aria-hidden="true"
              className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-slate-300"
            />
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <DrawerPrimitive.Title className="text-sm font-bold text-slate-900">
                Đăng tin cần tìm gấp (hiệu lực 14 ngày)
              </DrawerPrimitive.Title>
              <DrawerPrimitive.Description className="sr-only">
                Nhập món đồ bạn cần mua, ngân sách tối đa và khu vực Hà Nội
              </DrawerPrimitive.Description>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Đóng"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={handleCreateSubmit}
              className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-4 py-4"
            >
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
                    max={50000000}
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
                    {CAMPASS_CATEGORIES.map((c) => (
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
          </DrawerPrimitive.Content>
        </DrawerPrimitive.Portal>
      </DrawerPrimitive.Root>

      {/* Bottom Sheet / Drawer: Chào món của tôi trong 1 chạm */}
      <DrawerPrimitive.Root
        open={Boolean(pitchTarget)}
        onOpenChange={(open) => {
          if (!open) setPitchTarget(null);
        }}
      >
        <DrawerPrimitive.Portal>
          <DrawerPrimitive.Overlay className="fixed inset-0 z-50 bg-slate-950/45" />
          <DrawerPrimitive.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[85dvh] max-w-lg flex-col rounded-t-2xl border-t border-slate-200 bg-white outline-none">
            <div
              aria-hidden="true"
              className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-slate-300"
            />
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <DrawerPrimitive.Title className="text-sm font-bold text-slate-900">
                Chào món của bạn trong 1 chạm
              </DrawerPrimitive.Title>
              <DrawerPrimitive.Description className="sr-only">
                Chọn 1 tin đăng đang hoạt động của bạn để gửi chào
              </DrawerPrimitive.Description>
              <button
                type="button"
                onClick={() => setPitchTarget(null)}
                aria-label="Đóng"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
              {pitchTarget ? (
                <p className="mb-3 rounded-lg bg-slate-50 p-2.5 text-xs text-slate-700">
                  Đang chào cho yêu cầu:{' '}
                  <strong className="text-slate-900">{pitchTarget.title}</strong>
                </p>
              ) : null}

              {viewerActiveListings.length === 0 ? (
                <div className="space-y-3 py-4 text-center">
                  <p className="text-xs text-slate-600">
                    Bạn chưa có tin đăng nào đang hiển thị (ACTIVE) để chào món.
                  </p>
                  <Button asChild size="sm">
                    <Link href="/sell">
                      <Plus className="h-4 w-4" />
                      Đăng tin ngay
                    </Link>
                  </Button>
                </div>
              ) : (
                <form onSubmit={handlePitchSubmit} className="space-y-3.5">
                  <div className="space-y-2">
                    <Label className="text-xs">
                      Chọn 1 món đang bán của bạn:
                    </Label>
                    <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                      {viewerActiveListings.map((item) => {
                        const selected = selectedListingId === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setSelectedListingId(item.id)}
                            className={cn(
                              'flex w-full items-center justify-between gap-2 rounded-xl border p-2.5 text-left transition-colors cursor-pointer',
                              selected
                                ? 'border-[#047857] bg-[#ECFDF5] ring-1 ring-[#047857]/20'
                                : 'border-slate-200 bg-white hover:bg-slate-50'
                            )}
                          >
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-semibold text-slate-900">
                                {item.title}
                              </p>
                              <p className="truncate text-[11px] text-slate-500">
                                {item.landmarkShortName}
                                {item.courseCode ? ` • ${item.courseCode}` : ''}
                              </p>
                            </div>
                            <span className="shrink-0 text-xs font-bold text-[#047857] tabular-nums">
                              {item.isGiveaway || item.priceVnd === 0
                                ? '0đ'
                                : formatReferencePriceVnd(item.priceVnd, false)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="pitch-msg" className="text-xs">
                      Lời nhắn ngắn (tùy chọn, tối đa 200 ký tự)
                    </Label>
                    <Input
                      id="pitch-msg"
                      maxLength={200}
                      value={pitchMessage}
                      onChange={(e) => setPitchMessage(e.target.value)}
                      placeholder="VD: Mình đang có sẵn ở Bách Khoa, hẹn gặp chiều nay nhé!"
                    />
                  </div>

                  <Button
                    type="submit"
                    className="w-full"
                    disabled={isPending || !selectedListingId}
                  >
                    {isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                    Gửi chào món ngay
                  </Button>
                </form>
              )}
            </div>
          </DrawerPrimitive.Content>
        </DrawerPrimitive.Portal>
      </DrawerPrimitive.Root>
    </div>
  );
}
