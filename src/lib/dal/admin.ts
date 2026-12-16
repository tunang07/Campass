import 'server-only';

import {
  and,
  asc,
  desc,
  eq,
  ilike,
  inArray,
  isNull,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db, extractQueryRows, isPgliteUrl, type AppDatabase } from '@/db';
import {
  camcoinLedgerEntries,
  hanoiLandmarks,
  listingBundles,
  listings,
  meetupAppointments,
  reports,
  users,
} from '@/db/schema';
import { evaluateDynamicAgeTier } from '@/lib/age-guard';
import { requireRole, type DalAuthContextOptions } from '@/lib/dal/auth';
import type {
  AdminBundleRow,
  AdminBundlesQueryParams,
  AdminLedgerEntryRow,
  AdminListingRow,
  AdminListingsQueryParams,
  AdminModerationEntry,
  AdminNoShowAppointment,
  AdminOverviewData,
  AdminPage,
  AdminSafeSpotRow,
  AdminSafeSpotsQueryParams,
  AdminSellerProfile,
  AdminShellSummary,
  AdminStaffRole,
  AdminSystemHealth,
  AdminUrgentReport,
  AdminUserRow,
  AdminUsersQueryParams,
  DistrictAnalyticsRow,
  LandmarkAnalyticsRow,
} from '@/lib/dal/admin-types';
import {
  getDailyEmailQuotaStatus,
  getRecentEmailDeliveryLogs,
} from '@/lib/email';
import { getEnv } from '@/lib/env';
import {
  escapeSqlLikeToken,
  tokenizeVietnameseSearchQuery,
} from '@/lib/search/normalize-vi';

/**
 * ADMIN DAL — Lớp 2 Defense-in-Depth.
 *
 * - MỌI hàm export đều TỰ gọi `requireRole(['ADMIN', 'MODERATOR'])` (không dựa vào `admin/layout.tsx`).
 * - Chỉ dùng explicit column select: KHÔNG BAO GIỜ đọc `phoneEncrypted`, `handoverPinEncrypted`, `otpHash`.
 * - Mọi DTO trả về là kiểu thuần JSON, an toàn truyền xuống RSC props.
 */

const STAFF_ROLES = ['ADMIN', 'MODERATOR'] as const;
const FLAGGED_LISTING_STATUSES = ['PENDING_REVIEW', 'HIDDEN_REPORTED'] as const;
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 50;

async function authorizeStaff(options?: DalAuthContextOptions) {
  const staff = await requireRole(STAFF_ROLES, options);
  const database = options?.database ?? db;
  if (database === db) {
    await ensureDatabaseReady();
  }
  return { staff, database };
}

function clampPagination(params: { page?: number; pageSize?: number }): {
  page: number;
  pageSize: number;
} {
  const rawPage = Number.isFinite(params.page) ? Math.trunc(params.page ?? 1) : 1;
  const rawSize = Number.isFinite(params.pageSize)
    ? Math.trunc(params.pageSize ?? DEFAULT_PAGE_SIZE)
    : DEFAULT_PAGE_SIZE;
  return {
    page: Math.max(1, rawPage),
    pageSize: Math.min(MAX_PAGE_SIZE, Math.max(1, rawSize)),
  };
}

function buildPage<T>(
  items: T[],
  totalCount: number,
  page: number,
  pageSize: number
): AdminPage<T> {
  return {
    items,
    page,
    pageSize,
    totalCount,
    totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
  };
}

function likePattern(raw: string): string {
  return `%${escapeSqlLikeToken(raw.trim())}%`;
}

export function resolveAdminDbEngine(): 'SUPABASE_POSTGRES' | 'LOCAL_PGLITE' {
  return isPgliteUrl(getEnv().DATABASE_URL) ? 'LOCAL_PGLITE' : 'SUPABASE_POSTGRES';
}

/* -------------------------------------------------------------------------- */
/* Shell summary                                                              */
/* -------------------------------------------------------------------------- */

interface CountsRow extends Record<string, unknown> {
  open_reports: number;
  flagged_listings: number;
  pending_distinct: number;
}

async function loadModerationCounts(database: AppDatabase) {
  const rows = extractQueryRows<CountsRow>(
    await database.execute(sql`
      SELECT
        (SELECT count(*)::int FROM reports WHERE status = 'OPEN') AS open_reports,
        (SELECT count(*)::int FROM listings
          WHERE deleted_at IS NULL AND status IN ('PENDING_REVIEW', 'HIDDEN_REPORTED')) AS flagged_listings,
        (SELECT count(*)::int FROM (
          SELECT id AS listing_id FROM listings
            WHERE deleted_at IS NULL AND status IN ('PENDING_REVIEW', 'HIDDEN_REPORTED')
          UNION
          SELECT r.listing_id FROM reports r
            JOIN listings l ON l.id = r.listing_id
            WHERE r.status = 'OPEN' AND l.deleted_at IS NULL
        ) pending) AS pending_distinct
    `)
  );
  const row = rows[0];
  return {
    openReportsCount: Number(row?.open_reports ?? 0),
    flaggedListingsCount: Number(row?.flagged_listings ?? 0),
    pendingModerationCount: Number(row?.pending_distinct ?? 0),
  };
}

export async function getAdminShellSummary(
  options?: DalAuthContextOptions
): Promise<AdminShellSummary> {
  const { staff, database } = await authorizeStaff(options);
  const counts = await loadModerationCounts(database);

  return {
    staff: {
      id: staff.id,
      username: staff.username,
      fullName: staff.fullName,
      role: staff.role as AdminStaffRole,
    },
    ...counts,
    dbEngine: resolveAdminDbEngine(),
    emailMode: getEnv().EMAIL_MODE,
  };
}

/* -------------------------------------------------------------------------- */
/* Overview                                                                   */
/* -------------------------------------------------------------------------- */

async function countRows(
  query: Promise<Array<{ count: number }>>
): Promise<number> {
  const rows = await query;
  return Number(rows[0]?.count ?? 0);
}

export async function getAdminOverviewData(
  options?: DalAuthContextOptions
): Promise<AdminOverviewData> {
  const { database } = await authorizeStaff(options);
  const buyer = alias(users, 'buyer_user');
  const seller = alias(users, 'seller_user');
  const noShowReporter = alias(users, 'no_show_reporter_user');
  const reporter = alias(users, 'reporter_user');
  const countExpr = sql<number>`count(*)::int`;

  const [
    activeListingsCount,
    completedAppointmentsCount,
    noShowAppointmentsCount,
    eduVerifiedUsersCount,
    totalUsersCount,
    moderationCounts,
    urgentReportRows,
    noShowRows,
    rawDistrict,
    rawLandmark,
  ] = await Promise.all([
    countRows(
      database
        .select({ count: countExpr })
        .from(listings)
        .where(and(eq(listings.status, 'ACTIVE'), isNull(listings.deletedAt)))
    ),
    countRows(
      database
        .select({ count: countExpr })
        .from(meetupAppointments)
        .where(eq(meetupAppointments.status, 'COMPLETED_PASSED'))
    ),
    countRows(
      database
        .select({ count: countExpr })
        .from(meetupAppointments)
        .where(eq(meetupAppointments.status, 'NO_SHOW_FLAGGED'))
    ),
    countRows(
      database
        .select({ count: countExpr })
        .from(users)
        .where(and(eq(users.isEduVerified, true), isNull(users.deletedAt)))
    ),
    countRows(
      database.select({ count: countExpr }).from(users).where(isNull(users.deletedAt))
    ),
    loadModerationCounts(database),
    database
      .select({
        id: reports.id,
        listingId: reports.listingId,
        reason: reports.reason,
        createdAt: reports.createdAt,
        listingTitle: listings.title,
        listingStatus: listings.status,
        reporterUsername: reporter.username,
      })
      .from(reports)
      .innerJoin(listings, eq(reports.listingId, listings.id))
      .innerJoin(reporter, eq(reports.reporterId, reporter.id))
      .where(eq(reports.status, 'OPEN'))
      .orderBy(desc(reports.createdAt))
      .limit(8),
    database
      .select({
        id: meetupAppointments.id,
        appointmentCode: meetupAppointments.appointmentCode,
        meetupScheduledAt: meetupAppointments.meetupScheduledAt,
        listingTitle: listings.title,
        listingSlug: listings.slug,
        landmarkShortName: hanoiLandmarks.shortName,
        buyerUsername: buyer.username,
        sellerUsername: seller.username,
        noShowReportedByUsername: noShowReporter.username,
      })
      .from(meetupAppointments)
      .innerJoin(listings, eq(meetupAppointments.listingId, listings.id))
      .innerJoin(
        hanoiLandmarks,
        eq(meetupAppointments.meetupLandmarkId, hanoiLandmarks.id)
      )
      .innerJoin(buyer, eq(meetupAppointments.buyerId, buyer.id))
      .innerJoin(seller, eq(meetupAppointments.sellerId, seller.id))
      .leftJoin(
        noShowReporter,
        eq(meetupAppointments.noShowReportedBy, noShowReporter.id)
      )
      .where(eq(meetupAppointments.status, 'NO_SHOW_FLAGGED'))
      .orderBy(desc(meetupAppointments.meetupScheduledAt))
      .limit(10),
    database.execute(sql`SELECT * FROM public.vw_analytics_by_district`),
    database.execute(sql`SELECT * FROM public.vw_analytics_by_landmark LIMIT 15`),
  ]);

  const urgentReports: AdminUrgentReport[] = urgentReportRows.map((row) => ({
    id: row.id,
    listingId: row.listingId,
    listingTitle: row.listingTitle,
    listingStatus: row.listingStatus,
    reason: row.reason,
    reporterUsername: row.reporterUsername,
    createdAtIso: row.createdAt.toISOString(),
  }));

  const noShowAppointments: AdminNoShowAppointment[] = noShowRows.map((row) => ({
    id: row.id,
    appointmentCode: row.appointmentCode,
    listingTitle: row.listingTitle,
    listingSlug: row.listingSlug,
    landmarkShortName: row.landmarkShortName,
    buyerUsername: row.buyerUsername,
    sellerUsername: row.sellerUsername,
    meetupScheduledAtIso: row.meetupScheduledAt.toISOString(),
    noShowReportedByUsername: row.noShowReportedByUsername,
  }));

  return {
    kpis: {
      activeListingsCount,
      openReportsCount: moderationCounts.openReportsCount,
      flaggedListingsCount: moderationCounts.flaggedListingsCount,
      completedAppointmentsCount,
      noShowAppointmentsCount,
      eduVerifiedUsersCount,
      totalUsersCount,
    },
    urgentReports,
    noShowAppointments,
    districtAnalytics: extractQueryRows<DistrictAnalyticsRow>(rawDistrict),
    landmarkAnalytics: extractQueryRows<LandmarkAnalyticsRow>(rawLandmark),
  };
}

export async function getAdminSystemHealth(
  options?: DalAuthContextOptions
): Promise<AdminSystemHealth> {
  const { database } = await authorizeStaff(options);
  const env = getEnv();
  const quota = await getDailyEmailQuotaStatus(database);

  return {
    dbEngine: resolveAdminDbEngine(),
    emailMode: env.EMAIL_MODE,
    senderEmail: env.BREVO_SENDER_EMAIL,
    supportEmail: env.NEXT_PUBLIC_SUPPORT_EMAIL,
    resendFailoverConfigured: env.RESEND_API_KEY.trim().length > 0,
    wishlistEmailsEnabled: env.ENABLE_WISHLIST_EMAILS,
    quota: {
      usedToday: quota.usedToday,
      brevoFreeLimit: quota.brevoFreeLimit,
      remainingForOtp: quota.remainingForOtp,
    },
    recentLogs: getRecentEmailDeliveryLogs()
      .slice(0, 20)
      .map((log) => ({
        timestamp: String(log.timestamp),
        tag: log.tag,
        recipientDomain: log.recipientDomain,
        status: log.status,
        attempts: log.attempts,
        durationMs: log.durationMs,
      })),
  };
}

/* -------------------------------------------------------------------------- */
/* Moderation queue (Tab 1)                                                   */
/* -------------------------------------------------------------------------- */

const DEFAULT_MODERATION_QUEUE_LIMIT = 100;
const MAX_MODERATION_QUEUE_LIMIT = 250;

export interface AdminModerationQueueOptions extends DalAuthContextOptions {
  limit?: number;
}

export async function getAdminModerationQueue(
  options?: AdminModerationQueueOptions
): Promise<AdminModerationEntry[]> {
  const { database } = await authorizeStaff(options);
  const reporter = alias(users, 'reporter_user');
  const rawLimit = options?.limit;
  const effectiveLimit =
    typeof rawLimit === 'number' && Number.isFinite(rawLimit)
      ? Math.min(MAX_MODERATION_QUEUE_LIMIT, Math.max(1, Math.trunc(rawLimit)))
      : DEFAULT_MODERATION_QUEUE_LIMIT;

  const [flaggedIdRows, openReportRows] = await Promise.all([
    database
      .select({ id: listings.id })
      .from(listings)
      .where(
        and(
          isNull(listings.deletedAt),
          inArray(listings.status, [...FLAGGED_LISTING_STATUSES])
        )
      )
      .orderBy(
        sql`CASE WHEN ${listings.status} = 'HIDDEN_REPORTED' THEN 0 ELSE 1 END`,
        desc(listings.updatedAt)
      )
      .limit(effectiveLimit),
    database
      .select({
        id: reports.id,
        listingId: reports.listingId,
        reason: reports.reason,
        detail: reports.detail,
        createdAt: reports.createdAt,
        reporterUsername: reporter.username,
      })
      .from(reports)
      .innerJoin(reporter, eq(reports.reporterId, reporter.id))
      .where(eq(reports.status, 'OPEN'))
      .orderBy(desc(reports.createdAt))
      .limit(effectiveLimit),
  ]);

  const listingIds = Array.from(
    new Set([
      ...flaggedIdRows.map((row) => row.id),
      ...openReportRows.map((row) => row.listingId),
    ])
  ).slice(0, effectiveLimit);
  if (listingIds.length === 0) {
    return [];
  }

  const listingRows = await database
    .select({
      id: listings.id,
      slug: listings.slug,
      title: listings.title,
      description: listings.description,
      images: listings.images,
      status: listings.status,
      priceVnd: listings.priceVnd,
      isGiveaway: listings.isGiveaway,
      hanoiDistrict: listings.hanoiDistrict,
      createdAt: listings.createdAt,
      updatedAt: listings.updatedAt,
      sellerId: users.id,
      sellerUsername: users.username,
      sellerFullName: users.fullName,
      sellerRole: users.role,
      sellerTrustScore: users.trustScore,
      sellerNoShowFlags: users.noShowFlags,
      sellerIsBanned: users.isBanned,
      sellerIsEduVerified: users.isEduVerified,
    })
    .from(listings)
    .innerJoin(users, eq(listings.sellerId, users.id))
    .where(and(inArray(listings.id, listingIds), isNull(listings.deletedAt)))
    .limit(effectiveLimit);

  const sellerIds = Array.from(new Set(listingRows.map((row) => row.sellerId)));

  const [sellerOpenReports, sellerRemovedListings] = await Promise.all([
    database
      .select({
        sellerId: listings.sellerId,
        count: sql<number>`count(*)::int`,
      })
      .from(reports)
      .innerJoin(listings, eq(reports.listingId, listings.id))
      .where(and(eq(reports.status, 'OPEN'), inArray(listings.sellerId, sellerIds)))
      .groupBy(listings.sellerId),
    database
      .select({
        sellerId: listings.sellerId,
        count: sql<number>`count(*)::int`,
      })
      .from(listings)
      .where(and(eq(listings.status, 'REMOVED'), inArray(listings.sellerId, sellerIds)))
      .groupBy(listings.sellerId),
  ]);

  const openReportsBySeller = new Map(
    sellerOpenReports.map((row) => [row.sellerId, Number(row.count)])
  );
  const removedBySeller = new Map(
    sellerRemovedListings.map((row) => [row.sellerId, Number(row.count)])
  );

  const reportsByListing = new Map<string, AdminModerationEntry['reports']>();
  for (const row of openReportRows) {
    const bucket = reportsByListing.get(row.listingId) ?? [];
    bucket.push({
      id: row.id,
      reason: row.reason,
      detail: row.detail,
      reporterUsername: row.reporterUsername,
      createdAtIso: row.createdAt.toISOString(),
    });
    reportsByListing.set(row.listingId, bucket);
  }

  const sortedRows = [...listingRows].sort((a, b) => {
    const aHidden = a.status === 'HIDDEN_REPORTED' ? 0 : 1;
    const bHidden = b.status === 'HIDDEN_REPORTED' ? 0 : 1;
    if (aHidden !== bHidden) {
      return aHidden - bHidden;
    }
    return b.updatedAt.getTime() - a.updatedAt.getTime();
  });

  return sortedRows.map((row): AdminModerationEntry => {
    const seller: AdminSellerProfile = {
      id: row.sellerId,
      username: row.sellerUsername,
      fullName: row.sellerFullName,
      role: row.sellerRole,
      trustScore: row.sellerTrustScore,
      noShowFlags: row.sellerNoShowFlags,
      isBanned: row.sellerIsBanned,
      isEduVerified: row.sellerIsEduVerified,
      openReportsCount: openReportsBySeller.get(row.sellerId) ?? 0,
      removedListingsCount: removedBySeller.get(row.sellerId) ?? 0,
    };
    return {
      listingId: row.id,
      slug: row.slug,
      title: row.title,
      description: row.description,
      images: row.images,
      status: row.status,
      priceVnd: row.priceVnd,
      isGiveaway: row.isGiveaway,
      hanoiDistrict: row.hanoiDistrict,
      createdAtIso: row.createdAt.toISOString(),
      seller,
      reports: reportsByListing.get(row.id) ?? [],
    };
  });
}

/* -------------------------------------------------------------------------- */
/* Listings & Bundles management (Tab 2)                                      */
/* -------------------------------------------------------------------------- */

export async function getAdminListingsPage(
  params: AdminListingsQueryParams,
  options?: DalAuthContextOptions
): Promise<AdminPage<AdminListingRow>> {
  const { database } = await authorizeStaff(options);
  const { page, pageSize } = clampPagination(params);

  const conditions: SQL[] = [];
  const tokens = tokenizeVietnameseSearchQuery(params.q ?? '');
  if (tokens.length > 0) {
    const tokenMatch = and(
      ...tokens.map(
        (token) => sql`${listings.searchText} ILIKE ${likePattern(token)}`
      )
    );
    const usernameMatch = ilike(users.username, likePattern(params.q ?? ''));
    const searchCond = tokenMatch ? or(tokenMatch, usernameMatch) : usernameMatch;
    if (searchCond) {
      conditions.push(searchCond);
    }
  }
  if (params.status && params.status !== 'ALL') {
    conditions.push(eq(listings.status, params.status));
  }
  if (params.district && params.district !== 'ALL') {
    conditions.push(eq(listings.hanoiDistrict, params.district));
  }
  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [rows, totalRows] = await Promise.all([
    database
      .select({
        id: listings.id,
        slug: listings.slug,
        title: listings.title,
        status: listings.status,
        priceVnd: listings.priceVnd,
        isGiveaway: listings.isGiveaway,
        hanoiDistrict: listings.hanoiDistrict,
        createdAt: listings.createdAt,
        sellerId: users.id,
        sellerUsername: users.username,
        openReportsCount: sql<number>`(
          SELECT count(*)::int FROM reports r
          WHERE r.listing_id = ${listings.id} AND r.status = 'OPEN'
        )`,
      })
      .from(listings)
      .innerJoin(users, eq(listings.sellerId, users.id))
      .where(whereClause)
      .orderBy(desc(listings.createdAt), asc(listings.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    database
      .select({ count: sql<number>`count(*)::int` })
      .from(listings)
      .innerJoin(users, eq(listings.sellerId, users.id))
      .where(whereClause),
  ]);

  return buildPage(
    rows.map(
      (row): AdminListingRow => ({
        id: row.id,
        slug: row.slug,
        title: row.title,
        status: row.status,
        priceVnd: row.priceVnd,
        isGiveaway: row.isGiveaway,
        hanoiDistrict: row.hanoiDistrict,
        createdAtIso: row.createdAt.toISOString(),
        sellerId: row.sellerId,
        sellerUsername: row.sellerUsername,
        openReportsCount: Number(row.openReportsCount),
      })
    ),
    Number(totalRows[0]?.count ?? 0),
    page,
    pageSize
  );
}

export async function getAdminBundlesPage(
  params: AdminBundlesQueryParams,
  options?: DalAuthContextOptions
): Promise<AdminPage<AdminBundleRow>> {
  const { database } = await authorizeStaff(options);
  const { page, pageSize } = clampPagination(params);

  const conditions: SQL[] = [];
  const q = (params.q ?? '').trim();
  if (q.length > 0) {
    const searchCond = or(
      ilike(listingBundles.title, likePattern(q)),
      ilike(users.username, likePattern(q))
    );
    if (searchCond) {
      conditions.push(searchCond);
    }
  }
  if (params.status && params.status !== 'ALL') {
    conditions.push(eq(listingBundles.status, params.status));
  }
  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [rows, totalRows] = await Promise.all([
    database
      .select({
        id: listingBundles.id,
        slug: listingBundles.slug,
        title: listingBundles.title,
        status: listingBundles.status,
        hanoiDistrict: listingBundles.hanoiDistrict,
        moveOutDeadline: listingBundles.moveOutDeadline,
        createdAt: listingBundles.createdAt,
        sellerId: users.id,
        sellerUsername: users.username,
        totalItemsCount: sql<number>`(
          SELECT count(*)::int FROM listings l
          WHERE l.bundle_id = ${listingBundles.id} AND l.deleted_at IS NULL
        )`,
        remainingActiveCount: sql<number>`(
          SELECT count(*)::int FROM listings l
          WHERE l.bundle_id = ${listingBundles.id}
            AND l.deleted_at IS NULL AND l.status = 'ACTIVE'
        )`,
      })
      .from(listingBundles)
      .innerJoin(users, eq(listingBundles.sellerId, users.id))
      .where(whereClause)
      .orderBy(desc(listingBundles.createdAt), asc(listingBundles.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    database
      .select({ count: sql<number>`count(*)::int` })
      .from(listingBundles)
      .innerJoin(users, eq(listingBundles.sellerId, users.id))
      .where(whereClause),
  ]);

  return buildPage(
    rows.map(
      (row): AdminBundleRow => ({
        id: row.id,
        slug: row.slug,
        title: row.title,
        status: row.status,
        hanoiDistrict: row.hanoiDistrict,
        moveOutDeadlineIso: row.moveOutDeadline.toISOString(),
        createdAtIso: row.createdAt.toISOString(),
        sellerId: row.sellerId,
        sellerUsername: row.sellerUsername,
        totalItemsCount: Number(row.totalItemsCount),
        remainingActiveCount: Number(row.remainingActiveCount),
      })
    ),
    Number(totalRows[0]?.count ?? 0),
    page,
    pageSize
  );
}

/** Tiện ích gộp: tải đồng thời trang Tin đăng + trang Combo cho Tab 2. */
export async function getAdminListingsAndBundles(
  params: {
    listings: AdminListingsQueryParams;
    bundles: AdminBundlesQueryParams;
  },
  options?: DalAuthContextOptions
): Promise<{
  listings: AdminPage<AdminListingRow>;
  bundles: AdminPage<AdminBundleRow>;
}> {
  await authorizeStaff(options);
  const [listingPage, bundlePage] = await Promise.all([
    getAdminListingsPage(params.listings, options),
    getAdminBundlesPage(params.bundles, options),
  ]);
  return { listings: listingPage, bundles: bundlePage };
}

/* -------------------------------------------------------------------------- */
/* Users, ledger & safe spots                                                 */
/* -------------------------------------------------------------------------- */

export async function getAdminUsersDirectory(
  params: AdminUsersQueryParams,
  options?: DalAuthContextOptions
): Promise<AdminPage<AdminUserRow>> {
  const { database } = await authorizeStaff(options);
  const { page, pageSize } = clampPagination(params);

  const conditions: SQL[] = [isNull(users.deletedAt)];
  const q = (params.q ?? '').trim();
  if (q.length > 0) {
    const pattern = likePattern(q);
    const searchCond = or(
      ilike(users.username, pattern),
      ilike(users.email, pattern),
      ilike(users.fullName, pattern)
    );
    if (searchCond) {
      conditions.push(searchCond);
    }
  }
  if (params.edu === 'verified') {
    conditions.push(eq(users.isEduVerified, true));
  } else if (params.edu === 'unverified') {
    conditions.push(eq(users.isEduVerified, false));
  }
  if (params.banned === 'banned') {
    conditions.push(eq(users.isBanned, true));
  } else if (params.banned === 'active') {
    conditions.push(eq(users.isBanned, false));
  }
  if (params.role && params.role !== 'all') {
    conditions.push(eq(users.role, params.role));
  }
  const whereClause = and(...conditions);

  const [rows, totalRows] = await Promise.all([
    database
      .select({
        id: users.id,
        username: users.username,
        email: users.email,
        fullName: users.fullName,
        role: users.role,
        dateOfBirth: users.dateOfBirth,
        isEduVerified: users.isEduVerified,
        isBanned: users.isBanned,
        trustScore: users.trustScore,
        noShowFlags: users.noShowFlags,
        completedPassesCount: users.completedPassesCount,
        camcoinBalance: users.camcoinBalance,
        camcoinStaked: users.camcoinStaked,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(whereClause)
      .orderBy(desc(users.createdAt), asc(users.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    database
      .select({ count: sql<number>`count(*)::int` })
      .from(users)
      .where(whereClause),
  ]);

  return buildPage(
    rows.map(
      (row): AdminUserRow => ({
        id: row.id,
        username: row.username,
        email: row.email,
        fullName: row.fullName,
        role: row.role,
        isEduVerified: row.isEduVerified,
        isBanned: row.isBanned,
        trustScore: row.trustScore,
        noShowFlags: row.noShowFlags,
        completedPassesCount: row.completedPassesCount,
        camcoinBalance: row.camcoinBalance,
        camcoinStaked: row.camcoinStaked,
        ageTier: evaluateDynamicAgeTier(row.dateOfBirth),
        createdAtIso: row.createdAt.toISOString(),
      })
    ),
    Number(totalRows[0]?.count ?? 0),
    page,
    pageSize
  );
}

/** Chế độ xem đối soát CHỈ ĐỌC trên bảng bất biến `camcoin_ledger_entries`. */
export async function getAdminCamcoinLedgerAudit(
  limit = 50,
  options?: DalAuthContextOptions
): Promise<AdminLedgerEntryRow[]> {
  const { database } = await authorizeStaff(options);
  const safeLimit = Math.min(100, Math.max(1, Math.trunc(limit)));

  const rows = await database
    .select({
      id: camcoinLedgerEntries.id,
      username: users.username,
      actionType: camcoinLedgerEntries.actionType,
      deltaAvailable: camcoinLedgerEntries.deltaAvailable,
      deltaStaked: camcoinLedgerEntries.deltaStaked,
      balanceAfter: camcoinLedgerEntries.balanceAfter,
      note: camcoinLedgerEntries.note,
      createdAt: camcoinLedgerEntries.createdAt,
    })
    .from(camcoinLedgerEntries)
    .innerJoin(users, eq(camcoinLedgerEntries.userId, users.id))
    .orderBy(desc(camcoinLedgerEntries.createdAt), desc(camcoinLedgerEntries.id))
    .limit(safeLimit);

  return rows.map((row) => ({
    id: row.id,
    username: row.username,
    actionType: row.actionType,
    deltaAvailable: row.deltaAvailable,
    deltaStaked: row.deltaStaked,
    balanceAfter: row.balanceAfter,
    note: row.note,
    createdAtIso: row.createdAt.toISOString(),
  }));
}

export async function getAdminSafeSpots(
  params: AdminSafeSpotsQueryParams,
  options?: DalAuthContextOptions
): Promise<AdminSafeSpotRow[]> {
  const { database } = await authorizeStaff(options);

  const conditions: SQL[] = [];
  const q = (params.q ?? '').trim();
  if (q.length > 0) {
    const pattern = likePattern(q);
    const searchCond = or(
      ilike(hanoiLandmarks.name, pattern),
      ilike(hanoiLandmarks.shortName, pattern)
    );
    if (searchCond) {
      conditions.push(searchCond);
    }
  }
  if (params.district && params.district !== 'ALL') {
    conditions.push(eq(hanoiLandmarks.district, params.district));
  }

  const rows = await database
    .select({
      id: hanoiLandmarks.id,
      slug: hanoiLandmarks.slug,
      name: hanoiLandmarks.name,
      shortName: hanoiLandmarks.shortName,
      district: hanoiLandmarks.district,
      landmarkType: hanoiLandmarks.landmarkType,
      isMinorSafeSpot: hanoiLandmarks.isMinorSafeSpot,
      safeSpotHint: hanoiLandmarks.safeSpotHint,
    })
    .from(hanoiLandmarks)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(asc(hanoiLandmarks.district), asc(hanoiLandmarks.name))
    .limit(200);

  return rows;
}
