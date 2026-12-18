import {
  API_ERROR_CODES,
  type ChecklistDirectUploadIntentDto,
  type ChecklistFacultyPageDto,
  type ChecklistFileUrlDto,
  type ChecklistHomeDto,
  type ChecklistSlotDto,
  type ChecklistVersionDto,
} from '@qms/shared';
import {
  ApiClientError,
  apiFetchBlob,
  apiRequest,
} from '@/lib/api-client';

export async function fetchChecklistHome(): Promise<ChecklistHomeDto> {
  const res = await apiRequest<ChecklistHomeDto>('/checklist/faculties');
  return res.data;
}

export async function fetchChecklistFacultyPage(
  facultyId: string,
): Promise<ChecklistFacultyPageDto> {
  const res = await apiRequest<ChecklistFacultyPageDto>(
    `/checklist/faculties/${facultyId}`,
  );
  return res.data;
}

function normalizeNoteAr(noteAr?: string | null): string | undefined {
  const trimmed = noteAr?.trim();
  return trimmed ? trimmed : undefined;
}

async function uploadChecklistFileMultipart(
  slotId: string,
  file: File,
  noteAr?: string,
): Promise<ChecklistSlotDto> {
  const form = new FormData();
  form.append('file', file);
  const normalizedNote = normalizeNoteAr(noteAr);
  if (normalizedNote) {
    form.append('noteAr', normalizedNote);
  }
  const res = await apiRequest<ChecklistSlotDto>(
    `/checklist/slots/${slotId}/upload`,
    { method: 'POST', body: form },
  );
  return res.data;
}

/**
 * Upload path:
 * 1. Ask the API for a signed direct-upload intent (Cloudinary deployments).
 * 2. Send the bytes browser → Cloudinary, bypassing the Vercel function's
 *    ~4.5 MB request-body limit (videos and large documents included).
 * 3. Ask the API to verify + register the stored asset.
 * On the local storage driver the intent endpoint returns 501 and we fall
 * back to the classic multipart upload through the API (dev only).
 */
export async function uploadChecklistFile(
  slotId: string,
  file: File,
  noteAr?: string,
): Promise<ChecklistSlotDto> {
  const normalizedNote = normalizeNoteAr(noteAr);
  let intent: ChecklistDirectUploadIntentDto;
  try {
    const res = await apiRequest<ChecklistDirectUploadIntentDto>(
      `/checklist/slots/${slotId}/direct-upload-intent`,
      {
        method: 'POST',
        body: {
          originalFilename: file.name,
          byteSize: file.size,
          ...(normalizedNote ? { noteAr: normalizedNote } : {}),
        },
      },
    );
    intent = res.data;
  } catch (err) {
    if (err instanceof ApiClientError && err.status === 501) {
      // Interim Vercel deploy without Cloudinary: small files upload
      // ephemerally, but anything over the function's ~4.5 MB body cap
      // cannot pass until the Cloudinary keys are added.
      if (err.messageAr.includes('Cloudinary') && file.size > 4_500_000) {
        throw new ApiClientError({
          status: 413,
          code: API_ERROR_CODES.FILE_CONSTRAINT_VIOLATION,
          messageAr:
            'الملف أكبر من 4.5 ميجابايت، وCloudinary لسه مش مضبوط على السيرفر، فالرفع مش هيعدي دلوقتي. جرّب ملف أصغر، أو استنى لحد ما مفاتيح Cloudinary تتضاف.',
        });
      }
      return uploadChecklistFileMultipart(slotId, file, normalizedNote);
    }
    throw err;
  }

  const form = new FormData();
  for (const [name, value] of Object.entries(intent.fields)) {
    form.append(name, value);
  }
  form.append('file', file);

  let cloudinaryResponse: Response;
  try {
    cloudinaryResponse = await fetch(intent.uploadUrl, {
      method: 'POST',
      body: form,
    });
  } catch {
    throw new ApiClientError({
      status: 0,
      code: API_ERROR_CODES.INTERNAL_ERROR,
      messageAr:
        'تعذر الاتصال بـ Cloudinary لرفع الملف؛ تأكد من الإنترنت وحاول مرة أخرى.',
    });
  }
  if (!cloudinaryResponse.ok) {
    throw new ApiClientError({
      status: cloudinaryResponse.status,
      code: API_ERROR_CODES.FILE_CONSTRAINT_VIOLATION,
      messageAr:
        'Cloudinary رفض رفع الملف؛ تأكد أن الصيغة والحجم ضمن المسموح ثم حاول مرة أخرى.',
    });
  }

  const completed = await apiRequest<ChecklistSlotDto>(
    `/checklist/slots/${slotId}/direct-upload-complete`,
    {
      method: 'POST',
      body: {
        storageKey: intent.storageKey,
        originalFilename: file.name,
        byteSize: file.size,
        ...(normalizedNote ? { noteAr: normalizedNote } : {}),
      },
    },
  );
  return completed.data;
}

export async function approveChecklistSlot(
  slotId: string,
  expectedVersionId?: string,
): Promise<ChecklistSlotDto> {
  const res = await apiRequest<ChecklistSlotDto>(
    `/checklist/slots/${slotId}/approve`,
    {
      method: 'POST',
      body: expectedVersionId ? { expectedVersionId } : {},
    },
  );
  return res.data;
}

export async function requestChecklistModification(
  slotId: string,
  noteAr: string,
  expectedVersionId?: string,
): Promise<ChecklistSlotDto> {
  const res = await apiRequest<ChecklistSlotDto>(
    `/checklist/slots/${slotId}/request-modification`,
    {
      method: 'POST',
      body: expectedVersionId ? { noteAr, expectedVersionId } : { noteAr },
    },
  );
  return res.data;
}

export async function fetchChecklistVersions(
  slotId: string,
): Promise<ChecklistVersionDto[]> {
  const res = await apiRequest<ChecklistVersionDto[]>(
    `/checklist/slots/${slotId}/versions`,
  );
  return res.data;
}

async function openChecklistAsset(basePath: string): Promise<void> {
  // Cloudinary files open via a short-lived signed URL (no bytes through
  // the API function, videos stream from Cloudinary). Local files fall
  // back to the authenticated blob download.
  try {
    const res = await apiRequest<ChecklistFileUrlDto>(`${basePath}/file-url`);
    if (res.data.url) {
      window.open(res.data.url, '_blank', 'noopener');
      return;
    }
  } catch {
    // Fall through to the blob path, which surfaces its own Arabic error.
  }
  const blob = await apiFetchBlob(`${basePath}/file`);
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function openChecklistFile(slotId: string): Promise<void> {
  await openChecklistAsset(`/checklist/slots/${slotId}`);
}

export async function openChecklistVersionFile(
  slotId: string,
  versionNumber: number,
): Promise<void> {
  await openChecklistAsset(
    `/checklist/slots/${slotId}/versions/${versionNumber}`,
  );
}
