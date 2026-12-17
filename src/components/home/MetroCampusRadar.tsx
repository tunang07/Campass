import React from 'react';
import Link from 'next/link';
import { MapPin, Sparkles, TrainFront } from 'lucide-react';
import type { CampusClusterSlug } from '@/lib/constants/locations';
import { cn } from '@/lib/utils';

interface RadarNode {
  slug: CampusClusterSlug;
  title: string;
  schools: string;
  metroBadge?: string;
}

const RADAR_NODES: readonly RadarNode[] = [
  {
    slug: 'all',
    title: 'Toàn Hà Nội (20 Quận/Huyện)',
    schools: 'Mọi cụm trường & tuyến Metro',
  },
  {
    slug: 'bach-kinh-xay',
    title: 'Bách – Kinh – Xây',
    schools: 'HUST • NEU • HUCE',
    metroBadge: 'Trục Giải Phóng',
  },
  {
    slug: 'cau-giay',
    title: 'Cầu Giấy – Xuân Thủy',
    schools: 'ĐHQGHN • HNUE • TMU • AJC',
    metroBadge: 'Metro Tuyến 3',
  },
  {
    slug: 'dong-da',
    title: 'Chùa Láng – Đống Đa',
    schools: 'FTU • DAV • HMU • HUA',
    metroBadge: 'Metro 2A Cát Linh',
  },
  {
    slug: 'thanh-xuan',
    title: 'Thanh Xuân – Nguyễn Trãi',
    schools: 'USSH • HUS • HANU',
    metroBadge: 'Metro 2A Thượng Đình',
  },
  {
    slug: 'ha-dong',
    title: 'Hà Đông – Phùng Khoang',
    schools: 'PTIT • Kiến Trúc • KMA',
    metroBadge: 'Metro 2A Hà Đông',
  },
  {
    slug: 'hoa-lac',
    title: 'Đô thị ĐH Hòa Lạc',
    schools: 'FPT • ĐHQG Hòa Lạc',
    metroBadge: 'KTX Hòa Lạc',
  },
];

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
      aria-label="Radar Cụm Trường & Tuyến Metro Hà Nội"
      className="overflow-hidden rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-[#ECFDF5]/90 via-white to-sky-50/60 p-3.5 sm:p-4"
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-[#047857] px-2.5 py-0.5 text-[11px] font-semibold text-white">
              <TrainFront className="h-3 w-3" />
              Metro 2A &amp; Tuyến 3 Radar
            </span>
            <span className="text-xs font-medium text-slate-600">
              Hẹn gặp trực tiếp tại sảnh ga Metro &amp; cổng trường an toàn • Không cọc tiền trước
            </span>
          </div>
        </div>

        {/* Hai làn sản phẩm rõ ràng (Q1): Chợ Pass Cộng Đồng P2P vs Tiện Ích Trọ Mới */}
        <div className="flex flex-wrap items-center gap-1.5">
          <Link
            href="/search?lane=COMMUNITY_PASS"
            className="inline-flex h-7 items-center gap-1 rounded-full border border-emerald-300 bg-white px-2.5 text-[11px] font-semibold text-[#047857] hover:bg-[#ECFDF5]"
          >
            <span>♻️ Chợ Pass Cộng Đồng</span>
          </Link>
          <Link
            href="/search?lane=NEW_DORM_ESSENTIALS"
            className="inline-flex h-7 items-center gap-1 rounded-full border border-sky-200 bg-white px-2.5 text-[11px] font-semibold text-sky-800 hover:bg-sky-50"
          >
            <Sparkles className="h-3 w-3 text-sky-600" />
            <span>Tiện Ích Trọ Mới</span>
          </Link>
        </div>
      </div>

      {/* Sơ đồ vector nhẹ (< 2KB, 0 thư viện bản đồ nặng) nối Tuyến 3 Nhổn-Cầu Giấy & Tuyến 2A Cát Linh-Hà Đông */}
      <div className="mt-3 hidden sm:block">
        <svg
          viewBox="0 0 760 44"
          className="h-9 w-full"
          role="img"
          aria-label="Sơ đồ kết nối tuyến Metro Tuyến 3 Nhổn - Cầu Giấy và Tuyến 2A Cát Linh - Hà Đông"
        >
          {/* Tuyến 3: Nhổn -> Cầu Giấy */}
          <line
            x1="28"
            y1="14"
            x2="340"
            y2="14"
            stroke="#0284c7"
            strokeWidth="3"
            strokeDasharray="6 4"
          />
          <circle cx="40" cy="14" r="5" fill="#0284c7" />
          <text x="52" y="18" fontSize="11" fill="#0f172a" fontWeight="600">
            Tuyến 3: Nhổn • ĐHQGHN • Sư Phạm • Cầu Giấy
          </text>

          {/* Tuyến 2A: Cát Linh -> Thượng Đình -> Hà Đông */}
          <line
            x1="365"
            y1="30"
            x2="735"
            y2="30"
            stroke="#047857"
            strokeWidth="3"
          />
          <circle cx="375" cy="30" r="5" fill="#047857" />
          <circle cx="535" cy="30" r="5" fill="#047857" />
          <circle cx="725" cy="30" r="5" fill="#047857" />
          <text x="387" y="23" fontSize="11" fill="#065f46" fontWeight="600">
            Tuyến 2A: Cát Linh (FTU) → Thượng Đình (USSH/HUS) → Hà Đông (PTIT)
          </text>
        </svg>
      </div>

      <div className="no-scrollbar mt-2.5 flex items-center gap-2 overflow-x-auto pb-0.5">
        {RADAR_NODES.map((node) => {
          const active = node.slug === activeClusterSlug;
          return (
            <Link
              key={node.slug}
              href={buildHref(node.slug)}
              className={cn(
                'group flex shrink-0 flex-col rounded-xl border px-3 py-1.5 transition-all',
                active
                  ? 'border-[#047857] bg-[#047857] text-white shadow-2xs'
                  : 'border-slate-200/90 bg-white text-slate-800 hover:border-emerald-300 hover:bg-emerald-50/40'
              )}
            >
              <span className="flex items-center gap-1 text-xs font-semibold">
                <MapPin
                  className={cn(
                    'h-3 w-3 shrink-0',
                    active ? 'text-emerald-200' : 'text-[#047857]'
                  )}
                />
                <span>{node.title}</span>
              </span>
              <span
                className={cn(
                  'text-[10px]',
                  active ? 'text-emerald-100' : 'text-slate-500'
                )}
              >
                {node.schools}
                {node.metroBadge ? ` • ${node.metroBadge}` : ''}
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
