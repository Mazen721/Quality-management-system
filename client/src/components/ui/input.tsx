import * as React from 'react';
import { cn } from '@/lib/cn';

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, type = 'text', ...props }, ref) => (
  <input
    ref={ref}
    type={type}
    className={cn(
      'flex h-11 w-full rounded-[10px] border border-[#cbd5e1] bg-white px-3 text-base text-navy-dark placeholder:text-[#64748b] focus:border-navy focus:outline-none focus:ring-2 focus:ring-[#c9a227]/45 disabled:cursor-not-allowed disabled:bg-surface-muted disabled:opacity-60 lg:text-[0.9375rem]',
      className,
    )}
    {...props}
  />
));
Input.displayName = 'Input';

export const Label = React.forwardRef<
  HTMLLabelElement,
  React.LabelHTMLAttributes<HTMLLabelElement>
>(({ className, ...props }, ref) => (
  <label
    ref={ref}
    className={cn(
      'mb-1.5 block text-sm font-semibold text-navy-dark',
      className,
    )}
    {...props}
  />
));
Label.displayName = 'Label';
