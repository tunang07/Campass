import 'server-only';

import { NextResponse, type NextRequest } from 'next/server';
import { resolveClientIp, toRateLimitIpBucket } from '@/lib/client-ip';
import { NO_STORE_HEADERS, readBodyWithinLimit } from '@/lib/http/api-response';
import { logStructured, resolveRequestId } from '@/lib/logger';
import { consumeRateLimit } from '@/lib/rate-limit';
import { captureServerException, metric } from '@/lib/telemetry';
import {
  processTelegramWebhookUpdate,
  verifyTelegramWebhookSecret,
} from '@/modules/notifications';

const MAX_TELEGRAM_WEBHOOK_BYTES = 64 * 1024;
const TELEGRAM_WEBHOOK_RATE_LIMIT_PER_MIN = 180;

export async function POST(request: NextRequest): Promise<NextResponse> {
  const startedAt = performance.now();
  const requestId = resolveRequestId(request.headers);
  const headers = { ...NO_STORE_HEADERS, 'x-request-id': requestId };
  let outcome = 'error';

  // CRIT-03: Xác thực chữ ký secret header TRƯỚC khi tiêu tốn DB write cho request rác
  const secretHeader = request.headers.get('x-telegram-bot-api-secret-token');

  if (!verifyTelegramWebhookSecret(secretHeader)) {
    outcome = 'unauthorized';
    metric('campass.webhooks.telegram.requests', 1, { outcome });
    logStructured({
      level: 'warn',
      event: 'webhook.telegram.unauthorized',
      requestId,
      durationMs: performance.now() - startedAt,
    });
    return NextResponse.json(
      { ok: false, error: 'UNAUTHORIZED' },
      { status: 401, headers }
    );
  }

  const { ip } = resolveClientIp(request.headers);
  const ipBucket = toRateLimitIpBucket(ip);
  const rlKey =
    ipBucket === 'unknown'
      ? 'webhook:tg:unknown_fallback'
      : `webhook:tg:${ipBucket}`;

  const rlResult = await consumeRateLimit({
    key: rlKey,
    limit: TELEGRAM_WEBHOOK_RATE_LIMIT_PER_MIN,
    windowSeconds: 60,
  });

  if (!rlResult.allowed) {
    outcome = 'rate_limited';
    metric('campass.webhooks.telegram.requests', 1, { outcome });
    logStructured({
      level: 'warn',
      event: 'webhook.telegram.rate_limited',
      requestId,
      durationMs: performance.now() - startedAt,
    });
    return NextResponse.json(
      { ok: false, error: 'RATE_LIMITED' },
      { status: 429, headers }
    );
  }

  const bodyCheck = await readBodyWithinLimit(
    request,
    MAX_TELEGRAM_WEBHOOK_BYTES
  );
  if (!bodyCheck.ok) {
    outcome = 'payload_too_large';
    metric('campass.webhooks.telegram.requests', 1, { outcome });
    return NextResponse.json(
      { ok: false, error: 'PAYLOAD_TOO_LARGE' },
      { status: 413, headers }
    );
  }

  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder('utf-8').decode(bodyCheck.buffer));
  } catch {
    outcome = 'invalid_json';
    metric('campass.webhooks.telegram.requests', 1, { outcome });
    return NextResponse.json(
      { ok: false, error: 'INVALID_JSON' },
      { status: 400, headers }
    );
  }

  try {
    const result = await processTelegramWebhookUpdate(body);
    outcome = result.action.toLowerCase();

    metric('campass.webhooks.telegram.requests', 1, { outcome });
    return NextResponse.json(
      { ok: true, action: result.action },
      { status: 200, headers }
    );
  } catch (err) {
    outcome = 'error';
    metric('campass.webhooks.telegram.requests', 1, { outcome });
    captureServerException(err, {
      action: 'api.webhooks.telegram',
      route: '/api/webhooks/telegram',
    });
    logStructured({
      level: 'error',
      event: 'webhook.telegram.failed',
      requestId,
      durationMs: performance.now() - startedAt,
      meta: { errorName: err instanceof Error ? err.name : 'UnknownError' },
    });
    return NextResponse.json(
      { ok: false, error: 'INTERNAL_ERROR' },
      { status: 500, headers }
    );
  } finally {
    metric(
      'campass.webhooks.telegram.duration_ms',
      performance.now() - startedAt
    );
  }
}
