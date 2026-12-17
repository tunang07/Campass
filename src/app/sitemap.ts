import type { MetadataRoute } from 'next';
import { DOMAIN_TOPOLOGY } from '@/lib/domain';
import { queryPublicActiveBundles } from '@/modules/bundles';
import { searchListings } from '@/modules/search';

function resolveOrigin(): string {
  const raw = (process.env.NEXT_PUBLIC_APP_URL ?? DOMAIN_TOPOLOGY.productionUrl).trim();
  try {
    return new URL(raw).origin;
  } catch {
    return DOMAIN_TOPOLOGY.productionUrl;
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = resolveOrigin();
  const now = new Date();

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${origin}/`, lastModified: now, changeFrequency: 'hourly', priority: 1.0 },
    { url: `${origin}/search`, lastModified: now, changeFrequency: 'hourly', priority: 0.9 },
    { url: `${origin}/bundles`, lastModified: now, changeFrequency: 'hourly', priority: 0.9 },
    { url: `${origin}/book-swap`, lastModified: now, changeFrequency: 'daily', priority: 0.8 },
    { url: `${origin}/wanted`, lastModified: now, changeFrequency: 'hourly', priority: 0.8 },
    { url: `${origin}/about`, lastModified: now, changeFrequency: 'monthly', priority: 0.5 },
    { url: `${origin}/privacy`, lastModified: now, changeFrequency: 'monthly', priority: 0.4 },
    { url: `${origin}/terms`, lastModified: now, changeFrequency: 'monthly', priority: 0.4 },
  ];

  try {
    const [latestListings, activeBundles] = await Promise.all([
      searchListings({ limit: 80 }),
      queryPublicActiveBundles(50),
    ]);

    const listingEntries: MetadataRoute.Sitemap = latestListings.items.map((it) => ({
      url: `${origin}/items/${encodeURIComponent(it.slug)}`,
      lastModified: it.createdAt instanceof Date ? it.createdAt : now,
      changeFrequency: 'daily',
      priority: 0.7,
    }));

    const bundleEntries: MetadataRoute.Sitemap = activeBundles.map((b) => ({
      url: `${origin}/bundles/${encodeURIComponent(b.slug)}`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 0.75,
    }));

    return [...staticRoutes, ...bundleEntries, ...listingEntries];
  } catch {
    return staticRoutes;
  }
}
