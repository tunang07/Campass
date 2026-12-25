import 'server-only';

import { NextResponse, type NextRequest } from 'next/server';
import {
  runDatabaseMaintenanceTask,
  type MaintenanceCronTask,
} from '@/lib/dal/health';
import { getEnv } from '@/lib/env';
import {
  extractCronSecretFromHeaders,
  NO_STORE_HEADERS,
  verifySecretTimingSafe,
} from '@/lib/http/api-response';
import { logStructured, resolveRequestId } from '@/lib/logger';
import { captureServerException, metric } from '@/lib/telemetry';

function parseMaintenanceTask(
  raw: string | null | undefined
): MaintenanceCronTask | null {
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
  const startedAt = performance.now();
  const requestId = resolveRequestId(request.headers);
  const headers = { ...NO_STORE_HEADERS, 'x-request-id': requestId };
  const env = getEnv();
  const providedSecret = extractCronSecretFromHeaders(request);

  if (!verifySecretTimingSafe(providedSecret, env.CRON_SECRET)) {
    metric('campass.cron.maintenance.requests', 1, { outcome: 'unauthorized' });
    logStructured({
      level: 'warn',
      event: 'cron.maintenance.unauthorized',
      requestId,
      durationMs: performance.now() - startedAt,
    });
    return NextResponse.json(
      { ok: false, code: 'UNAUTHORIZED', error: 'UNAUTHORIZED' },
      { status: 401, headers }
    );
  }

  const task = await resolveRequestedTask(request);
  if (!task) {
    metric('campass.cron.maintenance.requests', 1, { outcome: 'invalid_task' });
    return NextResponse.json(
      {
        ok: false,
        code: 'INVALID_TASK',
        error: 'INVALID_TASK',
        allowedTasks: ['expire_appointments', 'nightly_cleanup'],
      },
      { status: 400, headers }
    );
  }

  try {
    const result = await runDatabaseMaintenanceTask(task);
    metric('campass.cron.maintenance.requests', 1, {
      task,
      outcome: 'success',
    });
    logStructured({
      level: 'info',
      event: 'cron.maintenance.completed',
      requestId,
      durationMs: result.durationMs,
      meta: { task, summary: result.summary },
    });

    return NextResponse.json(
      {
        ok: true,
        task: result.task,
        durationMs: result.durationMs,
        summary: result.summary,
      },
      { status: 200, headers }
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
    logStructured({
      level: 'error',
      event: 'cron.maintenance.failed',
      requestId,
      durationMs: performance.now() - startedAt,
      meta: {
        task,
        errorName: error instanceof Error ? error.name : 'UnknownError',
      },
    });

    return NextResponse.json(
      {
        ok: false,
        code: 'MAINTENANCE_FAILED',
        error: 'MAINTENANCE_FAILED',
        task,
      },
      { status: 500, headers }
    );
  }
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  return handleMaintenanceCronRequest(request);
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  return handleMaintenanceCronRequest(request);
}
