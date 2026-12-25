import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { describe, expect, it } from 'vitest';
import type { AppDatabase } from '@/db';
import { applyMigrationsToPglite } from '@/db/migrate-runner';
import * as schema from '@/db/schema';
import { DEMO_USERS, seedDatabase } from '@/db/seed';
import { moderateListingAsStaff } from '@/modules/moderation';
import { listAdminAuditLogs, writeAdminAuditLog } from '@/modules/moderation';
import { resolveClientIp } from '@/lib/client-ip';
import { countUnreadConversationsForUser } from '@/lib/dal/unread-chat';
import { isDirectVercelOriginBypass } from '@/lib/domain';
import {
  getOrCreateConversationForBuyer,
  markConversationRead,
  sendChatMessageForUser,
} from '@/modules/messaging';
import { scanUseServerSourceFile } from '../scripts/verify-security-ast';

async function createSeededPglite() {
  const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
  await applyMigrationsToPglite(pglite);
  const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
  await seedDatabase(testDb);
  return { pglite, testDb };
}

describe('Phase 1A — Data Core, Unread Counters, Immutable Audit & GĐ0 Hardening', () => {
  it('1. updates unread_count_buyer/seller, last_message_preview, markConversationRead & countUnreadConversationsForUser', async () => {
    const { pglite, testDb } = await createSeededPglite();
    try {
      const minhListings = await testDb
        .select({ id: schema.listings.id })
        .from(schema.listings)
        .where(eq(schema.listings.sellerId, DEMO_USERS.minhHust.id))
        .limit(2);
      expect(minhListings.length).toBeGreaterThanOrEqual(2);

      const buyerId = DEMO_USERS.linhFpt.id;
      const sellerId = DEMO_USERS.minhHust.id;

      const conv1Res = await getOrCreateConversationForBuyer(
        buyerId,
        minhListings[0]!.id,
        testDb
      );
      const conv2Res = await getOrCreateConversationForBuyer(
        buyerId,
        minhListings[1]!.id,
        testDb
      );
      if (!conv1Res.ok || !conv2Res.ok) {
        throw new Error('Expected conversations to be created');
      }
      const conv1Id = conv1Res.data.conversationId;
      const conv2Id = conv2Res.data.conversationId;

      expect(await countUnreadConversationsForUser(buyerId, testDb)).toBe(0);
      expect(await countUnreadConversationsForUser(sellerId, testDb)).toBe(0);

      // Buyer sends a long message (>140 chars) in conv1 and 1 message in conv2
      const longText = `   ${'Xin chao ban, sach nay con khong? '.repeat(6)}   `;
      const m1 = await sendChatMessageForUser(
        buyerId,
        { conversationId: conv1Id, content: longText, messageType: 'TEXT' },
        testDb,
        new Date('2026-12-15T10:00:00.000Z')
      );
      expect(m1.ok).toBe(true);

      const m2 = await sendChatMessageForUser(
        buyerId,
        {
          conversationId: conv1Id,
          content: 'Chieu nay gap o cong Parabol duoc khong?',
          messageType: 'TEXT',
        },
        testDb,
        new Date('2026-12-15T10:01:00.000Z')
      );
      expect(m2.ok).toBe(true);

      const m3 = await sendChatMessageForUser(
        buyerId,
        {
          conversationId: conv2Id,
          content: 'Mon thu hai nay con moi bao nhieu phan tram?',
          messageType: 'TEXT',
        },
        testDb,
        new Date('2026-12-15T10:02:00.000Z')
      );
      expect(m3.ok).toBe(true);

      // Seller should have 2 unread conversations (conv1 unread=2, conv2 unread=1)
      const [conv1AfterBuyer] = await testDb
        .select()
        .from(schema.conversations)
        .where(eq(schema.conversations.id, conv1Id));
      expect(conv1AfterBuyer?.unreadCountSeller).toBe(2);
      expect(conv1AfterBuyer?.unreadCountBuyer).toBe(0);
      expect(conv1AfterBuyer?.lastMessageSenderId).toBe(buyerId);
      expect(conv1AfterBuyer?.lastMessagePreview).toBe(
        'Chieu nay gap o cong Parabol duoc khong?'
      );
      expect(await countUnreadConversationsForUser(sellerId, testDb)).toBe(2);
      expect(await countUnreadConversationsForUser(buyerId, testDb)).toBe(0);

      // Seller marks conv1 read -> unread_count_seller = 0, total unread convs for seller = 1
      const sellerRead = await markConversationRead(sellerId, conv1Id, testDb);
      expect(sellerRead.ok).toBe(true);
      if (sellerRead.ok) {
        expect(sellerRead.data.role).toBe('SELLER');
        expect(sellerRead.data.unreadCountSeller).toBe(0);
      }
      expect(await countUnreadConversationsForUser(sellerId, testDb)).toBe(1);

      // Seller replies with > 140 chars -> preview truncated strictly to 140 chars, unread_count_buyer = 1
      const sellerLongReply = `A${'b'.repeat(160)}`;
      const m4 = await sendChatMessageForUser(
        sellerId,
        {
          conversationId: conv1Id,
          content: sellerLongReply,
          messageType: 'TEXT',
        },
        testDb,
        new Date('2026-12-15T10:03:00.000Z')
      );
      expect(m4.ok).toBe(true);

      const [conv1AfterSeller] = await testDb
        .select()
        .from(schema.conversations)
        .where(eq(schema.conversations.id, conv1Id));
      expect(conv1AfterSeller?.unreadCountBuyer).toBe(1);
      expect(conv1AfterSeller?.unreadCountSeller).toBe(0);
      expect(conv1AfterSeller?.lastMessageSenderId).toBe(sellerId);
      expect(conv1AfterSeller?.lastMessagePreview).toHaveLength(140);
      expect(conv1AfterSeller?.lastMessagePreview).toBe(
        sellerLongReply.slice(0, 140)
      );
      expect(await countUnreadConversationsForUser(buyerId, testDb)).toBe(1);

      // Buyer marks conv1 read -> unread_count_buyer = 0, total unread convs for buyer = 0
      const buyerRead = await markConversationRead(buyerId, conv1Id, testDb);
      expect(buyerRead.ok).toBe(true);
      if (buyerRead.ok) {
        expect(buyerRead.data.role).toBe('BUYER');
        expect(buyerRead.data.unreadCountBuyer).toBe(0);
      }
      expect(await countUnreadConversationsForUser(buyerId, testDb)).toBe(0);
    } finally {
      await pglite.close();
    }
  });

  it('2. rejects UPDATE and DELETE on admin_audit_logs with PostgreSQL ERRCODE 42501', async () => {
    const { pglite, testDb } = await createSeededPglite();
    try {
      const saved = await writeAdminAuditLog(
        {
          action: 'MAINTENANCE_RUN',
          actorId: DEMO_USERS.adminHanoi.id,
          actorRole: 'ADMIN',
          targetType: 'SYSTEM',
          targetId: 'immutability-probe',
          reason: 'Kiem chung trigger bat bien',
        },
        testDb
      );

      let updateErr: { code?: string; message?: string } | null = null;
      try {
        await pglite.query(
          `UPDATE public.admin_audit_logs SET reason = 'tampered' WHERE id = $1`,
          [saved.id]
        );
      } catch (err) {
        updateErr = err as { code?: string; message?: string };
      }
      expect(updateErr).not.toBeNull();
      expect(updateErr?.code).toBe('42501');
      expect(updateErr?.message).toMatch(/admin_audit_logs is append-only/i);

      let deleteErr: { code?: string; message?: string } | null = null;
      try {
        await pglite.query(`DELETE FROM public.admin_audit_logs WHERE id = $1`, [
          saved.id,
        ]);
      } catch (err) {
        deleteErr = err as { code?: string; message?: string };
      }
      expect(deleteErr).not.toBeNull();
      expect(deleteErr?.code).toBe('42501');
      expect(deleteErr?.message).toMatch(/admin_audit_logs is append-only/i);
    } finally {
      await pglite.close();
    }
  });

  it('3. persists writeAdminAuditLog with SHA-256 ip_hash and reads back with bounded LIMIT <= 100', async () => {
    const { pglite, testDb } = await createSeededPglite();
    try {
      const rawIp = '203.113.152.42';
      const expectedHash = createHash('sha256').update(rawIp).digest('hex');

      const entriesToInsert = 5;
      for (let i = 1; i <= entriesToInsert; i += 1) {
        await writeAdminAuditLog(
          {
            action: 'USER_WARN',
            actorId: DEMO_USERS.adminHanoi.id,
            actorRole: 'ADMIN',
            targetType: 'USER',
            targetId: DEMO_USERS.minhHust.id,
            reason: `Canh cao lan thu ${i}`,
            meta: { step: i },
            clientIp: rawIp,
          },
          testDb
        );
      }

      const limited = await listAdminAuditLogs({
        database: testDb,
        limit: 3,
      });
      expect(limited).toHaveLength(3);
      expect(limited[0]?.reason).toBe('Canh cao lan thu 5');
      expect(limited[0]?.ipHash).toBe(expectedHash);
      expect(limited[0]?.ipHash).not.toContain(rawIp);

      // Clamping test: requesting > 100 rows caps at <= 100
      const bulkRows = Array.from({ length: 105 }, (_, idx) => ({
        actorId: DEMO_USERS.adminHanoi.id,
        action: 'MAINTENANCE_RUN',
        targetType: 'SYSTEM',
        targetId: `bulk-${idx + 1}`,
        reason: `Bulk audit ${idx + 1}`,
        diffJsonb: { actorRole: 'ADMIN' },
        ipHash: expectedHash,
      }));
      await testDb.insert(schema.adminAuditLogs).values(bulkRows);

      const capped = await listAdminAuditLogs({
        database: testDb,
        limit: 500,
      });
      expect(capped).toHaveLength(100);
    } finally {
      await pglite.close();
    }
  });

  it('4. scopes campass.staff_moderation strictly to transaction (is_local=true) with zero session leakage', async () => {
    const { pglite, testDb } = await createSeededPglite();
    try {
      const [listing] = await testDb
        .select({ id: schema.listings.id })
        .from(schema.listings)
        .limit(1);
      expect(listing).toBeDefined();

      // Move listing to PENDING_REVIEW, then HIDE_LISTING & APPROVE_RESTORE via staff moderation
      await testDb
        .update(schema.listings)
        .set({ status: 'PENDING_REVIEW' })
        .where(eq(schema.listings.id, listing!.id));

      const adminOpts = {
        database: testDb,
        overrideIdentity: {
          id: DEMO_USERS.adminHanoi.id,
          email: DEMO_USERS.adminHanoi.email,
          source: 'local_demo' as const,
        },
        clientIp: '198.51.100.10',
      };

      const hideRes = await moderateListingAsStaff(
        {
          listingId: listing!.id,
          decision: 'HIDE_LISTING',
          reason: 'Tam an tin cho kiem duyet bo sung',
        },
        adminOpts
      );
      expect(hideRes.ok).toBe(true);

      // Immediately outside the transaction, campass.staff_moderation MUST NOT remain 'on'
      const afterHideSetting = await pglite.query<{ val: string | null }>(
        `SELECT current_setting('campass.staff_moderation', true) AS val`
      );
      expect(afterHideSetting.rows[0]?.val).not.toBe('on');

      // Direct UPDATE out of HIDDEN_REPORTED outside staff tx MUST still be blocked by trigger
      await expect(
        pglite.query(
          `UPDATE public.listings SET status = 'ACTIVE' WHERE id = $1`,
          [listing!.id]
        )
      ).rejects.toThrow(/FSM_VIOLATION/i);

      // Staff APPROVE_RESTORE succeeds inside its own tx with is_local=true, then clears again after tx ends
      const restoreRes = await moderateListingAsStaff(
        { listingId: listing!.id, decision: 'APPROVE_RESTORE' },
        adminOpts
      );
      expect(restoreRes.ok).toBe(true);

      const afterRestoreSetting = await pglite.query<{ val: string | null }>(
        `SELECT current_setting('campass.staff_moderation', true) AS val`
      );
      expect(afterRestoreSetting.rows[0]?.val).not.toBe('on');
    } finally {
      await pglite.close();
    }
  });

  it('5. enforces GĐ0 patches: VERCEL_ENV-only origin guard, opt-in TRUST_CLOUDFLARE_PROXY, and AST re-export/inline use-server rules', () => {
    // Origin guard: never blocks when VERCEL_ENV !== 'production' (e.g. Preview or unset)
    expect(
      isDirectVercelOriginBypass({
        requestHost: 'campass-pr-42.vercel.app',
        configuredAppUrl: 'https://campass.doantunanghy.dpdns.org',
        vercelEnv: 'preview',
      })
    ).toBe(false);
    expect(
      isDirectVercelOriginBypass({
        requestHost: 'campass-pr-42.vercel.app',
        configuredAppUrl: 'https://campass.doantunanghy.dpdns.org',
        vercelEnv: undefined,
      })
    ).toBe(false);
    expect(
      isDirectVercelOriginBypass({
        requestHost: 'campass.vercel.app',
        configuredAppUrl: 'https://campass.doantunanghy.dpdns.org',
        vercelEnv: 'production',
      })
    ).toBe(true);

    // Client IP: default ignores cf-connecting-ip; reads it ONLY when TRUST_CLOUDFLARE_PROXY === 'true' + valid CLOUDFLARE_ORIGIN_SECRET
    const prevTrustCf = process.env.TRUST_CLOUDFLARE_PROXY;
    const prevCfSecret = process.env.CLOUDFLARE_ORIGIN_SECRET;
    try {
      const headers = new Headers({
        'cf-connecting-ip': '14.232.164.88',
        'x-vercel-forwarded-for': '172.70.143.12',
        'cf-ray': '8f1234-HAN',
      });

      delete process.env.TRUST_CLOUDFLARE_PROXY;
      delete process.env.CLOUDFLARE_ORIGIN_SECRET;
      expect(resolveClientIp(headers)).toMatchObject({
        ip: '172.70.143.12',
        source: 'x-vercel-forwarded-for',
      });

      process.env.TRUST_CLOUDFLARE_PROXY = 'false';
      expect(resolveClientIp(headers)).toMatchObject({
        ip: '172.70.143.12',
        source: 'x-vercel-forwarded-for',
      });

      // Bật TRUST_CLOUDFLARE_PROXY=true nhưng thiếu secret -> vẫn không tin cf-connecting-ip!
      process.env.TRUST_CLOUDFLARE_PROXY = 'true';
      expect(resolveClientIp(headers)).toMatchObject({
        ip: '172.70.143.12',
        source: 'x-vercel-forwarded-for',
      });

      process.env.CLOUDFLARE_ORIGIN_SECRET = 'phase1a-cf-origin-secret';
      const verifiedCfHeaders = new Headers({
        'cf-connecting-ip': '14.232.164.88',
        'x-vercel-forwarded-for': '172.70.143.12',
        'cf-ray': '8f1234-HAN',
        'x-campass-cf-origin-secret': 'phase1a-cf-origin-secret',
      });
      expect(resolveClientIp(verifiedCfHeaders)).toMatchObject({
        ip: '14.232.164.88',
        source: 'cf-connecting-ip',
      });
    } finally {
      if (prevTrustCf === undefined) delete process.env.TRUST_CLOUDFLARE_PROXY;
      else process.env.TRUST_CLOUDFLARE_PROXY = prevTrustCf;
      if (prevCfSecret === undefined) delete process.env.CLOUDFLARE_ORIGIN_SECRET;
      else process.env.CLOUDFLARE_ORIGIN_SECRET = prevCfSecret;
    }

    // Security AST: catches re-export ExportDeclaration in 'use server' and inline 'use server' in any file
    const reexportNamed = scanUseServerSourceFile(
      'src/actions/reexport.actions.ts',
      `'use server';
       export { fooAction } from './other';`
    );
    expect(
      reexportNamed.some((v) => v.rule === 'USE_SERVER_REEXPORT_FORBIDDEN')
    ).toBe(true);

    const reexportStar = scanUseServerSourceFile(
      'src/actions/reexport-star.actions.ts',
      `'use server';
       export * from './other';`
    );
    expect(
      reexportStar.some((v) => v.rule === 'USE_SERVER_REEXPORT_FORBIDDEN')
    ).toBe(true);

    const inlineDirective = scanUseServerSourceFile(
      'src/components/InlineActionCard.tsx',
      `export function InlineActionCard() {
         async function submit() {
           'use server';
           return true;
         }
         return submit;
       }`
    );
    expect(
      inlineDirective.some(
        (v) => v.rule === 'USE_SERVER_INLINE_DIRECTIVE_FORBIDDEN'
      )
    ).toBe(true);
  });
});
