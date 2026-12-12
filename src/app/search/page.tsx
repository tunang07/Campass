import Link from 'next/link';
import { asc } from 'drizzle-orm';
import {
  ArrowRight,
  Gift,
  MapPin,
  RotateCcw,
  Search,
  SearchX,
} from 'lucide-react';
import { ListingCard } from '@/components/listings/ListingCard';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import { categories } from '@/db/schema';
import {
  HANOI_DISTRICTS,
  HANOI_DISTRICT_LABELS,
  type HanoiDistrict,
} from '@/lib/constants/hanoi';
import { searchListings } from '@/services/search.service';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    district?: string;
    category?: string;
    giveaway?: string;
    maxPrice?: string;
    exam?: string;
    cursor?: string;
  }>;
}): Promise<React.JSX.Element> {
  const params = await searchParams;
  await ensureDatabaseReady();

  const validDistrict = HANOI_DISTRICTS.includes(params.district as HanoiDistrict)
    ? (params.district as HanoiDistrict)
    : undefined;

  const maxPriceNum = params.maxPrice ? Number(params.maxPrice) : undefined;

  const [allCategories, result] = await Promise.all([
    db.select().from(categories).orderBy(asc(categories.sortOrder)),
    searchListings({
      query: params.q,
      district: validDistrict,
      categorySlug: params.category || undefined,
      onlyGiveaway: params.giveaway === '1',
      maxPriceVnd:
        typeof maxPriceNum === 'number' && !Number.isNaN(maxPriceNum)
          ? maxPriceNum
          : undefined,
      examTag: params.exam || undefined,
      cursor: params.cursor,
      limit: 12,
    }),
  ]);

  const nextCursorParams = new URLSearchParams();
  if (params.q) nextCursorParams.set('q', params.q);
  if (validDistrict) nextCursorParams.set('district', validDistrict);
  if (params.category) nextCursorParams.set('category', params.category);
  if (params.giveaway === '1') nextCursorParams.set('giveaway', '1');
  if (params.maxPrice) nextCursorParams.set('maxPrice', params.maxPrice);
  if (params.exam) nextCursorParams.set('exam', params.exam);
  if (result.nextCursor) nextCursorParams.set('cursor', result.nextCursor);

  const scopeLabel = validDistrict
    ? HANOI_DISTRICT_LABELS[validDistrict]
    : 'toàn Hà Nội';

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-3.5 py-5 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="space-y-1">
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Tìm giáo trình &amp; đồ pass tại {scopeLabel}
          </h1>
          <p className="text-xs text-slate-500">
            Hỗ trợ gõ tiếng Việt không dấu &amp; mã học phần (<code>MI1111</code>,{' '}
            <code>giai tich bach khoa</code>, <code>fpt hoa lac</code>, <code>casio 580</code>).
          </p>
        </div>
        <Badge variant="default" className="tabular-nums">
          {result.items.length} kết quả • {result.elapsedMs} ms
        </Badge>
      </div>

      {/* Bộ lọc sạch chuẩn Precision Design */}
      <div className="surface-card rounded-2xl p-4">
        <form method="GET" action="/search" className="grid gap-3 sm:grid-cols-12">
          <div className="sm:col-span-5">
            <Input
              name="q"
              defaultValue={params.q ?? ''}
              placeholder="Tìm sách, mã môn MI1111, quạt cây, bàn gấp..."
            />
          </div>

          <div className="sm:col-span-3">
            <select
              name="district"
              aria-label="Chọn quận Hà Nội"
              defaultValue={validDistrict ?? ''}
              className="flex min-h-11 w-full rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-sm"
            >
              <option value="">Toàn bộ Hà Nội</option>
              {HANOI_DISTRICTS.map((dist) => (
                <option key={dist} value={dist}>
                  {HANOI_DISTRICT_LABELS[dist]}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <select
              name="category"
              aria-label="Chọn danh mục"
              defaultValue={params.category ?? ''}
              className="flex min-h-11 w-full rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-sm"
            >
              <option value="">Tất cả danh mục</option>
              {allCategories.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <Button type="submit" className="w-full">
              <Search className="h-4 w-4" />
              Tìm kiếm
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1 sm:col-span-12">
            <Link
              href="/search?giveaway=1"
              className={`inline-flex min-h-9 items-center gap-1 rounded-full px-3 text-xs font-semibold transition-colors ${
                params.giveaway === '1'
                  ? 'bg-[#B45309] text-white'
                  : 'bg-[#FEF3C7] text-[#B45309] hover:bg-amber-200/80'
              }`}
            >
              <Gift className="h-3.5 w-3.5" />
              Tặng 0đ
            </Link>
            {(['HSA', 'TSA', 'IELTS', 'THPTQG'] as const).map((tag) => (
              <Link
                key={tag}
                href={`/search?exam=${tag}`}
                className={`inline-flex min-h-9 items-center rounded-full px-3 text-xs font-semibold transition-colors ${
                  params.exam === tag
                    ? 'bg-[#4F46E5] text-white'
                    : 'bg-[#EEF2F6] text-slate-700 hover:bg-slate-200'
                }`}
              >
                Ôn {tag}
              </Link>
            ))}
            {params.q ||
            validDistrict ||
            params.category ||
            params.giveaway ||
            params.exam ? (
              <Link
                href="/search"
                className="ml-auto inline-flex min-h-9 items-center gap-1 text-xs font-semibold text-[#DC2626] hover:underline"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Xóa bộ lọc
              </Link>
            ) : null}
          </div>
        </form>
      </div>

      {/* Kết quả hoặc Actionable Empty State */}
      {result.items.length === 0 ? (
        <div className="surface-card flex flex-col items-center justify-center gap-3 rounded-2xl p-10 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EEF2F6] text-slate-500">
            <SearchX className="h-7 w-7" />
          </span>
          <div className="max-w-md space-y-1">
            <p className="text-base font-bold text-slate-900">
              Chưa có ai pass {params.q ? `"${params.q}"` : 'món khớp bộ lọc này'} ở {scopeLabel}
            </p>
            <p className="text-xs leading-relaxed text-slate-600">
              Bạn có thể mở rộng phạm vi tìm toàn TP. Hà Nội hoặc lưu vào Wishlist Săn Giáo trình.
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2 pt-1">
            {validDistrict ? (
              <Button asChild size="sm">
                <Link href={params.q ? `/search?q=${encodeURIComponent(params.q)}` : '/search'}>
                  <MapPin className="h-4 w-4" />
                  Mở rộng tìm toàn Hà Nội
                </Link>
              </Button>
            ) : null}
            <Button asChild variant="outline" size="sm">
              <Link href="/search">
                <RotateCcw className="h-4 w-4" />
                Xóa bộ lọc
              </Link>
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
          {result.items.map((item) => (
            <ListingCard key={item.id} item={item} />
          ))}
        </div>
      )}

      {result.nextCursor ? (
        <div className="flex justify-center pt-2">
          <Button asChild variant="outline" className="rounded-full px-6">
            <Link href={`/search?${nextCursorParams.toString()}`}>
              Xem thêm kết quả
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
        </div>
      ) : null}
    </div>
  );
}
