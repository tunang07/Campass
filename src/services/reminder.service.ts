import 'server-only';

import { and, eq, gte, lte } from 'drizzle-orm';
import { db, type AppDatabase } from '@/db';
import {
  hanoiLandmarks,
  listings,
  meetupAppointments,
  users,
} from '@/db/schema';
import {
  buildAppointmentReminderEmailHtml,
  sendTransactionalEmail,
} from '@/lib/email';
import { consumeRateLimit } from '@/lib/rate-limit';

/**
 * Quét các lịch hẹn CONFIRMED_RESERVED sắp diễn ra trong vòng 2 giờ tới
 * và gửi email nhắc hẹn cho cả hai bên qua EmailProvider (EMAIL_MODE=console | brevo_live).
 */
export async function dispatchUpcomingAppointmentReminders(
  database: AppDatabase = db,
  now: Date = new Date()
): Promise<{ emailsDispatched: number }> {
  const twoHoursAhead = new Date(now.getTime() + 2 * 60 * 60 * 1000);

  const upcomingRows = await database
    .select({
      appointment: meetupAppointments,
      listingTitle: listings.title,
      landmarkName: hanoiLandmarks.name,
    })
    .from(meetupAppointments)
    .innerJoin(listings, eq(meetupAppointments.listingId, listings.id))
    .innerJoin(
      hanoiLandmarks,
      eq(meetupAppointments.meetupLandmarkId, hanoiLandmarks.id)
    )
    .where(
      and(
        eq(meetupAppointments.status, 'CONFIRMED_RESERVED'),
        gte(meetupAppointments.meetupScheduledAt, now),
        lte(meetupAppointments.meetupScheduledAt, twoHoursAhead)
      )
    )
    .limit(100);

  let emailsDispatched = 0;

  for (const row of upcomingRows) {
    const [buyerRows, sellerRows] = await Promise.all([
      database
        .select()
        .from(users)
        .where(eq(users.id, row.appointment.buyerId))
        .limit(1),
      database
        .select()
        .from(users)
        .where(eq(users.id, row.appointment.sellerId))
        .limit(1),
    ]);

    const scheduledAtText = row.appointment.meetupScheduledAt.toLocaleString(
      'vi-VN',
      {
        timeZone: 'Asia/Ho_Chi_Minh',
        dateStyle: 'medium',
        timeStyle: 'short',
      }
    );

    for (const recipient of [buyerRows[0], sellerRows[0]]) {
      if (!recipient || recipient.deletedAt) continue;

      // Khóa Idempotency chống gửi trùng email nhắc hẹn khi cron quét nhiều lần trong cửa sổ 2h
      const onceGuard = await consumeRateLimit({
        key: `appt_reminder_2h:${row.appointment.id}:${recipient.id}`,
        limit: 1,
        windowSeconds: 24 * 3600,
        database,
        now,
      });
      if (!onceGuard.allowed) {
        continue;
      }

      const mailRes = await sendTransactionalEmail(
        {
          to: recipient.email,
          tag: 'APPOINTMENT_REMINDER',
          subject: `[CamPass Nhắc Hẹn] Sau 2 giờ nữa xem "${row.listingTitle}" (#${row.appointment.appointmentCode})`,
          html: buildAppointmentReminderEmailHtml({
            recipientName: recipient.fullName,
            listingTitle: row.listingTitle,
            landmarkName: row.landmarkName,
            scheduledAtText,
            appointmentCode: row.appointment.appointmentCode,
          }),
        },
        { database }
      );

      if (mailRes.delivered) {
        emailsDispatched += 1;
      }
    }
  }

  return { emailsDispatched };
}
