import { getActiveCanonicalHost } from './domain';

export interface SecurityHeaderEntry {
  key: string;
  value: string;
}

export const STRICT_IMAGE_REMOTE_PATTERNS = [
  {
    protocol: 'https' as const,
    hostname: 'ik.imagekit.io',
    pathname: '/**',
  },
  {
    protocol: 'https' as const,
    hostname: 'lh3.googleusercontent.com',
    pathname: '/**',
  },
  {
    protocol: 'https' as const,
    hostname: '**.doantunanghy.dpdns.org',
    pathname: '/**',
  },
];

export function buildContentSecurityPolicy(options?: {
  isProduction?: boolean;
  appUrl?: string;
  ociMediaCdnUrl?: string;
}): string {
  const isProduction =
    options?.isProduction ?? process.env.NODE_ENV === 'production';
  const activeHost = getActiveCanonicalHost(options?.appUrl);
  const customHttpsOrigin =
    activeHost &&
    activeHost !== 'localhost' &&
    activeHost !== '127.0.0.1' &&
    !activeHost.endsWith('.doantunanghy.dpdns.org')
      ? ` https://${activeHost}`
      : '';

  let ociMediaOrigin = '';
  const rawOciCdn = (options?.ociMediaCdnUrl ?? '').trim();
  if (rawOciCdn) {
    try {
      const parsed = new URL(rawOciCdn);
      const host = parsed.hostname.toLowerCase();
      if (
        parsed.protocol === 'https:' &&
        host !== 'ik.imagekit.io' &&
        !host.endsWith('.doantunanghy.dpdns.org')
      ) {
        ociMediaOrigin = ` https://${parsed.host}`;
      }
    } catch {
      ociMediaOrigin = '';
    }
  }

  // Chặn đứng 'unsafe-eval' trên Production (chỉ bật trong môi trường dev cho HMR/React DevTools)
  const evalDirective = isProduction ? '' : " 'unsafe-eval'";

  const directives = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${evalDirective} https://va.vercel-scripts.com https://challenges.cloudflare.com https://*.doantunanghy.dpdns.org${customHttpsOrigin}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: https://ik.imagekit.io https://*.supabase.co https://lh3.googleusercontent.com https://*.doantunanghy.dpdns.org${customHttpsOrigin}${ociMediaOrigin}`,
    "font-src 'self' data:",
    `connect-src 'self' https://*.supabase.co wss://*.supabase.co https://ik.imagekit.io https://upload.imagekit.io https://*.ingest.sentry.io https://*.sentry.io https://challenges.cloudflare.com https://*.doantunanghy.dpdns.org https://vitals.vercel-insights.com${customHttpsOrigin}`,
    "frame-src 'self' https://challenges.cloudflare.com",
    "media-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    `form-action 'self' https://*.doantunanghy.dpdns.org${customHttpsOrigin}`,
    "frame-ancestors 'none'",
  ];

  if (isProduction) {
    directives.push('upgrade-insecure-requests');
  }

  return directives.join('; ');
}

export function buildSecurityHeaders(options?: {
  isProduction?: boolean;
  appUrl?: string;
  ociMediaCdnUrl?: string;
}): SecurityHeaderEntry[] {
  return [
    {
      key: 'Content-Security-Policy',
      value: buildContentSecurityPolicy(options),
    },
    {
      key: 'X-Frame-Options',
      value: 'DENY',
    },
    {
      key: 'X-Content-Type-Options',
      value: 'nosniff',
    },
    {
      key: 'Referrer-Policy',
      value: 'strict-origin-when-cross-origin',
    },
    {
      key: 'Permissions-Policy',
      value: 'camera=(), microphone=(), geolocation=(self), payment=()',
    },
    {
      key: 'Strict-Transport-Security',
      value: 'max-age=63072000; includeSubDomains; preload',
    },
    {
      key: 'Cross-Origin-Opener-Policy',
      value: 'same-origin',
    },
    {
      key: 'X-DNS-Prefetch-Control',
      value: 'on',
    },
  ];
}
