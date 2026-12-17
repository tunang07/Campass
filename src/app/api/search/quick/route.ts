import { NextRequest, NextResponse } from 'next/server';
import { resolveClientIp, toRateLimitIpBucket } from '@/lib/client-ip';
import { getCampusClusterBySlug } from '@/lib/constants/clusters';
import { getCachedQuickSearchSuggestions } from '@/lib/dal/cached-storefront';
import { captureServerException, metric } from '@/lib/telemetry';

const QUICK_SEARCH_RATE_LIMIT_PER_MIN = 60;
const QUICK_SEARCH_WINDOW_MS = 60_000;
const QUICK_SEARCH_MAX_BUCKETS = 10_000;

interface QuickSearchRateBucket {
  count: number;
  resetAtMs: number;
}

const quickSearchRamRateMap = new Map<string, QuickSearchRateBucket>();

function consumeQuickSearchRamRateLimit(
  key: string,
  nowMs: number
): { allowed: boolean; retryAfterSeconds: number } {
  const existing = quickSearchRamRateMap.get(key);
  if (existing && existing.resetAtMs > nowMs) {
    existing.count += 1;
    const allowed = existing.count <= QUICK_SEARCH_RATE_LIMIT_PER_MIN;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((existing.resetAtMs - nowMs) / 1000)
    );
    return { allowed, retryAfterSeconds };
  }

  if (quickSearchRamRateMap.size >= QUICK_SEARCH_MAX_BUCKETS) {
    for (const [bucketKey, bucket] of quickSearchRamRateMap) {
      if (bucket.resetAtMs <= nowMs) {
        quickSearchRamRateMap.delete(bucketKey);
      }
    }
    if (quickSearchRamRateMap.size >= QUICK_SEARCH_MAX_BUCKETS) {
      const oldestKey = quickSearchRamRateMap.keys().next().value;
      if (oldestKey !== undefined) {
        quickSearchRamRateMap.delete(oldestKey);
      }
    }
  }

  quickSearchRamRateMap.set(key, {
    count: 1,
    resetAtMs: nowMs + QUICK_SEARCH_WINDOW_MS,
  });
  return {
    allowed: true,
    retryAfterSeconds: Math.ceil(QUICK_SEARCH_WINDOW_MS / 1000),
  };
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const { ip } = resolveClientIp(request.headers);
  const ipBucket = toRateLimitIpBucket(ip);
  const rateLimitKey =
    ipBucket === 'unknown'
      ? 'search:quick:ip:unknown_fallback'
      : `search:quick:ip:${ipBucket}`;

  const rl = consumeQuickSearchRamRateLimit(rateLimitKey, Date.now());
  if (!rl.allowed) {
    metric('campass.search_quick.requests', 1, { outcome: 'rate_limited' });
    return NextResponse.json(
      {
        ok: false,
        items: [],
        error: 'RATE_LIMITED',
      },
      {
        status: 429,
        headers: {
          'Cache-Control': 'private, no-store',
          'Retry-After': String(rl.retryAfterSeconds),
        },
      }
    );
  }

  const { searchParams } = new URL(request.url);
  const rawQuery = (searchParams.get('q') ?? '').trim().slice(0, 80);
  const normalizedQuery = rawQuery.toLowerCase();
  const clusterSlug = searchParams.get('cluster');
  const cluster = getCampusClusterBySlug(clusterSlug);

  if (normalizedQuery.length < 2) {
    return NextResponse.json(
      { ok: true, items: [] },
      {
        status: 200,
        headers: {
          'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=120',
        },
      }
    );
  }

  try {
    const items = await getCachedQuickSearchSuggestions(
      normalizedQuery,
      cluster.district ?? ''
    );
    metric('campass.search_quick.requests', 1, { outcome: 'success' });

    return NextResponse.json(
      { ok: true, items },
      {
        status: 200,
        headers: {
          'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=120',
        },
      }
    );
  } catch (err) {
    metric('campass.search_quick.requests', 1, { outcome: 'error' });
    captureServerException(err, {
      action: 'api.search.quick',
      route: '/api/search/quick',
      extra: { cluster: cluster.slug },
    });

    return NextResponse.json(
      {
        ok: false,
        items: [],
        error: 'SERVICE_UNAVAILABLE',
      },
      {
        status: 503,
        headers: {
          'Cache-Control': 'no-store',
        },
      }
    );
  }
}
