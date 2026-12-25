import path from 'node:path';
import dotenv from 'dotenv';
import { eq, sql } from 'drizzle-orm';
import { buildUserPhoneAad, encryptSensitiveText } from '@/lib/crypto';
import {
  HANOI_CATEGORIES_SEED,
  HANOI_DISTRICT_LABELS,
  HANOI_LANDMARKS_SEED,
} from '@/lib/constants/hanoi';
import { buildNormalizedListingSearchText } from '@/lib/search/normalize-vi';
import {
  closeDatabaseConnections,
  createDatabaseConnection,
  type AppDatabase,
} from './index';
import { runDatabaseMigrations } from './migrate-runner';
import {
  categories,
  hanoiLandmarks,
  listingBundles,
  listings,
  users,
  type ListingImageItem,
} from './schema';

const DEMO_PORTRAIT_BOOK_IMAGES = {
  giaiTich: {
    url: '/images/demo/giai-tich-bach-khoa.jpg',
    fileId: 'seed_demo_giai_tich_bk',
    width: 600,
    height: 800,
  },
  cauTrucDuLieu: {
    url: '/images/demo/cau-truc-du-lieu-it3011.jpg',
    fileId: 'seed_demo_ctdl_it3011',
    width: 600,
    height: 800,
  },
  ieltsKinhTe: {
    url: '/images/demo/sach-ielts-kinh-te.jpg',
    fileId: 'seed_demo_ielts_kinh_te',
    width: 600,
    height: 800,
  },
  luatDanSu: {
    url: '/images/demo/luat-dan-su-hlu.jpg',
    fileId: 'seed_demo_luat_dan_su',
    width: 600,
    height: 800,
  },
  deCuongVatLy: {
    url: '/images/demo/de-cuong-vat-ly-ph1110.jpg',
    fileId: 'seed_demo_vat_ly_ph1110',
    width: 600,
    height: 800,
  },
} as const satisfies Record<string, ListingImageItem>;

const DEMO_SQUARE_ITEM_IMAGES = {
  casio580: {
    url: '/images/demo/casio-fx-580vnx.jpg',
    fileId: 'seed_demo_casio_580vnx',
    width: 720,
    height: 720,
  },
  denHoc: {
    url: '/images/demo/den-hoc-rang-dong.jpg',
    fileId: 'seed_demo_den_hoc_rd',
    width: 720,
    height: 720,
  },
  quatSenko: {
    url: '/images/demo/quat-cay-senko.jpg',
    fileId: 'seed_demo_quat_senko',
    width: 720,
    height: 720,
  },
  banGapGo: {
    url: '/images/demo/ban-gap-go-soi.jpg',
    fileId: 'seed_demo_ban_gap_go',
    width: 720,
    height: 720,
  },
  phimCoChuot: {
    url: '/images/demo/phim-co-chuot-g102.jpg',
    fileId: 'seed_demo_phim_co_g102',
    width: 720,
    height: 720,
  },
  keSachGo: {
    url: '/images/demo/ke-sach-go-3-tang.jpg',
    fileId: 'seed_demo_ke_sach_go',
    width: 720,
    height: 720,
  },
  dungCuVe: {
    url: '/images/demo/dung-cu-ve-kien-truc.jpg',
    fileId: 'seed_demo_dung_cu_ve',
    width: 720,
    height: 720,
  },
  xeDapMini: {
    url: '/images/demo/xe-dap-mini-sinh-vien.jpg',
    fileId: 'seed_demo_xe_dap_mini',
    width: 720,
    height: 720,
  },
  amSieuToc: {
    url: '/images/demo/am-sieu-toc-inox.jpg',
    fileId: 'seed_demo_am_sieu_toc',
    width: 720,
    height: 720,
  },
  noiComMini: {
    url: '/images/demo/noi-com-dien-mini.jpg',
    fileId: 'seed_demo_noi_com_mini',
    width: 720,
    height: 720,
  },
  gheXoayLuoi: {
    url: '/images/demo/ghe-xoay-luoi.jpg',
    fileId: 'seed_demo_ghe_xoay_luoi',
    width: 720,
    height: 720,
  },
  manChupMocAo: {
    url: '/images/demo/man-chup-moc-ao-ktx.jpg',
    fileId: 'seed_demo_man_chup_ktx',
    width: 720,
    height: 720,
  },
  giaPhoiInox: {
    url: '/images/demo/gia-phoi-quan-ao-inox.jpg',
    fileId: 'seed_demo_gia_phoi_inox',
    width: 720,
    height: 720,
  },
  giaDoLaptop: {
    url: '/images/demo/gia-do-laptop-nhom.jpg',
    fileId: 'seed_demo_gia_do_laptop',
    width: 720,
    height: 720,
  },
  khayTaiLieu: {
    url: '/images/demo/khay-dung-tai-lieu-3-ngan.jpg',
    fileId: 'seed_demo_khay_tai_lieu',
    width: 720,
    height: 720,
  },
} as const satisfies Record<string, ListingImageItem>;

export const SEED_IMAGE_BY_LISTING_SLUG: Readonly<
  Record<string, ListingImageItem>
> = {
  'giai-tich-1-mi1111-dai-hoc-bach-khoa-ha-noi':
    DEMO_PORTRAIT_BOOK_IMAGES.giaiTich,
  'tang-0d-tai-lieu-lap-trinh-c-va-cau-truc-du-lieu-it3011-hust':
    DEMO_PORTRAIT_BOOK_IMAGES.cauTrucDuLieu,
  'den-hoc-chong-can-va-ban-gap-sinh-vien-fpt-hoa-lac':
    DEMO_SQUARE_ITEM_IMAGES.denHoc,
  'may-tinh-casio-fx-580vn-x-on-thi-thptqg-hsa-cau-giay':
    DEMO_SQUARE_ITEM_IMAGES.casio580,
  'sach-cambridge-ielts-academic-va-giao-trinh-kinh-te-vi-mo-neu':
    DEMO_PORTRAIT_BOOK_IMAGES.ieltsKinhTe,
  'quat-cay-senko-3-toc-do-em-mat-ktx-neu': DEMO_SQUARE_ITEM_IMAGES.quatSenko,
  'ban-hoc-gap-gon-chan-thep-60x40-xay-dung': DEMO_SQUARE_ITEM_IMAGES.banGapGo,
  'tang-0d-man-chup-tu-bung-va-moc-ao-ktx-fpt':
    DEMO_SQUARE_ITEM_IMAGES.manChupMocAo,
  'ban-phim-co-akko-blue-switch-va-chuot-logitech-g102':
    DEMO_SQUARE_ITEM_IMAGES.phimCoChuot,
  'giao-trinh-luat-dan-su-hlu-moi-99': DEMO_PORTRAIT_BOOK_IMAGES.luatDanSu,
  'tang-0d-ke-gia-sach-go-3-tang-chua-lang': DEMO_SQUARE_ITEM_IMAGES.keSachGo,
  'bo-dung-cu-ve-ky-thuat-kien-truc-hau-ptit': DEMO_SQUARE_ITEM_IMAGES.dungCuVe,
  'xe-dap-mini-sinh-vien-thong-nhat-gia-lam': DEMO_SQUARE_ITEM_IMAGES.xeDapMini,

  // Combo Hòa Lạc (5 món)
  'combo-hl-1-quat-lung-senko-3-toc-do': DEMO_SQUARE_ITEM_IMAGES.quatSenko,
  'combo-hl-2-ban-hoc-go-thong-gap-gon': DEMO_SQUARE_ITEM_IMAGES.banGapGo,
  'combo-hl-3-ke-sach-4-tang-lap-ghep': DEMO_SQUARE_ITEM_IMAGES.keSachGo,
  'combo-hl-4-am-sieu-toc-sunhouse-1-8l': DEMO_SQUARE_ITEM_IMAGES.amSieuToc,
  'combo-hl-5-gia-phoi-quan-ao-inox-don': DEMO_SQUARE_ITEM_IMAGES.giaPhoiInox,

  // Combo Bách Khoa KTX B7 (5 món)
  'combo-bkx-1-quat-cay-lung-senko-b7': DEMO_SQUARE_ITEM_IMAGES.quatSenko,
  'combo-bkx-2-ban-hoc-gap-gon-go-soi-b7': DEMO_SQUARE_ITEM_IMAGES.banGapGo,
  'combo-bkx-3-den-ban-hoc-chong-can-b7': DEMO_SQUARE_ITEM_IMAGES.denHoc,
  'combo-bkx-4-tang-0d-de-cuong-vat-ly-dai-cuong':
    DEMO_PORTRAIT_BOOK_IMAGES.deCuongVatLy,
  'combo-bkx-5-noi-com-dien-mini-1-2l-ktx-b7':
    DEMO_SQUARE_ITEM_IMAGES.noiComMini,

  // Combo Xuân Thủy Cầu Giấy (4 món)
  'combo-cg-1-ghe-xoay-luoi-hoc-bai-cau-giay':
    DEMO_SQUARE_ITEM_IMAGES.gheXoayLuoi,
  'combo-cg-2-gia-do-laptop-nhom-nguyen-khoi':
    DEMO_SQUARE_ITEM_IMAGES.giaDoLaptop,
  'combo-cg-3-ke-sach-de-ban-go-thong-xuan-thuy':
    DEMO_SQUARE_ITEM_IMAGES.keSachGo,
  'combo-cg-4-tang-0d-khay-dung-tai-lieu-3-ngan':
    DEMO_SQUARE_ITEM_IMAGES.khayTaiLieu,
};

export const DEMO_USERS = {
  minhHust: {
    id: '11111111-1111-4111-8111-111111111111',
    username: 'minh_bk_k68',
    email: 'minh.bk@example.com',
    eduEmail: 'minh.nt235101@sis.hust.edu.vn',
    fullName: 'Nguyễn Tuấn Minh',
    dateOfBirth: '2005-04-15',
    persona: 'UNIVERSITY_STUDENT' as const,
    role: 'USER' as const,
    isEduVerified: true,
    hanoiDistrict: 'HAI_BA_TRUNG' as const,
    landmarkSlug: 'dh-bach-khoa-hust',
    rawPhone: '0988112233',
  },
  linhFpt: {
    id: '22222222-2222-4222-8222-222222222222',
    username: 'linh_fpt_hl',
    email: 'linh.fpt@example.com',
    eduEmail: 'linhntkhe180112@fpt.edu.vn',
    fullName: 'Trần Khánh Linh',
    dateOfBirth: '2004-09-20',
    persona: 'UNIVERSITY_STUDENT' as const,
    role: 'USER' as const,
    isEduVerified: true,
    hanoiDistrict: 'THACH_THAT' as const,
    landmarkSlug: 'dh-fpt-hoa-lac',
    rawPhone: '0977223344',
  },
  namMinor17: {
    id: '33333333-3333-4333-8333-333333333333',
    username: 'nam_ams_17',
    email: 'nam.ams@example.com',
    eduEmail: null,
    fullName: 'Lê Hoàng Nam',
    dateOfBirth: '2009-08-10', // 17 tuổi vào năm 2026
    persona: 'HIGH_SCHOOL_STUDENT' as const,
    role: 'USER' as const,
    isEduVerified: false,
    hanoiDistrict: 'CAU_GIAY' as const,
    landmarkSlug: 'thpt-chuyen-amsterdam',
    rawPhone: '0912334455',
  },
  linhUlis: {
    id: '3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f',
    username: 'linh_ulis_k66',
    email: 'linh.ulis@example.com',
    eduEmail: 'linh.nt210488@ulis.vnu.edu.vn',
    fullName: 'Phạm Thùy Linh',
    dateOfBirth: '2003-11-08',
    persona: 'UNIVERSITY_STUDENT' as const,
    role: 'USER' as const,
    isEduVerified: true,
    hanoiDistrict: 'CAU_GIAY' as const,
    landmarkSlug: 'dhqghn-xuan-thuy-vnu',
    rawPhone: '0966554433',
  },
  adminHanoi: {
    id: '99999999-9999-4999-8999-999999999999',
    username: 'campass_admin',
    email: 'support@campass.vn',
    eduEmail: 'admin@vnu.edu.vn',
    fullName: 'Ban Điều Hành Cộng Đồng CamPass',
    dateOfBirth: '1999-01-15',
    persona: 'YOUNG_WORKER' as const,
    role: 'ADMIN' as const,
    isEduVerified: true,
    hanoiDistrict: 'CAU_GIAY' as const,
    landmarkSlug: 'dhqghn-xuan-thuy-vnu',
    rawPhone: '0909887766',
  },
} as const;

export const SEED_FATAL_ERROR_MESSAGE =
  'FATAL: Refusing to execute demo seed (campass_admin) against production/remote database';

const SAFE_LOCAL_SEED_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  '::1',
  'pglite',
]);

function isSafeLocalOrPgliteSeedUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (
    trimmed.length === 0 ||
    trimmed.startsWith('pglite://') ||
    trimmed.startsWith('memory://') ||
    trimmed.startsWith('file:')
  ) {
    return true;
  }

  try {
    const parsed = new URL(trimmed);
    const normalizedHost = parsed.hostname
      .trim()
      .toLowerCase()
      .replace(/^\[|\]$/g, '');
    return SAFE_LOCAL_SEED_HOSTS.has(normalizedHost);
  } catch {
    return false;
  }
}

export interface SafeSeedEnvironmentCheckInput {
  nodeEnv?: string;
  databaseUrl?: string;
  directUrl?: string;
  allowRemoteDevSeed?: string;
  vercel?: string;
  vercelEnv?: string;
}

/**
 * Chốt chặn cứng chống chạy nhầm seed tài khoản demo (`campass_admin`) lên CSDL Production / Remote / Vercel.
 */
export function assertSafeSeedEnvironment(
  input?: SafeSeedEnvironmentCheckInput
): void {
  const nodeEnv = (input?.nodeEnv ?? process.env.NODE_ENV ?? '').trim();
  if (nodeEnv === 'production') {
    throw new Error(SEED_FATAL_ERROR_MESSAGE);
  }

  const isVercel =
    (input?.vercel ?? process.env.VERCEL ?? '').trim() === '1' ||
    (input?.vercelEnv ?? process.env.VERCEL_ENV ?? '').trim().length > 0;
  if (isVercel) {
    throw new Error(SEED_FATAL_ERROR_MESSAGE);
  }

  const databaseUrl = (
    input?.databaseUrl ??
    process.env.DATABASE_URL ??
    ''
  ).trim();
  const directUrl = (
    input?.directUrl ??
    (input?.databaseUrl !== undefined ? '' : (process.env.DIRECT_URL ?? ''))
  ).trim();
  const allowRemoteDevSeed = (
    input?.allowRemoteDevSeed ??
    process.env.CAMPASS_ALLOW_REMOTE_DEV_SEED ??
    ''
  ).trim();

  const candidateUrls = [databaseUrl, directUrl].filter(
    (u) => u.length > 0
  );

  for (const url of candidateUrls) {
    if (
      !isSafeLocalOrPgliteSeedUrl(url) &&
      allowRemoteDevSeed !== 'I_UNDERSTAND_NON_PROD'
    ) {
      throw new Error(SEED_FATAL_ERROR_MESSAGE);
    }
  }
}

export async function seedDatabase(targetDb?: AppDatabase): Promise<{
  categoriesCount: number;
  landmarksCount: number;
  demoListingsCount: number;
}> {
  if (targetDb) {
    assertSafeSeedEnvironment({ databaseUrl: 'pglite://injected-target-db' });
  } else {
    assertSafeSeedEnvironment();
  }

  const database = targetDb ?? createDatabaseConnection();

  // 1. Seed Categories (idempotent upsert by slug)
  for (const cat of HANOI_CATEGORIES_SEED) {
    await database
      .insert(categories)
      .values({
        slug: cat.slug,
        name: cat.name,
        iconName: cat.iconName,
        isAcademic: cat.isAcademic,
        requiresAdult18Plus: cat.requiresAdult18Plus,
        sortOrder: cat.sortOrder,
      })
      .onConflictDoUpdate({
        target: categories.slug,
        set: {
          name: cat.name,
          iconName: cat.iconName,
          isAcademic: cat.isAcademic,
          requiresAdult18Plus: cat.requiresAdult18Plus,
          sortOrder: cat.sortOrder,
        },
      });
  }

  // 2. Seed 56 Hanoi Landmarks (Metro 2A, Metro 3, Universities, High Schools, Safe Spots)
  for (const lm of HANOI_LANDMARKS_SEED) {
    await database
      .insert(hanoiLandmarks)
      .values({
        slug: lm.slug,
        name: lm.name,
        shortName: lm.shortName,
        district: lm.district,
        landmarkType: lm.landmarkType,
        metroLine: lm.metroLine,
        isMinorSafeSpot: lm.isMinorSafeSpot,
        safeSpotHint: lm.safeSpotHint,
        lat: lm.lat,
        lng: lm.lng,
      })
      .onConflictDoUpdate({
        target: hanoiLandmarks.slug,
        set: {
          name: lm.name,
          shortName: lm.shortName,
          district: lm.district,
          landmarkType: lm.landmarkType,
          metroLine: lm.metroLine,
          isMinorSafeSpot: lm.isMinorSafeSpot,
          safeSpotHint: lm.safeSpotHint,
          lat: lm.lat,
          lng: lm.lng,
        },
      });
  }

  const allLandmarks = await database.select().from(hanoiLandmarks);
  const landmarkBySlug = new Map(allLandmarks.map((item) => [item.slug, item]));

  // 2b. Đồng bộ 56 điểm hẹn an toàn Hà Nội sang bảng đa thành phố `city_safe_spots` (Chặng 14)
  try {
    await database.execute(sql`
      INSERT INTO public.city_safe_spots (
        slug, city_slug, district_code, name, short_name, spot_type, transit_line, lat, lng, safe_spot_hint, is_minor_safe_spot, is_active
      )
      SELECT
        hl.slug,
        'ha-noi',
        'HN_' || hl.district::text,
        hl.name,
        hl.short_name,
        hl.landmark_type::text,
        COALESCE(hl.metro_line::text, 'NONE'),
        hl.lat,
        hl.lng,
        hl.safe_spot_hint,
        hl.is_minor_safe_spot,
        true
      FROM public.hanoi_landmarks hl
      WHERE EXISTS (
        SELECT 1 FROM public.city_districts cd WHERE cd.code = ('HN_' || hl.district::text)
      )
      ON CONFLICT (slug) DO UPDATE SET
        name = EXCLUDED.name,
        short_name = EXCLUDED.short_name,
        spot_type = EXCLUDED.spot_type,
        transit_line = EXCLUDED.transit_line,
        lat = EXCLUDED.lat,
        lng = EXCLUDED.lng,
        safe_spot_hint = EXCLUDED.safe_spot_hint,
        is_minor_safe_spot = EXCLUDED.is_minor_safe_spot
    `);
  } catch {
    // Bỏ qua nếu môi trường test cục bộ chưa chạy tới migration 0020
  }

  const allCategories = await database.select().from(categories);
  const categoryBySlug = new Map(allCategories.map((item) => [item.slug, item]));

  const effectiveDbUrl = targetDb
    ? 'pglite://injected-target-db'
    : (process.env.DATABASE_URL ?? '');
  const isLocalSeedTarget = isSafeLocalOrPgliteSeedUrl(effectiveDbUrl);

  // 3. Seed Demo Users (chỉ chạy trên local/staging; TUYỆT ĐỐI không seed tài khoản ADMIN mặc định lên DB non-local)
  for (const demoUser of Object.values(DEMO_USERS)) {
    if (demoUser.role === 'ADMIN' && !isLocalSeedTarget) {
      continue;
    }
    try {
      await database.execute(
        sql`INSERT INTO auth.users (id, email) VALUES (${demoUser.id}::uuid, ${demoUser.email}) ON CONFLICT (id) DO NOTHING`
      );
    } catch {
      // Trên Supabase Cloud thực tế, auth.users do GoTrue quản lý; nếu ID chưa có trong auth.users thì bỏ qua user demo
    }

    const landmark = landmarkBySlug.get(demoUser.landmarkSlug);
    const encryptedPhone = encryptSensitiveText(demoUser.rawPhone, {
      aad: buildUserPhoneAad(demoUser.id),
    });

    try {
      await database
        .insert(users)
        .values({
          id: demoUser.id,
          username: demoUser.username,
          email: demoUser.email,
          eduEmail: demoUser.eduEmail,
          fullName: demoUser.fullName,
          dateOfBirth: demoUser.dateOfBirth,
          phoneEncrypted: encryptedPhone,
          role: demoUser.role,
          persona: demoUser.persona,
          isEduVerified: demoUser.isEduVerified,
          hanoiDistrict: demoUser.hanoiDistrict,
          primaryLandmarkId: landmark?.id ?? null,
          trustScore: demoUser.isEduVerified ? 125 : 100,
          completedPassesCount: demoUser.isEduVerified ? 6 : 1,
          termsAcceptedAt: new Date(),
        })
        .onConflictDoNothing();
    } catch {
      // Bỏ qua nếu đang chạy trên Supabase Prod không có auth.users demo
    }
  }

  // 4. Seed Sample Authentic Hanoi Listings (nếu user demo đã tồn tại)
  const existingSeller = await database
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, DEMO_USERS.minhHust.id))
    .limit(1);

  let demoListingsCount = 0;
  if (existingSeller.length > 0) {
    const sampleListings = [
      {
        slug: 'giai-tich-1-mi1111-dai-hoc-bach-khoa-ha-noi',
        sellerId: DEMO_USERS.minhHust.id,
        categorySlug: 'giao-trinh-dai-hoc',
        title: 'Combo giáo trình Giải tích 1 và Đại số (MI1111 – MI1141) Bách Khoa mới 95%',
        description:
          'Sách chính hãng NXB Bách Khoa không viết bẩn, tặng kèm bộ đề giữa kỳ & cuối kỳ MI1111 của Viện Toán ứng dụng.',
        priceVnd: 45000,
        originalPriceVnd: 115000,
        isGiveaway: false,
        condition: 'LIKE_NEW' as const,
        academicMeta: {
          courseCode: 'MI1111',
          universityCode: 'HUST',
          academicTerm: 'KY_1' as const,
          universityShortName: 'Bách Khoa HUST',
          examTag: 'TSA' as const,
        },
        universityCode: 'HUST' as const,
        courseCode: 'MI1111',
        academicTerm: 'KY_1' as const,
        hanoiDistrict: 'HAI_BA_TRUNG' as const,
        landmarkSlug: 'dh-bach-khoa-hust',
        metroSlug: 'metro-2a-cat-linh',
        meetupNote: 'Hẹn tại cổng Parabol Giải Phóng hoặc Sảnh Thư viện Tạ Quang Bửu sau ca học chiều.',
      },
      {
        slug: 'tang-0d-tai-lieu-lap-trinh-c-va-cau-truc-du-lieu-it3011-hust',
        sellerId: DEMO_USERS.minhHust.id,
        categorySlug: 'giao-trinh-dai-hoc',
        title: 'Giáo trình Cấu trúc dữ liệu và Giải thuật IT3011 cho K70 Bách Khoa',
        description:
          'Mình đã qua môn điểm A nên tặng lại miễn phí cho các bạn khóa dưới Bách Khoa / Xây Dựng / KTQD.',
        priceVnd: 0,
        originalPriceVnd: 85000,
        isGiveaway: true,
        condition: 'GOOD' as const,
        academicMeta: {
          courseCode: 'IT3011',
          universityCode: 'HUST',
          academicTerm: 'KY_2' as const,
          universityShortName: 'Bách Khoa HUST',
        },
        universityCode: 'HUST' as const,
        courseCode: 'IT3011',
        academicTerm: 'KY_2' as const,
        hanoiDistrict: 'HAI_BA_TRUNG' as const,
        landmarkSlug: 'dh-bach-khoa-hust',
        metroSlug: null,
        meetupNote: 'Sảnh thư viện Tạ Quang Bửu khung 11:45 - 13:00.',
      },
      {
        slug: 'den-hoc-chong-can-va-ban-gap-sinh-vien-fpt-hoa-lac',
        sellerId: DEMO_USERS.linhFpt.id,
        categorySlug: 'dien-gia-dung-sinh-vien',
        title: 'Đèn bàn học chống cận Rạng Đông kèm giá đỡ sách tại ĐH FPT Hòa Lạc',
        description:
          'Mình chuẩn bị đi OJT nội thành nên pass nhanh đèn học ánh sáng vàng ấm bảo vệ mắt, hoạt động hoàn hảo.',
        priceVnd: 90000,
        originalPriceVnd: 220000,
        isGiveaway: false,
        condition: 'LIKE_NEW' as const,
        academicMeta: {
          universityShortName: 'ĐH FPT Hòa Lạc',
        },
        hanoiDistrict: 'THACH_THAT' as const,
        landmarkSlug: 'dh-fpt-hoa-lac',
        metroSlug: null,
        meetupNote: 'Hẹn trực tiếp tại Sảnh tòa Alpha ĐH FPT Hòa Lạc hoặc Dom A.',
      },
      {
        slug: 'may-tinh-casio-fx-580vn-x-on-thi-thptqg-hsa-cau-giay',
        sellerId: DEMO_USERS.namMinor17.id,
        categorySlug: 'dung-cu-hoc-tap-casio',
        title: 'Máy tính Casio FX-580VN X chính hãng Bitex ôn thi THPTQG & HSA',
        description:
          'Máy còn nguyên tem chống giả Bitex, phím bấm nảy, màn hình rõ nét. Hẹn test máy trực tiếp.',
        priceVnd: 350000,
        originalPriceVnd: 680000,
        isGiveaway: false,
        condition: 'GOOD' as const,
        academicMeta: {
          universityShortName: 'THPT Amsterdam / ĐHQGHN',
          examTag: 'HSA' as const,
        },
        hanoiDistrict: 'CAU_GIAY' as const,
        landmarkSlug: 'metro-3-dhqghn',
        metroSlug: 'metro-3-dhqghn',
        meetupNote: 'Hẹn tại Sảnh Ga Metro ĐHQGHN hoặc Nhà sách Tiến Thọ Xuân Thủy (08:00 - 17:30).',
      },
      {
        slug: 'sach-cambridge-ielts-academic-va-giao-trinh-kinh-te-vi-mo-neu',
        sellerId: DEMO_USERS.linhUlis.id,
        categorySlug: 'on-thi-thpt-ielts-hsa-tsa',
        title: 'Trọn bộ sách luyện thi IELTS Academic và giáo trình Kinh tế vi mô ĐHQGHN',
        description:
          'Sách bìa cứng giữ gìn cẩn thận, phù hợp cho sinh viên năm nhất khối Kinh tế - Ngoại thương.',
        priceVnd: 120000,
        originalPriceVnd: 320000,
        isGiveaway: false,
        condition: 'LIKE_NEW' as const,
        academicMeta: {
          courseCode: 'INE1050',
          universityCode: 'VNU',
          academicTerm: 'KY_1' as const,
          universityShortName: 'ĐHQGHN Xuân Thủy',
          examTag: 'IELTS' as const,
        },
        universityCode: 'VNU' as const,
        courseCode: 'INE1050',
        academicTerm: 'KY_1' as const,
        hanoiDistrict: 'CAU_GIAY' as const,
        landmarkSlug: 'dhqghn-xuan-thuy-vnu',
        metroSlug: 'metro-3-dhqghn',
        meetupNote: 'Cổng chính 144 Xuân Thủy dưới Ga Metro ĐHQGHN.',
      },
      {
        slug: 'quat-cay-senko-3-toc-do-em-mat-ktx-neu',
        sellerId: DEMO_USERS.minhHust.id,
        categorySlug: 'dien-gia-dung-sinh-vien',
        title: 'Quạt cây lửng Senko 3 tốc độ chạy êm, cánh sạch (pass chuyển phòng KTX)',
        description:
          'Quạt dùng hơn 1 năm, gió khỏe, không kêu rít. Test điện thoải mái ngay sảnh tòa A1 KTQD hoặc ngõ Tự Do.',
        priceVnd: 120000,
        originalPriceVnd: 320000,
        isGiveaway: false,
        condition: 'LIKE_NEW' as const,
        academicMeta: {},
        hanoiDistrict: 'HAI_BA_TRUNG' as const,
        landmarkSlug: 'dh-kinh-te-quoc-dan-neu',
        metroSlug: null,
        meetupNote: 'Rảnh buổi tối 18h-21h tại Cổng Trần Đại Nghĩa NEU.',
      },
      {
        slug: 'ban-hoc-gap-gon-chan-thep-60x40-xay-dung',
        sellerId: DEMO_USERS.minhHust.id,
        categorySlug: 'noi-that-phong-tro',
        title: 'Bàn học gấp gọn mặt gỗ vân sồi 60x40cm có khe để iPad & cốc nước',
        description:
          'Bàn còn rất chắc chắn, gấp gọn bỏ gầm giường tiện cho phòng trọ nhỏ. Không bong mép.',
        priceVnd: 75000,
        originalPriceVnd: 165000,
        isGiveaway: false,
        condition: 'LIKE_NEW' as const,
        academicMeta: {},
        hanoiDistrict: 'HAI_BA_TRUNG' as const,
        landmarkSlug: 'dh-xay-dung-huce',
        metroSlug: null,
        meetupNote: 'Cổng chính 55 Giải Phóng sau 16h30 các ngày trong tuần.',
      },
      {
        slug: 'tang-0d-man-chup-tu-bung-va-moc-ao-ktx-fpt',
        sellerId: DEMO_USERS.linhFpt.id,
        categorySlug: 'thoi-trang-dong-phuc',
        title: 'Màn chụp tự bung giường đơn KTX kèm 15 móc phơi quần áo cho K20 Hòa Lạc',
        description:
          'Đồ đã giặt sạch phơi thơm tho, mình chuyển ra trọ ngoài không dùng nữa nên tặng miễn phí cho các bạn năm nhất ở Dom.',
        priceVnd: 0,
        originalPriceVnd: 140000,
        isGiveaway: true,
        condition: 'GOOD' as const,
        academicMeta: {},
        hanoiDistrict: 'THACH_THAT' as const,
        landmarkSlug: 'dh-fpt-hoa-lac',
        metroSlug: null,
        meetupNote: 'Qua cổng Dom B buổi chiều mình gửi luôn.',
      },
      {
        slug: 'ban-phim-co-akko-blue-switch-va-chuot-logitech-g102',
        sellerId: DEMO_USERS.linhUlis.id,
        categorySlug: 'phu-kien-cong-nghe',
        title: 'Combo bàn phím cơ nhỏ gọn 68 phím và chuột Logitech G102 Gen 2',
        description:
          'Mình nâng cấp lên bàn phím không dây nên pass rẻ lại cho bạn học code/thiết kế. Đủ cáp Type-C, nút không double click.',
        priceVnd: 280000,
        originalPriceVnd: 790000,
        isGiveaway: false,
        condition: 'LIKE_NEW' as const,
        academicMeta: {},
        hanoiDistrict: 'CAU_GIAY' as const,
        landmarkSlug: 'dh-su-pham-hnue',
        metroSlug: 'metro-3-dhqghn',
        meetupNote: 'Mang laptop theo test thoải mái ở Cổng 136 Xuân Thủy.',
      },
      {
        slug: 'giao-trinh-luat-dan-su-hlu-moi-99',
        sellerId: DEMO_USERS.minhHust.id,
        categorySlug: 'giao-trinh-dai-hoc',
        title: 'Bộ giáo trình Luật Dân sự tập 1 và 2 (ĐH Luật Hà Nội) mới 99% có bọc nilon',
        description:
          'Tái bản mới nhất theo Bộ luật Dân sự 2015, giữ phẳng phiu như vừa mua ở nhà sách trường.',
        priceVnd: 55000,
        originalPriceVnd: 145000,
        isGiveaway: false,
        condition: 'LIKE_NEW' as const,
        academicMeta: {
          courseCode: 'LAW201',
          universityCode: 'HLU',
          academicTerm: 'KY_2' as const,
          universityShortName: 'ĐH Luật HLU',
        },
        universityCode: 'HLU' as const,
        courseCode: 'LAW201',
        academicTerm: 'KY_2' as const,
        hanoiDistrict: 'DONG_DA' as const,
        landmarkSlug: 'dh-luat-ha-noi-hlu',
        metroSlug: null,
        meetupNote: 'Sảnh nhà A cổng 87 Nguyễn Chí Thanh hoặc Chùa Láng.',
      },
      {
        slug: 'tang-0d-ke-gia-sach-go-3-tang-chua-lang',
        sellerId: DEMO_USERS.linhFpt.id,
        categorySlug: 'noi-that-phong-tro',
        title: 'Kệ giá sách gỗ 3 tầng để bàn gọn gàng khu Chùa Láng – Ngoại Thương',
        description:
          'Kệ còn dùng ổn, có vết trầy nhẹ mặt sau nhưng đựng được 20-25 quyển giáo trình. Tặng bạn nào qua lấy sớm trong tuần.',
        priceVnd: 0,
        originalPriceVnd: 130000,
        isGiveaway: true,
        condition: 'FAIR' as const,
        academicMeta: {},
        hanoiDistrict: 'DONG_DA' as const,
        landmarkSlug: 'dh-ngoai-thuong-ftu',
        metroSlug: null,
        meetupNote: 'Cổng chính 91 Chùa Láng sau 17h.',
      },
      {
        slug: 'bo-dung-cu-ve-ky-thuat-kien-truc-hau-ptit',
        sellerId: DEMO_USERS.minhHust.id,
        categorySlug: 'dung-cu-hoc-tap-casio',
        title: 'Bộ ống đựng bản vẽ A1, thước chữ T và bảng vẽ kỹ thuật ĐH Kiến Trúc / PTIT',
        description:
          'Trọn bộ đồ họa kỳ 1 cho các bạn Kiến trúc hoặc Kỹ thuật. Mua mới gần 300k, pass nhanh 85k lấy vía qua môn.',
        priceVnd: 85000,
        originalPriceVnd: 290000,
        isGiveaway: false,
        condition: 'GOOD' as const,
        academicMeta: {
          universityShortName: 'Kiến Trúc HAU',
        },
        hanoiDistrict: 'HA_DONG' as const,
        landmarkSlug: 'dh-kien-truc-hau',
        metroSlug: null,
        meetupNote: 'Hẹn ở Ga Metro Văn Quán hoặc cổng chính ĐH Kiến Trúc.',
      },
      {
        slug: 'xe-dap-mini-sinh-vien-thong-nhat-gia-lam',
        sellerId: DEMO_USERS.linhFpt.id,
        categorySlug: 'xe-dap-di-hoc',
        title: 'Xe đạp mini Thống Nhất giỏ rộng đi học quanh Trâu Quỳ – VNUA cực êm',
        description:
          'Phanh mới thay, lốp còn gai, có sẵn khóa dây và chuông. Rất hợp đạp đi học quanh Học viện Nông nghiệp / Ocean Park.',
        priceVnd: 650000,
        originalPriceVnd: 1850000,
        isGiveaway: false,
        condition: 'GOOD' as const,
        academicMeta: {},
        hanoiDistrict: 'GIA_LAM' as const,
        landmarkSlug: 'hv-nong-nghiep-vnua-vinuni',
        metroSlug: null,
        meetupNote: 'Đi thử xe trực tiếp tại Quảng trường Sinh viên VNUA.',
      },
    ];

    for (const item of sampleListings) {
      const cat = categoryBySlug.get(item.categorySlug);
      const lm = landmarkBySlug.get(item.landmarkSlug);
      const metro = item.metroSlug ? landmarkBySlug.get(item.metroSlug) : undefined;
      if (!cat || !lm) continue;

      const hasAcademic =
        Boolean(item.academicMeta.courseCode) ||
        Boolean(item.academicMeta.universityShortName) ||
        Boolean(item.academicMeta.examTag);

      const searchText = buildNormalizedListingSearchText({
        title: item.title,
        courseCode: item.academicMeta.courseCode,
        schoolName: item.academicMeta.universityShortName,
        landmarkName: lm.name,
        landmarkShortName: lm.shortName,
        districtLabel: HANOI_DISTRICT_LABELS[item.hanoiDistrict],
        categoryName: cat.name,
        examTag: item.academicMeta.examTag,
        description: item.description,
      });

      const seedImg = SEED_IMAGE_BY_LISTING_SLUG[item.slug];
      const itemImages: ListingImageItem[] = seedImg ? [seedImg] : [];

      await database
        .insert(listings)
        .values({
          slug: item.slug,
          sellerId: item.sellerId,
          categoryId: cat.id,
          title: item.title,
          searchText,
          description: item.description,
          priceVnd: item.priceVnd,
          originalPriceVnd: item.originalPriceVnd,
          isGiveaway: item.isGiveaway,
          isNegotiable: !item.isGiveaway,
          condition: item.condition,
          academicMeta: hasAcademic ? item.academicMeta : null,
          universityCode: 'universityCode' in item ? item.universityCode : null,
          courseCode: 'courseCode' in item ? item.courseCode : null,
          academicTerm: 'academicTerm' in item ? item.academicTerm : null,
          hanoiDistrict: item.hanoiDistrict,
          landmarkId: lm.id,
          preferredMetroStationId: metro?.id ?? null,
          meetupNote: item.meetupNote,
          images: itemImages,
          status: 'ACTIVE',
        })
        .onConflictDoUpdate({
          target: listings.slug,
          set: {
            sellerId: item.sellerId,
            categoryId: cat.id,
            title: item.title,
            searchText,
            academicMeta: hasAcademic ? item.academicMeta : null,
            universityCode: 'universityCode' in item ? item.universityCode : null,
            courseCode: 'courseCode' in item ? item.courseCode : null,
            academicTerm: 'academicTerm' in item ? item.academicTerm : null,
            images: itemImages,
          },
        });

      demoListingsCount += 1;
    }

    // 5. Seed mẫu 1 Combo Chuyển Trọ 5 món (Phase 7)
    try {
      const fptLm = landmarkBySlug.get('dh-fpt-hoa-lac');
      const furnitureCat = categoryBySlug.get('noi-that-phong-tro');
      const applianceCat = categoryBySlug.get('dien-gia-dung-sinh-vien');

      if (fptLm && furnitureCat && applianceCat) {
        const deadline = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
        const bundleSlug = 'combo-chuyen-tro-fpt-hoa-lac-5-mon';
        const insertedBundle = await database
          .insert(listingBundles)
          .values({
            sellerId: DEMO_USERS.linhFpt.id,
            title: 'Combo trả phòng trọ khu Tân Xá – ĐH FPT Hòa Lạc (5 món đủ dùng)',
            slug: bundleSlug,
            description:
              'Cuối tuần mình chuyển vào nội thành thực tập OJT nên pass nhanh trọn bộ 5 món đồ phòng trọ giữ rất sạch tại Tân Xá – Hòa Lạc.',
            hanoiDistrict: 'THACH_THAT',
            landmarkId: fptLm.id,
            moveOutDeadline: deadline,
            bundleDiscountNote:
              'Ưu đãi sinh viên khóa dưới: lấy từ 3 món trở lên giảm ngay 50.000đ và tặng thêm ổ cắm điện 4 lỗ.',
            status: 'ACTIVE',
          })
          .onConflictDoUpdate({
            target: listingBundles.slug,
            set: {
              title: 'Combo trả phòng trọ khu Tân Xá – ĐH FPT Hòa Lạc (5 món đủ dùng)',
              moveOutDeadline: deadline,
              status: 'ACTIVE',
            },
          })
          .returning({ id: listingBundles.id });

        let bundleId = insertedBundle[0]?.id;
        if (!bundleId) {
          const existingBundle = await database
            .select({ id: listingBundles.id })
            .from(listingBundles)
            .where(eq(listingBundles.slug, bundleSlug))
            .limit(1);
          bundleId = existingBundle[0]?.id;
        }

        if (bundleId) {
          const bundleItems = [
            {
              slug: 'combo-hl-1-quat-lung-senko-3-toc-do',
              title: 'Quạt lửng Senko 3 tốc độ êm mát',
              priceVnd: 130000,
              catId: applianceCat.id,
            },
            {
              slug: 'combo-hl-2-ban-hoc-go-thong-gap-gon',
              title: 'Bàn học gỗ thông tự nhiên 80x50cm',
              priceVnd: 150000,
              catId: furnitureCat.id,
            },
            {
              slug: 'combo-hl-3-ke-sach-4-tang-lap-ghep',
              title: 'Kệ giá sách gỗ 4 tầng chắc chắn',
              priceVnd: 95000,
              catId: furnitureCat.id,
            },
            {
              slug: 'combo-hl-4-am-sieu-toc-sunhouse-1-8l',
              title: 'Ấm đun siêu tốc Inox Sunhouse 1.8L',
              priceVnd: 70000,
              catId: applianceCat.id,
            },
            {
              slug: 'combo-hl-5-gia-phoi-quan-ao-inox-don',
              title: 'Giá treo & phơi quần áo Inox có bánh xe',
              priceVnd: 110000,
              catId: furnitureCat.id,
            },
          ];

            for (const bi of bundleItems) {
              const biCat = allCategories.find((c) => c.id === bi.catId);
              const biSearchText = buildNormalizedListingSearchText({
                title: bi.title,
                schoolName: 'ĐH FPT Hòa Lạc',
                landmarkName: fptLm.name,
                landmarkShortName: fptLm.shortName,
                districtLabel: HANOI_DISTRICT_LABELS.THACH_THAT,
                categoryName: biCat?.name,
                description: `${bi.title} thuộc Combo chuyển trọ Tân Xá – ĐH FPT Hòa Lạc, dùng kỹ còn rất mới.`,
              });
              const biImg = SEED_IMAGE_BY_LISTING_SLUG[bi.slug];
              const biImages: ListingImageItem[] = biImg ? [biImg] : [];

              await database
                .insert(listings)
                .values({
                  sellerId: DEMO_USERS.linhFpt.id,
                  categoryId: bi.catId,
                  bundleId,
                  title: bi.title,
                  searchText: biSearchText,
                  slug: bi.slug,
                  description: `${bi.title} thuộc Combo chuyển trọ Tân Xá – ĐH FPT Hòa Lạc, dùng kỹ còn rất mới.`,
                  priceVnd: bi.priceVnd,
                  isGiveaway: false,
                  isNegotiable: true,
                  condition: 'GOOD',
                  hanoiDistrict: 'THACH_THAT',
                  landmarkId: fptLm.id,
                  meetupNote: 'Xem đồ trực tiếp tại cổng ĐH FPT Hòa Lạc hoặc ngã ba Tân Xá.',
                  images: biImages,
                  status: 'ACTIVE',
                })
                .onConflictDoUpdate({
                  target: listings.slug,
                  set: {
                    categoryId: bi.catId,
                    title: bi.title,
                    bundleId,
                    searchText: biSearchText,
                    images: biImages,
                  },
                });
              demoListingsCount += 1;
            }
          }
        }

        // Seed thêm 2 Combo thực tế cho Cụm Bách – Kinh – Xây & Cụm Cầu Giấy – Xuân Thủy
        const hustLm = landmarkBySlug.get('dh-bach-khoa-hust');
        const vnuLm = landmarkBySlug.get('dhqghn-xuan-thuy-vnu');
        const bookCat = categoryBySlug.get('giao-trinh-dai-hoc');
        const studyToolsCat = categoryBySlug.get('dung-cu-hoc-tap-casio');
        const techCat = categoryBySlug.get('phu-kien-cong-nghe');

        const extraBundles = [
          hustLm && furnitureCat && applianceCat && bookCat
            ? {
                sellerId: DEMO_USERS.minhHust.id,
                slug: 'combo-don-phong-ktx-b7-bach-khoa-5-mon',
                title: 'Dọn phòng KTX B7 Bách Khoa trước khi về quê — pass nhanh 5 món đủ dùng',
                description:
                  'Mình tốt nghiệp về quê cuối tuần này nên thanh lý gọn 5 món đồ phòng trọ giữ siêu sạch ngay khu Bách – Kinh – Xây. Qua xem test điện thoải mái.',
                hanoiDistrict: 'HAI_BA_TRUNG' as const,
                landmarkId: hustLm.id,
                daysAhead: 3,
                discountNote:
                  'Ưu đãi khóa dưới: Lấy từ 2 món trở lên giảm ngay 30.000đ, hỗ trợ mang ra cổng Parabol!',
                searchHint: 'Bách Khoa HUST Hai Bà Trưng KTX B7 chuyển trọ',
                meetupNote: 'Cổng Parabol BKHN hoặc sảnh Thư viện Tạ Quang Bửu.',
                items: [
                  {
                    slug: 'combo-bkx-1-quat-cay-lung-senko-b7',
                    title: 'Quạt cây lửng Senko 3 tốc độ chạy êm',
                    priceVnd: 120000,
                    isGiveaway: false,
                    status: 'ACTIVE' as const,
                    catId: applianceCat.id,
                  },
                  {
                    slug: 'combo-bkx-2-ban-hoc-gap-gon-go-soi-b7',
                    title: 'Bàn học gấp gọn mặt gỗ vân sồi 60x40cm',
                    priceVnd: 75000,
                    isGiveaway: false,
                    status: 'ACTIVE' as const,
                    catId: furnitureCat.id,
                  },
                  {
                    slug: 'combo-bkx-3-den-ban-hoc-chong-can-b7',
                    title: 'Đèn bàn học chống cận Rạng Đông bóng LED',
                    priceVnd: 65000,
                    isGiveaway: false,
                    status: 'ACTIVE' as const,
                    catId: applianceCat.id,
                  },
                  {
                    slug: 'combo-bkx-4-tang-0d-de-cuong-vat-ly-dai-cuong',
                    title: 'Trọn bộ đề cương Vật lý đại cương PH1110',
                    priceVnd: 0,
                    isGiveaway: true,
                    status: 'ACTIVE' as const,
                    catId: bookCat.id,
                    universityCode: 'HUST' as const,
                    courseCode: 'PH1110',
                    academicTerm: 'ON_THI' as const,
                  },
                  {
                    slug: 'combo-bkx-5-noi-com-dien-mini-1-2l-ktx-b7',
                    title: 'Nồi cơm điện mini 1.2L chống dính còn tốt',
                    priceVnd: 110000,
                    isGiveaway: false,
                    status: 'PASSED' as const,
                    catId: applianceCat.id,
                  },
                ],
              }
            : null,
          vnuLm && furnitureCat && studyToolsCat && techCat
            ? {
                sellerId: DEMO_USERS.linhUlis.id,
                slug: 'combo-don-tro-ngo-175-xuan-thuy-cau-giay-4-mon',
                title: 'Combo dọn trọ ngõ 175 Xuân Thủy – ĐHQGHN Cầu Giấy (4 món sinh viên)',
                description:
                  'Mình chuyển trọ sang gần công ty nên pass gọn 4 món đồ học tập & phòng trọ siêu mới ngay cạnh Ga Metro ĐHQGHN.',
                hanoiDistrict: 'CAU_GIAY' as const,
                landmarkId: vnuLm.id,
                daysAhead: 4,
                discountNote:
                  'Ôm trọn combo 280.000đ (tiết kiệm 55.000đ) + tặng khay tài liệu 3 ngăn & 10 móc áo!',
                searchHint: 'Xuân Thủy Cầu Giấy ĐHQGHN chuyển trọ',
                meetupNote: 'Cổng 144 Xuân Thủy dưới chân Ga Metro ĐHQGHN.',
                items: [
                  {
                    slug: 'combo-cg-1-ghe-xoay-luoi-hoc-bai-cau-giay',
                    title: 'Ghế xoay lưới tựa lưng chống mỏi',
                    priceVnd: 190000,
                    isGiveaway: false,
                    status: 'ACTIVE' as const,
                    catId: furnitureCat.id,
                  },
                  {
                    slug: 'combo-cg-2-gia-do-laptop-nhom-nguyen-khoi',
                    title: 'Giá đỡ laptop nhôm tản nhiệt 6 nấc gập gọn',
                    priceVnd: 65000,
                    isGiveaway: false,
                    status: 'ACTIVE' as const,
                    catId: techCat.id,
                  },
                  {
                    slug: 'combo-cg-3-ke-sach-de-ban-go-thong-xuan-thuy',
                    title: 'Kệ sách để bàn gỗ thông lắp ghép sạch đẹp',
                    priceVnd: 80000,
                    isGiveaway: false,
                    status: 'ACTIVE' as const,
                    catId: furnitureCat.id,
                  },
                  {
                    slug: 'combo-cg-4-tang-0d-khay-dung-tai-lieu-3-ngan',
                    title: 'Khay đựng tài liệu để bàn 3 ngăn',
                    priceVnd: 0,
                    isGiveaway: true,
                    status: 'ACTIVE' as const,
                    catId: studyToolsCat.id,
                  },
                ],
              }
            : null,
        ].filter((b): b is NonNullable<typeof b> => b !== null);

        for (const eb of extraBundles) {
          const ebDeadline = new Date(Date.now() + eb.daysAhead * 24 * 60 * 60 * 1000);
          const insertedEb = await database
            .insert(listingBundles)
            .values({
              sellerId: eb.sellerId,
              title: eb.title,
              slug: eb.slug,
              description: eb.description,
              hanoiDistrict: eb.hanoiDistrict,
              landmarkId: eb.landmarkId,
              moveOutDeadline: ebDeadline,
              bundleDiscountNote: eb.discountNote,
              status: 'ACTIVE',
            })
            .onConflictDoUpdate({
              target: listingBundles.slug,
              set: {
                sellerId: eb.sellerId,
                title: eb.title,
                moveOutDeadline: ebDeadline,
                bundleDiscountNote: eb.discountNote,
                status: 'ACTIVE',
              },
            })
            .returning({ id: listingBundles.id });

          let ebId = insertedEb[0]?.id;
          if (!ebId) {
            const foundEb = await database
              .select({ id: listingBundles.id })
              .from(listingBundles)
              .where(eq(listingBundles.slug, eb.slug))
              .limit(1);
            ebId = foundEb[0]?.id;
          }

          if (ebId) {
            const ebLm = allLandmarks.find((l) => l.id === eb.landmarkId);
            for (const bi of eb.items) {
              const biCat = allCategories.find((c) => c.id === bi.catId);
              const biSearchText = buildNormalizedListingSearchText({
                title: bi.title,
                schoolName: eb.searchHint,
                landmarkName: ebLm?.name,
                landmarkShortName: ebLm?.shortName,
                districtLabel: HANOI_DISTRICT_LABELS[eb.hanoiDistrict],
                categoryName: biCat?.name,
                description: `${bi.title} — thuộc "${eb.title}", dùng kỹ còn rất tốt.`,
              });
              const biImg = SEED_IMAGE_BY_LISTING_SLUG[bi.slug];
              const biImages: ListingImageItem[] = biImg ? [biImg] : [];

              const biUniCode =
                'universityCode' in bi ? bi.universityCode : null;
              const biCourseCode = 'courseCode' in bi ? bi.courseCode : null;
              const biAcademicTerm =
                'academicTerm' in bi ? bi.academicTerm : null;

              await database
                .insert(listings)
                .values({
                  sellerId: eb.sellerId,
                  categoryId: bi.catId,
                  bundleId: ebId,
                  title: bi.title,
                  searchText: biSearchText,
                  slug: bi.slug,
                  description: `${bi.title} — thuộc "${eb.title}", dùng kỹ còn rất tốt.`,
                  priceVnd: bi.priceVnd,
                  isGiveaway: bi.isGiveaway,
                  isNegotiable: !bi.isGiveaway,
                  condition: 'GOOD',
                  universityCode: biUniCode,
                  courseCode: biCourseCode,
                  academicTerm: biAcademicTerm,
                  hanoiDistrict: eb.hanoiDistrict,
                  landmarkId: eb.landmarkId,
                  meetupNote: eb.meetupNote,
                  images: biImages,
                  status: bi.status,
                })
                .onConflictDoUpdate({
                  target: listings.slug,
                  set: {
                    sellerId: eb.sellerId,
                    categoryId: bi.catId,
                    title: bi.title,
                    bundleId: ebId,
                    searchText: biSearchText,
                    universityCode: biUniCode,
                    courseCode: biCourseCode,
                    academicTerm: biAcademicTerm,
                    images: biImages,
                  },
                });
              demoListingsCount += 1;
            }
          }
        }
    } catch {
      // Bỏ qua nếu đang chạy test riêng lẻ trước migration 0002
    }
  }

  return {
    categoriesCount: allCategories.length,
    landmarksCount: allLandmarks.length,
    demoListingsCount,
  };
}

// CLI entrypoint when running `pnpm db:seed`
const isDirectExecution =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] !== undefined &&
  process.argv[1].replace(/\\/g, '/').endsWith('src/db/seed.ts');

if (isDirectExecution) {
  dotenv.config({ path: path.resolve(process.cwd(), '.env.local'), quiet: true });
  dotenv.config({ path: path.resolve(process.cwd(), '.env'), quiet: true });

  (async () => {
    assertSafeSeedEnvironment();
    try {
      await runDatabaseMigrations();
      const summary = await seedDatabase();
      console.info('[CamPass DB Seed Completed]', summary);
    } finally {
      await closeDatabaseConnections();
    }
  })().catch((err: unknown) => {
    console.error('[CamPass DB Seed Failed]', err);
    process.exit(1);
  });
}
