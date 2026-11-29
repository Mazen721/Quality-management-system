import * as React from 'react';
import { cn } from '@/lib/cn';

export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(({ className, children, ...props }, ref) => (
  <select
    ref={ref}
    className={cn(
      'flex h-11 w-full rounded-[10px] border border-[#cbd5e1] bg-white px-3 text-base text-navy-dark focus:border-navy focus:outline-none focus:ring-2 focus:ring-[#c9a227]/45 disabled:cursor-not-allowed disabled:bg-surface-muted disabled:opacity-60 lg:text-[0.9375rem]',
      className,
    )}
    {...props}
  >
    {children}
  </select>
));
Select.displayName = 'Select';

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      'flex min-h-[96px] w-full rounded-[10px] border border-[#cbd5e1] bg-white px-3 py-2.5 text-base text-navy-dark placeholder:text-[#64748b] focus:border-navy focus:outline-none focus:ring-2 focus:ring-[#c9a227]/45 disabled:cursor-not-allowed disabled:bg-surface-muted disabled:opacity-60 lg:text-[0.9375rem]',
      className,
    )}
    {...props}
  />
));
Textarea.displayName = 'Textarea';
