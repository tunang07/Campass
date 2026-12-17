import type { MetadataRoute } from 'next';
import { DOMAIN_TOPOLOGY } from '@/lib/domain';

function resolveOrigin(): string {
  const raw = (process.env.NEXT_PUBLIC_APP_URL ?? DOMAIN_TOPOLOGY.productionUrl).trim();
  try {
    return new URL(raw).origin;
  } catch {
    return DOMAIN_TOPOLOGY.productionUrl;
  }
}

export default function robots(): MetadataRoute.Robots {
  const origin = resolveOrigin();
  return {
    rules: [
      {
        userAgent: '*',
        allow: [
          '/',
          '/items/',
          '/bundles/',
          '/search',
          '/book-swap',
          '/wanted',
          '/u/',
          '/about',
          '/privacy',
          '/terms',
        ],
        disallow: [
          '/admin',
          '/admin/',
          '/dashboard',
          '/dashboard/',
          '/messages',
          '/messages/',
          '/appointments',
          '/appointments/',
          '/onboarding',
          '/sell',
          '/sell/',
          '/bundles/new',
          '/api/',
          '/auth/',
        ],
      },
    ],
    sitemap: `${origin}/sitemap.xml`,
    host: origin,
  };
}
