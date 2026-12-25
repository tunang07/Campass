import { NextResponse, type NextRequest } from 'next/server';
import { metric, captureServerException } from '@/lib/telemetry';
import { extractClientIp, toRateLimitIpBucket } from '@/lib/client-ip';
import { isDalAuthorizationError, requireUser } from '@/lib/dal/auth';
import { getEnv } from '@/lib/env';
import {
  PRIVATE_NO_STORE_HEADERS,
  readBodyWithinLimit,
} from '@/lib/http/api-response';
import { assertSameOriginApiRequest } from '@/lib/http/origin-guard';
import { logStructured, resolveRequestId } from '@/lib/logger';
import { consumeRateLimit } from '@/lib/rate-limit';
import {
  issueMediaUploadPassToken,
  MEDIA_UPLOAD_PASS_COOKIE_NAME,
  MEDIA_UPLOAD_PASS_TTL_SECONDS,
  verifyCloudflareTurnstileToken,
  verifyMediaUploadPassToken,
} from '@/lib/turnstile';
import {
  isWebpSanitizerError,
  MAX_WEBP_UPLOAD_BYTES,
  stageUploadedWebpMediaForUser,
} from '@/modules/media';

// Biên độ tối đa 32KB cho multipart/form-data boundaries & headers;
// bản thân tệp WebP vẫn bị khóa cứng <= 512KB (524_288 byte).
const MAX_MULTIPART_ENVELOPE_BYTES = MAX_WEBP_UPLOAD_BYTES + 32 * 1024;

function extractCookieValue(
  request: NextRequest,
  cookieName: string
): string | undefined {
  const fromNextCookies = request.cookies?.get(cookieName)?.value;
  if (fromNextCookies) {
    return fromNextCookies;
  }
  const rawHeader = request.headers.get('cookie');
  if (!rawHeader) {
    return undefined;
  }
  for (const part of rawHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === cookieName) {
      try {
        return decodeURIComponent(part.slice(eqIdx + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const startedAt = performance.now();
  const requestId = resolveRequestId(request.headers);
  let metricOutcome = 'error';

  try {
    // 0. Chốt chặn CSRF Same-Origin (HIGH-09)
    const originGuard = assertSameOriginApiRequest(request);
    if (!originGuard.ok) {
      metricOutcome = 'csrf_rejected';
      return originGuard.response;
    }

    // 1. Xác thực người dùng thật (tươi từ DB: is_banned = false AND deleted_at IS NULL)
    let user: Awaited<ReturnType<typeof requireUser>>;
    try {
      user = await requireUser();
    } catch (error) {
      metricOutcome = 'unauthorized';
      if (isDalAuthorizationError(error)) {
        return NextResponse.json(
          {
            ok: false,
            code: error.code,
            message: error.message,
          },
          { status: error.status, headers: PRIVATE_NO_STORE_HEADERS }
        );
      }
      return NextResponse.json(
        {
          ok: false,
          code: 'UNAUTHORIZED',
          message: 'Bạn cần đăng nhập để tải ảnh lên.',
        },
        { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    // 2. Kiểm tra Content-Type multipart/form-data & giới hạn dung lượng chống DoS RAM
    const contentType = (request.headers.get('content-type') ?? '').toLowerCase();
    if (!contentType.includes('multipart/form-data')) {
      metricOutcome = 'invalid_content_type';
      return NextResponse.json(
        {
          ok: false,
          code: 'INVALID_CONTENT_TYPE',
          message: 'Yêu cầu tải ảnh bắt buộc dùng multipart/form-data.',
        },
        { status: 400 }
      );
    }

    const bodyCheck = await readBodyWithinLimit(
      request,
      MAX_MULTIPART_ENVELOPE_BYTES
    );
    if (!bodyCheck.ok) {
      metricOutcome = 'payload_too_large';
      return NextResponse.json(
        {
          ok: false,
          code: 'FILE_TOO_LARGE',
          message: 'Dung lượng ảnh vượt quá giới hạn tối đa 512KB.',
        },
        { status: 413 }
      );
    }

    const reconstructed = new Request('http://localhost/api/media/upload', {
      method: 'POST',
      headers: {
        'content-type': request.headers.get('content-type') ?? '',
      },
      body: Buffer.from(bodyCheck.buffer),
    });

    let formData: FormData;
    try {
      formData = await reconstructed.formData();
    } catch {
      metricOutcome = 'invalid_multipart';
      return NextResponse.json(
        {
          ok: false,
          code: 'INVALID_WEBP',
          message: 'Dữ liệu multipart/form-data không hợp lệ.',
        },
        { status: 400 }
      );
    }

    const rawTurnstile = formData.get('turnstileToken');
    const turnstileToken =
      typeof rawTurnstile === 'string' && rawTurnstile.trim().length > 0
        ? rawTurnstile.trim()
        : undefined;

    // 3. Validate file presence, size, MIME & WebP header BEFORE consuming user/IP rate limits
    const entry = formData.get('file') ?? formData.get('image');
    if (!(entry instanceof Blob) || entry.size === 0) {
      metricOutcome = 'empty_file';
      return NextResponse.json(
        {
          ok: false,
          code: 'INVALID_WEBP',
          message: 'Thiếu tệp ảnh WebP (`file`) trong yêu cầu tải lên.',
        },
        { status: 400 }
      );
    }

    if (entry.size > MAX_WEBP_UPLOAD_BYTES) {
      metricOutcome = 'payload_too_large';
      return NextResponse.json(
        {
          ok: false,
          code: 'FILE_TOO_LARGE',
          message: 'Dung lượng ảnh vượt quá giới hạn tối đa 512KB.',
        },
        { status: 413 }
      );
    }

    const declaredMime = entry.type.split(';')[0]?.trim().toLowerCase() ?? '';
    if (declaredMime.length > 0 && declaredMime !== 'image/webp') {
      metricOutcome = 'invalid_mime';
      return NextResponse.json(
        {
          ok: false,
          code: 'INVALID_WEBP',
          message: 'Chỉ chấp nhận tệp ảnh định dạng image/webp.',
        },
        { status: 400 }
      );
    }

    const rawBytes = new Uint8Array(await entry.arrayBuffer());
    const hasWebpMagic =
      rawBytes.byteLength >= 12 &&
      rawBytes[0] === 0x52 &&
      rawBytes[1] === 0x49 &&
      rawBytes[2] === 0x46 &&
      rawBytes[3] === 0x46 &&
      rawBytes[8] === 0x57 &&
      rawBytes[9] === 0x45 &&
      rawBytes[10] === 0x42 &&
      rawBytes[11] === 0x50;
    if (!hasWebpMagic) {
      metricOutcome = 'invalid_webp';
      return NextResponse.json(
        {
          ok: false,
          code: 'INVALID_WEBP',
          message: 'Tệp tải lên không đúng định dạng ảnh WebP hợp lệ.',
        },
        { status: 400 }
      );
    }

    const clientIp = extractClientIp(request.headers);

    // 4. Rate limit theo userId (15/giờ) và verified IP (120/giờ)
    const userRl = await consumeRateLimit({
      key: `media_upload:${user.id}`,
      limit: 15,
      windowSeconds: 3600,
    });
    if (!userRl.allowed) {
      metricOutcome = 'rate_limited_user';
      return NextResponse.json(
        {
          ok: false,
          code: 'RATE_LIMITED',
          message:
            'Bạn đã tải lên quá nhiều ảnh trong 1 giờ qua. Vui lòng thử lại sau ít phút.',
          resetAt: userRl.resetAt.toISOString(),
        },
        { status: 429 }
      );
    }

    const ipBucket = toRateLimitIpBucket(clientIp);
    const ipRateLimitKey =
      ipBucket === 'unknown'
        ? 'upload:ip:unknown_fallback'
        : `media_upload_ip:${ipBucket}`;
    const ipRl = await consumeRateLimit({
      key: ipRateLimitKey,
      limit: 120,
      windowSeconds: 3600,
    });
    if (!ipRl.allowed) {
      metricOutcome = 'rate_limited_ip';
      return NextResponse.json(
        {
          ok: false,
          code: 'RATE_LIMITED',
          message:
            'Mạng khu vực hiện có lưu lượng tải ảnh bất thường. Vui lòng thử lại sau ít phút.',
          resetAt: ipRl.resetAt.toISOString(),
        },
        { status: 429 }
      );
    }

    // 5. Signed Media Upload Pass (10 phút, ràng buộc chặt vào user.id) hoặc Cloudflare Turnstile
    const rawUploadPass = extractCookieValue(
      request,
      MEDIA_UPLOAD_PASS_COOKIE_NAME
    );
    const hasValidUploadPass = verifyMediaUploadPassToken(
      rawUploadPass,
      user.id
    );
    let shouldIssueNewUploadPass = false;

    if (!hasValidUploadPass) {
      const turnstile = await verifyCloudflareTurnstileToken({
        token: turnstileToken,
        remoteIp: clientIp,
      });
      if (!turnstile.success) {
        metricOutcome = 'turnstile_failed';
        return NextResponse.json(
          {
            ok: false,
            code: 'FORBIDDEN',
            message:
              'Xác thực chống bot Cloudflare Turnstile không hợp lệ hoặc đã hết hạn. Vui lòng thử lại.',
          },
          { status: 403 }
        );
      }
      shouldIssueNewUploadPass = true;
    }

    // 6. Sanitize WebP RIFF ở Server + đẩy lên storage + ghi bản ghi `STAGED` vào `media_assets`
    const staged = await stageUploadedWebpMediaForUser({
      ownerId: user.id,
      rawBytes,
    });

    metricOutcome = 'success';
    const response = NextResponse.json(
      {
        assetId: staged.assetId,
        url: staged.url,
        storageKey: staged.storageKey,
        byteSize: staged.byteSize,
        width: staged.width,
        height: staged.height,
        turnstileConsumed: shouldIssueNewUploadPass,
      },
      { status: 201, headers: PRIVATE_NO_STORE_HEADERS }
    );

    if (shouldIssueNewUploadPass) {
      const signedPass = issueMediaUploadPassToken(user.id);
      response.cookies.set({
        name: MEDIA_UPLOAD_PASS_COOKIE_NAME,
        value: signedPass,
        httpOnly: true,
        sameSite: 'lax',
        secure: getEnv().NODE_ENV === 'production',
        path: '/api/media/upload',
        maxAge: MEDIA_UPLOAD_PASS_TTL_SECONDS,
      });
    }

    return response;
  } catch (error) {
    if (isWebpSanitizerError(error)) {
      metricOutcome = error.code.toLowerCase();
      return NextResponse.json(
        {
          ok: false,
          code: error.code,
          message: error.message,
        },
        { status: error.code === 'FILE_TOO_LARGE' ? 413 : 400, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    metricOutcome = 'error';
    captureServerException(error, {
      action: 'api.media.upload',
      stage: 'route_handler',
    });
    return NextResponse.json(
      {
        ok: false,
        code: 'INTERNAL_ERROR',
        message: 'Không thể xử lý tải ảnh lên lúc này. Vui lòng thử lại.',
      },
      { status: 500, headers: PRIVATE_NO_STORE_HEADERS }
    );
  } finally {
    const durationMs = performance.now() - startedAt;
    metric('campass.media_upload.requests', 1, { outcome: metricOutcome });
    metric('campass.media_upload.duration_ms', durationMs, {
      outcome: metricOutcome,
    });
    if (metricOutcome !== 'success') {
      logStructured({
        level: metricOutcome === 'error' ? 'error' : 'warn',
        event: 'api.media_upload.completed',
        requestId,
        durationMs,
        meta: { outcome: metricOutcome },
      });
    }
  }
}
