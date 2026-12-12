import { NextResponse, type NextRequest } from 'next/server';
import { metric } from '@vercel/functions';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import { isDalAuthorizationError, requireUser } from '@/lib/dal/auth';
import {
  analyzeListingPhotoForUser,
  MAX_ANALYZE_PHOTO_BYTES,
} from '@/lib/media/analyze-photo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Cho phép biên độ nhỏ cho multipart boundary headers (tối đa +32KB),
// đồng thời ảnh thực tế vẫn bị khóa cứng <= 500KB trước khi phân tích!
const MAX_MULTIPART_ENVELOPE_BYTES = MAX_ANALYZE_PHOTO_BYTES + 32 * 1024;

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
    // 1. Chốt chặn #5: Bắt buộc requireUser() kiểm tra tươi DB & trạng thái ban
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
          message: 'Vui lòng đăng nhập để sử dụng tính năng gợi ý từ ảnh.',
        },
        { status: 401 }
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

    await ensureDatabaseReady();

    // 3. Magic-bytes check -> Rate-limit theo userId -> Graceful Degradation / Vision AI + Zod sanitize
    const result = await analyzeListingPhotoForUser({
      userId: user.id,
      imageBytes,
      declaredMime,
      database: db,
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
  } catch {
    metricOutcome = 'error';
    return NextResponse.json(
      {
        ok: true,
        mode: 'manual_fallback',
        aiAvailable: false,
        suggestion: null,
        message:
          'Không thể phân tích ảnh lúc này — bạn vẫn có thể đăng tin thủ công bình thường.',
      },
      { status: 200 }
    );
  } finally {
    metric('campass.analyze_photo.requests', 1, { outcome: metricOutcome });
    metric('campass.analyze_photo.duration_ms', performance.now() - startedAt, {
      outcome: metricOutcome,
    });
  }
}
