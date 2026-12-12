import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { describe, expect, it } from 'vitest';
import { createListingForUser } from '@/actions/listing.actions';
import { resolveModerationShortcut } from '@/components/admin/moderation-shortcuts';
import {
  isAccountNavItemActive,
  isFullBleedAccountRoute,
} from '@/components/layout/AccountWorkspaceShell';
import type { AppDatabase } from '@/db';
import { applyMigrationsToPglite } from '@/db/migrate-runner';
import * as schema from '@/db/schema';
import { DEMO_USERS, seedDatabase } from '@/db/seed';
import {
  changeUserRoleAsAdmin,
  isLastActiveAdminInTx,
  moderateListingAsStaff,
  runMaintenanceAsAdmin,
  sendDeliverabilityTestEmailAsAdmin,
  setBundleStatusAsStaff,
  setUserBanStatusAsStaff,
  toggleSafeSpotAsAdmin,
  warnUserAsStaff,
} from '@/lib/admin/admin-mutations';
import {
  clearAdminAuditLogsForTesting,
  getAdminAuditLogsForTesting,
} from '@/lib/admin/audit';
import { listMyBundles, setMyBundleStatus } from '@/lib/bundles/my-bundles';
import { encryptSensitiveText } from '@/lib/crypto';
import {
  getAdminBundlesPage,
  getAdminCamcoinLedgerAudit,
  getAdminListingsAndBundles,
  getAdminListingsPage,
  getAdminModerationQueue,
  getAdminOverviewData,
  getAdminSafeSpots,
  getAdminShellSummary,
  getAdminSystemHealth,
  getAdminUsersDirectory,
} from '@/lib/dal/admin';
import type { DalAuthContextOptions } from '@/lib/dal/auth';
import { huntSemesterTextbooks } from '@/lib/wishlist/semester-book-hunter';
import { grantEduVerifiedBonusInDatabase } from '@/services/camcoin.service';

const MODERATOR_A = {
  id: '44444444-4444-4444-8444-444444444444',
  username: 'mod_hanoi_a',
  email: 'mod.a@campass.vn',
  fullName: 'Kiểm Duyệt Viên A',
  rawPhone: '0966112233',
} as const;

const MODERATOR_B = {
  id: '55555555-5555-4555-8555-555555555555',
  username: 'mod_hanoi_b',
  email: 'mod.b@campass.vn',
  fullName: 'Kiểm Duyệt Viên B',
  rawPhone: '0966445566',
} as const;

const ADMIN_SECOND = {
  id: '88888888-8888-4888-8888-888888888888',
  username: 'admin_hanoi_2',
  email: 'admin2@campass.vn',
  fullName: 'Quản Trị Viên Hai',
  rawPhone: '0909776655',
} as const;

function asIdentity(
  database: AppDatabase,
  user: { id: string; email: string } | null
): DalAuthContextOptions {
  return {
    database,
    overrideIdentity: user
      ? { id: user.id, email: user.email, source: 'local_demo' }
      : null,
  };
}

async function insertStaffUser(
  database: AppDatabase,
  spec: {
    id: string;
    username: string;
    email: string;
    fullName: string;
    rawPhone: string;
    role: 'MODERATOR' | 'ADMIN';
  }
) {
  try {
    await database.execute(
      sql`INSERT INTO auth.users (id, email) VALUES (${spec.id}::uuid, ${spec.email}) ON CONFLICT (id) DO NOTHING`
    );
  } catch {
    // PGlite có thể không có schema auth
  }

  await database.insert(schema.users).values({
    id: spec.id,
    username: spec.username,
    email: spec.email,
    fullName: spec.fullName,
    dateOfBirth: '1999-05-10',
    phoneEncrypted: encryptSensitiveText(spec.rawPhone, { preferredVersion: 'v1' }),
    role: spec.role,
    persona: 'YOUNG_WORKER',
    isEduVerified: true,
    hanoiDistrict: 'CAU_GIAY',
    primaryLandmarkId: 1,
    trustScore: 120,
    camcoinBalance: 100,
    termsAcceptedAt: new Date(),
  });
}

function collectAllObjectKeys(value: unknown, keys = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) {
      collectAllObjectKeys(item, keys);
    }
    return keys;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      keys.add(k);
      collectAllObjectKeys(v, keys);
    }
  }
  return keys;
}

describe('Phase 3 Gate 3 — Admin Back-Office RBAC 3 Lớp, Operations DAL & Account Workspace', () => {
  it('blocks normal USER and guests with 403/401 across every Admin DAL query and Server Action', async () => {
    const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    try {
      await applyMigrationsToPglite(pglite);
      const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
      await seedDatabase(testDb);

      const userCtx = asIdentity(testDb, DEMO_USERS.minhHust);
      const guestCtx = asIdentity(testDb, null);

      // 1. MỌI DAL query chặn USER với 403 FORBIDDEN
      const dalCalls = [
        () => getAdminShellSummary(userCtx),
        () => getAdminOverviewData(userCtx),
        () => getAdminSystemHealth(userCtx),
        () => getAdminModerationQueue(userCtx),
        () => getAdminListingsPage({}, userCtx),
        () => getAdminBundlesPage({}, userCtx),
        () => getAdminListingsAndBundles({ listings: {}, bundles: {} }, userCtx),
        () => getAdminUsersDirectory({}, userCtx),
        () => getAdminCamcoinLedgerAudit(50, userCtx),
        () => getAdminSafeSpots({}, userCtx),
      ];

      for (const call of dalCalls) {
        await expect(call()).rejects.toMatchObject({
          code: 'FORBIDDEN',
          status: 403,
        });
      }

      // Khách chưa đăng nhập nhận 401 UNAUTHENTICATED
      await expect(getAdminOverviewData(guestCtx)).rejects.toMatchObject({
        code: 'UNAUTHENTICATED',
        status: 401,
      });

      const anyListing = (await testDb.select().from(schema.listings).limit(1))[0]!;
      const anyBundle = (await testDb.select().from(schema.listingBundles).limit(1))[0]!;

      // 2. MỌI Admin Action core chặn USER với code: 'FORBIDDEN'
      const actionResults = await Promise.all([
        moderateListingAsStaff(
          { listingId: anyListing.id, decision: 'APPROVE_RESTORE' },
          userCtx
        ),
        setBundleStatusAsStaff(
          { bundleId: anyBundle.id, nextStatus: 'CLOSED' },
          userCtx
        ),
        warnUserAsStaff(
          {
            targetUserId: DEMO_USERS.linhFpt.id,
            penaltyPoints: 10,
            reason: 'USER thu canh cao trai phep',
          },
          userCtx
        ),
        setUserBanStatusAsStaff(
          {
            targetUserId: DEMO_USERS.linhFpt.id,
            isBanned: true,
            reason: 'USER thu khoa tai khoan trai phep',
          },
          userCtx
        ),
        changeUserRoleAsAdmin(
          { targetUserId: DEMO_USERS.linhFpt.id, newRole: 'MODERATOR' },
          userCtx
        ),
        toggleSafeSpotAsAdmin({ landmarkId: 1, isMinorSafeSpot: false }, userCtx),
        sendDeliverabilityTestEmailAsAdmin('test@sis.hust.edu.vn', userCtx),
        runMaintenanceAsAdmin(userCtx),
      ]);

      for (const res of actionResults) {
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.code).toBe('FORBIDDEN');
        }
      }

      // Khách chưa đăng nhập gọi action nhận UNAUTHORIZED
      const guestAct = await warnUserAsStaff(
        {
          targetUserId: DEMO_USERS.linhFpt.id,
          penaltyPoints: 10,
          reason: 'Guest khong duoc phep',
        },
        guestCtx
      );
      expect(guestAct.ok).toBe(false);
      if (!guestAct.ok) {
        expect(guestAct.code).toBe('UNAUTHORIZED');
      }
    } finally {
      await pglite.close();
    }
  });

  it('enforces strict MODERATOR RBAC matrix and real DB trustScore clamp >= 0 on warn', async () => {
    const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    try {
      await applyMigrationsToPglite(pglite);
      const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
      await seedDatabase(testDb);
      clearAdminAuditLogsForTesting();

      await insertStaffUser(testDb, { ...MODERATOR_A, role: 'MODERATOR' });
      await insertStaffUser(testDb, { ...MODERATOR_B, role: 'MODERATOR' });

      const modACtx = asIdentity(testDb, MODERATOR_A);

      // Tạo 1 tin bị gắn cờ FLAG_FOR_REVIEW và 1 báo cáo mở
      const flagged = await createListingForUser(
        {
          id: DEMO_USERS.minhHust.id,
          dateOfBirth: DEMO_USERS.minhHust.dateOfBirth,
        },
        {
          title: 'Bàn học gỗ kèm ghế gấp khu Bách Khoa',
          description: 'Ai lấy vui lòng chuyển khoản cọc trước 50k để giữ nhé',
          categoryId: 4,
          isGiveaway: false,
          isNegotiable: true,
          priceVnd: 150000,
          condition: 'GOOD',
          hanoiDistrict: 'HAI_BA_TRUNG',
          landmarkId: 1,
          meetupNote: '',
          courseCode: '',
          universityShortName: '',
          examTag: '',
          images: [],
        },
        testDb
      );
      expect(flagged.ok && flagged.data.status).toBe('PENDING_REVIEW');
      if (!flagged.ok) throw new Error('Expected flagged listing');

      await testDb.insert(schema.reports).values({
        listingId: flagged.data.listingId,
        reporterId: DEMO_USERS.linhFpt.id,
        reason: 'OFF_PLATFORM_DEPOSIT_SCAM',
        detail: 'Người đăng nhắn đòi chuyển khoản cọc trước khi xem đồ.',
      });

      // MODERATOR đọc được hàng đợi kiểm duyệt kèm lịch sử người bán
      const queue = await getAdminModerationQueue(modACtx);
      const targetEntry = queue.find((e) => e.listingId === flagged.data.listingId);
      expect(targetEntry).toBeDefined();
      expect(targetEntry?.seller.username).toBe(DEMO_USERS.minhHust.username);
      expect(targetEntry?.reports.length).toBe(1);

      // Gỡ bài thiếu lý do bị chặn VALIDATION_ERROR
      const missingReason = await moderateListingAsStaff(
        { listingId: flagged.data.listingId, decision: 'REMOVE_VIOLATION', reason: 'abc' },
        modACtx
      );
      expect(missingReason.ok).toBe(false);
      if (!missingReason.ok) expect(missingReason.code).toBe('VALIDATION_ERROR');

      // MODERATOR duyệt khôi phục -> ACTIVE + đóng report DISMISSED
      const restored = await moderateListingAsStaff(
        { listingId: flagged.data.listingId, decision: 'APPROVE_RESTORE' },
        modACtx
      );
      expect(restored.ok && restored.data.newStatus).toBe('ACTIVE');

      // MODERATOR cảnh cáo USER thường -> trustScore giảm THẬT trong DB
      const beforeMinh = (
        await testDb
          .select({ trustScore: schema.users.trustScore })
          .from(schema.users)
          .where(eq(schema.users.id, DEMO_USERS.minhHust.id))
      )[0]!;

      const warn1 = await warnUserAsStaff(
        {
          targetUserId: DEMO_USERS.minhHust.id,
          penaltyPoints: 25,
          reason: 'Nhắc nhở yêu cầu cọc trái quy định phi thương mại',
          listingId: flagged.data.listingId,
        },
        modACtx
      );
      expect(warn1.ok).toBe(true);
      if (warn1.ok) {
        expect(warn1.data.previousTrustScore).toBe(beforeMinh.trustScore);
        expect(warn1.data.newTrustScore).toBe(beforeMinh.trustScore - 25);
      }

      // Kiểm chứng clamp >= 0 (không bao giờ âm)
      await testDb
        .update(schema.users)
        .set({ trustScore: 10 })
        .where(eq(schema.users.id, DEMO_USERS.minhHust.id));

      const warnClamp = await warnUserAsStaff(
        {
          targetUserId: DEMO_USERS.minhHust.id,
          penaltyPoints: 50,
          reason: 'Vi phạm lặp lại lần 2 nên trừ mạnh điểm tin cậy',
        },
        modACtx
      );
      expect(warnClamp.ok).toBe(true);
      if (warnClamp.ok) {
        expect(warnClamp.data.previousTrustScore).toBe(10);
        expect(warnClamp.data.newTrustScore).toBe(0);
      }

      const afterClampRow = (
        await testDb
          .select({ trustScore: schema.users.trustScore })
          .from(schema.users)
          .where(eq(schema.users.id, DEMO_USERS.minhHust.id))
      )[0]!;
      expect(afterClampRow.trustScore).toBe(0);

      // MODERATOR bị CHẶN 403 ở toàn bộ thao tác đặc quyền ADMIN và ban/warn ADMIN/MODERATOR
      const forbiddenForMod = await Promise.all([
        changeUserRoleAsAdmin(
          { targetUserId: DEMO_USERS.linhFpt.id, newRole: 'MODERATOR' },
          modACtx
        ),
        toggleSafeSpotAsAdmin({ landmarkId: 1, isMinorSafeSpot: false }, modACtx),
        sendDeliverabilityTestEmailAsAdmin('test@sis.hust.edu.vn', modACtx),
        runMaintenanceAsAdmin(modACtx),
        warnUserAsStaff(
          {
            targetUserId: DEMO_USERS.adminHanoi.id,
            penaltyPoints: 10,
            reason: 'Thu canh cao ADMIN',
          },
          modACtx
        ),
        warnUserAsStaff(
          {
            targetUserId: MODERATOR_B.id,
            penaltyPoints: 10,
            reason: 'Thu canh cao MODERATOR khac',
          },
          modACtx
        ),
        setUserBanStatusAsStaff(
          {
            targetUserId: DEMO_USERS.adminHanoi.id,
            isBanned: true,
            reason: 'Thu khoa ADMIN',
          },
          modACtx
        ),
        setUserBanStatusAsStaff(
          {
            targetUserId: MODERATOR_B.id,
            isBanned: true,
            reason: 'Thu khoa MODERATOR khac',
          },
          modACtx
        ),
      ]);

      for (const res of forbiddenForMod) {
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.code).toBe('FORBIDDEN');
        }
      }

      // Kiểm chứng server audit log đã ghi nhận cả hành động hợp lệ lẫn ACCESS_DENIED
      const logs = getAdminAuditLogsForTesting();
      expect(logs.some((l) => l.action === 'USER_WARN')).toBe(true);
      expect(logs.some((l) => l.action === 'ACCESS_DENIED')).toBe(true);
    } finally {
      await pglite.close();
    }
  });

  it('prevents ADMIN self-ban, self-demote, and enforces Last-Admin Guard even under concurrent race', async () => {
    const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    try {
      await applyMigrationsToPglite(pglite);
      const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
      await seedDatabase(testDb);

      const admin1Ctx = asIdentity(testDb, DEMO_USERS.adminHanoi);

      // 1. Tự khóa chính mình -> FORBIDDEN
      const selfBan = await setUserBanStatusAsStaff(
        {
          targetUserId: DEMO_USERS.adminHanoi.id,
          isBanned: true,
          reason: 'Thu tu khoa chinh minh',
        },
        admin1Ctx
      );
      expect(selfBan.ok).toBe(false);
      if (!selfBan.ok) expect(selfBan.code).toBe('FORBIDDEN');

      // 2. Tự hạ quyền chính mình -> FORBIDDEN
      const selfDemote = await changeUserRoleAsAdmin(
        { targetUserId: DEMO_USERS.adminHanoi.id, newRole: 'MODERATOR' },
        admin1Ctx
      );
      expect(selfDemote.ok).toBe(false);
      if (!selfDemote.ok) expect(selfDemote.code).toBe('FORBIDDEN');

      // 3. Last-Admin Guard trực tiếp trong transaction khi chỉ còn 1 active ADMIN
      const isLastSingle = await testDb.transaction((tx) =>
        isLastActiveAdminInTx(tx, DEMO_USERS.adminHanoi.id)
      );
      expect(isLastSingle).toBe(true);

      // 4. ADMIN hợp lệ đổi role USER <-> MODERATOR, bật/tắt isMinorSafeSpot, gửi email test
      const promote = await changeUserRoleAsAdmin(
        { targetUserId: DEMO_USERS.linhFpt.id, newRole: 'MODERATOR' },
        admin1Ctx
      );
      expect(promote.ok && promote.data.role).toBe('MODERATOR');

      const demote = await changeUserRoleAsAdmin(
        { targetUserId: DEMO_USERS.linhFpt.id, newRole: 'USER' },
        admin1Ctx
      );
      expect(demote.ok && demote.data.role).toBe('USER');

      const toggleSpot = await toggleSafeSpotAsAdmin(
        { landmarkId: 1, isMinorSafeSpot: false },
        admin1Ctx
      );
      expect(toggleSpot.ok && toggleSpot.data.isMinorSafeSpot).toBe(false);

      const emailRes = await sendDeliverabilityTestEmailAsAdmin(
        'verify@sis.hust.edu.vn',
        admin1Ctx
      );
      expect(emailRes.ok && emailRes.data.mode).toBe('console');

      // 5. Kịch bản 2 ADMIN đua nhau tự loại bỏ lẫn nhau (concurrent ban & demote) -> LUÔN giữ tối thiểu 1 active ADMIN
      await insertStaffUser(testDb, { ...ADMIN_SECOND, role: 'ADMIN' });
      const admin2Ctx = asIdentity(testDb, ADMIN_SECOND);

      const [ban2By1, ban1By2] = await Promise.all([
        setUserBanStatusAsStaff(
          {
            targetUserId: ADMIN_SECOND.id,
            isBanned: true,
            reason: 'Admin 1 khoa Admin 2',
          },
          admin1Ctx
        ),
        setUserBanStatusAsStaff(
          {
            targetUserId: DEMO_USERS.adminHanoi.id,
            isBanned: true,
            reason: 'Admin 2 khoa Admin 1',
          },
          admin2Ctx
        ),
      ]);

      const succeededBans = [ban2By1, ban1By2].filter((r) => r.ok).length;
      expect(succeededBans).toBe(1);

      const remainingActiveAdmins = await testDb
        .select({ id: schema.users.id })
        .from(schema.users)
        .where(
          and(
            eq(schema.users.role, 'ADMIN'),
            eq(schema.users.isBanned, false),
            isNull(schema.users.deletedAt)
          )
        );
      expect(remainingActiveAdmins.length).toBe(1);

      // Mở khóa lại admin bị khóa và kiểm tra đua nhau hạ quyền
      const survivorId = remainingActiveAdmins[0]!.id;
      const survivorCtx =
        survivorId === DEMO_USERS.adminHanoi.id ? admin1Ctx : admin2Ctx;
      const bannedId =
        survivorId === DEMO_USERS.adminHanoi.id
          ? ADMIN_SECOND.id
          : DEMO_USERS.adminHanoi.id;

      const unban = await setUserBanStatusAsStaff(
        { targetUserId: bannedId, isBanned: false, reason: 'Mo khoa de kiem thu ha quyen' },
        survivorCtx
      );
      expect(unban.ok).toBe(true);

      const [demote2By1, demote1By2] = await Promise.all([
        changeUserRoleAsAdmin(
          { targetUserId: ADMIN_SECOND.id, newRole: 'USER' },
          admin1Ctx
        ),
        changeUserRoleAsAdmin(
          { targetUserId: DEMO_USERS.adminHanoi.id, newRole: 'USER' },
          admin2Ctx
        ),
      ]);
      expect([demote2By1, demote1By2].filter((r) => r.ok).length).toBe(1);

      const adminsAfterDemote = await testDb
        .select({ id: schema.users.id })
        .from(schema.users)
        .where(
          and(
            eq(schema.users.role, 'ADMIN'),
            eq(schema.users.isBanned, false),
            isNull(schema.users.deletedAt)
          )
        );
      expect(adminsAfterDemote.length).toBe(1);
    } finally {
      await pglite.close();
    }
  });

  it('never leaks phoneEncrypted, raw phone numbers, or sensitive secrets in any Admin DTO', async () => {
    const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    try {
      await applyMigrationsToPglite(pglite);
      const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
      await seedDatabase(testDb);

      const adminCtx = asIdentity(testDb, DEMO_USERS.adminHanoi);

      // Tạo thêm dữ liệu báo cáo & hẹn NO_SHOW để mọi mảng DTO đều có dữ liệu thật
      const someListing = (await testDb.select().from(schema.listings).limit(1))[0]!;
      await testDb.insert(schema.reports).values({
        listingId: someListing.id,
        reporterId: DEMO_USERS.linhFpt.id,
        reason: 'SPAM_DUPLICATE',
        detail: 'Tin trùng lặp nội dung.',
      });
      await testDb.insert(schema.meetupAppointments).values({
        appointmentCode: 'CP-NOSHOW-01',
        listingId: someListing.id,
        buyerId: DEMO_USERS.linhFpt.id,
        sellerId: someListing.sellerId === DEMO_USERS.linhFpt.id ? DEMO_USERS.minhHust.id : someListing.sellerId,
        agreedReferencePriceVnd: 50000,
        status: 'NO_SHOW_FLAGGED',
        meetupLandmarkId: 1,
        meetupScheduledAt: new Date(),
        noShowReportedBy: DEMO_USERS.linhFpt.id,
        idempotencyKey: 'phase3-noshow-audit-1',
        handoverPinEncrypted: encryptSensitiveText('123456', { preferredVersion: 'v1' }),
      });

      const allDtos = await Promise.all([
        getAdminShellSummary(adminCtx),
        getAdminOverviewData(adminCtx),
        getAdminSystemHealth(adminCtx),
        getAdminModerationQueue(adminCtx),
        getAdminListingsAndBundles({ listings: {}, bundles: {} }, adminCtx),
        getAdminUsersDirectory({}, adminCtx),
        getAdminCamcoinLedgerAudit(50, adminCtx),
        getAdminSafeSpots({}, adminCtx),
      ]);

      const keys = collectAllObjectKeys(allDtos);
      expect(keys.has('phoneEncrypted')).toBe(false);
      expect(keys.has('phone_encrypted')).toBe(false);
      expect(keys.has('handoverPinEncrypted')).toBe(false);
      expect(keys.has('otpHash')).toBe(false);
      expect(keys.has('dateOfBirth')).toBe(false);

      const serialized = JSON.stringify(allDtos);
      for (const user of Object.values(DEMO_USERS)) {
        expect(serialized).not.toContain(user.rawPhone);
      }
      expect(serialized).not.toContain('phoneEncrypted');
      expect(serialized).not.toContain('v1:');

      // Xác minh dynamic ageTier trên Users Directory
      const usersDir = allDtos[5];
      const minorRow = usersDir.items.find((u) => u.id === DEMO_USERS.namMinor17.id);
      const adultRow = usersDir.items.find((u) => u.id === DEMO_USERS.minhHust.id);
      expect(minorRow?.ageTier).toBe('MINOR_16_17');
      expect(adultRow?.ageTier).toBe('ADULT_18_PLUS');
    } finally {
      await pglite.close();
    }
  });

  it('supports listings/bundles search & filters, CamCoin ledger audit, safe shortcuts, and Phase 2 account closures', async () => {
    const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    try {
      await applyMigrationsToPglite(pglite);
      const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
      await seedDatabase(testDb);

      const adminCtx = asIdentity(testDb, DEMO_USERS.adminHanoi);

      // 1. Tìm kiếm tiếng Việt không dấu & lọc trạng thái / quận trên Listings + Bundles
      const searchRes = await getAdminListingsAndBundles(
        {
          listings: { q: 'giai tich', status: 'ACTIVE', district: 'HAI_BA_TRUNG' },
          bundles: { status: 'ACTIVE' },
        },
        adminCtx
      );
      expect(searchRes.listings.totalCount).toBeGreaterThanOrEqual(1);
      expect(
        searchRes.listings.items.every(
          (item) => item.status === 'ACTIVE' && item.hanoiDistrict === 'HAI_BA_TRUNG'
        )
      ).toBe(true);
      expect(searchRes.bundles.items.length).toBeGreaterThanOrEqual(1);

      // Đóng & mở lại Combo từ Admin
      const targetBundle = searchRes.bundles.items[0]!;
      const closed = await setBundleStatusAsStaff(
        { bundleId: targetBundle.id, nextStatus: 'CLOSED' },
        adminCtx
      );
      expect(closed.ok && closed.data.status).toBe('CLOSED');

      const closedOnly = await getAdminBundlesPage({ status: 'CLOSED' }, adminCtx);
      expect(closedOnly.items.some((b) => b.id === targetBundle.id)).toBe(true);

      // 2. Đối soát Sổ cái CamCoin bất biến
      await grantEduVerifiedBonusInDatabase(DEMO_USERS.minhHust.id, testDb);
      const ledger = await getAdminCamcoinLedgerAudit(50, adminCtx);
      expect(ledger.length).toBeGreaterThanOrEqual(1);
      expect(
        ledger.some(
          (entry) =>
            entry.username === DEMO_USERS.minhHust.username &&
            entry.actionType === 'EDU_VERIFIED_BONUS'
        )
      ).toBe(true);

      // 3. Ràng buộc an toàn phím tắt kiểm duyệt (tắt trong input/textarea/select/contentEditable)
      expect(resolveModerationShortcut({ key: 'a', target: { tagName: 'INPUT' } })).toBeNull();
      expect(resolveModerationShortcut({ key: 'r', target: { tagName: 'TEXTAREA' } })).toBeNull();
      expect(resolveModerationShortcut({ key: 'w', target: { tagName: 'SELECT' } })).toBeNull();
      expect(
        resolveModerationShortcut({ key: 'r', target: { tagName: 'DIV', isContentEditable: true } })
      ).toBeNull();
      expect(
        resolveModerationShortcut({
          key: 'w',
          target: { tagName: 'DIV', getAttribute: () => 'true' },
        })
      ).toBeNull();
      expect(
        resolveModerationShortcut({ key: 'r', target: { tagName: 'BODY' }, ctrlKey: true })
      ).toBeNull();
      expect(resolveModerationShortcut({ key: 'a', target: { tagName: 'BODY' } })).toBe('APPROVE');
      expect(resolveModerationShortcut({ key: 'R', target: { tagName: 'DIV' } })).toBe('REMOVE');
      expect(resolveModerationShortcut({ key: 'w', target: { tagName: 'BUTTON' } })).toBe('WARN');

      // 4. Giỏ Săn Giáo Trình Theo Kỳ Học gom đúng theo người bán có nhiều cuốn khớp nhất
      const hunt = await huntSemesterTextbooks({
        rawInput: 'MI1111\nIT3011\nLuật Dân sự\nIELTS Academic\nMôn Học Không Tồn Tại XYZ999',
        excludeSellerId: DEMO_USERS.linhFpt.id,
        database: testDb,
      });
      expect(hunt.groups.length).toBeGreaterThanOrEqual(2);
      expect(hunt.groups[0]!.sellerId).toBe(DEMO_USERS.minhHust.id);
      expect(hunt.groups[0]!.matchedCount).toBe(3);
      expect(hunt.unmatchedTerms).toContain('Môn Học Không Tồn Tại XYZ999');

      // 5. Quản lý Combo cá nhân (/dashboard/bundles) chống IDOR + AccountWorkspaceShell rules
      const minhBundles = await listMyBundles(DEMO_USERS.minhHust.id, testDb);
      expect(minhBundles.length).toBeGreaterThanOrEqual(1);
      const idorAttempt = await setMyBundleStatus(
        DEMO_USERS.linhFpt.id,
        minhBundles[0]!.id,
        'CLOSED',
        testDb
      );
      expect(idorAttempt.ok).toBe(false);
      if (!idorAttempt.ok) expect(idorAttempt.code).toBe('FORBIDDEN');

      expect(isFullBleedAccountRoute('/messages')).toBe(true);
      expect(isFullBleedAccountRoute('/sell')).toBe(true);
      expect(isFullBleedAccountRoute('/dashboard/bundles')).toBe(false);
      expect(
        isAccountNavItemActive('/dashboard/bundles', {
          href: '/dashboard',
          exact: true,
        })
      ).toBe(false);
      expect(
        isAccountNavItemActive('/dashboard/bundles', {
          href: '/dashboard/bundles',
        })
      ).toBe(true);
    } finally {
      await pglite.close();
    }
  });
});
