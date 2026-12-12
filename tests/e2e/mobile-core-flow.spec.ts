import { expect, test } from '@playwright/test';
import {
  assertAllVisibleImagesLoaded,
  assertNoHorizontalOverflow,
  attachRuntimeGuard,
  signInAsDemoAccount,
} from './helpers';

test.describe('Storefront & Account Core Flow — Mobile 390x844', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });

  test('Homepage Above-the-Fold, 100% ảnh hợp lệ, 0 tràn ngang & điều hướng URL-First sang /items/[slug]', async ({
    page,
  }) => {
    const guard = attachRuntimeGuard(page);

    await page.goto('/', { waitUntil: 'networkidle' });
    await assertNoHorizontalOverflow(page, 'home-mobile');

    // Thẻ sản phẩm đầu tiên xuất hiện ngay Above-the-Fold trên 390x844
    const firstCard = page.locator('article').first();
    await expect(firstCard).toBeVisible();
    const firstCardBox = await firstCard.boundingBox();
    expect(firstCardBox).not.toBeNull();
    expect(
      firstCardBox!.y,
      `Thẻ sản phẩm đầu tiên phải nằm trong Above-the-Fold (y=${firstCardBox!.y} < 844)`
    ).toBeLessThan(844);

    // 100% ảnh <img> hiển thị đạt complete && naturalWidth > 0
    await assertAllVisibleImagesLoaded(page, 'home-mobile');

    // MobileBottomNav hiển thị trên trang chủ
    await expect(page.locator('[data-shell="mobile-bottom-nav"]')).toBeVisible();

    // Điều hướng URL-First thẳng sang /items/[slug]
    const firstItemLink = firstCard.locator('a[href^="/items/"]').first();
    const expectedHref = await firstItemLink.getAttribute('href');
    expect(expectedHref).toMatch(/^\/items\/.+/);

    await firstItemLink.click();
    await expect(page).toHaveURL(/\/items\/.+/);
    await page.waitForLoadState('networkidle');
    await assertNoHorizontalOverflow(page, 'item-detail-mobile');

    // Trên /items/[slug] mobile: hiển thị Sticky Bottom Action Bar và ẩn MobileBottomNav
    await expect(page.locator('[data-shell="item-mobile-action-bar"]')).toBeVisible();
    await expect(page.locator('[data-shell="mobile-bottom-nav"]')).toHaveCount(0);

    // page.goBack() quay về trang chủ trơn tru
    await page.goBack({ waitUntil: 'networkidle' });
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('[data-shell="mobile-bottom-nav"]')).toBeVisible();

    guard.assertClean();
  });

  test('Tìm kiếm tiếng Việt không dấu (/search) & mở Bottom Sheet bộ lọc cập nhật URL trên Mobile', async ({
    page,
  }) => {
    const guard = attachRuntimeGuard(page);

    // 1. Tìm "giai tich" (không dấu)
    await page.goto('/search?q=giai+tich', { waitUntil: 'networkidle' });
    await assertNoHorizontalOverflow(page, 'search-giai-tich-mobile');
    await expect(page.getByText(/Giải tích 1/i).first()).toBeVisible();

    // 2. Tìm "casio"
    await page.goto('/search?q=casio', { waitUntil: 'networkidle' });
    await assertNoHorizontalOverflow(page, 'search-casio-mobile');
    await expect(page.getByText(/Casio FX-580VN X/i).first()).toBeVisible();

    // 3. Mở Bottom Sheet "Bộ lọc" trên Mobile 390x844 và áp dụng bộ lọc cập nhật URL
    await page.goto('/search', { waitUntil: 'networkidle' });
    const filterButton = page.getByRole('button', { name: /Bộ lọc/i }).first();
    await expect(filterButton).toBeVisible();
    await filterButton.click();

    await expect(page.getByText('Bộ lọc tìm kiếm')).toBeVisible();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Tặng 0đ' }).click();
    await dialog.getByRole('button', { name: /Áp dụng/i }).click();

    await expect(page).toHaveURL(/giveaway=1/);
    await page.waitForLoadState('networkidle');
    await assertNoHorizontalOverflow(page, 'search-filtered-mobile');

    guard.assertClean();
  });

  test('Combo /bundles/[slug]: Checklist tương tác & Poster PNG (/api/og/bundle/[slug]?format=square)', async ({
    page,
    request,
  }) => {
    const guard = attachRuntimeGuard(page);

    await page.goto('/bundles', { waitUntil: 'networkidle' });
    await assertNoHorizontalOverflow(page, 'bundles-list-mobile');

    const bundleLink = page
      .locator('a[href^="/bundles/"]:not([href="/bundles/new"])')
      .first();
    await expect(bundleLink).toBeVisible();
    const bundleHref = await bundleLink.getAttribute('href');
    expect(bundleHref).toMatch(/^\/bundles\/[^/]+$/);
    const slug = bundleHref!.replace('/bundles/', '');

    await bundleLink.click();
    await expect(page).toHaveURL(new RegExp(`/bundles/${slug}$`));
    await page.waitForLoadState('networkidle');
    await assertNoHorizontalOverflow(page, 'bundle-detail-mobile');

    // Kiểm chứng Checklist filter tương tác (Còn hàng / Đã pass)
    const activeTab = page.getByRole('tab', { name: /^Còn hàng \(/i });
    const passedTab = page.getByRole('tab', { name: /^Đã pass \(/i });
    await expect(activeTab).toBeVisible();
    await expect(passedTab).toBeVisible();

    await passedTab.click();
    await expect(passedTab).toHaveAttribute('aria-selected', 'true');
    await activeTab.click();
    await expect(activeTab).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText(/món đang chờ/i).first()).toBeVisible();

    // Kiểm chứng endpoint Poster Collage PNG (HTTP 200, image/png, magic bytes 89 50 4E 47)
    const ogRes = await request.get(`/api/og/bundle/${slug}?format=square`);
    expect(ogRes.status()).toBe(200);
    expect(ogRes.headers()['content-type']).toContain('image/png');
    const pngBytes = await ogRes.body();
    expect(pngBytes.length).toBeGreaterThan(1000);
    expect(pngBytes[0]).toBe(0x89);
    expect(pngBytes[1]).toBe(0x50);
    expect(pngBytes[2]).toBe(0x4e);
    expect(pngBytes[3]).toBe(0x47);

    guard.assertClean();
  });

  test('Kênh cá nhân & Chat (/dashboard/saved, /wishlist, /bundles, /messages) không tràn ngang & không Footer/BottomNav ở /messages', async ({
    page,
  }) => {
    const guard = attachRuntimeGuard(page);

    await signInAsDemoAccount(page, 'minh');

    // 1. /dashboard/saved
    await page.goto('/dashboard/saved', { waitUntil: 'networkidle' });
    await assertNoHorizontalOverflow(page, 'dashboard-saved-mobile');
    await expect(page.locator('[data-account-workspace="true"]')).toBeVisible();

    // 2. /dashboard/wishlist (Giỏ săn giáo trình theo kỳ)
    await page.goto('/dashboard/wishlist', { waitUntil: 'networkidle' });
    await assertNoHorizontalOverflow(page, 'dashboard-wishlist-mobile');
    await expect(page.getByRole('tab', { name: /Giỏ săn theo kỳ/i })).toBeVisible();
    await page.locator('#hunt-input').fill('Casio FX-580VN X\nĐèn bàn học');
    await page
      .getByRole('button', { name: /Săn giáo trình & gom theo người bán/i })
      .click();
    await expect(page.getByTestId('hunt-results')).toBeVisible();
    await assertNoHorizontalOverflow(page, 'dashboard-wishlist-results-mobile');

    // 3. /dashboard/bundles
    await page.goto('/dashboard/bundles', { waitUntil: 'networkidle' });
    await assertNoHorizontalOverflow(page, 'dashboard-bundles-mobile');
    await expect(
      page.getByRole('heading', { name: /Combo dọn phòng của tôi/i })
    ).toBeVisible();

    // 4. /messages — full-bleed mobile keyboard-safe, KHÔNG Footer, KHÔNG MobileBottomNav, KHÔNG sidebar bọc thừa
    await page.goto('/messages', { waitUntil: 'networkidle' });
    await assertNoHorizontalOverflow(page, 'messages-mobile');
    await expect(page.locator('[data-shell="storefront-footer"]')).toHaveCount(0);
    await expect(page.locator('[data-shell="mobile-bottom-nav"]')).toHaveCount(0);
    await expect(page.locator('[data-account-workspace="true"]')).toHaveCount(0);

    guard.assertClean();
  });
});

test.describe('Storefront Core Flow — Desktop 1440x900', () => {
  test.use({
    viewport: { width: 1440, height: 900 },
    isMobile: false,
    hasTouch: false,
  });

  test('Trang chủ & Tìm kiếm Desktop: Above-the-Fold, 100% ảnh hợp lệ, 0 tràn ngang & URL-First navigation', async ({
    page,
  }) => {
    const guard = attachRuntimeGuard(page);

    await page.goto('/', { waitUntil: 'networkidle' });
    await assertNoHorizontalOverflow(page, 'home-desktop');
    await expect(page.locator('[data-shell="storefront-header"]')).toBeVisible();
    await expect(page.locator('[data-shell="storefront-footer"]')).toBeVisible();

    const firstCard = page.locator('article').first();
    await expect(firstCard).toBeVisible();
    const box = await firstCard.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y).toBeLessThan(900);

    await assertAllVisibleImagesLoaded(page, 'home-desktop');

    // Tìm kiếm tiếng Việt không dấu trên Desktop
    await page.goto('/search?q=giai+tich', { waitUntil: 'networkidle' });
    await assertNoHorizontalOverflow(page, 'search-desktop');
    await expect(page.getByText(/Giải tích 1/i).first()).toBeVisible();

    // Điều hướng URL-First sang chi tiết sản phẩm rồi goBack()
    await page.locator('article a[href^="/items/"]').first().click();
    await expect(page).toHaveURL(/\/items\/.+/);
    await page.waitForLoadState('networkidle');
    await assertNoHorizontalOverflow(page, 'item-detail-desktop');

    await page.goBack({ waitUntil: 'networkidle' });
    await expect(page).toHaveURL(/\/search\?q=giai\+tich/);

    guard.assertClean();
  });
});
