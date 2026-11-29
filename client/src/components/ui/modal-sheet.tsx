import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/cn';

export interface ModalSheetProps {
  open: boolean;
  onClose: () => void;
  titleAr: string;
  descriptionAr?: string;
  children: ReactNode;
  maxWidthClassName?: string;
}

export function ModalSheet({
  open,
  onClose,
  titleAr,
  descriptionAr,
  children,
  maxWidthClassName = 'md:max-w-[560px]',
}: ModalSheetProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={titleAr}
      className="fixed inset-0 z-50 flex items-end justify-center bg-navy-dark/55 backdrop-blur-[2px] md:items-center md:p-4"
      onClick={onClose}
    >
      <div
        className={cn(
          'flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-[18px] bg-white shadow-modal md:rounded-[18px]',
          maxWidthClassName,
        )}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#e2e8f0] px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-[1.0625rem] font-bold text-navy-dark lg:text-lg">
              {titleAr}
            </h2>
            {descriptionAr ? (
              <p className="mt-1 text-sm text-[#475569]">{descriptionAr}</p>
            ) : null}
          </div>
          <button
            type="button"
            aria-label="إغلاق النافذة"
            onClick={onClose}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] text-[#475569] transition-colors hover:bg-canvas"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div
          className="overflow-y-auto px-5 py-4"
          style={{
            paddingBottom: 'calc(20px + env(safe-area-inset-bottom, 0px))',
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
