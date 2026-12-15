import React, { Suspense } from 'react';
import Link from 'next/link';
import {
  ArrowLeftRight,
  ChevronDown,
  Gift,
  MapPin,
  Megaphone,
  PackageOpen,
  Plus,
  Search,
} from 'lucide-react';
import { STOREFRONT_SUBNAV_CATEGORIES } from '@/lib/constants/categories';
import { HANOI_CAMPUS_CLUSTERS } from '@/lib/constants/locations';
import {
  HeaderAuthControls,
  type HeaderViewerInfo,
} from '@/components/layout/HeaderAuthControls';
import {
  HeaderCategorySubnav,
  HeaderLocationAndSearch,
  HeaderMobileChatVisibility,
  HeaderSavedHeartButton,
} from '@/components/layout/StorefrontHeaderInteractive';

export type { HeaderViewerInfo };

function StaticLocationAndSearchFallback(): React.JSX.Element {
  const defaultCluster = HANOI_CAMPUS_CLUSTERS[0]!;
  return (
    <>
      <div className="hidden h-10 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 md:inline-flex">
        <MapPin className="h-3.5 w-3.5 shrink-0 text-[#047857]" />
        <span className="max-w-[148px] truncate">
          {defaultCluster.shortLabel}
        </span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
      </div>
      <div className="relative min-w-0 flex-1">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400" />
          <input
            type="search"
            readOnly
            placeholder="Tìm giáo trình, mã môn MI1111, quạt cây, Casio..."
            aria-label="Tìm kiếm tin đăng trên CamPass"
            className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-8 text-sm text-slate-900 placeholder:text-slate-500"
          />
        </div>
      </div>
    </>
  );
}

function StaticCategorySubnavFallback(): React.JSX.Element {
  return (
    <div className="mx-auto flex h-[var(--subnav-height)] max-w-7xl items-center justify-between gap-4 px-6 text-[13px]">
      <div className="no-scrollbar flex h-full min-w-0 flex-1 items-center gap-5 overflow-x-auto">
        <Link
          href="/"
          className="relative flex h-full shrink-0 items-center whitespace-nowrap font-medium text-slate-600 hover:text-slate-900"
        >
          Tất cả
        </Link>
        {STOREFRONT_SUBNAV_CATEGORIES.map((cat) => (
          <Link
            key={cat.slug}
            href={`/search?category=${cat.slug}`}
            className="relative flex h-full shrink-0 items-center whitespace-nowrap font-medium text-slate-600 hover:text-slate-900"
          >
            {cat.name}
          </Link>
        ))}
      </div>
      <div className="flex h-full shrink-0 items-center gap-3.5 border-l border-slate-200 pl-3.5">
        <Link
          href="/book-swap"
          className="relative flex h-full items-center gap-1 whitespace-nowrap font-medium text-slate-700 hover:text-[#047857]"
        >
          <ArrowLeftRight className="h-3.5 w-3.5" />
          Đổi sách
        </Link>
        <Link
          href="/wanted"
          className="relative flex h-full items-center gap-1 whitespace-nowrap font-medium text-slate-700 hover:text-[#047857]"
        >
          <Megaphone className="h-3.5 w-3.5" />
          Cần tìm
        </Link>
        <Link
          href="/bundles"
          className="relative flex h-full items-center gap-1 whitespace-nowrap font-medium text-slate-700 hover:text-[#047857]"
        >
          <PackageOpen className="h-3.5 w-3.5" />
          Combo dọn phòng
        </Link>
        <Link
          href="/search?giveaway=1"
          className="relative flex h-full items-center gap-1 whitespace-nowrap font-medium text-emerald-700 hover:text-[#065F46]"
        >
          <Gift className="h-3.5 w-3.5" />
          Góc tặng 0đ
        </Link>
      </div>
    </div>
  );
}

/**
 * Khung Header + thanh điều hướng dạng Static Shell:
 * - Không đọc cookies()/headers() trực tiếp.
 * - Phần cá nhân hóa (Avatar/Đăng nhập + chấm đỏ tin nhắn) được truyền qua `authSlot` bọc `<Suspense>`.
 * - Các mảnh đọc URL (`usePathname`/`useSearchParams`) được cô lập trong `<Suspense>` với static fallback đồng nhất.
 */
export function StorefrontHeader({
  viewer = null,
  authSlot,
  showCategoryBar = true,
  hideOnMobileChatRoute = false,
}: {
  viewer?: HeaderViewerInfo | null;
  authSlot?: React.ReactNode;
  showCategoryBar?: boolean;
  hideOnMobileChatRoute?: boolean;
}): React.JSX.Element {
  const headerInner = (
    <div className="mx-auto flex h-full max-w-7xl items-center gap-2.5 px-3.5 sm:gap-3.5 sm:px-6">
      <Link
        href="/"
        className="flex shrink-0 items-center gap-2 focus-visible:outline-none"
      >
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#047857] text-sm font-bold text-white">
          C
        </span>
        <span className="text-[16px] font-bold tracking-tight text-slate-900">
          CamPass
        </span>
      </Link>

      <Suspense fallback={<StaticLocationAndSearchFallback />}>
        <HeaderLocationAndSearch />
      </Suspense>

      <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
        <HeaderSavedHeartButton />

        {authSlot ?? (
          <Suspense fallback={null}>
            <HeaderAuthControls
              viewer={viewer}
              unreadCount={viewer?.unreadChatCandidates.length ?? 0}
            />
          </Suspense>
        )}

        <Link
          href="/sell"
          className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#047857] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#065F46]"
        >
          <Plus className="h-4 w-4" strokeWidth={2.2} />
          <span>Đăng tin</span>
        </Link>
      </div>
    </div>
  );

  return (
    <>
      {hideOnMobileChatRoute ? (
        <Suspense
          fallback={
            <header
              data-shell="storefront-header"
              className="sticky top-0 z-40 h-[var(--header-height)] border-b border-slate-200 bg-white"
            >
              {headerInner}
            </header>
          }
        >
          <HeaderMobileChatVisibility>{headerInner}</HeaderMobileChatVisibility>
        </Suspense>
      ) : (
        <header
          data-shell="storefront-header"
          className="sticky top-0 z-40 h-[var(--header-height)] border-b border-slate-200 bg-white"
        >
          {headerInner}
        </header>
      )}

      {showCategoryBar ? (
        <nav
          aria-label="Danh mục sản phẩm"
          className="hidden border-b border-slate-200 bg-white lg:block"
        >
          <Suspense fallback={<StaticCategorySubnavFallback />}>
            <HeaderCategorySubnav />
          </Suspense>
        </nav>
      ) : null}
    </>
  );
}
