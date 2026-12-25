import { NextResponse, type NextRequest } from 'next/server';
import { LOCAL_DEMO_COOKIE_NAME } from '@/lib/auth/local-session';
import { NATIVE_SESSION_COOKIE_NAME } from '@/lib/auth/native-session';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { sanitizeInternalRedirectPath } from '@/lib/utils';
import { getUserAuthCallbackStatus } from '@/modules/identity';

function clearCompetingSessionCookies(response: NextResponse): NextResponse {
  response.cookies.delete(NATIVE_SESSION_COOKIE_NAME);
  response.cookies.delete(LOCAL_DEMO_COOKIE_NAME);
  return response;
}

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

  const existingProfile = await getUserAuthCallbackStatus(data.user.id);
  if (existingProfile?.isBanned) {
    await supabase.auth.signOut();
    return clearCompetingSessionCookies(
      NextResponse.redirect(new URL('/login?error=account_banned', request.url))
    );
  }

  if (existingProfile && existingProfile.deletedAt !== null) {
    await supabase.auth.signOut();
    return clearCompetingSessionCookies(
      NextResponse.redirect(new URL('/login?error=account_deleted', request.url))
    );
  }

  if (!existingProfile) {
    return clearCompetingSessionCookies(
      NextResponse.redirect(new URL('/onboarding', request.url))
    );
  }

  return clearCompetingSessionCookies(
    NextResponse.redirect(new URL(safeNext, request.url))
  );
}
