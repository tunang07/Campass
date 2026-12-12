import React, { Suspense } from 'react';
import Link from 'next/link';
import { asc, eq, or, sql } from 'drizzle-orm';
import { ShieldCheck } from 'lucide-react';
import { listActiveBundles } from '@/actions/bundle.actions';
import { GlobalInteractiveOverlays } from '@/components/interactive/GlobalInteractiveOverlays';
import { WebViewGuardBanner } from '@/components/shared/WebViewGuardBanner';
import {
  CamPassInteractiveProvider,
  type CamPassBootstrapPayload,
} from '@/components/shared/CamPassInteractiveContext';
import {
  ShellNavigation,
  type ShellViewerInfo,
} from '@/components/layout/ShellNavigation';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import {
  categories,
  conversations,
  favorites,
  hanoiLandmarks,
} from '@/db/schema';
import { getCurrentUserProfile } from '@/lib/auth/session';
import {
  HANOI_CATEGORIES_SEED,
  HANOI_LANDMARKS_SEED,
} from '@/lib/constants/hanoi';
import { DOMAIN_TOPOLOGY } from '@/lib/domain';
import { getEnv, isLocalDemoAuthEnabled } from '@/lib/env';
import { searchListings } from '@/services/search.service';

async function loadShellContext(): Promise<{
  viewer: ShellViewerInfo | null;
  bootstrap: CamPassBootstrapPayload;
}> {
  const env = getEnv();
  const authConfig = {
    allowLocalDemo: isLocalDemoAuthEnabled(env),
    supabaseConfigured: !env.NEXT_PUBLIC_SUPABASE_URL.includes(
      'campass-demo.supabase.co'
    ),
  };

  try {
    await ensureDatabaseReady();

    const [profile, feedRes, activeBundles, dbCategories, dbLandmarks] =
      await Promise.all([
        getCurrentUserProfile(),
        searchListings({ limit: 60 }, db),
        listActiveBundles(db),
        db.select().from(categories).orderBy(asc(categories.sortOrder)),
        db.select().from(hanoiLandmarks).orderBy(asc(hanoiLandmarks.name)),
      ]);

    let viewer: ShellViewerInfo | null = null;
    let savedListingIds: string[] = [];

    if (profile) {
      const [convRows, favRows] = await Promise.all([
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(conversations)
          .where(
            or(
              eq(conversations.buyerId, profile.id),
              eq(conversations.sellerId, profile.id)
            )
          ),
        db
          .select({ listingId: favorites.listingId })
          .from(favorites)
          .where(eq(favorites.userId, profile.id)),
      ]);

      savedListingIds = favRows.map((f) => f.listingId);
      viewer = {
        id: profile.id,
        username: profile.username,
        fullName: profile.fullName,
        email: profile.email,
        avatarUrl: profile.avatarUrl,
        isEduVerified: profile.isEduVerified,
        role: profile.role,
        hanoiDistrict: profile.hanoiDistrict,
        primaryLandmarkId: profile.primaryLandmarkId,
        ageTier: profile.ageTier,
        conversationsCount: Number(convRows[0]?.count ?? 0),
      };
    }

    const bootstrap: CamPassBootstrapPayload = {
      viewer,
      authConfig,
      listings: feedRes.items,
      bundles: activeBundles.map((b) => ({
        id: b.id,
        slug: b.slug,
        sellerId: b.sellerId,
        title: b.title,
        description: b.description,
        hanoiDistrict: b.hanoiDistrict,
        landmarkId: b.landmarkId,
        landmarkShortName: b.landmarkShortName,
        landmarkName: b.landmarkName,
        moveOutDeadlineIso: b.moveOutDeadline.toISOString(),
        bundleDiscountNote: b.bundleDiscountNote ?? '',
        sellerUsername: b.sellerUsername,
        sellerFullName: b.sellerFullName,
        sellerIsEduVerified: b.sellerIsEduVerified,
        items: b.items,
      })),
      savedListingIds,
      categories:
        dbCategories.length > 0
          ? dbCategories.map((c) => ({
              id: c.id,
              slug: c.slug,
              name: c.name,
              iconName: c.iconName,
              isAcademic: c.isAcademic,
              requiresAdult18Plus: c.requiresAdult18Plus,
            }))
          : HANOI_CATEGORIES_SEED.map((c, idx) => ({
              id: idx + 1,
              slug: c.slug,
              name: c.name,
              iconName: c.iconName,
              isAcademic: c.isAcademic,
              requiresAdult18Plus: c.requiresAdult18Plus,
            })),
      landmarks:
        dbLandmarks.length > 0
          ? dbLandmarks.map((l) => ({
              id: l.id,
              slug: l.slug,
              name: l.name,
              shortName: l.shortName,
              district: l.district,
              isMinorSafeSpot: l.isMinorSafeSpot,
              safeSpotHint: l.safeSpotHint,
            }))
          : HANOI_LANDMARKS_SEED.map((l, idx) => ({
              id: idx + 1,
              slug: l.slug,
              name: l.name,
              shortName: l.shortName,
              district: l.district,
              isMinorSafeSpot: l.isMinorSafeSpot,
              safeSpotHint: l.safeSpotHint,
            })),
    };

    return { viewer, bootstrap };
  } catch {
    return {
      viewer: null,
      bootstrap: {
        viewer: null,
        authConfig,
        listings: [],
        bundles: [],
        savedListingIds: [],
        categories: HANOI_CATEGORIES_SEED.map((c, idx) => ({
          id: idx + 1,
          slug: c.slug,
          name: c.name,
          iconName: c.iconName,
          isAcademic: c.isAcademic,
          requiresAdult18Plus: c.requiresAdult18Plus,
        })),
        landmarks: HANOI_LANDMARKS_SEED.map((l, idx) => ({
          id: idx + 1,
          slug: l.slug,
          name: l.name,
          shortName: l.shortName,
          district: l.district,
          isMinorSafeSpot: l.isMinorSafeSpot,
          safeSpotHint: l.safeSpotHint,
        })),
      },
    };
  }
}

export async function SiteShell({
  children,
}: {
  children: React.ReactNode;
}): Promise<React.JSX.Element> {
  const { viewer, bootstrap } = await loadShellContext();

  return (
    <CamPassInteractiveProvider bootstrap={bootstrap}>
      <div className="flex min-h-screen flex-col bg-[#F6F8FA]">
        <WebViewGuardBanner />

        <Suspense
          fallback={
            <div className="h-16 border-b border-slate-200/80 bg-white/95" />
          }
        >
          <ShellNavigation viewer={viewer} />
        </Suspense>

        {/* Main Content (safe bottom padding on mobile for thumb nav) */}
        <main className="pb-safe-nav flex-1 lg:pb-14">{children}</main>

        {/* Clean Non-Commercial Footer */}
        <footer className="border-t border-slate-200/80 bg-white pb-24 pt-9 text-xs text-slate-600 lg:pb-10">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <div className="grid gap-8 sm:grid-cols-3">
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 font-bold text-slate-900">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#ECFDF5] text-[#059669]">
                    <ShieldCheck className="h-4 w-4" />
                  </span>
                  <span>CamPass Hà Nội — Campus Pass &amp; Trust Passport</span>
                </div>
                <p className="leading-relaxed text-slate-600">
                  Bảng tin cộng đồng sinh viên <strong>100% Phi lợi nhuận — 0đ trung gian</strong>.
                  Gặp trực tiếp tại điểm hẹn an toàn thuộc 12 quận nội thành, Hòa Lạc &amp; các cụm
                  trường Hà Nội.
                </p>
                <p className="text-[11px] text-slate-500">
                  Hỗ trợ &amp; Báo cáo vi phạm:{' '}
                  <a
                    href={`mailto:${DOMAIN_TOPOLOGY.supportEmail}`}
                    className="font-semibold text-[#047857] hover:underline"
                  >
                    {DOMAIN_TOPOLOGY.supportEmail}
                  </a>
                </p>
              </div>

              <div className="space-y-2">
                <p className="font-bold text-slate-900">Pháp lý &amp; An toàn Học đường</p>
                <ul className="space-y-1.5">
                  <li>
                    <Link href="/safety" className="hover:text-[#047857] hover:underline">
                      Cẩm nang Gặp trực tiếp tại điểm hẹn an toàn
                    </Link>
                  </li>
                  <li>
                    <Link href="/terms" className="hover:text-[#047857] hover:underline">
                      Điều khoản Bảng tin Cộng đồng Phi lợi nhuận
                    </Link>
                  </li>
                  <li>
                    <Link href="/privacy" className="hover:text-[#047857] hover:underline">
                      Bảo vệ Dữ liệu Cá nhân &amp; Quyền xóa tài khoản
                    </Link>
                  </li>
                </ul>
              </div>

              <div className="space-y-2">
                <p className="font-bold text-slate-900">Tiện ích Sinh viên Hà Nội</p>
                <ul className="space-y-1.5">
                  <li>
                    <Link href="/bundles" className="hover:text-[#047857] hover:underline">
                      Combo Chuyển Trọ / Ra Trường 1-Click
                    </Link>
                  </li>
                  <li>
                    <Link href="/?free=1" className="hover:text-[#047857] hover:underline">
                      Trạm Tặng 0đ Giáo trình &amp; Đồ trọ
                    </Link>
                  </li>
                  <li>
                    <Link
                      href="/dashboard/verification"
                      className="hover:text-[#047857] hover:underline"
                    >
                      Huy hiệu Sinh viên .edu.vn (Tự nguyện • Không thu CCCD)
                    </Link>
                  </li>
                </ul>
              </div>
            </div>

            <div className="mt-7 border-t border-slate-100 pt-4 text-[11px] leading-relaxed text-slate-500">
              CamPass không phải sàn thương mại điện tử thu phí, không giữ tiền hộ và không có chức
              năng thanh toán trực tuyến. Mọi mức giá hiển thị là{' '}
              <strong>Giá pass tham khảo</strong> để hai bên tự kiểm tra hiện trạng khi gặp trực
              tiếp tại điểm hẹn an toàn.
            </div>
          </div>
        </footer>
      </div>
      <GlobalInteractiveOverlays />
    </CamPassInteractiveProvider>
  );
}
