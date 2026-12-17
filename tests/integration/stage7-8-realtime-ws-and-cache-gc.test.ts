import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AppDatabase } from '@/db';
import { extractQueryRows } from '@/db';
import { applyMigrationsToPglite } from '@/db/migrate-runner';
import * as schema from '@/db/schema';
import { DEMO_USERS, seedDatabase } from '@/db/seed';
import { encodeSignedNativeSession } from '@/lib/auth/native-session';
import { getEnv } from '@/lib/env';
import { createRealtimeWsServer } from '../../deploy/oracle/realtime/realtime-server.mjs';

function openRawWebSocketClient(params: {
  port: number;
  path?: string;
  cookie?: string;
}): Promise<{
  statusCode: number;
  messages: string[];
  closedPromise: Promise<void>;
  close: () => void;
}> {
  return new Promise((resolve, reject) => {
    const key = crypto.randomBytes(16).toString('base64');
    const req = http.request({
      host: '127.0.0.1',
      port: params.port,
      path: params.path ?? '/ws',
      method: 'GET',
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': key,
        ...(params.cookie ? { Cookie: params.cookie } : {}),
      },
    });

    req.on('response', (res) => {
      res.resume();
      resolve({
        statusCode: res.statusCode ?? 0,
        messages: [],
        closedPromise: Promise.resolve(),
        close: () => req.destroy(),
      });
    });

    req.on('upgrade', (res, socket) => {
      const messages: string[] = [];
      let buf = Buffer.alloc(0);
      const closedPromise = new Promise<void>((resClose) => {
        socket.on('close', () => resClose());
        socket.on('end', () => resClose());
      });

      socket.on('data', (chunk: Buffer) => {
        buf = Buffer.concat([buf, chunk]);
        while (buf.length >= 2) {
          const opcode = buf[0]! & 0x0f;
          let len = buf[1]! & 0x7f;
          let offset = 2;
          if (len === 126) {
            if (buf.length < 4) return;
            len = buf.readUInt16BE(2);
            offset = 4;
          }
          if (buf.length < offset + len) return;
          const payload = buf.subarray(offset, offset + len);
          buf = buf.subarray(offset + len);
          if (opcode === 0x1) {
            messages.push(payload.toString('utf8'));
          } else if (opcode === 0x8) {
            socket.end();
          }
        }
      });

      resolve({
        statusCode: res.statusCode ?? 101,
        messages,
        closedPromise,
        close: () => socket.destroy(),
      });
    });

    req.on('error', reject);
    req.end();
  });
}

describe('Stage 7 & 8 Integration — campass-ws Realtime Sidecar (< 30ms HMAC Auth, Room Broadcast, Force Disconnect) & 60d/30d Media Lifecycle GC', () => {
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

  it('authenticates campass_session in campass-ws, blocks anonymous sockets, delivers targeted chat & public bundle frames without cross-user leakage, and enforces FORCE_DISCONNECT', async () => {
    const envCfg = getEnv();
    const wsInstance = createRealtimeWsServer({
      env: {
        ...process.env,
        ENCRYPTION_KEY_V1_HEX: envCfg.ENCRYPTION_KEY_V1_HEX,
        HMAC_SECRET_HEX: envCfg.HMAC_SECRET_HEX,
      },
    });
    await new Promise<void>((resolve) =>
      wsInstance.server.listen(0, '127.0.0.1', () => resolve())
    );
    const port = (wsInstance.server.address() as AddressInfo).port;

    try {
      // 1. Anonymous upgrade without room -> 401
      const anonClient = await openRawWebSocketClient({ port });
      expect(anonClient.statusCode).toBe(401);

      // 2. Authenticated buyer, authenticated bystander, and public bundle watcher
      const buyerToken = encodeSignedNativeSession({
        userId: DEMO_USERS.linhFpt.id,
        email: DEMO_USERS.linhFpt.email,
        sessionVersion: 1,
      });
      const bystanderToken = encodeSignedNativeSession({
        userId: DEMO_USERS.namMinor17.id,
        email: DEMO_USERS.namMinor17.email,
        sessionVersion: 1,
      });

      const buyerClient = await openRawWebSocketClient({
        port,
        cookie: `campass_session=${encodeURIComponent(buyerToken)}`,
      });
      const bystanderClient = await openRawWebSocketClient({
        port,
        cookie: `campass_session=${encodeURIComponent(bystanderToken)}`,
      });
      const bundleWatcher = await openRawWebSocketClient({
        port,
        path: '/ws?rooms=bundle:combo-ktx-bk-101',
      });

      expect(buyerClient.statusCode).toBe(101);
      expect(bystanderClient.statusCode).toBe(101);
      expect(bundleWatcher.statusCode).toBe(101);

      // 3. Dispatch targeted CHAT_MESSAGE_CREATED -> buyer gets it, bystander & bundleWatcher get 0
      wsInstance.dispatchRealtimePayload(
        JSON.stringify({
          type: 'CHAT_MESSAGE_CREATED',
          targetUserIds: [DEMO_USERS.linhFpt.id, DEMO_USERS.minhHust.id],
          conversationId: crypto.randomUUID(),
          message: {
            id: crypto.randomUUID(),
            senderId: DEMO_USERS.minhHust.id,
            messageType: 'TEXT',
            content: 'Mình đang đứng ở cổng Parabol Bách Khoa rồi nhé!',
            metadata: null,
            createdAt: new Date().toISOString(),
          },
        })
      );

      await new Promise((r) => setTimeout(r, 25));
      expect(buyerClient.messages).toHaveLength(1);
      expect(buyerClient.messages[0]).toContain('Parabol Bách Khoa');
      expect(bystanderClient.messages).toHaveLength(0);
      expect(bundleWatcher.messages).toHaveLength(0);

      // 4. Dispatch public BUNDLE_ITEM_TOGGLED -> bundleWatcher gets live strike-through
      wsInstance.dispatchRealtimePayload(
        JSON.stringify({
          type: 'BUNDLE_ITEM_TOGGLED',
          broadcastRoom: 'bundle:combo-ktx-bk-101',
          bundleSlug: 'combo-ktx-bk-101',
          listingId: crypto.randomUUID(),
          newStatus: 'PASSED',
        })
      );
      await new Promise((r) => setTimeout(r, 25));
      expect(bundleWatcher.messages).toHaveLength(1);
      expect(bundleWatcher.messages[0]).toContain('BUNDLE_ITEM_TOGGLED');

      // 5. Dispatch FORCE_DISCONNECT on buyer -> buyer socket closes immediately
      wsInstance.dispatchRealtimePayload(
        JSON.stringify({
          type: 'FORCE_DISCONNECT',
          targetUserIds: [DEMO_USERS.linhFpt.id],
          reason: 'SESSION_REVOKED',
        })
      );
      await buyerClient.closedPromise;

      bystanderClient.close();
      bundleWatcher.close();
    } finally {
      await wsInstance.close();
    }
  });

  it('stages 60-day expired CHAT_MESSAGE media & 30-day PASSED listing media for S3 purge while keeping fresh chat media ATTACHED', async () => {
    const now = new Date('2026-12-25T02:00:00.000Z');
    const oldChatAssetId = crypto.randomUUID();
    const freshChatAssetId = crypto.randomUUID();
    const oldPassedListingId = crypto.randomUUID();
    const oldPassedListingAssetId = crypto.randomUUID();

    await testDb.insert(schema.listings).values({
      id: oldPassedListingId,
      sellerId: DEMO_USERS.minhHust.id,
      categoryId: 1,
      title: 'Bàn học đã pass từ tháng trước',
      searchText: 'ban hoc da pass tu thang truoc',
      slug: `passed-35d-${crypto.randomBytes(3).toString('hex')}`,
      description: 'Đã bàn giao xong hơn 30 ngày.',
      priceVnd: 150_000,
      isGiveaway: false,
      condition: 'GOOD',
      hanoiDistrict: 'HAI_BA_TRUNG',
      landmarkId: 1,
      status: 'PASSED',
      images: [],
      createdAt: new Date(now.getTime() - 40 * 24 * 3600 * 1000),
      updatedAt: new Date(now.getTime() - 35 * 24 * 3600 * 1000),
    });

    await testDb.insert(schema.mediaAssets).values([
      {
        id: oldChatAssetId,
        ownerId: DEMO_USERS.minhHust.id,
        provider: 'oci_s3',
        storageKey: `chat/${oldChatAssetId}.webp`,
        byteSize: 55_000,
        mimeType: 'image/webp',
        exifStripped: true,
        status: 'ATTACHED',
        attachedEntityType: 'CHAT_MESSAGE',
        attachedEntityId: crypto.randomUUID(),
        createdAt: new Date(now.getTime() - 62 * 24 * 3600 * 1000),
      },
      {
        id: freshChatAssetId,
        ownerId: DEMO_USERS.minhHust.id,
        provider: 'oci_s3',
        storageKey: `chat/${freshChatAssetId}.webp`,
        byteSize: 55_000,
        mimeType: 'image/webp',
        exifStripped: true,
        status: 'ATTACHED',
        attachedEntityType: 'CHAT_MESSAGE',
        attachedEntityId: crypto.randomUUID(),
        createdAt: new Date(now.getTime() - 10 * 24 * 3600 * 1000),
      },
      {
        id: oldPassedListingAssetId,
        ownerId: DEMO_USERS.minhHust.id,
        provider: 'oci_s3',
        storageKey: `listings/${oldPassedListingAssetId}.webp`,
        byteSize: 70_000,
        mimeType: 'image/webp',
        exifStripped: true,
        status: 'ATTACHED',
        attachedEntityType: 'LISTING',
        attachedEntityId: oldPassedListingId,
        createdAt: new Date(now.getTime() - 40 * 24 * 3600 * 1000),
      },
    ]);

    const gcRaw = await testDb.execute(
      sql`SELECT public.campass_stage_expired_media_gc(${now.toISOString()}::timestamptz) AS res`
    );
    const gcRows = extractQueryRows<{
      res:
        | string
        | {
            staged_expired_chat_media: number;
            staged_closed_listing_media: number;
          };
    }>(gcRaw);
    const parsedGc =
      typeof gcRows[0]!.res === 'string'
        ? (JSON.parse(gcRows[0]!.res) as {
            staged_expired_chat_media: number;
            staged_closed_listing_media: number;
          })
        : gcRows[0]!.res;

    expect(parsedGc.staged_expired_chat_media).toBeGreaterThanOrEqual(1);
    expect(parsedGc.staged_closed_listing_media).toBeGreaterThanOrEqual(1);

    const [oldChatRow] = await testDb
      .select()
      .from(schema.mediaAssets)
      .where(eq(schema.mediaAssets.id, oldChatAssetId));
    const [freshChatRow] = await testDb
      .select()
      .from(schema.mediaAssets)
      .where(eq(schema.mediaAssets.id, freshChatAssetId));
    const [oldListingAssetRow] = await testDb
      .select()
      .from(schema.mediaAssets)
      .where(eq(schema.mediaAssets.id, oldPassedListingAssetId));

    expect(oldChatRow?.status).toBe('PENDING_DELETE');
    expect(freshChatRow?.status).toBe('ATTACHED');
    expect(oldListingAssetRow?.status).toBe('PENDING_DELETE');
  });
});
