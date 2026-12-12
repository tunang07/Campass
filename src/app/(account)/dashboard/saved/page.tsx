import React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { ArrowLeft, Heart } from 'lucide-react';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import {
  categories,
  favorites,
  hanoiLandmarks,
  listings,
  users,
} from '@/db/schema';
import { isDalAuthorizationError, requireUser } from '@/lib/dal/auth';
import type { ListingCardDto } from '@/services/search.service';
import { SavedListingsGroupedView } from '@/components/wishlist/SavedListingsGroupedView';
import { Button } from '@/components/ui/button';

export default async function SavedListingsPage(): Promise<React.JSX.Element> {
  let profile: Awaited<ReturnType<typeof requireUser>>;
  try {
    profile = await requireUser();
  } catch (error) {
    if (isDalAuthorizationError(error) && error.code === 'ONBOARDING_REQUIRED') {
      redirect('/onboarding');
    }
    redirect('/login?next=/dashboard/saved');
  }

  await ensureDatabaseReady();

  const rows = await db
    .select({
      id: listings.id,
      slug: listings.slug,
      sellerId: listings.sellerId,
      bundleId: listings.bundleId,
      title: listings.title,
      description: listings.description,
      priceVnd: listings.priceVnd,
      originalPriceVnd: listings.originalPriceVnd,
      isGiveaway: listings.isGiveaway,
      isNegotiable: listings.isNegotiable,
      condition: listings.condition,
      status: listings.status,
      hanoiDistrict: listings.hanoiDistrict,
      academicMeta: listings.academicMeta,
      meetupNote: listings.meetupNote,
      images: listings.images,
      boostedUntil: listings.boostedUntil,
      createdAt: listings.createdAt,
      categoryName: categories.name,
      categorySlug: categories.slug,
      requiresAdult18Plus: categories.requiresAdult18Plus,
      landmarkId: hanoiLandmarks.id,
      landmarkName: hanoiLandmarks.name,
      landmarkShortName: hanoiLandmarks.shortName,
      landmarkSafeHint: hanoiLandmarks.safeSpotHint,
      landmarkIsMinorSafe: hanoiLandmarks.isMinorSafeSpot,
      sellerUsername: users.username,
      sellerFullName: users.fullName,
      sellerIsEduVerified: users.isEduVerified,
      sellerTrustScore: users.trustScore,
    })
    .from(favorites)
    .innerJoin(listings, eq(favorites.listingId, listings.id))
    .innerJoin(users, eq(listings.sellerId, users.id))
    .innerJoin(categories, eq(listings.categoryId, categories.id))
    .innerJoin(hanoiLandmarks, eq(listings.landmarkId, hanoiLandmarks.id))
    .where(and(eq(favorites.userId, profile.id), isNull(listings.deletedAt)))
    .orderBy(desc(favorites.createdAt));

  const nowMs = Date.now();
  const savedItems: ListingCardDto[] = rows.map((r) => ({
    ...r,
    isBoosted: Boolean(r.boostedUntil && r.boostedUntil.getTime() > nowMs),
  }));

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-zinc-900">
            Tin đã lưu ({savedItems.length})
          </h1>
          <p className="text-xs text-zinc-500">
            Tự động gom theo từng người bán giúp bạn hẹn xem nhiều món trong 1 lượt.
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link href="/dashboard">
            <ArrowLeft className="h-4 w-4" />
            Tổng quan tài khoản
          </Link>
        </Button>
      </div>

      {savedItems.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-zinc-200 bg-white p-10 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-zinc-100 text-zinc-400">
            <Heart className="h-5 w-5" />
          </span>
          <div className="space-y-1">
            <p className="text-sm font-semibold text-zinc-900">
              Bạn chưa lưu tin đăng nào
            </p>
            <p className="text-xs text-zinc-500">
              Bấm biểu tượng trái tim trên bất kỳ thẻ sản phẩm nào để theo dõi lại sau.
            </p>
          </div>
          <Button asChild size="sm">
            <Link href="/search">Khám phá tin đăng</Link>
          </Button>
        </div>
      ) : (
        <SavedListingsGroupedView items={savedItems} />
      )}
    </div>
  );
}
