import { redirect } from 'next/navigation';
import { WishlistManager } from '@/components/wishlist/WishlistManager';
import {
  getAuthenticatedIdentity,
  getCurrentUserProfile,
} from '@/lib/auth/session';
import {
  HANOI_DISTRICTS,
  type HanoiDistrict,
} from '@/lib/constants/hanoi';
import { listWishlistAlertsForUser } from '@/modules/wishlist';

function parseValidHanoiDistrict(
  raw: string | undefined
): '' | HanoiDistrict {
  if (!raw) return '';
  const trimmed = raw.trim();
  return (HANOI_DISTRICTS as readonly string[]).includes(trimmed)
    ? (trimmed as HanoiDistrict)
    : '';
}

export default async function DashboardWishlistPage({
  searchParams,
}: {
  searchParams: Promise<{
    district?: string;
    q?: string;
    keyword?: string;
    courseCode?: string;
    maxPrice?: string;
    tab?: string;
  }>;
}): Promise<React.JSX.Element> {
  const params = await searchParams;
  const validatedDistrict = parseValidHanoiDistrict(params.district);
  const initialKeyword = (params.q ?? params.keyword ?? '').trim().slice(0, 120);
  const initialCourseCode = (params.courseCode ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 24);
  const parsedMaxPriceNum =
    params.maxPrice && /^\d+$/.test(params.maxPrice.trim())
      ? Number(params.maxPrice.trim())
      : null;
  const initialMaxPrice =
    parsedMaxPriceNum !== null &&
    parsedMaxPriceNum >= 0 &&
    parsedMaxPriceNum <= 50_000_000
      ? String(parsedMaxPriceNum)
      : '';

  const hasAlertDeepLink = Boolean(
    validatedDistrict || initialKeyword || initialCourseCode || initialMaxPrice
  );
  const initialTab: 'hunt' | 'alerts' =
    params.tab === 'alerts'
      ? 'alerts'
      : params.tab === 'hunt'
        ? 'hunt'
        : hasAlertDeepLink
          ? 'alerts'
          : 'hunt';

  const identity = await getAuthenticatedIdentity();
  if (!identity) {
    const qs = new URLSearchParams();
    if (validatedDistrict) qs.set('district', validatedDistrict);
    if (initialKeyword) qs.set('q', initialKeyword);
    if (initialCourseCode) qs.set('courseCode', initialCourseCode);
    if (initialMaxPrice) qs.set('maxPrice', initialMaxPrice);
    if (params.tab === 'alerts' || params.tab === 'hunt') {
      qs.set('tab', params.tab);
    }
    const nextPath = qs.toString()
      ? `/dashboard/wishlist?${qs.toString()}`
      : '/dashboard/wishlist';
    redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  }

  const profile = await getCurrentUserProfile();
  if (!profile) {
    redirect('/onboarding');
  }

  const rows = await listWishlistAlertsForUser(profile.id);

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <WishlistManager
        items={rows.map((r) => ({
          id: r.id,
          keyword: r.keyword,
          courseCode: r.courseCode,
          district: r.district,
          maxPriceVnd: r.maxPriceVnd,
          lastNotifiedAt: r.lastNotifiedAt
            ? r.lastNotifiedAt.toISOString()
            : null,
        }))}
        initialPrefill={{
          keyword: initialKeyword,
          courseCode: initialCourseCode,
          district: validatedDistrict,
          maxPrice: initialMaxPrice,
          tab: initialTab,
        }}
      />
    </div>
  );
}
