import { useState } from 'react';
import { cn } from '@/lib/cn';

const logoModules = import.meta.glob<{ default: string }>(
  '/src/assets/mnu-logo.webp',
  { eager: true },
);
const DEFAULT_LOGO_SRC =
  Object.values(logoModules)[0]?.default ?? null;

export type BrandLogoSize = 'mobile' | 'desktop' | 'auth';

const SIZE_CLASSES: Record<BrandLogoSize, string> = {
  mobile: 'h-8 min-w-8',
  desktop: 'h-10 min-w-10',
  auth: 'h-14 min-w-14',
};

const IMG_HEIGHT_CLASSES: Record<BrandLogoSize, string> = {
  mobile: 'h-8',
  desktop: 'h-10',
  auth: 'h-14',
};

export interface BrandLogoSlotProps {
  size?: BrandLogoSize;
  src?: string | null;
  className?: string;
}

/**
 * Renders the canonical MNU logo if available and readable; otherwise preserves
 * an empty layout slot with zero invented fallback icons or monograms (DESIGN.md §2.2).
 */
export function BrandLogoSlot({
  size = 'desktop',
  src = DEFAULT_LOGO_SRC,
  className,
}: BrandLogoSlotProps) {
  const [hasError, setHasError] = useState(false);

  return (
    <div
      className={cn(
        'brand-logo-slot inline-flex shrink-0 items-center justify-center',
        SIZE_CLASSES[size],
        className,
      )}
    >
      {src && !hasError ? (
        <img
          src={src}
          alt="شعار جامعة المنصورة الأهلية"
          width={160}
          height={160}
          decoding="async"
          className={cn(
            'w-auto object-contain select-none',
            IMG_HEIGHT_CLASSES[size],
          )}
          onError={() => setHasError(true)}
        />
      ) : null}
    </div>
  );
}
