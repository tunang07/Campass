import { desc, eq } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { WishlistManager } from '@/components/wishlist/WishlistManager';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import { listingWishlists } from '@/db/schema';
import {
  getAuthenticatedIdentity,
  getCurrentUserProfile,
} from '@/lib/auth/session';

export default async function DashboardWishlistPage(): Promise<React.JSX.Element> {
  const identity = await getAuthenticatedIdentity();
  if (!identity) {
    redirect('/login?next=/dashboard/wishlist');
  }

  const profile = await getCurrentUserProfile();
  if (!profile) {
    redirect('/onboarding');
  }

  await ensureDatabaseReady();
  const rows = await db
    .select()
    .from(listingWishlists)
    .where(eq(listingWishlists.userId, profile.id))
    .orderBy(desc(listingWishlists.createdAt));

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
      />
    </div>
  );
}
