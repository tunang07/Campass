import crypto from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { resolveClientIp } from '@/lib/client-ip';
import { probeDatabaseHealth } from '@/lib/dal/health';
import { CAMPASS_VERSION, DOMAIN_TOPOLOGY } from '@/lib/domain';
import { getEnv } from '@/lib/env';
import { getTelemetryMetricsSnapshot } from '@/lib/telemetry';

let lastPublicDeepProbeAtMs = 0;

function isValidHealthcheckSecretHeader(
  providedSecret: string | null,
  configuredSecret: string
): boolean {
  const expected = configuredSecret.trim();
  if (!providedSecret || providedSecret.length === 0 || expected.length === 0) {
    return false;
  }
  const providedDigest = crypto
    .createHash('sha256')
    .update(providedSecret, 'utf8')
    .digest();
  const expectedDigest = crypto
    .createHash('sha256')
    .update(expected, 'utf8')
    .digest();
  const sameByteLength =
    Buffer.byteLength(providedSecret, 'utf8') ===
    Buffer.byteLength(expected, 'utf8');
  return (
    crypto.timingSafeEqual(providedDigest, expectedDigest) && sameByteLength
  );
}

export async function GET(request: NextRequest): Promise<NextResponse> {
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

  if (wantsDeepProbe) {
    const nowMs = Date.now();
    const cooldownElapsed = nowMs - lastPublicDeepProbeAtMs >= 30_000;

    if (hasValidHealthSecret || cooldownElapsed) {
      const dbStart = performance.now();
      try {
        await probeDatabaseHealth();
        if (!hasValidHealthSecret) {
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
      }
    }
  }

  const timestamp = new Date().toISOString();
  const httpStatus = databaseProbe.alive ? 200 : 503;

  if (!hasValidHealthSecret) {
    return NextResponse.json(
      {
        ok: databaseProbe.alive,
        status: databaseProbe.alive ? 'ok' : 'degraded',
        timestamp,
      },
      {
        status: httpStatus,
        headers: {
          'Cache-Control': 'no-store, max-age=0',
        },
      }
    );
  }

  const ipResolution = resolveClientIp(request.headers);

  return NextResponse.json(
    {
      ok: databaseProbe.alive,
      status: databaseProbe.alive ? 'ok' : 'degraded',
      service: 'campass-hn-v5',
      version: CAMPASS_VERSION,
      edition: 'cloudflare-custom-domain',
      legalPositioning: 'NON_COMMERCIAL_COMMUNITY_BULLETIN',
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
      headers: {
        'Cache-Control': 'no-store, max-age=0',
      },
    }
  );
}
