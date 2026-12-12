/**
 * CamPass v4.1 — PostgreSQL Scale Benchmark (unaccent + pg_trgm + EXPLAIN ANALYZE)
 * Nạp N bản ghi tiếng Việt giả lập vào DB Staging (hoặc PGlite cục bộ), đo độ trễ p50 / p95 / p99
 * và in kế hoạch thực thi EXPLAIN ANALYZE thật.
 *
 * Usage:
 *   pnpm run verify:benchmark -- --count=2000
 *   DATABASE_URL="postgresql://..." pnpm run verify:benchmark -- --count=50000
 */
import crypto from 'node:crypto';
import dotenv from 'dotenv';
import { sql } from 'drizzle-orm';
import { closeDatabaseConnections, createDatabaseConnection, extractQueryRows } from '@/db';
import { runDatabaseMigrations } from '@/db/migrate-runner';
import { categories, hanoiLandmarks, listings } from '@/db/schema';
import { DEMO_USERS, seedDatabase } from '@/db/seed';
import { HANOI_DISTRICTS, HANOI_DISTRICT_LABELS } from '@/lib/constants/hanoi';
import { buildListingSearchText } from '@/lib/utils';
import { searchListings } from '@/services/search.service';

dotenv.config({ path: '.env.local' });
dotenv.config();

const SAMPLE_SUBJECTS = [
  'Giáo trình Giải tích 1 MI1111 Bách Khoa',
  'Giáo trình Đại số tuyến tính MAT1093 ĐHQGHN',
  'Máy tính Casio FX-580VN X ôn thi THPTQG',
  'Sách luyện thi IELTS Cambridge 15-19 Cầu Giấy',
  'Quạt cây Senko phòng trọ FPT Hòa Lạc',
  'Bàn học gấp gọn sinh viên ký túc xá Mễ Trì',
  'Giáo trình Kinh tế Vi mô NEU Kinh tế Quốc dân',
  'Bàn phím cơ Keychron K2 lập trình viên trẻ',
  'Đèn bàn chống cận Rạng Đông khu trọ Chùa Láng',
  'Giáo trình Cấu trúc dữ liệu và Giải thuật IT3011',
];

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)
  );
  return Number((sorted[idx] ?? 0).toFixed(2));
}

async function main(): Promise<void> {
  const countArg = process.argv.find((arg) => arg.startsWith('--count='));
  const targetCount = Math.max(100, Number(countArg?.split('=')[1] ?? 1000));

  console.log(`\n=== CamPass v4.1 PostgreSQL Search Benchmark (N=${targetCount}) ===`);
  await runDatabaseMigrations();
  const db = createDatabaseConnection();
  await seedDatabase(db);

  const [catRows, lmRows] = await Promise.all([
    db.select().from(categories),
    db.select().from(hanoiLandmarks),
  ]);

  const safeCategories = catRows.filter((c) => !c.requiresAdult18Plus);
  const existingCountRows = extractQueryRows<{ cnt: number }>(
    await db.execute(sql`SELECT count(*)::int AS cnt FROM public.listings`)
  );
  const currentCount = Number(existingCountRows[0]?.cnt ?? 0);
  const toInsert = Math.max(0, targetCount - currentCount);

  if (toInsert > 0) {
    console.log(`Seeding ${toInsert} synthetic Hanoi listings in batches of 250...`);
    const batchSize = 250;
    for (let offset = 0; offset < toInsert; offset += batchSize) {
      const size = Math.min(batchSize, toInsert - offset);
      const batch = Array.from({ length: size }, (_, i) => {
        const idx = offset + i;
        const subject = SAMPLE_SUBJECTS[idx % SAMPLE_SUBJECTS.length]!;
        const cat = safeCategories[idx % safeCategories.length]!;
        const lm = lmRows[idx % lmRows.length]!;
        const district = HANOI_DISTRICTS[idx % HANOI_DISTRICTS.length]!;
        const title = `${subject} #${idx}`;
        const slug = `bench-${idx}-${crypto.randomBytes(3).toString('hex')}`;
        const searchText = buildListingSearchText([
          title,
          HANOI_DISTRICT_LABELS[district],
          lm.name,
          lm.shortName,
        ]);

        return {
          sellerId: DEMO_USERS.minhHust.id,
          categoryId: cat.id,
          title,
          searchText,
          slug,
          description: `Bản ghi kiểm tải hiệu năng tại ${lm.name}.`,
          priceVnd: ((idx % 15) + 1) * 20000,
          isGiveaway: idx % 10 === 0,
          isNegotiable: true,
          condition: 'GOOD' as const,
          hanoiDistrict: district,
          landmarkId: lm.id,
          images: [],
          status: 'ACTIVE' as const,
        };
      });

      await db.insert(listings).values(batch);
    }
  }

  await db.execute(sql`ANALYZE public.listings`);

  const queries = [
    'giai tich bach khoa',
    'casio 580 thptqg',
    'fpt hoa lac quat',
    'it3011 cau truc du lieu',
    'kinh te vi mo neu',
  ];

  // Warmup
  await searchListings({ query: queries[0] }, db);

  const latencies: number[] = [];
  const iterations = 40;
  for (let i = 0; i < iterations; i += 1) {
    const q = queries[i % queries.length]!;
    const res = await searchListings({ query: q, limit: 12 }, db);
    latencies.push(res.elapsedMs);
  }

  latencies.sort((a, b) => a - b);
  console.log(`\nLatency over ${iterations} runs (rows=${Math.max(currentCount, targetCount)}):`);
  console.log(`  p50 = ${percentile(latencies, 50)} ms`);
  console.log(`  p95 = ${percentile(latencies, 95)} ms`);
  console.log(`  p99 = ${percentile(latencies, 99)} ms`);

  const planRows = extractQueryRows<{ 'QUERY PLAN': string }>(
    await db.execute(sql`
      EXPLAIN ANALYZE
      SELECT id, title
      FROM public.listings
      WHERE status = 'ACTIVE'
        AND search_text ILIKE '%giai%tich%bach%khoa%'
      ORDER BY created_at DESC
      LIMIT 12
    `)
  );

  console.log('\nEXPLAIN ANALYZE (GIN pg_trgm):');
  for (const row of planRows) {
    console.log(`  ${row['QUERY PLAN']}`);
  }

  await closeDatabaseConnections();
}

main().catch((err) => {
  console.error('[Benchmark Error]', err);
  process.exit(1);
});
