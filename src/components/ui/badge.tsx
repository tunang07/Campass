import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors',
  {
    variants: {
      variant: {
        default: 'border border-emerald-200 bg-[#ECFDF5] text-[#047857]',
        edu: 'border border-emerald-200 bg-[#ECFDF5] text-[#047857]',
        giveaway: 'border border-emerald-200 bg-[#ECFDF5] text-[#047857]',
        metro: 'border border-zinc-200/80 bg-zinc-100 text-zinc-700',
        neutral: 'border border-zinc-200/80 bg-zinc-100 text-zinc-700',
        warning: 'border border-amber-200 bg-amber-50 text-amber-800',
        urgency: 'border border-amber-200 bg-amber-50 text-amber-800',
        danger: 'border border-red-200 bg-red-50 text-[#DC2626]',
      },
    },
    defaultVariants: {
      variant: 'neutral',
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
