import { NextResponse, type NextRequest } from 'next/server';
import { resolveClientIp } from '@/lib/client-ip';
import { timingSafeEqualStrings } from '@/lib/crypto';
import {
  getOutboxDeadLetterCount,
  probeDatabaseHealth,
} from '@/lib/dal/health';
import { CAMPASS_VERSION, DOMAIN_TOPOLOGY } from '@/lib/domain';
import { getEnv } from '@/lib/env';
import { logStructured, resolveRequestId } from '@/lib/logger';
import { getTelemetryMetricsSnapshot } from '@/lib/telemetry';

let lastPublicDeepProbeAtMs = 0;

function isValidHealthcheckSecretHeader(
  providedSecret: string | null,
  configuredSecret: string
): boolean {
  const expected = configuredSecret.trim();
  const provided = (providedSecret ?? '').trim();
  if (provided.length === 0 || expected.length === 0) {
    return false;
  }
  return timingSafeEqualStrings(provided, expected);
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const startedAt = performance.now();
  const requestId = resolveRequestId(request.headers);
  const env = getEnv();
  const wantsDeepProbe = request.nextUrl.searchParams.get('deep') === '1';

  // Tuyệt đối KHÔNG nhận bí mật qua query string ?token=... (tránh lộ trong access log / proxy)
  const hasValidHealthSecret = isValidHealthcheckSecretHeader(
    request.headers.get('x-health-secret'),
    env.HEALTHCHECK_SECRET
  );

  let databaseProbe: {
    probed: boolean;
    alive: boolean;
    latencyMs?: number;
  } = {
    probed: false,
    alive: true,
  };
  let outboxDeadLetterCount: number | undefined;

  if (wantsDeepProbe) {
    // MED-05: Trên Production, bắt buộc x-health-secret khớp HEALTHCHECK_SECRET mới chạy ?deep=1 DB probe
    const isProduction = env.NODE_ENV === 'production';
    const nowMs = Date.now();
    const cooldownElapsed = nowMs - lastPublicDeepProbeAtMs >= 30_000;
    const canExecuteDeepProbe =
      hasValidHealthSecret || (!isProduction && cooldownElapsed);

    if (canExecuteDeepProbe) {
      const dbStart = performance.now();
      try {
        await probeDatabaseHealth();
        if (hasValidHealthSecret) {
          outboxDeadLetterCount = await getOutboxDeadLetterCount();
        } else {
          lastPublicDeepProbeAtMs = Date.now();
        }
        databaseProbe = {
          probed: true,
          alive: true,
          latencyMs: Number((performance.now() - dbStart).toFixed(2)),
        };
      } catch {
        databaseProbe = {
          probed: true,
          alive: false,
          latencyMs: Number((performance.now() - dbStart).toFixed(2)),
        };
        logStructured({
          level: 'error',
          event: 'health.database_probe_failed',
          requestId,
          durationMs: performance.now() - startedAt,
          meta: { deep: wantsDeepProbe, authenticated: hasValidHealthSecret },
        });
      }
    }
  }

  const timestamp = new Date().toISOString();
  const httpStatus = databaseProbe.alive ? 200 : 503;
  const responseHeaders = {
    'Cache-Control': 'no-store, max-age=0',
    'x-request-id': requestId,
  };

  if (!hasValidHealthSecret) {
    return NextResponse.json(
      {
        ok: databaseProbe.alive,
        status: databaseProbe.alive ? 'ok' : 'degraded',
        timestamp,
      },
      {
        status: httpStatus,
        headers: responseHeaders,
      }
    );
  }

  const ipResolution = resolveClientIp(request.headers);

  return NextResponse.json(
    {
      ok: databaseProbe.alive,
      status: databaseProbe.alive ? 'ok' : 'degraded',
      service: 'campass-hanoi',
      version: CAMPASS_VERSION,
      edition: 'managed-cloud',
      domain: {
        appUrl: env.NEXT_PUBLIC_APP_URL,
        productionHost: DOMAIN_TOPOLOGY.productionHost,
        stagingHost: DOMAIN_TOPOLOGY.stagingHost,
        supportEmail: env.NEXT_PUBLIC_SUPPORT_EMAIL,
      },
      edge: {
        cloudflareProxied: ipResolution.isCloudflareProxied,
        vercelEdgeVerified: ipResolution.isVercelEdgeVerified,
        clientIpSource: ipResolution.source,
      },
      database: databaseProbe,
      ...(outboxDeadLetterCount !== undefined ? { outboxDeadLetterCount } : {}),
      emailMode: env.EMAIL_MODE,
      emailSender: env.BREVO_SENDER_EMAIL,
      mediaStorageProvider: env.MEDIA_STORAGE_PROVIDER,
      featureFlags: {
        wishlistEmailsEnabled: env.ENABLE_WISHLIST_EMAILS,
        eduOtpUiEnabled: env.ENABLE_EDU_OTP_UI,
      },
      sentryConfigured: Boolean(env.SENTRY_DSN || env.NEXT_PUBLIC_SENTRY_DSN),
      telemetry: getTelemetryMetricsSnapshot(),
      timestamp,
      timezone: DOMAIN_TOPOLOGY.timezone,
    },
    {
      status: httpStatus,
      headers: responseHeaders,
    }
  );
}
