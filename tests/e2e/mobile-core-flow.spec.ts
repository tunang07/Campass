import { expect, test } from '@playwright/test';

test.describe('CamPass v4.0 Mobile-First E2E (390x844 Viewport)', () => {
  test('Đăng nhập -> Onboarding (Dynamic Age Gate 16+) -> Đăng tin -> Tìm kiếm -> Đặt hẹn', async ({
    page,
  }) => {
    const uniqueSuffix = Date.now().toString().slice(-6);
    const freshEmail = `sv_e2e_${uniqueSuffix}@vnu.edu.vn`;
    const freshUsername = `sv_vnu_${uniqueSuffix}`;

    // 1. Đăng nhập với email mới -> tự động chuyển hướng sang /onboarding
    await page.goto('/login');
    await page.getByLabel('Địa chỉ Email').fill(freshEmail);
    await page
      .getByRole('button', { name: /Tiếp tục bằng Email/i })
      .click();

    await expect(page).toHaveURL(/\/onboarding/);

    // 2. Onboarding 2 bước: Kiểm chứng Dynamic Age Gate chặn < 16 tuổi ở Bước 1, sau đó chọn trường cục bộ ở Bước 2
    await page.getByLabel('Ngày sinh', { exact: true }).selectOption('10');
    await page.getByLabel('Tháng sinh', { exact: true }).selectOption('5');
    await page.getByLabel('Năm sinh', { exact: true }).selectOption('2013');
    await expect(
      page.getByText(/Không đủ điều kiện độ tuổi/i)
    ).toBeVisible();

    await page.getByLabel('Năm sinh', { exact: true }).selectOption('2005');
    await page.getByLabel(/Username công khai/i).fill(freshUsername);
    await page.getByLabel(/Họ và tên hiển thị/i).fill('Hoàng Minh Châu');
    await page
      .getByRole('button', { name: /Tiếp tục chọn trường/i })
      .click();

    await page.getByRole('button', { name: 'BKHN (HUST)' }).click();
    await page.getByLabel(/Số điện thoại/i).fill('0986123456');
    await page
      .getByRole('button', { name: /Bắt đầu khám phá/i })
      .click();
    await expect(page).toHaveURL('/');

    // 3. Đăng tin pass giáo trình tại /sell
    await page.goto('/sell');
    const listingTitle = `Giáo trình Đại số tuyến tính VNU ${uniqueSuffix}`;
    await page.getByLabel('Tiêu đề tin đăng').fill(listingTitle);
    await page.getByLabel(/Giá pass tham khảo/i).fill('40000');
    await page.getByLabel(/Mã học phần/i).fill('MAT1093');
    await page
      .getByLabel('Mô tả chi tiết tình trạng')
      .fill('Sách giữ mới 98%, tặng kèm tập đề cương ôn thi cuối kỳ ĐHQGHN.');
    await page
      .getByRole('button', { name: /Đăng lên Bảng Tin Cộng Đồng Hà Nội/i })
      .click();

    await expect(page).toHaveURL(/\/items\//);
    await expect(
      page.getByRole('heading', { name: listingTitle })
    ).toBeVisible();

    // 4. Tìm kiếm tiếng Việt không dấu tại /search ("giai tich bach khoa")
    await page.goto('/search?q=giai+tich+bach+khoa');
    await expect(
      page.getByText(/Giải tích 1/i).first()
    ).toBeVisible();

    await page.getByText(/Giải tích 1/i).first().click();
    await expect(page).toHaveURL(/\/items\//);

    // 5. Đặt lịch hẹn xem đồ trực tiếp
    await page
      .getByRole('link', { name: /Đặt lịch hẹn xem đồ trực tiếp/i })
      .click();
    await expect(page).toHaveURL(/\/appointments\?newListing=/);

    await page
      .getByRole('button', { name: /Gửi Lời Mời Đặt Lịch Hẹn Xem Đồ/i })
      .click();

    await expect(page).toHaveURL(/\/appointments\/[0-9a-f-]+/);
    await expect(page.getByText('PENDING_ACCEPT').first()).toBeVisible();
  });
});
