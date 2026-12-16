import 'server-only';

import { and, eq, isNull, sql } from 'drizzle-orm';
import { db, type AppDatabase } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import {
  favorites,
  listingBundles,
  listings,
  meetupAppointments,
} from '@/db/schema';

export interface DashboardHubCountsDto {
  activeListingsCount: number;
  activeBundlesCount: number;
  activeApptsCount: number;
  savedCount: number;
}

export async function getDashboardHubCountsForUser(
  userId: string,
  database: AppDatabase = db
): Promise<DashboardHubCountsDto> {
  if (database === db) {
    await ensureDatabaseReady();
  }

  const [
    activeListingsRow,
    activeBundlesRow,
    activeApptsRow,
    savedCountRow,
  ] = await Promise.all([
    database
      .select({ count: sql<number>`count(*)::int` })
      .from(listings)
      .where(
        and(
          eq(listings.sellerId, userId),
          eq(listings.status, 'ACTIVE'),
          isNull(listings.deletedAt)
        )
      ),
    database
      .select({ count: sql<number>`count(*)::int` })
      .from(listingBundles)
      .where(
        and(
          eq(listingBundles.sellerId, userId),
          eq(listingBundles.status, 'ACTIVE')
        )
      ),
    database
      .select({ count: sql<number>`count(*)::int` })
      .from(meetupAppointments)
      .where(
        sql`(${meetupAppointments.buyerId} = ${userId} OR ${meetupAppointments.sellerId} = ${userId}) AND ${meetupAppointments.status} IN ('PENDING_ACCEPT', 'CONFIRMED_RESERVED')`
      ),
    database
      .select({ count: sql<number>`count(*)::int` })
      .from(favorites)
      .where(eq(favorites.userId, userId)),
  ]);

  return {
    activeListingsCount: Number(activeListingsRow[0]?.count ?? 0),
    activeBundlesCount: Number(activeBundlesRow[0]?.count ?? 0),
    activeApptsCount: Number(activeApptsRow[0]?.count ?? 0),
    savedCount: Number(savedCountRow[0]?.count ?? 0),
  };
}
