import os from 'node:os';
import path from 'node:path';
import type { NextConfig } from 'next';
import { getActiveCanonicalHost } from './src/lib/domain';
import {
  buildSecurityHeaders,
  STRICT_IMAGE_REMOTE_PATTERNS,
} from './src/lib/security-headers';

function getLocalDevOrigins(): string[] {
  const origins = new Set<string>(['localhost', '127.0.0.1', '192.168.1.100']);
  const nets = os.networkInterfaces();
  for (const entries of Object.values(nets)) {
    for (const addr of entries ?? []) {
      if (addr.family === 'IPv4' && !addr.internal) {
        origins.add(addr.address);
      }
    }
  }
  return Array.from(origins);
}

const isHttpsProduction =
  process.env.NODE_ENV === 'production' &&
  (process.env.VERCEL === '1' ||
    (process.env.NEXT_PUBLIC_APP_URL ?? '').startsWith('https://'));

const ogEdgeCacheHeaders = [
  {
    key: 'Cache-Control',
    value: 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=3600',
  },
];

function buildImageRemotePatterns(): NonNullable<
  NextConfig['images']
>['remotePatterns'] {
  const patterns: NonNullable<NextConfig['images']>['remotePatterns'] = [
    ...STRICT_IMAGE_REMOTE_PATTERNS,
  ];
  for (const rawCdn of [
    (process.env.NEXT_PUBLIC_OCI_MEDIA_CDN_URL ?? '').trim(),
    (process.env.NEXT_PUBLIC_R2_MEDIA_CDN_URL ?? '').trim(),
  ]) {
    if (!rawCdn) continue;
    try {
      const parsed = new URL(rawCdn);
      const host = parsed.hostname.toLowerCase();
      if (
        parsed.protocol === 'https:' &&
        host !== 'ik.imagekit.io' &&
        !host.endsWith('.doantunanghy.dpdns.org') &&
        !patterns.some((p) => p.hostname === host)
      ) {
        patterns.push({
          protocol: 'https',
          hostname: host,
          pathname: '/**',
        });
      }
    } catch {
      // Bỏ qua nếu URL Media CDN chưa được cấu hình hợp lệ lúc build
    }
  }
  return patterns;
}

const nextConfig: NextConfig = {
  output: process.env.BUILD_STANDALONE === '1' ? 'standalone' : undefined,
  cacheComponents: true,
  partialPrefetching: true,
  cacheMaxMemorySize: 128 * 1024 * 1024, // 128 MB persistent in-memory cache cho tự host trên Oracle ARM (12 GB RAM)
  ...((process.env.VALKEY_URL ?? '').trim().length > 0
    ? {
        cacheHandlers: {
          default: path.resolve(
            process.cwd(),
            'src/lib/cache/valkey-cache-handler.mjs'
          ),
        },
      }
    : {}),
  reactStrictMode: true,
  poweredByHeader: false,
  allowedDevOrigins: getLocalDevOrigins(),
  serverExternalPackages: ['@electric-sql/pglite'],
  outputFileTracingIncludes: {
    '/api/og/bundle/[slug]': [
      './src/assets/fonts/**/*',
      './public/images/demo/**/*',
    ],
    '/bundles/[slug]/opengraph-image': ['./src/assets/fonts/**/*'],
    '/items/[slug]/opengraph-image': ['./src/assets/fonts/**/*'],
    '/u/[username]/opengraph-image': ['./src/assets/fonts/**/*'],
  },
  images: {
    remotePatterns: buildImageRemotePatterns(),
  },
  async redirects() {
    const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? '').trim();
    const canonicalHost = getActiveCanonicalHost(appUrl);
    const shouldBlockDirectVercelHost =
      process.env.VERCEL_ENV === 'production' &&
      appUrl.startsWith('https://') &&
      canonicalHost.length > 0 &&
      !canonicalHost.endsWith('.vercel.app');

    if (!shouldBlockDirectVercelHost) {
      return [];
    }

    return [
      {
        source: '/:path*',
        has: [
          {
            type: 'host',
            value: '.*\\.vercel\\.app$',
          },
        ],
        destination: `https://${canonicalHost}/:path*`,
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: buildSecurityHeaders({
          isProduction: isHttpsProduction,
          appUrl: process.env.NEXT_PUBLIC_APP_URL,
          ociMediaCdnUrl: process.env.NEXT_PUBLIC_OCI_MEDIA_CDN_URL,
        }),
      },
      {
        source: '/items/:slug/opengraph-image',
        headers: ogEdgeCacheHeaders,
      },
      {
        source: '/bundles/:slug/opengraph-image',
        headers: ogEdgeCacheHeaders,
      },
      {
        source: '/u/:username/opengraph-image',
        headers: ogEdgeCacheHeaders,
      },
    ];
  },
};

export default nextConfig;
