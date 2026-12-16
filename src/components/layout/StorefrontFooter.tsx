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
              Nền tảng kết nối trao đổi giáo trình, đồ học tập và đồ phòng trọ
              trực tiếp cho sinh viên Hà Nội. Miễn phí đăng tin cơ bản, hẹn gặp
              tại điểm an toàn.
            </p>
            <p className="text-xs text-[#57534E]">
              Liên hệ hỗ trợ:{' '}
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
                  Chính sách bảo mật dữ liệu cá nhân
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
                  href="/dashboard/verification"
                  className="transition-colors hover:text-[#1C1917] hover:underline"
                >
                  Xác thực sinh viên .edu.vn
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-8 border-t border-[#E7E5E0] pt-4 text-xs leading-relaxed text-[#78716C]">
          Lưu ý minh bạch: Các giao dịch trên CamPass được thực hiện trực tiếp
          giữa người mua và người bán. Vui lòng tự kiểm tra kỹ tình trạng đồ khi
          gặp mặt tại điểm hẹn công cộng an toàn và không chuyển khoản đặt cọc
          trước.
        </div>
      </div>
    </footer>
  );
}
