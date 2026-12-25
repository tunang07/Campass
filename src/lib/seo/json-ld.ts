import { resolveCanonicalOrigin } from '@/lib/domain';

export interface ListingJsonLdInput {
  id: string;
  slug: string;
  title: string;
  description: string;
  images: readonly string[];
  priceVnd: number;
  isGiveaway: boolean;
  status: string;
  condition?: string | null;
  categoryName?: string | null;
  sellerName?: string | null;
  landmarkName?: string | null;
  originUrl?: string;
}

export interface BundleJsonLdItemInput {
  id: string;
  title: string;
  priceVnd: number;
  isGiveaway: boolean;
  isSold: boolean;
  imageUrl?: string | null;
}

export interface BundleJsonLdInput {
  id: string;
  slug: string;
  title: string;
  description?: string | null;
  coverImageUrl?: string | null;
  takeAllPriceVnd: number;
  status: string;
  sellerName?: string | null;
  items: readonly BundleJsonLdItemInput[];
  originUrl?: string;
}

function mapConditionToSchemaUrl(condition?: string | null): string {
  switch (condition) {
    case 'NEW':
      return 'https://schema.org/NewCondition';
    case 'FOR_PARTS':
      return 'https://schema.org/DamagedCondition';
    case 'LIKE_NEW':
    case 'GOOD':
    case 'FAIR':
    default:
      return 'https://schema.org/UsedCondition';
  }
}

/**
 * Tuần tự hóa JSON-LD chống XSS thoát thẻ `</script>` và phá dòng JS U+2028/U+2029.
 * Dùng trực tiếp với thẻ `<script type="application/ld+json">{serializeSafeJsonLd(data)}</script>`
 * của React 19 RSC (không chèn HTML thô vào DOM).
 */
export function serializeSafeJsonLd(data: Record<string, unknown>): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function toAbsoluteImageUrl(
  rawUrl: string | null | undefined,
  origin: string
): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('//')) return `https:${trimmed}`;
  return `${origin}${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
}

export function buildListingProductJsonLd(
  input: ListingJsonLdInput
): Record<string, unknown> {
  const origin = resolveCanonicalOrigin(input.originUrl);
  const itemUrl = `${origin}/items/${encodeURIComponent(input.slug)}`;
  const validImages = input.images
    .map((img) => toAbsoluteImageUrl(img, origin))
    .filter((img): img is string => img !== null);
  const availability =
    input.status === 'ACTIVE'
      ? 'https://schema.org/InStock'
      : 'https://schema.org/SoldOut';

  const offers: Record<string, unknown> = {
    '@type': 'Offer',
    url: itemUrl,
    priceCurrency: 'VND',
    price: input.isGiveaway ? 0 : Math.max(0, Math.round(input.priceVnd)),
    availability,
    itemCondition: mapConditionToSchemaUrl(input.condition),
  };

  if (input.sellerName) {
    offers.seller = {
      '@type': 'Person',
      name: input.sellerName,
    };
  }

  const product: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: input.title,
    description: input.description.trim().slice(0, 500),
    sku: input.id,
    url: itemUrl,
    itemCondition: mapConditionToSchemaUrl(input.condition),
    offers,
  };

  if (validImages.length > 0) {
    product.image = validImages;
  }
  if (input.categoryName) {
    product.category = input.categoryName;
  }

  return product;
}

export function buildBundleJsonLd(
  input: BundleJsonLdInput
): Record<string, unknown> {
  const origin = resolveCanonicalOrigin(input.originUrl);
  const bundleUrl = `${origin}/bundles/${encodeURIComponent(input.slug)}`;
  const activeItems = input.items.filter((item) => !item.isSold);
  const isAvailable = input.status === 'ACTIVE' && activeItems.length > 0;

  const images = [
    input.coverImageUrl,
    ...input.items.map((i) => i.imageUrl ?? null),
  ]
    .map((img) => toAbsoluteImageUrl(img, origin))
    .filter((img): img is string => img !== null);
  const uniqueImages = Array.from(new Set(images)).slice(0, 6);

  const productNode: Record<string, unknown> = {
    '@type': 'Product',
    '@id': `${bundleUrl}#product`,
    name: input.title,
    description: (input.description ?? `Combo dọn phòng sinh viên gồm ${input.items.length} món trên CamPass Hà Nội.`)
      .trim()
      .slice(0, 500),
    sku: input.id,
    url: bundleUrl,
    itemCondition: 'https://schema.org/UsedCondition',
    offers: {
      '@type': 'Offer',
      url: bundleUrl,
      priceCurrency: 'VND',
      price: Math.max(0, Math.round(input.takeAllPriceVnd)),
      availability: isAvailable
        ? 'https://schema.org/InStock'
        : 'https://schema.org/SoldOut',
      ...(input.sellerName
        ? {
            seller: {
              '@type': 'Person',
              name: input.sellerName,
            },
          }
        : {}),
    },
  };

  if (uniqueImages.length > 0) {
    productNode.image = uniqueImages;
  }

  const itemListNode: Record<string, unknown> = {
    '@type': 'ItemList',
    '@id': `${bundleUrl}#items`,
    name: `Danh sách món trong ${input.title}`,
    numberOfItems: input.items.length,
    itemListElement: input.items.map((item, idx) => {
      const absImg = toAbsoluteImageUrl(item.imageUrl, origin);
      return {
        '@type': 'ListItem',
        position: idx + 1,
        item: {
          '@type': 'Product',
          name: item.title,
          sku: item.id,
          itemCondition: 'https://schema.org/UsedCondition',
          ...(absImg ? { image: absImg } : {}),
          offers: {
            '@type': 'Offer',
            priceCurrency: 'VND',
            price: item.isGiveaway ? 0 : Math.max(0, Math.round(item.priceVnd)),
            availability: item.isSold
              ? 'https://schema.org/SoldOut'
              : 'https://schema.org/InStock',
          },
        },
      };
    }),
  };

  return {
    '@context': 'https://schema.org',
    '@graph': [productNode, itemListNode],
  };
}

export function buildBreadcrumbJsonLd(
  items: ReadonlyArray<{ name: string; path: string }>,
  originUrl?: string
): Record<string, unknown> {
  const origin = resolveCanonicalOrigin(originUrl);
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.name,
      item: item.path.startsWith('http')
        ? item.path
        : `${origin}${item.path.startsWith('/') ? '' : '/'}${item.path}`,
    })),
  };
}
