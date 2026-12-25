import 'server-only';

import { eq } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { db } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { users } from '@/db/schema';
import {
  isDalAuthorizationError,
  requireUser,
  verifySession,
  type AuthenticatedDalUser,
  type VerifiedSession,
} from '@/lib/dal/auth';

/**
 * Single Source of Truth cho guard phân quyền của mọi trang thuộc nhóm Account (HIGH-10 + BLOAT-07):
 * - Chỉ gọi duy nhất `requireUser()` (đã bọc React.cache() + kiểm tra tươi DB `isBanned`, `deletedAt`, `sessionVersion`, `ageTier`).
 * - `ONBOARDING_REQUIRED` -> `/onboarding`
 * - `BANNED` / `FORBIDDEN` -> `/login?error=account_suspended`
 * - `UNAUTHENTICATED` -> `/login?next=<nextPath>`
 */
export async function requireAccountPageUser(
  nextPath: string
): Promise<AuthenticatedDalUser> {
  try {
    return await requireUser();
  } catch (error) {
    if (isDalAuthorizationError(error)) {
      if (error.code === 'ONBOARDING_REQUIRED') {
        redirect('/onboarding');
      }
      if (error.code === 'BANNED' || error.code === 'FORBIDDEN') {
        redirect('/login?error=account_suspended');
      }
      redirect(`/login?next=${encodeURIComponent(nextPath)}`);
    }
    throw error;
  }
}

/**
 * Phiên bản cho phép khách chưa đăng nhập (vd `/dashboard/saved` hiển thị `GuestSavedListingsView`),
 * nhưng vẫn chặn tuyệt đối tài khoản bị khóa (`BANNED` / `FORBIDDEN` -> `/login?error=account_suspended`)
 * và điều hướng tài khoản chưa hoàn tất hồ sơ (`ONBOARDING_REQUIRED` -> `/onboarding`).
 */
export async function resolveOptionalAccountPageUser(): Promise<AuthenticatedDalUser | null> {
  try {
    return await requireUser();
  } catch (error) {
    if (isDalAuthorizationError(error)) {
      if (error.code === 'ONBOARDING_REQUIRED') {
        redirect('/onboarding');
      }
      if (error.code === 'BANNED' || error.code === 'FORBIDDEN') {
        redirect('/login?error=account_suspended');
      }
      if (error.code === 'UNAUTHENTICATED') {
        return null;
      }
    }
    throw error;
  }
}

/**
 * Guard chuẩn cho trang `/onboarding` (HIGH-10):
 * - Chưa đăng nhập -> `/login?next=/onboarding`
 * - Đã có bản ghi trong `users` với `isBanned = true` -> `/login?error=account_suspended` (KHÔNG render OnboardingForm)
 * - Đã xóa tài khoản (`deletedAt !== null`) -> `/login?error=account_deleted`
 * - Đã hoàn tất hồ sơ hợp lệ -> `/dashboard`
 */
export async function requireOnboardingPageIdentity(): Promise<VerifiedSession> {
  const session = await verifySession();
  if (!session) {
    redirect('/login?next=/onboarding');
  }

  await ensureDatabaseReady();

  const rows = await db
    .select({
      id: users.id,
      isBanned: users.isBanned,
      deletedAt: users.deletedAt,
      sessionVersion: users.sessionVersion,
    })
    .from(users)
    .where(eq(users.id, session.userId))
    .limit(1);

  const existing = rows[0];
  if (existing) {
    if (existing.deletedAt !== null) {
      redirect('/login?error=account_deleted');
    }
    if (existing.isBanned) {
      redirect('/login?error=account_suspended');
    }
    if (
      session.source === 'native_pg' &&
      session.sessionVersion !== undefined &&
      existing.sessionVersion !== session.sessionVersion
    ) {
      redirect('/login?next=/onboarding');
    }
    redirect('/dashboard');
  }

  return session;
}
