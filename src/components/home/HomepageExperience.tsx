'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { motion } from 'motion/react';
import {
  ArrowRight,
  BadgeCheck,
  Check,
  Flame,
  Gift,
  Lock,
  MapPin,
  PackageOpen,
  RotateCcw,
  SearchX,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import {
  getCampusClusterByDistrict,
  getCampusClusterBySlug,
  getCategoryVisual,
  HANOI_CAMPUS_CLUSTERS,
  type CampusClusterSlug,
} from '@/lib/constants/clusters';
import {
  HANOI_DISTRICTS,
  HANOI_DISTRICT_LABELS,
  type HanoiDistrict,
} from '@/lib/constants/hanoi';
import { cn } from '@/lib/utils';
import type { ListingCardDto } from '@/services/search.service';
import { BorderBeam } from '@/components/magic/BorderBeam';
import { BlurFade } from '@/components/magic/BlurFade';
import { NumberTicker } from '@/components/magic/NumberTicker';
import { CategorySquircleIcon } from '@/components/shared/CategoryIcon';
import { ListingCard } from '@/components/listings/ListingCard';
import { FeaturedBundlesCarousel } from '@/components/home/FeaturedBundlesCarousel';
import { useCamPassStore } from '@/components/shared/CamPassInteractiveContext';
import { Button } from '@/components/ui/button';

export interface HomeCategoryDto {
  slug: string;
  name: string;
  iconName: string;
}

type HeroTabKey = 'bundles' | 'giveaway' | 'fresh';

const COMMITMENT_ITEMS = [
  { icon: Check, label: '0đ phí trung gian' },
  { icon: Lock, label: 'Ẩn SĐT tới khi chốt hẹn' },
  { icon: BadgeCheck, label: 'Huy hiệu .edu.vn' },
  { icon: MapPin, label: 'Hẹn tại điểm an toàn' },
  { icon: ShieldCheck, label: 'Bảo vệ học sinh 16–17' },
] as const;

export function HomepageExperience({
  categories,
  listings: initialServerListings,
}: {
  categories: HomeCategoryDto[];
  listings: ListingCardDto[];
}): React.JSX.Element {
  const searchParams = useSearchParams();
  const {
    allListings,
    allBundles,
    filteredListings,
    filter,
    setFilterPatch,
    resetFilters,
    hasActiveFilters,
    mergeServerListings,
    openPostModal,
    openListingDetail,
    openBundleDetail,
  } = useCamPassStore();

  const [heroTab, setHeroTab] = useState<HeroTabKey>('bundles');
  const [visibleCount, setVisibleCount] = useState(12);
  const lastAppliedParamsRef = useRef<string | null>(null);

  // Merge server DB listings cleanly into the unified store
  useEffect(() => {
    if (initialServerListings.length > 0) {
      mergeServerListings(initialServerListings);
    }
  }, [initialServerListings, mergeServerListings]);

  // Sync URL query params into unified filter on mount and when footer/header/bundle links change URL
  const paramsString = searchParams.toString();
  useEffect(() => {
    const previous = lastAppliedParamsRef.current;
    lastAppliedParamsRef.current = paramsString;

    if (!paramsString) {
      if (previous && previous.length > 0) {
        resetFilters();
      }
      return;
    }

    const patch: Partial<typeof filter> = {};
    const clusterP = searchParams.get('cluster') as CampusClusterSlug | null;
    const districtP = searchParams.get('district') as HanoiDistrict | null;
    const catP = searchParams.get('cat');
    const freeP = searchParams.get('free');
    const underP = searchParams.get('under100k');
    const eduP = searchParams.get('edu');
    const condP = searchParams.get('cond');
    const sortP = searchParams.get('sort');
    const qP = searchParams.get('q');

    if (clusterP) {
      patch.cluster = clusterP;
      patch.district = '';
    } else if (districtP && HANOI_DISTRICTS.includes(districtP)) {
      const mappedCluster = getCampusClusterByDistrict(districtP);
      patch.cluster = mappedCluster.slug;
      patch.district = mappedCluster.slug === 'all' ? districtP : '';
    }
    if (catP) patch.category = catP;
    if (freeP === '1') patch.onlyFree = true;
    if (underP === '1') patch.under100k = true;
    if (eduP === '1') patch.onlyEdu = true;
    if (condP === 'LIKE_NEW') patch.onlyLikeNew = true;
    if (sortP === 'price_asc' || sortP === 'price_desc') patch.sort = sortP;
    if (qP) patch.query = qP;

    if (Object.keys(patch).length > 0) {
      setFilterPatch(patch);
    }
  }, [paramsString, searchParams, setFilterPatch, resetFilters]);

  const activeCluster = getCampusClusterBySlug(filter.cluster);
  const effectiveScopeDistrict = filter.district || activeCluster.district;
  const activeScopeLabel = filter.district
    ? HANOI_DISTRICT_LABELS[filter.district]
    : filter.cluster === 'all'
      ? 'Hà Nội'
      : activeCluster.shortLabel;

  // Dynamic Hero datasets synced to Single Source of Truth + active cluster/district
  const heroBundles = useMemo(() => {
    if (!effectiveScopeDistrict) return allBundles;
    const matched = allBundles.filter(
      (b) => b.hanoiDistrict === effectiveScopeDistrict
    );
    return matched.length > 0 ? matched : allBundles;
  }, [allBundles, effectiveScopeDistrict]);

  const giveawaySpotlight = useMemo(
    () =>
      allListings
        .filter((it) => it.isGiveaway || it.priceVnd <= 0)
        .slice(0, 4),
    [allListings]
  );

  const freshSpotlight = useMemo(
    () =>
      [...allListings]
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        )
        .slice(0, 4),
    [allListings]
  );

  const activeInScopeCount = useMemo(() => {
    if (!effectiveScopeDistrict) return allListings.length;
    return allListings.filter((i) => i.hanoiDistrict === effectiveScopeDistrict)
      .length;
  }, [allListings, effectiveScopeDistrict]);

  const giveawayTotalCount = useMemo(
    () => allListings.filter((i) => i.isGiveaway || i.priceVnd <= 0).length,
    [allListings]
  );

  const visibleListings = useMemo(
    () => filteredListings.slice(0, visibleCount),
    [filteredListings, visibleCount]
  );

  const sidebarItems = [
    { slug: 'all', name: 'Tất cả đồ pass', iconName: 'LayoutGrid' },
    { slug: 'giveaway', name: 'Trạm Tặng 0đ', iconName: 'Gift' },
    ...categories
      .filter((c) => c.slug !== 'phuong-tien-dang-ky-18-plus')
      .map((c) => ({
        slug: c.slug,
        name: getCategoryVisual(c.slug, c.name).shortName,
        iconName: c.iconName,
      })),
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-3.5 py-4 sm:px-6 lg:py-5">
      {/* 1. Horizontal Commitment Bar (Dải Cam kết Tiki — chỉ hiện trên /) */}
      <div className="no-scrollbar flex items-center gap-3 overflow-x-auto rounded-2xl border border-slate-200/80 bg-white px-4 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <span className="shrink-0 text-xs font-bold text-[#047857]">Cam kết</span>
        <span aria-hidden="true" className="h-4 w-px shrink-0 bg-slate-200" />
        <div className="flex items-center gap-4 lg:flex-1 lg:justify-between">
          {COMMITMENT_ITEMS.map(({ icon: Icon, label }) => (
            <div
              key={label}
              className="flex shrink-0 items-center gap-1.5 text-[12px] font-medium text-slate-700"
            >
              <Icon className="h-3.5 w-3.5 text-[#059669]" strokeWidth={2.2} />
              <span>{label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* 2. Desktop 2-Column Layout (Left Sticky Sidebar 240px + Main Feed) */}
      <div className="grid items-start gap-5 lg:grid-cols-[240px_minmax(0,1fr)]">
        {/* Desktop Left Sticky Sidebar — Danh mục Squircle */}
        <aside className="sticky top-20 hidden space-y-3 lg:block">
          <div className="surface-card rounded-2xl p-3">
            <p className="px-2 pb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Danh mục đồ sinh viên
            </p>
            <div className="space-y-1">
              {sidebarItems.map((cat) => {
                const isSelected =
                  cat.slug === 'all'
                    ? !filter.category && !filter.onlyFree
                    : cat.slug === 'giveaway'
                      ? filter.onlyFree
                      : filter.category === cat.slug;

                return (
                  <button
                    key={cat.slug}
                    type="button"
                    onClick={() => {
                      if (cat.slug === 'all') {
                        setFilterPatch({ category: '', onlyFree: false });
                      } else if (cat.slug === 'giveaway') {
                        setFilterPatch({ category: '', onlyFree: true });
                      } else {
                        setFilterPatch({ category: cat.slug, onlyFree: false });
                      }
                    }}
                    className={cn(
                      'flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left text-[13px] font-semibold transition-all cursor-pointer',
                      isSelected
                        ? 'bg-[#ECFDF5] text-[#047857] shadow-[inset_0_0_0_1px_rgba(5,150,105,0.22)]'
                        : 'text-slate-700 hover:bg-slate-50'
                    )}
                  >
                    <CategorySquircleIcon
                      slug={cat.slug}
                      iconName={cat.iconName}
                      size="sm"
                    />
                    <span className="line-clamp-1 flex-1">{cat.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Mini Cluster Switcher Card trong Sidebar */}
          <div className="surface-card rounded-2xl p-3">
            <p className="px-2 pb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Cụm trường nổi bật
            </p>
            <div className="space-y-1">
              {HANOI_CAMPUS_CLUSTERS.slice(1, 5).map((cl) => {
                const selected = filter.cluster === cl.slug;
                return (
                  <button
                    key={cl.slug}
                    type="button"
                    onClick={() =>
                      setFilterPatch({ cluster: selected ? 'all' : cl.slug })
                    }
                    className={cn(
                      'flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs font-semibold transition-colors cursor-pointer',
                      selected
                        ? 'bg-[#ECFDF5] text-[#047857]'
                        : 'text-slate-700 hover:bg-slate-50'
                    )}
                  >
                    <span className="truncate">{cl.shortLabel}</span>
                    {cl.isPilot ? (
                      <span className="h-2 w-2 shrink-0 rounded-full bg-[#059669]" />
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        {/* Main Feed Column */}
        <div className="min-w-0 space-y-5">
          {/* A. Khối Đầu trang — Trạm Pass Gấp & Combo Chuyển Trọ */}
          <section className="relative overflow-hidden rounded-2xl border border-orange-200/70 bg-gradient-to-br from-amber-50/90 via-white to-emerald-50/70 p-4 shadow-[0_2px_10px_rgba(15,23,42,0.04)] sm:p-5">
            <BorderBeam
              size={220}
              duration={12}
              colorFrom="#EA580C"
              colorTo="#059669"
            />

            <div className="relative z-10 space-y-4">
              {/* Top Row: 3 Segmented Tabs + Tạo link Combo 60s */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div
                  role="tablist"
                  aria-label="Khám phá nhanh"
                  className="inline-flex items-center gap-1 rounded-full border border-slate-200/80 bg-white/90 p-1 shadow-xs"
                >
                  {(
                    [
                      { key: 'bundles', label: 'Combo Chuyển Trọ', icon: Flame },
                      { key: 'giveaway', label: 'Trạm Tặng 0đ', icon: Gift },
                      { key: 'fresh', label: 'Mới lên kệ', icon: Zap },
                    ] as const
                  ).map(({ key, label, icon: Icon }) => {
                    const active = heroTab === key;
                    return (
                      <button
                        key={key}
                        role="tab"
                        aria-selected={active}
                        type="button"
                        onClick={() => setHeroTab(key)}
                        className={cn(
                          'relative inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer',
                          active ? 'text-white' : 'text-slate-600 hover:text-slate-900'
                        )}
                      >
                        {active ? (
                          <motion.span
                            layoutId="hero-tab-pill"
                            transition={{
                              type: 'spring',
                              stiffness: 450,
                              damping: 32,
                            }}
                            className={cn(
                              'absolute inset-0 rounded-full shadow-xs',
                              key === 'bundles'
                                ? 'bg-gradient-to-r from-[#F97316] to-[#EA580C]'
                                : key === 'giveaway'
                                  ? 'bg-[#B45309]'
                                  : 'bg-[#059669]'
                            )}
                          />
                        ) : null}
                        <Icon className="relative z-10 h-3.5 w-3.5" />
                        <span className="relative z-10">{label}</span>
                      </button>
                    );
                  })}
                </div>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => openPostModal('bundle')}
                  className="rounded-full border-orange-200 bg-white/95 text-[#EA580C] hover:border-orange-300 hover:bg-orange-50"
                >
                  <PackageOpen className="h-4 w-4" />
                  Tạo link Combo dọn phòng 60s →
                </Button>
              </div>

              {/* Headline + Live NumberTicker Social Proof Pill */}
              <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
                <div className="space-y-1">
                  <h1 className="text-xl font-bold leading-[1.2] tracking-tight text-slate-900 sm:text-2xl lg:text-[28px]">
                    <span className="hero-gradient-text">
                      Pass nhanh đồ trọ &amp; giáo trình
                    </span>{' '}
                    quanh trường, gặp mặt 0đ trung gian
                  </h1>
                  <p className="text-xs leading-relaxed text-slate-600 sm:text-[13px]">
                    Gom 3–15 món dọn phòng vào 1 link có đếm ngược — pass xong bấm gạch ngang 1
                    chạm để dán nhóm Facebook/Zalo trường.
                  </p>
                </div>

                <div className="inline-flex w-fit shrink-0 items-center gap-2 rounded-full border border-emerald-200/80 bg-[#ECFDF5] px-3 py-1.5 text-xs font-semibold text-[#047857]">
                  <span className="h-2 w-2 rounded-full bg-[#059669]" />
                  <span>
                    <NumberTicker
                      value={
                        heroTab === 'giveaway'
                          ? giveawayTotalCount
                          : activeInScopeCount
                      }
                      className="font-bold text-[#065F46]"
                    />{' '}
                    {heroTab === 'giveaway'
                      ? 'món tặng 0đ đang mở'
                      : `món đang tìm chủ mới tại ${activeScopeLabel}`}
                  </span>
                </div>
              </div>

              {/* Nội dung thật chuyển đổi theo 3 Tab Hero */}
              {heroTab === 'bundles' ? (
                <FeaturedBundlesCarousel
                  bundles={heroBundles}
                  onOpenBundle={(id) => openBundleDetail(id)}
                  onCreateBundle={() => openPostModal('bundle')}
                />
              ) : heroTab === 'giveaway' ? (
                <div className="space-y-2.5">
                  {giveawaySpotlight.length > 0 ? (
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      {giveawaySpotlight.map((item) => (
                        <ListingCard
                          key={item.id}
                          item={item}
                          onOpenDetail={(it) => openListingDetail(it.id)}
                        />
                      ))}
                    </div>
                  ) : (
                    <p className="rounded-xl bg-white/80 p-4 text-xs text-slate-600">
                      Chưa có món tặng 0đ nào — hãy chia sẻ giáo trình cũ cho khóa dưới!
                    </p>
                  )}
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        setFilterPatch({ onlyFree: true, category: '' })
                      }
                      className="inline-flex items-center gap-1 text-xs font-bold text-[#B45309] hover:underline cursor-pointer"
                    >
                      Lọc toàn bộ Trạm Tặng 0đ ở bảng tin dưới
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {freshSpotlight.map((item) => (
                    <ListingCard
                      key={item.id}
                      item={item}
                      onOpenDetail={(it) => openListingDetail(it.id)}
                    />
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* B. Mobile Horizontal Scroll Squircle Categories (< 1024px) */}
          <section aria-label="Danh mục nhanh" className="lg:hidden">
            <div className="no-scrollbar -mx-3.5 flex gap-2 overflow-x-auto px-3.5 py-1">
              {sidebarItems.map((cat) => {
                const isSelected =
                  cat.slug === 'all'
                    ? !filter.category && !filter.onlyFree
                    : cat.slug === 'giveaway'
                      ? filter.onlyFree
                      : filter.category === cat.slug;

                return (
                  <button
                    key={cat.slug}
                    type="button"
                    onClick={() => {
                      if (cat.slug === 'all') {
                        setFilterPatch({ category: '', onlyFree: false });
                      } else if (cat.slug === 'giveaway') {
                        setFilterPatch({ category: '', onlyFree: true });
                      } else {
                        setFilterPatch({ category: cat.slug, onlyFree: false });
                      }
                    }}
                    className={cn(
                      'flex w-[78px] shrink-0 flex-col items-center gap-1.5 rounded-2xl border p-2 text-center transition-all',
                      isSelected
                        ? 'border-[#059669] bg-[#ECFDF5] shadow-xs'
                        : 'border-slate-200/80 bg-white active:bg-slate-50'
                    )}
                  >
                    <CategorySquircleIcon
                      slug={cat.slug}
                      iconName={cat.iconName}
                      size="md"
                    />
                    <span className="line-clamp-2 text-[11px] font-semibold leading-tight text-slate-800">
                      {cat.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* C. Quick Filter Chips Rail + Sort (Single Source of Truth) */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold tracking-tight text-slate-900 sm:text-xl">
                  {filter.onlyFree
                    ? 'Trạm Tặng Đồ 0đ Cho Khóa Dưới'
                    : filter.category
                      ? getCategoryVisual(filter.category, 'Danh mục').shortName
                      : `Tin pass quanh ${activeScopeLabel}`}{' '}
                  <span className="text-sm font-semibold text-slate-400 tabular-nums">
                    ({filteredListings.length})
                  </span>
                </h2>
                <p className="text-xs text-slate-500">
                  Mọi mức giá là Giá pass tham khảo • Hẹn gặp kiểm tra đồ trực tiếp tại điểm an
                  toàn
                </p>
              </div>

              <select
                aria-label="Sắp xếp tin đăng"
                value={filter.sort}
                onChange={(e) =>
                  setFilterPatch({
                    sort: e.target.value as 'newest' | 'price_asc' | 'price_desc',
                  })
                }
                className="min-h-10 rounded-full border border-slate-200/90 bg-white px-3.5 text-xs font-semibold text-slate-700 focus-visible:border-[#059669] focus-visible:outline-none cursor-pointer"
              >
                <option value="newest">Mới đăng nhất</option>
                <option value="price_asc">Giá tăng dần</option>
                <option value="price_desc">Giá giảm dần</option>
              </select>
            </div>

            {/* Filter Chips đồng bộ Single Source of Truth */}
            <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => setFilterPatch({ under100k: !filter.under100k })}
                className={cn(
                  'inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors cursor-pointer',
                  filter.under100k
                    ? 'border-[#059669] bg-[#ECFDF5] text-[#047857]'
                    : 'border-slate-200/90 bg-white text-slate-700 hover:border-slate-300'
                )}
              >
                <span>Dưới 100k</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setFilterPatch({
                    cluster:
                      filter.cluster === 'bach-kinh-xay'
                        ? 'all'
                        : 'bach-kinh-xay',
                  })
                }
                className={cn(
                  'inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors cursor-pointer',
                  filter.cluster === 'bach-kinh-xay'
                    ? 'border-[#059669] bg-[#ECFDF5] text-[#047857]'
                    : 'border-slate-200/90 bg-white text-slate-700 hover:border-slate-300'
                )}
              >
                <MapPin className="h-3.5 w-3.5 text-[#059669]" />
                <span>Gần Bách – Kinh – Xây</span>
              </button>

              <button
                type="button"
                onClick={() => setFilterPatch({ onlyEdu: !filter.onlyEdu })}
                className={cn(
                  'inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors cursor-pointer',
                  filter.onlyEdu
                    ? 'border-[#4F46E5] bg-[#EEF2FF] text-[#4F46E5]'
                    : 'border-slate-200/90 bg-white text-slate-700 hover:border-slate-300'
                )}
              >
                <BadgeCheck className="h-3.5 w-3.5 text-[#4F46E5]" />
                <span>Có huy hiệu .edu.vn</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setFilterPatch({ onlyLikeNew: !filter.onlyLikeNew })
                }
                className={cn(
                  'inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors cursor-pointer',
                  filter.onlyLikeNew
                    ? 'border-[#059669] bg-[#ECFDF5] text-[#047857]'
                    : 'border-slate-200/90 bg-white text-slate-700 hover:border-slate-300'
                )}
              >
                <Sparkles className="h-3.5 w-3.5 text-[#059669]" />
                <span>Đồ như mới</span>
              </button>

              <button
                type="button"
                onClick={() => setFilterPatch({ onlyFree: !filter.onlyFree })}
                className={cn(
                  'inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors cursor-pointer',
                  filter.onlyFree
                    ? 'border-amber-400 bg-[#FEF3C7] text-[#B45309]'
                    : 'border-slate-200/90 bg-white text-slate-700 hover:border-slate-300'
                )}
              >
                <Gift className="h-3.5 w-3.5 text-[#B45309]" />
                <span>Tặng 0đ</span>
              </button>

              {hasActiveFilters ? (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Đặt lại bộ lọc
                </button>
              ) : null}
            </div>

            {/* D. Main Listing Grid + Actionable Empty State */}
            {visibleListings.length === 0 ? (
              <div className="surface-card flex flex-col items-center justify-center gap-3 rounded-2xl px-6 py-12 text-center">
                <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EEF2F6] text-slate-500">
                  <SearchX className="h-7 w-7" />
                </span>
                <div className="max-w-md space-y-1">
                  <h3 className="text-base font-bold text-slate-900">
                    Chưa có ai pass{' '}
                    {filter.query.trim()
                      ? `"${filter.query.trim()}"`
                      : 'món phù hợp bộ lọc này'}{' '}
                    ở {activeScopeLabel}
                  </h3>
                  <p className="text-xs leading-relaxed text-slate-600">
                    Bạn có thể mở rộng phạm vi ra toàn TP. Hà Nội hoặc đặt lại bộ lọc để xem ngay
                    tất cả các món đang mở.
                  </p>
                </div>
                <div className="flex flex-wrap justify-center gap-2 pt-1">
                  {filter.cluster !== 'all' ? (
                    <Button
                      type="button"
                      onClick={() => setFilterPatch({ cluster: 'all' })}
                    >
                      <MapPin className="h-4 w-4" />
                      Mở rộng tìm toàn Hà Nội
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant={filter.cluster !== 'all' ? 'outline' : 'default'}
                    onClick={resetFilters}
                  >
                    <RotateCcw className="h-4 w-4" />
                    Đặt lại bộ lọc
                  </Button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
                {visibleListings.map((item, idx) => (
                  <BlurFade key={item.id} delay={idx * 0.03}>
                    <ListingCard
                      item={item}
                      onOpenDetail={(it) => openListingDetail(it.id)}
                    />
                  </BlurFade>
                ))}
              </div>
            )}

            {/* E. Xem thêm tin */}
            {filteredListings.length > visibleCount ? (
              <div className="flex justify-center pt-3">
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  onClick={() => setVisibleCount((c) => c + 8)}
                  className="rounded-full px-6"
                >
                  <span>
                    Xem thêm tin tại {activeScopeLabel} (còn{' '}
                    {filteredListings.length - visibleCount} món)
                  </span>
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            ) : null}
          </section>
        </div>
      </div>
    </div>
  );
}
