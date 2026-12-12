import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-semibold transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#059669] focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 active:scale-[0.98] cursor-pointer',
  {
    variants: {
      variant: {
        default:
          'bg-[#059669] text-white shadow-[0_1px_2px_rgba(5,150,105,0.25)] hover:bg-[#047857]',
        secondary:
          'bg-slate-900 text-white shadow-xs hover:bg-slate-800',
        edu:
          'bg-[#4F46E5] text-white shadow-xs hover:bg-indigo-700',
        urgency:
          'bg-gradient-to-r from-[#F97316] to-[#EA580C] text-white shadow-xs hover:brightness-105',
        outline:
          'border border-slate-200/90 bg-white text-slate-800 hover:bg-slate-50 hover:border-slate-300',
        subtle:
          'bg-[#ECFDF5] text-[#047857] hover:bg-emerald-100/90',
        amber:
          'bg-[#FEF3C7] text-[#B45309] border border-amber-200/80 hover:bg-amber-200/80',
        destructive:
          'bg-[#DC2626] text-white shadow-xs hover:bg-red-700',
        ghost:
          'text-slate-700 hover:bg-slate-100/90 hover:text-slate-950',
      },
      size: {
        default: 'min-h-11 px-4 py-2.5',
        sm: 'min-h-10 sm:min-h-9 rounded-xl px-3.5 py-2 text-xs',
        lg: 'min-h-12 rounded-xl px-5 py-3 text-[15px]',
        icon: 'h-11 w-11',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = 'Button';

export { buttonVariants };
