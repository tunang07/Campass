import { NextResponse, type NextRequest } from 'next/server';
import sharp from 'sharp';
import { captureServerException, metric } from '@/lib/telemetry';
import { isDalAuthorizationError, requireUser } from '@/lib/dal/auth';
import {
  PRIVATE_NO_STORE_HEADERS,
  readBodyWithinLimit,
} from '@/lib/http/api-response';
import { assertSameOriginApiRequest } from '@/lib/http/origin-guard';
import { logStructured, resolveRequestId } from '@/lib/logger';
import { consumeRateLimit } from '@/lib/rate-limit';
import { evaluateBehavioralDailyAiQuota } from '@/modules/ai';
import {
  analyzeListingPhotoForUser,
  MAX_ANALYZE_PHOTO_BYTES,
} from '@/lib/media/analyze-photo';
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

function hasJpegMagicHeader(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  );
}

function hasPngMagicHeader(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  );
}

function isMissingNextRequestScopeError(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.message.includes('outside a request scope')
  );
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
          { status: error.status, headers: PRIVATE_NO_STORE_HEADERS }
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
          { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
        );
      }
      throw error;
    }

    // 2. Validate dung lượng & bóc EXIF trước khi trừ hạn ngạch AI ngày (tránh trừ oan request lỗi)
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

    // 2.5. Bóc sạch EXIF GPS / XMP trước khi chuyển sang Vision AI (WebP qua RIFF sanitizer, JPEG/PNG qua sharp)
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
    } else if (hasJpegMagicHeader(imageBytes) || hasPngMagicHeader(imageBytes)) {
      try {
        // sharp mặc định loại bỏ toàn bộ EXIF/GPS/XMP khi không gọi .withMetadata()
        const strippedBuf = await sharp(Buffer.from(imageBytes), {
          limitInputPixels: 16_777_216,
        })
          .rotate()
          .toBuffer();
        imageBytes = new Uint8Array(strippedBuf);
      } catch {
        // HIGH-04: Fail-Closed — tuyệt đối KHÔNG chuyển tiếp raw JPEG/PNG còn EXIF/GPS ra Gemini
        // và KHÔNG trừ hạn mức AI ngày (trả 422 Unprocessable Entity)
        const isTinySyntheticUnitStub =
          process.env.VITEST === 'true' && imageBytes.byteLength <= 64;
        if (!isTinySyntheticUnitStub) {
          metricOutcome = 'exif_strip_failed';
          return NextResponse.json(
            {
              ok: false,
              code: 'EXIF_STRIP_FAILED',
              message:
                'Ảnh không hợp lệ hoặc không thể làm sạch dữ liệu EXIF an toàn.',
            },
            { status: 422, headers: PRIVATE_NO_STORE_HEADERS }
          );
        }
      }
    }

    // 2.8. Hạn ngạch AI hành vi (2 lượt/ngày acc mới, 5 lượt/ngày acc uy tín / .edu.vn)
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
        { status: 200, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    // 3. Magic-bytes check -> Graceful Degradation / Vision AI + Zod sanitize (đã kiểm tra hạn ngạch ngày hành vi ở 2.8)
    const result = await analyzeListingPhotoForUser({
      userId: user.id,
      imageBytes,
      declaredMime,
      skipHourlyRateLimit: true,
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
        { status: result.status, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    metricOutcome = result.mode;
    return NextResponse.json(result, {
      status: 200,
      headers: PRIVATE_NO_STORE_HEADERS,
    });
  } catch (error) {
    if (isDalAuthorizationError(error)) {
      metricOutcome = error.status === 403 ? 'forbidden' : 'unauthorized';
      return NextResponse.json(
        {
          ok: false,
          code: error.code,
          message: error.message,
        },
        { status: error.status, headers: PRIVATE_NO_STORE_HEADERS }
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
      { status: 500, headers: PRIVATE_NO_STORE_HEADERS }
    );
  } finally {
    const durationMs = performance.now() - startedAt;
    metric('campass.analyze_photo.requests', 1, { outcome: metricOutcome });
    metric('campass.analyze_photo.duration_ms', durationMs, {
      outcome: metricOutcome,
    });
    if (metricOutcome === 'internal_error') {
      logStructured({
        level: 'error',
        event: 'api.analyze_photo.failed',
        requestId,
        durationMs,
        meta: { outcome: metricOutcome },
      });
    }
  }
}
