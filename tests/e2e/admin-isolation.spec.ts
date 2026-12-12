import { expect, test } from '@playwright/test';
import {
  assertNoHorizontalOverflow,
  attachRuntimeGuard,
  signInAsDemoAccount,
} from './helpers';

const ADMIN_ROUTES = ['/admin', '/admin/moderation', '/admin/users'] as const;

test.describe('Admin Back-Office Isolation & RBAC E2E', () => {
  test.use({
    viewport: { width: 1440, height: 900 },
    isMobile: false,
    hasTouch: false,
  });

  test('Khách chưa đăng nhập bị chuyển hướng về /login khi truy cập /admin/*', async ({
    page,
  }) => {
    const guard = attachRuntimeGuard(page);

    for (const route of ADMIN_ROUTES) {
      await page.goto(route, { waitUntil: 'networkidle' });
      await expect(page).toHaveURL(
        new RegExp(`/login\\?next=${encodeURIComponent(route)}`)
      );
      await expect(page.locator('[data-shell="admin"]')).toHaveCount(0);
      await expect(page.locator('[data-shell="admin-sidebar"]')).toHaveCount(0);
    }

    guard.assertClean();
  });

  test('User thường bị chặn bằng màn hình 403 Back-Office trên mọi tuyến /admin/* và không lộ dữ liệu quản trị', async ({
    page,
  }) => {
    const guard = attachRuntimeGuard(page);

    await signInAsDemoAccount(page, 'minh');

    for (const route of ADMIN_ROUTES) {
      const response = await page.goto(route, { waitUntil: 'networkidle' });
      expect(response).not.toBeNull();
      const headers = response!.headers();
      expect(headers['cache-control'] ?? '').toContain('no-store');
      expect(headers['x-robots-tag'] ?? '').toContain('noindex');

      // Hiển thị đúng màn hình 403 Back-Office, 0 Storefront chrome, 0 Admin data
      await expect(page.locator('[data-shell="admin-forbidden"]')).toBeVisible();
      await expect(
        page.getByText(/403 — Không có quyền truy cập khu vực quản trị/i)
      ).toBeVisible();
      await expect(page.locator('[data-shell="admin-sidebar"]')).toHaveCount(0);
      await expect(page.locator('[data-shell="storefront-header"]')).toHaveCount(0);
      await expect(page.locator('[data-shell="storefront-footer"]')).toHaveCount(0);
      await expect(page.locator('[data-shell="mobile-bottom-nav"]')).toHaveCount(0);

      // Không rò rỉ nội dung KPI / sổ cái / quản trị
      await expect(page.getByText('50 bút toán CamCoin mới nhất')).toHaveCount(0);
      await expect(page.getByText('Hàng đợi kiểm duyệt')).toHaveCount(0);
    }

    guard.assertClean();
  });

  test('Admin (campass_admin) vận hành đầy đủ 3 phân hệ, 0 Storefront chrome, headers no-store/noindex & 0 lộ SĐT', async ({
    page,
  }) => {
    const guard = attachRuntimeGuard(page);

    await signInAsDemoAccount(page, 'admin');

    // 1. Kiểm chứng Isolation, HTTP Headers và Layout trên cả 3 route cốt lõi
    for (const route of ADMIN_ROUTES) {
      const response = await page.goto(route, { waitUntil: 'networkidle' });
      expect(response).not.toBeNull();
      expect(response!.status()).toBe(200);

      const headers = response!.headers();
      expect(headers['cache-control'] ?? '').toContain('no-store');
      expect(headers['x-robots-tag'] ?? '').toContain('noindex');

      // Có đúng AdminShell + AdminSidebar + AdminTopbar
      await expect(page.locator('[data-shell="admin"]')).toBeVisible();
      await expect(page.locator('[data-shell="admin-sidebar"]')).toBeVisible();
      await expect(page.locator('[data-shell="admin-topbar"]')).toBeVisible();

      // 0 thành phần Storefront
      await expect(page.locator('[data-shell="storefront-header"]')).toHaveCount(0);
      await expect(page.locator('[data-shell="storefront-footer"]')).toHaveCount(0);
      await expect(page.locator('[data-shell="mobile-bottom-nav"]')).toHaveCount(0);

      await assertNoHorizontalOverflow(page, `admin-desktop:${route}`);
    }

    // 2. /admin (Operations Overview): 4 KPI + #system-health
    await page.goto('/admin', { waitUntil: 'networkidle' });
    await expect(page.getByText('Tin đang mở')).toBeVisible();
    await expect(page.getByText('Báo cáo chờ duyệt')).toBeVisible();
    await expect(page.getByText('Lịch hẹn thành công / Bùng hẹn')).toBeVisible();
    await expect(page.getByText('Thành viên .edu.vn')).toBeVisible();
    await expect(page.locator('#system-health')).toBeVisible();

    // 3. /admin/moderation: chuyển Tab 1 (Hàng đợi) <-> Tab 2 (Quản lý tin đăng & Combo) + tìm kiếm không dấu
    await page.goto('/admin/moderation', { waitUntil: 'networkidle' });
    await expect(
      page.getByRole('link', { name: 'Hàng đợi kiểm duyệt' })
    ).toBeVisible();

    await page
      .getByRole('link', { name: /Quản lý tin đăng & Combo/i })
      .click();
    await expect(page).toHaveURL(/\/admin\/moderation\?tab=manage/);
    await page.waitForLoadState('networkidle');
    await assertNoHorizontalOverflow(page, 'admin-moderation-manage');

    const listingSearch = page.getByLabel('Tìm tin đăng');
    await listingSearch.fill('giai tich');
    await listingSearch
      .locator('xpath=ancestor::form')
      .getByRole('button', { name: 'Lọc' })
      .click();
    await expect(page).toHaveURL(/q=giai\+tich/);
    await page.waitForLoadState('networkidle');
    await expect(page.getByText(/Giải tích 1/i).first()).toBeVisible();

    // 4. /admin/users: Tab 1 (Thành viên & tìm kiếm) + kiểm chứng 0 SĐT thô trên DOM + Tab 2 (Sổ cái & Safe Spots)
    await page.goto('/admin/users', { waitUntil: 'networkidle' });
    const memberSearch = page.getByLabel('Tìm thành viên');
    await memberSearch.fill('minh_bk_k68');
    await memberSearch
      .locator('xpath=ancestor::form')
      .getByRole('button', { name: 'Lọc' })
      .click();
    await expect(page).toHaveURL(/q=minh_bk_k68/);
    await page.waitForLoadState('networkidle');
    await expect(page.getByText('@minh_bk_k68')).toBeVisible();

    // Đảm bảo không lộ bất kỳ SĐT demo nào trong HTML của Admin
    const usersPageText = await page.locator('body').innerText();
    expect(usersPageText).not.toContain('0988112233');
    expect(usersPageText).not.toContain('0977223344');
    expect(usersPageText).not.toContain('0912334455');
    expect(usersPageText).not.toContain('0909887766');

    // Chuyển sang Tab 2: Sổ cái CamCoin & Điểm hẹn an toàn
    await page
      .getByRole('link', { name: /Sổ cái CamCoin & Điểm hẹn an toàn/i })
      .click();
    await expect(page).toHaveURL(/\/admin\/users\?tab=ledger/);
    await page.waitForLoadState('networkidle');
    await assertNoHorizontalOverflow(page, 'admin-users-ledger');
    await expect(page.getByText(/50 bút toán CamCoin mới nhất/i)).toBeVisible();
    await expect(
      page.getByText(/Điểm hẹn công cộng an toàn Hà Nội/i)
    ).toBeVisible();
    expect(await page.getByRole('switch').count()).toBeGreaterThan(0);

    // 5. Kiểm tra nhanh responsive Admin trên Mobile 390x844 (mở menu drawer, 0 tràn ngang)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/admin', { waitUntil: 'networkidle' });
    await assertNoHorizontalOverflow(page, 'admin-mobile');
    await page.getByRole('button', { name: 'Mở menu quản trị' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');

    guard.assertClean();
  });
});
