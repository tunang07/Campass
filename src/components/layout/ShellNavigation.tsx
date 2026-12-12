'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { motion } from 'motion/react';
import {
  ArrowRight,
  CalendarCheck,
  Check,
  ChevronDown,
  Compass,
  GraduationCap,
  Heart,
  HelpCircle,
  Home,
  LogIn,
  LogOut,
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
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { signOutAction } from '@/actions/auth.actions';
import type { AgeTier } from '@/lib/age-guard';
import {
  getCampusClusterBySlug,
  HANOI_CAMPUS_CLUSTERS,
  type CampusClusterSlug,
} from '@/lib/constants/clusters';
import type { HanoiDistrict } from '@/lib/constants/hanoi';
import { cn, getInitials } from '@/lib/utils';
import { useCamPassStore } from '@/components/shared/CamPassInteractiveContext';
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
  id: string;
  username: string;
  fullName: string;
  email: string;
  avatarUrl: string | null;
  isEduVerified: boolean;
  role: 'USER' | 'MODERATOR' | 'ADMIN';
  hanoiDistrict: HanoiDistrict;
  primaryLandmarkId: number | null;
  ageTier: AgeTier;
  conversationsCount: number;
}

export function ShellNavigation({
  viewer: propViewer,
}: {
  viewer: ShellViewerInfo | null;
  clusterCounts?: Record<string, number>;
  activeBundlesCount?: number;
}): React.JSX.Element {
  const pathname = usePathname();
  const router = useRouter();

  const {
    viewer: storeViewer,
    filter,
    setFilterPatch,
    resetFilters,
    clusterCounts,
    allBundles,
    savedListingIds,
    savedBundleIds,
    totalSavedCount,
    chatThreads,
    openPostModal,
    openSavedDrawer,
    setLoginModalOpen,
    setSafetyModalOpen,
    setMessagesDrawerOpen,
  } = useCamPassStore();

  const [searchOpen, setSearchOpen] = useState(false);
  const [clusterDrawerOpen, setClusterDrawerOpen] = useState(false);
  const [postDrawerOpen, setPostDrawerOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  const activeCluster = getCampusClusterBySlug(filter.cluster);
  const effectiveUser = storeViewer ?? propViewer;

  const totalConversations = Math.max(
    effectiveUser?.conversationsCount ?? 0,
    chatThreads.length
  );

  const handleServerSignOut = async () => {
    await signOutAction();
    toast.success('Đã đăng xuất khỏi CamPass');
    router.push('/');
    router.refresh();
  };

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 36);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const handleSelectCluster = (slug: CampusClusterSlug) => {
    setClusterDrawerOpen(false);
    setFilterPatch({ cluster: slug });
    if (pathname !== '/') {
      router.push(slug === 'all' ? '/' : `/?cluster=${slug}`);
    }
  };

  const handleHeaderSearchInput = (val: string) => {
    setFilterPatch({ query: val });
    if (pathname !== '/' && val.trim().length > 0) {
      router.push(`/?q=${encodeURIComponent(val.trim())}`);
    }
  };

  const activeFilterCount = [
    filter.category,
    filter.onlyFree,
    filter.under100k,
    filter.onlyEdu,
    filter.onlyLikeNew,
    filter.query.trim(),
  ].filter(Boolean).length;

  const totalListingsCount = clusterCounts.all ?? 0;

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
          <button
            type="button"
            onClick={() => setSafetyModalOpen(true)}
            className="inline-flex items-center gap-1 font-semibold text-[#047857] hover:underline cursor-pointer"
          >
            Quy tắc an toàn
            <ArrowRight className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* 2. Desktop Main Sticky Header (>= 1024px) */}
      <header className="sticky top-0 z-40 hidden border-b border-slate-200/80 bg-white/95 backdrop-blur-md lg:block">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-6">
          {/* Trái: Logo + Campus Cluster Pill */}
          <div className="flex shrink-0 items-center gap-3">
            <Link
              href="/"
              onClick={() => {
                if (pathname === '/') resetFilters();
              }}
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
                    {activeCluster.slug === 'all'
                      ? 'Toàn Hà Nội'
                      : activeCluster.label}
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
                  const selected = filter.cluster === cluster.slug;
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

          {/* Giữa: Live Omni-Search Bar (Lọc realtime + phím tắt ⌘K) */}
          <div className="flex max-w-xl flex-1 items-center">
            <div className="group flex h-11 w-full items-center gap-2 rounded-full border border-slate-200/90 bg-[#F6F8FA] px-3.5 transition-all focus-within:border-[#059669] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#059669]/15 hover:border-slate-300 hover:bg-white">
              <Search className="h-4 w-4 shrink-0 text-slate-400 transition-colors group-focus-within:text-[#059669]" />
              <input
                type="text"
                value={filter.query}
                onChange={(e) => handleHeaderSearchInput(e.target.value)}
                aria-label="Tìm kiếm giáo trình, mã môn, đồ trọ"
                placeholder="Tìm giáo trình, mã môn MI1111, quạt cây, bàn gấp..."
                className="h-full min-w-0 flex-1 bg-transparent text-[13px] text-slate-900 placeholder:text-slate-500 focus:outline-none"
              />
              {filter.query ? (
                <button
                  type="button"
                  onClick={() => setFilterPatch({ query: '' })}
                  aria-label="Xóa từ khóa tìm kiếm"
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setFilterPatch({ onlyFree: !filter.onlyFree, category: '' });
                    if (pathname !== '/') router.push('/?free=1');
                  }}
                  className={cn(
                    'hidden rounded-full px-2 py-0.5 text-[11px] font-semibold transition-colors xl:inline-block cursor-pointer',
                    filter.onlyFree
                      ? 'bg-[#FEF3C7] text-[#B45309]'
                      : 'bg-white text-slate-500 shadow-[0_1px_1px_rgba(15,23,42,0.05)] hover:text-[#B45309]'
                  )}
                >
                  Tặng 0đ
                </button>
                <button
                  type="button"
                  onClick={() => setSearchOpen(true)}
                  aria-label="Mở bảng tìm kiếm nhanh Cmd+K"
                  className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-500 hover:border-slate-300 hover:text-slate-800 cursor-pointer"
                >
                  ⌘K
                </button>
              </div>
            </div>
          </div>

          {/* Phải: + Pass đồ / Tạo Combo + Combo + Lưu + Tin nhắn + Avatar/Đăng nhập */}
          <div className="flex shrink-0 items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  size="sm"
                  className="h-10 rounded-full px-4 text-[13px] font-bold"
                >
                  <Plus className="h-4 w-4" strokeWidth={2.5} />
                  <span>Pass đồ / Tạo Combo</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-[260px]">
                <DropdownMenuLabel>Chọn cách pass nhanh</DropdownMenuLabel>
                <DropdownMenuItem
                  onSelect={() => openPostModal('single')}
                  className="py-2.5"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#ECFDF5] text-[#059669]">
                    <Sparkles className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="font-bold text-slate-900">
                      Đăng 1 món (&lt; 45s)
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Giáo trình, quạt, bàn, đồ tặng 0đ
                    </p>
                  </div>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={() => openPostModal('bundle')}
                  className="py-2.5"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-[#EA580C]">
                    <PackagePlus className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="font-bold text-slate-900">
                      Tạo Combo chuyển trọ
                    </p>
                    <p className="text-[11px] text-slate-500">
                      1 link gom 3–15 món dán nhóm Facebook
                    </p>
                  </div>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Nút Combo + Đếm thực tế (Mở tab Combo trọ trong Saved Drawer) */}
            <button
              type="button"
              onClick={() => openSavedDrawer('bundles')}
              aria-label="Mở danh sách đã lưu & Combo"
              className={cn(
                'relative inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors cursor-pointer',
                isBundles
                  ? 'bg-orange-50 text-[#EA580C]'
                  : 'text-slate-700 hover:bg-slate-100'
              )}
            >
              <PackageOpen className="h-4 w-4 text-[#EA580C]" />
              <span>Combo</span>
              <span className="rounded-full bg-orange-100 px-1.5 py-0.5 text-[10px] font-bold text-[#EA580C] tabular-nums">
                {allBundles.length}
              </span>
            </button>

            {/* Icon Yêu thích / Đã lưu với số badge thời gian thực */}
            <button
              type="button"
              onClick={() =>
                openSavedDrawer(
                  savedListingIds.length === 0 && savedBundleIds.length > 0
                    ? 'bundles'
                    : 'listings'
                )
              }
              aria-label="Mở danh sách yêu thích đã lưu"
              className="relative inline-flex h-10 w-10 items-center justify-center rounded-full border border-slate-200/80 bg-white text-slate-700 transition-colors hover:border-rose-200 hover:bg-rose-50/50 hover:text-rose-600 cursor-pointer"
            >
              <Heart
                className={cn(
                  'h-4 w-4',
                  totalSavedCount > 0 && 'fill-rose-500 text-rose-500'
                )}
              />
              {totalSavedCount > 0 ? (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white tabular-nums">
                  {totalSavedCount > 9 ? '9+' : totalSavedCount}
                </span>
              ) : null}
            </button>

            {/* Icon Tin nhắn */}
            <button
              type="button"
              onClick={() => setMessagesDrawerOpen(true)}
              aria-label="Tin nhắn cộng đồng"
              className={cn(
                'relative inline-flex h-10 w-10 items-center justify-center rounded-full border border-slate-200/80 bg-white text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer',
                isMessages && 'border-[#059669]/40 bg-[#ECFDF5] text-[#059669]'
              )}
            >
              <MessageSquare className="h-4 w-4" />
              {totalConversations > 0 ? (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#DC2626] px-1 text-[10px] font-bold text-white tabular-nums">
                  {totalConversations > 9 ? '9+' : totalConversations}
                </span>
              ) : null}
            </button>

            {/* Avatar / Đăng nhập nhanh */}
            {effectiveUser ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="inline-flex h-10 items-center gap-2 rounded-full border border-slate-200/90 bg-white pl-1 pr-3 text-xs font-semibold text-slate-800 transition-colors hover:border-slate-300 hover:bg-slate-50 cursor-pointer"
                  >
                    <Avatar className="h-8 w-8">
                      {effectiveUser.avatarUrl ? (
                        <AvatarImage
                          src={effectiveUser.avatarUrl}
                          alt={effectiveUser.fullName}
                        />
                      ) : null}
                      <AvatarFallback>
                        {getInitials(effectiveUser.fullName)}
                      </AvatarFallback>
                    </Avatar>
                    <span className="max-w-[100px] truncate">
                      {effectiveUser.fullName}
                    </span>
                    {effectiveUser.isEduVerified ? (
                      <GraduationCap
                        className="h-3.5 w-3.5 text-[#4F46E5]"
                        aria-label="Sinh viên đã xác thực .edu.vn"
                      />
                    ) : null}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-[235px]">
                  <DropdownMenuLabel className="normal-case">
                    <p className="text-xs font-bold text-slate-900">
                      {effectiveUser.fullName}
                    </p>
                    <p className="text-[11px] font-normal text-slate-500">
                      @{effectiveUser.username}{' '}
                      {effectiveUser.isEduVerified ? '• .edu.vn ✓' : ''}
                    </p>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => openSavedDrawer('listings')}>
                    <Heart className="h-4 w-4 text-rose-500" />
                    Món &amp; Combo đã lưu ({totalSavedCount})
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setMessagesDrawerOpen(true)}>
                    <MessageSquare className="h-4 w-4 text-[#059669]" />
                    Hộp thư tin nhắn ({totalConversations})
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link href="/dashboard">
                      <User className="h-4 w-4 text-slate-500" />
                      Trang cá nhân &amp; Tin đăng
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link href={`/u/${effectiveUser.username}`}>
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
                  {effectiveUser.role === 'ADMIN' ||
                  effectiveUser.role === 'MODERATOR' ? (
                    <DropdownMenuItem asChild>
                      <Link
                        href="/admin"
                        className="font-semibold text-[#4F46E5]"
                      >
                        <ShieldCheck className="h-4 w-4 text-[#4F46E5]" />
                        Trung tâm Điều hành /admin
                      </Link>
                    </DropdownMenuItem>
                  ) : null}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onSelect={() => void handleServerSignOut()}
                    className="text-rose-600 focus:bg-rose-50 focus:text-rose-700"
                  >
                    <LogOut className="h-4 w-4" />
                    Đăng xuất
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setLoginModalOpen(true)}
                className="h-10 rounded-full px-4"
              >
                <LogIn className="h-4 w-4 text-[#059669]" />
                <span>Đăng nhập</span>
              </Button>
            )}
          </div>
        </div>
      </header>

      {/* 3. Mobile Compact Sticky Top Bar (< 1024px) */}
      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 backdrop-blur-md lg:hidden">
        <div className="mx-auto max-w-2xl px-3.5 pb-2.5 pt-2">
          {/* Hàng 1: Logo gọn + Cụm trường đang chọn + Lưu + Trợ giúp + Đăng nhập */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Link
                href="/"
                onClick={() => {
                  if (pathname === '/') resetFilters();
                }}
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
                <span className="truncate">{activeCluster.shortLabel}</span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-500" />
              </button>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  openSavedDrawer(
                    savedListingIds.length === 0 && savedBundleIds.length > 0
                      ? 'bundles'
                      : 'listings'
                  )
                }
                aria-label="Danh sách đã lưu"
                className="relative inline-flex h-9 w-9 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100"
              >
                <Heart
                  className={cn(
                    'h-4 w-4',
                    totalSavedCount > 0 && 'fill-rose-500 text-rose-500'
                  )}
                />
                {totalSavedCount > 0 ? (
                  <span className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white tabular-nums">
                    {totalSavedCount}
                  </span>
                ) : null}
              </button>
              <button
                type="button"
                onClick={() => setSafetyModalOpen(true)}
                aria-label="Quy tắc an toàn & Trợ giúp"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100"
              >
                <HelpCircle className="h-5 w-5" />
              </button>
              {!effectiveUser ? (
                <button
                  type="button"
                  onClick={() => setLoginModalOpen(true)}
                  className="inline-flex min-h-9 items-center rounded-full bg-[#ECFDF5] px-3 text-xs font-bold text-[#047857]"
                >
                  Đăng nhập
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => router.push('/dashboard')}
                  aria-label="Hồ sơ cá nhân"
                  className="relative"
                >
                  <Avatar className="h-9 w-9">
                    {effectiveUser.avatarUrl ? (
                      <AvatarImage
                        src={effectiveUser.avatarUrl}
                        alt={effectiveUser.fullName}
                      />
                    ) : null}
                    <AvatarFallback>
                      {getInitials(effectiveUser.fullName)}
                    </AvatarFallback>
                  </Avatar>
                  {effectiveUser.isEduVerified ? (
                    <span className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#4F46E5] text-white ring-2 ring-white">
                      <Check className="h-2.5 w-2.5" strokeWidth={3} />
                    </span>
                  ) : null}
                </button>
              )}
            </div>
          </div>

          {/* Hàng 2: Live Mobile Search Input + Filter Button */}
          {!pathname.startsWith('/login') && !pathname.startsWith('/onboarding') ? (
            <div className="mt-2 flex items-center gap-2">
              <div className="flex min-h-11 flex-1 items-center gap-2 rounded-full border border-slate-200/90 bg-[#F6F8FA] px-3.5 focus-within:border-[#059669] focus-within:bg-white">
                <Search className="h-4 w-4 shrink-0 text-[#059669]" />
                <input
                  type="text"
                  value={filter.query}
                  onChange={(e) => handleHeaderSearchInput(e.target.value)}
                  aria-label="Tìm giáo trình, đồ trọ, mã môn"
                  placeholder="Tìm giáo trình, đồ trọ, mã môn..."
                  className="h-full min-w-0 flex-1 bg-transparent text-[13px] text-slate-900 placeholder:text-slate-500 focus:outline-none"
                />
                {filter.query ? (
                  <button
                    type="button"
                    onClick={() => setFilterPatch({ query: '' })}
                    aria-label="Xóa từ khóa"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-full text-slate-400"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                aria-label="Mở tìm kiếm nâng cao & bộ lọc"
                className="relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-slate-200/90 bg-white text-slate-700 active:bg-slate-100"
              >
                <SlidersHorizontal className="h-4 w-4" />
                {activeFilterCount > 0 ? (
                  <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#059669] px-1 text-[10px] font-bold text-white tabular-nums">
                    {activeFilterCount}
                  </span>
                ) : null}
              </button>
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
                <PackageOpen
                  className="h-5 w-5"
                  strokeWidth={isBundles ? 2.2 : 1.8}
                />
                {allBundles.length > 0 ? (
                  <span className="absolute -right-1 -top-0.5 h-2 w-2 rounded-full bg-[#EA580C] ring-2 ring-white" />
                ) : null}
              </span>
              <span>Combo Trọ</span>
            </Link>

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

            <button
              type="button"
              onClick={() => setMessagesDrawerOpen(true)}
              className={cn(
                'relative flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold transition-colors',
                isMessages ? 'text-[#059669]' : 'text-slate-500 active:bg-slate-100'
              )}
            >
              <span className="relative">
                <MessageSquare
                  className="h-5 w-5"
                  strokeWidth={isMessages ? 2.2 : 1.8}
                />
                {totalConversations > 0 ? (
                  <span className="absolute -right-2 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#DC2626] px-1 text-[10px] font-bold text-white tabular-nums">
                    {totalConversations > 9 ? '9+' : totalConversations}
                  </span>
                ) : null}
              </span>
              <span>Tin nhắn</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (effectiveUser) {
                  router.push('/dashboard');
                } else {
                  setLoginModalOpen(true);
                }
              }}
              className={cn(
                'relative flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold transition-colors',
                isDashboard ? 'text-[#059669]' : 'text-slate-500 active:bg-slate-100'
              )}
            >
              <span className="relative">
                <User className="h-5 w-5" strokeWidth={isDashboard ? 2.2 : 1.8} />
                {effectiveUser?.isEduVerified ? (
                  <span
                    title="Đã xác thực .edu.vn"
                    className="absolute -right-1 -top-0.5 h-2.5 w-2.5 rounded-full bg-[#4F46E5] ring-2 ring-white"
                  />
                ) : null}
              </span>
              <span>Cá nhân</span>
            </button>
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
              const selected = filter.cluster === cluster.slug;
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
              100% Phi lợi nhuận — 0đ phí đăng tin, lưu trực tiếp lên cơ sở dữ liệu
            </DrawerDescription>
          </DrawerHeader>
          <div className="grid gap-2.5">
            <button
              type="button"
              onClick={() => {
                setPostDrawerOpen(false);
                openPostModal('single');
              }}
              className="flex min-h-16 w-full items-center gap-3.5 rounded-2xl border border-emerald-200 bg-[#ECFDF5]/80 p-4 text-left transition-colors active:bg-emerald-100"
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
            </button>

            <button
              type="button"
              onClick={() => {
                setPostDrawerOpen(false);
                openPostModal('bundle');
              }}
              className="flex min-h-16 w-full items-center gap-3.5 rounded-2xl border border-orange-200 bg-orange-50/70 p-4 text-left transition-colors active:bg-orange-100"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#F97316] to-[#EA580C] text-white">
                <PackagePlus className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-slate-900">
                  Tạo Combo chuyển trọ 60 giây
                </p>
                <p className="text-xs text-slate-600">
                  Gom nhiều món vào 1 link có đếm ngược để dán Facebook/Zalo
                </p>
              </div>
              <ArrowRight className="h-4 w-4 shrink-0 text-[#EA580C]" />
            </button>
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
