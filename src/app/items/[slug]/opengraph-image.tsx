import { ImageResponse } from 'next/og';
import { HANOI_DISTRICT_LABELS } from '@/lib/constants/hanoi';
import { formatReferencePriceVnd } from '@/lib/utils';
import { getListingDetailBySlug } from '@/services/search.service';

export const size = {
  width: 1200,
  height: 630,
};

export const contentType = 'image/png';

const OG_CACHE_HEADERS = {
  'Cache-Control':
    'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800',
};

export default async function ListingOpenGraphImage({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<ImageResponse> {
  const { slug } = await params;
  const item = await getListingDetailBySlug(slug);

  const title = item?.title ?? 'Bảng Tin Cộng Đồng Pass Đồ Học Đường Hà Nội';
  const priceText = item
    ? formatReferencePriceVnd(item.priceVnd, item.isGiveaway)
    : 'Hẹn gặp trực tiếp an toàn';
  const districtText = item
    ? HANOI_DISTRICT_LABELS[item.hanoiDistrict]
    : 'TP. Hà Nội';
  const landmarkText = item?.landmarkShortName ?? 'Ga Metro & Cụm Trường ĐH';
  const sellerText = item ? `@${item.sellerUsername}` : 'CamPass v4.1';
  const eduBadge = item?.sellerIsEduVerified
    ? 'Đã xác thực Sinh viên .edu.vn'
    : 'Bảng tin cộng đồng 0đ phí sàn';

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
          fontFamily: 'sans-serif',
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
                background: '#10b981',
                color: '#022c22',
                fontWeight: 900,
                fontSize: '26px',
                padding: '10px 20px',
                borderRadius: '16px',
              }}
            >
              CamPass HÀ NỘI
            </div>
            <div
              style={{
                background: 'rgba(255,255,255,0.14)',
                fontSize: '20px',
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
              fontSize: '50px',
              fontWeight: 800,
              lineHeight: 1.2,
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
                fontSize: '34px',
                fontWeight: 900,
                padding: '12px 28px',
                borderRadius: '18px',
              }}
            >
              {`Giá pass tham khảo: ${priceText}`}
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
            fontSize: '22px',
            color: '#e2e8f0',
          }}
        >
          <div style={{ display: 'flex' }}>{`Điểm hẹn an toàn: ${landmarkText}`}</div>
          <div style={{ display: 'flex' }}>{`Hộ Chiếu Uy Tín: ${sellerText} • Hẹn gặp trực tiếp 0đ cọc tiền`}</div>
        </div>
      </div>
    ),
    {
      ...size,
      headers: OG_CACHE_HEADERS,
    }
  );
}
