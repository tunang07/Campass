import 'server-only';

import { NextResponse, type NextRequest } from 'next/server';
import { getEnv } from '@/lib/env';
import {
  extractCronSecretFromHeaders,
  NO_STORE_HEADERS,
  verifySecretTimingSafe,
} from '@/lib/http/api-response';
import { logStructured, resolveRequestId } from '@/lib/logger';
import { captureServerException, metric } from '@/lib/telemetry';
import { enqueuePendingAndStaleMediaPurgeToOutbox } from '@/modules/media';
import { dispatchPendingOutboxBatch } from '@/modules/outbox';

const CRON_BATCH_LIMIT = 50;

async function handleOutboxCronRequest(
  request: NextRequest
): Promise<NextResponse> {
  const startedAt = performance.now();
  const requestId = resolveRequestId(request.headers);
  const headers = { ...NO_STORE_HEADERS, 'x-request-id': requestId };
  const env = getEnv();
  const providedSecret = extractCronSecretFromHeaders(request);

  if (!verifySecretTimingSafe(providedSecret, env.CRON_SECRET)) {
    metric('campass.cron.outbox.requests', 1, { outcome: 'unauthorized' });
    logStructured({
      level: 'warn',
      event: 'cron.outbox.unauthorized',
      requestId,
      durationMs: performance.now() - startedAt,
    });
    return NextResponse.json(
      { ok: false, code: 'UNAUTHORIZED', error: 'UNAUTHORIZED' },
      { status: 401, headers }
    );
  }

  try {
    const sweepResult = await enqueuePendingAndStaleMediaPurgeToOutbox({
      limit: CRON_BATCH_LIMIT,
    });

    const stats = await dispatchPendingOutboxBatch(undefined, {
      limit: CRON_BATCH_LIMIT,
    });

    metric('campass.cron.outbox.requests', 1, { outcome: 'success' });
    logStructured({
      level: 'info',
      event: 'cron.outbox.completed',
      requestId,
      durationMs: performance.now() - startedAt,
      meta: { sweptMedia: sweepResult.enqueuedCount, stats },
    });

    return NextResponse.json(
      {
        ok: true,
        sweptMedia: sweepResult.enqueuedCount,
        stats,
      },
      { status: 200, headers }
    );
  } catch (error) {
    metric('campass.cron.outbox.requests', 1, { outcome: 'error' });
    captureServerException(error, {
      route: '/api/internal/cron/outbox',
      stage: 'dispatch',
    });
    logStructured({
      level: 'error',
      event: 'cron.outbox.failed',
      requestId,
      durationMs: performance.now() - startedAt,
      meta: { errorName: error instanceof Error ? error.name : 'UnknownError' },
    });

    return NextResponse.json(
      {
        ok: false,
        code: 'OUTBOX_DISPATCH_FAILED',
        error: 'OUTBOX_DISPATCH_FAILED',
      },
      { status: 500, headers }
    );
  }
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  return handleOutboxCronRequest(request);
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  return handleOutboxCronRequest(request);
}
