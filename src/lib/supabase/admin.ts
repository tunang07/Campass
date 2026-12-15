import 'server-only';

import { createClient } from '@supabase/supabase-js';
import { getEnv } from '@/lib/env';

/**
 * Tạo Supabase Service-Role Admin Client an toàn phía Server (0 lưu session, 0 auto-refresh).
 * Chỉ kích hoạt khi dự án đã cấu hình SUPABASE_SERVICE_ROLE_KEY thật (không phải môi trường demo cục bộ).
 */
export function createSupabaseServiceRoleClient() {
  const env = getEnv();
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY.trim();
  if (
    !serviceKey ||
    env.NEXT_PUBLIC_SUPABASE_URL.includes('campass-demo.supabase.co')
  ) {
    return null;
  }

  return createClient(env.NEXT_PUBLIC_SUPABASE_URL, serviceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });
}

/**
 * Xóa thật bản ghi `auth.users` trên Supabase Cloud theo Quyền Xóa Dữ Liệu (PDPL 2025).
 */
export async function deleteSupabaseAuthUserIfConfigured(
  userId: string
): Promise<{ attempted: boolean; deleted: boolean }> {
  const adminClient = createSupabaseServiceRoleClient();
  if (!adminClient) {
    return { attempted: false, deleted: false };
  }

  try {
    const { error } = await adminClient.auth.admin.deleteUser(userId);
    return { attempted: true, deleted: !error };
  } catch {
    return { attempted: true, deleted: false };
  }
}

/**
 * Thu hồi phiên đăng nhập toàn cục (`global`) của tài khoản bị Admin/Moderator khóa vi phạm.
 */
export async function revokeSupabaseUserSessionsIfConfigured(
  userId: string
): Promise<{ attempted: boolean; revoked: boolean }> {
  const adminClient = createSupabaseServiceRoleClient();
  if (!adminClient) {
    return { attempted: false, revoked: false };
  }

  try {
    // Sign out user globally across all refresh tokens via GoTrue Admin API
    const { error } = await adminClient.auth.admin.signOut(userId, 'global');
    return { attempted: true, revoked: !error };
  } catch {
    return { attempted: true, revoked: false };
  }
}
