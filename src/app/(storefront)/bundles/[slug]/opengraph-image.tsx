import { ImageResponse } from 'next/og';
import { getBundleDetailBySlug } from '@/actions/bundle.actions';
import { HANOI_DISTRICT_LABELS } from '@/lib/constants/hanoi';
import { getVietnameseOgFonts } from '@/lib/og/vietnamese-fonts';
import { formatReferencePriceVnd } from '@/lib/utils';

export const runtime = 'nodejs';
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
  const [detail, fonts] = await Promise.all([
    getBundleDetailBySlug(slug),
    getVietnameseOgFonts(),
  ]);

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
          background: 'linear-gradient(135deg, #064E3B 0%, #047857 100%)',
          color: '#ffffff',
          padding: '56px 64px',
          fontFamily: 'Be Vietnam Pro',
        }}
      >
        <div
          style={{
            display: 'flex',
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div
            style={{
              display: 'flex',
              background: '#FEF3C7',
              color: '#0F172A',
              fontWeight: 700,
              fontSize: '22px',
              padding: '10px 22px',
              borderRadius: '14px',
            }}
          >
            {`COMBO DỌN PHÒNG • ${districtText}`}
          </div>
          <div
            style={{
              display: 'flex',
              background: '#10B981',
              color: '#022C22',
              fontWeight: 700,
              fontSize: '22px',
              padding: '10px 22px',
              borderRadius: '14px',
            }}
          >
            {counterText}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          <div
            style={{
              display: 'flex',
              fontSize: '46px',
              fontWeight: 700,
              lineHeight: 1.24,
            }}
          >
            {title}
          </div>
          {detail?.bundle.bundleDiscountNote ? (
            <div style={{ display: 'flex', fontSize: '24px', color: '#FDE68A' }}>
              {detail.bundle.bundleDiscountNote}
            </div>
          ) : null}
        </div>

        <div
          style={{
            display: 'flex',
            flexDirection: 'row',
            justifyContent: 'space-between',
            fontSize: '21px',
            color: '#D1FAE5',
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
          <div style={{ display: 'flex' }}>
            CamPass Hà Nội • Tự động gạch ngang món đã pass
          </div>
        </div>
      </div>
    ),
    { ...size, fonts, headers: OG_CACHE_HEADERS }
  );
}
