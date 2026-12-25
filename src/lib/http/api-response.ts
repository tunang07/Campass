import 'server-only';

import { NextResponse, type NextRequest } from 'next/server';
import { timingSafeEqualStrings } from '@/lib/crypto';

export const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
} as const;

export const PRIVATE_NO_STORE_HEADERS = {
  'Cache-Control': 'private, no-store, no-cache, must-revalidate',
} as const;

export function apiOk<T extends Record<string, unknown>>(
  data: T,
  status = 200,
  headers: Record<string, string> = NO_STORE_HEADERS
): NextResponse {
  return NextResponse.json({ ok: true, ...data }, { status, headers });
}

export function apiErr(params: {
  status: number;
  code: string;
  message: string;
  extra?: Record<string, unknown>;
  headers?: Record<string, string>;
}): NextResponse {
  return NextResponse.json(
    {
      ok: false,
      code: params.code,
      message: params.message,
      ...(params.extra ?? {}),
    },
    {
      status: params.status,
      headers: params.headers ?? NO_STORE_HEADERS,
    }
  );
}

/**
 * Đọc luồng HTTP Request Body có khóa trần dung lượng nghiêm ngặt (chống OOM / Chunked Body Flood).
 */
export async function readBodyWithinLimit(
  request: NextRequest,
  maxBytes: number
): Promise<{ ok: true; buffer: Uint8Array } | { ok: false }> {
  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader) {
    const declaredLength = Number(contentLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      return { ok: false };
    }
  }

  const stream = request.body;
  if (!stream) {
    const arr = new Uint8Array(await request.arrayBuffer());
    if (arr.byteLength > maxBytes) {
      return { ok: false };
    }
    return { ok: true, buffer: arr };
  }

  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { ok: false };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return { ok: true, buffer: combined };
}

/**
 * Trích xuất bí mật Cron chỉ từ Header (`Authorization: Bearer ...` hoặc `x-cron-secret`).
 * Tuyệt đối không chấp nhận bí mật qua query string URL.
 */
export function extractCronSecretFromHeaders(request: NextRequest): string {
  const authHeader = request.headers.get('authorization') ?? '';
  if (/^Bearer\s+/i.test(authHeader)) {
    return authHeader.replace(/^Bearer\s+/i, '').trim();
  }
  return (request.headers.get('x-cron-secret') ?? '').trim();
}

/**
 * So sánh chuỗi bí mật bằng SHA-256 + `crypto.timingSafeEqual` (không rò rỉ độ dài bí mật qua timing).
 */
export function verifySecretTimingSafe(
  provided: string | null | undefined,
  expected: string | null | undefined
): boolean {
  const cleanProvided = (provided ?? '').trim();
  const cleanExpected = (expected ?? '').trim();
  if (cleanProvided.length === 0 || cleanExpected.length === 0) {
    return false;
  }

  return timingSafeEqualStrings(cleanProvided, cleanExpected);
}
