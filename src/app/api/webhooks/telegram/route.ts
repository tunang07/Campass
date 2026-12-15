import 'server-only';

import { metric } from '@vercel/functions';
import { NextResponse, type NextRequest } from 'next/server';
import { db } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import {
  processTelegramWebhookUpdate,
  verifyTelegramWebhookSecret,
} from '@/modules/notifications';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
} as const;

export async function POST(request: NextRequest): Promise<NextResponse> {
  const startedAt = performance.now();
  const secretHeader = request.headers.get('x-telegram-bot-api-secret-token');

  if (!verifyTelegramWebhookSecret(secretHeader)) {
    metric('campass.webhooks.telegram.requests', 1, {
      outcome: 'unauthorized',
    });
    return NextResponse.json(
      { ok: false, error: 'UNAUTHORIZED' },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    metric('campass.webhooks.telegram.requests', 1, {
      outcome: 'invalid_json',
    });
    return NextResponse.json(
      { ok: false, error: 'INVALID_JSON' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    await ensureDatabaseReady();
    const result = await processTelegramWebhookUpdate(body, {
      database: db,
    });

    metric('campass.webhooks.telegram.requests', 1, {
      outcome: result.action.toLowerCase(),
    });
    return NextResponse.json(
      { ok: true, action: result.action },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch {
    metric('campass.webhooks.telegram.requests', 1, {
      outcome: 'error',
    });
    return NextResponse.json(
      { ok: false, error: 'INTERNAL_ERROR' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  } finally {
    metric(
      'campass.webhooks.telegram.duration_ms',
      performance.now() - startedAt
    );
  }
}
