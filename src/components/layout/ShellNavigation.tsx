'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { motion } from 'motion/react';
import {
  ArrowRight,
  CalendarCheck,
  Check,
  ChevronDown,
  Compass,
  GraduationCap,
  HelpCircle,
  Home,
  LogIn,
  MapPin,
  MessageSquare,
  PackageOpen,
  PackagePlus,
  Plus,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  User,
} from 'lucide-react';
import {
  getCampusClusterByDistrict,
  getCampusClusterBySlug,
  HANOI_CAMPUS_CLUSTERS,
  type CampusClusterSlug,
} from '@/lib/constants/clusters';
import type { HanoiDistrict } from '@/lib/constants/hanoi';
import { cn, getInitials } from '@/lib/utils';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { CampusCommandSearch } from '@/components/search/CampusCommandSearch';

export interface ShellViewerInfo {
  username: string;
  fullName: string;
  avatarUrl: string | null;
  isEduVerified: boolean;
  role: 'USER' | 'MODERATOR' | 'ADMIN';
  hanoiDistrict: HanoiDistrict;
  conversationsCount: number;
}

export function ShellNavigation({
  viewer,
  clusterCounts,
  activeBundlesCount,
}: {
  viewer: ShellViewerInfo | null;
  clusterCounts: Record<string, number>;
  activeBundlesCount: number;
}): React.JSX.Element {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();

  const [searchOpen, setSearchOpen] = useState(false);
  const [clusterDrawerOpen, setClusterDrawerOpen] = useState(false);
  const [postDrawerOpen, setPostDrawerOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  // Active cluster derived from URL `?cluster=` or `?district=`, defaulting to pilot `bach-kinh-xay` only when explicitly selected, or `all` / user's district
  const urlClusterParam = searchParams.get('cluster');
  const urlDistrictParam = searchParams.get('district') as HanoiDistrict | null;

  const activeCluster = urlClusterParam
    ? getCampusClusterBySlug(urlClusterParam)
    : urlDistrictParam
      ? getCampusClusterByDistrict(urlDistrictParam)
      : getCampusClusterBySlug('bach-kinh-xay');

  const isClusterFiltered = Boolean(
    (urlClusterParam && urlClusterParam !== 'all') || urlDistrictParam
  );

  // Hide top trust micro-bar on scroll (desktop)
  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 36);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const handleSelectCluster = (slug: CampusClusterSlug) => {
    setClusterDrawerOpen(false);
    const params = new URLSearchParams(searchParams.toString());
    if (slug === 'all') {
      params.delete('cluster');
      params.delete('district');
    } else {
      params.set('cluster', slug);
      params.delete('district');
    }
    params.delete('cursor');
    const qs = params.toString();
    router.push(qs ? `/?${qs}` : '/');
  };

  const activeFilterCount = [
    searchParams.get('cat'),
    searchParams.get('free'),
    searchParams.get('under100k'),
    searchParams.get('edu'),
    searchParams.get('q'),
  ].filter(Boolean).length;

  const totalListingsCount = clusterCounts.all ?? 0;

  // Hide heavy chrome on dedicated auth/onboarding pages? Keep lightweight clean header, hide bottom nav on /login & /onboarding & /messages chat room keyboard safety
  const hideBottomNav =
    pathname.startsWith('/login') ||
    pathname.startsWith('/onboarding') ||
    pathname.startsWith('/items/');

  const isHome = pathname === '/';
  const isBundles = pathname.startsWith('/bundles');
  const isMessages = pathname.startsWith('/messages');
  const isDashboard =
    pathname.startsWith('/dashboard') ||
    pathname.startsWith('/appointments') ||
    pathname.startsWith('/u/');

  return (
    <>
      {/* 1. Desktop Top Trust Micro-Bar (h-8, ẩn mượt khi cuộn) */}
      <div
        className={cn(
          'hidden overflow-hidden border-b border-emerald-200/70 bg-[#ECFDF5] text-[#065F46] transition-all duration-200 lg:block',
          scrolled ? 'max-h-0 border-b-0 opacity-0' : 'max-h-9 opacity-100'
        )}
      >
        <div className="mx-auto flex h-8 max-w-7xl items-center justify-between px-6 text-[12px] font-medium">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-3.5 w-3.5 text-[#059669]" />
            <span>
              Bảng tin sinh viên Hà Nội <strong>100% Phi lợi nhuận</strong> • 0đ phí trung gian •
              Tự động ẩn SĐT chống spam
            </span>
          </div>
          <Link
            href="/safety"
            className="inline-flex items-center gap-1 font-semibold text-[#047857] hover:underline"
          >
            Quy tắc an toàn
            <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
      </div>

      {/* 2. Desktop Main Sticky Header (>= 1024px) */}
      <header className="sticky top-0 z-40 hidden border-b border-slate-200/80 bg-white/95 backdrop-blur-md lg:block">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-6">
          {/* Trái: Logo + Campus Cluster Pill */}
          <div className="flex shrink-0 items-center gap-3">
            <Link
              href="/"
              className="flex items-center gap-2.5 text-slate-900 transition-opacity hover:opacity-90"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#059669] text-white shadow-[0_2px_8px_rgba(5,150,105,0.28)]">
                <Compass className="h-5 w-5" strokeWidth={2} />
              </span>
              <div className="leading-tight">
                <span className="text-[17px] font-bold tracking-tight text-slate-900">
                  CamPass
                </span>
                <span className="ml-1.5 rounded-full bg-[#ECFDF5] px-2 py-0.5 text-[10px] font-bold tracking-wide text-[#047857]">
                  HÀ NỘI
                </span>
              </div>
            </Link>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Chọn cụm trường Hà Nội"
                  className="inline-flex h-10 items-center gap-1.5 rounded-full border border-slate-200/90 bg-[#F6F8FA] px-3.5 text-xs font-semibold text-slate-800 transition-colors hover:border-slate-300 hover:bg-slate-100 cursor-pointer"
                >
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-[#059669]" />
                  <span className="max-w-[165px] truncate">
                    {isClusterFiltered
                      ? activeCluster.label
                      : 'Cụm Bách – Kinh – Xây'}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-[310px]">
                <DropdownMenuLabel>Chọn cụm trường tại Hà Nội</DropdownMenuLabel>
                {HANOI_CAMPUS_CLUSTERS.map((cluster) => {
                  const count =
                    cluster.slug === 'all'
                      ? totalListingsCount
                      : clusterCounts[cluster.district ?? ''] ?? 0;
                  const selected = isClusterFiltered
                    ? activeCluster.slug === cluster.slug
                    : cluster.slug === 'all';
                  return (
                    <DropdownMenuItem
                      key={cluster.slug}
                      onSelect={() => handleSelectCluster(cluster.slug)}
                      className={cn(
                        'justify-between py-2.5',
                        selected && 'bg-[#ECFDF5] text-[#047857]'
                      )}
                    >
                      <div className="min-w-0 pr-2">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-semibold text-slate-900">
                            {cluster.label}
                          </span>
                          {cluster.isPilot ? (
                            <span className="rounded-full bg-[#ECFDF5] px-1.5 py-0.5 text-[10px] font-bold text-[#047857]">
                              Sôi nổi
                            </span>
                          ) : null}
                        </div>
                        <p className="truncate text-[11px] text-slate-500">
                          {cluster.schoolsSummary}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600 tabular-nums">
                          {count} tin
                        </span>
                        {selected ? (
                          <Check className="h-4 w-4 text-[#059669]" />
                        ) : null}
                      </div>
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {/* Giữa: Omni-Search Bar (cmdk + ⌘K) */}
          <div className="flex max-w-xl flex-1 items-center">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Mở tìm kiếm thông minh"
              className="group flex h-11 w-full items-center justify-between gap-2 rounded-full border border-slate-200/90 bg-[#F6F8FA] px-4 text-left text-sm text-slate-500 transition-all hover:border-slate-300 hover:bg-white hover:shadow-xs cursor-pointer"
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <Search className="h-4 w-4 shrink-0 text-slate-400 transition-colors group-hover:text-[#059669]" />
                <span className="truncate text-[13px]">
                  Tìm giáo trình, mã môn MI1111, quạt cây, bàn gấp...
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1.5">
                <span className="hidden rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-slate-500 shadow-[0_1px_1px_rgba(15,23,42,0.05)] xl:inline-block">
                  Tặng 0đ
                </span>
                <kbd className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-500">
                  ⌘K
                </kbd>
              </span>
            </button>
          </div>

          {/* Phải: + Pass đồ / Tạo Combo + Tin nhắn + Avatar/Login */}
          <div className="flex shrink-0 items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" className="h-10 rounded-full px-4 text-[13px] font-bold">
                  <Plus className="h-4 w-4" strokeWidth={2.5} />
                  <span>Pass đồ / Tạo Combo</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-[260px]">
                <DropdownMenuLabel>Chọn cách pass nhanh</DropdownMenuLabel>
                <DropdownMenuItem asChild className="py-2.5">
                  <Link href="/sell">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#ECFDF5] text-[#059669]">
                      <Sparkles className="h-4 w-4" />
                    </span>
                    <div>
                      <p className="font-bold text-slate-900">Đăng 1 món (&lt; 45s)</p>
                      <p className="text-[11px] text-slate-500">
                        Giáo trình, quạt, bàn, đồ tặng 0đ
                      </p>
                    </div>
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild className="py-2.5">
                  <Link href="/bundles/new">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-[#EA580C]">
                      <PackagePlus className="h-4 w-4" />
                    </span>
                    <div>
                      <p className="font-bold text-slate-900">Tạo Combo chuyển trọ</p>
                      <p className="text-[11px] text-slate-500">
                        1 link gom 3–15 món dán nhóm Facebook
                      </p>
                    </div>
                  </Link>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <Link
              href="/bundles"
              className={cn(
                'relative inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors',
                isBundles
                  ? 'bg-orange-50 text-[#EA580C]'
                  : 'text-slate-700 hover:bg-slate-100'
              )}
            >
              <PackageOpen className="h-4 w-4 text-[#EA580C]" />
              <span>Combo</span>
              {activeBundlesCount > 0 ? (
                <span className="rounded-full bg-orange-100 px-1.5 py-0.5 text-[10px] font-bold text-[#EA580C] tabular-nums">
                  {activeBundlesCount}
                </span>
              ) : null}
            </Link>

            <Link
              href="/messages"
              aria-label="Tin nhắn cộng đồng"
              className={cn(
                'relative inline-flex h-10 w-10 items-center justify-center rounded-full border border-slate-200/80 bg-white text-slate-700 transition-colors hover:bg-slate-50',
                isMessages && 'border-[#059669]/40 bg-[#ECFDF5] text-[#059669]'
              )}
            >
              <MessageSquare className="h-4 w-4" />
              {viewer && viewer.conversationsCount > 0 ? (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#DC2626] px-1 text-[10px] font-bold text-white tabular-nums">
                  {viewer.conversationsCount > 9 ? '9+' : viewer.conversationsCount}
                </span>
              ) : null}
            </Link>

            {viewer ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="inline-flex h-10 items-center gap-2 rounded-full border border-slate-200/90 bg-white pl-1 pr-3 text-xs font-semibold text-slate-800 transition-colors hover:border-slate-300 hover:bg-slate-50 cursor-pointer"
                  >
                    <Avatar className="h-8 w-8">
                      {viewer.avatarUrl ? (
                        <AvatarImage src={viewer.avatarUrl} alt={viewer.fullName} />
                      ) : null}
                      <AvatarFallback>{getInitials(viewer.fullName)}</AvatarFallback>
                    </Avatar>
                    <span className="max-w-[100px] truncate">{viewer.fullName}</span>
                    {viewer.isEduVerified ? (
                      <GraduationCap
                        className="h-3.5 w-3.5 text-[#4F46E5]"
                        aria-label="Sinh viên đã xác thực .edu.vn"
                      />
                    ) : null}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-[230px]">
                  <DropdownMenuLabel className="normal-case">
                    <p className="text-xs font-bold text-slate-900">{viewer.fullName}</p>
                    <p className="text-[11px] font-normal text-slate-500">
                      @{viewer.username}
                    </p>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild>
                    <Link href="/dashboard">
                      <User className="h-4 w-4 text-slate-500" />
                      Trang cá nhân &amp; Tin đăng
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link href={`/u/${viewer.username}`}>
                      <ShieldCheck className="h-4 w-4 text-[#059669]" />
                      Hộ chiếu Uy tín
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link href="/appointments">
                      <CalendarCheck className="h-4 w-4 text-slate-500" />
                      Lịch hẹn xem đồ
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link href="/dashboard/verification">
                      <GraduationCap className="h-4 w-4 text-[#4F46E5]" />
                      {viewer.isEduVerified
                        ? 'Đã có huy hiệu .edu.vn'
                        : 'Nhận huy hiệu .edu.vn'}
                    </Link>
                  </DropdownMenuItem>
                  {viewer.role === 'ADMIN' || viewer.role === 'MODERATOR' ? (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem asChild>
                        <Link href="/admin" className="font-semibold text-[#4F46E5]">
                          <ShieldCheck className="h-4 w-4 text-[#4F46E5]" />
                          Trung tâm Điều hành /admin
                        </Link>
                      </DropdownMenuItem>
                    </>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <Button asChild variant="outline" size="sm" className="h-10 rounded-full px-4">
                <Link href="/login">
                  <LogIn className="h-4 w-4 text-[#059669]" />
                  <span>Đăng nhập</span>
                </Link>
              </Button>
            )}
          </div>
        </div>
      </header>

      {/* 3. Mobile Compact Sticky Top Bar (< 1024px) */}
      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 backdrop-blur-md lg:hidden">
        <div className="mx-auto max-w-2xl px-3.5 pb-2.5 pt-2">
          {/* Hàng 1: Logo gọn + Cụm trường đang chọn + Trợ giúp */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Link
                href="/"
                aria-label="CamPass Trang chủ"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#059669] text-white shadow-xs"
              >
                <Compass className="h-5 w-5" />
              </Link>
              <button
                type="button"
                onClick={() => setClusterDrawerOpen(true)}
                className="inline-flex min-h-9 min-w-0 items-center gap-1 rounded-full bg-[#F6F8FA] px-2.5 py-1 text-left text-xs font-bold text-slate-900 active:bg-slate-200"
              >
                <MapPin className="h-3.5 w-3.5 shrink-0 text-[#059669]" />
                <span className="truncate">
                  {isClusterFiltered
                    ? activeCluster.shortLabel
                    : 'Bách – Kinh – Xây'}
                </span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-500" />
              </button>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <Link
                href="/safety"
                aria-label="Quy tắc an toàn & Trợ giúp"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100"
              >
                <HelpCircle className="h-5 w-5" />
              </Link>
              {!viewer ? (
                <Link
                  href="/login"
                  className="inline-flex min-h-9 items-center rounded-full bg-[#ECFDF5] px-3 text-xs font-bold text-[#047857]"
                >
                  Đăng nhập
                </Link>
              ) : (
                <Link
                  href="/dashboard"
                  aria-label="Hồ sơ cá nhân"
                  className="relative"
                >
                  <Avatar className="h-9 w-9">
                    {viewer.avatarUrl ? (
                      <AvatarImage src={viewer.avatarUrl} alt={viewer.fullName} />
                    ) : null}
                    <AvatarFallback>{getInitials(viewer.fullName)}</AvatarFallback>
                  </Avatar>
                  {viewer.isEduVerified ? (
                    <span className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#4F46E5] text-white ring-2 ring-white">
                      <Check className="h-2.5 w-2.5" strokeWidth={3} />
                    </span>
                  ) : null}
                </Link>
              )}
            </div>
          </div>

          {/* Hàng 2: Sticky Search Pill + Nút Filter */}
          {!pathname.startsWith('/login') && !pathname.startsWith('/onboarding') ? (
            <div className="mt-2 flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="flex min-h-11 flex-1 items-center gap-2 rounded-full border border-slate-200/90 bg-[#F6F8FA] px-3.5 text-left text-[13px] text-slate-500 active:bg-slate-100"
              >
                <Search className="h-4 w-4 shrink-0 text-[#059669]" />
                <span className="truncate">Tìm giáo trình, đồ trọ, mã môn...</span>
              </button>
              <Link
                href="/search"
                aria-label="Bộ lọc tìm kiếm"
                className="relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-slate-200/90 bg-white text-slate-700 active:bg-slate-100"
              >
                <SlidersHorizontal className="h-4 w-4" />
                {activeFilterCount > 0 ? (
                  <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#059669] px-1 text-[10px] font-bold text-white tabular-nums">
                    {activeFilterCount}
                  </span>
                ) : null}
              </Link>
            </div>
          ) : null}
        </div>
      </header>

      {/* 4. Mobile Thumb-Zone Floating Bottom Navigation (5 chạm chuẩn Apple HIG) */}
      {!hideBottomNav ? (
        <nav
          aria-label="Điều hướng di động"
          className="bottom-safe fixed inset-x-0 bottom-0 z-40 border-t border-slate-200/80 bg-white/92 backdrop-blur-md lg:hidden"
        >
          <div className="mx-auto grid h-16 max-w-md grid-cols-5 items-center px-1.5">
            {/* 1. Khám phá */}
            <Link
              href="/"
              className={cn(
                'relative flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold transition-colors',
                isHome ? 'text-[#059669]' : 'text-slate-500 active:bg-slate-100'
              )}
            >
              {isHome ? (
                <motion.span
                  layoutId="mobile-bottom-nav-pill"
                  className="absolute inset-x-2 top-0.5 h-0.5 rounded-full bg-[#059669]"
                  transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                />
              ) : null}
              <Home className="h-5 w-5" strokeWidth={isHome ? 2.2 : 1.8} />
              <span>Khám phá</span>
            </Link>

            {/* 2. Combo Trọ */}
            <Link
              href="/bundles"
              className={cn(
                'relative flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold transition-colors',
                isBundles ? 'text-[#EA580C]' : 'text-slate-500 active:bg-slate-100'
              )}
            >
              {isBundles ? (
                <motion.span
                  layoutId="mobile-bottom-nav-pill"
                  className="absolute inset-x-2 top-0.5 h-0.5 rounded-full bg-[#EA580C]"
                  transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                />
              ) : null}
              <span className="relative">
                <PackageOpen className="h-5 w-5" strokeWidth={isBundles ? 2.2 : 1.8} />
                {activeBundlesCount > 0 ? (
                  <span className="absolute -right-1 -top-0.5 h-2 w-2 rounded-full bg-[#EA580C] ring-2 ring-white" />
                ) : null}
              </span>
              <span>Combo Trọ</span>
            </Link>

            {/* 3. Nút Trung tâm Nổi bật: + Đăng tin */}
            <div className="flex items-center justify-center">
              <button
                type="button"
                onClick={() => setPostDrawerOpen(true)}
                aria-label="Đăng tin hoặc Tạo Combo"
                className="-mt-3 flex h-12 w-14 flex-col items-center justify-center rounded-2xl bg-[#059669] text-white shadow-[0_6px_16px_rgba(5,150,105,0.35)] transition-transform active:scale-95"
              >
                <Plus className="h-6 w-6" strokeWidth={2.5} />
              </button>
            </div>

            {/* 4. Tin nhắn */}
            <Link
              href="/messages"
              className={cn(
                'relative flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold transition-colors',
                isMessages ? 'text-[#059669]' : 'text-slate-500 active:bg-slate-100'
              )}
            >
              {isMessages ? (
                <motion.span
                  layoutId="mobile-bottom-nav-pill"
                  className="absolute inset-x-2 top-0.5 h-0.5 rounded-full bg-[#059669]"
                  transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                />
              ) : null}
              <span className="relative">
                <MessageSquare
                  className="h-5 w-5"
                  strokeWidth={isMessages ? 2.2 : 1.8}
                />
                {viewer && viewer.conversationsCount > 0 ? (
                  <span className="absolute -right-2 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#DC2626] px-1 text-[10px] font-bold text-white tabular-nums">
                    {viewer.conversationsCount > 9 ? '9+' : viewer.conversationsCount}
                  </span>
                ) : null}
              </span>
              <span>Tin nhắn</span>
            </Link>

            {/* 5. Cá nhân */}
            <Link
              href={viewer ? '/dashboard' : '/login'}
              className={cn(
                'relative flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold transition-colors',
                isDashboard ? 'text-[#059669]' : 'text-slate-500 active:bg-slate-100'
              )}
            >
              {isDashboard ? (
                <motion.span
                  layoutId="mobile-bottom-nav-pill"
                  className="absolute inset-x-2 top-0.5 h-0.5 rounded-full bg-[#059669]"
                  transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                />
              ) : null}
              <span className="relative">
                <User className="h-5 w-5" strokeWidth={isDashboard ? 2.2 : 1.8} />
                {viewer?.isEduVerified ? (
                  <span
                    title="Đã xác thực .edu.vn"
                    className="absolute -right-1 -top-0.5 h-2.5 w-2.5 rounded-full bg-[#4F46E5] ring-2 ring-white"
                  />
                ) : null}
              </span>
              <span>Cá nhân</span>
            </Link>
          </div>
        </nav>
      ) : null}

      {/* 5. Vaul Drawer Chọn Cụm Trường trên Mobile */}
      <Drawer open={clusterDrawerOpen} onOpenChange={setClusterDrawerOpen}>
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>Chọn cụm trường tại Hà Nội</DrawerTitle>
            <DrawerDescription>
              Lọc nhanh giáo trình và đồ chuyển trọ gần ký túc xá / cổng trường của bạn
            </DrawerDescription>
          </DrawerHeader>
          <div className="space-y-1.5">
            {HANOI_CAMPUS_CLUSTERS.map((cluster) => {
              const count =
                cluster.slug === 'all'
                  ? totalListingsCount
                  : clusterCounts[cluster.district ?? ''] ?? 0;
              const selected = isClusterFiltered
                ? activeCluster.slug === cluster.slug
                : cluster.slug === 'all';
              return (
                <button
                  key={cluster.slug}
                  type="button"
                  onClick={() => handleSelectCluster(cluster.slug)}
                  className={cn(
                    'flex min-h-14 w-full items-center justify-between rounded-2xl border px-3.5 py-2.5 text-left transition-colors',
                    selected
                      ? 'border-[#059669] bg-[#ECFDF5]'
                      : 'border-slate-200/80 bg-white active:bg-slate-50'
                  )}
                >
                  <div className="min-w-0 pr-2">
                    <div className="flex items-center gap-1.5">
                      <p className="truncate text-sm font-bold text-slate-900">
                        {cluster.label}
                      </p>
                      {cluster.isPilot ? (
                        <span className="rounded-full bg-[#ECFDF5] px-2 py-0.5 text-[10px] font-bold text-[#047857]">
                          Thí điểm
                        </span>
                      ) : null}
                    </div>
                    <p className="truncate text-xs text-slate-500">
                      {cluster.schoolsSummary}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700 tabular-nums">
                    {count} tin
                  </span>
                </button>
              );
            })}
          </div>
        </DrawerContent>
      </Drawer>

      {/* 6. Vaul Quick-Action Sheet cho nút + Đăng tin trên Mobile */}
      <Drawer open={postDrawerOpen} onOpenChange={setPostDrawerOpen}>
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>Bạn muốn pass gì hôm nay?</DrawerTitle>
            <DrawerDescription>
              100% Phi lợi nhuận — 0đ phí đăng tin, tự nén ảnh WebP siêu nhẹ
            </DrawerDescription>
          </DrawerHeader>
          <div className="grid gap-2.5">
            <Link
              href="/sell"
              onClick={() => setPostDrawerOpen(false)}
              className="flex min-h-16 items-center gap-3.5 rounded-2xl border border-emerald-200 bg-[#ECFDF5]/80 p-4 transition-colors active:bg-emerald-100"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#059669] text-white">
                <Sparkles className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-slate-900">
                  Đăng 1 món siêu tốc (&lt; 45 giây)
                </p>
                <p className="text-xs text-slate-600">
                  Pass giáo trình, đồ trọ hoặc bật chế độ Tặng 0đ
                </p>
              </div>
              <ArrowRight className="h-4 w-4 shrink-0 text-[#059669]" />
            </Link>

            <Link
              href="/bundles/new"
              onClick={() => setPostDrawerOpen(false)}
              className="flex min-h-16 items-center gap-3.5 rounded-2xl border border-orange-200 bg-orange-50/70 p-4 transition-colors active:bg-orange-100"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#F97316] to-[#EA580C] text-white">
                <PackagePlus className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-slate-900">
                  Tạo Combo chuyển trọ 60 giây
                </p>
                <p className="text-xs text-slate-600">
                  Gom 3–15 món vào 1 link có đếm ngược để dán Facebook/Zalo
                </p>
              </div>
              <ArrowRight className="h-4 w-4 shrink-0 text-[#EA580C]" />
            </Link>
          </div>
        </DrawerContent>
      </Drawer>

      {/* 7. Smart Search Command Palette (cmdk) */}
      <CampusCommandSearch
        open={searchOpen}
        onOpenChange={setSearchOpen}
        activeClusterSlug={activeCluster.slug}
      />
    </>
  );
}
