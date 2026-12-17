import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import {
  getOrCreateConversationForBuyer,
  sendChatMessageForUser,
} from '@/modules/messaging';
import { createListingForUser } from '@/modules/catalog';
import { syncGuestFavoritesForUser } from '@/modules/wishlist';
import { POST as postAnalyzePhoto } from '@/app/api/listings/analyze-photo/route';
import { renderBundlePosterResponse } from '@/lib/og/render-bundle-poster';
import { extractQueryRows, type AppDatabase } from '@/db';
import { applyMigrationsToPglite } from '@/db/migrate-runner';
import * as schema from '@/db/schema';
import { DEMO_USERS, seedDatabase } from '@/db/seed';
import {
  analyzeListingPhotoForUser,
  sanitizePhotoAnalysisOutput,
} from '@/lib/media/analyze-photo';
import {
  getVietnameseOgFonts,
  isAllowedImageKitPosterUrl,
  loadPosterImageDataUri,
} from '@/lib/og/vietnamese-fonts';
import { groupSavedListingsBySeller } from '@/lib/wishlist/group-by-seller';
import {
  createAppointmentInDatabase,
  getAppointmentDetailForParticipant,
  revealAppointmentPhoneForParticipant,
  transitionAppointmentState,
} from '@/modules/appointments';
import type { ListingCardDto } from '@/modules/search';

const PNG_MAGIC_BYTES = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function readPngDimensions(bytes: Uint8Array): { width: number; height: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    width: view.getUint32(16, false),
    height: view.getUint32(20, false),
  };
}

describe('Phase 2 — 6 Technical Gates (Poster PNG, Early Access 15m, 2-Sided <=150k, Click-to-Reveal Phone, Analyze Photo Guard & Guest Sync / Grouped Wishlist)', () => {
  it('[Gate 1] generates valid Vietnamese PNG posters for square (1080x1080) & story (1080x1920) with local fonts + SSRF image protection', async () => {
    const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    try {
      await applyMigrationsToPglite(pglite);
      const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
      await seedDatabase(testDb);

      // 1. Local Be Vietnam Pro fonts cached in memory (0 runtime Google Fonts fetch)
      const fonts1 = await getVietnameseOgFonts();
      const fonts2 = await getVietnameseOgFonts();
      expect(fonts1).toHaveLength(2);
      expect(fonts1).toBe(fonts2); // module-level cache hit
      expect(fonts1[0]?.data.byteLength).toBeGreaterThan(50_000);
      expect(fonts1[1]?.data.byteLength).toBeGreaterThan(50_000);

      // 2. Local demo image -> Base64 Data URI; path traversal & SSRF hosts strictly rejected
      const localDemoUri = await loadPosterImageDataUri(
        '/images/demo/quat-cay-senko.jpg'
      );
      expect(localDemoUri?.startsWith('data:image/jpeg;base64,')).toBe(true);

      expect(
        await loadPosterImageDataUri('/images/demo/../../package.json')
      ).toBeNull();
      expect(
        isAllowedImageKitPosterUrl(
          'https://ik.imagekit.io/campass/demo.webp',
          'https://ik.imagekit.io/campass'
        )
      ).toBe(true);
      expect(
        isAllowedImageKitPosterUrl(
          'http://127.0.0.1:8080/internal.png',
          'https://ik.imagekit.io/campass'
        )
      ).toBe(false);
      expect(
        isAllowedImageKitPosterUrl(
          'https://169.254.169.254/latest/meta-data/',
          'https://ik.imagekit.io/campass'
        )
      ).toBe(false);
      expect(
        isAllowedImageKitPosterUrl(
          'https://evil.example.com/spoof.jpg',
          'https://ik.imagekit.io/campass'
        )
      ).toBe(false);
      expect(
        await loadPosterImageDataUri(
          'data:image/svg+xml;base64,PHN2Zy8+'
        )
      ).toBeNull();

      // 3. Render real PNG for ?format=square (1080x1080)
      const squareResp = await renderBundlePosterResponse({
        slug: 'combo-chuyen-tro-fpt-hoa-lac-5-mon',
        format: 'square',
        database: testDb,
      });
      expect(squareResp.status).toBe(200);
      expect(squareResp.headers.get('content-type')).toContain('image/png');
      const squareBytes = new Uint8Array(await squareResp.arrayBuffer());
      expect(Array.from(squareBytes.slice(0, 8))).toEqual(PNG_MAGIC_BYTES);
      expect(readPngDimensions(squareBytes)).toEqual({
        width: 1080,
        height: 1080,
      });

      // 4. Render real PNG for ?format=story (1080x1920)
      const storyResp = await renderBundlePosterResponse({
        slug: 'combo-chuyen-tro-fpt-hoa-lac-5-mon',
        format: 'story',
        database: testDb,
      });
      expect(storyResp.status).toBe(200);
      expect(storyResp.headers.get('content-type')).toContain('image/png');
      const storyBytes = new Uint8Array(await storyResp.arrayBuffer());
      expect(Array.from(storyBytes.slice(0, 8))).toEqual(PNG_MAGIC_BYTES);
      expect(readPngDimensions(storyBytes)).toEqual({
        width: 1080,
        height: 1920,
      });
    } finally {
      await pglite.close();
    }
  }, 45_000);

  it('[Gate 2] enforces 15-minute Anti-Scalper Early Access on 0đ listings at minute 5 and opens after minute 15', async () => {
    const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    try {
      await applyMigrationsToPglite(pglite);
      const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
      await seedDatabase(testDb);

      const createdAt = new Date('2026-12-15T02:00:00.000Z'); // 09:00 Vietnam
      const minute5 = new Date(createdAt.getTime() + 5 * 60 * 1000);
      const minute16 = new Date(createdAt.getTime() + 16 * 60 * 1000);
      const meetupAt = new Date('2026-12-15T08:00:00.000Z'); // 15:00 Vietnam (daytime safe for 16-17)

      const created = await createListingForUser(
        {
          id: DEMO_USERS.minhHust.id,
          dateOfBirth: DEMO_USERS.minhHust.dateOfBirth,
        },
        {
          title: 'Tặng 0đ Đề cương Giải tích & Vật lý đại cương HUST',
          description: 'Sách sạch sẽ không ghi bậy, tặng cho khóa dưới Bách Khoa.',
          categoryId: 1,
          isGiveaway: true,
          isNegotiable: false,
          priceVnd: 0,
          condition: 'GOOD',
          hanoiDistrict: 'HAI_BA_TRUNG',
          landmarkId: 1,
          meetupNote: 'Cổng Parabol',
          courseCode: 'MI1111',
          universityShortName: 'HUST',
          examTag: '',
          images: [],
        },
        testDb,
        createdAt
      );
      expect(created.ok).toBe(true);
      if (!created.ok) throw new Error('Expected giveaway listing');

      // Pin exact createdAt in DB for deterministic minute-5 / minute-16 test
      await testDb
        .update(schema.listings)
        .set({ createdAt })
        .where(eq(schema.listings.id, created.data.listingId));

      // Minute 5: Unverified account (namMinor17, isEduVerified = false) MUST be rejected on chat & appointment!
      const blockedChatMin5 = await getOrCreateConversationForBuyer(
        DEMO_USERS.namMinor17.id,
        created.data.listingId,
        testDb,
        minute5
      );
      expect(blockedChatMin5.ok).toBe(false);
      if (!blockedChatMin5.ok) {
        expect(blockedChatMin5.code).toBe('FORBIDDEN');
        expect(blockedChatMin5.message).toContain('.edu.vn');
      }

      const blockedApptMin5 = await createAppointmentInDatabase(
        {
          buyerId: DEMO_USERS.namMinor17.id,
          listingId: created.data.listingId,
          meetupLandmarkId: 1,
          meetupScheduledAt: meetupAt,
          idempotencyKey: 'early-access-blocked-min5',
        },
        testDb,
        minute5
      );
      expect(blockedApptMin5.ok).toBe(false);
      if (!blockedApptMin5.ok) {
        expect(blockedApptMin5.code).toBe('FORBIDDEN');
      }

      // Minute 5: Verified .edu.vn student with trustScore >= 110 (linhFpt) IS allowed immediately!
      const allowedEduChatMin5 = await getOrCreateConversationForBuyer(
        DEMO_USERS.linhFpt.id,
        created.data.listingId,
        testDb,
        minute5
      );
      expect(allowedEduChatMin5.ok).toBe(true);
      if (!allowedEduChatMin5.ok) throw new Error('Expected edu chat open');

      // Seller (minhHust) is ALWAYS exempt during minute 5 when replying in conversation
      const sellerReplyMin5 = await sendChatMessageForUser(
        DEMO_USERS.minhHust.id,
        {
          conversationId: allowedEduChatMin5.data.conversationId,
          content: 'Chào bạn, sách vẫn còn nhé!',
          messageType: 'TEXT',
        },
        testDb,
        minute5
      );
      expect(sellerReplyMin5.ok).toBe(true);

      // Minute 16 (after 15 minutes): Unverified account (namMinor17) IS NOW ALLOWED on both chat & appointment!
      const allowedChatMin16 = await getOrCreateConversationForBuyer(
        DEMO_USERS.namMinor17.id,
        created.data.listingId,
        testDb,
        minute16
      );
      expect(allowedChatMin16.ok).toBe(true);

      const allowedApptMin16 = await createAppointmentInDatabase(
        {
          buyerId: DEMO_USERS.namMinor17.id,
          listingId: created.data.listingId,
          meetupLandmarkId: 1,
          meetupScheduledAt: meetupAt,
          idempotencyKey: 'early-access-open-min16',
        },
        testDb,
        minute16
      );
      expect(allowedApptMin16.ok).toBe(true);
    } finally {
      await pglite.close();
    }
  });

  it('[Gate 3 & Gate 4] enforces 2-sided <=150k confirmation (blocks 1-sided farming), enforces PIN on >150k & 16-17, and secures Click-to-Reveal Phone with rate-limit & audit log', async () => {
    const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    try {
      await applyMigrationsToPglite(pglite);
      const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
      await seedDatabase(testDb);

      const now = new Date('2026-12-15T02:00:00.000Z');
      const meetupAt = new Date('2026-12-15T08:00:00.000Z'); // 15:00 Vietnam

      // A. Low-value <= 150k both-adult listing (giai tich, 45.000đ)
      const lowListing = (
        await testDb
          .select()
          .from(schema.listings)
          .where(
            eq(
              schema.listings.slug,
              'giai-tich-1-mi1111-dai-hoc-bach-khoa-ha-noi'
            )
          )
      )[0]!;

      const minhBefore = (
        await testDb
          .select()
          .from(schema.users)
          .where(eq(schema.users.id, DEMO_USERS.minhHust.id))
      )[0]!;

      const apptLow = await createAppointmentInDatabase(
        {
          buyerId: DEMO_USERS.linhFpt.id,
          listingId: lowListing.id,
          meetupLandmarkId: 1,
          meetupScheduledAt: meetupAt,
          idempotencyKey: 'phase2-2sided-low',
        },
        testDb,
        now
      );
      expect(apptLow.ok).toBe(true);
      if (!apptLow.ok) throw new Error('Expected low appt');

      // Gate 4 check: Chat MEETUP_PROPOSAL message MUST NOT contain plaintext phone numbers!
      const proposalMsgs = await testDb
        .select()
        .from(schema.messages)
        .where(eq(schema.messages.messageType, 'MEETUP_PROPOSAL'));
      expect(proposalMsgs.length).toBeGreaterThanOrEqual(1);
      for (const m of proposalMsgs) {
        const serialized = JSON.stringify(m);
        expect(serialized).not.toContain(DEMO_USERS.minhHust.rawPhone);
        expect(serialized).not.toContain(DEMO_USERS.linhFpt.rawPhone);
      }

      const acceptedLow = await transitionAppointmentState({
        actorUserId: DEMO_USERS.minhHust.id,
        appointmentId: apptLow.data.appointmentId,
        transition: 'ACCEPT_RESERVE',
        database: testDb,
        now,
      });
      expect(acceptedLow.ok).toBe(true);

      // Gate 4: Click-to-Reveal Phone works during CONFIRMED_RESERVED, logs audit trail, and rate-limits after 5 calls
      const detailNoPhone = await getAppointmentDetailForParticipant(
        DEMO_USERS.linhFpt.id,
        apptLow.data.appointmentId,
        testDb
      );
      expect(detailNoPhone?.canRevealCounterpartyPhone).toBe(true);
      expect(JSON.stringify(detailNoPhone)).not.toContain(
        DEMO_USERS.minhHust.rawPhone
      );

      for (let i = 1; i <= 5; i += 1) {
        const rev = await revealAppointmentPhoneForParticipant({
          actorUserId: DEMO_USERS.linhFpt.id,
          appointmentId: apptLow.data.appointmentId,
          clientIp: '14.232.164.88',
          database: testDb,
          now,
        });
        expect(rev.ok).toBe(true);
        if (rev.ok) {
          expect(rev.data.phone).toBe(DEMO_USERS.minhHust.rawPhone);
          expect(rev.data.revealCount).toBe(i);
        }
      }

      // 6th reveal within 15 min -> RATE_LIMITED
      const revRateLimited = await revealAppointmentPhoneForParticipant({
        actorUserId: DEMO_USERS.linhFpt.id,
        appointmentId: apptLow.data.appointmentId,
        clientIp: '14.232.164.88',
        database: testDb,
        now,
      });
      expect(revRateLimited.ok).toBe(false);
      if (!revRateLimited.ok) {
        expect(revRateLimited.code).toBe('RATE_LIMITED');
      }

      // Verify DB audit log stored 5 entries and NO raw IP plaintext
      const apptAuditRow = (
        await testDb
          .select()
          .from(schema.meetupAppointments)
          .where(eq(schema.meetupAppointments.id, apptLow.data.appointmentId))
      )[0]!;
      expect(apptAuditRow.phoneRevealCount).toBe(5);
      expect(apptAuditRow.phoneRevealAuditLog).toHaveLength(5);
      expect(JSON.stringify(apptAuditRow.phoneRevealAuditLog)).not.toContain(
        '14.232.164.88'
      );

      // Gate 3: Seller clicks COMPLETE_PASSED alone -> MUST NOT complete or award CamCoin/trustScore!
      const oneSided1 = await transitionAppointmentState({
        actorUserId: DEMO_USERS.minhHust.id,
        appointmentId: apptLow.data.appointmentId,
        transition: 'COMPLETE_PASSED',
        database: testDb,
        now: meetupAt,
      });
      expect(oneSided1.ok).toBe(true);
      if (oneSided1.ok) {
        expect(oneSided1.data.newStatus).toBe('CONFIRMED_RESERVED');
        expect(oneSided1.data.awaitingCounterpartyConfirmation).toBe(true);
      }

      // Seller clicks a SECOND time trying to farm points alone -> STILL CONFIRMED_RESERVED, 0 reward!
      const oneSidedRepeat = await transitionAppointmentState({
        actorUserId: DEMO_USERS.minhHust.id,
        appointmentId: apptLow.data.appointmentId,
        transition: 'COMPLETE_PASSED',
        database: testDb,
        now: meetupAt,
      });
      expect(oneSidedRepeat.ok).toBe(true);
      if (oneSidedRepeat.ok) {
        expect(oneSidedRepeat.data.newStatus).toBe('CONFIRMED_RESERVED');
      }

      const minhAfterOneSide = (
        await testDb
          .select()
          .from(schema.users)
          .where(eq(schema.users.id, DEMO_USERS.minhHust.id))
      )[0]!;
      expect(minhAfterOneSide.camcoinBalance).toBe(minhBefore.camcoinBalance);
      expect(minhAfterOneSide.trustScore).toBe(minhBefore.trustScore);
      expect(minhAfterOneSide.completedPassesCount).toBe(
        minhBefore.completedPassesCount
      );

      // Buyer cross-confirms -> NOW transitions to COMPLETED_PASSED and awards trustScore + CamCoin!
      const crossConfirm = await transitionAppointmentState({
        actorUserId: DEMO_USERS.linhFpt.id,
        appointmentId: apptLow.data.appointmentId,
        transition: 'COMPLETE_PASSED',
        database: testDb,
        now: meetupAt,
      });
      expect(crossConfirm.ok).toBe(true);
      if (crossConfirm.ok) {
        expect(crossConfirm.data.newStatus).toBe('COMPLETED_PASSED');
        expect(crossConfirm.data.awaitingCounterpartyConfirmation).toBe(false);
      }

      const minhAfterBoth = (
        await testDb
          .select()
          .from(schema.users)
          .where(eq(schema.users.id, DEMO_USERS.minhHust.id))
      )[0]!;
      expect(minhAfterBoth.trustScore).toBe(minhBefore.trustScore + 5);
      expect(minhAfterBoth.completedPassesCount).toBe(
        minhBefore.completedPassesCount + 1
      );
      expect(minhAfterBoth.camcoinBalance).toBe(minhBefore.camcoinBalance + 15);

      // B. High-value > 150k listing (ban-phim-co, 280.000đ) -> MUST require 6-digit PIN (1-tap blocked!)
      const highListing = (
        await testDb
          .select()
          .from(schema.listings)
          .where(
            eq(
              schema.listings.slug,
              'ban-phim-co-akko-blue-switch-va-chuot-logitech-g102'
            )
          )
      )[0]!;
      const apptHigh = await createAppointmentInDatabase(
        {
          buyerId: DEMO_USERS.linhFpt.id,
          listingId: highListing.id,
          meetupLandmarkId: 1,
          meetupScheduledAt: meetupAt,
          idempotencyKey: 'phase2-high-value-pin',
        },
        testDb,
        now
      );
      if (!apptHigh.ok) throw new Error('Expected high appt');

      const acceptHigh = await transitionAppointmentState({
        actorUserId: highListing.sellerId,
        appointmentId: apptHigh.data.appointmentId,
        transition: 'ACCEPT_RESERVE',
        database: testDb,
        now,
      });
      expect(acceptHigh.ok).toBe(true);
      if (!acceptHigh.ok) throw new Error('Expected acceptHigh');
      expect(acceptHigh.data.requiresPin).toBe(true);
      expect('generatedHandoverPin' in acceptHigh.data).toBe(false);
      const buyerHighDetail = await getAppointmentDetailForParticipant(
        DEMO_USERS.linhFpt.id,
        apptHigh.data.appointmentId,
        testDb
      );
      const highPin = buyerHighDetail?.buyerHandoverPinToReadInPerson ?? '';
      expect(highPin).toMatch(/^\d{6}$/);

      // Attempting 1-tap without PIN on > 150k listing MUST fail!
      const noPinHigh = await transitionAppointmentState({
        actorUserId: highListing.sellerId,
        appointmentId: apptHigh.data.appointmentId,
        transition: 'COMPLETE_PASSED',
        database: testDb,
        now: meetupAt,
      });
      expect(noPinHigh.ok).toBe(false);
      if (!noPinHigh.ok) {
        expect(noPinHigh.code).toBe('VALIDATION_ERROR');
      }

      // Entering valid 6-digit PIN completes > 150k listing cleanly
      const withPinHigh = await transitionAppointmentState({
        actorUserId: highListing.sellerId,
        appointmentId: apptHigh.data.appointmentId,
        transition: 'COMPLETE_PASSED',
        handoverPinInput: highPin,
        database: testDb,
        now: meetupAt,
      });
      expect(withPinHigh.ok).toBe(true);
      if (withPinHigh.ok) {
        expect(withPinHigh.data.newStatus).toBe('COMPLETED_PASSED');
      }

      // C. Minor 16-17 involved on <= 150k listing (ban-hoc, 75.000đ) -> MUST ALSO require PIN!
      const minorLowListing = (
        await testDb
          .select()
          .from(schema.listings)
          .where(
            eq(schema.listings.slug, 'ban-hoc-gap-gon-chan-thep-60x40-xay-dung')
          )
      )[0]!;
      const apptMinor = await createAppointmentInDatabase(
        {
          buyerId: DEMO_USERS.namMinor17.id,
          listingId: minorLowListing.id,
          meetupLandmarkId: 1,
          meetupScheduledAt: meetupAt,
          idempotencyKey: 'phase2-minor-low-pin',
        },
        testDb,
        now
      );
      if (!apptMinor.ok) throw new Error('Expected minor appt');

      const acceptMinor = await transitionAppointmentState({
        actorUserId: minorLowListing.sellerId,
        appointmentId: apptMinor.data.appointmentId,
        transition: 'ACCEPT_RESERVE',
        database: testDb,
        now,
      });
      expect(acceptMinor.ok && acceptMinor.data.requiresPin).toBe(true);

      const noPinMinor = await transitionAppointmentState({
        actorUserId: minorLowListing.sellerId,
        appointmentId: apptMinor.data.appointmentId,
        transition: 'COMPLETE_PASSED',
        database: testDb,
        now: meetupAt,
      });
      expect(noPinMinor.ok).toBe(false);
    } finally {
      await pglite.close();
    }
  });

  it('[Gate 5] guards POST /api/listings/analyze-photo (requireUser, <=500KB, magic bytes, rate-limit, Zod sanitize & graceful degradation)', async () => {
    // 1. Unauthenticated request to Route Handler -> 401
    const unauthReq = new NextRequest(
      'http://localhost:3000/api/listings/analyze-photo',
      {
        method: 'POST',
        headers: { 'content-type': 'image/webp' },
        body: new Uint8Array([
          0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42,
          0x50, 0x56, 0x50, 0x38, 0x20,
        ]),
      }
    );
    const unauthResp = await postAnalyzePhoto(unauthReq);
    expect(unauthResp.status).toBe(401);

    const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    try {
      await applyMigrationsToPglite(pglite);
      const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
      await seedDatabase(testDb);

      const validWebp = new Uint8Array([
        0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
        0x56, 0x50, 0x38, 0x20,
      ]);

      // 2. Spoofed SVG rejected BEFORE Vision API is ever called
      let fetchCalled = 0;
      const svgPayload = new TextEncoder().encode(
        '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>'
      );
      const svgRes = await analyzeListingPhotoForUser({
        userId: DEMO_USERS.minhHust.id,
        imageBytes: svgPayload,
        declaredMime: 'image/webp',
        database: testDb,
        apiKeyOverride: 'fake-key',
        fetchImpl: async () => {
          fetchCalled += 1;
          return new Response('{}', { status: 200 });
        },
      });
      expect(svgRes.ok).toBe(false);
      if (!svgRes.ok) {
        expect(svgRes.status).toBe(400);
        expect(svgRes.code).toBe('INVALID_MAGIC_BYTES');
      }
      expect(fetchCalled).toBe(0);

      // 3. Oversized (> 500KB) rejected BEFORE Vision API is called
      const oversized = new Uint8Array(512 * 1024);
      oversized.set(validWebp, 0);
      const bigRes = await analyzeListingPhotoForUser({
        userId: DEMO_USERS.minhHust.id,
        imageBytes: oversized,
        declaredMime: 'image/webp',
        database: testDb,
        apiKeyOverride: 'fake-key',
        fetchImpl: async () => {
          fetchCalled += 1;
          return new Response('{}', { status: 200 });
        },
      });
      expect(bigRes.ok).toBe(false);
      if (!bigRes.ok) {
        expect(bigRes.status).toBe(413);
        expect(bigRes.code).toBe('FILE_TOO_LARGE');
      }
      expect(fetchCalled).toBe(0);

      // 4. Graceful Degradation when Vision API key is absent
      const fallbackRes = await analyzeListingPhotoForUser({
        userId: DEMO_USERS.minhHust.id,
        imageBytes: validWebp,
        declaredMime: 'image/webp',
        database: testDb,
        apiKeyOverride: '',
      });
      expect(fallbackRes.ok).toBe(true);
      if (fallbackRes.ok) {
        expect(fallbackRes.mode).toBe('manual_fallback');
        expect(fallbackRes.aiAvailable).toBe(false);
        expect(fallbackRes.suggestion).toBeNull();
      }

      // 5. Zod sanitization strips HTML & moderation blocks prohibited AI suggestions
      const sanitized = sanitizePhotoAnalysisOutput({
        title: '<b>Giáo trình Giải tích 1</b> MI1111',
        categorySlug: 'giao-trinh-dai-hoc',
        condition: 'LIKE_NEW',
        suggestedPriceVnd: 45000,
        courseCode: 'mi1111<script>',
        description: '<img src=x onerror=1>Sách mới 95%',
      });
      expect(sanitized).toMatchObject({
        title: 'Giáo trình Giải tích 1 MI1111',
        categorySlug: 'giao-trinh-dai-hoc',
        condition: 'LIKE_NEW',
        suggestedPriceVnd: 45000,
        courseCode: 'MI1111',
        description: 'Sách mới 95%',
      });

      const blockedSuggestion = sanitizePhotoAnalysisOutput({
        title: 'Pass pod chill vị đào 50ni',
        categorySlug: 'khac',
        condition: 'GOOD',
      });
      expect(blockedSuggestion).toBeNull();

      // 6. Rate-limit by userId (10 requests/hour -> 11th returns 429 RATE_LIMITED)
      const baseNow = new Date('2026-12-15T05:00:00.000Z');
      for (let i = 1; i <= 10; i += 1) {
        const r = await analyzeListingPhotoForUser({
          userId: DEMO_USERS.linhFpt.id,
          imageBytes: validWebp,
          declaredMime: 'image/webp',
          database: testDb,
          apiKeyOverride: '',
          now: baseNow,
        });
        expect(r.ok).toBe(true);
      }
      const eleventh = await analyzeListingPhotoForUser({
        userId: DEMO_USERS.linhFpt.id,
        imageBytes: validWebp,
        declaredMime: 'image/webp',
        database: testDb,
        apiKeyOverride: '',
        now: baseNow,
      });
      expect(eleventh.ok).toBe(false);
      if (!eleventh.ok) {
        expect(eleventh.status).toBe(429);
        expect(eleventh.code).toBe('RATE_LIMITED');
      }
    } finally {
      await pglite.close();
    }
  });

  it('[Gate 6] syncs guest favorites idempotently (Zod max 50, onConflictDoNothing) and groups saved wishlist by seller', async () => {
    const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    try {
      await applyMigrationsToPglite(pglite);
      const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
      await seedDatabase(testDb);

      const allListings = await testDb.select().from(schema.listings).limit(4);
      const id1 = allListings[0]!.id;
      const id2 = allListings[1]!.id;

      // Reject > 50 IDs via Zod
      const tooMany = Array.from({ length: 51 }, () => id1);
      const rejected51 = await syncGuestFavoritesForUser(
        DEMO_USERS.namMinor17.id,
        tooMany,
        testDb
      );
      expect(rejected51.ok).toBe(false);

      // Reject invalid non-UUID string
      const rejectedBadUuid = await syncGuestFavoritesForUser(
        DEMO_USERS.namMinor17.id,
        ['not-a-uuid'],
        testDb
      );
      expect(rejectedBadUuid.ok).toBe(false);

      // Sync valid guest IDs + duplicate + nonexistent UUID -> idempotent insert & exact favorites_count
      const nonExistentUuid = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
      const sync1 = await syncGuestFavoritesForUser(
        DEMO_USERS.namMinor17.id,
        [id1, id2, id1, nonExistentUuid],
        testDb
      );
      expect(sync1.ok).toBe(true);
      if (sync1.ok) {
        expect(sync1.data.syncedCount).toBe(2);
        expect(sync1.data.totalSavedIds.sort()).toEqual([id1, id2].sort());
      }

      // Calling sync a 2nd time with the same IDs -> onConflictDoNothing, syncedCount === 0, favorites_count NOT double-incremented!
      const sync2 = await syncGuestFavoritesForUser(
        DEMO_USERS.namMinor17.id,
        [id1, id2],
        testDb
      );
      expect(sync2.ok).toBe(true);
      if (sync2.ok) {
        expect(sync2.data.syncedCount).toBe(0);
      }

      const countCheck = await testDb
        .select({ favoritesCount: schema.listings.favoritesCount })
        .from(schema.listings)
        .where(eq(schema.listings.id, id1));
      expect(countCheck[0]?.favoritesCount).toBe(1);

      // Verify table count stays strictly 30 (26 core + auth_accounts in 0016 + cities/city_districts/city_safe_spots in 0020)
      const tblCount = extractQueryRows<{ cnt: number }>(
        await testDb.execute(sql`
          SELECT count(*)::int AS cnt
          FROM pg_tables
          WHERE schemaname = 'public'
            AND tablename <> '_campass_migrations'
        `)
      );
      expect(Number(tblCount[0]?.cnt ?? 0)).toBe(30);
    } finally {
      await pglite.close();
    }

    // Pure unit check for Wishlist Grouped by Seller
    const baseItem = (overrides: Partial<ListingCardDto>): ListingCardDto => ({
      id: '00000000-0000-4000-8000-000000000001',
      slug: 'item-1',
      sellerId: 'seller-a',
      bundleId: null,
      title: 'Giáo trình Giải tích 1',
      description: 'Mô tả',
      priceVnd: 45000,
      originalPriceVnd: 100000,
      isGiveaway: false,
      isNegotiable: true,
      condition: 'LIKE_NEW',
      status: 'ACTIVE',
      hanoiDistrict: 'HAI_BA_TRUNG',
      academicMeta: null,
      meetupNote: null,
      images: [],
      isBoosted: false,
      boostedUntil: null,
      createdAt: new Date('2026-12-12T00:00:00Z'),
      categoryName: 'Giáo trình',
      categorySlug: 'giao-trinh-dai-hoc',
      requiresAdult18Plus: false,
      landmarkId: 1,
      landmarkName: 'ĐH Bách Khoa Hà Nội',
      landmarkShortName: 'ĐH Bách Khoa',
      landmarkSafeHint: 'Cổng Parabol',
      landmarkIsMinorSafe: true,
      sellerUsername: 'minh_bk_k68',
      sellerFullName: 'Nguyễn Tuấn Minh',
      sellerIsEduVerified: true,
      sellerTrustScore: 125,
      ...overrides,
    });

    const grouped = groupSavedListingsBySeller([
      baseItem({
        id: '1',
        sellerId: 'seller-b',
        sellerUsername: 'linh_fpt_hl',
        sellerFullName: 'Trần Khánh Linh',
        priceVnd: 90000,
        title: 'Đèn bàn Rạng Đông',
      }),
      baseItem({
        id: '2',
        sellerId: 'seller-a',
        priceVnd: 45000,
        title: 'Giáo trình Giải tích 1',
      }),
      baseItem({
        id: '3',
        sellerId: 'seller-a',
        priceVnd: 75000,
        title: 'Bàn học gấp gọn',
      }),
      baseItem({
        id: '4',
        sellerId: 'seller-a',
        priceVnd: 120000,
        status: 'PASSED',
        title: 'Quạt Senko đã pass',
      }),
    ]);

    expect(grouped).toHaveLength(2);
    // Seller A (2 active items) MUST sort ahead of Seller B (1 active item)
    expect(grouped[0]?.sellerId).toBe('seller-a');
    expect(grouped[0]?.totalItemsCount).toBe(3);
    expect(grouped[0]?.activeItemsCount).toBe(2);
    expect(grouped[0]?.hasMultipleActiveItems).toBe(true);
    expect(grouped[0]?.totalReferencePriceVnd).toBe(120000); // 45k + 75k (excludes PASSED 120k)
    expect(grouped[0]?.bundleInquiryDraft).toContain('mua gom 2 món');

    expect(grouped[1]?.sellerId).toBe('seller-b');
    expect(grouped[1]?.hasMultipleActiveItems).toBe(false);
    expect(grouped[1]?.totalReferencePriceVnd).toBe(90000);
  });
});
