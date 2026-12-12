import { eq } from 'drizzle-orm';
import { NextResponse, type NextRequest } from 'next/server';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import { users } from '@/db/schema';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { sanitizeInternalRedirectPath } from '@/lib/utils';

export async function GET(request: NextRequest): Promise<NextResponse> {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get('code');
  const safeNext = sanitizeInternalRedirectPath(
    requestUrl.searchParams.get('next'),
    '/'
  );

  if (!code) {
    return NextResponse.redirect(new URL('/login?error=missing_code', request.url));
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);

  if (error || !data.user) {
    return NextResponse.redirect(new URL('/login?error=oauth_failed', request.url));
  }

  await ensureDatabaseReady();

  const existingProfileRows = await db
    .select({
      id: users.id,
      deletedAt: users.deletedAt,
      isBanned: users.isBanned,
    })
    .from(users)
    .where(eq(users.id, data.user.id))
    .limit(1);

  const existingProfile = existingProfileRows[0];
  if (existingProfile?.isBanned) {
    await supabase.auth.signOut();
    return NextResponse.redirect(new URL('/login?error=account_banned', request.url));
  }

  if (!existingProfile || existingProfile.deletedAt !== null) {
    return NextResponse.redirect(new URL('/onboarding', request.url));
  }

  return NextResponse.redirect(new URL(safeNext, request.url));
}
