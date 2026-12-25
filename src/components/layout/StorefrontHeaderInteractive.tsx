'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { parseAsString, useQueryStates } from 'nuqs';
import { Heart } from 'lucide-react';
import { getLandmarkDistrictBySlug } from '@/lib/constants/hanoi-slug-map';
import {
  HANOI_CAMPUS_CLUSTERS,
  getCampusClusterByDistrict,
  getCampusClusterBySlug,
  type CampusClusterSlug,
  type HanoiDistrict,
} from '@/lib/constants/locations';
import { cn } from '@/lib/utils';
import { useSavedItems } from '@/components/shared/SavedItemsContext';
import { CampusClusterPicker } from '@/components/layout/CampusClusterPicker';
import {
  HEADER_SEARCH_PLACEHOLDER,
  HeaderQuickSearchCombobox,
} from '@/components/layout/HeaderQuickSearchCombobox';
import { HeaderCategorySubnav } from '@/components/layout/HeaderCategoryRail';

export { HEADER_SEARCH_PLACEHOLDER, HeaderCategorySubnav, CampusClusterPicker };

const CLUSTER_TO_BUNDLE_AREA: Partial<Record<CampusClusterSlug, string>> = {
  'bach-kinh-xay': 'bach-kinh-xay',
  'cau-giay': 'cau-giay',
  'hoa-lac': 'hoa-lac',
  'dong-da': 'dong-da',
  'thanh-xuan': 'thanh-xuan',
  'ha-dong': 'ha-dong',
  'gia-lam': 'gia-lam',
};

const CLUSTER_TO_BOOK_SWAP_UNI: Partial<Record<CampusClusterSlug, string>> = {
  'bach-kinh-xay': 'HUST',
  'hoa-lac': 'FPTU',
  'cau-giay': 'VNU',
  'dong-da': 'FTU',
  'ha-dong': 'PTIT',
  'thanh-xuan': 'VNU',
  'gia-lam': 'VNUA',
};

export function HeaderSavedHeartButton(): React.JSX.Element {
  const { savedCount } = useSavedItems();
  return (
    <Link
      href="/dashboard/saved"
      aria-label="Tin đã lưu"
      className="relative hidden h-10 w-10 items-center justify-center rounded-lg text-[#57534E] transition-colors hover:bg-[#F5F3EE] hover:text-[#1C1917] sm:inline-flex"
    >
      <Heart className="h-[18px] w-[18px]" strokeWidth={1.75} />
      {savedCount > 0 ? (
        <span className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#065F46] px-1 text-[10px] font-semibold text-white tabular-nums">
          {savedCount > 9 ? '9+' : savedCount}
        </span>
      ) : null}
    </Link>
  );
}

export function HeaderMobileChatVisibility({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const activeChatParam =
    searchParams.get('c') ??
    searchParams.get('conversationId') ??
    searchParams.get('listingId');
  const hideHeaderOnMobileChat =
    pathname === '/messages' && Boolean(activeChatParam);

  return (
    <header
      data-shell="storefront-header"
      className={cn(
        'sticky top-0 z-40 h-[var(--header-height)] border-b border-[#E7E5E0] bg-[#FAF9F6]/90 backdrop-blur-md',
        hideHeaderOnMobileChat && 'hidden md:block'
      )}
    >
      {children}
    </header>
  );
}

const headerLocationParsers = {
  q: parseAsString.withDefault(''),
  district: parseAsString.withDefault(''),
  landmark: parseAsString.withDefault(''),
  origin: parseAsString.withDefault(''),
  radius: parseAsString.withDefault(''),
  cluster: parseAsString.withDefault(''),
  sort: parseAsString.withDefault('newest'),
  cursor: parseAsString.withDefault(''),
};

export function HeaderLocationAndSearch(): React.JSX.Element {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [urlState, setUrlState] = useQueryStates(headerLocationParsers, {
    shallow: false,
    history: 'push',
  });

  const urlQuery = urlState.q || searchParams.get('q') || '';
  const urlDistrict = ((urlState.district || searchParams.get('district')) ||
    null) as HanoiDistrict | null;
  const urlLandmark =
    urlState.landmark ||
    urlState.origin ||
    searchParams.get('landmark') ||
    searchParams.get('origin') ||
    null;
  const urlRadius = urlState.radius || searchParams.get('radius') || null;
  const urlCluster = urlState.cluster || searchParams.get('cluster') || null;

  const derivedLandmarkDistrict = getLandmarkDistrictBySlug(urlLandmark);
  const effectiveDistrict = urlDistrict ?? derivedLandmarkDistrict;

  const activeCluster = urlCluster
    ? getCampusClusterBySlug(urlCluster)
    : effectiveDistrict
      ? getCampusClusterByDistrict(effectiveDistrict)
      : HANOI_CAMPUS_CLUSTERS[0]!;

  const [query, setQuery] = useState(urlQuery);
  const [areaOpen, setAreaOpen] = useState(false);

  useEffect(() => {
    setQuery(urlQuery);
  }, [urlQuery]);

  const handleSubmitSearch = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = query.trim();
    if (pathname === '/search') {
      void setUrlState({
        q: trimmed,
        cluster: '',
        origin: '',
        cursor: '',
      });
      return;
    }
    const qs = new URLSearchParams();
    if (trimmed) qs.set('q', trimmed);
    if (urlLandmark && !urlDistrict) {
      qs.set('landmark', urlLandmark);
      if (urlRadius) qs.set('radius', urlRadius);
    } else if (activeCluster.district) {
      qs.set('district', activeCluster.district);
    }
    router.push(qs.toString() ? `/search?${qs.toString()}` : '/search');
  };

  const handleSelectCluster = (slug: string) => {
    setAreaOpen(false);
    const chosen = getCampusClusterBySlug(slug);

    if (pathname === '/') {
      const qs = new URLSearchParams();
      if (chosen.slug !== 'all') qs.set('cluster', chosen.slug);
      const currentFilter = searchParams.get('filter');
      if (currentFilter) qs.set('filter', currentFilter);
      router.push(qs.toString() ? `/?${qs.toString()}` : '/');
      return;
    }

    if (pathname === '/search') {
      void setUrlState({
        district: chosen.district ?? '',
        landmark: '',
        origin: '',
        radius: '',
        cluster: '',
        cursor: '',
        sort: urlState.sort === 'nearest' ? 'newest' : urlState.sort,
        q: query.trim(),
      });
      return;
    }

    // Giữ nguyên trang hiện tại khi đang ở /wanted, /bundles hoặc /book-swap thay vì ép nhảy sang /search
    if (pathname === '/wanted') {
      const qs = new URLSearchParams(searchParams.toString());
      qs.delete('cursor');
      if (chosen.district) qs.set('district', chosen.district);
      else qs.delete('district');
      router.push(qs.toString() ? `/wanted?${qs.toString()}` : '/wanted');
      return;
    }

    if (pathname === '/bundles') {
      const qs = new URLSearchParams(searchParams.toString());
      const mappedArea = CLUSTER_TO_BUNDLE_AREA[chosen.slug];
      if (mappedArea) qs.set('area', mappedArea);
      else qs.delete('area');
      router.push(qs.toString() ? `/bundles?${qs.toString()}` : '/bundles');
      return;
    }

    if (pathname === '/book-swap') {
      const qs = new URLSearchParams(searchParams.toString());
      const mappedUni = CLUSTER_TO_BOOK_SWAP_UNI[chosen.slug];
      if (mappedUni) qs.set('uni', mappedUni);
      else qs.delete('uni');
      router.push(qs.toString() ? `/book-swap?${qs.toString()}` : '/book-swap');
      return;
    }

    const qs = new URLSearchParams(searchParams.toString());
    qs.delete('cursor');
    qs.delete('cluster');
    qs.delete('landmark');
    qs.delete('origin');
    qs.delete('radius');
    if (qs.get('sort') === 'nearest') qs.delete('sort');
    if (query.trim()) qs.set('q', query.trim());
    else qs.delete('q');
    if (chosen.district) qs.set('district', chosen.district);
    else qs.delete('district');
    router.push(qs.toString() ? `/search?${qs.toString()}` : '/search');
  };

  return (
    <>
      <CampusClusterPicker
        activeCluster={activeCluster}
        onSelectCluster={handleSelectCluster}
        open={areaOpen}
        onOpenChange={setAreaOpen}
      />
      <HeaderQuickSearchCombobox
        query={query}
        onQueryChange={setQuery}
        activeCluster={activeCluster}
        onSubmitSearch={handleSubmitSearch}
        onFocusBox={() => setAreaOpen(false)}
      />
    </>
  );
}
