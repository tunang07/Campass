import { ImageResponse } from 'next/og';
import { metric } from '@vercel/functions';
import { db, type AppDatabase } from '@/db';
import { HANOI_DISTRICT_LABELS } from '@/lib/constants/hanoi';
import { getActiveCanonicalHost } from '@/lib/domain';
import {
  getVietnameseOgFonts,
  loadPosterImageDataUri,
} from '@/lib/og/vietnamese-fonts';
import { formatReferencePriceVnd } from '@/lib/utils';
import { getBundleDetailBySlug } from '@/modules/bundles';

export type BundlePosterFormat = 'square' | 'story';

const POSTER_DIMENSIONS: Record<
  BundlePosterFormat,
  { width: number; height: number }
> = {
  square: { width: 1080, height: 1080 },
  story: { width: 1080, height: 1920 },
};

function formatDeadlineVi(date: Date): string {
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(date);
}

function truncateText(value: string, maxLen: number): string {
  const normalized = value.normalize('NFC');
  if (normalized.length <= maxLen) return normalized;
  return `${normalized.slice(0, maxLen - 1).trimEnd()}…`;
}

export async function renderBundlePosterResponse(params: {
  slug: string;
  format: BundlePosterFormat;
  download?: boolean;
  database?: AppDatabase;
}): Promise<Response> {
  const startedAt = performance.now();
  const dimensions = POSTER_DIMENSIONS[params.format];

  try {
    const detail = await getBundleDetailBySlug(
      params.slug,
      params.database ?? db
    );
    if (!detail) {
      metric('campass.og_poster.generated', 1, {
        format: params.format,
        outcome: 'not_found',
      });
      return Response.json(
        { ok: false, message: 'Không tìm thấy Combo dọn phòng.' },
        { status: 404 }
      );
    }

    const [fonts, collageTiles] = await Promise.all([
      getVietnameseOgFonts(),
      Promise.all(
        detail.items.slice(0, 4).map(async (item) => {
          const dataUri = await loadPosterImageDataUri(item.images[0]?.url);
          return {
            id: item.id,
            title: truncateText(item.title, 34),
            priceText:
              item.isGiveaway || item.priceVnd <= 0
                ? 'Tặng 0đ'
                : formatReferencePriceVnd(item.priceVnd, false),
            isPassed: item.status !== 'ACTIVE',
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
    const activeHost = getActiveCanonicalHost(process.env.NEXT_PUBLIC_APP_URL);
    const shortLink = `${activeHost}/bundles/${detail.bundle.slug}`;

    const paddedTiles = Array.from({ length: 4 }).map(
      (_, idx) => collageTiles[idx] ?? null
    );
    const topRow = paddedTiles.slice(0, 2);
    const bottomRow = paddedTiles.slice(2, 4);
    const isStory = params.format === 'story';
    const tileHeight = isStory ? 350 : 244;

    const checklistItems = detail.items.slice(0, isStory ? 6 : 0);

    const headers: Record<string, string> = {
      'Cache-Control':
        'public, max-age=300, s-maxage=1800, stale-while-revalidate=86400',
    };
    if (params.download) {
      const safeSlug = detail.bundle.slug
        .replace(/[^a-z0-9-_]/gi, '')
        .slice(0, 60);
      headers['Content-Disposition'] =
        `attachment; filename="campass-combo-${safeSlug}-${params.format}.png"`;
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
            backgroundColor: '#F8F9FA',
            color: '#111827',
            fontFamily: 'Be Vietnam Pro',
            padding: isStory ? '64px 56px' : '44px 48px',
          }}
        >
          {/* Top Brand + Status Row */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: isStory ? '24px' : '16px',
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
                  gap: '14px',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: '48px',
                    height: '48px',
                    borderRadius: '12px',
                    backgroundColor: '#047857',
                    color: '#FFFFFF',
                    fontSize: '26px',
                    fontWeight: 700,
                  }}
                >
                  C
                </div>
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  <div
                    style={{
                      display: 'flex',
                      fontSize: '24px',
                      fontWeight: 700,
                      color: '#111827',
                    }}
                  >
                    CamPass Hà Nội
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      fontSize: '16px',
                      fontWeight: 400,
                      color: '#4B5563',
                    }}
                  >
                    {`Combo dọn phòng • ${districtLabel}`}
                  </div>
                </div>
              </div>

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
                    backgroundColor: '#ECFDF5',
                    border: '2px solid #A7F3D0',
                    color: '#047857',
                    fontSize: '20px',
                    fontWeight: 700,
                    padding: '10px 20px',
                    borderRadius: '999px',
                  }}
                >
                  {`Còn ${detail.remainingActiveCount}/${detail.totalItemsCount} món`}
                </div>
              </div>
            </div>

            {/* Title + Deadline */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  fontSize: isStory ? '44px' : '34px',
                  fontWeight: 700,
                  lineHeight: 1.24,
                  color: '#111827',
                }}
              >
                {truncateText(detail.bundle.title, isStory ? 84 : 74)}
              </div>

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: '16px',
                  fontSize: '19px',
                  color: '#4B5563',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    backgroundColor: '#FEF3C7',
                    color: '#92400E',
                    fontWeight: 700,
                    padding: '6px 14px',
                    borderRadius: '10px',
                  }}
                >
                  {`Trả phòng trước ${deadlineText}`}
                </div>
                <div
                  style={{ display: 'flex', fontWeight: 700, color: '#047857' }}
                >
                  {`Điểm hẹn: ${truncateText(detail.landmarkShortName, 32)}`}
                </div>
              </div>
            </div>
          </div>

          {/* 2x2 Collage (100% Flexbox — NO CSS Grid) */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
              width: '100%',
              marginTop: isStory ? '28px' : '18px',
              marginBottom: isStory ? '28px' : '18px',
            }}
          >
            {[topRow, bottomRow].map((row, rowIdx) => (
              <div
                key={`row-${rowIdx}`}
                style={{
                  display: 'flex',
                  flexDirection: 'row',
                  gap: '16px',
                  width: '100%',
                }}
              >
                {row.map((tile, colIdx) => (
                  <div
                    key={tile ? tile.id : `empty-${rowIdx}-${colIdx}`}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      flex: 1,
                      height: `${tileHeight}px`,
                      backgroundColor: '#FFFFFF',
                      borderRadius: '20px',
                      border: '2px solid #E5E7EB',
                      overflow: 'hidden',
                      position: 'relative',
                    }}
                  >
                    {tile ? (
                      <div
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          width: '100%',
                          height: '100%',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            flex: 1,
                            width: '100%',
                            backgroundColor: '#F4F4F5',
                            alignItems: 'center',
                            justifyContent: 'center',
                            overflow: 'hidden',
                            position: 'relative',
                          }}
                        >
                          {tile.dataUri ? (
                            <img
                              src={tile.dataUri}
                              alt={tile.title}
                              style={{
                                width: '100%',
                                height: '100%',
                                objectFit: 'cover',
                                opacity: tile.isPassed ? 0.45 : 1,
                              }}
                            />
                          ) : (
                            <div
                              style={{
                                display: 'flex',
                                fontSize: '20px',
                                fontWeight: 700,
                                color: '#6B7280',
                                padding: '16px',
                                textAlign: 'center',
                              }}
                            >
                              {tile.title}
                            </div>
                          )}

                          {tile.isPassed ? (
                            <div
                              style={{
                                display: 'flex',
                                position: 'absolute',
                                top: '14px',
                                left: '14px',
                                backgroundColor: '#111827',
                                color: '#FFFFFF',
                                fontSize: '16px',
                                fontWeight: 700,
                                padding: '6px 14px',
                                borderRadius: '999px',
                              }}
                            >
                              ĐÃ PASS
                            </div>
                          ) : null}
                        </div>

                        <div
                          style={{
                            display: 'flex',
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '12px 16px',
                            backgroundColor: '#FFFFFF',
                            borderTop: '1px solid #F1F5F9',
                            gap: '10px',
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              fontSize: '18px',
                              fontWeight: 700,
                              color: tile.isPassed ? '#9CA3AF' : '#111827',
                              textDecoration: tile.isPassed
                                ? 'line-through'
                                : 'none',
                            }}
                          >
                            {truncateText(tile.title, 22)}
                          </div>
                          <div
                            style={{
                              display: 'flex',
                              fontSize: '18px',
                              fontWeight: 700,
                              color: tile.isPassed ? '#9CA3AF' : '#047857',
                              flexShrink: 0,
                            }}
                          >
                            {tile.priceText}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div
                        style={{
                          display: 'flex',
                          flex: 1,
                          alignItems: 'center',
                          justifyContent: 'center',
                          backgroundColor: '#F4F4F5',
                          color: '#6B7280',
                          fontSize: '18px',
                          fontWeight: 700,
                        }}
                      >
                        CamPass Hà Nội
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ))}
          </div>

          {/* Extra Story Checklist Panel (1080x1920) */}
          {isStory ? (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '14px',
                backgroundColor: '#FFFFFF',
                border: '2px solid #E5E7EB',
                borderRadius: '24px',
                padding: '28px 32px',
                marginBottom: '24px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    fontSize: '24px',
                    fontWeight: 700,
                    color: '#111827',
                  }}
                >
                  Danh sách món trong Combo
                </div>
                <div
                  style={{
                    display: 'flex',
                    fontSize: '22px',
                    fontWeight: 700,
                    color: '#047857',
                  }}
                >
                  {`Tổng còn lại: ${totalRemainingText}`}
                </div>
              </div>

              <div
                style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}
              >
                {checklistItems.map((it, idx) => {
                  const crossed = it.status !== 'ACTIVE';
                  return (
                    <div
                      key={it.id}
                      style={{
                        display: 'flex',
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '10px 14px',
                        borderRadius: '12px',
                        backgroundColor: crossed ? '#F4F4F5' : '#ECFDF5',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          fontSize: '20px',
                          fontWeight: 400,
                          color: crossed ? '#6B7280' : '#111827',
                          textDecoration: crossed ? 'line-through' : 'none',
                        }}
                      >
                        {`${idx + 1}. ${truncateText(it.title, 44)}`}
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          fontSize: '20px',
                          fontWeight: 700,
                          color: crossed ? '#6B7280' : '#047857',
                        }}
                      >
                        {crossed
                          ? 'Đã pass'
                          : it.isGiveaway || it.priceVnd <= 0
                            ? 'Tặng 0đ'
                            : formatReferencePriceVnd(it.priceVnd, false)}
                      </div>
                    </div>
                  );
                })}
              </div>

              {detail.bundle.bundleDiscountNote ? (
                <div
                  style={{
                    display: 'flex',
                    marginTop: '6px',
                    padding: '14px 18px',
                    borderRadius: '14px',
                    backgroundColor: '#FEF3C7',
                    color: '#92400E',
                    fontSize: '19px',
                    fontWeight: 700,
                  }}
                >
                  {`Ưu đãi lấy gom: ${truncateText(detail.bundle.bundleDiscountNote, 96)}`}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Bottom Summary & Share Footer */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
              backgroundColor: '#064E3B',
              color: '#FFFFFF',
              borderRadius: '22px',
              padding: isStory ? '28px 32px' : '22px 28px',
            }}
          >
            <div
              style={{
                display: 'flex',
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div
                style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}
              >
                <div
                  style={{
                    display: 'flex',
                    fontSize: '18px',
                    color: '#A7F3D0',
                    fontWeight: 400,
                  }}
                >
                  {detail.sellerIsEduVerified
                    ? `@${detail.sellerUsername} • Đã xác thực sinh viên .edu.vn`
                    : `@${detail.sellerUsername} • Hẹn gặp trực tiếp 0đ trung gian`}
                </div>
                <div
                  style={{
                    display: 'flex',
                    fontSize: isStory ? '26px' : '22px',
                    fontWeight: 700,
                    color: '#FFFFFF',
                  }}
                >
                  {`Tổng giá tham khảo còn lại: ${totalRemainingText}`}
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  backgroundColor: '#10B981',
                  color: '#022C22',
                  fontSize: '19px',
                  fontWeight: 700,
                  padding: '10px 20px',
                  borderRadius: '12px',
                }}
              >
                Gặp trực tiếp • 0đ cọc
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderTop: '1px solid rgba(255,255,255,0.2)',
                paddingTop: '12px',
                fontSize: '17px',
                color: '#D1FAE5',
              }}
            >
              <div style={{ display: 'flex' }}>{truncateText(shortLink, 58)}</div>
              <div style={{ display: 'flex', fontWeight: 700 }}>
                Tự động gạch ngang món đã pass
              </div>
            </div>
          </div>
        </div>
      ),
      {
        width: dimensions.width,
        height: dimensions.height,
        fonts,
        headers,
      }
    );

    metric('campass.og_poster.generated', 1, {
      format: params.format,
      outcome: 'success',
    });

    return imageResponse;
  } catch (error) {
    metric('campass.og_poster.generated', 1, {
      format: params.format,
      outcome: 'error',
    });
    throw error;
  } finally {
    metric('campass.og_poster.duration_ms', performance.now() - startedAt, {
      format: params.format,
    });
  }
}
