import type { LucideIcon } from 'lucide-react';
import { FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';

export interface EmptyStateCardProps {
  titleAr: string;
  descriptionAr?: string;
  actionLabelAr?: string;
  onAction?: () => void;
  icon?: LucideIcon;
  className?: string;
}

export function EmptyStateCard({
  titleAr,
  descriptionAr,
  actionLabelAr,
  onAction,
  icon: Icon = FileText,
  className,
}: EmptyStateCardProps) {
  return (
    <div
      className={cn(
        'qms-card flex flex-col items-center justify-center px-5 py-10 text-center',
        className,
      )}
    >
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-navy-tint text-navy">
        <Icon className="h-6 w-6" aria-hidden="true" />
      </div>
      <h3 className="text-base font-semibold text-navy-dark">{titleAr}</h3>
      {descriptionAr ? (
        <p className="mt-1.5 max-w-md text-sm text-[#475569]">
          {descriptionAr}
        </p>
      ) : null}
      {actionLabelAr && onAction ? (
        <Button type="button" onClick={onAction} className="mt-5">
          {actionLabelAr}
        </Button>
      ) : null}
    </div>
  );
}
