import 'server-only';

import { redirect } from 'next/navigation';
import {
  isDalAuthorizationError,
  requireRole,
  type AuthenticatedDalUser,
} from '@/lib/dal/auth';

export type AdminPageAccess =
  | { ok: true; staff: AuthenticatedDalUser & { role: 'ADMIN' | 'MODERATOR' } }
  | { ok: false };

/**
 * Cổng truy cập RIÊNG cho MỌI `page.tsx` dưới `/admin/*` (Lớp 2 Defense-in-Depth).
 * Next.js render layout và page song song, nên mỗi page BẮT BUỘC tự xác thực — không được dựa vào `admin/layout.tsx`.
 *
 * - Chưa đăng nhập      → redirect `/login?next=...`
 * - Chưa có hồ sơ       → redirect `/onboarding`
 * - Sai vai trò / bị khóa → `{ ok: false }` để page render màn hình 403 Back-Office
 */
export async function resolveAdminPageAccess(
  nextPath: string
): Promise<AdminPageAccess> {
  try {
    const staff = await requireRole(['ADMIN', 'MODERATOR']);
    return { ok: true, staff };
  } catch (error) {
    if (isDalAuthorizationError(error)) {
      if (error.code === 'UNAUTHENTICATED') {
        redirect(`/login?next=${encodeURIComponent(nextPath)}`);
      }
      if (error.code === 'ONBOARDING_REQUIRED') {
        redirect('/onboarding');
      }
      return { ok: false };
    }
    throw error;
  }
}
