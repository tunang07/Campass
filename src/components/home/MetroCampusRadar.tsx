import React from 'react';
import Link from 'next/link';
import { ArrowRight, MapPin, PackageCheck, Repeat2 } from 'lucide-react';
import {
  HANOI_CAMPUS_CLUSTERS,
  type CampusClusterSlug,
} from '@/lib/constants/locations';
import { cn } from '@/lib/utils';

export function MetroCampusRadar({
  activeClusterSlug,
  activeFilter,
}: {
  activeClusterSlug: CampusClusterSlug;
  activeFilter: string;
}): React.JSX.Element {
  const buildHref = (slug: CampusClusterSlug) => {
    const qs = new URLSearchParams();
    if (slug !== 'all') qs.set('cluster', slug);
    if (activeFilter !== 'all') qs.set('filter', activeFilter);
    const str = qs.toString();
    return str ? `/?${str}` : '/';
  };

  return (
    <section
      aria-label="Chọn cụm trường và khu vực Hà Nội"
      className="surface-card overflow-hidden rounded-2xl p-3.5 sm:p-4"
    >
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <span className="inline-flex w-fit items-center gap-1.5 text-xs font-semibold text-[#1C1917]">
          <MapPin className="h-3.5 w-3.5 text-[#065F46]" strokeWidth={2} />
          Khu vực Hà Nội
        </span>

        <div className="flex flex-wrap items-center gap-1.5">
          <Link
            href="/search?lane=COMMUNITY_PASS"
            className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[#E7E5E0] bg-[#FAF9F6] px-3 text-xs font-medium text-[#1C1917] transition-colors hover:border-[#065F46] hover:text-[#065F46]"
          >
            <Repeat2 className="h-3.5 w-3.5 text-[#065F46]" strokeWidth={1.85} />
            <span>Đồ cũ sinh viên</span>
          </Link>
          <Link
            href="/search?lane=NEW_DORM_ESSENTIALS"
            className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[#E7E5E0] bg-[#FAF9F6] px-3 text-xs font-medium text-[#1C1917] transition-colors hover:border-[#065F46] hover:text-[#065F46]"
          >
            <PackageCheck className="h-3.5 w-3.5 text-[#B45309]" strokeWidth={1.85} />
            <span>Tiện ích trọ mới</span>
            <ArrowRight className="h-3 w-3 text-[#78716C]" />
          </Link>
        </div>
      </div>

      <div className="no-scrollbar mt-3 flex items-center gap-2 overflow-x-auto pb-0.5">
        {HANOI_CAMPUS_CLUSTERS.map((cluster) => {
          const active = cluster.slug === activeClusterSlug;
          return (
            <Link
              key={cluster.slug}
              href={buildHref(cluster.slug)}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'group flex min-h-[44px] shrink-0 flex-col justify-center rounded-xl border px-3 py-1.5 transition-colors',
                active
                  ? 'border-[#065F46] bg-[#065F46] text-white'
                  : 'border-[#E7E5E0] bg-[#FAF9F6] text-[#1C1917] hover:border-[#D6D3CD] hover:bg-white'
              )}
            >
              <span className="flex items-center gap-1 text-xs font-semibold">
                <MapPin
                  className={cn(
                    'h-3 w-3 shrink-0',
                    active ? 'text-[#A7F3D0]' : 'text-[#065F46]'
                  )}
                />
                <span>{cluster.shortLabel}</span>
              </span>
              <span
                className={cn(
                  'mt-0.5 text-[11px]',
                  active ? 'text-[#D1FAE5]' : 'text-[#57534E]'
                )}
              >
                {cluster.schoolsSummary}
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
