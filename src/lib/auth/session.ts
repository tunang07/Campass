import { and, eq, isNull } from 'drizzle-orm';
import { cookies } from 'next/headers';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import { users } from '@/db/schema';
import { evaluateDynamicAgeTier, type AgeTier } from '@/lib/age-guard';
import { getEnv, isLocalDemoAuthEnabled } from '@/lib/env';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import {
  decodeSignedLocalSession,
  LOCAL_DEMO_COOKIE_NAME,
} from './local-session';

export interface AuthenticatedIdentity {
  id: string;
  email: string;
  source: 'supabase' | 'local_demo';
}

export type CurrentUserProfile = typeof users.$inferSelect & {
  ageTier: AgeTier;
};

export async function getAuthenticatedIdentity(): Promise<AuthenticatedIdentity | null> {
  const env = getEnv();
  const cookieStore = await cookies();

  if (isLocalDemoAuthEnabled(env)) {
    const rawCookie = cookieStore.get(LOCAL_DEMO_COOKIE_NAME)?.value;
    const localSession = decodeSignedLocalSession(rawCookie);
    if (localSession) {
      return {
        id: localSession.userId,
        email: localSession.email,
        source: 'local_demo',
      };
    }
  }

  // Nếu chưa cấu hình dự án Supabase thật (vẫn ở URL demo mặc định), trả null an toàn
  if (env.NEXT_PUBLIC_SUPABASE_URL.includes('campass-demo.supabase.co')) {
    return null;
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user || !data.user.email) {
      return null;
    }
    return {
      id: data.user.id,
      email: data.user.email,
      source: 'supabase',
    };
  } catch {
    return null;
  }
}

export async function getCurrentUserProfile(): Promise<CurrentUserProfile | null> {
  const identity = await getAuthenticatedIdentity();
  if (!identity) {
    return null;
  }

  await ensureDatabaseReady();

  const rows = await db
    .select()
    .from(users)
    .where(
      and(
        eq(users.id, identity.id),
        isNull(users.deletedAt),
        eq(users.isBanned, false)
      )
    )
    .limit(1);

  const profile = rows[0];
  if (!profile) {
    return null;
  }

  return {
    ...profile,
    ageTier: evaluateDynamicAgeTier(profile.dateOfBirth),
  };
}
