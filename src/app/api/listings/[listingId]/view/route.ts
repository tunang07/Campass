import { NextResponse, type NextRequest } from 'next/server';
import { resolveClientIp, toRateLimitIpBucket } from '@/lib/client-ip';
import { getOptionalUser } from '@/lib/dal/auth';
import { PRIVATE_NO_STORE_HEADERS } from '@/lib/http/api-response';
import { assertSameOriginApiRequest } from '@/lib/http/origin-guard';
import { captureServerException } from '@/lib/telemetry';
import { recordListingViewIfEligible } from '@/modules/catalog';

const VIEW_RATE_LIMIT_PER_MIN = 120;
const VIEW_WINDOW_MS = 60_000;
const VIEW_MAX_BUCKETS = 10_000;
const viewRateBuckets = new Map<string, { count: number; resetAtMs: number }>();

function consumeViewRamRateLimit(key: string, nowMs: number): boolean {
  const existing = viewRateBuckets.get(key);
  if (existing && existing.resetAtMs > nowMs) {
    existing.count += 1;
    return existing.count <= VIEW_RATE_LIMIT_PER_MIN;
  }
  if (viewRateBuckets.size >= VIEW_MAX_BUCKETS) {
    for (const [k, b] of viewRateBuckets) {
      if (b.resetAtMs <= nowMs) viewRateBuckets.delete(k);
    }
    if (viewRateBuckets.size >= VIEW_MAX_BUCKETS) {
      const oldest = viewRateBuckets.keys().next().value;
      if (oldest !== undefined) viewRateBuckets.delete(oldest);
    }
  }
  viewRateBuckets.set(key, { count: 1, resetAtMs: nowMs + VIEW_WINDOW_MS });
  return true;
}

const BOT_USER_AGENT_REGEX =
  /bot|crawler|spider|slurp|facebookexternalhit|twitterbot|whatsapp|telegrambot|discordbot|linkedinbot|preview|lighthouse|headlesschrome|puppeteer|playwright/i;

function isPrefetchOrBotRequest(request: NextRequest): boolean {
  const purpose = (
    request.headers.get('purpose') ??
    request.headers.get('sec-purpose') ??
    ''
  ).toLowerCase();
  if (
    purpose.includes('prefetch') ||
    request.headers.get('next-router-prefetch') !== null ||
    request.headers.get('x-middleware-prefetch') !== null
  ) {
    return true;
  }

  const ua = request.headers.get('user-agent') ?? '';
  if (ua.length > 0 && BOT_USER_AGENT_REGEX.test(ua)) {
    return true;
  }

  return false;
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ listingId: string }> }
): Promise<NextResponse> {
  const originGuard = assertSameOriginApiRequest(request);
  if (!originGuard.ok) {
    return originGuard.response;
  }

  if (isPrefetchOrBotRequest(request)) {
    return new NextResponse(null, {
      status: 204,
      headers: PRIVATE_NO_STORE_HEADERS,
    });
  }

  const { ip } = resolveClientIp(request.headers);
  const ipBucket = toRateLimitIpBucket(ip);
  const rlKey =
    ipBucket === 'unknown'
      ? 'view:ip:unknown_fallback'
      : `view:ip:${ipBucket}`;
  if (!consumeViewRamRateLimit(rlKey, Date.now())) {
    return new NextResponse(null, {
      status: 429,
      headers: PRIVATE_NO_STORE_HEADERS,
    });
  }

  try {
    const { listingId } = await context.params;

    let viewerUserId: string | null = null;
    try {
      const viewer = await getOptionalUser();
      viewerUserId = viewer?.id ?? null;
    } catch {
      viewerUserId = null;
    }

    await recordListingViewIfEligible({
      listingId,
      viewerUserId,
      clientIp: ipBucket,
    });
  } catch (err) {
    captureServerException(err, {
      action: 'api.listings.view',
      route: '/api/listings/[listingId]/view',
    });
  }

  return new NextResponse(null, {
    status: 204,
    headers: PRIVATE_NO_STORE_HEADERS,
  });
}
