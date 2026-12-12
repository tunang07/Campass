'use client';

import React, { useState, useTransition } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { BadgeCheck, MessageCircle, Search, ShoppingBasket } from 'lucide-react';
import { huntSemesterTextbooksAction } from '@/actions/wishlist.actions';
import type { SemesterHuntResult } from '@/lib/wishlist/semester-book-hunter';
import {
  formatLandmarkCardShortName,
  HANOI_DISTRICT_LABELS,
} from '@/lib/constants/locations';
import {
  formatReferencePriceVnd,
  formatUsernameHandle,
  stripGiveawayTitlePrefix,
} from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/input';

const PLACEHOLDER = `MI1111
IT3011
Giải tích 1
Luật Dân sự`;

export function SemesterTextbookHunter(): React.JSX.Element {
  const [isPending, startTransition] = useTransition();
  const [rawInput, setRawInput] = useState('');
  const [result, setResult] = useState<SemesterHuntResult | null>(null);

  const handleHunt = (event: React.FormEvent) => {
    event.preventDefault();
    startTransition(async () => {
      const res = await huntSemesterTextbooksAction(rawInput);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      setResult(res.data);
      if (res.data.terms.length === 0) {
        toast.info('Hãy nhập ít nhất 1 mã học phần hoặc tên giáo trình.');
      }
    });
  };

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleHunt}
        className="space-y-3 rounded-xl border border-zinc-200 bg-white p-4 sm:p-5"
      >
        <div className="space-y-1.5">
          <Label htmlFor="hunt-input" className="text-xs">
            Danh sách mã học phần / tên giáo trình kỳ tới (mỗi dòng hoặc cách nhau bằng dấu phẩy,
            tối đa 20)
          </Label>
          <textarea
            id="hunt-input"
            value={rawInput}
            onChange={(e) => setRawInput(e.target.value)}
            rows={5}
            maxLength={2000}
            placeholder={PLACEHOLDER}
            className="w-full resize-y rounded-xl border border-zinc-300 bg-white px-3 py-2.5 text-sm text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-[#047857] focus:ring-2 focus:ring-[#047857]/15"
          />
        </div>
        <Button type="submit" disabled={isPending || rawInput.trim().length < 2}>
          <Search className="h-4 w-4" />
          {isPending ? 'Đang tìm…' : 'Săn giáo trình & gom theo người bán'}
        </Button>
      </form>

      {result && result.terms.length > 0 ? (
        <div className="space-y-3" data-testid="hunt-results">
          <p className="text-xs text-zinc-600">
            Đã tìm <strong className="tabular-nums">{result.terms.length}</strong> mục •{' '}
            <strong className="tabular-nums">{result.groups.length}</strong> người bán đang pass
            đồ khớp (ưu tiên người có nhiều cuốn khớp nhất).
          </p>

          {result.unmatchedTerms.length > 0 ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Chưa có ai đang pass:{' '}
              <strong>{result.unmatchedTerms.join(', ')}</strong>. Hãy bật báo tin tự động ở tab
              “Báo tin tự động”.
            </div>
          ) : null}

          {result.groups.map((group) => (
            <section
              key={group.sellerId}
              className="rounded-xl border border-zinc-200 bg-white p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Link
                      href={`/u/${group.sellerUsername.toLowerCase()}`}
                      className="text-sm font-semibold text-slate-900 hover:underline"
                    >
                      {group.sellerFullName}
                    </Link>
                    {group.sellerIsEduVerified ? (
                      <Badge variant="edu">
                        <BadgeCheck className="h-3 w-3" />
                        .edu.vn
                      </Badge>
                    ) : null}
                    <Badge variant="default" className="tabular-nums">
                      Khớp {group.matchedCount}/{group.totalTerms} môn
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-600">
                    {formatUsernameHandle(group.sellerUsername)} •{' '}
                    {formatLandmarkCardShortName(group.landmarkShortName)} •{' '}
                    {HANOI_DISTRICT_LABELS[group.hanoiDistrict]}
                  </p>
                  <p className="text-xs text-zinc-600">
                    Giá pass tham khảo nếu lấy món rẻ nhất mỗi môn:{' '}
                    <strong className="tabular-nums">
                      {formatReferencePriceVnd(group.bestBundleReferencePriceVnd)}
                    </strong>
                  </p>
                </div>

                <Button asChild size="sm">
                  <Link
                    href={`/messages?listingId=${group.primaryListingId}&draft=${encodeURIComponent(group.inquiryDraft)}`}
                  >
                    <MessageCircle className="h-4 w-4" />
                    Nhắn hỏi mua gom {group.items.length} cuốn
                  </Link>
                </Button>
              </div>

              <ul className="mt-3 divide-y divide-zinc-100 text-[13px]">
                {group.items.map((item) => (
                  <li
                    key={item.listingId}
                    className="flex items-center justify-between gap-3 py-2"
                  >
                    <div className="min-w-0">
                      <Link
                        href={`/items/${item.slug}`}
                        className="line-clamp-1 font-medium text-slate-900 hover:underline"
                      >
                        {stripGiveawayTitlePrefix(item.title)}
                      </Link>
                      <p className="text-[11px] text-zinc-500">
                        Khớp: {item.matchedTerms.join(', ')}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs font-semibold text-zinc-800 tabular-nums">
                      {formatReferencePriceVnd(item.priceVnd, item.isGiveaway)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}

          {result.groups.length === 0 ? (
            <div className="flex items-center gap-2 rounded-xl border border-dashed border-zinc-300 bg-white p-6 text-sm text-zinc-600">
              <ShoppingBasket className="h-5 w-5 text-zinc-400" />
              Chưa có tin đang mở nào khớp danh sách này.
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
