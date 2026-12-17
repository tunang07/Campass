import crypto from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AppDatabase } from '@/db';
import { applyMigrationsToPglite } from '@/db/migrate-runner';
import * as schema from '@/db/schema';
import { DEMO_USERS, seedDatabase } from '@/db/seed';
import {
  loadMessagesWorkspaceForUser,
  sendChatMessageForUser,
  startConversationForListingForBuyer,
  syncConversationMessagesForUser,
} from '@/modules/messaging';

describe('Stage 5 Integration — EXIF-Stripped Chat Image Attachments, IDOR Guard & Transparent Counterparty Verification Context', () => {
  let pglite: PGlite;
  let testDb: AppDatabase;

  beforeAll(async () => {
    pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
    await applyMigrationsToPglite(pglite);
    await seedDatabase(testDb);
  }, 45_000);

  afterAll(async () => {
    await pglite?.close();
  });

  it('attaches EXIF-stripped WebP assets to chat messages, blocks foreign/reused asset IDOR, and returns counterparty .edu.vn verification state', async () => {
    const now = new Date('2026-12-20T05:00:00.000Z');
    const seller = DEMO_USERS.minhHust;
    const buyer = DEMO_USERS.linhFpt;

    const sellerListingRows = await testDb
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.sellerId, seller.id))
      .limit(1);
    const listing = sellerListingRows[0]!;
    expect(listing).toBeDefined();

    const startRes = await startConversationForListingForBuyer(
      buyer.id,
      {
        listingId: listing.id,
        initialMessage: 'Cho mình xem ảnh cận cảnh góc bàn nhé!',
      },
      testDb
    );
    expect(startRes.ok).toBe(true);
    if (!startRes.ok) return;
    const conversationId = startRes.data.conversationId;

    // Stage 1 valid WebP image owned by seller + 1 foreign image owned by buyer
    const sellerChatAssetId = crypto.randomUUID();
    const buyerForeignAssetId = crypto.randomUUID();
    await testDb.insert(schema.mediaAssets).values([
      {
        id: sellerChatAssetId,
        ownerId: seller.id,
        provider: 'oci_s3',
        storageKey: `chat/${seller.id}/${sellerChatAssetId}.webp`,
        publicUrl: `https://ik.imagekit.io/campass/chat/${seller.id}/${sellerChatAssetId}.webp`,
        byteSize: 82_000,
        mimeType: 'image/webp',
        width: 1080,
        height: 810,
        exifStripped: true,
        status: 'STAGED',
      },
      {
        id: buyerForeignAssetId,
        ownerId: buyer.id,
        provider: 'oci_s3',
        storageKey: `chat/${buyer.id}/${buyerForeignAssetId}.webp`,
        publicUrl: `https://ik.imagekit.io/campass/chat/${buyer.id}/${buyerForeignAssetId}.webp`,
        byteSize: 64_000,
        mimeType: 'image/webp',
        width: 800,
        height: 600,
        exifStripped: true,
        status: 'STAGED',
      },
    ]);

    // 1. IDOR check: Seller trying to attach buyer's asset -> FORBIDDEN
    const idorAttempt = await sendChatMessageForUser(
      seller.id,
      {
        conversationId,
        content: 'Ảnh mượn trái phép',
        attachments: [
          {
            assetId: buyerForeignAssetId,
            storageKey: `chat/${buyer.id}/${buyerForeignAssetId}.webp`,
          },
        ],
      },
      testDb,
      new Date(now.getTime() + 1000)
    );
    expect(idorAttempt.ok).toBe(false);
    if (!idorAttempt.ok) {
      expect(idorAttempt.code).toBe('FORBIDDEN');
    }

    // 2. Valid image-only message from Seller -> promoted to IMAGE + attached to CHAT_MESSAGE
    const imgMsgRes = await sendChatMessageForUser(
      seller.id,
      {
        conversationId,
        content: '',
        attachments: [
          {
            assetId: sellerChatAssetId,
            storageKey: `chat/${seller.id}/${sellerChatAssetId}.webp`,
            url: `https://ik.imagekit.io/campass/chat/${seller.id}/${sellerChatAssetId}.webp`,
          },
        ],
        idempotencyKey: 'stage5-chat-img-1',
      },
      testDb,
      new Date(now.getTime() + 2000)
    );
    expect(imgMsgRes.ok).toBe(true);
    if (!imgMsgRes.ok) return;
    expect(imgMsgRes.data.messageType).toBe('IMAGE');
    expect(imgMsgRes.data.metadata?.attachments).toHaveLength(1);
    expect(imgMsgRes.data.metadata?.attachments?.[0]?.assetId).toBe(
      sellerChatAssetId
    );

    const attachedAssetRows = await testDb
      .select()
      .from(schema.mediaAssets)
      .where(eq(schema.mediaAssets.id, sellerChatAssetId));
    expect(attachedAssetRows[0]?.status).toBe('ATTACHED');
    expect(attachedAssetRows[0]?.attachedEntityType).toBe('CHAT_MESSAGE');
    expect(attachedAssetRows[0]?.attachedEntityId).toBe(imgMsgRes.data.id);

    // 3. Delta sync returns sanitized image attachments
    const deltaRes = await syncConversationMessagesForUser(
      buyer.id,
      {
        conversationId,
        afterIso: now.toISOString(),
      },
      testDb
    );
    expect(deltaRes.ok).toBe(true);
    if (deltaRes.ok) {
      const syncedImg = deltaRes.data.find((m) => m.id === imgMsgRes.data.id);
      expect(syncedImg?.messageType).toBe('IMAGE');
      expect(syncedImg?.metadata?.attachments?.[0]?.assetId).toBe(
        sellerChatAssetId
      );
    }

    // 4. Workspace loads counterparty isEduVerified cleanly
    const workspaceForBuyer = await loadMessagesWorkspaceForUser(
      {
        userId: buyer.id,
        activeConversationId: conversationId,
      },
      testDb
    );
    expect(workspaceForBuyer.selectedCounterparty?.isEduVerified).toBe(true);

    const workspaceForSeller = await loadMessagesWorkspaceForUser(
      {
        userId: DEMO_USERS.minhHust.id,
        listingId: undefined,
      },
      testDb
    );
    expect(workspaceForSeller.selectedCounterparty).not.toBeNull();
  });
});
