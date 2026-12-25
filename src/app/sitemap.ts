import type { MetadataRoute } from 'next';
import { resolveCanonicalOrigin } from '@/lib/domain';
import { queryPublicActiveBundles } from '@/modules/bundles';
import { searchListings } from '@/modules/search';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = resolveCanonicalOrigin();
  const now = new Date();

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${origin}/`, lastModified: now, changeFrequency: 'hourly', priority: 1.0 },
    { url: `${origin}/search`, lastModified: now, changeFrequency: 'hourly', priority: 0.9 },
    { url: `${origin}/bundles`, lastModified: now, changeFrequency: 'hourly', priority: 0.9 },
    { url: `${origin}/book-swap`, lastModified: now, changeFrequency: 'daily', priority: 0.8 },
    { url: `${origin}/wanted`, lastModified: now, changeFrequency: 'hourly', priority: 0.8 },
    { url: `${origin}/safety`, lastModified: now, changeFrequency: 'monthly', priority: 0.6 },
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
