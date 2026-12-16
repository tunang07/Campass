'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, MapPin, Search, X } from 'lucide-react';
import {
  HANOI_CAMPUS_CLUSTERS,
  type CampusClusterConfig,
  type CampusClusterSlug,
} from '@/lib/constants/locations';
import {
  normalizeVietnameseSearch,
  stripVietnameseAccents,
} from '@/lib/search/normalize-vi';
import { cn } from '@/lib/utils';

const CLUSTER_SEARCH_KEYWORDS: Readonly<Record<CampusClusterSlug, string>> = {
  all: 'toan ha noi tat ca',
  'bach-kinh-xay':
    'hai ba trung bach khoa bk bkhn dhbk hust ktqd neu kinh te quoc dan xay dung xd dhxd huce bach kinh xay',
  'hoa-lac':
    'hoa lac thach that fpt fptu dhqg vnu dhqghn ktx ky tuc xa hoa lac',
  'cau-giay':
    'cau giay xuan thuy dhqg dhqghn vnu qghn uet ueb ulis su pham hnue dhsp bao chi ajc hvbc thuong mai tmu dhtm',
  'dong-da':
    'dong da chua lang tay son chua boc ngoai thuong ftu dhnt ngoai giao dav hvng luat hlu thuy loi tlu dhtl ngan hang bav hvnh y ha noi hmu',
  'ha-dong':
    'ha dong van quan kien truc hau dhkt buu chinh ptit hvbcvt phenikaa dai hoc ha noi hanu',
  'thanh-xuan':
    'thanh xuan nguyen trai thuong dinh khtn hus khoa hoc tu nhien khxhnv ussh nhan van ga thuong dinh',
  'gia-lam': 'gia lam trau quy nong nghiep vnua hvnn vinuni',
};

export interface CampusClusterPickerProps {
  activeCluster?: CampusClusterConfig;
  onSelectCluster?: (slug: string) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

/**
 * Bộ chọn Cụm Trường Hà Nội hiển thị đầy đủ trên cả Mobile (< 768px) và Desktop.
 */
export function CampusClusterPicker({
  activeCluster = HANOI_CAMPUS_CLUSTERS[0]!,
  onSelectCluster,
  open: controlledOpen,
  onOpenChange,
}: CampusClusterPickerProps): React.JSX.Element {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const [schoolFilter, setSchoolFilter] = useState('');
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const schoolSearchInputRef = useRef<HTMLInputElement | null>(null);

  const areaOpen = controlledOpen ?? uncontrolledOpen;
  const setAreaOpen = (next: boolean) => {
    if (onOpenChange) {
      onOpenChange(next);
    } else {
      setUncontrolledOpen(next);
    }
  };

  useEffect(() => {
    if (areaOpen) {
      const frame = window.requestAnimationFrame(() => {
        schoolSearchInputRef.current?.focus();
      });
      return () => window.cancelAnimationFrame(frame);
    }
    setSchoolFilter('');
    return undefined;
  }, [areaOpen]);

  useEffect(() => {
    if (!areaOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (popoverRef.current && !popoverRef.current.contains(target)) {
        setAreaOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setAreaOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [areaOpen]);

  const filteredClusters = useMemo(() => {
    const raw = schoolFilter.trim();
    if (!raw) return HANOI_CAMPUS_CLUSTERS;

    const asciiQuery = stripVietnameseAccents(raw)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    const expandedQuery = normalizeVietnameseSearch(raw);
    const tokens = Array.from(
      new Set(asciiQuery.split(/\s+/).filter(Boolean))
    );
    const expandedTokens = Array.from(
      new Set(expandedQuery.split(/\s+/).filter(Boolean))
    );

    return HANOI_CAMPUS_CLUSTERS.filter((cluster) => {
      const haystack = stripVietnameseAccents(
        `${cluster.shortLabel} ${cluster.label} ${cluster.schoolsSummary} ${CLUSTER_SEARCH_KEYWORDS[cluster.slug] ?? ''}`
      ).toLowerCase();

      const matchesAscii =
        tokens.length > 0 && tokens.every((tok) => haystack.includes(tok));
      const matchesExpanded =
        expandedTokens.length > 0 &&
        expandedTokens.every((tok) => haystack.includes(tok));

      return matchesAscii || matchesExpanded;
    });
  }, [schoolFilter]);

  const handleChoose = (slug: string) => {
    setAreaOpen(false);
    onSelectCluster?.(slug);
  };

  return (
    <div ref={popoverRef} className="relative shrink-0">
      <button
        type="button"
        aria-label="Chọn khu vực và cụm trường Hà Nội"
        aria-expanded={areaOpen}
        aria-haspopup="listbox"
        onClick={() => setAreaOpen(!areaOpen)}
        className={cn(
          'inline-flex h-10 shrink-0 cursor-pointer items-center gap-1 rounded-lg border bg-white px-2 text-xs font-medium text-[#1C1917] shadow-[0_1px_2px_rgba(28,25,23,0.04)] transition-colors sm:gap-1.5 sm:px-3',
          areaOpen
            ? 'border-[#065F46] ring-2 ring-[#065F46]/15'
            : 'border-[#E7E5E0] hover:border-[#D6D3CD] hover:shadow-sm'
        )}
      >
        <MapPin
          className="h-3.5 w-3.5 shrink-0 text-[#065F46]"
          strokeWidth={1.85}
        />
        <span className="max-w-[74px] truncate sm:max-w-[148px]">
          {activeCluster.shortLabel}
        </span>
        <ChevronDown
          className={cn(
            'h-3.5 w-3.5 shrink-0 text-[#78716C] transition-transform duration-150',
            areaOpen && 'rotate-180 text-[#065F46]'
          )}
          strokeWidth={1.75}
        />
      </button>

      {areaOpen ? (
        <div
          role="dialog"
          aria-label="Chọn khu vực và cụm trường Hà Nội"
          className="absolute left-0 top-[calc(100%+8px)] z-50 w-[min(20rem,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border border-[#E7E5E0] bg-white shadow-[0_8px_24px_rgba(28,25,23,0.08)]"
        >
          <div className="border-b border-[#E7E5E0] bg-[#FAF9F6]/80 p-3">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#78716C]">
              Khu vực &amp; cụm trường Hà Nội
            </p>
            <div className="relative flex items-center">
              <Search
                className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[#78716C]"
                strokeWidth={1.75}
              />
              <input
                ref={schoolSearchInputRef}
                type="text"
                value={schoolFilter}
                onChange={(e) => setSchoolFilter(e.target.value)}
                placeholder="Tìm nhanh quận, tên trường (BK, FPT, FTU...)"
                aria-label="Tìm nhanh tên trường hoặc quận tại Hà Nội"
                className="h-9 w-full rounded-lg border border-[#E7E5E0] bg-white pl-8 pr-7 text-xs text-[#1C1917] placeholder:text-[#78716C] transition-colors focus:border-[#065F46] focus:outline-none focus:ring-2 focus:ring-[#065F46]/15"
              />
              {schoolFilter ? (
                <button
                  type="button"
                  onClick={() => setSchoolFilter('')}
                  aria-label="Xóa từ khóa tìm trường"
                  className="absolute right-1.5 inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-[#78716C] hover:bg-[#F5F3EE] hover:text-[#1C1917]"
                >
                  <X className="h-3 w-3" strokeWidth={1.85} />
                </button>
              ) : null}
            </div>
          </div>

          <div
            role="listbox"
            aria-label="Danh sách khu vực Hà Nội"
            className="max-h-72 overflow-y-auto p-1.5"
          >
            {filteredClusters.length > 0 ? (
              filteredClusters.map((cluster) => {
                const selected = cluster.slug === activeCluster.slug;
                return (
                  <button
                    key={cluster.slug}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => handleChoose(cluster.slug)}
                    className={cn(
                      'flex w-full cursor-pointer items-start justify-between gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors',
                      selected
                        ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
                        : 'border-transparent text-[#1C1917] hover:bg-[#FAF9F6]'
                    )}
                  >
                    <span className="min-w-0 flex-1 space-y-0.5">
                      <span className="block text-xs font-semibold leading-snug">
                        {cluster.shortLabel}
                      </span>
                      <span
                        className={cn(
                          'block text-[11px] leading-snug',
                          selected ? 'text-[#065F46]/80' : 'text-[#57534E]'
                        )}
                      >
                        {cluster.schoolsSummary}
                      </span>
                    </span>
                    {selected ? (
                      <Check
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#065F46]"
                        strokeWidth={2}
                      />
                    ) : null}
                  </button>
                );
              })
            ) : (
              <div className="px-3 py-5 text-center">
                <p className="text-xs font-medium text-[#57534E]">
                  Không thấy cụm trường khớp &ldquo;{schoolFilter.trim()}&rdquo;
                </p>
                <button
                  type="button"
                  onClick={() => handleChoose('all')}
                  className="mt-2 inline-flex cursor-pointer items-center rounded-lg px-2.5 py-1 text-xs font-medium text-[#065F46] hover:bg-[#ECFDF5]"
                >
                  Xem toàn Hà Nội
                </button>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
