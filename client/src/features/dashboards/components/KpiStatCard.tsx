import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/cn';

export type KpiCardAccent = 'navy' | 'gold' | 'success' | 'danger';

export interface KpiStatCardProps {
  labelAr: string;
  value: string | number;
  icon: LucideIcon;
  sublabelAr?: string;
  accent?: KpiCardAccent;
  className?: string;
}

const ACCENT_BORDER_CLASSES: Record<KpiCardAccent, string> = {
  navy: 'border-s-4 border-s-navy',
  gold: 'border-s-4 border-s-gold',
  success: 'border-s-4 border-s-[#15803d]',
  danger: 'border-s-4 border-s-[#b91c1c]',
};

const ICON_WELL_CLASSES: Record<KpiCardAccent, string> = {
  navy: 'bg-navy-tint text-navy',
  gold: 'bg-gold-tint text-navy-dark',
  success: 'bg-[#dcfce7] text-[#14532d]',
  danger: 'bg-[#fee2e2] text-[#7f1d1d]',
};

export function KpiStatCard({
  labelAr,
  value,
  icon: Icon,
  sublabelAr,
  accent = 'navy',
  className,
}: KpiStatCardProps) {
  return (
    <div
      className={cn(
        'qms-card flex items-start justify-between gap-3 p-4 lg:p-5',
        ACCENT_BORDER_CLASSES[accent],
        className,
      )}
    >
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold text-[#475569] sm:text-sm">
          {labelAr}
        </p>
        <p className="tabular-nums mt-1.5 text-2xl font-extrabold leading-tight text-navy-dark lg:text-[1.875rem]">
          {value}
        </p>
        {sublabelAr ? (
          <p className="mt-1 text-xs font-medium text-[#475569]">
            {sublabelAr}
          </p>
        ) : null}
      </div>
      <div
        className={cn(
          'flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px]',
          ICON_WELL_CLASSES[accent],
        )}
      >
        <Icon className="h-5 w-5" aria-hidden="true" />
      </div>
    </div>
  );
}
