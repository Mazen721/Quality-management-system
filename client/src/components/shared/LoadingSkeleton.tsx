import { cn } from '@/lib/cn';

export interface LoadingSkeletonProps {
  variant?: 'cards' | 'rows';
  count?: number;
  className?: string;
}

export function LoadingSkeleton({
  variant = 'cards',
  count = 3,
  className,
}: LoadingSkeletonProps) {
  const items = Array.from({ length: count }, (_, idx) => idx);

  if (variant === 'rows') {
    return (
      <div
        role="status"
        aria-label="جاري تحميل البيانات"
        className={cn('qms-card divide-y divide-[#e2e8f0] overflow-hidden', className)}
      >
        {items.map((idx) => (
          <div key={idx} className="flex items-center justify-between gap-4 p-4">
            <div className="h-4 w-1/3 animate-pulse rounded bg-[#e2e8f0]" />
            <div className="h-4 w-1/4 animate-pulse rounded bg-[#f1f5f9]" />
            <div className="h-6 w-24 animate-pulse rounded-full bg-[#e2e8f0]" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-label="جاري تحميل البيانات"
      className={cn('grid gap-4 md:grid-cols-2 lg:grid-cols-3', className)}
    >
      {items.map((idx) => (
        <div key={idx} className="qms-card space-y-3 p-5">
          <div className="h-4 w-1/2 animate-pulse rounded bg-[#e2e8f0]" />
          <div className="h-7 w-1/3 animate-pulse rounded bg-[#f1f5f9]" />
          <div className="h-3 w-3/4 animate-pulse rounded bg-[#e2e8f0]" />
        </div>
      ))}
    </div>
  );
}
