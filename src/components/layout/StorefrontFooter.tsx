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
                  Chính sách bảo mật dữ liệu cá nhân (BVDLCN 2025)
                </Link>
              </li>
              <li>
                <Link
                  href="/dashboard/privacy"
                  className="transition-colors hover:text-[#1C1917] hover:underline"
                >
                  Trung tâm Quyền riêng tư &amp; Trích xuất JSON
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
                  Tiện ích trọ mới &amp; Hỗ trợ chuyển trọ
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

        <div className="mt-8 space-y-2 border-t border-[#E7E5E0] pt-4 text-xs leading-relaxed text-[#78716C]">
          <p>
            <strong>Minh bạch pháp lý &amp; Tự chủ giao dịch:</strong> CamPass hiện vận hành ở giai
            đoạn Thử nghiệm Cộng đồng Phi thương mại (Non-Commercial Community Beta) — không thu phí
            hoa hồng, không trung gian thanh toán/giữ hộ tiền pháp định. Mọi giao dịch được thực hiện
            trực tiếp giữa hai bên tại điểm hẹn công cộng an toàn; hai bên tự kiểm tra hiện trạng món
            đồ trước khi hoàn tất bàn giao và tuyệt đối không chuyển khoản đặt cọc trước.
          </p>
          <p className="text-[11px] text-[#A8A29E]">
            Tuân thủ Luật Bảo vệ Dữ liệu Cá nhân 2025 &amp; Luật Trẻ em 2016 (Khung bảo vệ thành viên
            16–17 tuổi) • Sẵn sàng mở rộng cụm trường Làng ĐH Thủ Đức (TP.HCM) &amp; Đà Nẵng.
          </p>
        </div>
      </div>
    </footer>
  );
}
