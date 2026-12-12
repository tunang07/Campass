import { sql } from 'drizzle-orm';
import { NextResponse, type NextRequest } from 'next/server';
import { db } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { resolveClientIp } from '@/lib/client-ip';
import { timingSafeEqualStrings } from '@/lib/crypto';
import { CAMPASS_VERSION, DOMAIN_TOPOLOGY } from '@/lib/domain';
import { getEnv } from '@/lib/env';

export const dynamic = 'force-dynamic';

let lastPublicDeepProbeAtMs = 0;

export async function GET(request: NextRequest): Promise<NextResponse> {
  const env = getEnv();
  const ipResolution = resolveClientIp(request.headers);

  const wantsDeepProbe = request.nextUrl.searchParams.get('deep') === '1';
  const providedSecret =
    request.headers.get('x-health-secret') ??
    request.nextUrl.searchParams.get('token') ??
    '';

  let databaseProbe: {
    probed: boolean;
    alive: boolean;
    latencyMs?: number;
  } = {
    probed: false,
    alive: true,
  };

  if (wantsDeepProbe) {
    const secretConfigured = env.HEALTHCHECK_SECRET.trim().length > 0;
    const secretMatches =
      secretConfigured &&
      providedSecret.length > 0 &&
      timingSafeEqualStrings(providedSecret, env.HEALTHCHECK_SECRET);

    const nowMs = Date.now();
    const cooldownElapsed = nowMs - lastPublicDeepProbeAtMs >= 30_000;

    if (secretMatches || (!secretConfigured && cooldownElapsed)) {
      const dbStart = performance.now();
      try {
        await ensureDatabaseReady();
        await db.execute(sql`SELECT 1 AS supabase_keepalive`);
        lastPublicDeepProbeAtMs = Date.now();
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

  return NextResponse.json(
    {
      status: databaseProbe.alive ? 'ok' : 'degraded',
      service: 'campass-hn-v4',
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
        clientIpSource: ipResolution.source,
      },
      database: databaseProbe,
      emailMode: env.EMAIL_MODE,
      emailSender: env.BREVO_SENDER_EMAIL,
      featureFlags: {
        camcoinEconomyEnabled: env.ENABLE_CAMCOIN_ECONOMY,
        wishlistEmailsEnabled: env.ENABLE_WISHLIST_EMAILS,
        fullHanoiExpansionEnabled: env.ENABLE_FULL_HANOI_EXPANSION,
      },
      sentryConfigured: Boolean(env.SENTRY_DSN || env.NEXT_PUBLIC_SENTRY_DSN),
      timestamp: new Date().toISOString(),
      timezone: DOMAIN_TOPOLOGY.timezone,
    },
    {
      status: databaseProbe.alive ? 200 : 503,
      headers: {
        'Cache-Control': 'no-store, max-age=0',
      },
    }
  );
}
