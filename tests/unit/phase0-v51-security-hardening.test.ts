import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { describe, expect, it } from 'vitest';
import type { AppDatabase } from '@/db';
import { applyMigrationsToPglite } from '@/db/migrate-runner';
import * as schema from '@/db/schema';
import { DEMO_USERS, seedDatabase } from '@/db/seed';
import {
  clearConsoleEmailsForTesting,
  getRecentConsoleEmailsForInspection,
} from '@/lib/email';
import {
  getBundleDetailBySlug,
  toggleBundleItemPassedForSeller,
} from '@/modules/bundles';
import { createListingForUser } from '@/modules/catalog';
import {
  completeOnboardingForIdentity,
  eraseAccountPiiInDatabase,
  requestEduVerificationOtpForUser,
  verifyEduVerificationOtpForUser,
} from '@/modules/identity';
import {
  getOrCreateConversationForBuyer,
  loadLatestConversationMessagesForPage,
  sendChatMessageForUser,
  syncConversationMessagesForUser,
} from '@/modules/messaging';
import {
  moderateListingAsStaff,
  setUserBanStatusAsStaff,
} from '@/modules/moderation';
import { getTrustPassportByUsername } from '@/modules/trust';
import {
  createAppointmentInDatabase,
  getAppointmentDetailForParticipant,
  transitionAppointmentState,
} from '@/modules/appointments';
import { searchListings } from '@/modules/search';
import {
  runFullSecurityAstAudit,
  scanUseServerSourceFile,
} from '../../scripts/verify-security-ast';

describe('CamPass v5.1 Phase 0 Red-Team Suite — P0-1/P0-2/P0-3, OTP Race, Tombstone, RLS Ban, Keyset Cursor & Chat >150', () => {
  it('[P0-1] passes full repository AST security audit and catches rogue use-server exports/params', () => {
    const repoAudit = runFullSecurityAstAudit();
    expect(repoAudit.ok).toBe(true);
    expect(repoAudit.violations).toHaveLength(0);
    expect(repoAudit.useServerFilesCount).toBe(12);

    // Negative test 1: Exporting *ForUser helper or accepting userId/db in 'use server' file
    const rogueHelperViolations = scanUseServerSourceFile(
      'src/actions/rogue.actions.ts',
      `'use server';
       export async function deleteListingForUser(userId: string, listingId: string, db?: unknown) {
         return { userId, listingId, db };
       }`
    );
    expect(
      rogueHelperViolations.some(
        (v) => v.rule === 'USE_SERVER_FORBIDDEN_HELPER_NAME'
      )
    ).toBe(true);
    expect(
      rogueHelperViolations.some(
        (v) => v.rule === 'USE_SERVER_FORBIDDEN_PARAM_NAME'
      )
    ).toBe(true);
    expect(
      rogueHelperViolations.some((v) => v.rule === 'USE_SERVER_BYPASSES_GATEWAY')
    ).toBe(true);

    // Negative test 2: Schema containing sellerId / buyerId inside Action Gateway call
    const rogueSchemaViolations = scanUseServerSourceFile(
      'src/actions/rogue-schema.actions.ts',
      `'use server';
       import { z } from 'zod';
       import { executeAuthenticatedAction } from '@/lib/security/action-gateway';
       const badSchema = z.object({ sellerId: z.string().uuid(), title: z.string() });
       export async function fakeCreateAction(raw: unknown) {
         return executeAuthenticatedAction({ actionName: 'bad' }, badSchema, raw, async () => ({ ok: true, data: null }));
       }`
    );
    expect(
      rogueSchemaViolations.some(
        (v) => v.rule === 'USE_SERVER_FORBIDDEN_PARAM_NAME'
      )
    ).toBe(true);
  });

  it('[P0-2 & P0-3] blocks Seller PIN leakage, blocks premature handover, and locks Bundle/Kernel moderation FSM', async () => {
    const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    try {
      await applyMigrationsToPglite(pglite);
      const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
      await seedDatabase(testDb);

      const bundle = await getBundleDetailBySlug(
        'combo-chuyen-tro-fpt-hoa-lac-5-mon',
        testDb
      );
      expect(bundle).not.toBeNull();
      const item1 = bundle!.items[0]!;
      const item2 = bundle!.items[1]!;

      // 1. P0-3: Hide item2 via report/moderation -> Seller CANNOT unhide via toggleBundleItemPassedForSeller OR raw SQL!
      await testDb
        .update(schema.listings)
        .set({ status: 'HIDDEN_REPORTED' })
        .where(eq(schema.listings.id, item2.id));

      const selfUnhideAttempt = await toggleBundleItemPassedForSeller(
        DEMO_USERS.linhFpt.id,
        {
          listingId: item2.id,
          bundleSlug: bundle!.bundle.slug,
          markAsPassed: false,
        },
        testDb
      );
      expect(selfUnhideAttempt.ok).toBe(false);
      if (!selfUnhideAttempt.ok) {
        expect(selfUnhideAttempt.code).toBe('FORBIDDEN');
      }

      // Direct SQL UPDATE out of HIDDEN_REPORTED without staff session variable MUST fail at PostgreSQL Kernel trigger!
      await expect(
        pglite.query(
          `UPDATE public.listings SET status = 'ACTIVE' WHERE id = $1`,
          [item2.id]
        )
      ).rejects.toThrow(/FSM_VIOLATION/i);

      // Staff moderation APPROVE_RESTORE sets campass.staff_moderation='on' in tx and succeeds
      const staffRestore = await moderateListingAsStaff(
        { listingId: item2.id, decision: 'APPROVE_RESTORE' },
        {
          database: testDb,
          overrideIdentity: {
            id: DEMO_USERS.adminHanoi.id,
            email: DEMO_USERS.adminHanoi.email,
            source: 'local_demo',
          },
        }
      );
      expect(staffRestore.ok && staffRestore.data.newStatus).toBe('ACTIVE');

      // 2. P0-2: Staked appointment NEVER leaks generatedHandoverPin to Seller and rejects premature COMPLETE_PASSED
      const bookNow = new Date('2026-12-15T02:00:00.000Z');
      const meetupAt = new Date('2026-12-16T04:00:00.000Z'); // +26h
      const createdAppt = await createAppointmentInDatabase(
        {
          buyerId: DEMO_USERS.minhHust.id,
          listingId: item1.id,
          meetupLandmarkId: bundle!.bundle.landmarkId,
          meetupScheduledAt: meetupAt,
          stakeCamCoin: true,
        },
        testDb,
        bookNow
      );
      if (!createdAppt.ok) throw new Error('Expected appt');

      const sellerAccept = await transitionAppointmentState({
        actorUserId: DEMO_USERS.linhFpt.id,
        appointmentId: createdAppt.data.appointmentId,
        transition: 'ACCEPT_RESERVE',
        enableCamCoinStakeOnAccept: true,
        database: testDb,
        now: bookNow,
      });
      expect(sellerAccept.ok).toBe(true);
      if (!sellerAccept.ok) throw new Error('Expected sellerAccept');
      expect('generatedHandoverPin' in sellerAccept.data).toBe(false);
      expect(JSON.stringify(sellerAccept.data)).not.toMatch(/\b\d{6}\b/);

      const sellerView = await getAppointmentDetailForParticipant(
        DEMO_USERS.linhFpt.id,
        createdAppt.data.appointmentId,
        testDb
      );
      const buyerView = await getAppointmentDetailForParticipant(
        DEMO_USERS.minhHust.id,
        createdAppt.data.appointmentId,
        testDb
      );
      expect(sellerView?.buyerHandoverPinToReadInPerson).toBeNull();
      expect('handoverPinEncrypted' in (sellerView?.appointment ?? {})).toBe(
        false
      );
      expect(buyerView?.buyerHandoverPinToReadInPerson).toMatch(/^\d{6}$/);

      // Even WITH the valid PIN, completing 20 hours before meetupScheduledAt is BLOCKED!
      const tooEarlyWithPin = await transitionAppointmentState({
        actorUserId: DEMO_USERS.linhFpt.id,
        appointmentId: createdAppt.data.appointmentId,
        transition: 'COMPLETE_PASSED',
        handoverPinInput: buyerView!.buyerHandoverPinToReadInPerson!,
        database: testDb,
        now: new Date('2026-12-15T08:00:00.000Z'),
      });
      expect(tooEarlyWithPin.ok).toBe(false);
      if (!tooEarlyWithPin.ok) {
        expect(tooEarlyWithPin.code).toBe('CONFLICT');
      }

      // Within meetup window, PIN completes handover
      const onTimeComplete = await transitionAppointmentState({
        actorUserId: DEMO_USERS.linhFpt.id,
        appointmentId: createdAppt.data.appointmentId,
        transition: 'COMPLETE_PASSED',
        handoverPinInput: buyerView!.buyerHandoverPinToReadInPerson!,
        database: testDb,
        now: meetupAt,
      });
      expect(onTimeComplete.ok && onTimeComplete.data.newStatus).toBe(
        'COMPLETED_PASSED'
      );

      // Seller CANNOT revert item1 back to ACTIVE via toggleBundleItemPassedForSeller after COMPLETED_PASSED!
      const revertCompleted = await toggleBundleItemPassedForSeller(
        DEMO_USERS.linhFpt.id,
        {
          listingId: item1.id,
          bundleSlug: bundle!.bundle.slug,
          markAsPassed: false,
        },
        testDb
      );
      expect(revertCompleted.ok).toBe(false);
      if (!revertCompleted.ok) {
        expect(revertCompleted.code).toBe('CONFLICT');
      }
    } finally {
      await pglite.close();
    }
  });

  it('[P1 Concurrency & PDPL Tombstone] withstands 30 concurrent .edu.vn OTP verifications (1x reward) and blocks post-erasure bonus farming', async () => {
    const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    try {
      await applyMigrationsToPglite(pglite);
      const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
      await seedDatabase(testDb);
      clearConsoleEmailsForTesting();

      const studentId = '77777777-7777-4777-8777-777777777771';
      const studentId2 = '77777777-7777-4777-8777-777777777772';
      const eduEmail = 'concurrent.k69@sis.hust.edu.vn';

      const onboard1 = await completeOnboardingForIdentity(
        { id: studentId, email: 'k69.personal@gmail.com' },
        {
          username: 'hust_k69_race',
          fullName: 'Trần Quốc Bảo',
          dateOfBirth: '2005-06-15',
          persona: 'UNIVERSITY_STUDENT',
          hanoiDistrict: 'HAI_BA_TRUNG',
          primaryLandmarkId: 1,
          rawPhone: '0988112233',
          acceptTerms: true,
        },
        testDb
      );
      expect(onboard1.ok).toBe(true);

      const reqOtp = await requestEduVerificationOtpForUser(
        { id: studentId, fullName: 'Trần Quốc Bảo' },
        eduEmail,
        testDb
      );
      expect(reqOtp.ok).toBe(true);
      const otp = getRecentConsoleEmailsForInspection()[0]?.extractedOtp;
      expect(otp).toMatch(/^\d{6}$/);

      // Fire 30 concurrent OTP verification requests simultaneously!
      const raceResults = await Promise.all(
        Array.from({ length: 30 }, () =>
          verifyEduVerificationOtpForUser(studentId, otp!, testDb)
        )
      );
      const winners = raceResults.filter((r) => r.ok);
      expect(winners).toHaveLength(1);

      const userAfterOtp = (
        await testDb
          .select()
          .from(schema.users)
          .where(eq(schema.users.id, studentId))
      )[0]!;
      expect(userAfterOtp.isEduVerified).toBe(true);
      expect(userAfterOtp.trustScore).toBe(125); // 100 + 25 strictly ONCE
      expect(userAfterOtp.camcoinBalance).toBe(250); // 100 + 150 strictly ONCE

      // Erase account -> physically deletes auth.users row & writes HMAC tombstone
      await eraseAccountPiiInDatabase(studentId, testDb);
      const authRowsAfter = await pglite.query(
        'SELECT id FROM auth.users WHERE id = $1',
        [studentId]
      );
      expect(authRowsAfter.rows).toHaveLength(0);

      // Re-registering a brand-new account and trying to re-claim the same .edu.vn email MUST be blocked by Tombstone!
      await completeOnboardingForIdentity(
        { id: studentId2, email: 'k69.remake@gmail.com' },
        {
          username: 'hust_k69_remake',
          fullName: 'Trần Quốc Bảo 2',
          dateOfBirth: '2005-06-15',
          persona: 'UNIVERSITY_STUDENT',
          hanoiDistrict: 'HAI_BA_TRUNG',
          primaryLandmarkId: 1,
          rawPhone: '',
          acceptTerms: true,
        },
        testDb
      );

      const farmAttempt = await requestEduVerificationOtpForUser(
        { id: studentId2, fullName: 'Trần Quốc Bảo 2' },
        eduEmail,
        testDb
      );
      expect(farmAttempt.ok).toBe(false);
      if (!farmAttempt.ok) {
        expect(farmAttempt.code).toBe('CONFLICT');
      }
    } finally {
      await pglite.close();
    }
  });

  it('[P1 Realtime RLS Ban, Keyset Cursor & Chat >150] cuts Realtime RLS immediately on ban, paginates 3 pages across all sort modes with 0 skips/dups, and retains newest >150 chat messages', async () => {
    const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    try {
      await applyMigrationsToPglite(pglite);
      const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
      await seedDatabase(testDb);

      // 1. Insert 15 extra active listings for Minh (mixed prices & timestamps) so Minh has > 16 items (also proves /u/[username] sellerId index!)
      for (let i = 1; i <= 15; i += 1) {
        const res = await createListingForUser(
          {
            id: DEMO_USERS.minhHust.id,
            dateOfBirth: DEMO_USERS.minhHust.dateOfBirth,
          },
          {
            title: `Giáo trình Đại số tuyến tính Bách Khoa tập ${String(i).padStart(2, '0')}`,
            description: 'Sách bài tập Đại số tuyến tính K68 còn rất mới',
            categoryId: 1,
            isGiveaway: false,
            isNegotiable: true,
            priceVnd: 30000 + (i % 5) * 15000, // intentional price ties to test composite cursor tie-breaking!
            condition: 'GOOD',
            hanoiDistrict: 'HAI_BA_TRUNG',
            landmarkId: 1,
            meetupNote: '',
            courseCode: 'MI1141',
            universityShortName: 'HUST',
            examTag: '',
            images: [],
          },
          testDb
        );
        expect(res.ok).toBe(true);
      }

      // Verify /u/[username] queries directly by sellerId (never loses items behind global 24-item feed)
      const minhPassport = await getTrustPassportByUsername(
        DEMO_USERS.minhHust.username,
        testDb
      );
      expect(minhPassport!.activeListings.length).toBeGreaterThanOrEqual(15);

      // 2. Scroll 3 pages (limit: 5) across ALL 4 sort shapes -> 0 duplicates, 0 skipped items!
      for (const mode of [
        { sort: 'newest' as const, query: undefined },
        { sort: 'newest' as const, query: 'dai so tuyen tinh' },
        { sort: 'price_asc' as const, query: undefined },
        { sort: 'price_desc' as const, query: undefined },
      ]) {
        const fullRun = await searchListings(
          { sort: mode.sort, query: mode.query, limit: 15 },
          testDb
        );
        expect(fullRun.items.length).toBe(15);

        const p1 = await searchListings(
          { sort: mode.sort, query: mode.query, limit: 5 },
          testDb
        );
        expect(p1.items).toHaveLength(5);
        expect(p1.nextCursor).toBeTruthy();

        const p2 = await searchListings(
          {
            sort: mode.sort,
            query: mode.query,
            limit: 5,
            cursor: p1.nextCursor!,
          },
          testDb
        );
        expect(p2.items).toHaveLength(5);
        expect(p2.nextCursor).toBeTruthy();

        const p3 = await searchListings(
          {
            sort: mode.sort,
            query: mode.query,
            limit: 5,
            cursor: p2.nextCursor!,
          },
          testDb
        );
        expect(p3.items).toHaveLength(5);

        const combinedIds = [
          ...p1.items.map((x) => x.id),
          ...p2.items.map((x) => x.id),
          ...p3.items.map((x) => x.id),
        ];
        expect(new Set(combinedIds).size).toBe(15);
        expect(combinedIds).toEqual(fullRun.items.map((x) => x.id));
      }

      // 3. Chat >150 messages retention + same-millisecond Delta Sync + Realtime RLS immediate ban cut-off
      const targetListingId = minhPassport!.activeListings[0]!.id;
      const convRes = await getOrCreateConversationForBuyer(
        DEMO_USERS.linhFpt.id,
        targetListingId,
        testDb
      );
      if (!convRes.ok) throw new Error('Expected conv');
      const convId = convRes.data.conversationId;

      const baseMs = Date.parse('2026-12-15T09:00:00.000Z');
      const bulkMessages = Array.from({ length: 165 }, (_, idx) => ({
        conversationId: convId,
        senderId:
          idx % 2 === 0 ? DEMO_USERS.linhFpt.id : DEMO_USERS.minhHust.id,
        messageType: 'TEXT' as const,
        content: `Tin nhắn kiểm thử thứ #${idx + 1}`,
        createdAt: new Date(baseMs + idx * 1000),
      }));
      await testDb.insert(schema.messages).values(bulkMessages);

      const pageMsgs = await loadLatestConversationMessagesForPage(
        convId,
        150,
        testDb
      );
      expect(pageMsgs).toHaveLength(150);
      expect(pageMsgs[0]?.content).toBe('Tin nhắn kiểm thử thứ #16');
      expect(pageMsgs[149]?.content).toBe('Tin nhắn kiểm thử thứ #165');

      const lastLoaded = pageMsgs[149]!;
      // Send message #166 at the EXACT SAME timestamp as #165 to prove tuple (created_at, id) Delta Sync
      const msg166 = await sendChatMessageForUser(
        DEMO_USERS.minhHust.id,
        {
          conversationId: convId,
          content: 'Tin nhắn #166 cùng mili-giây vẫn đồng bộ đủ',
          messageType: 'TEXT',
        },
        testDb,
        new Date(lastLoaded.createdAt)
      );
      expect(msg166.ok).toBe(true);

      // Ensure message #166 has UUID > lastLoaded.id or newer timestamp; test sync after #164
      const cursor164 = pageMsgs[148]!;
      const delta = await syncConversationMessagesForUser(
        DEMO_USERS.linhFpt.id,
        {
          conversationId: convId,
          afterIso: cursor164.createdAt,
          afterId: cursor164.id,
        },
        testDb
      );
      expect(delta.ok).toBe(true);
      if (delta.ok) {
        expect(delta.data.length).toBe(2);
        expect(
          delta.data.some((m) => m.content.includes('#166'))
        ).toBe(true);
      }

      // Before ban: Linh sees messages via Realtime RLS
      const beforeBanRls = await pglite.transaction(async (tx) => {
        await tx.exec('SET LOCAL ROLE authenticated');
        await tx.exec(
          `SELECT set_config('request.jwt.claim.sub', '${DEMO_USERS.linhFpt.id}', true)`
        );
        return tx.query(
          'SELECT id FROM public.messages WHERE conversation_id = $1 LIMIT 5',
          [convId]
        );
      });
      expect(beforeBanRls.rows.length).toBe(5);

      // Admin bans Linh -> Realtime RLS immediately returns 0 rows AND Linh's active listings are paused!
      const banRes = await setUserBanStatusAsStaff(
        {
          targetUserId: DEMO_USERS.linhFpt.id,
          isBanned: true,
          reason: 'Kiểm thử thu hồi quyền Realtime tức thì khi bị Ban',
        },
        {
          database: testDb,
          overrideIdentity: {
            id: DEMO_USERS.adminHanoi.id,
            email: DEMO_USERS.adminHanoi.email,
            source: 'local_demo',
          },
        }
      );
      expect(banRes.ok).toBe(true);

      const afterBanRls = await pglite.transaction(async (tx) => {
        await tx.exec('SET LOCAL ROLE authenticated');
        await tx.exec(
          `SELECT set_config('request.jwt.claim.sub', '${DEMO_USERS.linhFpt.id}', true)`
        );
        return tx.query(
          'SELECT id FROM public.messages WHERE conversation_id = $1 LIMIT 5',
          [convId]
        );
      });
      expect(afterBanRls.rows).toHaveLength(0);

      const linhActiveListingsAfterBan = await testDb
        .select({ id: schema.listings.id })
        .from(schema.listings)
        .where(
          sql`${schema.listings.sellerId} = ${DEMO_USERS.linhFpt.id} AND ${schema.listings.status} = 'ACTIVE'`
        );
      expect(linhActiveListingsAfterBan).toHaveLength(0);
    } finally {
      await pglite.close();
    }
  });
});
