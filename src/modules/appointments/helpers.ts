import 'server-only';

import { and, eq, ne } from 'drizzle-orm';
import type { AppDatabase } from '@/db';
import { meetupAppointments } from '@/db/schema';
import { enqueueOutboxEvent, OUTBOX_TOPICS } from '@/lib/outbox';

export type AppointmentTxLike = Parameters<
  Parameters<AppDatabase['transaction']>[0]
>[0];

/**
 * Đóng toàn bộ các lời mời `PENDING_ACCEPT` khác trên cùng tin đăng khi 1 lịch hẹn hoàn tất (`COMPLETED_PASSED`)
 * — dùng chung giữa luồng xác nhận 2 chiều (`COMPLETE_PASSED`) và luồng QR Handshake (`completeAppointmentWithHandshakeInDomain`)
 * để không để lại lịch hẹn mồ côi trên tin đã `PASSED` (HIGH-07).
 */
export async function cancelPendingSiblingAppointmentsInTx(
  tx: AppointmentTxLike,
  params: {
    listingId: string;
    excludeAppointmentId: string;
    cancelledByUserId: string;
    now: Date;
  }
): Promise<number> {
  const cancelledSiblings = await tx
    .update(meetupAppointments)
    .set({
      status: 'CANCELLED_EARLY',
      updatedAt: params.now,
    })
    .where(
      and(
        eq(meetupAppointments.listingId, params.listingId),
        eq(meetupAppointments.status, 'PENDING_ACCEPT'),
        ne(meetupAppointments.id, params.excludeAppointmentId)
      )
    )
    .returning({
      id: meetupAppointments.id,
      buyerId: meetupAppointments.buyerId,
    });

  for (const sib of cancelledSiblings) {
    await enqueueOutboxEvent(tx, {
      topic: OUTBOX_TOPICS.APPOINTMENT_NOTIFY,
      aggregateId: sib.id,
      idempotencyKey: `appt-notify:cancelled:${sib.id}`,
      payload: {
        appointmentId: sib.id,
        eventType: 'CANCELLED_EARLY',
        cancelledByUserId: params.cancelledByUserId,
        recipientUserId: sib.buyerId,
      },
    });
  }

  return cancelledSiblings.length;
}
