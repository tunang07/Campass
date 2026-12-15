import { ImageResponse } from 'next/og';
import { HANOI_DISTRICT_LABELS } from '@/lib/constants/hanoi';
import { getVietnameseOgFonts } from '@/lib/og/vietnamese-fonts';
import {
  formatReferencePriceVnd,
  stripGiveawayTitlePrefix,
} from '@/lib/utils';
import { getListingDetailBySlug } from '@/services/search.service';

export const runtime = 'nodejs';
export const size = {
  width: 1200,
  height: 630,
};

export const contentType = 'image/png';

const OG_CACHE_HEADERS = {
  'Cache-Control':
    'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800',
};

function nfc(text: string): string {
  return text.normalize('NFC');
}

export default async function ListingOpenGraphImage({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<ImageResponse> {
  const { slug } = await params;
  const [rawItem, fonts] = await Promise.all([
    getListingDetailBySlug(slug),
    getVietnameseOgFonts(),
  ]);

  const item =
    rawItem &&
    (rawItem.status === 'ACTIVE' ||
      rawItem.status === 'RESERVED' ||
      rawItem.status === 'PASSED')
      ? rawItem
      : null;

  const title = nfc(
    item
      ? stripGiveawayTitlePrefix(item.title)
      : 'Bảng Tin Cộng Đồng Pass Đồ Sinh Viên Hà Nội'
  );
  const priceText = nfc(
    item
      ? formatReferencePriceVnd(item.priceVnd, item.isGiveaway)
      : 'Hẹn gặp trực tiếp an toàn'
  );
  const districtText = nfc(
    item ? HANOI_DISTRICT_LABELS[item.hanoiDistrict] : 'TP. Hà Nội'
  );
  const landmarkText = nfc(
    item?.landmarkShortName ?? 'Ga Metro & Cụm Trường ĐH'
  );
  const sellerText = nfc(item ? `@${item.sellerUsername}` : 'CamPass v5.1');
  const eduBadge = nfc(
    item?.sellerIsEduVerified
      ? 'Đã xác thực Sinh viên .edu.vn'
      : 'Bảng tin cộng đồng 0đ phí sàn'
  );

  return new ImageResponse(
    (
      <div
        style={{
          height: '100%',
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          background:
            'linear-gradient(135deg, #022c22 0%, #064e3b 55%, #0f172a 100%)',
          color: '#ffffff',
          padding: '56px 64px',
          fontFamily: 'Be Vietnam Pro',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <div
              style={{
                display: 'flex',
                background: '#10b981',
                color: '#022c22',
                fontWeight: 700,
                fontSize: '26px',
                padding: '10px 20px',
                borderRadius: '16px',
              }}
            >
              {nfc('CamPass HÀ NỘI')}
            </div>
            <div
              style={{
                display: 'flex',
                background: 'rgba(255,255,255,0.14)',
                fontSize: '20px',
                fontWeight: 700,
                padding: '8px 18px',
                borderRadius: '999px',
                color: '#d1fae5',
              }}
            >
              {eduBadge}
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              fontSize: '22px',
              color: '#a7f3d0',
              fontWeight: 700,
            }}
          >
            {districtText}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div
            style={{
              display: 'flex',
              fontSize: '48px',
              fontWeight: 700,
              lineHeight: 1.24,
              maxWidth: '1040px',
            }}
          >
            {title.length > 88 ? `${title.slice(0, 85)}...` : title}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
            <div
              style={{
                display: 'flex',
                background: '#f59e0b',
                color: '#0f172a',
                fontSize: '32px',
                fontWeight: 700,
                padding: '12px 28px',
                borderRadius: '18px',
              }}
            >
              {nfc(`Giá pass tham khảo: ${priceText}`)}
            </div>
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderTop: '1px solid rgba(255,255,255,0.18)',
            paddingTop: '24px',
            fontSize: '21px',
            color: '#e2e8f0',
          }}
        >
          <div style={{ display: 'flex' }}>
            {nfc(`Điểm hẹn an toàn: ${landmarkText}`)}
          </div>
          <div style={{ display: 'flex' }}>
            {nfc(`Hồ sơ uy tín: ${sellerText} • Hẹn gặp trực tiếp 0đ cọc tiền`)}
          </div>
        </div>
      </div>
    ),
    {
      ...size,
      fonts,
      headers: OG_CACHE_HEADERS,
    }
  );
}
