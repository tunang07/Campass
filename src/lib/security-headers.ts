import { DOMAIN_TOPOLOGY, getActiveCanonicalHost } from './domain';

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
    hostname: `**.${DOMAIN_TOPOLOGY.rootDomain}`,
    pathname: '/**',
  },
];

function extractSafeHttpsOrigin(rawUrl: string | undefined): string {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (
      parsed.protocol === 'https:' &&
      host !== 'ik.imagekit.io' &&
      host !== 'localhost' &&
      host !== '127.0.0.1'
    ) {
      return ` https://${parsed.host}`;
    }
    return '';
  } catch {
    return '';
  }
}

export function buildContentSecurityPolicy(options?: {
  isProduction?: boolean;
  appUrl?: string;
  r2MediaCdnUrl?: string;
}): string {
  const isProduction =
    options?.isProduction ?? process.env.NODE_ENV === 'production';
  const activeHost = getActiveCanonicalHost(options?.appUrl);
  const customHttpsOrigin =
    activeHost &&
    activeHost !== 'localhost' &&
    activeHost !== '127.0.0.1' &&
    activeHost !== DOMAIN_TOPOLOGY.rootDomain &&
    !activeHost.endsWith(`.${DOMAIN_TOPOLOGY.rootDomain}`)
      ? ` https://${activeHost}`
      : '';

  const r2MediaOrigin = extractSafeHttpsOrigin(
    options?.r2MediaCdnUrl ?? process.env.NEXT_PUBLIC_R2_MEDIA_CDN_URL
  );
  const rootWildcard = `https://*.${DOMAIN_TOPOLOGY.rootDomain}`;
  const rootApex = `https://${DOMAIN_TOPOLOGY.rootDomain}`;

  // Chặn đứng 'unsafe-eval' trên Production (chỉ bật trong môi trường dev cho HMR/React DevTools)
  const evalDirective = isProduction ? '' : " 'unsafe-eval'";

  const directives = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${evalDirective} https://va.vercel-scripts.com https://challenges.cloudflare.com ${rootApex} ${rootWildcard}${customHttpsOrigin}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: https://ik.imagekit.io https://*.supabase.co https://lh3.googleusercontent.com ${rootApex} ${rootWildcard}${customHttpsOrigin}${r2MediaOrigin}`,
    "font-src 'self' data:",
    `connect-src 'self' https://*.supabase.co wss://*.supabase.co https://ik.imagekit.io https://upload.imagekit.io https://*.ingest.sentry.io https://*.sentry.io https://challenges.cloudflare.com https://vitals.vercel-insights.com ${rootApex} ${rootWildcard}${customHttpsOrigin}${r2MediaOrigin}`,
    "frame-src 'self' https://challenges.cloudflare.com",
    "media-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    `form-action 'self' ${rootApex} ${rootWildcard}${customHttpsOrigin}`,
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
  r2MediaCdnUrl?: string;
}): SecurityHeaderEntry[] {
  const isProduction =
    options?.isProduction ?? process.env.NODE_ENV === 'production';

  const headers: SecurityHeaderEntry[] = [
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
      key: 'Cross-Origin-Opener-Policy',
      value: 'same-origin',
    },
    {
      key: 'X-DNS-Prefetch-Control',
      value: 'on',
    },
  ];

  // MED-04: Chỉ phát Strict-Transport-Security trên HTTPS production thực tế
  if (isProduction) {
    headers.push({
      key: 'Strict-Transport-Security',
      value: 'max-age=63072000; includeSubDomains; preload',
    });
  }

  return headers;
}
