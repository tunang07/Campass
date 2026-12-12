'use client';

import React, { useEffect, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import {
  BadgeCheck,
  CalendarCheck,
  ChevronDown,
  Heart,
  LayoutDashboard,
  LogOut,
  MapPin,
  MessageSquare,
  PackageOpen,
  Plus,
  Search,
  Shield,
  User,
  X,
} from 'lucide-react';
import { signOutAction } from '@/actions/auth.actions';
import {
  HANOI_CAMPUS_CLUSTERS,
  getCampusClusterByDistrict,
  getCampusClusterBySlug,
} from '@/lib/constants/clusters';
import type { HanoiDistrict } from '@/lib/constants/hanoi';
import { cn, formatReferencePriceVnd, getInitials } from '@/lib/utils';
import { useSavedItems } from '@/components/shared/SavedItemsContext';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

export interface HeaderViewerInfo {
  id: string;
  username: string;
  fullName: string;
  avatarUrl: string | null;
  isEduVerified: boolean;
  role: 'USER' | 'MODERATOR' | 'ADMIN';
  hanoiDistrict: HanoiDistrict;
  conversationsCount: number;
}

interface QuickSearchHit {
  id: string;
  slug: string;
  title: string;
  priceVnd: number;
  isGiveaway: boolean;
  landmarkShortName: string;
  courseCode: string | null;
}

const DESKTOP_CATEGORIES = [
  { label: 'Tất cả', href: '/' },
  { label: 'Giáo trình ĐH', href: '/search?category=giao-trinh-dai-hoc' },
  { label: 'Ôn thi & Casio', href: '/search?category=on-thi-thpt-ielts-hsa-tsa' },
  { label: 'Đồ điện phòng trọ', href: '/search?category=dien-gia-dung-sinh-vien' },
  { label: 'Bàn ghế & Nội thất', href: '/search?category=noi-that-phong-tro' },
  { label: 'Đồ công nghệ', href: '/search?category=phu-kien-cong-nghe' },
  { label: 'Combo dọn phòng', href: '/bundles' },
  { label: 'Góc tặng 0đ', href: '/search?giveaway=1' },
] as const;

export function StorefrontHeader({
  viewer,
  showCategoryBar = true,
}: {
  viewer: HeaderViewerInfo | null;
  showCategoryBar?: boolean;
}): React.JSX.Element {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { savedCount } = useSavedItems();
  const [signingOut, startSignOut] = useTransition();

  const urlQuery = searchParams.get('q') ?? '';
  const urlDistrict = searchParams.get('district') as HanoiDistrict | null;
  const urlCluster = searchParams.get('cluster');
  const activeCategory = searchParams.get('category');
  const isGiveawayRoute = searchParams.get('giveaway') === '1';

  const activeCluster = urlCluster
    ? getCampusClusterBySlug(urlCluster)
    : urlDistrict
      ? getCampusClusterByDistrict(urlDistrict)
      : HANOI_CAMPUS_CLUSTERS[0]!;

  const [query, setQuery] = useState(urlQuery);
  const [quickHits, setQuickHits] = useState<QuickSearchHit[]>([]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setQuery(urlQuery);
  }, [urlQuery]);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (
        searchBoxRef.current &&
        !searchBoxRef.current.contains(event.target as Node)
      ) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (!dropdownOpen || trimmed.length < 2) {
      setQuickHits([]);
      setIsSearching(false);
      return;
    }

    const controller = new AbortController();
    setIsSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const qs = new URLSearchParams({ q: trimmed });
        if (activeCluster.slug !== 'all') {
          qs.set('cluster', activeCluster.slug);
        }
        const resp = await fetch(`/api/search/quick?${qs.toString()}`, {
          signal: controller.signal,
        });
        if (!resp.ok) return;
        const payload = (await resp.json()) as { items?: QuickSearchHit[] };
        setQuickHits(payload.items ?? []);
      } catch {
        // Abort or transient network error
      } finally {
        setIsSearching(false);
      }
    }, 180);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, dropdownOpen, activeCluster.slug]);

  const handleSubmitSearch = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setDropdownOpen(false);
    const qs = new URLSearchParams();
    const trimmed = query.trim();
    if (trimmed) qs.set('q', trimmed);
    if (activeCluster.district) qs.set('district', activeCluster.district);
    const target = qs.toString() ? `/search?${qs.toString()}` : '/search';
    router.push(target);
  };

  const handleSelectCluster = (slug: string) => {
    const chosen = getCampusClusterBySlug(slug);
    if (pathname === '/') {
      router.push(chosen.slug === 'all' ? '/' : `/?cluster=${chosen.slug}`);
      return;
    }
    const qs = new URLSearchParams();
    if (query.trim()) qs.set('q', query.trim());
    if (chosen.district) qs.set('district', chosen.district);
    router.push(qs.toString() ? `/search?${qs.toString()}` : '/search');
  };

  const handleSignOut = () => {
    startSignOut(async () => {
      const res = await signOutAction();
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success('Đã đăng xuất');
      router.push('/');
      router.refresh();
    });
  };

  return (
    <header
      data-shell="storefront-header"
      className="sticky top-0 z-40 border-b border-zinc-200 bg-white"
    >
      {/* Tầng 1 (60px): Logo • Cụm trường • Tìm kiếm • Tiện ích • Đăng tin */}
      <div className="mx-auto flex h-[60px] max-w-7xl items-center gap-2.5 px-3.5 sm:gap-3.5 sm:px-6">
        <Link
          href="/"
          className="flex shrink-0 items-center gap-2 focus-visible:outline-none"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#047857] text-sm font-bold text-white">
            C
          </span>
          <span className="text-[16px] font-bold tracking-tight text-zinc-900">
            CamPass
          </span>
        </Link>

        {/* Bộ chọn Cụm trường Hà Nội (Desktop & Tablet) */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="hidden h-10 shrink-0 items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3 text-xs font-medium text-zinc-700 transition-colors hover:border-zinc-300 hover:bg-zinc-100 md:inline-flex cursor-pointer"
            >
              <MapPin className="h-3.5 w-3.5 text-[#047857]" />
              <span className="max-w-[130px] truncate">
                {activeCluster.shortLabel}
              </span>
              <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64">
            <DropdownMenuLabel className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              Cụm trường Hà Nội
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            {HANOI_CAMPUS_CLUSTERS.map((cluster) => {
              const selected = cluster.slug === activeCluster.slug;
              return (
                <DropdownMenuItem
                  key={cluster.slug}
                  onSelect={() => handleSelectCluster(cluster.slug)}
                  className={cn(
                    'flex cursor-pointer flex-col items-start gap-0.5 py-2',
                    selected && 'bg-[#ECFDF5] text-[#047857]'
                  )}
                >
                  <span className="text-xs font-semibold">{cluster.shortLabel}</span>
                  <span className="text-[11px] text-zinc-500">
                    {cluster.schoolsSummary}
                  </span>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Ô Tìm kiếm Trung tâm (có gợi ý /api/search/quick) */}
        <div ref={searchBoxRef} className="relative min-w-0 flex-1">
          <form onSubmit={handleSubmitSearch} className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3 h-4 w-4 text-zinc-400" />
            <input
              type="search"
              value={query}
              onFocus={() => setDropdownOpen(true)}
              onChange={(e) => {
                setQuery(e.target.value);
                setDropdownOpen(true);
              }}
              placeholder="Tìm giáo trình, mã môn MI1111, quạt cây, Casio..."
              aria-label="Tìm kiếm tin đăng trên CamPass"
              className="h-10 w-full rounded-lg border border-zinc-200 bg-[#F8F9FA] pl-9 pr-8 text-sm text-zinc-900 placeholder:text-zinc-400 transition-colors focus:border-[#047857] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#047857]/15"
            />
            {query ? (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setQuickHits([]);
                }}
                aria-label="Xóa từ khóa"
                className="absolute right-2 inline-flex h-6 w-6 items-center justify-center rounded text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-700 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </form>

          {dropdownOpen && query.trim().length >= 2 ? (
            <div className="absolute inset-x-0 top-[calc(100%+6px)] z-50 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
              {isSearching ? (
                <p className="px-3.5 py-3 text-xs text-zinc-500">Đang tìm kiếm...</p>
              ) : quickHits.length > 0 ? (
                <div className="divide-y divide-zinc-100">
                  {quickHits.map((hit) => (
                    <Link
                      key={hit.id}
                      href={`/items/${hit.slug}`}
                      onClick={() => setDropdownOpen(false)}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs transition-colors hover:bg-zinc-50"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-zinc-900">
                          {hit.title}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-zinc-500">
                          {hit.landmarkShortName}
                          {hit.courseCode ? ` • ${hit.courseCode}` : ''}
                        </p>
                      </div>
                      <span className="shrink-0 font-semibold text-[#047857] tabular-nums">
                        {hit.isGiveaway || hit.priceVnd <= 0
                          ? 'Tặng 0đ'
                          : formatReferencePriceVnd(hit.priceVnd, false)}
                      </span>
                    </Link>
                  ))}
                  <Link
                    href={`/search?q=${encodeURIComponent(query.trim())}${
                      activeCluster.district ? `&district=${activeCluster.district}` : ''
                    }`}
                    onClick={() => setDropdownOpen(false)}
                    className="block bg-zinc-50 px-3.5 py-2.5 text-center text-xs font-medium text-[#047857] hover:bg-zinc-100"
                  >
                    Xem toàn bộ kết quả cho &ldquo;{query.trim()}&rdquo;
                  </Link>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2 px-3.5 py-3 text-xs text-zinc-500">
                  <span>Không thấy gợi ý nhanh cho &ldquo;{query.trim()}&rdquo;.</span>
                  <Link
                    href={`/search?q=${encodeURIComponent(query.trim())}`}
                    onClick={() => setDropdownOpen(false)}
                    className="shrink-0 font-medium text-[#047857] hover:underline"
                  >
                    Tìm toàn Hà Nội
                  </Link>
                </div>
              )}
            </div>
          ) : null}
        </div>

        {/* Cụm công cụ phải */}
        <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
          <Link
            href="/dashboard/saved"
            aria-label="Tin đã lưu"
            className="relative inline-flex h-10 w-10 items-center justify-center rounded-lg text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900"
          >
            <Heart className="h-[18px] w-[18px]" strokeWidth={1.85} />
            {savedCount > 0 ? (
              <span className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-zinc-900 px-1 text-[10px] font-semibold text-white tabular-nums">
                {savedCount > 9 ? '9+' : savedCount}
              </span>
            ) : null}
          </Link>

          <Link
            href="/messages"
            aria-label="Tin nhắn"
            className="relative hidden h-10 w-10 items-center justify-center rounded-lg text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900 sm:inline-flex"
          >
            <MessageSquare className="h-[18px] w-[18px]" strokeWidth={1.85} />
            {viewer && viewer.conversationsCount > 0 ? (
              <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-[#DC2626]" />
            ) : null}
          </Link>

          {viewer ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Tài khoản"
                  className="hidden h-10 items-center gap-2 rounded-lg border border-zinc-200 bg-white px-2 text-xs font-medium text-zinc-800 transition-colors hover:bg-zinc-50 sm:inline-flex cursor-pointer"
                >
                  <Avatar className="h-6 w-6">
                    {viewer.avatarUrl ? (
                      <AvatarImage src={viewer.avatarUrl} alt={viewer.fullName} />
                    ) : null}
                    <AvatarFallback className="bg-zinc-100 text-[10px] font-semibold text-zinc-700">
                      {getInitials(viewer.fullName)}
                    </AvatarFallback>
                  </Avatar>
                  <span className="hidden max-w-[96px] truncate xl:inline">
                    {viewer.fullName}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel className="space-y-0.5">
                  <p className="flex items-center gap-1 truncate text-xs font-semibold text-zinc-900">
                    <span className="truncate">{viewer.fullName}</span>
                    {viewer.isEduVerified ? (
                      <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-[#047857]" />
                    ) : null}
                  </p>
                  <p className="truncate text-[11px] font-normal text-zinc-500">
                    @{viewer.username}
                  </p>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link href="/dashboard" className="cursor-pointer text-xs">
                    <LayoutDashboard className="h-3.5 w-3.5" />
                    Tổng quan tài khoản
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/dashboard/listings" className="cursor-pointer text-xs">
                    <PackageOpen className="h-3.5 w-3.5" />
                    Quản lý tin đăng
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/appointments" className="cursor-pointer text-xs">
                    <CalendarCheck className="h-3.5 w-3.5" />
                    Lịch hẹn xem đồ
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link
                    href={`/u/${viewer.username}`}
                    className="cursor-pointer text-xs"
                  >
                    <User className="h-3.5 w-3.5" />
                    Hồ sơ công khai
                  </Link>
                </DropdownMenuItem>
                {viewer.role === 'ADMIN' || viewer.role === 'MODERATOR' ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem asChild>
                      <Link
                        href="/admin"
                        className="cursor-pointer text-xs font-semibold text-[#047857]"
                      >
                        <Shield className="h-3.5 w-3.5" />
                        Khu vực Quản trị (Ops)
                      </Link>
                    </DropdownMenuItem>
                  </>
                ) : null}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  disabled={signingOut}
                  onSelect={handleSignOut}
                  className="cursor-pointer text-xs text-[#DC2626] focus:text-[#DC2626]"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Đăng xuất
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Link
              href="/login"
              className="hidden h-10 items-center rounded-lg px-3 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 hover:text-zinc-900 sm:inline-flex"
            >
              Đăng nhập
            </Link>
          )}

          {/* 1 nút đặc duy nhất trên Header */}
          <Link
            href="/sell"
            className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#047857] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#065F46]"
          >
            <Plus className="h-4 w-4" strokeWidth={2.2} />
            <span>Đăng tin</span>
          </Link>
        </div>
      </div>

      {/* Tầng 2 (38px, chỉ Desktop): Dải danh mục phẳng chữ sạch */}
      {showCategoryBar ? (
        <nav
          aria-label="Danh mục sản phẩm"
          className="hidden border-t border-zinc-100 bg-white lg:block"
        >
          <div className="mx-auto flex h-[38px] max-w-7xl items-center gap-5 px-6 text-[13px]">
            {DESKTOP_CATEGORIES.map((item) => {
              const isActive =
                (item.href === '/' && pathname === '/') ||
                (item.href === '/bundles' && pathname.startsWith('/bundles')) ||
                (item.href === '/search?giveaway=1' &&
                  pathname === '/search' &&
                  isGiveawayRoute) ||
                (item.href.includes('category=') &&
                  pathname === '/search' &&
                  activeCategory === item.href.split('category=')[1]);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    'relative flex h-full items-center whitespace-nowrap transition-colors',
                    isActive
                      ? 'font-semibold text-[#047857]'
                      : 'font-medium text-zinc-600 hover:text-zinc-900'
                  )}
                >
                  {item.label}
                  {isActive ? (
                    <span className="absolute inset-x-0 bottom-0 h-0.5 bg-[#047857]" />
                  ) : null}
                </Link>
              );
            })}
          </div>
        </nav>
      ) : null}
    </header>
  );
}
