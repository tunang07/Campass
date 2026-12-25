import { and, eq, isNull } from 'drizzle-orm';
import { cookies } from 'next/headers';
import { unstable_rethrow } from 'next/navigation';
import { connection } from 'next/server';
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
import {
  decodeSignedNativeSession,
  NATIVE_SESSION_COOKIE_NAME,
} from './native-session';
import { SAFE_DAL_USER_COLUMNS } from './safe-user-columns';

export interface AuthenticatedIdentity {
  id: string;
  email: string;
  source: 'native_pg' | 'supabase' | 'local_demo';
  sessionVersion?: number;
}

export type CurrentUserProfile = Omit<
  typeof users.$inferSelect,
  'phoneEncrypted' | 'bankAccountEncrypted'
> & {
  ageTier: AgeTier;
  hasPhoneOnFile: boolean;
  hasPayoutBankOnFile?: boolean;
};

export async function getAuthenticatedIdentity(): Promise<AuthenticatedIdentity | null> {
  await connection();
  const env = getEnv();
  const cookieStore = await cookies();

  const rawNativeCookie = cookieStore.get(NATIVE_SESSION_COOKIE_NAME)?.value;
  if (rawNativeCookie) {
    const nativeSession = decodeSignedNativeSession(rawNativeCookie);
    if (nativeSession) {
      return {
        id: nativeSession.userId,
        email: nativeSession.email,
        source: 'native_pg',
        sessionVersion: nativeSession.sver,
      };
    }
  }

  if (isLocalDemoAuthEnabled(env)) {
    const rawCookie = cookieStore.get(LOCAL_DEMO_COOKIE_NAME)?.value;
    if (rawCookie) {
      const localSession = decodeSignedLocalSession(rawCookie);
      if (localSession) {
        return {
          id: localSession.userId,
          email: localSession.email,
          source: 'local_demo',
        };
      }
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
  } catch (err) {
    unstable_rethrow(err);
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
    .select(SAFE_DAL_USER_COLUMNS)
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

  if (
    identity.source === 'native_pg' &&
    identity.sessionVersion !== undefined &&
    profile.sessionVersion !== identity.sessionVersion
  ) {
    return null;
  }

  return {
    ...profile,
    ageTier: evaluateDynamicAgeTier(profile.dateOfBirth),
    hasPhoneOnFile: Boolean(profile.hasPhoneOnFile),
    hasPayoutBankOnFile: Boolean(profile.hasPayoutBankOnFile),
  };
}
