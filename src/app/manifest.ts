import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'CamPass — Chợ Pass Đồ Sinh Viên & Tiện Ích Trọ Mới',
    short_name: 'CamPass',
    description:
      'Nền tảng kết nối trao đổi giáo trình, đồ dùng trọ và combo chuyển phòng trực tiếp tại điểm hẹn an toàn quanh cụm trường Đại học & ga Metro.',
    start_url: '/',
    display: 'standalone',
    background_color: '#FAF9F6',
    theme_color: '#065F46',
    lang: 'vi',
    orientation: 'portrait-primary',
    icons: [
      {
        src: '/icon.svg',
        sizes: 'any',
        type: 'image/svg+xml',
      },
    ],
  };
}
