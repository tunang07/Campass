import 'server-only';

import { NextResponse, type NextRequest } from 'next/server';
import {
  isTrustedCamPassOrigin,
  resolveCanonicalOrigin,
} from '@/lib/domain';
import { PRIVATE_NO_STORE_HEADERS } from '@/lib/http/api-response';

function isOriginAllowedForRequest(
  candidateOrigin: string,
  request: NextRequest
): boolean {
  const trimmed = candidateOrigin.trim();
  if (trimmed.length === 0 || trimmed.toLowerCase() === 'null') {
    return false;
  }

  let parsedOrigin: string;
  try {
    parsedOrigin = new URL(trimmed).origin;
  } catch {
    return false;
  }

  const canonicalOrigin = resolveCanonicalOrigin();
  if (parsedOrigin === canonicalOrigin) {
    return true;
  }

  if (isTrustedCamPassOrigin(parsedOrigin)) {
    return true;
  }

  // Cho phép khớp chính xác với origin hiện tại của request ở môi trường non-production (dev / E2E port 3100)
  if (
    process.env.NODE_ENV !== 'production' &&
    request.nextUrl?.origin &&
    parsedOrigin === request.nextUrl.origin
  ) {
    return true;
  }

  return false;
}

function buildCsrfForbiddenResponse(message: string): NextResponse {
  return NextResponse.json(
    {
      ok: false,
      code: 'FORBIDDEN',
      message,
    },
    {
      status: 403,
      headers: PRIVATE_NO_STORE_HEADERS,
    }
  );
}

/**
 * Chốt chặn CSRF Same-Origin cho các mutating Cookie-Auth API routes (HIGH-09):
 * 1. Chặn ngay `Sec-Fetch-Site` khác `same-origin` / `none` (như `cross-site`, `same-site` khác origin).
 * 2. Đối chiếu `Origin` (hoặc `Referer` nếu thiếu `Origin`) với canonical origin / allowlist CamPass.
 * 3. Trên `production`, bắt buộc phải có `Origin`, `Referer`, hoặc `Sec-Fetch-Site: same-origin`.
 */
export function assertSameOriginApiRequest(
  request: NextRequest
): { ok: true } | { ok: false; response: NextResponse } {
  const secFetchSite = (
    request.headers.get('sec-fetch-site') ?? ''
  )
    .trim()
    .toLowerCase();

  if (
    secFetchSite.length > 0 &&
    secFetchSite !== 'same-origin' &&
    secFetchSite !== 'none'
  ) {
    return {
      ok: false,
      response: buildCsrfForbiddenResponse(
        'Yêu cầu cross-site bị từ chối bởi chính sách bảo vệ nguồn gốc (CSRF Origin Guard).'
      ),
    };
  }

  const originHeader = request.headers.get('origin');
  if (originHeader !== null) {
    if (!isOriginAllowedForRequest(originHeader, request)) {
      return {
        ok: false,
        response: buildCsrfForbiddenResponse(
          'Nguồn gốc yêu cầu (Origin) không được phép truy cập API này.'
        ),
      };
    }
    return { ok: true };
  }

  const refererHeader = request.headers.get('referer');
  if (refererHeader !== null && refererHeader.trim().length > 0) {
    if (!isOriginAllowedForRequest(refererHeader, request)) {
      return {
        ok: false,
        response: buildCsrfForbiddenResponse(
          'Nguồn gốc yêu cầu (Referer) không hợp lệ.'
        ),
      };
    }
    return { ok: true };
  }

  if (process.env.NODE_ENV === 'production' && secFetchSite !== 'same-origin') {
    return {
      ok: false,
      response: buildCsrfForbiddenResponse(
        'Thiếu thông tin xác thực nguồn gốc yêu cầu (Origin / Sec-Fetch-Site).'
      ),
    };
  }

  return { ok: true };
}
