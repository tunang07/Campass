import { NextResponse, type NextRequest } from 'next/server';
import { metric } from '@vercel/functions';
import { db } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { extractClientIp } from '@/lib/client-ip';
import { isDalAuthorizationError, requireUser } from '@/lib/dal/auth';
import { consumeRateLimit } from '@/lib/rate-limit';
import { verifyCloudflareTurnstileToken } from '@/lib/turnstile';
import {
  isWebpSanitizerError,
  MAX_WEBP_UPLOAD_BYTES,
  stageUploadedWebpMediaForUser,
} from '@/modules/media';

// Biên độ tối đa 32KB cho multipart/form-data boundaries & headers;
// bản thân tệp WebP vẫn bị khóa cứng <= 512KB (524_288 byte).
const MAX_MULTIPART_ENVELOPE_BYTES = MAX_WEBP_UPLOAD_BYTES + 32 * 1024;

async function readBodyWithinLimit(
  request: NextRequest,
  maxBytes: number
): Promise<{ ok: true; buffer: Uint8Array } | { ok: false }> {
  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader) {
    const parsedLength = Number(contentLengthHeader);
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      return { ok: false };
    }
  }

  if (!request.body) {
    const arr = new Uint8Array(await request.arrayBuffer());
    if (arr.byteLength > maxBytes) {
      return { ok: false };
    }
    return { ok: true, buffer: arr };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return { ok: false };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, buffer: combined };
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const startedAt = performance.now();
  let metricOutcome = 'error';

  try {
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
          { status: error.status }
        );
      }
      return NextResponse.json(
        {
          ok: false,
          code: 'UNAUTHORIZED',
          message: 'Bạn cần đăng nhập để tải ảnh lên.',
        },
        { status: 401 }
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

    const clientIp = extractClientIp(request.headers);

    // 3. Cloudflare Turnstile Bot Check (No-op cục bộ khi TURNSTILE_SECRET_KEY rỗng)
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
            'Xác thực chống bot Cloudflare Turnstile không hợp lệ. Vui lòng tải lại trang.',
        },
        { status: 403 }
      );
    }

    await ensureDatabaseReady();

    // 4. Rate limit theo userId và verified IP (dùng helper chuẩn, không bypass)
    const userRl = await consumeRateLimit({
      key: `media_upload:${user.id}`,
      limit: 15,
      windowSeconds: 3600,
      database: db,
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

    if (clientIp !== 'unknown') {
      const ipRl = await consumeRateLimit({
        key: `media_upload_ip:${clientIp}`,
        limit: 120,
        windowSeconds: 3600,
        database: db,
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
    }

    // 5. Trích xuất tệp WebP từ FormData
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

    // 6. Sanitize WebP RIFF ở Server + đẩy lên storage + ghi bản ghi `STAGED` vào `media_assets`
    const staged = await stageUploadedWebpMediaForUser({
      ownerId: user.id,
      rawBytes,
      database: db,
    });

    metricOutcome = 'success';
    return NextResponse.json(
      {
        assetId: staged.assetId,
        url: staged.url,
        storageKey: staged.storageKey,
        byteSize: staged.byteSize,
        width: staged.width,
        height: staged.height,
      },
      { status: 201 }
    );
  } catch (error) {
    if (isWebpSanitizerError(error)) {
      metricOutcome = error.code.toLowerCase();
      return NextResponse.json(
        {
          ok: false,
          code: error.code,
          message: error.message,
        },
        { status: error.code === 'FILE_TOO_LARGE' ? 413 : 400 }
      );
    }

    metricOutcome = 'error';
    return NextResponse.json(
      {
        ok: false,
        code: 'INTERNAL_ERROR',
        message: 'Không thể xử lý tải ảnh lên lúc này. Vui lòng thử lại.',
      },
      { status: 500 }
    );
  } finally {
    metric('campass.media_upload.requests', 1, { outcome: metricOutcome });
    metric('campass.media_upload.duration_ms', performance.now() - startedAt, {
      outcome: metricOutcome,
    });
  }
}
