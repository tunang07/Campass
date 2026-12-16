import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/modules/search', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/modules/search')>();
  return {
    ...actual,
    searchListings: vi.fn(actual.searchListings),
  };
});

vi.mock('@/lib/telemetry', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/telemetry')>();
  return {
    ...actual,
    captureServerException: vi.fn(actual.captureServerException),
  };
});

import { GET as getHealth } from '@/app/api/health/route';
import { GET as getQuickSearch } from '@/app/api/search/quick/route';
import { db, shouldUsePreparedStatements } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { rateLimits } from '@/db/schema';
import { HANOI_LANDMARKS_SEED } from '@/lib/constants/hanoi';
import { getLandmarkDistrictBySlug } from '@/lib/constants/hanoi-slug-map';
import { resetEnvCacheForTesting } from '@/lib/env';
import {
  buildResponsiveListingImageAttrs,
  getOptimizedImageKitUrl,
} from '@/lib/imagekit-url';
import type { OciS3Config } from '@/lib/oci/s3-sigv4';
import {
  captureServerException,
  logStructuredEvent,
  metric,
  recordMetric,
  resetTelemetryMetricsForTest,
} from '@/lib/telemetry';
import {
  createOciObjectStorageAdapter,
  generateWebpCardVariantIfBeneficial,
  sanitizeWebpRiffBuffer,
} from '@/modules/media';
import { searchListings } from '@/modules/search';

const WORKSPACE_ROOT = process.cwd();

const SAMPLE_OCI_S3_CONFIG: OciS3Config = {
  endpoint: 'https://compat.objectstorage.ap-singapore-1.oraclecloud.com',
  region: 'ap-singapore-1',
  bucket: 'campass-media-test',
  accessKeyId: 'test-access-key',
  secretAccessKey: 'test-secret-key',
};

function collectAllSourceFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectAllSourceFiles(full));
    } else if (entry.isFile() && /\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

async function createSyntheticTexturedWebp(
  width: number,
  height: number
): Promise<Buffer> {
  const rawRgb = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    const gy = Math.floor((y / Math.max(1, height)) * 255);
    const bandY = Math.sin(y / 18) * 32;
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 3;
      const gx = Math.floor((x / Math.max(1, width)) * 255);
      const wave = Math.round(Math.sin(x / 22) * 32 + bandY);
      const tile = (((x >> 5) + (y >> 5)) & 1) === 0 ? 18 : -18;
      rawRgb[idx] = Math.max(0, Math.min(255, gx + wave + tile));
      rawRgb[idx + 1] = Math.max(0, Math.min(255, gy - wave + tile));
      rawRgb[idx + 2] = Math.max(
        0,
        Math.min(255, ((gx + gy) >> 1) + (wave >> 1))
      );
    }
  }
  return sharp(rawRgb, {
    raw: { width, height, channels: 3 },
  })
    .webp({ quality: 82 })
    .toBuffer();
}

describe('Prompt 09 — Dual-Variant WebP OCI S3, Cache, Client Bundle Hygiene, Postgres Prepared Statements & Self-Hosted Telemetry', () => {
  const prevHealthSecret = process.env.HEALTHCHECK_SECRET;

  afterEach(() => {
    vi.clearAllMocks();
    resetTelemetryMetricsForTest();
    if (prevHealthSecret === undefined) {
      delete process.env.HEALTHCHECK_SECRET;
    } else {
      process.env.HEALTHCHECK_SECRET = prevHealthSecret;
    }
    resetEnvCacheForTesting();
  });

  it('Test 1: generates $0 <=480px WebP card variant for large images, skips small images, rewrites -dv.webp URLs safely, and deletes paired OCI S3 objects', async () => {
    // 1a. Large 1200x900 textured WebP -> produces smaller valid RIFF card variant <= 480px
    const rawLargeWebp = await createSyntheticTexturedWebp(1200, 900);
    const sanitizedFull = sanitizeWebpRiffBuffer(rawLargeWebp);
    expect(sanitizedFull.width).toBe(1200);
    expect(sanitizedFull.height).toBe(900);

    const cardVariant = await generateWebpCardVariantIfBeneficial(
      sanitizedFull.sanitized,
      { width: sanitizedFull.width, height: sanitizedFull.height }
    );
    expect(cardVariant).not.toBeNull();
    expect(cardVariant!.byteLength).toBeLessThan(
      sanitizedFull.sanitized.byteLength
    );

    const verifiedCard = sanitizeWebpRiffBuffer(cardVariant!);
    expect(verifiedCard.width).toBeLessThanOrEqual(480);
    expect(verifiedCard.height).toBeLessThanOrEqual(480);
    expect(verifiedCard.hadMetadata).toBe(false);

    // 1b. Small 1x1 and 320x240 images -> return null (preserve single PUT object)
    const rawTinyWebp = await createSyntheticTexturedWebp(1, 1);
    const sanitizedTiny = sanitizeWebpRiffBuffer(rawTinyWebp);
    expect(
      await generateWebpCardVariantIfBeneficial(sanitizedTiny.sanitized, {
        width: sanitizedTiny.width,
        height: sanitizedTiny.height,
      })
    ).toBeNull();

    const rawSmallWebp = await createSyntheticTexturedWebp(320, 240);
    const sanitizedSmall = sanitizeWebpRiffBuffer(rawSmallWebp);
    expect(
      await generateWebpCardVariantIfBeneficial(sanitizedSmall.sanitized, {
        width: sanitizedSmall.width,
        height: sanitizedSmall.height,
      })
    ).toBeNull();

    // 1c. URL rewriting for OCI S3 `-dv.webp`, legacy URLs, and ImageKit URLs
    const dvUrl = 'https://media.campass.test/listings/abc-dv.webp';
    const expectedCardUrl =
      'https://media.campass.test/listings/abc-dv.card.webp';
    expect(getOptimizedImageKitUrl(dvUrl, 'card')).toBe(expectedCardUrl);
    expect(getOptimizedImageKitUrl(dvUrl, 'card420')).toBe(expectedCardUrl);
    expect(getOptimizedImageKitUrl(dvUrl, 'thumb')).toBe(expectedCardUrl);
    expect(getOptimizedImageKitUrl(dvUrl, 'avatar')).toBe(expectedCardUrl);
    expect(getOptimizedImageKitUrl(dvUrl, 'detail')).toBe(dvUrl);
    expect(getOptimizedImageKitUrl(dvUrl, 'detail1080')).toBe(dvUrl);

    const legacyUrl = 'https://media.campass.test/listings/legacy.webp';
    expect(getOptimizedImageKitUrl(legacyUrl, 'card')).toBe(legacyUrl);
    expect(getOptimizedImageKitUrl(legacyUrl, 'thumb')).toBe(legacyUrl);

    expect(
      getOptimizedImageKitUrl('https://ik.imagekit.io/campass/item.webp', 'card')
    ).toContain('tr=w-400%2Cq-70%2Cf-webp');

    const responsiveAttrs = buildResponsiveListingImageAttrs(dvUrl, 'card420');
    expect(responsiveAttrs.src).toBe(expectedCardUrl);
    expect(responsiveAttrs.srcSet).toBe(`${expectedCardUrl} 480w`);
    expect(responsiveAttrs.sizes).toBeTruthy();

    // 1d. OCI S3 adapter uploads BOTH `-dv.webp` + `-dv.card.webp` and deletes BOTH on purge
    const calls: Array<{ method: string; url: string; headers?: HeadersInit }> =
      [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';
      calls.push({ method, url, headers: init?.headers });
      if (method === 'PUT') {
        return new Response(null, { status: 200 });
      }
      if (method === 'DELETE' && url.endsWith('-dv.card.webp')) {
        // 404 on card variant must still count as cleanly purged
        return new Response(null, { status: 404 });
      }
      if (method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      return new Response('unexpected', { status: 500 });
    };

    const adapter = createOciObjectStorageAdapter({
      config: SAMPLE_OCI_S3_CONFIG,
      publicCdnUrl: 'https://media.campass.test',
      fetchImpl: mockFetch,
    });

    const uploaded = await adapter.uploadWebp({
      buffer: sanitizedFull.sanitized,
      cardVariantBuffer: cardVariant!,
      storageKey: 'listings/abc.webp',
      assetId: '00000000-0000-4000-8000-000000000909',
      ownerId: 'student-1',
    });

    expect(uploaded.provider).toBe('oci_s3');
    expect(uploaded.storageKey).toBe('listings/abc-dv.webp');
    expect(uploaded.url).toBe('https://media.campass.test/listings/abc-dv.webp');

    const putUrls = calls
      .filter((c) => c.method === 'PUT')
      .map((c) => c.url);
    expect(putUrls).toHaveLength(2);
    expect(putUrls.some((u) => u.endsWith('/listings/abc-dv.webp'))).toBe(true);
    expect(putUrls.some((u) => u.endsWith('/listings/abc-dv.card.webp'))).toBe(
      true
    );

    calls.length = 0;
    const deleted = await adapter.deleteByStorageKeys([
      'listings/abc-dv.webp',
    ]);
    expect(deleted.mode).toBe('oci_s3_live');
    expect(deleted.deletedCount).toBe(1);

    const deleteUrls = calls
      .filter((c) => c.method === 'DELETE')
      .map((c) => c.url);
    expect(deleteUrls).toHaveLength(2);
    expect(deleteUrls.some((u) => u.endsWith('/listings/abc-dv.webp'))).toBe(
      true
    );
    expect(
      deleteUrls.some((u) => u.endsWith('/listings/abc-dv.card.webp'))
    ).toBe(true);
  });

  it('Test 2: enables Postgres prepared statements only for direct connections and removes all @vercel/* packages & imports', () => {
    expect(
      shouldUsePreparedStatements(
        'postgresql://campass_runtime:pw@postgres:5432/campass'
      )
    ).toBe(true);
    expect(
      shouldUsePreparedStatements(
        'postgresql://campass:pw@10.0.1.5:5432/campass?sslmode=disable'
      )
    ).toBe(true);

    expect(
      shouldUsePreparedStatements(
        'postgresql://postgres.ref:pw@db.example.com:6543/postgres'
      )
    ).toBe(false);
    expect(
      shouldUsePreparedStatements(
        'postgresql://postgres:pw@localhost:5432/campass?pgbouncer=true'
      )
    ).toBe(false);
    expect(
      shouldUsePreparedStatements(
        'postgresql://postgres.ref:pw@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres'
      )
    ).toBe(false);
    expect(
      shouldUsePreparedStatements(
        'postgresql://postgres.ref:pw@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres'
      )
    ).toBe(false);

    const pkg = JSON.parse(
      fs.readFileSync(path.join(WORKSPACE_ROOT, 'package.json'), 'utf8')
    ) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };

    expect(pkg.dependencies?.sharp).toBeTruthy();
    expect(pkg.dependencies?.['@vercel/analytics']).toBeUndefined();
    expect(pkg.dependencies?.['@vercel/functions']).toBeUndefined();
    expect(pkg.devDependencies?.['@vercel/analytics']).toBeUndefined();
    expect(pkg.devDependencies?.['@vercel/functions']).toBeUndefined();

    const srcFiles = collectAllSourceFiles(path.join(WORKSPACE_ROOT, 'src'));
    const forbiddenImports: string[] = [];
    for (const file of srcFiles) {
      const content = fs.readFileSync(file, 'utf8');
      if (
        /from\s+['"]@vercel\/(?:functions|analytics)/.test(content) ||
        /import\s+['"]@vercel\/(?:functions|analytics)/.test(content)
      ) {
        forbiddenImports.push(path.relative(WORKSPACE_ROOT, file));
      }
    }
    expect(forbiddenImports).toEqual([]);
  });

  it('Test 3: aggregates self-hosted RAM metrics, exposes telemetry ONLY with valid x-health-secret, and scrubs PII in JSON logs', async () => {
    process.env.HEALTHCHECK_SECRET = 'prompt09-health-secret-key-2026';
    resetEnvCacheForTesting();
    resetTelemetryMetricsForTest();

    metric('campass.prompt09.ops', 1, { outcome: 'success' });
    metric('campass.prompt09.ops', 1, { outcome: 'success' });
    recordMetric('campass.prompt09.latency_ms', 30, { op: 'search' });
    recordMetric('campass.prompt09.latency_ms', 50, { op: 'search' });

    // Unauthenticated health probe MUST NOT expose telemetry
    const publicRes = await getHealth(
      new NextRequest('http://localhost:3000/api/health')
    );
    expect(publicRes.status).toBe(200);
    const publicBody = (await publicRes.json()) as Record<string, unknown>;
    expect(publicBody.ok).toBe(true);
    expect(publicBody.telemetry).toBeUndefined();

    // Authenticated health probe MUST include exact aggregated telemetry snapshot
    const authedRes = await getHealth(
      new NextRequest('http://localhost:3000/api/health', {
        headers: {
          'x-health-secret': 'prompt09-health-secret-key-2026',
        },
      })
    );
    expect(authedRes.status).toBe(200);
    const authedBody = (await authedRes.json()) as {
      ok: boolean;
      telemetry?: {
        totalKeys: number;
        maxKeys: number;
        metrics: Record<
          string,
          { count: number; sum: number; min: number; max: number; lastValue: number }
        >;
      };
    };

    expect(authedBody.ok).toBe(true);
    expect(authedBody.telemetry).toBeDefined();
    expect(authedBody.telemetry?.maxKeys).toBe(500);
    expect(
      authedBody.telemetry?.metrics['campass.prompt09.ops|outcome=success']
    ).toMatchObject({
      count: 2,
      sum: 2,
      min: 1,
      max: 1,
      lastValue: 1,
    });
    expect(
      authedBody.telemetry?.metrics['campass.prompt09.latency_ms|op=search']
    ).toMatchObject({
      count: 2,
      sum: 80,
      min: 30,
      max: 50,
      lastValue: 50,
    });

    // Structured JSON logger scrubs VN phones, emails, API keys, and sensitive field names
    const jsonLine = logStructuredEvent(
      'warn',
      'contact_leak 0987654321 AIzaSyDemoKeyValue1234567890123456',
      {
        message: 'Liên hệ 0912345678 hoặc sinhvien@hust.edu.vn',
        apiKey: 'secret-token-should-redact',
        bankAccountNumber: '190388889999',
      }
    );
    expect(jsonLine.includes('\n')).toBe(false);
    expect(jsonLine).not.toContain('0987654321');
    expect(jsonLine).not.toContain('0912345678');
    expect(jsonLine).not.toContain('AIzaSyDemoKeyValue1234567890123456');
    expect(jsonLine).not.toContain('sinhvien@hust.edu.vn');
    expect(jsonLine).not.toContain('secret-token-should-redact');
    expect(jsonLine).not.toContain('190388889999');

    const parsed = JSON.parse(jsonLine) as {
      level: string;
      event: string;
      meta: Record<string, unknown>;
    };
    expect(parsed.level).toBe('warn');
    expect(parsed.event).toContain('[REDACTED_PHONE]');
    expect(parsed.event).toContain('[REDACTED_API_KEY]');
    expect(parsed.meta.apiKey).toBe('[REDACTED]');
    expect(parsed.meta.bankAccountNumber).toBe('[REDACTED]');
    expect(String(parsed.meta.message)).toContain('[REDACTED_PHONE]');
    expect(String(parsed.meta.message)).toContain('[REDACTED_EMAIL]');
  });

  it('Test 4: /api/search/quick returns real suggestions on PGlite, enforces 60 req/min RAM rate-limit without DB writes, and returns honest 503 on DB outage', async () => {
    await ensureDatabaseReady();

    // 4a. Real PGlite query returns seeded quick suggestions + CDN cache headers
    const okReq = new NextRequest(
      'http://localhost:3000/api/search/quick?q=giai%20tich',
      {
        headers: {
          'x-vercel-forwarded-for': '198.51.100.11',
        },
      }
    );
    const okRes = await getQuickSearch(okReq);
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('cache-control')).toContain('s-maxage=30');
    const okBody = (await okRes.json()) as {
      ok: boolean;
      items: Array<{ id: string; slug: string; title: string }>;
    };
    expect(okBody.ok).toBe(true);
    expect(Array.isArray(okBody.items)).toBe(true);

    // 4b. RAM-only burst shield blocks at request #61 with HTTP 429 and writes 0 rows to `rate_limits`
    const rateLimitsBefore = await db.select().from(rateLimits);
    const burstIp = '198.51.100.77';
    for (let i = 0; i < 60; i += 1) {
      const res = await getQuickSearch(
        new NextRequest('http://localhost:3000/api/search/quick?q=a', {
          headers: { 'x-vercel-forwarded-for': burstIp },
        })
      );
      expect(res.status).toBe(200);
    }

    const blockedRes = await getQuickSearch(
      new NextRequest('http://localhost:3000/api/search/quick?q=a', {
        headers: { 'x-vercel-forwarded-for': burstIp },
      })
    );
    expect(blockedRes.status).toBe(429);
    expect(blockedRes.headers.get('retry-after')).toBeTruthy();
    const blockedBody = (await blockedRes.json()) as {
      ok: boolean;
      error: string;
    };
    expect(blockedBody.ok).toBe(false);
    expect(blockedBody.error).toBe('RATE_LIMITED');

    const rateLimitsAfter = await db.select().from(rateLimits);
    expect(rateLimitsAfter.length).toBe(rateLimitsBefore.length);

    // 4c. DB outage returns honest HTTP 503 + calls captureServerException (never fake 200 OK)
    vi.mocked(searchListings).mockRejectedValueOnce(
      new Error('PostgreSQL connection refused (simulated outage)')
    );

    const outageRes = await getQuickSearch(
      new NextRequest(
        'http://localhost:3000/api/search/quick?q=giai%20tich',
        {
          headers: { 'x-vercel-forwarded-for': '198.51.100.88' },
        }
      )
    );
    expect(outageRes.status).toBe(503);
    const outageBody = (await outageRes.json()) as {
      ok: boolean;
      items: unknown[];
      error: string;
    };
    expect(outageBody).toEqual({
      ok: false,
      items: [],
      error: 'SERVICE_UNAVAILABLE',
    });
    expect(vi.mocked(captureServerException)).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        route: '/api/search/quick',
      })
    );
  });

  it('Test 5: verifies client bundle hygiene (no root MotionConfig, no <Analytics />, thin hanoi-slug-map & academics-light imports, OG SWR <= 3600)', () => {
    const appProvidersSrc = fs.readFileSync(
      path.join(WORKSPACE_ROOT, 'src/components/shared/AppProviders.tsx'),
      'utf8'
    );
    expect(appProvidersSrc).not.toContain('motion/react');
    expect(appProvidersSrc).not.toContain('MotionConfig');

    const globalsCssSrc = fs.readFileSync(
      path.join(WORKSPACE_ROOT, 'src/app/globals.css'),
      'utf8'
    );
    expect(globalsCssSrc).toContain('prefers-reduced-motion: reduce');

    const rootLayoutSrc = fs.readFileSync(
      path.join(WORKSPACE_ROOT, 'src/app/layout.tsx'),
      'utf8'
    );
    expect(rootLayoutSrc).not.toContain('<Analytics');
    expect(rootLayoutSrc).not.toContain('@vercel/analytics');

    const headerInteractiveSrc = fs.readFileSync(
      path.join(
        WORKSPACE_ROOT,
        'src/components/layout/StorefrontHeaderInteractive.tsx'
      ),
      'utf8'
    );
    expect(headerInteractiveSrc).toContain('@/lib/constants/hanoi-slug-map');
    expect(headerInteractiveSrc).not.toMatch(/from\s+['"]@\/lib\/constants\/hanoi['"]/);

    const campusPickerSrc = fs.readFileSync(
      path.join(
        WORKSPACE_ROOT,
        'src/components/layout/CampusClusterPicker.tsx'
      ),
      'utf8'
    );
    expect(campusPickerSrc).not.toMatch(/from\s+['"]@\/lib\/constants\/hanoi['"]/);

    const searchFiles = [
      'src/components/search/RadiusQuickFilterBar.tsx',
      'src/components/search/search-filter-params.ts',
      'src/components/search/MobileSearchFilterDrawer.tsx',
      'src/components/search/SearchDistrictAndCategorySection.tsx',
    ];
    for (const relPath of searchFiles) {
      const content = fs.readFileSync(path.join(WORKSPACE_ROOT, relPath), 'utf8');
      expect(content).not.toMatch(/from\s+['"]@\/lib\/constants\/hanoi['"]/);
      expect(content).not.toMatch(/from\s+['"]@\/lib\/constants\/academics['"]/);
    }

    // Thin slug-map parity with all 56 landmarks and zero GPS bloat / top-level Map
    const slugMapSrc = fs.readFileSync(
      path.join(WORKSPACE_ROOT, 'src/lib/constants/hanoi-slug-map.ts'),
      'utf8'
    );
    expect(slugMapSrc).not.toContain('lat:');
    expect(slugMapSrc).not.toContain('lng:');
    expect(slugMapSrc).not.toContain('new Map(');
    for (const landmark of HANOI_LANDMARKS_SEED) {
      expect(getLandmarkDistrictBySlug(landmark.slug)).toBe(landmark.district);
    }

    // OG stale-while-revalidate lowered from 7 days (604800) / 1 day (86400) to 3600s
    const nextConfigSrc = fs.readFileSync(
      path.join(WORKSPACE_ROOT, 'next.config.ts'),
      'utf8'
    );
    expect(nextConfigSrc).not.toContain('stale-while-revalidate=604800');
    expect(nextConfigSrc).toContain('stale-while-revalidate=3600');

    const bundlePosterSrc = fs.readFileSync(
      path.join(WORKSPACE_ROOT, 'src/lib/og/render-bundle-poster.tsx'),
      'utf8'
    );
    expect(bundlePosterSrc).not.toContain('stale-while-revalidate=86400');
    expect(bundlePosterSrc).toContain('stale-while-revalidate=3600');

    for (const ogPath of [
      'src/app/(storefront)/items/[slug]/opengraph-image.tsx',
      'src/app/(storefront)/bundles/[slug]/opengraph-image.tsx',
      'src/app/(storefront)/u/[username]/opengraph-image.tsx',
    ]) {
      const ogSrc = fs.readFileSync(path.join(WORKSPACE_ROOT, ogPath), 'utf8');
      expect(ogSrc).not.toContain('stale-while-revalidate=604800');
      expect(ogSrc).not.toContain('stale-while-revalidate=86400');
      expect(ogSrc).toContain('stale-while-revalidate=3600');
    }
  });
});
