import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { Toaster } from 'sonner';
import { AppProviders } from '@/components/shared/AppProviders';
import { resolveCanonicalOrigin } from '@/lib/domain';
import './globals.css';

const beVietnamPro = localFont({
  src: [
    {
      path: '../assets/fonts/BeVietnamPro-Regular.ttf',
      weight: '400',
      style: 'normal',
    },
    {
      path: '../assets/fonts/BeVietnamPro-Bold.ttf',
      weight: '700',
      style: 'normal',
    },
  ],
  display: 'swap',
  variable: '--font-be-vietnam-pro',
});

const defaultAppUrl = resolveCanonicalOrigin();

export const metadata: Metadata = {
  title: {
    default: 'CamPass Hà Nội — Trao đổi giáo trình & đồ sinh viên',
    template: '%s | CamPass Hà Nội',
  },
  description:
    'Trao đổi, pass giáo trình theo mã học phần, đồ học tập và combo dọn phòng trực tiếp giữa sinh viên các cụm trường tại Hà Nội.',
  metadataBase: new URL(defaultAppUrl),
  openGraph: {
    type: 'website',
    locale: 'vi_VN',
    siteName: 'CamPass Hà Nội',
    title: 'CamPass Hà Nội — Trao đổi giáo trình & đồ sinh viên',
    description:
      'Trao đổi giáo trình theo mã học phần, đồ dùng phòng trọ và combo chuyển phòng trực tiếp tại điểm hẹn an toàn quanh các trường đại học Hà Nội.',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'CamPass Hà Nội — Trao đổi giáo trình & đồ sinh viên',
    description:
      'Trao đổi giáo trình, đồ sinh viên và combo dọn phòng trực tiếp tại điểm hẹn an toàn Hà Nội.',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  themeColor: '#065F46',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>): React.JSX.Element {
  return (
    <html lang="vi" className={beVietnamPro.variable}>
      <body className="min-h-screen bg-[#FAF9F6] font-sans text-[#1C1917] leading-relaxed antialiased">
        <AppProviders>
          {children}
          <Toaster position="bottom-right" richColors closeButton />
        </AppProviders>
      </body>
    </html>
  );
}
