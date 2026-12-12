import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import {
  decodeSignedLocalSession,
  LOCAL_DEMO_COOKIE_NAME,
} from '@/lib/auth/local-session';
import { isLocalDemoAuthEnabled } from '@/lib/env';

const PROTECTED_PREFIXES = [
  '/onboarding',
  '/sell',
  '/bundles/new',
  '/messages',
  '/appointments',
  '/dashboard',
  '/admin',
];

function isProtectedPathname(pathname: string): boolean {
  return PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl;
  let response = NextResponse.next({
    request,
  });

  let hasAuthenticatedSession = false;

  // 1. Hỗ trợ phiên Local Demo khi ALLOW_LOCAL_DEMO_AUTH=true (mặc định false trên Vercel Prod)
  if (isLocalDemoAuthEnabled()) {
    const localToken = request.cookies.get(LOCAL_DEMO_COOKIE_NAME)?.value;
    if (decodeSignedLocalSession(localToken)) {
      hasAuthenticatedSession = true;
    }
  }

  // 2. Đồng bộ phiên @supabase/ssr khi kết nối dự án Supabase thật
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';

  if (
    !hasAuthenticatedSession &&
    supabaseUrl &&
    supabaseAnonKey &&
    !supabaseUrl.includes('campass-demo.supabase.co')
  ) {
    const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value);
          }
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options);
          }
        },
      },
    });

    const { data } = await supabase.auth.getUser();
    if (data.user) {
      hasAuthenticatedSession = true;
    }
  }

  if (isProtectedPathname(pathname) && !hasAuthenticatedSession) {
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('next', pathname);
    return NextResponse.redirect(loginUrl);
  }

  // Lớp 1 Defense-in-Depth cho Back-Office: không cache, không index; RBAC thật nằm ở Lớp 2 (DAL + page) và Lớp 3 (Server Action).
  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    response.headers.set('Cache-Control', 'private, no-store');
    response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  }

  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|api/health|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
