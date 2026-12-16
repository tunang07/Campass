import 'server-only';

import crypto from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import {
  runDatabaseMaintenanceTask,
  type MaintenanceCronTask,
} from '@/lib/dal/health';
import { getEnv } from '@/lib/env';
import { captureServerException, metric } from '@/lib/telemetry';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
} as const;

function extractCronSecretFromHeaders(request: NextRequest): string {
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

  const providedDigest = crypto
    .createHash('sha256')
    .update(provided, 'utf8')
    .digest();
  const expectedDigest = crypto
    .createHash('sha256')
    .update(trimmedExpected, 'utf8')
    .digest();
  const sameByteLength =
    Buffer.byteLength(provided, 'utf8') ===
    Buffer.byteLength(trimmedExpected, 'utf8');

  return (
    crypto.timingSafeEqual(providedDigest, expectedDigest) && sameByteLength
  );
}

function parseMaintenanceTask(raw: string | null | undefined): MaintenanceCronTask | null {
  const normalized = (raw ?? '').trim().toLowerCase().replace(/-/g, '_');
  if (normalized === 'expire_appointments') {
    return 'expire_appointments';
  }
  if (normalized === 'nightly_cleanup') {
    return 'nightly_cleanup';
  }
  return null;
}

async function resolveRequestedTask(
  request: NextRequest
): Promise<MaintenanceCronTask | null> {
  const fromQuery = parseMaintenanceTask(
    request.nextUrl.searchParams.get('task')
  );
  if (fromQuery) {
    return fromQuery;
  }

  if (request.method === 'POST') {
    const contentType = request.headers.get('content-type') ?? '';
    if (contentType.toLowerCase().includes('application/json')) {
      try {
        const body: unknown = await request.json();
        if (
          body &&
          typeof body === 'object' &&
          'task' in body &&
          typeof (body as { task: unknown }).task === 'string'
        ) {
          return parseMaintenanceTask((body as { task: string }).task);
        }
      } catch {
        return null;
      }
    }
  }

  return null;
}

async function handleMaintenanceCronRequest(
  request: NextRequest
): Promise<NextResponse> {
  const env = getEnv();
  // Tuyệt đối CHỈ đọc CRON_SECRET từ header (Authorization Bearer / x-cron-secret),
  // KHÔNG bao giờ chấp nhận secret qua query string URL.
  const providedSecret = extractCronSecretFromHeaders(request);

  if (!verifyCronSecretTimingSafe(providedSecret, env.CRON_SECRET)) {
    metric('campass.cron.maintenance.requests', 1, { outcome: 'unauthorized' });
    return NextResponse.json(
      { ok: false, error: 'UNAUTHORIZED' },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const task = await resolveRequestedTask(request);
  if (!task) {
    metric('campass.cron.maintenance.requests', 1, { outcome: 'invalid_task' });
    return NextResponse.json(
      {
        ok: false,
        error: 'INVALID_TASK',
        allowedTasks: ['expire_appointments', 'nightly_cleanup'],
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const result = await runDatabaseMaintenanceTask(task);
    metric('campass.cron.maintenance.requests', 1, {
      task,
      outcome: 'success',
    });

    return NextResponse.json(
      {
        ok: true,
        task: result.task,
        durationMs: result.durationMs,
        summary: result.summary,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    metric('campass.cron.maintenance.requests', 1, {
      task,
      outcome: 'error',
    });
    captureServerException(error, {
      route: '/api/internal/cron/maintenance',
      stage: task,
    });

    return NextResponse.json(
      { ok: false, error: 'MAINTENANCE_FAILED', task },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  return handleMaintenanceCronRequest(request);
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  return handleMaintenanceCronRequest(request);
}
