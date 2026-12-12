import { ImageResponse } from 'next/og';
import { getBundleDetailBySlug } from '@/actions/bundle.actions';
import { HANOI_DISTRICT_LABELS } from '@/lib/constants/hanoi';
import { formatReferencePriceVnd } from '@/lib/utils';

export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const OG_CACHE_HEADERS = {
  'Cache-Control':
    'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800',
};

export default async function BundleOpenGraphImage({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<ImageResponse> {
  const { slug } = await params;
  const detail = await getBundleDetailBySlug(slug);

  const title = detail?.bundle.title ?? 'Combo Chuyển Trọ Sinh Viên Hà Nội';
  const counterText = detail
    ? `Còn ${detail.remainingActiveCount}/${detail.totalItemsCount} món sẵn sàng`
    : 'Combo 1-Click';
  const districtText = detail
    ? HANOI_DISTRICT_LABELS[detail.bundle.hanoiDistrict]
    : 'TP. Hà Nội';

  return new ImageResponse(
    (
      <div
        style={{
          height: '100%',
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          background: 'linear-gradient(135deg, #1e1b4b 0%, #064e3b 100%)',
          color: '#ffffff',
          padding: '56px 64px',
          fontFamily: 'sans-serif',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <div
            style={{
              display: 'flex',
              background: '#f59e0b',
              color: '#0f172a',
              fontWeight: 900,
              fontSize: '24px',
              padding: '10px 22px',
              borderRadius: '14px',
            }}
          >
            {`COMBO CHUYỂN TRỌ 1-CLICK • ${districtText}`}
          </div>
          <div
            style={{
              display: 'flex',
              background: '#10b981',
              color: '#022c22',
              fontWeight: 900,
              fontSize: '24px',
              padding: '10px 22px',
              borderRadius: '14px',
            }}
          >
            {counterText}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          <div style={{ display: 'flex', fontSize: '48px', fontWeight: 800, lineHeight: 1.2 }}>
            {title}
          </div>
          {detail?.bundle.bundleDiscountNote ? (
            <div style={{ display: 'flex', fontSize: '26px', color: '#fde68a' }}>
              {detail.bundle.bundleDiscountNote}
            </div>
          ) : null}
        </div>

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: '22px',
            color: '#d1fae5',
            borderTop: '1px solid rgba(255,255,255,0.2)',
            paddingTop: '20px',
          }}
        >
          <div style={{ display: 'flex' }}>
            {`Tổng giá tham khảo còn lại: ${
              detail
                ? formatReferencePriceVnd(detail.remainingReferencePriceVnd)
                : '0 đ'
            }`}
          </div>
          <div style={{ display: 'flex' }}>CamPass Hà Nội • Tự động gạch ngang món đã pass</div>
        </div>
      </div>
    ),
    { ...size, headers: OG_CACHE_HEADERS }
  );
}
