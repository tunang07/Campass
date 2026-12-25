import 'server-only';

import { and, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import type { AppDatabase } from '@/db';
import { listings, reports, users } from '@/db/schema';
import { actionErr, type ActionResult } from '@/types/actions';

export type BehavioralTrustTier = 'NEW_UNVERIFIED' | 'ESTABLISHED' | 'TRUSTED';

export interface BehavioralQuotaPolicy {
  tier: BehavioralTrustTier;
  maxActiveListings: number;
  maxActiveNewEssentialsListings: number;
  stripExternalLinks: boolean;
}

const EXTERNAL_URL_STRIP_REGEX =
  /\b(?:https?:\/\/|www\.|t\.me\/|zalo\.me\/|bit\.ly\/|tinyurl\.com\/)[^\s<>"]+/gi;

export function stripExternalLinksForNewSeller(text: string): string {
  return text.replace(EXTERNAL_URL_STRIP_REGEX, '[đã ẩn liên kết ngoài]').trim();
}

/**
 * Open Access & Behavioral Rate-Limiting ($0, 0 khóa cứng .edu.vn):
 * - Mọi tài khoản đều được đăng tin & tạo Combo.
 * - Tự động mở rộng trần tin đang mở dựa trên tuổi tài khoản & lịch sử hoàn tất hẹn sạch.
 * - Khóa cứng làn "Tiện Ích Trọ Mới" tối đa 3 tin đang mở cho cá nhân thường để chống tiểu thương spam ngập chợ.
 */
export function evaluateSellerBehavioralQuota(params: {
  createdAt: Date;
  completedPassesCount: number;
  isEduVerified: boolean;
  role: 'USER' | 'MODERATOR' | 'ADMIN';
  upheldReportsCount?: number;
  now?: Date;
}): BehavioralQuotaPolicy {
  if (params.role === 'ADMIN' || params.role === 'MODERATOR') {
    return {
      tier: 'TRUSTED',
      maxActiveListings: 500,
      maxActiveNewEssentialsListings: 100,
      stripExternalLinks: false,
    };
  }

  const nowMs = (params.now ?? new Date()).getTime();
  const accountAgeMs = Math.max(0, nowMs - params.createdAt.getTime());
  const isAtLeast24hOld = accountAgeMs >= 24 * 60 * 60 * 1000;
  const hasCleanRecord = (params.upheldReportsCount ?? 0) === 0;

  if (
    hasCleanRecord &&
    (params.isEduVerified || params.completedPassesCount >= 3)
  ) {
    return {
      tier: 'TRUSTED',
      maxActiveListings: 60,
      maxActiveNewEssentialsListings: 3,
      stripExternalLinks: false,
    };
  }

  if (hasCleanRecord && (isAtLeast24hOld || params.completedPassesCount >= 1)) {
    return {
      tier: 'ESTABLISHED',
      maxActiveListings: 25,
      maxActiveNewEssentialsListings: 3,
      stripExternalLinks: false,
    };
  }

  return {
    tier: 'NEW_UNVERIFIED',
    maxActiveListings: 10,
    maxActiveNewEssentialsListings: 2,
    stripExternalLinks: true,
  };
}

export type CatalogPolicyExecutor =
  | AppDatabase
  | Parameters<Parameters<AppDatabase['transaction']>[0]>[0];

export interface ResolvedSellerListingPolicy {
  policy: BehavioralQuotaPolicy;
  upheldReportsCount: number;
  sanitizeText: (raw: string) => string;
}

const FALLBACK_ESTABLISHED_POLICY: BehavioralQuotaPolicy = {
  tier: 'ESTABLISHED',
  maxActiveListings: 25,
  maxActiveNewEssentialsListings: 3,
  stripExternalLinks: false,
};

/**
 * Truy vấn chính sách hạn mức & chống link lừa đảo của người bán (kèm số lượng báo cáo
 * `RESOLVED_REMOVED` thực tế) làm Single Source of Truth cho cả createListing, updateListing,
 * createQuickBundleWithItems và repassCompletedItem.
 */
export async function loadSellerBehavioralPolicy(
  executor: CatalogPolicyExecutor,
  sellerId: string,
  now: Date = new Date(),
  options?: { lockUserRow?: boolean }
): Promise<ResolvedSellerListingPolicy> {
  const userQuery = executor
    .select({
      createdAt: users.createdAt,
      completedPassesCount: users.completedPassesCount,
      isEduVerified: users.isEduVerified,
      role: users.role,
    })
    .from(users)
    .where(eq(users.id, sellerId))
    .limit(1);

  const [sellerRows, upheldReportsRows] = await Promise.all([
    options?.lockUserRow ? userQuery.for('update') : userQuery,
    executor
      .select({ cnt: sql<number>`count(*)::int` })
      .from(reports)
      .innerJoin(listings, eq(reports.listingId, listings.id))
      .where(
        and(
          eq(listings.sellerId, sellerId),
          eq(reports.status, 'RESOLVED_REMOVED')
        )
      ),
  ]);

  const upheldReportsCount = Number(upheldReportsRows[0]?.cnt ?? 0);
  const sellerProfile = sellerRows[0];
  const policy = sellerProfile
    ? evaluateSellerBehavioralQuota({
        createdAt: sellerProfile.createdAt,
        completedPassesCount: sellerProfile.completedPassesCount,
        isEduVerified: sellerProfile.isEduVerified,
        role: sellerProfile.role,
        upheldReportsCount,
        now,
      })
    : FALLBACK_ESTABLISHED_POLICY;

  return {
    policy,
    upheldReportsCount,
    sanitizeText: (raw: string) =>
      policy.stripExternalLinks ? stripExternalLinksForNewSeller(raw) : raw,
  };
}

export type EnforceSellerListingPolicyOutcome =
  | ({
      ok: true;
      currentActiveCount: number;
      currentNewLaneActiveCount: number;
    } & ResolvedSellerListingPolicy)
  | {
      ok: false;
      result: ActionResult<never>;
    };

/**
 * Kiểm tra nguyên tử trong transaction hạn mức tin đang mở (`maxActiveListings` & `maxActiveNewEssentialsListings`)
 * kèm `upheldReportsCount` thực tế — chặn tuyệt đối lách hạn mức qua Combo 15 món, kích hoạt lại PAUSED_EXPIRED,
 * hay Pass Tiếp đời 2.
 */
export async function enforceSellerListingPolicyInTx(
  tx: CatalogPolicyExecutor,
  params: {
    sellerId: string;
    incomingListingCount: number;
    incomingNewEssentialsCount?: number;
    excludeListingId?: string;
    lockUserRow?: boolean;
    now?: Date;
  }
): Promise<EnforceSellerListingPolicyOutcome> {
  const now = params.now ?? new Date();
  const resolved = await loadSellerBehavioralPolicy(tx, params.sellerId, now, {
    lockUserRow: params.lockUserRow ?? true,
  });

  const activeConditions = [
    eq(listings.sellerId, params.sellerId),
    inArray(listings.status, ['ACTIVE', 'RESERVED', 'PENDING_REVIEW']),
    isNull(listings.deletedAt),
  ];
  if (params.excludeListingId) {
    activeConditions.push(ne(listings.id, params.excludeListingId));
  }

  const activeCountsRows = await tx
    .select({
      totalActive: sql<number>`count(*)::int`,
      newLaneActive: sql<number>`count(*) filter (where ${listings.listingLane} = 'NEW_DORM_ESSENTIALS')::int`,
    })
    .from(listings)
    .where(and(...activeConditions));

  const currentActiveCount = Number(activeCountsRows[0]?.totalActive ?? 0);
  const currentNewLaneActiveCount = Number(
    activeCountsRows[0]?.newLaneActive ?? 0
  );
  const incomingTotal = Math.max(0, Math.trunc(params.incomingListingCount));
  const incomingNewEssentials = Math.max(
    0,
    Math.trunc(params.incomingNewEssentialsCount ?? 0)
  );

  if (
    incomingTotal > 0 &&
    currentActiveCount + incomingTotal > resolved.policy.maxActiveListings
  ) {
    return {
      ok: false,
      result: actionErr(
        'RATE_LIMITED',
        `Tài khoản của bạn hiện đạt trần ${resolved.policy.maxActiveListings} tin đang mở cùng lúc (đang mở ${currentActiveCount}, thêm ${incomingTotal}). Hãy hoàn tất hoặc đóng bớt tin cũ để tự động nâng hạn mức.`
      ),
    };
  }

  if (
    incomingNewEssentials > 0 &&
    currentNewLaneActiveCount + incomingNewEssentials >
      resolved.policy.maxActiveNewEssentialsListings
  ) {
    return {
      ok: false,
      result: actionErr(
        'RATE_LIMITED',
        `Để bảo vệ bảng tin sinh viên khỏi spam buôn sỉ, mỗi tài khoản cá nhân chỉ được mở tối đa ${resolved.policy.maxActiveNewEssentialsListings} tin ở làn "Tiện Ích Trọ Mới" cùng lúc.`
      ),
    };
  }

  return {
    ok: true,
    ...resolved,
    currentActiveCount,
    currentNewLaneActiveCount,
  };
}
