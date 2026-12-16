import 'server-only';

import { and, eq, gte, lte } from 'drizzle-orm';
import { db, type AppDatabase } from '@/db';
import { meetupAppointments, outboxEvents } from '@/db/schema';
import { OUTBOX_DEFAULT_MAX_ATTEMPTS, OUTBOX_TOPICS } from '@/lib/outbox';

/**
 * Quét các lịch hẹn CONFIRMED_RESERVED sắp diễn ra trong vòng <= 2 giờ tới
 * và xếp hàng nguyên tử (1 bulk INSERT idempotent, 0 vòng lặp N+1, 0 bắn email trực tiếp)
 * vào `outbox_events` với cùng khóa khử trùng `appt-rem-2h:${appointmentId}` của luồng duyệt hẹn.
 */
export async function dispatchUpcomingAppointmentReminders(
  database: AppDatabase = db,
  now: Date = new Date()
): Promise<{ emailsDispatched: number }> {
  const twoHoursAhead = new Date(now.getTime() + 2 * 60 * 60 * 1000);

  const upcomingRows = await database
    .select({
      id: meetupAppointments.id,
      appointmentCode: meetupAppointments.appointmentCode,
      listingId: meetupAppointments.listingId,
      buyerId: meetupAppointments.buyerId,
      sellerId: meetupAppointments.sellerId,
      meetupScheduledAt: meetupAppointments.meetupScheduledAt,
    })
    .from(meetupAppointments)
    .where(
      and(
        eq(meetupAppointments.status, 'CONFIRMED_RESERVED'),
        gte(meetupAppointments.meetupScheduledAt, now),
        lte(meetupAppointments.meetupScheduledAt, twoHoursAhead)
      )
    )
    .limit(100);

  if (upcomingRows.length === 0) {
    return { emailsDispatched: 0 };
  }

  const inserted = await database
    .insert(outboxEvents)
    .values(
      upcomingRows.map((appt) => ({
        topic: OUTBOX_TOPICS.APPOINTMENT_REMINDER_2H,
        aggregateId: appt.id,
        idempotencyKey: `appt-rem-2h:${appt.id}`,
        payload: {
          appointmentId: appt.id,
          appointmentCode: appt.appointmentCode,
          listingId: appt.listingId,
          buyerId: appt.buyerId,
          sellerId: appt.sellerId,
          meetupScheduledAtIso: appt.meetupScheduledAt.toISOString(),
        },
        status: 'PENDING' as const,
        attempts: 0,
        maxAttempts: OUTBOX_DEFAULT_MAX_ATTEMPTS,
        nextRetryAt: now,
      }))
    )
    .onConflictDoNothing({
      target: outboxEvents.idempotencyKey,
    })
    .returning({ id: outboxEvents.id });

  return { emailsDispatched: inserted.length };
}
