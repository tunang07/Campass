import type { Metadata, Viewport } from 'next';
import { Be_Vietnam_Pro } from 'next/font/google';
import { Analytics } from '@vercel/analytics/next';
import { Toaster } from 'sonner';
import { SiteShell } from '@/components/layout/SiteShell';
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
    default: 'CamPass Hà Nội — Bảng Tin Cộng Đồng Sinh Viên 100% Phi Lợi Nhuận',
    template: '%s | CamPass Hà Nội',
  },
  description:
    'Bảng tin cộng đồng sinh viên 100% Phi lợi nhuận — 0đ trung gian tại Hà Nội. Combo chuyển trọ 60s, giáo trình theo mã học phần, đặt lịch hẹn xem đồ trực tiếp tại điểm hẹn an toàn.',
  metadataBase: new URL(defaultAppUrl),
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  themeColor: '#059669',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>): React.JSX.Element {
  return (
    <html lang="vi" className={beVietnamPro.variable}>
      <body className="min-h-screen font-sans antialiased">
        <AppProviders>
          <SiteShell>{children}</SiteShell>
          <Toaster position="top-center" richColors closeButton />
          {process.env.VERCEL === '1' ? <Analytics /> : null}
        </AppProviders>
      </body>
    </html>
  );
}
