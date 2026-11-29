import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface BidiTextProps {
  children: ReactNode;
  tabular?: boolean;
  truncate?: boolean;
  className?: string;
}

export function BidiText({
  children,
  tabular = true,
  truncate = false,
  className,
}: BidiTextProps) {
  return (
    <span
      className={cn(
        'bidi-ltr',
        tabular && 'tabular-nums',
        truncate && 'max-w-full truncate align-bottom',
        className,
      )}
    >
      {children}
    </span>
  );
}
