import type { Metadata, Viewport } from 'next';
import { Be_Vietnam_Pro } from 'next/font/google';
import { Analytics } from '@vercel/analytics/next';
import { Toaster } from 'sonner';
import { AppProviders } from '@/components/shared/AppProviders';
import { DOMAIN_TOPOLOGY } from '@/lib/domain';
import './globals.css';

const beVietnamPro = Be_Vietnam_Pro({
  subsets: ['vietnamese', 'latin'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
  variable: '--font-be-vietnam-pro',
});

const defaultAppUrl =
  process.env.NEXT_PUBLIC_APP_URL ??
  (process.env.NODE_ENV === 'production'
    ? DOMAIN_TOPOLOGY.productionUrl
    : 'http://localhost:3000');

export const metadata: Metadata = {
  title: {
    default: 'CamPass Hà Nội — Trao đổi giáo trình & đồ sinh viên',
    template: '%s | CamPass Hà Nội',
  },
  description:
    'Trao đổi, pass giáo trình theo mã học phần, đồ học tập và combo dọn phòng trực tiếp giữa sinh viên các cụm trường tại Hà Nội.',
  metadataBase: new URL(defaultAppUrl),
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
          {process.env.VERCEL === '1' ? <Analytics /> : null}
        </AppProviders>
      </body>
    </html>
  );
}
