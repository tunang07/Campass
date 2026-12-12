import path from 'node:path';
import dotenv from 'dotenv';
import { eq, sql } from 'drizzle-orm';
import { encryptSensitiveText } from '@/lib/crypto';
import {
  HANOI_CATEGORIES_SEED,
  HANOI_DISTRICT_LABELS,
  HANOI_LANDMARKS_SEED,
} from '@/lib/constants/hanoi';
import { buildListingSearchText } from '@/lib/utils';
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
} from './schema';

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
  adminHanoi: {
    id: '99999999-9999-4999-8999-999999999999',
    username: 'campass_admin',
    email: 'support@doantunanghy.dpdns.org',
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

export async function seedDatabase(targetDb?: AppDatabase): Promise<{
  categoriesCount: number;
  landmarksCount: number;
  demoListingsCount: number;
}> {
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

  const allCategories = await database.select().from(categories);
  const categoryBySlug = new Map(allCategories.map((item) => [item.slug, item]));

  // 3. Seed Demo Users (chỉ chạy nếu bảng auth.users cho phép hoặc trên môi trường local/staging)
  for (const demoUser of Object.values(DEMO_USERS)) {
    try {
      await database.execute(
        sql`INSERT INTO auth.users (id, email) VALUES (${demoUser.id}::uuid, ${demoUser.email}) ON CONFLICT (id) DO NOTHING`
      );
    } catch {
      // Trên Supabase Cloud thực tế, auth.users do GoTrue quản lý; nếu ID chưa có trong auth.users thì bỏ qua user demo
    }

    const landmark = landmarkBySlug.get(demoUser.landmarkSlug);
    const encryptedPhone = encryptSensitiveText(demoUser.rawPhone, {
      preferredVersion: 'v1',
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
        title: 'Combo Giáo trình Giải tích 1 & Đại số (MI1111 - MI1141) Bách Khoa mới 95%',
        description:
          'Sách chính hãng NXB Bách Khoa không viết bẩn, tặng kèm bộ đề giữa kỳ & cuối kỳ MI1111 của Viện Toán ứng dụng.',
        priceVnd: 45000,
        originalPriceVnd: 115000,
        isGiveaway: false,
        condition: 'LIKE_NEW' as const,
        academicMeta: {
          courseCode: 'MI1111',
          universityShortName: 'Bách Khoa HUST',
          examTag: 'TSA' as const,
        },
        hanoiDistrict: 'HAI_BA_TRUNG' as const,
        landmarkSlug: 'dh-bach-khoa-hust',
        metroSlug: 'metro-2a-cat-linh',
        meetupNote: 'Hẹn tại cổng Parabol Giải Phóng hoặc Sảnh Thư viện Tạ Quang Bửu sau ca học chiều.',
      },
      {
        slug: 'tang-0d-tai-lieu-lap-trinh-c-va-cau-truc-du-lieu-it3011-hust',
        sellerId: DEMO_USERS.minhHust.id,
        categorySlug: 'giao-trinh-dai-hoc',
        title: 'Tặng 0đ Giáo trình Cấu trúc Dữ liệu & Giải thuật IT3011 cho K70 Bách Khoa',
        description:
          'Mình đã qua môn điểm A nên tặng lại miễn phí cho các bạn khóa dưới Bách Khoa / Xây Dựng / KTQD.',
        priceVnd: 0,
        originalPriceVnd: 85000,
        isGiveaway: true,
        condition: 'GOOD' as const,
        academicMeta: {
          courseCode: 'IT3011',
          universityShortName: 'Bách Khoa HUST',
        },
        hanoiDistrict: 'HAI_BA_TRUNG' as const,
        landmarkSlug: 'dh-bach-khoa-hust',
        metroSlug: null,
        meetupNote: 'Sảnh thư viện Tạ Quang Bửu khung 11:45 - 13:00.',
      },
      {
        slug: 'den-hoc-chong-can-va-ban-gap-sinh-vien-fpt-hoa-lac',
        sellerId: DEMO_USERS.linhFpt.id,
        categorySlug: 'dien-gia-dung-sinh-vien',
        title: 'Đèn bàn học chống cận Rạng Đông + Giá đỡ sách tại ĐH FPT Hòa Lạc',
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
        sellerId: DEMO_USERS.adminHanoi.id,
        categorySlug: 'on-thi-thpt-ielts-hsa-tsa',
        title: 'Trọn bộ Sách Luyện thi IELTS Academic & Giáo trình Kinh tế Vi mô ĐHQGHN',
        description:
          'Sách bìa cứng giữ gìn cẩn thận, phù hợp cho sinh viên năm nhất khối Kinh tế - Ngoại thương.',
        priceVnd: 120000,
        originalPriceVnd: 320000,
        isGiveaway: false,
        condition: 'LIKE_NEW' as const,
        academicMeta: {
          courseCode: 'INE1050',
          universityShortName: 'ĐHQGHN Xuân Thủy',
          examTag: 'IELTS' as const,
        },
        hanoiDistrict: 'CAU_GIAY' as const,
        landmarkSlug: 'dhqghn-xuan-thuy-vnu',
        metroSlug: 'metro-3-dhqghn',
        meetupNote: 'Cổng chính 144 Xuân Thủy dưới Ga Metro ĐHQGHN.',
      },
    ];

    for (const item of sampleListings) {
      const cat = categoryBySlug.get(item.categorySlug);
      const lm = landmarkBySlug.get(item.landmarkSlug);
      const metro = item.metroSlug ? landmarkBySlug.get(item.metroSlug) : undefined;
      if (!cat || !lm) continue;

      const searchText = buildListingSearchText([
        item.title,
        item.description,
        item.academicMeta.courseCode,
        item.academicMeta.universityShortName,
        item.academicMeta.examTag,
        HANOI_DISTRICT_LABELS[item.hanoiDistrict],
        lm.name,
        lm.shortName,
      ]);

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
          academicMeta: item.academicMeta,
          hanoiDistrict: item.hanoiDistrict,
          landmarkId: lm.id,
          preferredMetroStationId: metro?.id ?? null,
          meetupNote: item.meetupNote,
          images: [],
          status: 'ACTIVE',
        })
        .onConflictDoNothing();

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
            title: 'Combo Trả Phòng Trọ Khu Tân Xá – ĐH FPT Hòa Lạc (5 Món Đủ Dùng)',
            slug: bundleSlug,
            description:
              'Cuối tuần mình chuyển vào nội thành thực tập OJT nên pass nhanh trọn bộ 5 món đồ phòng trọ giữ rất sạch tại Tân Xá – Hòa Lạc.',
            hanoiDistrict: 'THACH_THAT',
            landmarkId: fptLm.id,
            moveOutDeadline: deadline,
            bundleDiscountNote:
              'Ưu đãi sinh viên khóa dưới: Lấy từ 3 món trở lên giảm ngay 50.000đ và tặng thêm ổ cắm điện 4 lỗ!',
            status: 'ACTIVE',
          })
          .onConflictDoNothing()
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
            await database
              .insert(listings)
              .values({
                sellerId: DEMO_USERS.linhFpt.id,
                categoryId: bi.catId,
                bundleId,
                title: bi.title,
                searchText: buildListingSearchText([
                  bi.title,
                  'FPT Hòa Lạc Thạch Thất chuyển trọ',
                ]),
                slug: bi.slug,
                description: `${bi.title} thuộc Combo chuyển trọ Tân Xá – ĐH FPT Hòa Lạc, dùng kỹ còn rất mới.`,
                priceVnd: bi.priceVnd,
                isGiveaway: false,
                isNegotiable: true,
                condition: 'GOOD',
                hanoiDistrict: 'THACH_THAT',
                landmarkId: fptLm.id,
                meetupNote: 'Xem đồ trực tiếp tại cổng ĐH FPT Hòa Lạc hoặc ngã ba Tân Xá.',
                images: [],
                status: 'ACTIVE',
              })
              .onConflictDoNothing();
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
