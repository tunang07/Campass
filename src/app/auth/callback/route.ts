import { eq } from 'drizzle-orm';
import { NextResponse, type NextRequest } from 'next/server';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import { users } from '@/db/schema';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export async function GET(request: NextRequest): Promise<NextResponse> {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get('code');
  const nextPath = requestUrl.searchParams.get('next') ?? '/';
  const safeNext = nextPath.startsWith('/') ? nextPath : '/';

  if (!code) {
    return NextResponse.redirect(new URL('/login?error=missing_code', request.url));
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);

  if (error || !data.user) {
    return NextResponse.redirect(new URL('/login?error=oauth_failed', request.url));
  }

  await ensureDatabaseReady();

  const existingProfile = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, data.user.id))
    .limit(1);

  if (existingProfile.length === 0) {
    return NextResponse.redirect(new URL('/onboarding', request.url));
  }

  return NextResponse.redirect(new URL(safeNext, request.url));
}
