import React from 'react';
import Link from 'next/link';
import { PUBLIC_SUPPORT_EMAIL } from '@/lib/domain';

export function StorefrontFooter(): React.JSX.Element {
  return (
    <footer
      data-shell="storefront-footer"
      className="border-t border-slate-200 bg-white pb-24 pt-10 text-xs text-slate-600 lg:pb-10"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="grid gap-8 sm:grid-cols-3">
          <div className="space-y-2.5">
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#047857] text-xs font-bold text-white">
                C
              </span>
              <span>CamPass Hà Nội</span>
            </div>
            <p className="leading-relaxed text-slate-600">
              Nền tảng cộng đồng phi lợi nhuận giúp sinh viên Hà Nội trao đổi giáo trình,
              đồ học tập và đồ phòng trọ trực tiếp tại điểm hẹn an toàn.
            </p>
            <p className="text-xs text-slate-600">
              Liên hệ hỗ trợ:{' '}
              <a
                href={`mailto:${PUBLIC_SUPPORT_EMAIL}`}
                className="font-medium text-slate-900 hover:text-[#047857] hover:underline"
              >
                {PUBLIC_SUPPORT_EMAIL}
              </a>
            </p>
          </div>

          <div className="space-y-2">
            <p className="font-semibold text-slate-900">An toàn và quy định</p>
            <ul className="space-y-1.5 text-slate-600">
              <li>
                <Link href="/safety" className="hover:text-slate-900 hover:underline">
                  Hướng dẫn gặp mặt an toàn
                </Link>
              </li>
              <li>
                <Link href="/terms" className="hover:text-slate-900 hover:underline">
                  Điều khoản sử dụng
                </Link>
              </li>
              <li>
                <Link href="/privacy" className="hover:text-slate-900 hover:underline">
                  Chính sách bảo mật dữ liệu cá nhân
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-2">
            <p className="font-semibold text-slate-900">Khám phá nhanh</p>
            <ul className="space-y-1.5 text-slate-600">
              <li>
                <Link href="/bundles" className="hover:text-slate-900 hover:underline">
                  Combo dọn phòng
                </Link>
              </li>
              <li>
                <Link
                  href="/search?giveaway=1"
                  className="hover:text-slate-900 hover:underline"
                >
                  Góc tặng 0đ
                </Link>
              </li>
              <li>
                <Link
                  href="/dashboard/verification"
                  className="hover:text-slate-900 hover:underline"
                >
                  Xác thực sinh viên .edu.vn
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-8 border-t border-slate-200 pt-4 text-xs leading-relaxed text-slate-600">
          CamPass không thu phí trung gian, không có giỏ hàng hay thanh toán trực tuyến. Mức giá
          niêm yết chỉ mang tính tham khảo để hai bên tự kiểm tra đồ khi gặp trực tiếp.
        </div>
      </div>
    </footer>
  );
}
