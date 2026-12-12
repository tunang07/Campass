'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import { getCurrentUserProfile } from '@/lib/auth/session';
import { consumeRateLimit } from '@/lib/rate-limit';
import { captureServerException } from '@/lib/telemetry';
import {
  createAppointmentInDatabase,
  transitionAppointmentState,
  type AppointmentTransitionAction,
} from '@/services/appointment.service';
import { actionErr, type ActionResult } from '@/types/actions';

const createApptSchema = z.object({
  listingId: z.string().uuid(),
  meetupLandmarkId: z.number().int().positive(),
  meetupScheduledAtIso: z.string().min(10),
  agreedReferencePriceVnd: z.number().int().min(0).max(50_000_000).optional(),
  meetupLocationNote: z.string().max(240).optional(),
  idempotencyKey: z.string().min(6).max(120).optional(),
  stakeCamCoin: z.boolean().optional().default(false),
});

export async function createMeetupAppointmentAction(
  rawInput: z.infer<typeof createApptSchema>
): Promise<
  ActionResult<{
    appointmentId: string;
    appointmentCode: string;
    status: string;
  }>
> {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return actionErr('UNAUTHORIZED', 'Vui lòng đăng nhập để đặt lịch hẹn xem đồ.');
    }

    const parsed = createApptSchema.safeParse(rawInput);
    if (!parsed.success) {
      return actionErr(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Thông tin lịch hẹn chưa hợp lệ'
      );
    }

    const scheduledAt = new Date(parsed.data.meetupScheduledAtIso);
    if (Number.isNaN(scheduledAt.getTime())) {
      return actionErr('VALIDATION_ERROR', 'Thời gian hẹn gặp không hợp lệ.');
    }

    const rl = await consumeRateLimit({
      key: `create_appt:${profile.id}`,
      limit: 10,
      windowSeconds: 3600,
    });
    if (!rl.allowed) {
      return actionErr(
        'RATE_LIMITED',
        'Bạn đã gửi quá 10 lời mời hẹn trong 1 giờ. Vui lòng chờ ít phút.'
      );
    }

    await ensureDatabaseReady();
    const res = await createAppointmentInDatabase(
      {
        buyerId: profile.id,
        listingId: parsed.data.listingId,
        meetupLandmarkId: parsed.data.meetupLandmarkId,
        meetupScheduledAt: scheduledAt,
        agreedReferencePriceVnd: parsed.data.agreedReferencePriceVnd,
        meetupLocationNote: parsed.data.meetupLocationNote,
        idempotencyKey: parsed.data.idempotencyKey,
        stakeCamCoin: parsed.data.stakeCamCoin,
      },
      db
    );

    if (res.ok) {
      revalidatePath('/appointments');
      revalidatePath(`/appointments/${res.data.appointmentId}`);
    }
    return res;
  } catch (error) {
    captureServerException(error, { action: 'createMeetupAppointmentAction' });
    return actionErr('INTERNAL_ERROR', 'Không thể tạo lịch hẹn lúc này.');
  }
}

export async function transitionAppointmentAction(params: {
  appointmentId: string;
  transition: AppointmentTransitionAction;
  handoverPinInput?: string;
  enableCamCoinStakeOnAccept?: boolean;
}): Promise<
  ActionResult<{
    appointmentId: string;
    newStatus: string;
    generatedHandoverPin?: string;
  }>
> {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return actionErr('UNAUTHORIZED', 'Vui lòng đăng nhập để cập nhật lịch hẹn.');
    }

    await ensureDatabaseReady();
    const res = await transitionAppointmentState({
      actorUserId: profile.id,
      appointmentId: params.appointmentId,
      transition: params.transition,
      handoverPinInput: params.handoverPinInput,
      enableCamCoinStakeOnAccept: params.enableCamCoinStakeOnAccept,
      database: db,
    });

    if (res.ok) {
      revalidatePath('/appointments');
      revalidatePath(`/appointments/${params.appointmentId}`);
      revalidatePath('/dashboard/camcoin');
    }
    return res;
  } catch (error) {
    captureServerException(error, { action: 'transitionAppointmentAction' });
    return actionErr('INTERNAL_ERROR', 'Không thể cập nhật trạng thái lịch hẹn.');
  }
}
