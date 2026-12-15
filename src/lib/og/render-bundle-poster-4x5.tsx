import { ImageResponse } from 'next/og';
import { metric } from '@vercel/functions';
import { db, type AppDatabase } from '@/db';
import { HANOI_DISTRICT_LABELS } from '@/lib/constants/hanoi';
import { DOMAIN_TOPOLOGY, getActiveCanonicalHost } from '@/lib/domain';
import { generateQrSvgVectorData } from '@/lib/og/qr-svg';
import {
  getVietnameseOgFonts,
  loadPosterImageDataUri,
} from '@/lib/og/vietnamese-fonts';
import { formatReferencePriceVnd } from '@/lib/utils';
import { getBundleDetailBySlug } from '@/modules/bundles';

export const BUNDLE_POSTER_4X5_WIDTH = 1080;
export const BUNDLE_POSTER_4X5_HEIGHT = 1350;
export const BUNDLE_POSTER_MAX_VISIBLE_ITEMS = 8;

function formatDeadlineVi(date: Date): string {
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(date);
}

function truncateNfc(value: string, maxLen: number): string {
  const normalized = value.normalize('NFC').trim();
  if (normalized.length <= maxLen) return normalized;
  return `${normalized.slice(0, maxLen - 1).trimEnd()}…`;
}

function resolveCanonicalOrigin(): string {
  const raw = (
    process.env.NEXT_PUBLIC_APP_URL ?? DOMAIN_TOPOLOGY.productionUrl
  ).trim();
  try {
    return new URL(raw).origin;
  } catch {
    return DOMAIN_TOPOLOGY.productionUrl.replace(/\/+$/, '');
  }
}

export async function renderBundlePoster4x5Response(params: {
  slug: string;
  download?: boolean;
  database?: AppDatabase;
}): Promise<Response> {
  const startedAt = performance.now();
  let outcome: 'success' | 'not_found' | 'error' = 'error';

  try {
    const detail = await getBundleDetailBySlug(
      params.slug,
      params.database ?? db
    );

    if (!detail) {
      outcome = 'not_found';
      return Response.json(
        { ok: false, message: 'Không tìm thấy Combo dọn phòng.' },
        { status: 404 }
      );
    }

    const visibleItems = detail.items.slice(0, BUNDLE_POSTER_MAX_VISIBLE_ITEMS);
    const hiddenItemsCount = Math.max(
      0,
      detail.items.length - visibleItems.length
    );

    const [fonts, itemCards] = await Promise.all([
      getVietnameseOgFonts(),
      Promise.all(
        visibleItems.map(async (item, idx) => {
          const dataUri = await loadPosterImageDataUri(item.images[0]?.url);
          const isPassed = item.status === 'PASSED';
          const isReserved = item.status === 'RESERVED';
          return {
            id: item.id,
            indexLabel: `#${String(idx + 1).padStart(2, '0')}`,
            title: truncateNfc(item.title, 34),
            priceText:
              item.isGiveaway || item.priceVnd <= 0
                ? 'Tặng 0đ'
                : formatReferencePriceVnd(item.priceVnd, false),
            isPassed,
            isReserved,
            dataUri,
          };
        })
      ),
    ]);

    const districtLabel = HANOI_DISTRICT_LABELS[detail.bundle.hanoiDistrict];
    const deadlineText = formatDeadlineVi(detail.bundle.moveOutDeadline);
    const totalRemainingText = formatReferencePriceVnd(
      detail.remainingReferencePriceVnd,
      false
    );

    const versionStamp = detail.bundle.updatedAt.getTime();
    const canonicalOrigin = resolveCanonicalOrigin();
    const activeHost = getActiveCanonicalHost(canonicalOrigin);
    const qrTargetUrl = `${canonicalOrigin}/bundles/${encodeURIComponent(detail.bundle.slug)}?v=${versionStamp}`;
    const qrData = generateQrSvgVectorData(qrTargetUrl, 2);

    const useFourRows = itemCards.length > 6;
    const rowCount = useFourRows ? 4 : Math.max(1, Math.ceil(itemCards.length / 2));
    const cardHeight = useFourRows ? 194 : 252;
    const imageWidth = useFourRows ? 168 : 196;
    const rowGap = useFourRows ? 12 : 16;

    const rows: Array<Array<(typeof itemCards)[number] | null>> = [];
    for (let r = 0; r < rowCount; r += 1) {
      rows.push([itemCards[r * 2] ?? null, itemCards[r * 2 + 1] ?? null]);
    }

    const headers: Record<string, string> = {
      'Content-Type': 'image/png',
      'Cache-Control': 'public, max-age=300, stale-while-revalidate=3600',
    };

    if (params.download) {
      const safeSlug = detail.bundle.slug
        .replace(/[^a-z0-9-_]/gi, '')
        .slice(0, 64);
      headers['Content-Disposition'] =
        `attachment; filename="campass-${safeSlug || 'combo'}.png"`;
    }

    const imageResponse = new ImageResponse(
      (
        <div
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            backgroundColor: '#F8FAFC',
            color: '#0F172A',
            fontFamily: 'Be Vietnam Pro',
            padding: '34px 40px',
          }}
        >
          {/* HEADER: Tiêu đề Combo, khu vực/cụm trường Hà Nội, huy hiệu uy tín, đếm món còn */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
              width: '100%',
            }}
          >
            <div
              style={{
                display: 'flex',
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                width: '100%',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: '12px',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: '44px',
                    height: '44px',
                    borderRadius: '12px',
                    backgroundColor: '#047857',
                    color: '#FFFFFF',
                    fontSize: '24px',
                    fontWeight: 700,
                  }}
                >
                  C
                </div>
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  <div
                    style={{
                      display: 'flex',
                      fontSize: '21px',
                      fontWeight: 700,
                      color: '#0F172A',
                    }}
                  >
                    CamPass Hà Nội
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      fontSize: '15px',
                      fontWeight: 400,
                      color: '#475569',
                    }}
                  >
                    {truncateNfc(
                      `${detail.landmarkShortName} • ${districtLabel}`,
                      44
                    )}
                  </div>
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  backgroundColor: '#ECFDF5',
                  border: '2px solid #6EE7B7',
                  color: '#047857',
                  fontSize: '21px',
                  fontWeight: 700,
                  padding: '8px 20px',
                  borderRadius: '999px',
                }}
              >
                {`Còn ${detail.remainingActiveCount}/${detail.totalItemsCount} món`}
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                fontSize: '32px',
                fontWeight: 700,
                lineHeight: 1.24,
                color: '#0F172A',
              }}
            >
              {truncateNfc(detail.bundle.title, 72)}
            </div>

            <div
              style={{
                display: 'flex',
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                width: '100%',
                gap: '12px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: '10px',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    backgroundColor: detail.sellerIsEduVerified
                      ? '#EEF2FF'
                      : '#F1F5F9',
                    border: detail.sellerIsEduVerified
                      ? '1px solid #C7D2FE'
                      : '1px solid #CBD5E1',
                    color: detail.sellerIsEduVerified ? '#3730A3' : '#334155',
                    fontSize: '16px',
                    fontWeight: 700,
                    padding: '6px 14px',
                    borderRadius: '999px',
                  }}
                >
                  {detail.sellerIsEduVerified
                    ? `@${detail.sellerUsername} • SV .edu.vn • Uy tín ${detail.sellerTrustScore}`
                    : `@${detail.sellerUsername} • Uy tín ${detail.sellerTrustScore}`}
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  backgroundColor: '#FEF3C7',
                  color: '#92400E',
                  fontSize: '16px',
                  fontWeight: 700,
                  padding: '6px 14px',
                  borderRadius: '10px',
                }}
              >
                {`Trả phòng trước ${deadlineText}`}
              </div>
            </div>
          </div>

          {/* BODY: Lưới 2 cột tối đa 6–8 món (Flexbox 100%) */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: `${rowGap}px`,
              width: '100%',
              marginTop: '14px',
              marginBottom: '14px',
            }}
          >
            {rows.map((row, rowIdx) => (
              <div
                key={`poster-row-${rowIdx}`}
                style={{
                  display: 'flex',
                  flexDirection: 'row',
                  gap: '16px',
                  width: '100%',
                }}
              >
                {row.map((card, colIdx) =>
                  card ? (
                    <div
                      key={card.id}
                      style={{
                        display: 'flex',
                        flexDirection: 'row',
                        flex: 1,
                        height: `${cardHeight}px`,
                        backgroundColor: card.isPassed ? '#F1F5F9' : '#FFFFFF',
                        borderRadius: '18px',
                        border: card.isPassed
                          ? '2px solid #E2E8F0'
                          : card.isReserved
                            ? '2px solid #FCD34D'
                            : '2px solid #E2E8F0',
                        overflow: 'hidden',
                      }}
                    >
                      {/* Thumbnail + Status Overlay */}
                      <div
                        style={{
                          display: 'flex',
                          width: `${imageWidth}px`,
                          height: '100%',
                          backgroundColor: '#E2E8F0',
                          position: 'relative',
                          alignItems: 'center',
                          justifyContent: 'center',
                          overflow: 'hidden',
                          flexShrink: 0,
                        }}
                      >
                        {card.dataUri ? (
                          <img
                            src={card.dataUri}
                            alt={card.title}
                            style={{
                              width: '100%',
                              height: '100%',
                              objectFit: 'cover',
                              opacity: card.isPassed
                                ? 0.35
                                : card.isReserved
                                  ? 0.72
                                  : 1,
                            }}
                          />
                        ) : (
                          <div
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              alignItems: 'center',
                              justifyContent: 'center',
                              padding: '12px',
                              textAlign: 'center',
                              color: '#64748B',
                              fontSize: '18px',
                              fontWeight: 700,
                            }}
                          >
                            {card.indexLabel}
                          </div>
                        )}

                        <div
                          style={{
                            display: 'flex',
                            position: 'absolute',
                            top: '10px',
                            left: '10px',
                            backgroundColor: '#0F172A',
                            color: '#FFFFFF',
                            fontSize: '15px',
                            fontWeight: 700,
                            padding: '4px 10px',
                            borderRadius: '8px',
                          }}
                        >
                          {card.indexLabel}
                        </div>

                        {card.isPassed ? (
                          <div
                            style={{
                              display: 'flex',
                              position: 'absolute',
                              inset: 0,
                              backgroundColor: 'rgba(15, 23, 42, 0.45)',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                backgroundColor: '#0F172A',
                                color: '#FFFFFF',
                                fontSize: '17px',
                                fontWeight: 700,
                                padding: '6px 14px',
                                borderRadius: '999px',
                                border: '2px solid #FFFFFF',
                              }}
                            >
                              ĐÃ PASS
                            </div>
                          </div>
                        ) : card.isReserved ? (
                          <div
                            style={{
                              display: 'flex',
                              position: 'absolute',
                              bottom: '10px',
                              left: '10px',
                              right: '10px',
                              justifyContent: 'center',
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                backgroundColor: '#FEF3C7',
                                color: '#92400E',
                                border: '1px solid #F59E0B',
                                fontSize: '13px',
                                fontWeight: 700,
                                padding: '4px 10px',
                                borderRadius: '999px',
                              }}
                            >
                              ĐANG GIỮ HẸN
                            </div>
                          </div>
                        ) : null}
                      </div>

                      {/* Info Column */}
                      <div
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'space-between',
                          flex: 1,
                          padding: useFourRows ? '14px 16px' : '18px 18px',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '8px',
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                fontSize: '13px',
                                fontWeight: 700,
                                padding: '3px 10px',
                                borderRadius: '999px',
                                backgroundColor: card.isPassed
                                  ? '#E2E8F0'
                                  : card.isReserved
                                    ? '#FEF3C7'
                                    : '#ECFDF5',
                                color: card.isPassed
                                  ? '#475569'
                                  : card.isReserved
                                    ? '#92400E'
                                    : '#047857',
                              }}
                            >
                              {card.isPassed
                                ? 'ĐÃ PASS'
                                : card.isReserved
                                  ? 'ĐANG GIỮ HẸN'
                                  : 'CÒN HÀNG'}
                            </div>
                          </div>

                          <div
                            style={{
                              display: 'flex',
                              fontSize: useFourRows ? '19px' : '21px',
                              fontWeight: 700,
                              lineHeight: 1.28,
                              color: card.isPassed ? '#64748B' : '#0F172A',
                              textDecoration: card.isPassed
                                ? 'line-through'
                                : 'none',
                            }}
                          >
                            {card.title}
                          </div>
                        </div>

                        <div
                          style={{
                            display: 'flex',
                            fontSize: useFourRows ? '23px' : '26px',
                            fontWeight: 700,
                            color: card.isPassed ? '#94A3B8' : '#047857',
                            textDecoration: card.isPassed
                              ? 'line-through'
                              : 'none',
                          }}
                        >
                          {card.priceText}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div
                      key={`poster-empty-${rowIdx}-${colIdx}`}
                      style={{
                        display: 'flex',
                        flex: 1,
                        height: `${cardHeight}px`,
                      }}
                    />
                  )
                )}
              </div>
            ))}
          </div>

          {/* FOOTER: QR SVG thật + hướng dẫn quét thời gian thực */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'row',
              alignItems: 'center',
              gap: '24px',
              backgroundColor: '#064E3B',
              color: '#FFFFFF',
              borderRadius: '22px',
              padding: '18px 24px',
              width: '100%',
            }}
          >
            {/* QR Code SVG Vector (100% cục bộ, quét thật) */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '148px',
                height: '148px',
                borderRadius: '14px',
                backgroundColor: '#FFFFFF',
                padding: '8px',
                flexShrink: 0,
              }}
            >
              <svg
                width="132"
                height="132"
                viewBox={`0 0 ${qrData.viewBoxSize} ${qrData.viewBoxSize}`}
              >
                <rect
                  width={qrData.viewBoxSize}
                  height={qrData.viewBoxSize}
                  fill="#FFFFFF"
                />
                <path d={qrData.pathData} fill="#111827" />
              </svg>
            </div>

            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                flex: 1,
                gap: '10px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  fontSize: '24px',
                  fontWeight: 700,
                  lineHeight: 1.25,
                  color: '#FFFFFF',
                }}
              >
                Quét mã xem món còn/hết theo thời gian thực
              </div>

              <div
                style={{
                  display: 'flex',
                  fontSize: '18px',
                  fontWeight: 400,
                  color: '#A7F3D0',
                }}
              >
                {`Tổng giá tham khảo còn lại: ${totalRemainingText} • Gặp trực tiếp 0đ cọc`}
              </div>

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  borderTop: '1px solid rgba(255,255,255,0.2)',
                  paddingTop: '10px',
                  fontSize: '16px',
                  color: '#D1FAE5',
                }}
              >
                <div style={{ display: 'flex', fontWeight: 700 }}>
                  {truncateNfc(`${activeHost}/bundles/${detail.bundle.slug}`, 46)}
                </div>
                <div style={{ display: 'flex' }}>
                  {hiddenItemsCount > 0
                    ? `+ ${hiddenItemsCount} món khác trên link`
                    : 'Link cập nhật tự động khi đã pass'}
                </div>
              </div>
            </div>
          </div>
        </div>
      ),
      {
        width: BUNDLE_POSTER_4X5_WIDTH,
        height: BUNDLE_POSTER_4X5_HEIGHT,
        fonts,
        headers,
      }
    );

    outcome = 'success';
    return imageResponse;
  } finally {
    metric('campass.bundle_poster_4x5.generated', 1, { outcome });
    metric(
      'campass.bundle_poster_4x5.duration_ms',
      performance.now() - startedAt,
      { outcome }
    );
  }
}
