import React from 'react';
import Link from 'next/link';
import { resolvePublicSupportEmail } from '@/lib/domain';

export function StorefrontFooter(): React.JSX.Element {
  const supportEmail = resolvePublicSupportEmail(
    process.env.NEXT_PUBLIC_SUPPORT_EMAIL
  );

  return (
    <footer
      data-shell="storefront-footer"
      className="border-t border-[#E7E5E0] bg-[#F5F4F0] pb-24 pt-10 text-xs text-[#57534E] lg:pb-10"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="grid gap-8 sm:grid-cols-3">
          <div className="space-y-2.5">
            <div className="flex items-center gap-2 font-semibold tracking-tight text-[#1C1917]">
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#065F46] text-xs font-bold text-white">
                C
              </span>
              <span>CamPass Hà Nội</span>
            </div>
            <p className="leading-relaxed text-[#57534E]">
              Chợ trao đổi giáo trình, đồ học tập và đồ phòng trọ dành cho sinh
              viên Hà Nội.
            </p>
            <p className="text-xs text-[#57534E]">
              Hỗ trợ:{' '}
              <a
                href={`mailto:${supportEmail}`}
                className="font-medium text-[#1C1917] transition-colors hover:text-[#065F46] hover:underline"
              >
                {supportEmail}
              </a>
            </p>
          </div>

          <div className="space-y-2">
            <p className="font-semibold tracking-tight text-[#1C1917]">
              An toàn và quy định
            </p>
            <ul className="space-y-1.5 text-[#57534E]">
              <li>
                <Link
                  href="/safety"
                  className="transition-colors hover:text-[#1C1917] hover:underline"
                >
                  Hướng dẫn gặp mặt an toàn
                </Link>
              </li>
              <li>
                <Link
                  href="/terms"
                  className="transition-colors hover:text-[#1C1917] hover:underline"
                >
                  Điều khoản sử dụng
                </Link>
              </li>
              <li>
                <Link
                  href="/privacy"
                  className="transition-colors hover:text-[#1C1917] hover:underline"
                >
                  Chính sách bảo mật
                </Link>
              </li>
              <li>
                <Link
                  href="/dashboard/privacy"
                  className="transition-colors hover:text-[#1C1917] hover:underline"
                >
                  Quyền riêng tư
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-2">
            <p className="font-semibold tracking-tight text-[#1C1917]">
              Khám phá nhanh
            </p>
            <ul className="space-y-1.5 text-[#57534E]">
              <li>
                <Link
                  href="/book-swap"
                  className="transition-colors hover:text-[#1C1917] hover:underline"
                >
                  Đổi sách theo mã môn
                </Link>
              </li>
              <li>
                <Link
                  href="/bundles"
                  className="transition-colors hover:text-[#1C1917] hover:underline"
                >
                  Combo dọn phòng
                </Link>
              </li>
              <li>
                <Link
                  href="/search?giveaway=1"
                  className="transition-colors hover:text-[#1C1917] hover:underline"
                >
                  Góc tặng 0đ
                </Link>
              </li>
              <li>
                <Link
                  href="/search?lane=NEW_DORM_ESSENTIALS"
                  className="transition-colors hover:text-[#1C1917] hover:underline"
                >
                  Tiện ích trọ mới
                </Link>
              </li>
              <li>
                <Link
                  href="/dashboard/verification"
                  className="transition-colors hover:text-[#1C1917] hover:underline"
                >
                  Xác thực sinh viên .edu.vn
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-[#E7E5E0] pt-4 text-xs text-[#78716C]">
          <p>© CamPass Hà Nội</p>
          <p>Gặp mặt trực tiếp, kiểm tra đồ trước khi thanh toán.</p>
        </div>
      </div>
    </footer>
  );
}
