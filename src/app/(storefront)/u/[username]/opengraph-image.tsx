import { ImageResponse } from 'next/og';
import { getTrustPassportByUsername } from '@/actions/review.actions';
import { HANOI_DISTRICT_LABELS } from '@/lib/constants/hanoi';

export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const OG_CACHE_HEADERS = {
  'Cache-Control':
    'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800',
};

export default async function TrustPassportOpenGraphImage({
  params,
}: {
  params: Promise<{ username: string }>;
}): Promise<ImageResponse> {
  const { username } = await params;
  const passport = await getTrustPassportByUsername(username);

  const fullName = passport?.fullName ?? 'Thành viên Cộng đồng CamPass';
  const handle = passport ? `@${passport.username}` : '@campass';
  const trustScore = passport?.trustScore ?? 100;
  const onTime = passport?.onTimeRatePercent ?? 100;
  const completed = passport?.completedPassesCount ?? 0;
  const district = passport
    ? HANOI_DISTRICT_LABELS[passport.hanoiDistrict]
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
          background:
            'linear-gradient(135deg, #0f172a 0%, #064e3b 60%, #022c22 100%)',
          color: '#ffffff',
          padding: '56px 64px',
          fontFamily: 'sans-serif',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <div
            style={{
              background: '#10b981',
              color: '#022c22',
              fontWeight: 900,
              fontSize: '24px',
              padding: '10px 22px',
              borderRadius: '14px',
            }}
          >
            HỘ CHIẾU UY TÍN CAMPASS HÀ NỘI
          </div>
          {passport?.isEduVerified ? (
            <div
              style={{
                background: '#0284c7',
                color: '#ffffff',
                fontWeight: 800,
                fontSize: '22px',
                padding: '10px 22px',
                borderRadius: '999px',
              }}
            >
              ✓ Đã xác thực Sinh viên .edu.vn
            </div>
          ) : null}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', fontSize: '54px', fontWeight: 900 }}>{fullName}</div>
          <div style={{ display: 'flex', fontSize: '28px', color: '#a7f3d0' }}>
            {`${handle} • ${district}`}
          </div>
        </div>

        <div style={{ display: 'flex', gap: '24px' }}>
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              background: 'rgba(255,255,255,0.12)',
              padding: '20px 32px',
              borderRadius: '20px',
            }}
          >
            <span style={{ fontSize: '42px', fontWeight: 900, color: '#fbbf24' }}>
              {String(trustScore)}
            </span>
            <span style={{ fontSize: '20px', color: '#e2e8f0' }}>Điểm Uy Tín</span>
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              background: 'rgba(255,255,255,0.12)',
              padding: '20px 32px',
              borderRadius: '20px',
            }}
          >
            <span style={{ fontSize: '42px', fontWeight: 900, color: '#34d399' }}>
              {`${onTime}%`}
            </span>
            <span style={{ fontSize: '20px', color: '#e2e8f0' }}>Tỷ lệ Đúng hẹn</span>
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              background: 'rgba(255,255,255,0.12)',
              padding: '20px 32px',
              borderRadius: '20px',
            }}
          >
            <span style={{ fontSize: '42px', fontWeight: 900, color: '#38bdf8' }}>
              {String(completed)}
            </span>
            <span style={{ fontSize: '20px', color: '#e2e8f0' }}>
              Món Đã Tái Sử Dụng
            </span>
          </div>
        </div>
      </div>
    ),
    { ...size, headers: OG_CACHE_HEADERS }
  );
}
