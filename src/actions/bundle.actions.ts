'use server';

import { revalidatePath } from 'next/cache';
import { db } from '@/db';
import { updateStorefrontCacheTags } from '@/lib/cache';
import { consumeRateLimit } from '@/lib/rate-limit';
import {
  createAuthenticatedAction,
  executeAuthenticatedAction,
} from '@/lib/security/action-gateway';
import {
  evaluateBehavioralDailyAiQuota,
  SNAP_TO_BUNDLE_DAILY_RATE_LIMIT,
  snapRoomPhotoToBundleItemsForUser,
  snapToBundleInputSchema,
  type SnapBundleItem,
  type SnapToBundleDegradedReason,
  type SnapToBundleInput,
} from '@/modules/ai';
import {
  createBundleSchema,
  createQuickBundleWithItemsForUser,
  createQuickBundleWithItemsSchema,
  createRoomClearingBundleForUser,
  toggleBundleItemPassedForSeller,
  toggleBundleItemPassedSchema,
  toggleMyBundleStatusForSeller,
  toggleMyBundleStatusSchema,
  type ActiveBundleItemSummary,
  type ActiveBundleSummary,
  type CreateBundleInput,
  type CreateQuickBundleWithItemsInput,
  type ToggleBundleItemPassedInput,
  type ToggleMyBundleStatusInput,
} from '@/modules/bundles';
import {
  estimateMarketPriceBand,
  type MarketPriceBand,
} from '@/modules/catalog';
import { actionOk, type ActionResult } from '@/types/actions';

export interface AnalyzedRoomBundleItem extends SnapBundleItem {
  priceBand: MarketPriceBand;
}

export interface AnalyzeRoomPhotoForBundleResult {
  degraded: boolean;
  reason?: SnapToBundleDegradedReason;
  message?: string;
  items: AnalyzedRoomBundleItem[];
}

export type {
  ActiveBundleItemSummary,
  ActiveBundleSummary,
  CreateBundleInput,
  CreateQuickBundleWithItemsInput,
  SnapToBundleInput,
  ToggleBundleItemPassedInput,
  ToggleMyBundleStatusInput,
};

export async function createRoomClearingBundleAction(
  rawInput: CreateBundleInput
): Promise<ActionResult<{ bundleId: string; slug: string }>> {
  return executeAuthenticatedAction(
    {
      actionName: 'bundles.create_bundle',
      rateLimit: {
        limit: 8,
        windowSeconds: 3600,
        message:
          'Bạn đã tạo quá số lượng Combo cho phép trong 1 giờ. Vui lòng thử lại sau.',
      },
      ipRateLimit: { limit: 80, windowSeconds: 3600 },
    },
    createBundleSchema,
    rawInput,
    async ({ user, input }) => {
      const res = await createRoomClearingBundleForUser(user.id, input, db);
      if (res.ok) {
        updateStorefrontCacheTags({
          home: true,
          bundleSlug: res.data.slug,
          profileUsername: user.username,
        });
        revalidatePath('/');
        revalidatePath('/bundles');
        revalidatePath(`/bundles/${res.data.slug}`);
        revalidatePath('/dashboard/bundles');
        revalidatePath(`/u/${user.username.toLowerCase()}`);
      }
      return res;
    }
  );
}

export async function createQuickBundleWithItemsAction(
  rawInput: CreateQuickBundleWithItemsInput
): Promise<
  ActionResult<{ bundleId: string; slug: string; itemCount: number }>
> {
  return executeAuthenticatedAction(
    {
      actionName: 'bundles.create_quick_bundle',
      rateLimit: {
        limit: 6,
        windowSeconds: 3600,
        message:
          'Bạn đã tạo tối đa 6 Combo trong 1 giờ qua. Vui lòng thử lại sau.',
      },
      ipRateLimit: { limit: 60, windowSeconds: 3600 },
    },
    createQuickBundleWithItemsSchema,
    rawInput,
    async ({ user, input }) => {
      const res = await createQuickBundleWithItemsForUser(
        { id: user.id, dateOfBirth: user.dateOfBirth },
        input,
        db
      );
      if (res.ok) {
        updateStorefrontCacheTags({
          home: true,
          bundleSlug: res.data.slug,
          profileUsername: user.username,
        });
        revalidatePath('/');
        revalidatePath('/bundles');
        revalidatePath(`/bundles/${res.data.slug}`);
        revalidatePath('/dashboard');
        revalidatePath('/dashboard/listings');
        revalidatePath('/dashboard/bundles');
        revalidatePath(`/u/${user.username.toLowerCase()}`);
      }
      return res;
    }
  );
}

export async function toggleBundleItemPassedAction(
  params: ToggleBundleItemPassedInput
): Promise<
  ActionResult<{ listingId: string; newStatus: 'ACTIVE' | 'PASSED' }>
> {
  return executeAuthenticatedAction(
    {
      actionName: 'bundles.toggle_item_passed',
      rateLimit: { limit: 40, windowSeconds: 300 },
    },
    toggleBundleItemPassedSchema,
    params,
    async ({ user, input }) => {
      const res = await toggleBundleItemPassedForSeller(user.id, input, db);
      if (!res.ok) {
        return res;
      }
      updateStorefrontCacheTags({
        home: true,
        bundleSlug: res.data.bundleSlug,
        listingSlug: res.data.itemSlug,
        profileUsername: user.username,
      });
      revalidatePath('/');
      revalidatePath('/bundles');
      revalidatePath(`/bundles/${res.data.bundleSlug}`);
      revalidatePath(`/items/${res.data.itemSlug}`);
      revalidatePath(`/u/${user.username.toLowerCase()}`);
      return actionOk({
        listingId: res.data.listingId,
        newStatus: res.data.newStatus,
      });
    }
  );
}

export async function toggleMyBundleStatusAction(
  rawInput: ToggleMyBundleStatusInput
): Promise<
  ActionResult<{ bundleId: string; slug: string; status: 'ACTIVE' | 'CLOSED' }>
> {
  return executeAuthenticatedAction(
    {
      actionName: 'bundles.toggle_status',
      rateLimit: { limit: 30, windowSeconds: 600 },
    },
    toggleMyBundleStatusSchema,
    rawInput,
    async ({ user, input }) => {
      const res = await toggleMyBundleStatusForSeller(user.id, input, db);
      if (res.ok) {
        updateStorefrontCacheTags({
          home: true,
          bundleSlug: res.data.slug,
          profileUsername: user.username,
        });
        revalidatePath('/');
        revalidatePath('/bundles');
        revalidatePath(`/bundles/${res.data.slug}`);
        revalidatePath('/dashboard');
        revalidatePath('/dashboard/bundles');
        revalidatePath(`/u/${user.username.toLowerCase()}`);
      }
      return res;
    }
  );
}

const analyzeRoomPhotoForBundleGateway = createAuthenticatedAction(
  {
    actionName: 'ai.snap_to_bundle',
    rateLimit: {
      limit: SNAP_TO_BUNDLE_DAILY_RATE_LIMIT,
      windowSeconds: 86_400,
      message:
        'Bạn đã dùng hết 15 lượt quét ảnh góc phòng bằng AI trong ngày hôm nay. Bạn vẫn có thể thêm nhanh thủ công nhé!',
    },
    ipRateLimit: { limit: 150, windowSeconds: 86_400 },
  },
  snapToBundleInputSchema,
  async ({
    user,
    input,
  }): Promise<ActionResult<AnalyzeRoomPhotoForBundleResult>> => {
    const aiQuota = evaluateBehavioralDailyAiQuota(user);
    const quotaRl = await consumeRateLimit({
      key: `ai:daily_behavioral:${user.id}`,
      limit: aiQuota.dailyLimit,
      windowSeconds: 86_400,
    });
    if (!quotaRl.allowed) {
      return actionOk({
        degraded: true,
        reason: 'UPSTREAM_RATE_LIMITED',
        message: `Bạn đã dùng hết ${aiQuota.dailyLimit} lượt AI miễn phí trong ngày (${aiQuota.tier === 'NEW' ? 'xác thực .edu.vn hoặc hoàn tất 2 giao dịch để nâng lên 5 lượt/ngày' : '5 lượt/ngày'}). Bạn điền nhanh thủ công nhé!`,
        items: [],
      });
    }

    const scanRes = await snapRoomPhotoToBundleItemsForUser({
      actorUserId: user.id,
      input,
      database: db,
    });

    if (!scanRes.ok) {
      return scanRes;
    }

    if (scanRes.data.degraded || scanRes.data.items.length === 0) {
      return actionOk({
        degraded: scanRes.data.degraded,
        reason: scanRes.data.reason,
        message: scanRes.data.message,
        items: [],
      });
    }

    const uniquePairs = new Map<
      string,
      {
        categorySlug: SnapBundleItem['categorySlug'];
        condition: SnapBundleItem['condition'];
      }
    >();
    for (const item of scanRes.data.items) {
      const key = `${item.categorySlug}:${item.condition}`;
      if (!uniquePairs.has(key)) {
        uniquePairs.set(key, {
          categorySlug: item.categorySlug,
          condition: item.condition,
        });
      }
    }

    const priceEntries = await Promise.all(
      Array.from(uniquePairs.entries()).map(async ([key, pair]) => {
        const band = await estimateMarketPriceBand(db, pair);
        return [key, band] as const;
      })
    );
    const bandByKey = new Map<string, MarketPriceBand>(priceEntries);

    const enrichedItems: AnalyzedRoomBundleItem[] = scanRes.data.items.map(
      (item) => {
        const key = `${item.categorySlug}:${item.condition}`;
        return {
          ...item,
          priceBand: bandByKey.get(key)!,
        };
      }
    );

    return actionOk({
      degraded: false,
      items: enrichedItems,
    });
  }
);

export async function analyzeRoomPhotoForBundleAction(
  rawInput: SnapToBundleInput
): Promise<ActionResult<AnalyzeRoomPhotoForBundleResult>> {
  return analyzeRoomPhotoForBundleGateway(rawInput);
}
