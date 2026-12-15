import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import {
  decodeSignedLocalSession,
  LOCAL_DEMO_COOKIE_NAME,
} from '@/lib/auth/local-session';
import { isDirectVercelOriginBypass } from '@/lib/domain';
import { isLocalDemoAuthEnabled } from '@/lib/env';

const PROTECTED_PREFIXES = [
  '/onboarding',
  '/sell',
  '/bundles/new',
  '/messages',
  '/appointments',
  '/dashboard',
  '/admin',
] as const;

function isProtectedPathname(pathname: string): boolean {
  return PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const { pathname, search } = request.nextUrl;

  // 0. Phòng thủ Origin: Chỉ chặn *.vercel.app khi VERCEL_ENV === 'production' (không chặn Vercel Preview)
  const canonicalAppUrl = process.env.NEXT_PUBLIC_APP_URL ?? '';
  if (
    process.env.VERCEL_ENV === 'production' &&
    isDirectVercelOriginBypass({
      requestHost: request.headers.get('host'),
      configuredAppUrl: canonicalAppUrl,
      vercelEnv: process.env.VERCEL_ENV,
    })
  ) {
    if (request.method === 'GET' || request.method === 'HEAD') {
      const target = new URL(`${pathname}${search}`, canonicalAppUrl);
      return NextResponse.redirect(target, 308);
    }
    return NextResponse.json(
      {
        ok: false,
        code: 'FORBIDDEN',
        message: 'Truy cập trực tiếp qua tên miền nội bộ bị từ chối.',
      },
      { status: 403 }
    );
  }

  let response = NextResponse.next({
    request,
  });

  let hasAuthenticatedSession = false;

  // 1. Hỗ trợ phiên Local Demo khi ALLOW_LOCAL_DEMO_AUTH=true (mặc định khóa cứng trên Vercel Prod)
  if (isLocalDemoAuthEnabled()) {
    const localToken = request.cookies.get(LOCAL_DEMO_COOKIE_NAME)?.value;
    if (localToken && decodeSignedLocalSession(localToken)) {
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
    loginUrl.searchParams.set('next', `${pathname}${search}`);
    return NextResponse.redirect(loginUrl);
  }

  // Lớp 1 Defense-in-Depth cho Back-Office: không cache, không index
  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    response.headers.set('Cache-Control', 'private, no-store');
    response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  }

  return response;
}

/**
 * Chuẩn Next.js 16.5 (Hiến pháp 3.3):
 * Chỉ gác cổng đúng 7 nhóm route cần đăng nhập — 0ms overhead trên toàn bộ Storefront công khai và OG routes!
 */
export const config = {
  matcher: [
    '/onboarding/:path*',
    '/sell/:path*',
    '/bundles/new/:path*',
    '/messages/:path*',
    '/appointments/:path*',
    '/dashboard/:path*',
    '/admin/:path*',
  ],
};
