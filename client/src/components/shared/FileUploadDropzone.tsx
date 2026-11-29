import { useId, useState, type ChangeEvent, type DragEvent } from 'react';
import { AlertCircle, RefreshCw, Trash2, UploadCloud, X } from 'lucide-react';
import {
  ALLOWED_FILE_FORMAT_LABELS,
  ALLOWED_MAX_FILE_SIZE_MB,
  type AllowedFileFormat,
} from '@qms/shared';
import { BidiText } from '@/components/shared/BidiText';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';

export interface FileUploadDropzoneProps {
  allowedFormats: readonly AllowedFileFormat[];
  maxFileSizeMb?: number;
  selectedFile: File | null;
  onSelectFile: (file: File | null) => void;
  uploading?: boolean;
  uploadProgress?: number;
  onCancelUpload?: () => void;
  externalErrorAr?: string | null;
  disabled?: boolean;
}

const FORMAT_TO_ACCEPT: Record<AllowedFileFormat, string> = {
  PDF: '.pdf,application/pdf',
  DOCX: '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  XLSX: '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

const EXT_BADGE_STYLES: Record<
  AllowedFileFormat,
  { bg: string; text: string }
> = {
  PDF: { bg: '#fee2e2', text: '#991b1b' },
  DOCX: { bg: '#eaf0f6', text: '#122f4a' },
  XLSX: { bg: '#dcfce7', text: '#14532d' },
};

function formatFileSizeAr(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} بايت`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} كيلوبايت`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} ميجابايت`;
}

function detectExtensionFormat(filename: string): AllowedFileFormat | null {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.pdf')) return 'PDF';
  if (lower.endsWith('.docx')) return 'DOCX';
  if (lower.endsWith('.xlsx')) return 'XLSX';
  return null;
}

export function FileUploadDropzone({
  allowedFormats,
  maxFileSizeMb = ALLOWED_MAX_FILE_SIZE_MB,
  selectedFile,
  onSelectFile,
  uploading = false,
  uploadProgress = 0,
  onCancelUpload,
  externalErrorAr = null,
  disabled = false,
}: FileUploadDropzoneProps) {
  const inputId = useId();
  const [isDragActive, setIsDragActive] = useState(false);
  const [localErrorAr, setLocalErrorAr] = useState<string | null>(null);

  const effectiveMaxMb = Math.min(ALLOWED_MAX_FILE_SIZE_MB, maxFileSizeMb);
  const displayErrorAr = externalErrorAr ?? localErrorAr;
  const acceptString = allowedFormats
    .map((fmt) => FORMAT_TO_ACCEPT[fmt])
    .join(',');

  const validateAndPickFile = (file: File | undefined) => {
    if (!file || disabled || uploading) return;
    setLocalErrorAr(null);

    if (file.size === 0) {
      setLocalErrorAr('الملف المختار فارغ ولا يحتوي على بيانات.');
      onSelectFile(null);
      return;
    }

    if (file.size > effectiveMaxMb * 1024 * 1024) {
      setLocalErrorAr(
        `حجم الملف يتجاوز الحد المسموح (${effectiveMaxMb} ميجابايت).`,
      );
      onSelectFile(null);
      return;
    }

    const detected = detectExtensionFormat(file.name);
    if (!detected || !allowedFormats.includes(detected)) {
      setLocalErrorAr(
        `صيغة الملف غير مدعومة؛ الصيغ المسموحة لهذا الحدث: ${allowedFormats.map((f) => ALLOWED_FILE_FORMAT_LABELS[f]).join('، ')}.`,
      );
      onSelectFile(null);
      return;
    }

    onSelectFile(file);
  };

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    validateAndPickFile(file);
    event.target.value = '';
  };

  const handleDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setIsDragActive(false);
    validateAndPickFile(event.dataTransfer.files?.[0]);
  };

  const selectedFormat = selectedFile
    ? (detectExtensionFormat(selectedFile.name) ?? 'PDF')
    : 'PDF';
  const extStyle = EXT_BADGE_STYLES[selectedFormat];

  return (
    <div className="space-y-3">
      <label
        htmlFor={inputId}
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled && !uploading) setIsDragActive(true);
        }}
        onDragLeave={() => setIsDragActive(false)}
        onDrop={handleDrop}
        className={cn(
          'flex cursor-pointer flex-col items-center justify-center rounded-[14px] border-2 px-3.5 py-5 text-center transition-colors md:px-5 md:py-7',
          displayErrorAr
            ? 'border-solid border-[#dc2626] bg-[#fef2f2]'
            : isDragActive
              ? 'border-solid border-gold bg-[#fcf6e3]'
              : 'border-dashed border-[#cbd5e1] bg-surface-muted hover:border-navy',
          (disabled || uploading) && 'pointer-events-none opacity-70',
        )}
      >
        <input
          id={inputId}
          type="file"
          accept={acceptString}
          disabled={disabled || uploading}
          onChange={handleInputChange}
          className="sr-only"
        />

        <span className="mb-2.5 flex h-11 w-11 items-center justify-center rounded-full bg-navy-tint text-navy">
          <UploadCloud className="h-5 w-5" aria-hidden="true" />
        </span>

        <span className="text-[0.9375rem] font-bold text-navy-dark">
          اسحب الملف وأفلته هنا، أو اضغط للاختيار من جهازك
        </span>

        <span className="mt-1 text-[0.8125rem] text-[#64748b]">
          الصيغ المسموحة:{' '}
          <BidiText className="font-semibold text-navy">
            {allowedFormats.join(', ')}
          </BidiText>{' '}
          — الحد الأقصى{' '}
          <span className="tabular-nums font-semibold text-navy">
            {effectiveMaxMb}
          </span>{' '}
          ميجابايت
        </span>
      </label>

      {displayErrorAr ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#fca5a5] bg-[#fee2e2] px-3.5 py-2.5 text-sm text-[#7f1d1d]"
        >
          <div className="flex items-start gap-2">
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>{displayErrorAr}</span>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setLocalErrorAr(null)}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>إعادة المحاولة</span>
          </Button>
        </div>
      ) : null}

      {uploading && selectedFile ? (
        <div className="rounded-[10px] border border-[#e2e8f0] bg-white p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <BidiText className="block truncate text-sm font-semibold text-navy-dark">
                {selectedFile.name}
              </BidiText>
              <span className="text-xs tabular-nums text-[#64748b]">
                جاري الرفع... {Math.round(uploadProgress)}%
              </span>
            </div>
            {onCancelUpload ? (
              <button
                type="button"
                aria-label="إلغاء الرفع"
                onClick={onCancelUpload}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] text-[#475569] hover:bg-canvas"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#e2e8f0]">
            <div
              className="h-full rounded-full bg-navy transition-all duration-150"
              style={{
                width: `${Math.min(100, Math.max(4, uploadProgress))}%`,
              }}
            />
          </div>
        </div>
      ) : selectedFile ? (
        <div className="flex items-center gap-2.5 rounded-[10px] border border-[#e2e8f0] bg-white px-3 py-2.5">
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] text-[0.6875rem] font-bold"
            style={{ backgroundColor: extStyle.bg, color: extStyle.text }}
          >
            {selectedFormat}
          </span>

          <div className="min-w-0 flex-1">
            <BidiText className="block truncate text-sm font-semibold text-navy-dark">
              {selectedFile.name}
            </BidiText>
            <span className="text-xs tabular-nums text-[#64748b]">
              {formatFileSizeAr(selectedFile.size)}
            </span>
          </div>

          <button
            type="button"
            aria-label="إزالة الملف المختار"
            disabled={disabled}
            onClick={() => {
              setLocalErrorAr(null);
              onSelectFile(null);
            }}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] text-[#b91c1c] hover:bg-[#fee2e2]"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </div>
  );
}
