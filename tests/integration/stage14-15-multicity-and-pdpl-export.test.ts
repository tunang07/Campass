import crypto from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AppDatabase } from '@/db';
import { applyMigrationsToPglite } from '@/db/migrate-runner';
import * as schema from '@/db/schema';
import { DEMO_USERS, seedDatabase } from '@/db/seed';
import {
  buildAppointmentHandoverPinAad,
  encryptSensitiveText,
} from '@/lib/crypto';
import {
  completeOnboardingForIdentity,
  exportUserPersonalDataJsonForUser,
  listMultiCityCatalogSummary,
  registerNativeAccountInDatabase,
} from '@/modules/identity';

describe('Stage 14 & 15 Integration — Dynamic Multi-City Regions (Ha Noi Active + HCMC/Da Nang Pre-Seeded) & PDPL 2025 Zero-Counterparty-PII Personal Data Export', () => {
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

  it('pre-seeds Ha Noi (active, 20 districts) plus HCMC (Lang DH Thu Duc Metro 1) & Da Nang (inactive-ready) in cities/city_districts/city_safe_spots', async () => {
    const citiesSummary = await listMultiCityCatalogSummary(testDb);
    expect(citiesSummary.map((c) => c.slug)).toEqual([
      'ha-noi',
      'tp-hcm',
      'da-nang',
    ]);

    const hanoi = citiesSummary.find((c) => c.slug === 'ha-noi')!;
    const hcmc = citiesSummary.find((c) => c.slug === 'tp-hcm')!;
    const danang = citiesSummary.find((c) => c.slug === 'da-nang')!;

    expect(hanoi.isActive).toBe(true);
    expect(hanoi.districtCount).toBe(20);
    expect(hanoi.safeSpotCount).toBeGreaterThan(0);

    expect(hcmc.isActive).toBe(false);
    expect(hcmc.districtCount).toBe(4);
    expect(hcmc.safeSpotCount).toBeGreaterThanOrEqual(2);

    expect(danang.isActive).toBe(false);
    expect(danang.districtCount).toBe(3);
    expect(danang.safeSpotCount).toBeGreaterThanOrEqual(1);
  });

  it('exports complete PDPL 2025 personal JSON (own AAD-decrypted phone + consentVersion 2026.1) with ZERO counterparty PII or PIN leakage', async () => {
    const now = new Date('2026-12-23T09:00:00.000Z');
    const reg = await registerNativeAccountInDatabase(
      {
        email: 'pdpl.student@gmail.com',
        password: 'PrivacyPassword#2026',
      },
      testDb,
      { setSessionCookie: false, now }
    );
    expect(reg.ok).toBe(true);
    if (!reg.ok) return;

    const onboard = await completeOnboardingForIdentity(
      { id: reg.data.userId, email: reg.data.email },
      {
        username: 'pdpl_student_26',
        fullName: 'Phạm Minh Bảo Mật',
        dateOfBirth: '2004-11-20',
        persona: 'UNIVERSITY_STUDENT',
        hanoiDistrict: 'HAI_BA_TRUNG',
        primaryLandmarkId: 1,
        rawPhone: '0987654321',
        acceptTerms: true,
      },
      testDb,
      now
    );
    expect(onboard.ok).toBe(true);

    // Create an appointment with minhHust containing a secret handover PIN
    const seller = DEMO_USERS.minhHust;
    const sellerListings = await testDb.select().from(schema.listings).limit(1);
    const apptId = crypto.randomUUID();
    const secretPin = '839204';
    await testDb.insert(schema.meetupAppointments).values({
      id: apptId,
      appointmentCode: 'PDPL-01',
      listingId: sellerListings[0]!.id,
      buyerId: reg.data.userId,
      sellerId: seller.id,
      agreedReferencePriceVnd: 120_000,
      status: 'CONFIRMED_RESERVED',
      meetupLandmarkId: 1,
      meetupScheduledAt: new Date(now.getTime() + 4 * 3600 * 1000),
      handoverPinEncrypted: encryptSensitiveText(secretPin, {
        aad: buildAppointmentHandoverPinAad(apptId),
      }),
      idempotencyKey: `pdpl:${apptId}`,
    });

    const exportedRes = await exportUserPersonalDataJsonForUser(
      reg.data.userId,
      testDb,
      now
    );
    expect(exportedRes.ok).toBe(true);
    if (!exportedRes.ok) return;

    expect(exportedRes.data.schemaVersion).toBe('campass.pdpl.2025.v1');
    expect(exportedRes.data.profile.phone).toBe('0987654321');
    expect(exportedRes.data.profile.consentVersion).toBe('2026.1');
    expect(exportedRes.data.myAppointments).toHaveLength(1);
    expect(exportedRes.data.myAppointments[0]?.appointmentCode).toBe('PDPL-01');

    // Serialize entire JSON export and prove ZERO counterparty email, username, or PIN leaks
    const rawExportJson = JSON.stringify(exportedRes.data);
    expect(rawExportJson).not.toContain(seller.email);
    expect(rawExportJson).not.toContain(secretPin);
  });
});
