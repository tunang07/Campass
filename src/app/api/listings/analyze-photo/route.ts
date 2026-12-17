import { NextResponse, type NextRequest } from 'next/server';
import { metric } from '@/lib/telemetry';
import { isDalAuthorizationError, requireUser } from '@/lib/dal/auth';
import { consumeRateLimit } from '@/lib/rate-limit';
import { evaluateBehavioralDailyAiQuota } from '@/modules/ai';
import {
  analyzeListingPhotoForUser,
  MAX_ANALYZE_PHOTO_BYTES,
} from '@/lib/media/analyze-photo';
import { captureServerException } from '@/lib/telemetry';
import {
  isWebpSanitizerError,
  sanitizeWebpRiffBuffer,
} from '@/modules/media';

// Cho phép biên độ nhỏ cho multipart boundary headers (tối đa +32KB),
// đồng thời ảnh thực tế vẫn bị khóa cứng <= 500KB trước khi phân tích!
const MAX_MULTIPART_ENVELOPE_BYTES = MAX_ANALYZE_PHOTO_BYTES + 32 * 1024;

function hasWebpMagicHeader(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 && // 'R'
    bytes[1] === 0x49 && // 'I'
    bytes[2] === 0x46 && // 'F'
    bytes[3] === 0x46 && // 'F'
    bytes[8] === 0x57 && // 'W'
    bytes[9] === 0x45 && // 'E'
    bytes[10] === 0x42 && // 'B'
    bytes[11] === 0x50 // 'P'
  );
}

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

function isMissingNextRequestScopeError(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.message.includes('outside a request scope')
  );
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const startedAt = performance.now();
  let metricOutcome = 'error';

  try {
    // 1. Chốt chặn #5: Bắt buộc requireUser() kiểm tra tươi DB & trạng thái ban
    let user: Awaited<ReturnType<typeof requireUser>>;
    try {
      user = await requireUser();
    } catch (error) {
      if (isDalAuthorizationError(error)) {
        metricOutcome = error.status === 403 ? 'forbidden' : 'unauthorized';
        return NextResponse.json(
          {
            ok: false,
            code: error.code,
            message: error.message,
          },
          { status: error.status }
        );
      }
      if (isMissingNextRequestScopeError(error)) {
        metricOutcome = 'unauthorized';
        return NextResponse.json(
          {
            ok: false,
            code: 'UNAUTHORIZED',
            message: 'Vui lòng đăng nhập để sử dụng tính năng gợi ý từ ảnh.',
          },
          { status: 401 }
        );
      }
      throw error;
    }

    // 1.5. Hạn ngạch AI hành vi (2 lượt/ngày acc mới, 5 lượt/ngày acc uy tín / .edu.vn)
    const aiQuota = evaluateBehavioralDailyAiQuota(user);
    const quotaCheck = await consumeRateLimit({
      key: `ai:daily_behavioral:${user.id}`,
      limit: aiQuota.dailyLimit,
      windowSeconds: 86_400,
    });
    if (!quotaCheck.allowed) {
      metricOutcome = 'daily_quota_fallback';
      return NextResponse.json(
        {
          ok: true,
          mode: 'manual_fallback',
          note: `Bạn đã dùng hết ${aiQuota.dailyLimit} lượt gợi ý AI hôm nay — chuyển sang điền nhanh thủ công.`,
          suggestion: null,
        },
        { status: 200 }
      );
    }

    // 2. Giới hạn dung lượng request <= 500KB (chống DoS RAM)
    const contentType = (request.headers.get('content-type') ?? '').toLowerCase();
    const isMultipart = contentType.includes('multipart/form-data');

    let imageBytes: Uint8Array;
    let declaredMime: string | null = null;

    if (isMultipart) {
      const contentLengthHeader = request.headers.get('content-length');
      if (
        contentLengthHeader &&
        Number(contentLengthHeader) > MAX_MULTIPART_ENVELOPE_BYTES
      ) {
        metricOutcome = 'payload_too_large';
        return NextResponse.json(
          {
            ok: false,
            code: 'FILE_TOO_LARGE',
            message: 'Dung lượng ảnh vượt quá giới hạn cho phép (500KB).',
          },
          { status: 413 }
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
            message: 'Dung lượng request vượt quá giới hạn cho phép (500KB).',
          },
          { status: 413 }
        );
      }

      const reconstructed = new Request('http://localhost/upload', {
        method: 'POST',
        headers: {
          'content-type': request.headers.get('content-type') ?? '',
        },
        body: Buffer.from(bodyCheck.buffer),
      });
      const formData = await reconstructed.formData();
      const entry = formData.get('image') ?? formData.get('file');
      if (!(entry instanceof Blob)) {
        metricOutcome = 'invalid_input';
        return NextResponse.json(
          {
            ok: false,
            code: 'EMPTY_FILE',
            message: 'Thiếu trường tệp ảnh (`image`) trong yêu cầu.',
          },
          { status: 400 }
        );
      }

      if (entry.size > MAX_ANALYZE_PHOTO_BYTES) {
        metricOutcome = 'payload_too_large';
        return NextResponse.json(
          {
            ok: false,
            code: 'FILE_TOO_LARGE',
            message: 'Dung lượng ảnh vượt quá giới hạn cho phép (500KB).',
          },
          { status: 413 }
        );
      }

      imageBytes = new Uint8Array(await entry.arrayBuffer());
      declaredMime = entry.type || null;
    } else {
      const bodyCheck = await readBodyWithinLimit(
        request,
        MAX_ANALYZE_PHOTO_BYTES
      );
      if (!bodyCheck.ok) {
        metricOutcome = 'payload_too_large';
        return NextResponse.json(
          {
            ok: false,
            code: 'FILE_TOO_LARGE',
            message: 'Dung lượng request vượt quá giới hạn cho phép (500KB).',
          },
          { status: 413 }
        );
      }
      imageBytes = bodyCheck.buffer;
      declaredMime = contentType.split(';')[0]?.trim() || null;
    }

    // 2.5. Nếu tệp gửi lên là WebP, bắt buộc chạy qua sanitizeWebpRiffBuffer
    // để bóc sạch EXIF GPS / XMP và chặn WebP Decompression Bomb trước khi gửi sang Google Gemini.
    if (
      declaredMime?.toLowerCase() === 'image/webp' ||
      hasWebpMagicHeader(imageBytes)
    ) {
      try {
        const sanitizedWebp = sanitizeWebpRiffBuffer(imageBytes);
        imageBytes = sanitizedWebp.sanitized;
      } catch (webpErr) {
        if (isWebpSanitizerError(webpErr)) {
          const isTooLarge = webpErr.code === 'FILE_TOO_LARGE';
          metricOutcome = isTooLarge ? 'payload_too_large' : 'invalid_webp';
          return NextResponse.json(
            {
              ok: false,
              code: isTooLarge ? 'FILE_TOO_LARGE' : 'INVALID_WEBP',
              message: webpErr.message,
            },
            { status: isTooLarge ? 413 : 400 }
          );
        }
        throw webpErr;
      }
    }

    // 3. Magic-bytes check -> Rate-limit theo userId -> Graceful Degradation / Vision AI + Zod sanitize
    const result = await analyzeListingPhotoForUser({
      userId: user.id,
      imageBytes,
      declaredMime,
    });

    if (!result.ok) {
      metricOutcome = result.code.toLowerCase();
      return NextResponse.json(
        {
          ok: false,
          code: result.code,
          message: result.message,
          ...(result.resetAt ? { resetAt: result.resetAt } : {}),
        },
        { status: result.status }
      );
    }

    metricOutcome = result.mode;
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    if (isDalAuthorizationError(error)) {
      metricOutcome = error.status === 403 ? 'forbidden' : 'unauthorized';
      return NextResponse.json(
        {
          ok: false,
          code: error.code,
          message: error.message,
        },
        { status: error.status }
      );
    }

    metricOutcome = 'internal_error';
    captureServerException(error, {
      action: 'api.listings.analyze_photo',
      stage: 'route_handler',
    });
    return NextResponse.json(
      {
        ok: false,
        code: 'INTERNAL_ERROR',
        message:
          'Hệ thống đang tạm gián đoạn không thể xử lý yêu cầu phân tích ảnh. Vui lòng thử lại sau.',
      },
      { status: 500 }
    );
  } finally {
    metric('campass.analyze_photo.requests', 1, { outcome: metricOutcome });
    metric('campass.analyze_photo.duration_ms', performance.now() - startedAt, {
      outcome: metricOutcome,
    });
  }
}
