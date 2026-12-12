import type { NextConfig } from 'next';
import {
  buildSecurityHeaders,
  STRICT_IMAGE_REMOTE_PATTERNS,
} from './src/lib/security-headers';

const ogEdgeCacheHeaders = [
  {
    key: 'Cache-Control',
    value: 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800',
  },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  serverExternalPackages: ['@electric-sql/pglite'],
  images: {
    remotePatterns: STRICT_IMAGE_REMOTE_PATTERNS,
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: buildSecurityHeaders({
          isProduction: process.env.NODE_ENV === 'production',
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
