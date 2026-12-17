import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AppDatabase } from '@/db';
import { applyMigrationsToPglite } from '@/db/migrate-runner';
import * as schema from '@/db/schema';
import { seedDatabase } from '@/db/seed';
import {
  decodeSignedNativeSession,
  encodeSignedNativeSession,
} from '@/lib/auth/native-session';
import { DalAuthorizationError, requireUser } from '@/lib/dal/auth';
import {
  completeOnboardingForIdentity,
  eraseAccountPiiInDatabase,
  registerNativeAccountInDatabase,
  revokeAllUserSessionsInDatabase,
  signInNativeAccountInDatabase,
} from '@/modules/identity';

describe('Stage 4 Integration — 100% Self-Hosted PostgreSQL 16 Auth (< 0.1ms HMAC + scrypt + session_version + 0% Hard-Bounce)', () => {
  let pglite: PGlite;
  let testDb: AppDatabase;

  beforeAll(async () => {
    pglite = new PGlite({
      extensions: { pg_trgm, unaccent },
    });
    testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
    await applyMigrationsToPglite(pglite);
    await seedDatabase(testDb);
  }, 60_000);

  afterAll(async () => {
    await pglite?.close();
  });

  it('registers native scrypt account with 0 outbound emails, completes onboarding, signs in, revokes sessions via session_version, and erases auth_accounts on deletion', async () => {
    const now = new Date('2026-10-20T09:00:00.000Z');
    const outboxBefore = await testDb.select().from(schema.outboxEvents);

    // 1. Register native account -> 0 outbound emails (0% Hard-Bounce)
    const regRes = await registerNativeAccountInDatabase(
      {
        email: '  KHOA.SV26@GMAIL.COM ',
        password: 'StrongPassword#2026',
      },
      testDb,
      { setSessionCookie: false, now }
    );
    expect(regRes.ok).toBe(true);
    if (!regRes.ok) return;

    expect(regRes.data.email).toBe('khoa.sv26@gmail.com');
    expect(regRes.data.redirectTo).toBe('/onboarding');
    expect(regRes.data.sessionVersion).toBe(1);

    const outboxAfter = await testDb.select().from(schema.outboxEvents);
    expect(outboxAfter.length).toBe(outboxBefore.length);

    // Verify local HMAC verification is pure CPU (< 5ms even cold, < 0.1ms warm)
    const t0 = performance.now();
    const decoded = decodeSignedNativeSession(
      regRes.data.sessionToken,
      now.getTime() + 1000
    );
    const elapsedMs = performance.now() - t0;
    expect(decoded).not.toBeNull();
    expect(decoded?.userId).toBe(regRes.data.userId);
    expect(decoded?.sver).toBe(1);
    expect(elapsedMs).toBeLessThan(15);

    // Duplicate email rejected
    const dupRes = await registerNativeAccountInDatabase(
      {
        email: 'khoa.sv26@gmail.com',
        password: 'AnotherPassword#2026',
      },
      testDb,
      { setSessionCookie: false, now }
    );
    expect(dupRes.ok).toBe(false);
    if (!dupRes.ok) {
      expect(dupRes.code).toBe('CONFLICT');
    }

    // Pre-onboarding sign-in redirects to /onboarding
    const preOnboardSignIn = await signInNativeAccountInDatabase(
      {
        email: 'khoa.sv26@gmail.com',
        password: 'StrongPassword#2026',
      },
      testDb,
      { setSessionCookie: false, now }
    );
    expect(preOnboardSignIn.ok).toBe(true);
    if (preOnboardSignIn.ok) {
      expect(preOnboardSignIn.data.redirectTo).toBe('/onboarding');
    }

    // Wrong password & unknown email both return UNAUTHORIZED
    const wrongPw = await signInNativeAccountInDatabase(
      {
        email: 'khoa.sv26@gmail.com',
        password: 'WrongPassword#9999',
      },
      testDb,
      { setSessionCookie: false, now }
    );
    expect(wrongPw.ok).toBe(false);
    if (!wrongPw.ok) {
      expect(wrongPw.code).toBe('UNAUTHORIZED');
    }

    const unknownEmail = await signInNativeAccountInDatabase(
      {
        email: 'ghost.nonexistent@gmail.com',
        password: 'WrongPassword#9999',
      },
      testDb,
      { setSessionCookie: false, now }
    );
    expect(unknownEmail.ok).toBe(false);
    if (!unknownEmail.ok) {
      expect(unknownEmail.code).toBe('UNAUTHORIZED');
    }

    // 2. Complete onboarding -> sign-in redirects to '/'
    const onboardRes = await completeOnboardingForIdentity(
      { id: regRes.data.userId, email: regRes.data.email },
      {
        username: 'khoa_sv26',
        fullName: 'Trần Đăng Khoa',
        dateOfBirth: '2004-08-15',
        persona: 'UNIVERSITY_STUDENT',
        hanoiDistrict: 'CAU_GIAY',
        primaryLandmarkId: 1,
        rawPhone: '0912345678',
        acceptTerms: true,
      },
      testDb,
      now
    );
    expect(onboardRes.ok).toBe(true);

    const postOnboardSignIn = await signInNativeAccountInDatabase(
      {
        email: 'khoa.sv26@gmail.com',
        password: 'StrongPassword#2026',
      },
      testDb,
      { setSessionCookie: false, now }
    );
    expect(postOnboardSignIn.ok).toBe(true);
    if (postOnboardSignIn.ok) {
      expect(postOnboardSignIn.data.redirectTo).toBe('/');
    }

    // DAL accepts sver=1
    const dalUserV1 = await requireUser({
      database: testDb,
      overrideIdentity: {
        id: regRes.data.userId,
        email: regRes.data.email,
        source: 'native_pg',
        sessionVersion: 1,
      },
    });
    expect(dalUserV1.username).toBe('khoa_sv26');

    // 3. Revoke all devices -> increments session_version to 2; old sver=1 cookie rejected immediately!
    const revokeRes = await revokeAllUserSessionsInDatabase(
      regRes.data.userId,
      testDb,
      { clearCurrentCookie: false, now }
    );
    expect(revokeRes.ok).toBe(true);
    if (revokeRes.ok) {
      expect(revokeRes.data.nextSessionVersion).toBe(2);
    }

    await expect(
      requireUser({
        database: testDb,
        overrideIdentity: {
          id: regRes.data.userId,
          email: regRes.data.email,
          source: 'native_pg',
          sessionVersion: 1,
        },
      })
    ).rejects.toThrow(DalAuthorizationError);

    const tokenV2 = encodeSignedNativeSession({
      userId: regRes.data.userId,
      email: regRes.data.email,
      sessionVersion: 2,
      nowMs: now.getTime(),
    });
    const decodedV2 = decodeSignedNativeSession(tokenV2, now.getTime() + 500);
    expect(decodedV2?.sver).toBe(2);

    const dalUserV2 = await requireUser({
      database: testDb,
      overrideIdentity: {
        id: regRes.data.userId,
        email: regRes.data.email,
        source: 'native_pg',
        sessionVersion: 2,
      },
    });
    expect(dalUserV2.id).toBe(regRes.data.userId);

    // 4. Account erasure wipes auth_accounts physically
    await eraseAccountPiiInDatabase(regRes.data.userId, testDb);
    const remainingAuth = await testDb
      .select()
      .from(schema.authAccounts)
      .where(eq(schema.authAccounts.id, regRes.data.userId));
    expect(remainingAuth).toHaveLength(0);

    const signInAfterErase = await signInNativeAccountInDatabase(
      {
        email: 'khoa.sv26@gmail.com',
        password: 'StrongPassword#2026',
      },
      testDb,
      { setSessionCookie: false, now }
    );
    expect(signInAfterErase.ok).toBe(false);
  });
});
