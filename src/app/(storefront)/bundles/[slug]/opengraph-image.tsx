import { ImageResponse } from 'next/og';
import { HANOI_DISTRICT_LABELS } from '@/lib/constants/hanoi';
import { getVietnameseOgFonts } from '@/lib/og/vietnamese-fonts';
import { formatReferencePriceVnd } from '@/lib/utils';
import { getBundleDetailBySlug } from '@/modules/bundles';

export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const OG_CACHE_HEADERS = {
  'Cache-Control':
    'public, max-age=300, s-maxage=1800, stale-while-revalidate=3600',
};

function nfc(text: string): string {
  return text.normalize('NFC');
}

export default async function BundleOpenGraphImage({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Response> {
  const { slug } = await params;
  const detail = await getBundleDetailBySlug(slug);
  if (!detail || detail.bundle.status !== 'ACTIVE') {
    return new Response('Not Found', {
      status: 404,
      headers: { 'Cache-Control': 'private, no-store' },
    });
  }

  const fonts = await getVietnameseOgFonts();

  const title = nfc(detail.bundle.title);
  const counterText = nfc(
    `Còn ${detail.remainingActiveCount}/${detail.totalItemsCount} món sẵn sàng`
  );
  const districtText = nfc(
    HANOI_DISTRICT_LABELS[detail.bundle.hanoiDistrict]
  );
  const previewItems = detail.items.slice(0, 4);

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
          padding: '46px 56px',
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
              fontSize: '21px',
              padding: '9px 20px',
              borderRadius: '14px',
            }}
          >
            {nfc(`COMBO DỌN PHÒNG • ${districtText}`)}
          </div>
          <div
            style={{
              display: 'flex',
              background: '#10B981',
              color: '#022C22',
              fontWeight: 700,
              fontSize: '21px',
              padding: '9px 20px',
              borderRadius: '14px',
            }}
          >
            {counterText}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div
            style={{
              display: 'flex',
              fontSize: '40px',
              fontWeight: 700,
              lineHeight: 1.24,
            }}
          >
            {title.length > 74 ? `${title.slice(0, 71)}...` : title}
          </div>

          {previewItems.length > 0 ? (
            <div
              style={{
                display: 'flex',
                flexDirection: 'row',
                flexWrap: 'wrap',
                gap: '10px',
              }}
            >
              {previewItems.map((it, idx) => (
                <div
                  key={it.id}
                  style={{
                    display: 'flex',
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: '10px',
                    background: it.isCrossedOut
                      ? 'rgba(15, 23, 42, 0.35)'
                      : 'rgba(255, 255, 255, 0.14)',
                    padding: '10px 16px',
                    borderRadius: '12px',
                    fontSize: '19px',
                  }}
                >
                  <span
                    style={{
                      color: it.isCrossedOut ? '#94A3B8' : '#FFFFFF',
                      textDecoration: it.isCrossedOut
                        ? 'line-through'
                        : 'none',
                      fontWeight: 700,
                    }}
                  >
                    {nfc(
                      `#${String(idx + 1).padStart(2, '0')} ${
                        it.title.length > 26
                          ? `${it.title.slice(0, 24)}…`
                          : it.title
                      }`
                    )}
                  </span>
                  <span
                    style={{
                      color: it.isCrossedOut ? '#FDE68A' : '#A7F3D0',
                      fontWeight: 700,
                    }}
                  >
                    {nfc(
                      it.isCrossedOut
                        ? 'Đã pass'
                        : formatReferencePriceVnd(it.priceVnd, it.isGiveaway)
                    )}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
        </div>

        <div
          style={{
            display: 'flex',
            flexDirection: 'row',
            justifyContent: 'space-between',
            fontSize: '20px',
            color: '#D1FAE5',
            borderTop: '1px solid rgba(255,255,255,0.2)',
            paddingTop: '18px',
          }}
        >
          <div style={{ display: 'flex' }}>
            {nfc(
              `Tổng giá tham khảo còn lại: ${
                detail
                  ? formatReferencePriceVnd(detail.remainingReferencePriceVnd)
                  : '0 đ'
              }`
            )}
          </div>
          <div style={{ display: 'flex' }}>
            {nfc('CamPass Hà Nội • Tự động gạch ngang món đã pass')}
          </div>
        </div>
      </div>
    ),
    { ...size, fonts, headers: OG_CACHE_HEADERS }
  );
}
