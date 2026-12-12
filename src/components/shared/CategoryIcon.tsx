import * as React from 'react';
import {
  Backpack,
  Bike,
  BookOpen,
  Calculator,
  Fan,
  Gift,
  GraduationCap,
  Headphones,
  LampDesk,
  Laptop,
  LayoutGrid,
  ShieldAlert,
} from 'lucide-react';
import { getCategoryVisual } from '@/lib/constants/clusters';
import { cn } from '@/lib/utils';

export function CategoryIconGlyph({
  iconName,
  className = 'h-5 w-5',
}: {
  iconName: string;
  className?: string;
}): React.JSX.Element {
  const strokeWidth = 1.75;
  switch (iconName) {
    case 'BookOpen':
      return <BookOpen className={className} strokeWidth={strokeWidth} />;
    case 'GraduationCap':
      return <GraduationCap className={className} strokeWidth={strokeWidth} />;
    case 'Calculator':
      return <Calculator className={className} strokeWidth={strokeWidth} />;
    case 'LampDesk':
      return <LampDesk className={className} strokeWidth={strokeWidth} />;
    case 'Fan':
      return <Fan className={className} strokeWidth={strokeWidth} />;
    case 'Headphones':
      return <Headphones className={className} strokeWidth={strokeWidth} />;
    case 'Bike':
      return <Bike className={className} strokeWidth={strokeWidth} />;
    case 'Backpack':
      return <Backpack className={className} strokeWidth={strokeWidth} />;
    case 'Laptop':
      return <Laptop className={className} strokeWidth={strokeWidth} />;
    case 'ShieldAlert':
      return <ShieldAlert className={className} strokeWidth={strokeWidth} />;
    case 'Gift':
      return <Gift className={className} strokeWidth={strokeWidth} />;
    default:
      return <LayoutGrid className={className} strokeWidth={strokeWidth} />;
  }
}

export function CategorySquircleIcon({
  slug,
  iconName,
  size = 'md',
  className,
}: {
  slug: string;
  iconName: string;
  size?: 'sm' | 'md';
  className?: string;
}): React.JSX.Element {
  const isSpecialAll = slug === 'all';
  const isSpecialFree = slug === 'giveaway';

  const bgClass = isSpecialAll
    ? 'bg-slate-100 text-slate-700'
    : isSpecialFree
      ? 'bg-[#FEF3C7] text-[#B45309]'
      : (() => {
          const v = getCategoryVisual(slug, '');
          return `${v.iconBg} ${v.iconText}`;
        })();

  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-[12px] transition-transform',
        size === 'sm' ? 'h-8 w-8 rounded-[10px]' : 'h-10 w-10',
        bgClass,
        className
      )}
    >
      <CategoryIconGlyph
        iconName={isSpecialFree ? 'Gift' : isSpecialAll ? 'LayoutGrid' : iconName}
        className={size === 'sm' ? 'h-4 w-4' : 'h-5 w-5'}
      />
    </span>
  );
}
