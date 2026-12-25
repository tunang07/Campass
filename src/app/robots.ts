import type { MetadataRoute } from 'next';
import { resolveCanonicalOrigin } from '@/lib/domain';

export default function robots(): MetadataRoute.Robots {
  const origin = resolveCanonicalOrigin();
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
          '/safety',
          '/privacy',
          '/terms',
        ],
        disallow: [
          '/login',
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
