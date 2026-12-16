import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  formatVnDate,
  formatVnDateTime,
  parseVnDatetimeLocalInput,
  toVnDatetimeLocalInput,
} from '@/lib/datetime-vn';
import {
  buildBundleJsonLd,
  buildListingProductJsonLd,
  serializeSafeJsonLd,
} from '@/lib/seo/json-ld';
import {
  DistrictLandmarkSelect,
  type DistrictLandmarkOption,
} from '@/components/shared/DistrictLandmarkSelect';
import { CampusClusterPicker } from '@/components/layout/CampusClusterPicker';
import NotFound from '@/app/not-found';
import StorefrontError from '@/app/(storefront)/error';
import AccountError from '@/app/(account)/error';
import AdminError from '@/app/admin/error';
import AccountLoading from '@/app/(account)/loading';
import MessagesLoading from '@/app/(account)/messages/loading';
import AppointmentsLoading from '@/app/(account)/appointments/loading';
import DashboardLoading from '@/app/(account)/dashboard/loading';
import AdminLoading from '@/app/admin/loading';

const ROOT_DIR = process.cwd();
const COMPONENTS_DIR = path.join(ROOT_DIR, 'src', 'components');
const SRC_DIR = path.join(ROOT_DIR, 'src');

function walkFiles(dir: string, exts: readonly string[]): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(fullPath);
    }
  }
  return results;
}

function countLines(filePath: string): number {
  const content = fs.readFileSync(filePath, 'utf8');
  return content.split(/\r?\n/).length;
}

describe('Prompt 08 — Frontend Architecture, UX, Timezone & Safe SEO', () => {
  it('Test 1: enforces <= 380 LOC ceiling across 100% of src/components/**/*.tsx and cleans up singular src/components/listing/', () => {
    const tsxFiles = walkFiles(COMPONENTS_DIR, ['.tsx']);
    expect(tsxFiles.length).toBeGreaterThan(20);

    const violations = tsxFiles
      .map((file) => ({
        file: path.relative(ROOT_DIR, file).replace(/\\/g, '/'),
        lines: countLines(file),
      }))
      .filter((entry) => entry.lines > 380);

    expect(violations).toEqual([]);

    // Singular directory src/components/listing must be merged into src/components/listings
    expect(fs.existsSync(path.join(COMPONENTS_DIR, 'listing'))).toBe(false);
    expect(
      fs.existsSync(path.join(COMPONENTS_DIR, 'listings', 'ItemActionColumn.tsx'))
    ).toBe(true);
    expect(
      fs.existsSync(path.join(COMPONENTS_DIR, 'listings', 'ListingGallery.tsx'))
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(COMPONENTS_DIR, 'listings', 'ListingViewTracker.tsx')
      )
    ).toBe(true);

    // Raw vaul import must be encapsulated strictly inside src/components/ui/drawer.tsx
    const rawVaulImporters = walkFiles(COMPONENTS_DIR, ['.ts', '.tsx'])
      .filter(
        (file) =>
          path.relative(COMPONENTS_DIR, file).replace(/\\/g, '/') !==
          'ui/drawer.tsx'
      )
      .filter((file) =>
        /from\s+['"]vaul['"]/.test(fs.readFileSync(file, 'utf8'))
      );
    expect(rawVaulImporters).toEqual([]);
  });

  it('Test 2: formats and round-trips Asia/Ho_Chi_Minh datetimes deterministically across UTC midnight boundary', () => {
    const utcMidnightCross = '2026-12-16T18:30:00.000Z';
    const expectedInstant = new Date(utcMidnightCross);

    // 18:30 UTC on 2026-12-16 == 01:30 on 2026-12-17 in Asia/Ho_Chi_Minh (UTC+7)
    expect(formatVnDate(utcMidnightCross)).toBe('17/12/2026');
    expect(formatVnDateTime(utcMidnightCross)).toContain('17/12/2026');
    expect(formatVnDateTime(utcMidnightCross)).toContain('01:30');

    const localInputValue = toVnDatetimeLocalInput(expectedInstant);
    expect(localInputValue).toBe('2026-12-17T01:30');

    const roundTripped = parseVnDatetimeLocalInput(localInputValue);
    expect(roundTripped).not.toBeNull();
    expect(roundTripped?.getTime()).toBe(expectedInstant.getTime());

    // Invalid calendar date must return null
    expect(parseVnDatetimeLocalInput('2026-02-31T10:00')).toBeNull();
  });

  it('Test 3: serializes XSS-proof JSON-LD via React 19 <script> with zero dangerouslySetInnerHTML across src/**', () => {
    const xssTitle = 'Áo khoác </script><script>alert("xss")</script> & Sách';
    const payload = buildListingProductJsonLd({
      id: '11111111-1111-4111-8111-111111111111',
      slug: 'ao-khoac-test',
      title: xssTitle,
      description: 'Mô tả có ký tự <script> & \u2028 xuống dòng \u2029 an toàn',
      images: ['https://cdn.campass.vn/item-1.webp'],
      priceVnd: 120000,
      isGiveaway: false,
      status: 'ACTIVE',
      condition: 'LIKE_NEW',
      categoryName: 'Thời trang',
      sellerName: 'Nguyễn Minh',
    });

    const serialized = serializeSafeJsonLd(payload);
    expect(serialized).not.toContain('</script>');
    expect(serialized).toContain('\\u003c/script\\u003e');
    expect(serialized).toContain('\\u0026');
    expect(serialized).not.toContain('\u2028');
    expect(serialized).not.toContain('\u2029');

    const renderedScript = renderToStaticMarkup(
      React.createElement(
        'script',
        { type: 'application/ld+json' },
        serialized
      )
    );
    expect(renderedScript.startsWith('<script type="application/ld+json">')).toBe(
      true
    );
    expect(renderedScript.endsWith('</script>')).toBe(true);

    const innerJson = renderedScript
      .replace(/^<script type="application\/ld\+json">/, '')
      .replace(/<\/script>$/, '');
    expect(innerJson).not.toContain('</script>');

    const parsed = JSON.parse(innerJson) as {
      '@type': string;
      name: string;
      offers: { priceCurrency: string; price: number; availability: string };
    };
    expect(parsed['@type']).toBe('Product');
    expect(parsed.name).toBe(xssTitle);
    expect(parsed.offers.priceCurrency).toBe('VND');
    expect(parsed.offers.price).toBe(120000);
    expect(parsed.offers.availability).toBe('https://schema.org/InStock');

    // Bundle JSON-LD also escapes cleanly
    const bundleSerialized = serializeSafeJsonLd(
      buildBundleJsonLd({
        id: '22222222-2222-4222-8222-222222222222',
        slug: 'combo-don-phong',
        title: 'Combo </script> Dọn Phòng',
        takeAllPriceVnd: 350000,
        status: 'ACTIVE',
        items: [
          {
            id: 'item-1',
            title: 'Quạt cây',
            priceVnd: 200000,
            isGiveaway: false,
            isSold: false,
          },
        ],
      })
    );
    expect(bundleSerialized).not.toContain('</script>');
    expect(() => JSON.parse(bundleSerialized)).not.toThrow();

    // Scan entire src/** for zero dangerouslySetInnerHTML or .innerHTML
    const allSrcFiles = walkFiles(SRC_DIR, ['.ts', '.tsx', '.js', '.jsx']);
    const unsafeDomMatches: string[] = [];
    for (const file of allSrcFiles) {
      const text = fs.readFileSync(file, 'utf8');
      if (
        text.includes('dangerouslySetInnerHTML') ||
        /\.innerHTML\b/.test(text)
      ) {
        unsafeDomMatches.push(path.relative(ROOT_DIR, file));
      }
    }
    expect(unsafeDomMatches).toEqual([]);
  });

  it('Test 4: enforces MINOR_16_17 safe landmarks in DistrictLandmarkSelect and SSR-renders NotFound, skeletons, and mobile CampusClusterPicker', () => {
    const mixedLandmarks: DistrictLandmarkOption[] = [
      {
        id: 1,
        name: 'Cổng chính ĐH Bách Khoa (Có bảo vệ)',
        district: 'HAI_BA_TRUNG',
        isMinorSafeSpot: true,
        safeSpotHint: 'Bốt bảo vệ cổng Parabol',
      },
      {
        id: 2,
        name: 'Ngõ trọ Tạ Quang Bửu (Không an toàn 16-17)',
        district: 'HAI_BA_TRUNG',
        isMinorSafeSpot: false,
        safeSpotHint: 'Hẻm nhỏ cuối ngõ',
      },
      {
        id: 3,
        name: 'Thư viện Tạ Quang Bửu (Có camera)',
        district: 'HAI_BA_TRUNG',
        isMinorSafeSpot: true,
        safeSpotHint: 'Sảnh tầng 1 thư viện',
      },
    ];

    const minorSelectHtml = renderToStaticMarkup(
      React.createElement(DistrictLandmarkSelect, {
        landmarks: mixedLandmarks,
        ageTier: 'MINOR_16_17',
        district: 'HAI_BA_TRUNG',
        landmarkId: 1,
        onDistrictChange: () => {},
        onLandmarkChange: () => {},
      })
    );

    expect(minorSelectHtml).toContain('Cổng chính ĐH Bách Khoa (Có bảo vệ)');
    expect(minorSelectHtml).toContain('Thư viện Tạ Quang Bửu (Có camera)');
    expect(minorSelectHtml).not.toContain(
      'Ngõ trọ Tạ Quang Bửu (Không an toàn 16-17)'
    );

    // NotFound 404 page renders cleanly with Vietnamese copy & navigation links
    const notFoundHtml = renderToStaticMarkup(React.createElement(NotFound));
    expect(notFoundHtml).toContain('Món đồ hoặc trang này đã chuyển trọ rồi!');
    expect(notFoundHtml).toContain('href="/"');
    expect(notFoundHtml).toContain('href="/search"');
    expect(notFoundHtml).toContain('href="/bundles"');

    // All 5 loading skeletons render cleanly
    const skeletonHtmls = [
      renderToStaticMarkup(React.createElement(AccountLoading)),
      renderToStaticMarkup(React.createElement(MessagesLoading)),
      renderToStaticMarkup(React.createElement(AppointmentsLoading)),
      renderToStaticMarkup(React.createElement(DashboardLoading)),
      renderToStaticMarkup(React.createElement(AdminLoading)),
    ];
    for (const html of skeletonHtmls) {
      expect(html).toContain('aria-busy="true"');
      expect(html).toContain('animate-pulse');
    }

    // Mobile CampusClusterPicker renders cleanly and is NOT hidden on mobile
    const pickerHtml = renderToStaticMarkup(
      React.createElement(CampusClusterPicker)
    );
    expect(pickerHtml).toContain('Chọn khu vực và cụm trường Hà Nội');
    expect(pickerHtml).not.toMatch(/class="[^"]*hidden md:block/);
  });

  it('Test 5: verifies App Router boundary files exist and export valid components', () => {
    const requiredBoundaryFiles = [
      'src/app/not-found.tsx',
      'src/app/(storefront)/error.tsx',
      'src/app/(account)/error.tsx',
      'src/app/admin/error.tsx',
      'src/app/(account)/loading.tsx',
      'src/app/(account)/messages/loading.tsx',
      'src/app/(account)/appointments/loading.tsx',
      'src/app/(account)/dashboard/loading.tsx',
      'src/app/admin/loading.tsx',
    ];

    for (const relPath of requiredBoundaryFiles) {
      expect(fs.existsSync(path.join(ROOT_DIR, relPath))).toBe(true);
    }

    expect(typeof NotFound).toBe('function');
    expect(typeof StorefrontError).toBe('function');
    expect(typeof AccountError).toBe('function');
    expect(typeof AdminError).toBe('function');
    expect(typeof AccountLoading).toBe('function');
    expect(typeof MessagesLoading).toBe('function');
    expect(typeof AppointmentsLoading).toBe('function');
    expect(typeof DashboardLoading).toBe('function');
    expect(typeof AdminLoading).toBe('function');

    // Verify error boundaries render safe digest without leaking raw error stack/message
    const sampleError = Object.assign(
      new Error('RAW_SQL_ERROR_SELECT_PASSWORD_FROM_USERS'),
      { digest: 'DIGEST_P08_OK' }
    );
    const storefrontErrHtml = renderToStaticMarkup(
      React.createElement(StorefrontError, {
        error: sampleError,
        reset: () => {},
      })
    );
    expect(storefrontErrHtml).toContain('DIGEST_P08_OK');
    expect(storefrontErrHtml).toContain('Thử tải lại');
    expect(storefrontErrHtml).not.toContain(
      'RAW_SQL_ERROR_SELECT_PASSWORD_FROM_USERS'
    );
  });
});
