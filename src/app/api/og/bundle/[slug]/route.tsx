import type { NextRequest } from 'next/server';
import { resolveClientIp } from '@/lib/client-ip';
import {
  renderBundlePosterResponse,
  type BundlePosterFormat,
} from '@/lib/og/render-bundle-poster';
import { consumeRateLimit } from '@/lib/rate-limit';
import { getBundleDetailBySlug } from '@/modules/bundles';

const OG_BUNDLE_RATE_LIMIT_PER_MIN = 90;
const OG_RATE_LIMIT_WINDOW_SECONDS = 60;

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> }
): Promise<Response> {
  const { ip } = resolveClientIp(request.headers);
  const rateLimitKey =
    ip === 'unknown'
      ? 'og:ip:unknown_fallback:bundle'
      : `og:bundle:ip:${ip}`;
  const rl = await consumeRateLimit({
    key: rateLimitKey,
    limit: OG_BUNDLE_RATE_LIMIT_PER_MIN,
    windowSeconds: OG_RATE_LIMIT_WINDOW_SECONDS,
  });

  if (!rl.allowed) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((rl.resetAt.getTime() - Date.now()) / 1000)
    );
    return new Response('Too Many Requests', {
      status: 429,
      headers: {
        'Cache-Control': 'private, no-store',
        'Retry-After': String(retryAfterSeconds),
      },
    });
  }

  const { slug } = await context.params;
  const detail = await getBundleDetailBySlug(slug);
  if (!detail || detail.bundle.status !== 'ACTIVE') {
    return new Response('Not Found', {
      status: 404,
      headers: { 'Cache-Control': 'private, no-store' },
    });
  }

  const rawFormat = request.nextUrl.searchParams.get('format');
  const format: BundlePosterFormat =
    rawFormat === 'story' ? 'story' : 'square';
  const download = request.nextUrl.searchParams.get('download') === '1';

  return renderBundlePosterResponse({
    slug,
    format,
    download,
  });
}
