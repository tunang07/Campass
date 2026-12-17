'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { db } from '@/db';
import { updateStorefrontCacheTags } from '@/lib/cache';
import {
  resolveAppointmentCacheTarget,
  resolveListingCacheTarget,
} from '@/lib/dal/cache-targets';
import {
  createAuthenticatedAction,
  executeAuthenticatedAction,
} from '@/lib/security/action-gateway';
import {
  completeAppointmentWithHandshakeForSeller,
  completeAppointmentWithHandshakeSchema,
  createAppointmentInDatabase,
  getBuyerHandshakeQrForUser,
  getBuyerHandshakeQrSchema,
  revealAppointmentPhoneForParticipant,
  toAppointmentActorDTO,
  transitionAppointmentState,
  type AppointmentTransitionAction,
  type AppointmentTransitionActorDto,
  type BuyerHandshakeQrDto,
  type CompleteAppointmentWithHandshakeInput,
  type GetBuyerHandshakeQrInput,
} from '@/modules/appointments';
import {
  getBuyerMeetupVietQrForUser,
  getBuyerMeetupVietQrSchema,
  type GetBuyerMeetupVietQrInput,
  type MeetupVietQrDto,
} from '@/modules/payments';
import { actionErr, actionOk, type ActionResult } from '@/types/actions';

export type {
  AppointmentTransitionAction,
  AppointmentTransitionActorDto,
  BuyerHandshakeQrDto,
  CompleteAppointmentWithHandshakeInput,
  GetBuyerHandshakeQrInput,
  GetBuyerMeetupVietQrInput,
  MeetupVietQrDto,
};

const createApptSchema = z.object({
  listingId: z.string().uuid('Mã tin đăng không hợp lệ'),
  meetupLandmarkId: z.number().int().positive(),
  meetupScheduledAtIso: z.string().min(10),
  agreedReferencePriceVnd: z.number().int().min(0).max(50_000_000).optional(),
  meetupLocationNote: z.string().max(240).optional(),
  idempotencyKey: z.string().min(6).max(120).optional(),
  stakeCamCoin: z.boolean().optional().default(false),
  turnstileToken: z.string().max(4096).optional(),
});

export type CreateMeetupAppointmentInput = z.input<typeof createApptSchema>;

export async function createMeetupAppointmentAction(
  rawInput: CreateMeetupAppointmentInput
): Promise<
  ActionResult<{
    appointmentId: string;
    appointmentCode: string;
    status: string;
  }>
> {
  return executeAuthenticatedAction(
    {
      actionName: 'appointments.create',
      rateLimit: {
        limit: 10,
        windowSeconds: 3600,
        message:
          'Bạn đã gửi quá 10 lời mời hẹn trong 1 giờ. Vui lòng chờ ít phút.',
      },
      ipRateLimit: { limit: 100, windowSeconds: 3600 },
      requireTurnstile: true,
      extractTurnstileToken: (parsed) => parsed.turnstileToken,
      extractIdempotencyKey: (parsed) => parsed.idempotencyKey,
    },
    createApptSchema,
    rawInput,
    async ({ user, idempotencyKey, input }) => {
      const scheduledAt = new Date(input.meetupScheduledAtIso);
      if (Number.isNaN(scheduledAt.getTime())) {
        return actionErr('VALIDATION_ERROR', 'Thời gian hẹn gặp không hợp lệ.');
      }

      const res = await createAppointmentInDatabase(
        {
          buyerId: user.id,
          listingId: input.listingId,
          meetupLandmarkId: input.meetupLandmarkId,
          meetupScheduledAt: scheduledAt,
          agreedReferencePriceVnd: input.agreedReferencePriceVnd,
          meetupLocationNote: input.meetupLocationNote,
          idempotencyKey,
          stakeCamCoin: input.stakeCamCoin,
        },
        db
      );

      if (res.ok) {
        const target = await resolveListingCacheTarget(input.listingId, db);
        updateStorefrontCacheTags({
          home: true,
          listingSlug: target.listingSlug,
          bundleSlug: target.bundleSlug,
          profileUsername: target.sellerUsername,
        });
        revalidatePath('/appointments');
        revalidatePath(`/appointments/${res.data.appointmentId}`);
        revalidatePath('/messages');
      }
      return res;
    }
  );
}

const transitionApptSchema = z.object({
  appointmentId: z.string().uuid('Mã lịch hẹn không hợp lệ'),
  transition: z.enum([
    'ACCEPT_RESERVE',
    'CANCEL_EARLY',
    'COMPLETE_PASSED',
    'MET_NO_DEAL',
    'FLAG_NO_SHOW',
    'PROPOSE_RESCHEDULE',
    'ACCEPT_RESCHEDULE',
    'DECLINE_RESCHEDULE',
    'CHECK_IN_AT_SPOT',
    'APPEAL_NO_SHOW',
  ]),
  handoverPinInput: z.string().trim().max(12).optional(),
  enableCamCoinStakeOnAccept: z.boolean().optional(),
  proposedScheduledAtIso: z.string().trim().max(64).optional(),
  checkInProofAssetId: z.string().uuid().optional(),
  checkInClientLat: z.number().min(-90).max(90).optional(),
  checkInClientLng: z.number().min(-180).max(180).optional(),
  noShowAppealNote: z.string().trim().max(500).optional(),
});

export type TransitionAppointmentInput = z.input<typeof transitionApptSchema>;

export async function transitionAppointmentAction(
  params: TransitionAppointmentInput
): Promise<ActionResult<AppointmentTransitionActorDto>> {
  return executeAuthenticatedAction(
    {
      actionName: 'appointments.transition',
      rateLimit: { limit: 30, windowSeconds: 300 },
      ipRateLimit: { limit: 240, windowSeconds: 300 },
    },
    transitionApptSchema,
    params,
    async ({ user, input }) => {
      let proposedScheduledAt: Date | undefined;
      if (input.proposedScheduledAtIso) {
        const parsedDate = new Date(input.proposedScheduledAtIso);
        if (Number.isNaN(parsedDate.getTime())) {
          return actionErr(
            'VALIDATION_ERROR',
            'Thời gian đề xuất dời lịch không hợp lệ.'
          );
        }
        proposedScheduledAt = parsedDate;
      }

      const res = await transitionAppointmentState({
        actorUserId: user.id,
        appointmentId: input.appointmentId,
        transition: input.transition,
        handoverPinInput: input.handoverPinInput,
        enableCamCoinStakeOnAccept: input.enableCamCoinStakeOnAccept,
        proposedScheduledAt,
        checkInProofAssetId: input.checkInProofAssetId,
        checkInClientLat: input.checkInClientLat,
        checkInClientLng: input.checkInClientLng,
        noShowAppealNote: input.noShowAppealNote,
        database: db,
      });

      if (!res.ok) {
        return res;
      }

      const target = await resolveAppointmentCacheTarget(
        input.appointmentId,
        db
      );
      updateStorefrontCacheTags({
        home: true,
        listingSlug: target.listingSlug,
        bundleSlug: target.bundleSlug,
        profileUsername: target.sellerUsername,
        extraProfileUsernames: [target.buyerUsername],
      });

      revalidatePath('/appointments');
      revalidatePath(`/appointments/${input.appointmentId}`);
      revalidatePath('/messages');
      revalidatePath('/dashboard/camcoin');
      revalidatePath('/dashboard/listings');

      return actionOk(toAppointmentActorDTO(res.data));
    }
  );
}

const appointmentUuidSchema = z.string().uuid('Mã lịch hẹn không hợp lệ.');

export async function revealAppointmentPhoneAction(
  appointmentId: string
): Promise<
  ActionResult<{
    appointmentId: string;
    counterpartyName: string;
    phone: string;
    maskedPhone: string;
    revealedAtIso: string;
    revealCount: number;
  }>
> {
  return executeAuthenticatedAction(
    {
      actionName: 'appointments.reveal_phone',
      rateLimit: { limit: 20, windowSeconds: 3600 },
      ipRateLimit: { limit: 120, windowSeconds: 3600 },
    },
    appointmentUuidSchema,
    appointmentId,
    async ({ user, clientIp, input }) =>
      revealAppointmentPhoneForParticipant({
        actorUserId: user.id,
        appointmentId: input,
        clientIp,
        database: db,
      })
  );
}

const getBuyerHandshakeQrGateway = createAuthenticatedAction(
  {
    actionName: 'appointments.get_buyer_handshake_qr',
    rateLimit: { limit: 120, windowSeconds: 3600 },
    ipRateLimit: { limit: 600, windowSeconds: 3600 },
  },
  getBuyerHandshakeQrSchema,
  async ({ user, input }) =>
    getBuyerHandshakeQrForUser({
      actorUserId: user.id,
      appointmentId: input.appointmentId,
      database: db,
    })
);

export async function getBuyerHandshakeQrAction(
  rawInput: GetBuyerHandshakeQrInput
): Promise<ActionResult<{ handshakeQr: BuyerHandshakeQrDto | null }>> {
  return getBuyerHandshakeQrGateway(rawInput);
}

const completeAppointmentWithHandshakeGateway = createAuthenticatedAction(
  {
    actionName: 'appointments.complete_with_handshake',
    rateLimit: { limit: 20, windowSeconds: 300 },
    ipRateLimit: { limit: 120, windowSeconds: 300 },
  },
  completeAppointmentWithHandshakeSchema,
  async ({ user, input }) => {
    const res = await completeAppointmentWithHandshakeForSeller({
      actorUserId: user.id,
      appointmentId: input.appointmentId,
      handshakeInput: input.handshakeInput,
      database: db,
    });

    if (res.ok) {
      const target = await resolveAppointmentCacheTarget(
        input.appointmentId,
        db
      );
      updateStorefrontCacheTags({
        home: true,
        listingSlug: target.listingSlug,
        bundleSlug: target.bundleSlug,
        profileUsername: target.sellerUsername,
        extraProfileUsernames: [target.buyerUsername],
      });
      revalidatePath('/appointments');
      revalidatePath(`/appointments/${input.appointmentId}`);
      revalidatePath('/messages');
      revalidatePath('/dashboard/camcoin');
      revalidatePath('/dashboard/listings');
    }

    return res;
  }
);

export async function completeAppointmentWithHandshakeAction(
  rawInput: CompleteAppointmentWithHandshakeInput
): Promise<ActionResult<AppointmentTransitionActorDto>> {
  return completeAppointmentWithHandshakeGateway(rawInput);
}

const getBuyerMeetupVietQrGateway = createAuthenticatedAction(
  {
    actionName: 'appointments.get_buyer_meetup_vietqr',
    rateLimit: { limit: 60, windowSeconds: 3600 },
    ipRateLimit: { limit: 300, windowSeconds: 3600 },
  },
  getBuyerMeetupVietQrSchema,
  async ({ user, input }) =>
    getBuyerMeetupVietQrForUser({
      actorUserId: user.id,
      appointmentId: input.appointmentId,
      database: db,
    })
);

export async function getBuyerMeetupVietQrAction(
  rawInput: GetBuyerMeetupVietQrInput
): Promise<ActionResult<MeetupVietQrDto>> {
  return getBuyerMeetupVietQrGateway(rawInput);
}
