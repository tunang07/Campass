'use server';

import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db, extractQueryRows, type AppDatabase } from '@/db';
import { listings, reports, users } from '@/db/schema';
import { getCurrentUserProfile } from '@/lib/auth/session';
import { invalidateListingCaches } from '@/lib/cache';
import type { HanoiDistrict } from '@/lib/constants/hanoi';
import {
  buildDeliverabilityTestEmailHtml,
  getDailyEmailQuotaStatus,
  getRecentEmailDeliveryLogs,
  sendTransactionalEmail,
} from '@/lib/email';
import { getEnv } from '@/lib/env';
import { captureServerException } from '@/lib/telemetry';
import { deleteImageKitFiles } from '@/services/imagekit.service';
import { dispatchUpcomingAppointmentReminders } from '@/services/reminder.service';
import { actionErr, actionOk, type ActionResult } from '@/types/actions';

function isStaffRole(role: string): boolean {
  return role === 'ADMIN' || role === 'MODERATOR';
}

export async function moderateFlaggedListingInDatabase(params: {
  actorRole: string;
  actorId: string;
  listingId: string;
  decision: 'APPROVE_RESTORE' | 'REMOVE_VIOLATION';
  database?: AppDatabase;
}): Promise<ActionResult<{ listingId: string; newStatus: string }>> {
  if (!isStaffRole(params.actorRole)) {
    return actionErr(
      'FORBIDDEN',
      'Chỉ tài khoản ADMIN hoặc MODERATOR mới có quyền kiểm duyệt.'
    );
  }

  const database = params.database ?? db;
  const itemRows = await database
    .select()
    .from(listings)
    .where(eq(listings.id, params.listingId))
    .limit(1);

  const item = itemRows[0];
  if (!item) {
    return actionErr('VALIDATION_ERROR', 'Tin đăng không tồn tại.');
  }

  const now = new Date();

  if (params.decision === 'APPROVE_RESTORE') {
    await database.transaction(async (tx) => {
      await tx
        .update(listings)
        .set({
          status: 'ACTIVE',
          updatedAt: now,
        })
        .where(eq(listings.id, item.id));

      await tx
        .update(reports)
        .set({
          status: 'DISMISSED',
          resolvedBy: params.actorId,
          resolvedAt: now,
        })
        .where(
          and(eq(reports.listingId, item.id), eq(reports.status, 'OPEN'))
        );
    });

    invalidateListingCaches(item.slug);
    return actionOk({ listingId: item.id, newStatus: 'ACTIVE' });
  }

  // REMOVE_VIOLATION: gỡ bài trong 1 click + xóa sạch ảnh gốc trên ImageKit
  const fileIds = item.images.map((img) => img.fileId).filter(Boolean);

  await database.transaction(async (tx) => {
    await tx
      .update(listings)
      .set({
        status: 'REMOVED',
        images: [],
        deletedAt: now,
        updatedAt: now,
      })
      .where(eq(listings.id, item.id));

    await tx
      .update(reports)
      .set({
        status: 'RESOLVED_REMOVED',
        resolvedBy: params.actorId,
        resolvedAt: now,
      })
      .where(and(eq(reports.listingId, item.id), eq(reports.status, 'OPEN')));
  });

  await deleteImageKitFiles(fileIds);
  invalidateListingCaches(item.slug);

  return actionOk({ listingId: item.id, newStatus: 'REMOVED' });
}

export async function adminModerateListingAction(params: {
  listingId: string;
  decision: 'APPROVE_RESTORE' | 'REMOVE_VIOLATION';
}): Promise<ActionResult<{ listingId: string; newStatus: string }>> {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return actionErr('UNAUTHORIZED', 'Vui lòng đăng nhập.');
    }
    if (!isStaffRole(profile.role)) {
      return actionErr(
        'FORBIDDEN',
        'Truy cập bị từ chối: Yêu cầu quyền ADMIN hoặc MODERATOR.'
      );
    }

    await ensureDatabaseReady();
    const res = await moderateFlaggedListingInDatabase({
      actorRole: profile.role,
      actorId: profile.id,
      listingId: params.listingId,
      decision: params.decision,
      database: db,
    });

    if (res.ok) {
      revalidatePath('/admin');
    }
    return res;
  } catch (error) {
    captureServerException(error, { action: 'adminModerateListingAction' });
    return actionErr('INTERNAL_ERROR', 'Không thể thực thi quyết định kiểm duyệt.');
  }
}

export async function adminRunMaintenanceAndRemindersAction(): Promise<
  ActionResult<{
    expiredPendingCount: number;
    expiredUnconfirmedCount: number;
    emailsDispatched: number;
  }>
> {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile || !isStaffRole(profile.role)) {
      return actionErr('FORBIDDEN', 'Yêu cầu quyền ADMIN hoặc MODERATOR.');
    }

    await ensureDatabaseReady();

    const expiryRows = extractQueryRows<{
      res: {
        expired_pending_count: number;
        expired_unconfirmed_count: number;
      };
    }>(
      await db.execute(
        sql`SELECT public.campass_expire_stale_appointments() AS res`
      )
    );

    await db.execute(sql`SELECT public.campass_nightly_cleanup()`);
    const reminderRes = await dispatchUpcomingAppointmentReminders(db);

    revalidatePath('/admin');
    return actionOk({
      expiredPendingCount: Number(
        expiryRows[0]?.res?.expired_pending_count ?? 0
      ),
      expiredUnconfirmedCount: Number(
        expiryRows[0]?.res?.expired_unconfirmed_count ?? 0
      ),
      emailsDispatched: reminderRes.emailsDispatched,
    });
  } catch (error) {
    captureServerException(error, {
      action: 'adminRunMaintenanceAndRemindersAction',
    });
    return actionErr('INTERNAL_ERROR', 'Không thể chạy tác vụ bảo trì lúc này.');
  }
}

export interface DistrictAnalyticsRow {
  district: HanoiDistrict;
  total_listings: number;
  active_listings: number;
  reserved_listings: number;
  passed_listings: number;
  giveaway_listings: number;
  pass_rate_percent: string | number;
  avg_reference_price_vnd: number;
}

export interface LandmarkAnalyticsRow {
  landmark_id: number;
  landmark_slug: string;
  landmark_short_name: string;
  district: HanoiDistrict;
  landmark_type: string;
  total_listings: number;
  passed_listings: number;
  total_appointments: number;
}

export async function getAdminDashboardData(database: AppDatabase = db) {
  if (database === db) {
    await ensureDatabaseReady();
  }

  const [flaggedListings, openReports, rawDistrictStats, rawLandmarkStats] =
    await Promise.all([
      database
        .select({
          id: listings.id,
          slug: listings.slug,
          title: listings.title,
          description: listings.description,
          images: listings.images,
          status: listings.status,
          priceVnd: listings.priceVnd,
          hanoiDistrict: listings.hanoiDistrict,
          createdAt: listings.createdAt,
          sellerUsername: users.username,
        })
        .from(listings)
        .innerJoin(users, eq(listings.sellerId, users.id))
        .where(
          and(
            isNull(listings.deletedAt),
            inArray(listings.status, ['PENDING_REVIEW', 'HIDDEN_REPORTED'])
          )
        )
        .orderBy(desc(listings.updatedAt)),
      database
        .select({
          id: reports.id,
          listingId: reports.listingId,
          reason: reports.reason,
          detail: reports.detail,
          createdAt: reports.createdAt,
          listingTitle: listings.title,
          listingStatus: listings.status,
          reporterUsername: users.username,
        })
        .from(reports)
        .innerJoin(listings, eq(reports.listingId, listings.id))
        .innerJoin(users, eq(reports.reporterId, users.id))
        .where(eq(reports.status, 'OPEN'))
        .orderBy(desc(reports.createdAt)),
      database.execute(sql`SELECT * FROM public.vw_analytics_by_district`),
      database.execute(
        sql`SELECT * FROM public.vw_analytics_by_landmark LIMIT 15`
      ),
    ]);

  return {
    flaggedListings,
    openReports,
    districtAnalytics: extractQueryRows<DistrictAnalyticsRow>(rawDistrictStats),
    landmarkAnalytics: extractQueryRows<LandmarkAnalyticsRow>(rawLandmarkStats),
  };
}

export async function adminSendDeliverabilityTestEmailAction(
  targetEmailRaw: string
): Promise<
  ActionResult<{
    targetEmail: string;
    mode: 'console' | 'brevo_live' | 'resend_live';
    attempts: number;
    durationMs: number;
    messageId?: string;
  }>
> {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile || !isStaffRole(profile.role)) {
      return actionErr(
        'FORBIDDEN',
        'Chỉ tài khoản ADMIN hoặc MODERATOR mới có quyền kiểm thử gửi thư.'
      );
    }

    const targetEmail = targetEmailRaw.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
      return actionErr('VALIDATION_ERROR', 'Địa chỉ email đích không hợp lệ.');
    }

    await ensureDatabaseReady();
    const res = await sendTransactionalEmail(
      {
        to: targetEmail,
        tag: 'ADMIN_DELIVERABILITY_TEST',
        subject: `[CamPass v4.1 Diagnostic] Kiểm tra SPF/DKIM/DMARC tới ${targetEmail}`,
        html: buildDeliverabilityTestEmailHtml({
          targetEmail,
          testedBy: `${profile.fullName} (@${profile.username})`,
          timestampIso: new Date().toISOString(),
        }),
      },
      { database: db }
    );

    if (!res.delivered) {
      return actionErr(
        'RATE_LIMITED',
        'Hạn ngạch gửi thư hôm nay đã đạt giới hạn hoặc bị bỏ qua.'
      );
    }

    revalidatePath('/admin/email-test');
    return actionOk({
      targetEmail,
      mode: res.mode,
      attempts: res.attempts,
      durationMs: res.durationMs,
      messageId: res.messageId,
    });
  } catch (error) {
    captureServerException(error, {
      action: 'adminSendDeliverabilityTestEmailAction',
    });
    return actionErr(
      'INTERNAL_ERROR',
      error instanceof Error
        ? error.message
        : 'Không thể gửi email kiểm thử lúc này.'
    );
  }
}

export async function getAdminEmailDiagnostics(database: AppDatabase = db) {
  const env = getEnv();
  const quota = await getDailyEmailQuotaStatus(database);
  return {
    emailMode: env.EMAIL_MODE,
    senderEmail: env.BREVO_SENDER_EMAIL,
    supportEmail: env.NEXT_PUBLIC_SUPPORT_EMAIL,
    resendFailoverConfigured: env.RESEND_API_KEY.trim().length > 0,
    wishlistEmailsEnabled: env.ENABLE_WISHLIST_EMAILS,
    quota,
    recentLogs: getRecentEmailDeliveryLogs().slice(0, 20),
  };
}
