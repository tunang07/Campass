import 'server-only';

import { cache } from 'react';
import { and, eq, isNull } from 'drizzle-orm';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db, type AppDatabase } from '@/db';
import { users } from '@/db/schema';
import { evaluateDynamicAgeTier, type AgeTier } from '@/lib/age-guard';
import { SAFE_DAL_USER_COLUMNS } from '@/lib/auth/safe-user-columns';
import {
  getAuthenticatedIdentity,
  type AuthenticatedIdentity,
} from '@/lib/auth/session';

export type UserRole = (typeof users.$inferSelect)['role'];

export type DalAuthErrorCode =
  | 'UNAUTHENTICATED'
  | 'ONBOARDING_REQUIRED'
  | 'BANNED'
  | 'FORBIDDEN';

export class DalAuthorizationError extends Error {
  public readonly code: DalAuthErrorCode;
  public readonly status: 401 | 403;

  constructor(code: DalAuthErrorCode, status: 401 | 403, message: string) {
    super(message);
    this.name = 'DalAuthorizationError';
    this.code = code;
    this.status = status;
  }
}

export function isDalAuthorizationError(
  error: unknown
): error is DalAuthorizationError {
  return error instanceof DalAuthorizationError;
}

export interface VerifiedSession {
  isAuthenticated: true;
  userId: string;
  email: string;
  source: AuthenticatedIdentity['source'];
  sessionVersion?: number;
}

/**
 * Server-safe User DTO: loại bỏ hoàn toàn cả `phoneEncrypted` lẫn `bankAccountEncrypted` (AES-256-GCM ciphertext)
 * ngay từ tầng SQL projection để ngăn rò rỉ dữ liệu nhạy cảm xuống RSC payload theo chuẩn Data Access Layer.
 */
export type AuthenticatedDalUser = Omit<
  typeof users.$inferSelect,
  'phoneEncrypted' | 'bankAccountEncrypted'
> & {
  ageTier: AgeTier;
  hasPhoneOnFile: boolean;
  hasPayoutBankOnFile?: boolean;
};

export { SAFE_DAL_USER_COLUMNS };

export interface DalAuthContextOptions {
  database?: AppDatabase;
  overrideIdentity?: AuthenticatedIdentity | null;
}

type FreshUserLookupOutcome =
  | { status: 'UNAUTHENTICATED' }
  | { status: 'NOT_FOUND'; identity: VerifiedSession }
  | { status: 'BANNED'; identity: VerifiedSession }
  | { status: 'UNDER_16'; identity: VerifiedSession }
  | { status: 'OK'; identity: VerifiedSession; user: AuthenticatedDalUser };

/**
 * Lớp 2 Defense-in-Depth: Xác minh chữ ký phiên đăng nhập (Supabase SSR hoặc Local Demo HMAC).
 * Được bọc `React.cache()` để khử trùng lặp truy vấn trong cùng 1 RSC render pass.
 */
export const verifySession = cache(async (): Promise<VerifiedSession | null> => {
  const identity = await getAuthenticatedIdentity();
  if (!identity) {
    return null;
  }

  return {
    isAuthenticated: true,
    userId: identity.id,
    email: identity.email,
    source: identity.source,
    sessionVersion: identity.sessionVersion,
  };
});

async function evaluateFreshUserOutcome(
  session: VerifiedSession | null,
  database: AppDatabase
): Promise<FreshUserLookupOutcome> {
  if (!session) {
    return { status: 'UNAUTHENTICATED' };
  }

  if (database === db) {
    await ensureDatabaseReady();
  }

  const rows = await database
    .select(SAFE_DAL_USER_COLUMNS)
    .from(users)
    .where(and(eq(users.id, session.userId), isNull(users.deletedAt)))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return { status: 'NOT_FOUND', identity: session };
  }

  if (
    session.source === 'native_pg' &&
    session.sessionVersion !== undefined &&
    row.sessionVersion !== session.sessionVersion
  ) {
    return { status: 'UNAUTHENTICATED' };
  }

  if (row.isBanned) {
    return { status: 'BANNED', identity: session };
  }

  const ageTier = evaluateDynamicAgeTier(row.dateOfBirth);
  if (ageTier === 'UNDER_16') {
    return { status: 'UNDER_16', identity: session };
  }

  return {
    status: 'OK',
    identity: session,
    user: {
      ...row,
      ageTier,
      hasPhoneOnFile: Boolean(row.hasPhoneOnFile),
      hasPayoutBankOnFile: Boolean(row.hasPayoutBankOnFile),
    },
  };
}

const getCachedRequestUserOutcome = cache(
  async (): Promise<FreshUserLookupOutcome> => {
    const session = await verifySession();
    return evaluateFreshUserOutcome(session, db);
  }
);

async function resolveUserOutcome(
  options?: DalAuthContextOptions
): Promise<FreshUserLookupOutcome> {
  const hasCustomContext =
    options !== undefined &&
    (options.database !== undefined || options.overrideIdentity !== undefined);

  if (!hasCustomContext) {
    return getCachedRequestUserOutcome();
  }

  const targetDb = options.database ?? db;
  let session: VerifiedSession | null;

  if (options.overrideIdentity !== undefined) {
    session = options.overrideIdentity
      ? {
          isAuthenticated: true,
          userId: options.overrideIdentity.id,
          email: options.overrideIdentity.email,
          source: options.overrideIdentity.source,
          sessionVersion: options.overrideIdentity.sessionVersion,
        }
      : null;
  } else {
    session = await verifySession();
  }

  return evaluateFreshUserOutcome(session, targetDb);
}

/**
 * Trả về thông tin người dùng hiện tại (đã kiểm tra tươi `isBanned === false` từ DB)
 * hoặc `null` nếu là khách / tài khoản không hợp lệ. Dùng cho Header Storefront công khai.
 */
export async function getOptionalUser(
  options?: DalAuthContextOptions
): Promise<AuthenticatedDalUser | null> {
  const outcome = await resolveUserOutcome(options);
  return outcome.status === 'OK' ? outcome.user : null;
}

/**
 * Yêu cầu bắt buộc người dùng đã đăng nhập, có hồ sơ hợp lệ, đủ 16 tuổi và `isBanned === false`.
 * Ném `DalAuthorizationError` chuẩn hóa nếu vi phạm.
 */
export async function requireUser(
  options?: DalAuthContextOptions
): Promise<AuthenticatedDalUser> {
  const outcome = await resolveUserOutcome(options);

  switch (outcome.status) {
    case 'UNAUTHENTICATED':
      throw new DalAuthorizationError(
        'UNAUTHENTICATED',
        401,
        'Vui lòng đăng nhập để thực hiện thao tác này.'
      );
    case 'NOT_FOUND':
      throw new DalAuthorizationError(
        'ONBOARDING_REQUIRED',
        403,
        'Tài khoản chưa hoàn tất hồ sơ thành viên.'
      );
    case 'BANNED':
      throw new DalAuthorizationError(
        'BANNED',
        403,
        'Tài khoản của bạn đã bị khóa do vi phạm quy định cộng đồng.'
      );
    case 'UNDER_16':
      throw new DalAuthorizationError(
        'FORBIDDEN',
        403,
        'CamPass chỉ hỗ trợ thành viên từ đủ 16 tuổi trở lên.'
      );
    case 'OK':
      return outcome.user;
  }
}

/**
 * Kiểm tra tươi từ DB cả `role` lẫn `isBanned === false` cho mọi trang `/admin/*`,
 * truy vấn DAL quản trị và Server Actions nhạy cảm.
 */
export async function requireRole<TRole extends UserRole>(
  allowedRoles: readonly TRole[],
  options?: DalAuthContextOptions
): Promise<AuthenticatedDalUser & { role: TRole }> {
  if (allowedRoles.length === 0) {
    throw new DalAuthorizationError(
      'FORBIDDEN',
      403,
      'Cấu hình phân quyền không hợp lệ.'
    );
  }

  const user = await requireUser(options);
  if (!allowedRoles.includes(user.role as TRole)) {
    throw new DalAuthorizationError(
      'FORBIDDEN',
      403,
      `Truy cập bị từ chối: Yêu cầu vai trò ${allowedRoles.join(' hoặc ')}.`
    );
  }

  return user as AuthenticatedDalUser & { role: TRole };
}
