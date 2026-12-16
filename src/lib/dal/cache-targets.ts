import 'server-only';

import { eq } from 'drizzle-orm';
import { db, type AppDatabase } from '@/db';
import {
  listingBundles,
  listings,
  meetupAppointments,
  users,
} from '@/db/schema';
import { captureServerException } from '@/lib/telemetry';

export interface ResolvedListingCacheTarget {
  listingSlug: string | null;
  bundleSlug: string | null;
  sellerUsername: string | null;
}

export interface ResolvedAppointmentCacheTarget {
  listingSlug: string | null;
  bundleSlug: string | null;
  sellerUsername: string | null;
  buyerUsername: string | null;
}

export async function resolveListingCacheTarget(
  listingId: string,
  database: AppDatabase = db
): Promise<ResolvedListingCacheTarget> {
  try {
    const rows = await database
      .select({
        listingSlug: listings.slug,
        bundleSlug: listingBundles.slug,
        sellerUsername: users.username,
      })
      .from(listings)
      .leftJoin(users, eq(listings.sellerId, users.id))
      .leftJoin(listingBundles, eq(listings.bundleId, listingBundles.id))
      .where(eq(listings.id, listingId))
      .limit(1);

    const row = rows[0];
    return {
      listingSlug: row?.listingSlug ?? null,
      bundleSlug: row?.bundleSlug ?? null,
      sellerUsername: row?.sellerUsername ?? null,
    };
  } catch (err) {
    captureServerException(err, {
      action: 'cache_targets.resolve_listing',
      stage: 'resolve_cache_target',
      extra: { listingId },
    });
    return { listingSlug: null, bundleSlug: null, sellerUsername: null };
  }
}

export async function resolveBundleCacheTarget(
  bundleId: string,
  database: AppDatabase = db
): Promise<{ bundleSlug: string | null; sellerUsername: string | null }> {
  try {
    const rows = await database
      .select({
        bundleSlug: listingBundles.slug,
        sellerUsername: users.username,
      })
      .from(listingBundles)
      .leftJoin(users, eq(listingBundles.sellerId, users.id))
      .where(eq(listingBundles.id, bundleId))
      .limit(1);

    const row = rows[0];
    return {
      bundleSlug: row?.bundleSlug ?? null,
      sellerUsername: row?.sellerUsername ?? null,
    };
  } catch (err) {
    captureServerException(err, {
      action: 'cache_targets.resolve_bundle',
      stage: 'resolve_cache_target',
      extra: { bundleId },
    });
    return { bundleSlug: null, sellerUsername: null };
  }
}

export async function resolveAppointmentCacheTarget(
  appointmentId: string,
  database: AppDatabase = db
): Promise<ResolvedAppointmentCacheTarget> {
  try {
    const rows = await database
      .select({
        listingSlug: listings.slug,
        bundleSlug: listingBundles.slug,
        sellerId: meetupAppointments.sellerId,
        buyerId: meetupAppointments.buyerId,
      })
      .from(meetupAppointments)
      .leftJoin(listings, eq(meetupAppointments.listingId, listings.id))
      .leftJoin(listingBundles, eq(listings.bundleId, listingBundles.id))
      .where(eq(meetupAppointments.id, appointmentId))
      .limit(1);

    const row = rows[0];
    if (!row) {
      return {
        listingSlug: null,
        bundleSlug: null,
        sellerUsername: null,
        buyerUsername: null,
      };
    }

    const [sellerRow, buyerRow] = await Promise.all([
      database
        .select({ username: users.username })
        .from(users)
        .where(eq(users.id, row.sellerId))
        .limit(1),
      database
        .select({ username: users.username })
        .from(users)
        .where(eq(users.id, row.buyerId))
        .limit(1),
    ]);

    return {
      listingSlug: row.listingSlug ?? null,
      bundleSlug: row.bundleSlug ?? null,
      sellerUsername: sellerRow[0]?.username ?? null,
      buyerUsername: buyerRow[0]?.username ?? null,
    };
  } catch (err) {
    captureServerException(err, {
      action: 'cache_targets.resolve_appointment',
      stage: 'resolve_cache_target',
      extra: { appointmentId },
    });
    return {
      listingSlug: null,
      bundleSlug: null,
      sellerUsername: null,
      buyerUsername: null,
    };
  }
}

export async function resolveUsernameByUserId(
  userId: string,
  database: AppDatabase = db
): Promise<string | null> {
  try {
    const rows = await database
      .select({ username: users.username })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    return rows[0]?.username ?? null;
  } catch (err) {
    captureServerException(err, {
      action: 'cache_targets.resolve_username',
      stage: 'resolve_cache_target',
      extra: { userId },
    });
    return null;
  }
}
