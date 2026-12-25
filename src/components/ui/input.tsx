import * as React from 'react';
import { cn } from '@/lib/utils';

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, type = 'text', ...props }, ref) => {
  return (
    <input
      type={type}
      ref={ref}
      className={cn(
        'flex h-11 sm:h-10 w-full rounded-lg border border-[#E7E5E0] bg-white px-3 py-2 text-base sm:text-sm text-[#1C1917] placeholder:text-[#78716C] transition-colors focus-visible:border-[#065F46] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#065F46]/15 disabled:cursor-not-allowed disabled:opacity-50',
        className
      )}
      {...props}
    />
  );
});
Input.displayName = 'Input';

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => {
  return (
    <textarea
      ref={ref}
      className={cn(
        'flex min-h-24 w-full rounded-lg border border-[#E7E5E0] bg-white px-3 py-2 text-base sm:text-sm text-[#1C1917] placeholder:text-[#78716C] transition-colors focus-visible:border-[#065F46] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#065F46]/15 disabled:cursor-not-allowed disabled:opacity-50',
        className
      )}
      {...props}
    />
  );
});
Textarea.displayName = 'Textarea';

export function Label({
  className,
  ...props
}: React.LabelHTMLAttributes<HTMLLabelElement>): React.JSX.Element {
  return (
    <label
      className={cn('block text-[13px] font-medium text-[#1C1917]', className)}
      {...props}
    />
  );
}
