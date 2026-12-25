import { ImageResponse } from 'next/og';
import { HANOI_DISTRICT_LABELS } from '@/lib/constants/hanoi';
import {
  getVietnameseOgFonts,
  loadPosterImageDataUri,
} from '@/lib/og/vietnamese-fonts';
import {
  formatReferencePriceVnd,
  stripGiveawayTitlePrefix,
} from '@/lib/utils';
import { getListingDetailBySlug } from '@/modules/search';

export const size = {
  width: 1200,
  height: 630,
};

export const contentType = 'image/png';

const OG_CACHE_HEADERS = {
  'Cache-Control':
    'public, max-age=3600, s-maxage=86400, stale-while-revalidate=3600',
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

  const coverDataUri = item?.images[0]?.url
    ? await loadPosterImageDataUri(item.images[0].url)
    : null;

  const title = nfc(
    item
      ? stripGiveawayTitlePrefix(item.title)
      : 'Chợ Pass Đồ Sinh Viên & Giáo Trình Quanh Trường Hà Nội'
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
  const sellerText = nfc(item ? `@${item.sellerUsername}` : 'CamPass Hà Nội');
  const eduBadge = nfc(
    item?.sellerIsEduVerified
      ? 'Đã xác thực Sinh viên .edu.vn'
      : 'Hẹn gặp trực tiếp • 0đ cọc trước'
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
          backgroundColor: '#FAF9F6',
          color: '#1C1917',
          padding: '48px 56px',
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
                backgroundColor: '#065F46',
                color: '#FFFFFF',
                fontWeight: 700,
                fontSize: '24px',
                padding: '10px 20px',
                borderRadius: '14px',
              }}
            >
              {nfc('CamPass Hà Nội')}
            </div>
            <div
              style={{
                display: 'flex',
                backgroundColor: '#ECFDF5',
                border: '1px solid #A7F3D0',
                fontSize: '19px',
                fontWeight: 700,
                padding: '8px 18px',
                borderRadius: '999px',
                color: '#065F46',
              }}
            >
              {eduBadge}
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              fontSize: '21px',
              color: '#57534E',
              fontWeight: 700,
            }}
          >
            {districtText}
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '40px',
            flex: 1,
            marginTop: '24px',
            marginBottom: '24px',
          }}
        >
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
              gap: '22px',
              flex: 1,
            }}
          >
            <div
              style={{
                display: 'flex',
                fontSize: coverDataUri ? '42px' : '48px',
                fontWeight: 700,
                lineHeight: 1.25,
                color: '#1C1917',
              }}
            >
              {title.length > 76 ? `${title.slice(0, 73)}...` : title}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
              <div
                style={{
                  display: 'flex',
                  backgroundColor: '#065F46',
                  color: '#FFFFFF',
                  fontSize: '30px',
                  fontWeight: 700,
                  padding: '12px 26px',
                  borderRadius: '16px',
                }}
              >
                {priceText}
              </div>
              {item?.status === 'RESERVED' || item?.status === 'PASSED' ? (
                <div
                  style={{
                    display: 'flex',
                    backgroundColor: '#FEF3C7',
                    color: '#92400E',
                    fontSize: '20px',
                    fontWeight: 700,
                    padding: '10px 18px',
                    borderRadius: '14px',
                  }}
                >
                  {item.status === 'PASSED' ? 'Đã pass' : 'Đang giữ hẹn'}
                </div>
              ) : null}
            </div>
          </div>

          {coverDataUri ? (
            <div
              style={{
                display: 'flex',
                width: '380px',
                height: '330px',
                borderRadius: '22px',
                overflow: 'hidden',
                border: '2px solid #E7E5E0',
                backgroundColor: '#FFFFFF',
                flexShrink: 0,
              }}
            >
              <img
                src={coverDataUri}
                alt={title}
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                }}
              />
            </div>
          ) : null}
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderTop: '2px solid #E7E5E0',
            paddingTop: '20px',
            fontSize: '20px',
            color: '#57534E',
          }}
        >
          <div style={{ display: 'flex', fontWeight: 700, color: '#1C1917' }}>
            {nfc(`Điểm hẹn: ${landmarkText}`)}
          </div>
          <div style={{ display: 'flex' }}>
            {nfc(`${sellerText} • Kiểm tra đồ tận tay tại điểm hẹn`)}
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
