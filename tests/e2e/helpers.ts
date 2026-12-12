import { expect, type Page } from '@playwright/test';

const HYDRATION_PATTERNS = [
  /hydration/i,
  /did not match/i,
  /didn't match/i,
  /server rendered html/i,
  /minified react error #(418|423|425)/i,
  /text content does not match/i,
];

export interface RuntimeGuard {
  errors: string[];
  assertClean: () => void;
}

/**
 * Gắn bộ giám sát runtime trên từng Playwright Page:
 * Tự động ghi nhận và fail test ngay lập tức nếu xuất hiện `pageerror`,
 * `console.error` nghiêm trọng, hoặc bất kỳ lỗi React Hydration Mismatch nào.
 */
export function attachRuntimeGuard(page: Page): RuntimeGuard {
  const errors: string[] = [];

  page.on('pageerror', (err) => {
    errors.push(`[pageerror] ${err.message}`);
  });

  page.on('console', (msg) => {
    const type = msg.type();
    const text = msg.text();

    if (HYDRATION_PATTERNS.some((re) => re.test(text))) {
      errors.push(`[hydration:${type}] ${text}`);
      return;
    }

    if (type === 'error') {
      // Bỏ qua thông báo HTTP 403/401 chủ đích do trình duyệt log khi test truy cập trái phép nếu cần
      if (/status of 40[13]/i.test(text)) {
        return;
      }
      errors.push(`[console.error] ${text}`);
    }
  });

  return {
    errors,
    assertClean() {
      expect(
        errors,
        `Phát hiện lỗi runtime / console.error / hydration:\n${errors.join('\n')}`
      ).toEqual([]);
    },
  };
}

/**
 * Kiểm chứng không có tràn ngang trên viewport hiện tại (`scrollWidth <= innerWidth`).
 */
export async function assertNoHorizontalOverflow(page: Page, label: string): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));

  expect(
    metrics.scrollWidth,
    `[${label}] Tràn ngang: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`
  ).toBeLessThanOrEqual(metrics.innerWidth);
}

/**
 * Kiểm chứng 100% ảnh `<img>` đang hiển thị đều tải hoàn tất (`complete && naturalWidth > 0`).
 */
export async function assertAllVisibleImagesLoaded(
  page: Page,
  label: string
): Promise<number> {
  await page.waitForLoadState('networkidle');

  // Chờ các ảnh lazy đang trong viewport hoàn tất tải
  const result = await page.evaluate(async () => {
    const imgs = Array.from(document.querySelectorAll('img')).filter((img) => {
      const style = window.getComputedStyle(img);
      const rect = img.getBoundingClientRect();
      return (
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        rect.width > 0 &&
        rect.height > 0
      );
    });

    // Với ảnh lazy ngoài khung nhìn: chuyển eager + cuộn tuần tự để trình duyệt nạp hoàn tất
    for (const img of imgs) {
      if (img.complete && img.naturalWidth > 0) continue;
      if (img.loading === 'lazy') {
        img.loading = 'eager';
      }
      img.scrollIntoView({ block: 'center' });
      await new Promise<void>((resolve) => {
        if (img.complete && img.naturalWidth > 0) {
          resolve();
          return;
        }
        const timer = window.setTimeout(resolve, 6000);
        const done = () => {
          window.clearTimeout(timer);
          resolve();
        };
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
      });
    }
    window.scrollTo({ top: 0, behavior: 'instant' });

    const broken = imgs
      .filter((img) => !img.complete || img.naturalWidth <= 0)
      .map((img) => ({
        src: img.currentSrc || img.getAttribute('src') || '(empty)',
        alt: img.alt,
        complete: img.complete,
        naturalWidth: img.naturalWidth,
      }));

    return { total: imgs.length, broken };
  });

  expect(
    result.total,
    `[${label}] Cần có ít nhất 1 ảnh hiển thị trên trang`
  ).toBeGreaterThan(0);
  expect(
    result.broken,
    `[${label}] Phát hiện ảnh vỡ / chưa tải xong:\n${JSON.stringify(result.broken, null, 2)}`
  ).toEqual([]);

  return result.total;
}

/**
 * Đăng nhập nhanh bằng tài khoản mẫu Local Demo (`ALLOW_LOCAL_DEMO_AUTH=true`) mà không tạo rác DB.
 */
export async function signInAsDemoAccount(
  page: Page,
  account: 'minh' | 'linh' | 'admin'
): Promise<void> {
  const labelPattern =
    account === 'admin'
      ? /Ban Điều Hành \(ADMIN\)/i
      : account === 'linh'
        ? /Linh \(SV FPT Hòa Lạc/i
        : /Minh \(SV Bách Khoa/i;

  await page.goto('/login', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: labelPattern }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), {
    timeout: 15_000,
  });
  await page.waitForLoadState('networkidle');
}
