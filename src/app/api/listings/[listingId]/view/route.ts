import { NextResponse, type NextRequest } from 'next/server';
import { resolveClientIp, toRateLimitIpBucket } from '@/lib/client-ip';
import { getOptionalUser } from '@/lib/dal/auth';
import { recordListingViewIfEligible } from '@/modules/catalog';

const NO_STORE_HEADERS = {
  'Cache-Control': 'private, no-store',
} as const;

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
  if (isPrefetchOrBotRequest(request)) {
    return new NextResponse(null, { status: 204, headers: NO_STORE_HEADERS });
  }

  const { listingId } = await context.params;
  const { ip } = resolveClientIp(request.headers);
  const ipBucket = toRateLimitIpBucket(ip);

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

  return new NextResponse(null, { status: 204, headers: NO_STORE_HEADERS });
}
