import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#047857] focus-visible:ring-offset-1 disabled:pointer-events-none disabled:opacity-50 cursor-pointer',
  {
    variants: {
      variant: {
        default: 'bg-[#047857] text-white hover:bg-[#065F46]',
        secondary: 'bg-zinc-900 text-white hover:bg-zinc-800',
        edu: 'bg-zinc-900 text-white hover:bg-zinc-800',
        urgency: 'bg-[#047857] text-white hover:bg-[#065F46]',
        outline:
          'border border-zinc-200 bg-white text-zinc-800 hover:border-zinc-300 hover:bg-zinc-50',
        subtle: 'bg-[#ECFDF5] text-[#047857] hover:bg-emerald-100/80',
        amber:
          'border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100',
        destructive: 'bg-[#DC2626] text-white hover:bg-red-700',
        ghost: 'text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950',
      },
      size: {
        default: 'min-h-11 sm:min-h-10 h-11 sm:h-10 px-4 py-2',
        sm: 'min-h-10 sm:min-h-9 h-10 sm:h-9 rounded-lg px-3 py-1.5 text-xs',
        lg: 'min-h-11 h-11 rounded-lg px-5 py-2.5 text-sm font-semibold',
        icon: 'h-11 w-11 sm:h-10 sm:w-10',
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
