import { and, desc, eq, isNull } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { MyListingsManager } from '@/components/listings/MyListingsManager';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import { listings } from '@/db/schema';
import { isDalAuthorizationError, requireUser } from '@/lib/dal/auth';

export default async function DashboardListingsPage(): Promise<React.JSX.Element> {
  let profile: Awaited<ReturnType<typeof requireUser>>;
  try {
    profile = await requireUser();
  } catch (error) {
    if (isDalAuthorizationError(error) && error.code === 'ONBOARDING_REQUIRED') {
      redirect('/onboarding');
    }
    redirect('/login?next=/dashboard/listings');
  }

  await ensureDatabaseReady();

  const rows = await db
    .select()
    .from(listings)
    .where(and(eq(listings.sellerId, profile.id), isNull(listings.deletedAt)))
    .orderBy(desc(listings.createdAt));

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6">
      <MyListingsManager
        camcoinBalance={profile.camcoinBalance}
        camcoinStaked={profile.camcoinStaked}
        items={rows.map((r) => ({
          id: r.id,
          slug: r.slug,
          title: r.title,
          priceVnd: r.priceVnd,
          isGiveaway: r.isGiveaway,
          status: r.status,
          hanoiDistrict: r.hanoiDistrict,
          coverImageUrl: r.images[0]?.url ?? null,
          viewsCount: r.viewsCount,
          favoritesCount: r.favoritesCount,
          boostedUntil: r.boostedUntil ? r.boostedUntil.toISOString() : null,
          createdAt: r.createdAt.toISOString(),
        }))}
      />
    </div>
  );
}
