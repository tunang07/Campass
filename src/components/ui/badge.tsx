import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] sm:text-xs font-semibold transition-colors',
  {
    variants: {
      variant: {
        default: 'bg-[#ECFDF5] text-[#047857] border border-emerald-200/80',
        edu: 'bg-[#EEF2FF] text-[#4F46E5] border border-indigo-200/80',
        giveaway: 'bg-[#FEF3C7] text-[#B45309] border border-amber-200/80',
        metro: 'bg-sky-50 text-sky-800 border border-sky-200/80',
        neutral: 'bg-[#EEF2F6] text-[#475569] border border-slate-200/70',
        warning: 'bg-orange-50 text-[#EA580C] border border-orange-200/80',
        urgency:
          'bg-gradient-to-r from-[#F97316] to-[#EA580C] text-white border border-orange-500/40',
        danger: 'bg-red-50 text-[#DC2626] border border-red-200/80',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({
  className,
  variant,
  ...props
}: BadgeProps): React.JSX.Element {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}
