import { fileTypeFromBuffer } from 'file-type';
import {
  ALLOWED_FILE_FORMATS,
  ALLOWED_MAX_FILE_SIZE_MB,
  API_ERROR_CODES,
  type AllowedFileFormat,
} from '@qms/shared';
import { AppError } from '../../utils/app-error.js';

export interface ValidatedFileInfo {
  fileFormat: AllowedFileFormat;
  extension: 'pdf' | 'docx' | 'xlsx';
  mimeType: string;
  byteSize: number;
}

const CANONICAL_FILE_META: Record<
  AllowedFileFormat,
  { extension: 'pdf' | 'docx' | 'xlsx'; mimeType: string }
> = {
  [ALLOWED_FILE_FORMATS.PDF]: {
    extension: 'pdf',
    mimeType: 'application/pdf',
  },
  [ALLOWED_FILE_FORMATS.DOCX]: {
    extension: 'docx',
    mimeType:
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  [ALLOWED_FILE_FORMATS.XLSX]: {
    extension: 'xlsx',
    mimeType:
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
};

const PDF_MAGIC = Buffer.from('%PDF-', 'ascii');
const ZIP_LOCAL_HEADER_SIG = 0x04034b50;
const ZIP_CENTRAL_HEADER_SIG = 0x02014b50;
const ZIP_EOCD_SIG = 0x06054b50;

function readCentralDirectoryNames(buffer: Buffer): string[] {
  const minOffset = Math.max(0, buffer.length - 65557);
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= minOffset; i -= 1) {
    if (buffer.readUInt32LE(i) === ZIP_EOCD_SIG) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) return [];

  const cdSize = buffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
  const cdEnd = Math.min(buffer.length, cdOffset + cdSize);
  const names: string[] = [];
  let cursor = cdOffset;

  while (cursor + 46 <= cdEnd && buffer.readUInt32LE(cursor) === ZIP_CENTRAL_HEADER_SIG) {
    const nameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const nameStart = cursor + 46;
    const nameEnd = nameStart + nameLen;
    if (nameEnd > buffer.length) break;

    names.push(buffer.subarray(nameStart, nameEnd).toString('utf8'));
    cursor = nameEnd + extraLen + commentLen;
  }
  return names;
}

function readLocalHeaderNames(buffer: Buffer): string[] {
  const names: string[] = [];
  let offset = 0;

  while (offset + 30 <= buffer.length && buffer.readUInt32LE(offset) === ZIP_LOCAL_HEADER_SIG) {
    const compressedSize = buffer.readUInt32LE(offset + 18);
    const nameLen = buffer.readUInt16LE(offset + 26);
    const extraLen = buffer.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const nameEnd = nameStart + nameLen;
    if (nameEnd > buffer.length) break;

    names.push(buffer.subarray(nameStart, nameEnd).toString('utf8'));
    offset = nameEnd + extraLen + compressedSize;
  }
  return names;
}

function extractZipEntryNames(buffer: Buffer): string[] {
  const centralNames = readCentralDirectoryNames(buffer);
  return centralNames.length > 0 ? centralNames : readLocalHeaderNames(buffer);
}

function detectOoxmlFormat(buffer: Buffer): AllowedFileFormat | null {
  const entries = extractZipEntryNames(buffer);
  if (!entries.includes('[Content_Types].xml')) {
    return null;
  }
  if (entries.some((entry) => entry.startsWith('word/'))) {
    return ALLOWED_FILE_FORMATS.DOCX;
  }
  if (entries.some((entry) => entry.startsWith('xl/'))) {
    return ALLOWED_FILE_FORMATS.XLSX;
  }
  return null;
}

async function detectFormatFromMagicBytes(
  buffer: Buffer,
): Promise<AllowedFileFormat | null> {
  if (
    buffer.length >= PDF_MAGIC.length &&
    buffer.subarray(0, PDF_MAGIC.length).equals(PDF_MAGIC)
  ) {
    return ALLOWED_FILE_FORMATS.PDF;
  }

  const detected = await fileTypeFromBuffer(buffer);
  if (detected?.ext === 'pdf') {
    return ALLOWED_FILE_FORMATS.PDF;
  }

  const isZipLike =
    detected?.ext === 'zip' ||
    detected?.ext === 'docx' ||
    detected?.ext === 'xlsx' ||
    (buffer.length >= 4 && buffer.readUInt32LE(0) === ZIP_LOCAL_HEADER_SIG);

  if (isZipLike) {
    return detectOoxmlFormat(buffer);
  }

  return null;
}

export async function validateUploadedFileBuffer(params: {
  buffer: Buffer;
  originalFilename: string;
  allowedFormats: readonly AllowedFileFormat[];
  maxFileSizeMb: number;
}): Promise<ValidatedFileInfo> {
  const { buffer, allowedFormats, maxFileSizeMb } = params;

  if (buffer.byteLength === 0) {
    throw new AppError({
      statusCode: 400,
      code: API_ERROR_CODES.FILE_CONSTRAINT_VIOLATION,
      messageAr: 'الملف المرفق فارغ ولا يحتوي على بيانات.',
    });
  }

  const effectiveMaxMb = Math.min(ALLOWED_MAX_FILE_SIZE_MB, maxFileSizeMb);
  const maxBytes = effectiveMaxMb * 1024 * 1024;
  if (buffer.byteLength > maxBytes) {
    throw new AppError({
      statusCode: 400,
      code: API_ERROR_CODES.FILE_CONSTRAINT_VIOLATION,
      messageAr: `حجم الملف يتجاوز الحد الأقصى المسموح (${effectiveMaxMb} ميجابايت).`,
    });
  }

  const detectedFormat = await detectFormatFromMagicBytes(buffer);
  if (!detectedFormat) {
    throw new AppError({
      statusCode: 400,
      code: API_ERROR_CODES.FILE_CONSTRAINT_VIOLATION,
      messageAr:
        'تعذر التحقق من صيغة الملف الفعلية؛ الصيغ المعتمدة هي PDF وDOCX وXLSX فقط.',
    });
  }

  if (!allowedFormats.includes(detectedFormat)) {
    throw new AppError({
      statusCode: 400,
      code: API_ERROR_CODES.FILE_CONSTRAINT_VIOLATION,
      messageAr: `صيغة الملف (${detectedFormat}) غير مسموحة لهذا الحدث؛ الصيغ المسموحة: ${allowedFormats.join('، ')}.`,
    });
  }

  const meta = CANONICAL_FILE_META[detectedFormat];
  return {
    fileFormat: detectedFormat,
    extension: meta.extension,
    mimeType: meta.mimeType,
    byteSize: buffer.byteLength,
  };
}
