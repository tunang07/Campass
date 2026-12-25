import 'server-only';

import crypto from 'node:crypto';
import { scrubPiiText, scrubUnknownValue } from '@/lib/sentry';

export type LogLevel = 'info' | 'warn' | 'error';

export interface StructuredLogEntry {
  timestamp: string;
  level: LogLevel;
  service: 'campass';
  event: string;
  requestId: string;
  durationMs?: number;
  meta?: Record<string, unknown>;
}

const REQUEST_ID_SAFE_PATTERN = /^[A-Za-z0-9._-]{4,128}$/;

/**
 * Lấy hoặc sinh mới `requestId` an toàn để gắn xuyên suốt phản hồi HTTP và Structured Log.
 */
export function resolveRequestId(
  headersLike?: Pick<Headers, 'get'> | null
): string {
  const candidates = [
    headersLike?.get('x-request-id'),
    headersLike?.get('x-vercel-id'),
    headersLike?.get('cf-ray'),
  ];
  for (const raw of candidates) {
    const trimmed = raw?.trim();
    if (trimmed && REQUEST_ID_SAFE_PATTERN.test(trimmed)) {
      return trimmed;
    }
  }
  return `req_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

/**
 * Dựng bản ghi JSON Structured Log đã che tuyệt đối PII (SĐT, email, mật khẩu, token, cipher, khóa API).
 */
export function buildStructuredLogEntry(params: {
  level: LogLevel;
  event: string;
  requestId?: string;
  durationMs?: number;
  meta?: Record<string, unknown>;
}): StructuredLogEntry {
  const sanitizedMeta = params.meta
    ? (scrubUnknownValue(params.meta, 0) as Record<string, unknown>)
    : undefined;

  return {
    timestamp: new Date().toISOString(),
    level: params.level,
    service: 'campass',
    event: scrubPiiText(params.event),
    requestId: params.requestId ?? resolveRequestId(null),
    ...(typeof params.durationMs === 'number' && Number.isFinite(params.durationMs)
      ? { durationMs: Number(params.durationMs.toFixed(2)) }
      : {}),
    ...(sanitizedMeta && Object.keys(sanitizedMeta).length > 0
      ? { meta: sanitizedMeta }
      : {}),
  };
}

/**
 * Ghi log JSON chuẩn Production (ẩn mặc định khi chạy Vitest để giữ console test sạch).
 */
export function logStructured(params: {
  level: LogLevel;
  event: string;
  requestId?: string;
  durationMs?: number;
  meta?: Record<string, unknown>;
}): StructuredLogEntry {
  const entry = buildStructuredLogEntry(params);
  if (process.env.VITEST === 'true' && process.env.DEBUG_LOGS !== 'true') {
    return entry;
  }

  const line = JSON.stringify(entry);
  if (params.level === 'error') {
    console.error(line);
  } else if (params.level === 'warn') {
    console.warn(line);
  } else {
    console.info(line);
  }
  return entry;
}
