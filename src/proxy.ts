import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import {
  decodeSignedLocalSession,
  LOCAL_DEMO_COOKIE_NAME,
} from '@/lib/auth/local-session';
import {
  decodeSignedNativeSession,
  NATIVE_SESSION_COOKIE_NAME,
} from '@/lib/auth/native-session';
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

function hasSupabaseAuthCookie(request: NextRequest): boolean {
  return request.cookies.getAll().some((cookie) => cookie.name.startsWith('sb-'));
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

  const isProtected = isProtectedPathname(pathname);
  const hasSbCookie = hasSupabaseAuthCookie(request);

  // Khách vãng lai trên Storefront công khai (không có cookie `sb-*`):
  // trả về ngay trong 0ms — 0 khởi tạo Supabase client, 0 gọi mạng ngoài.
  if (!isProtected && !hasSbCookie) {
    return NextResponse.next();
  }

  let response = NextResponse.next({
    request,
  });

  let hasAuthenticatedSession = false;

  // 1. Ưu tiên cao nhất: Phiên Self-Hosted PostgreSQL 16 (`campass_session`, HMAC cục bộ < 0.05ms, 0 RTT mạng)
  const nativeToken = request.cookies.get(NATIVE_SESSION_COOKIE_NAME)?.value;
  if (nativeToken && decodeSignedNativeSession(nativeToken)) {
    hasAuthenticatedSession = true;
  }

  // 2. Hỗ trợ phiên Local Demo khi ALLOW_LOCAL_DEMO_AUTH=true (mặc định khóa cứng trên Production)
  if (!hasAuthenticatedSession && isProtected && isLocalDemoAuthEnabled()) {
    const localToken = request.cookies.get(LOCAL_DEMO_COOKIE_NAME)?.value;
    if (localToken && decodeSignedLocalSession(localToken)) {
      hasAuthenticatedSession = true;
    }
  }

  // 2. Đồng bộ / làm tươi nhẹ cookie phiên @supabase/ssr chỉ khi có sẵn cookie `sb-*`
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';

  if (
    !hasAuthenticatedSession &&
    hasSbCookie &&
    supabaseUrl &&
    supabaseAnonKey &&
    !supabaseUrl.includes('campass-demo.supabase.co')
  ) {
    try {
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
    } catch {
      // Không làm sập trang Storefront công khai khi GoTrue chập chờn; route bảo vệ sẽ rơi về redirect /login
    }
  }

  if (isProtected && !hasAuthenticatedSession) {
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
 * Chuẩn Next.js 16.5:
 * - Bỏ qua hoàn toàn `/api/**`, `/_next/**`, OG image routes, favicon & mọi tệp tĩnh có phần mở rộng.
 * - Với khách vãng lai trên Storefront không có cookie `sb-*`: return `NextResponse.next()` trong 0ms.
 * - Với người dùng đã đăng nhập (có cookie `sb-*`): làm tươi cookie phiên SSR 1 lần tại biên proxy.
 * - Với 7 nhánh bảo vệ tài khoản/quản trị: ép đăng nhập & redirect `/login?next=...`.
 */
export const config = {
  matcher: [
    '/((?!api/|_next/static|_next/image|favicon\\.ico|robots\\.txt|sitemap\\.xml|.*opengraph-image|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|map|woff|woff2|ttf|otf|txt|xml|json|webmanifest)$).*)',
  ],
};
