import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { drizzle } from 'drizzle-orm/pglite';
import { describe, expect, it } from 'vitest';
import {
  getOrCreateConversationForBuyer,
  sendChatMessageForUser,
} from '@/actions/chat.actions';
import type { AppDatabase } from '@/db';
import { applyMigrationsToPglite } from '@/db/migrate-runner';
import * as schema from '@/db/schema';
import { DEMO_USERS, seedDatabase } from '@/db/seed';
import {
  createAppointmentInDatabase,
  getAppointmentDetailForParticipant,
  transitionAppointmentState,
} from '@/services/appointment.service';
import { searchListings } from '@/services/search.service';

describe('Phase 6 DoD (Core MVP Milestone #1) — Chat Realtime RLS, Appointment State Machine, Partial Unique Index & 0 IDOR', () => {
  it('completes full end-to-end flow: Search -> Chat -> Book -> Reserve (Partial Unique Index & Phone Decrypt) -> Complete Pass with 0 IDOR', async () => {
    const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    try {
      await applyMigrationsToPglite(pglite);
      const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
      await seedDatabase(testDb);

      const now = new Date('2026-12-15T02:00:00.000Z'); // 09:00 AM Vietnam time
      const searchRes = await searchListings(
        { query: 'giai tich bach khoa' },
        testDb
      );
      const targetListing = searchRes.items[0]!;

      // 1. Buyer (Linh) opens chat with Seller (Minh) and exchanges messages
      const convRes = await getOrCreateConversationForBuyer(
        DEMO_USERS.linhFpt.id,
        targetListing.id,
        testDb
      );
      expect(convRes.ok).toBe(true);
      if (!convRes.ok) throw new Error('Expected conv');

      const msgRes = await sendChatMessageForUser(
        DEMO_USERS.linhFpt.id,
        {
          conversationId: convRes.data.conversationId,
          content: 'Chào bạn, sách Giải tích MI1111 còn không? Mình hẹn ở Ga Cát Linh nhé!',
          messageType: 'TEXT',
        },
        testDb
      );
      expect(msgRes.ok).toBe(true);

      // IDOR Check on Chat: 3rd party (Nam) CANNOT post into Linh & Minh's conversation
      const chatIdor = await sendChatMessageForUser(
        DEMO_USERS.namMinor17.id,
        {
          conversationId: convRes.data.conversationId,
          content: 'Mình xen vào phòng chat của người khác',
          messageType: 'TEXT',
        },
        testDb
      );
      expect(chatIdor.ok).toBe(false);
      if (!chatIdor.ok) {
        expect(chatIdor.code).toBe('FORBIDDEN');
      }

      // RLS Realtime SELECT Check: authenticated Linh can SELECT her messages, authenticated Nam sees 0 rows!
      await pglite.exec(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '${DEMO_USERS.linhFpt.id}';
      `);
      const linhVisibleMsgs = await pglite.query(
        'SELECT id FROM public.messages WHERE conversation_id = $1',
        [convRes.data.conversationId]
      );
      await pglite.exec('COMMIT;');
      expect(linhVisibleMsgs.rows.length).toBeGreaterThanOrEqual(1);

      await pglite.exec(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '${DEMO_USERS.namMinor17.id}';
      `);
      const namVisibleMsgs = await pglite.query(
        'SELECT id FROM public.messages WHERE conversation_id = $1',
        [convRes.data.conversationId]
      );
      await pglite.exec('COMMIT;');
      expect(namVisibleMsgs.rows).toHaveLength(0);

      // 2. Minor 16-17 Nighttime Guard: Nam (17yo) tries to book at 21:00 Vietnam time (14:00 UTC) -> BLOCKED
      const blockedNightTimeForMinor = await createAppointmentInDatabase(
        {
          buyerId: DEMO_USERS.namMinor17.id,
          listingId: targetListing.id,
          meetupLandmarkId: 1,
          meetupScheduledAt: new Date('2026-12-16T14:00:00.000Z'), // 21:00 Vietnam
        },
        testDb,
        now
      );
      expect(blockedNightTimeForMinor.ok).toBe(false);
      if (!blockedNightTimeForMinor.ok) {
        expect(blockedNightTimeForMinor.code).toBe('AGE_RESTRICTED');
      }

      // 3. Both Linh and Nam create valid daytime PENDING_ACCEPT requests on the same listing
      const daytimeMeetup = new Date('2026-12-16T03:00:00.000Z'); // 10:00 AM Vietnam
      const apptLinh = await createAppointmentInDatabase(
        {
          buyerId: DEMO_USERS.linhFpt.id,
          listingId: targetListing.id,
          meetupLandmarkId: 1,
          meetupScheduledAt: daytimeMeetup,
        },
        testDb,
        now
      );
      const apptNam = await createAppointmentInDatabase(
        {
          buyerId: DEMO_USERS.namMinor17.id,
          listingId: targetListing.id,
          meetupLandmarkId: 1,
          meetupScheduledAt: daytimeMeetup,
          idempotencyKey: 'nam-second-request',
        },
        testDb,
        now
      );
      expect(apptLinh.ok).toBe(true);
      expect(apptNam.ok).toBe(true);
      if (!apptLinh.ok || !apptNam.ok) throw new Error('Expected appts');

      // Before acceptance (PENDING_ACCEPT), phone MUST NOT be decrypted!
      const beforeAcceptView = await getAppointmentDetailForParticipant(
        DEMO_USERS.linhFpt.id,
        apptLinh.data.appointmentId,
        testDb
      );
      expect(beforeAcceptView?.counterpartyUnlockedPhone).toBeNull();

      // 4. Seller (Minh) accepts Linh's appointment -> CONFIRMED_RESERVED
      const acceptLinh = await transitionAppointmentState({
        actorUserId: DEMO_USERS.minhHust.id,
        appointmentId: apptLinh.data.appointmentId,
        transition: 'ACCEPT_RESERVE',
        database: testDb,
        now,
      });
      expect(acceptLinh.ok).toBe(true);

      // Seller tries to ALSO accept Nam's appointment while Linh's is CONFIRMED_RESERVED -> CONFLICT
      const doubleAccept = await transitionAppointmentState({
        actorUserId: DEMO_USERS.minhHust.id,
        appointmentId: apptNam.data.appointmentId,
        transition: 'ACCEPT_RESERVE',
        database: testDb,
        now,
      });
      expect(doubleAccept.ok).toBe(false);
      if (!doubleAccept.ok) {
        expect(doubleAccept.code).toBe('CONFLICT');
      }

      // Now in CONFIRMED_RESERVED, Linh sees Minh's decrypted phone, and 3rd-party Nam gets null (0 IDOR)!
      const confirmedView = await getAppointmentDetailForParticipant(
        DEMO_USERS.linhFpt.id,
        apptLinh.data.appointmentId,
        testDb
      );
      expect(confirmedView?.counterpartyUnlockedPhone).toBe(
        DEMO_USERS.minhHust.rawPhone
      );

      const thirdPartyIdorView = await getAppointmentDetailForParticipant(
        DEMO_USERS.namMinor17.id,
        apptLinh.data.appointmentId,
        testDb
      );
      expect(thirdPartyIdorView).toBeNull();

      // 5. Complete Pass 1-tap -> COMPLETED_PASSED & listing becomes PASSED
      const completed = await transitionAppointmentState({
        actorUserId: DEMO_USERS.minhHust.id,
        appointmentId: apptLinh.data.appointmentId,
        transition: 'COMPLETE_PASSED',
        database: testDb,
        now,
      });
      expect(completed.ok).toBe(true);

      // Once COMPLETED_PASSED, phone is automatically re-locked (not leaked forever after meetup!)
      const afterCompleteView = await getAppointmentDetailForParticipant(
        DEMO_USERS.linhFpt.id,
        apptLinh.data.appointmentId,
        testDb
      );
      expect(afterCompleteView?.appointment.status).toBe('COMPLETED_PASSED');
      expect(afterCompleteView?.listing.status).toBe('PASSED');
      expect(afterCompleteView?.counterpartyUnlockedPhone).toBeNull();
    } finally {
      await pglite.close();
    }
  });
});
