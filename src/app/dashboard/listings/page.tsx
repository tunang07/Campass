import { and, desc, eq, isNull } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { MyListingsManager } from '@/components/listings/MyListingsManager';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import { listings } from '@/db/schema';
import {
  getAuthenticatedIdentity,
  getCurrentUserProfile,
} from '@/lib/auth/session';
import { getEnv } from '@/lib/env';

export default async function DashboardListingsPage(): Promise<React.JSX.Element> {
  const identity = await getAuthenticatedIdentity();
  if (!identity) {
    redirect('/login?next=/dashboard/listings');
  }

  const profile = await getCurrentUserProfile();
  if (!profile) {
    redirect('/onboarding');
  }

  await ensureDatabaseReady();

  const rows = await db
    .select()
    .from(listings)
    .where(and(eq(listings.sellerId, profile.id), isNull(listings.deletedAt)))
    .orderBy(desc(listings.createdAt));

  const env = getEnv();

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <MyListingsManager
        camcoinEconomyEnabled={env.ENABLE_CAMCOIN_ECONOMY}
        items={rows.map((r) => ({
          id: r.id,
          slug: r.slug,
          title: r.title,
          priceVnd: r.priceVnd,
          isGiveaway: r.isGiveaway,
          status: r.status,
          hanoiDistrict: r.hanoiDistrict,
          boostedUntil: r.boostedUntil ? r.boostedUntil.toISOString() : null,
          createdAt: r.createdAt.toISOString(),
        }))}
      />
    </div>
  );
}
