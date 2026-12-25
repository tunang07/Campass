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
  HEADER_SEARCH_PLACEHOLDER,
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
      <div className="inline-flex h-10 shrink-0 items-center gap-1 rounded-lg border border-[#E7E5E0] bg-white px-2 text-xs font-medium text-[#1C1917] shadow-[0_1px_2px_rgba(28,25,23,0.04)] sm:gap-1.5 sm:px-3">
        <MapPin
          className="h-3.5 w-3.5 shrink-0 text-[#065F46]"
          strokeWidth={1.85}
        />
        <span className="max-w-[74px] truncate sm:max-w-[148px]">
          {defaultCluster.shortLabel}
        </span>
        <ChevronDown
          className="h-3.5 w-3.5 shrink-0 text-[#78716C]"
          strokeWidth={1.75}
        />
      </div>
      <div className="relative min-w-0 flex-1">
        <div className="relative flex items-center">
          <Search
            className="pointer-events-none absolute left-3 h-4 w-4 text-[#78716C]"
            strokeWidth={1.75}
          />
          <input
            type="search"
            readOnly
            placeholder={HEADER_SEARCH_PLACEHOLDER}
            aria-label="Tìm kiếm tin đăng trên CamPass"
            className="h-11 sm:h-10 w-full rounded-lg border border-[#E7E5E0] bg-white pl-9 pr-8 text-base sm:text-sm text-[#1C1917] shadow-[0_1px_2px_rgba(28,25,23,0.04)] placeholder:text-[#78716C]"
          />
        </div>
      </div>
    </>
  );
}

function StaticCategorySubnavFallback(): React.JSX.Element {
  return (
    <div className="mx-auto flex h-[var(--subnav-height)] max-w-7xl items-center gap-3 px-6 text-[13px]">
      <div className="relative flex h-full min-w-0 flex-1 items-center">
        <div className="no-scrollbar fade-edge-right flex h-full w-full items-center gap-1 overflow-x-auto pr-8">
          <Link
            href="/"
            className="relative flex h-full shrink-0 items-center whitespace-nowrap px-2.5 font-medium text-[#57534E] hover:text-[#1C1917]"
          >
            Tất cả
          </Link>
          {STOREFRONT_SUBNAV_CATEGORIES.map((cat) => (
            <Link
              key={cat.slug}
              href={`/search?category=${cat.slug}`}
              className="relative flex h-full shrink-0 items-center whitespace-nowrap px-2.5 font-medium text-[#57534E] hover:text-[#1C1917]"
            >
              {cat.name}
            </Link>
          ))}
        </div>
      </div>

      <span aria-hidden="true" className="h-5 w-px shrink-0 bg-[#E7E5E0]" />

      <div className="flex h-full shrink-0 items-center gap-1.5">
        <Link
          href="/book-swap"
          className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-transparent px-2.5 font-medium text-[#1C1917] hover:bg-[#F5F3EE] hover:text-[#065F46]"
        >
          <ArrowLeftRight
            className="h-3.5 w-3.5 shrink-0 text-[#065F46]"
            strokeWidth={1.75}
          />
          <span>Đổi sách</span>
        </Link>
        <Link
          href="/wanted"
          className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-transparent px-2.5 font-medium text-[#57534E] hover:bg-[#F5F3EE] hover:text-[#1C1917]"
        >
          <Megaphone className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
          <span>Cần tìm</span>
        </Link>
        <Link
          href="/bundles"
          className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-transparent px-2.5 font-medium text-[#1C1917] hover:bg-[#F5F3EE] hover:text-[#065F46]"
        >
          <PackageOpen
            className="h-3.5 w-3.5 shrink-0 text-[#065F46]"
            strokeWidth={1.75}
          />
          <span>Combo dọn phòng</span>
        </Link>
        <Link
          href="/search?giveaway=1"
          className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-transparent px-2.5 font-medium text-[#065F46] hover:bg-[#ECFDF5]/70"
        >
          <Gift className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
          <span>Góc tặng 0đ</span>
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
        aria-label="Trang chủ CamPass Hà Nội"
        className="flex shrink-0 items-center gap-2 focus-visible:outline-none"
      >
        <span className="flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-lg bg-[#065F46] text-sm font-bold text-white shadow-[0_1px_2px_rgba(28,25,23,0.06)]">
          C
        </span>
        <span className="hidden text-[16px] font-bold tracking-tight text-[#1C1917] sm:inline">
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
          className="hidden h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[#065F46] px-3.5 text-xs font-semibold text-white shadow-[0_1px_2px_rgba(28,25,23,0.06)] transition-colors hover:bg-[#047857] lg:inline-flex"
        >
          <Plus className="h-4 w-4" strokeWidth={2} />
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
              className="sticky top-0 z-40 h-[var(--header-height)] border-b border-[#E7E5E0] bg-[#FAF9F6]/90 backdrop-blur-md"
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
          className="sticky top-0 z-40 h-[var(--header-height)] border-b border-[#E7E5E0] bg-[#FAF9F6]/90 backdrop-blur-md"
        >
          {headerInner}
        </header>
      )}

      {showCategoryBar ? (
        <nav
          aria-label="Danh mục sản phẩm"
          className="hidden border-b border-[#E7E5E0] bg-[#FAF9F6] lg:block"
        >
          <Suspense fallback={<StaticCategorySubnavFallback />}>
            <HeaderCategorySubnav />
          </Suspense>
        </nav>
      ) : null}
    </>
  );
}
