import 'server-only';

import crypto from 'node:crypto';
import { metric } from '@vercel/functions';
import { NextResponse, type NextRequest } from 'next/server';
import { db } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { getEnv } from '@/lib/env';
import { enqueuePendingAndStaleMediaPurgeToOutbox } from '@/modules/media';
import { dispatchPendingOutboxBatch } from '@/modules/outbox';

const CRON_BATCH_LIMIT = 50;

function extractCronSecret(request: NextRequest): string {
  const authHeader = request.headers.get('authorization') ?? '';
  if (/^Bearer\s+/i.test(authHeader)) {
    return authHeader.replace(/^Bearer\s+/i, '').trim();
  }
  return (request.headers.get('x-cron-secret') ?? '').trim();
}

function verifyCronSecretTimingSafe(
  provided: string,
  expected: string
): boolean {
  const trimmedExpected = expected.trim();
  if (trimmedExpected.length === 0 || provided.length === 0) {
    return false;
  }

  const providedBuf = Buffer.from(provided, 'utf8');
  const expectedBuf = Buffer.from(trimmedExpected, 'utf8');
  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

async function handleOutboxCronRequest(
  request: NextRequest
): Promise<NextResponse> {
  const env = getEnv();
  const providedSecret = extractCronSecret(request);

  if (!verifyCronSecretTimingSafe(providedSecret, env.CRON_SECRET)) {
    metric('campass.cron.outbox.requests', 1, { outcome: 'unauthorized' });
    return NextResponse.json(
      { ok: false, error: 'UNAUTHORIZED' },
      {
        status: 401,
        headers: {
          'Cache-Control': 'no-store, max-age=0',
        },
      }
    );
  }

  await ensureDatabaseReady();

  const sweepResult = await enqueuePendingAndStaleMediaPurgeToOutbox({
    database: db,
    limit: CRON_BATCH_LIMIT,
  });

  const stats = await dispatchPendingOutboxBatch(db, {
    limit: CRON_BATCH_LIMIT,
  });

  metric('campass.cron.outbox.requests', 1, { outcome: 'success' });

  return NextResponse.json(
    {
      ok: true,
      sweptMedia: sweepResult.enqueuedCount,
      stats,
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'no-store, max-age=0',
      },
    }
  );
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  return handleOutboxCronRequest(request);
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  return handleOutboxCronRequest(request);
}
