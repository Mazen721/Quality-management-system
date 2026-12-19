import {
  API_ERROR_CODES,
  type AddChecklistItemInput,
  type ChecklistDirectUploadIntentDto,
  type ChecklistItemEditResultDto,
  type ChecklistItemScope,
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
  getAccessToken,
  getApiBaseUrl,
} from '@/lib/api-client';
import { triggerBlobDownload } from '@/lib/download';

export interface UploadProgressOptions {
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}

/** XHR upload with real progress + cancellation (fetch cannot report it). */
function uploadWithProgress(
  url: string,
  form: FormData,
  options: UploadProgressOptions,
  headers: Record<string, string> = {},
): Promise<{ status: number; bodyText: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    for (const [name, value] of Object.entries(headers)) {
      xhr.setRequestHeader(name, value);
    }
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && options.onProgress) {
        options.onProgress(
          Math.min(100, Math.round((event.loaded / event.total) * 100)),
        );
      }
    };
    const onAbort = () => xhr.abort();
    if (options.signal) {
      if (options.signal.aborted) {
        reject(
          new ApiClientError({
            status: 0,
            code: API_ERROR_CODES.INTERNAL_ERROR,
            messageAr: 'تم إلغاء الرفع.',
          }),
        );
        return;
      }
      options.signal.addEventListener('abort', onAbort, { once: true });
    }
    xhr.onload = () => {
      options.signal?.removeEventListener('abort', onAbort);
      resolve({ status: xhr.status, bodyText: xhr.responseText });
    };
    xhr.onerror = () => {
      options.signal?.removeEventListener('abort', onAbort);
      reject(
        new ApiClientError({
          status: 0,
          code: API_ERROR_CODES.INTERNAL_ERROR,
          messageAr:
            'تعذر الاتصال أثناء رفع الملف؛ تأكد من الإنترنت وحاول مرة أخرى.',
        }),
      );
    };
    xhr.onabort = () => {
      options.signal?.removeEventListener('abort', onAbort);
      reject(
        new ApiClientError({
          status: 0,
          code: API_ERROR_CODES.INTERNAL_ERROR,
          messageAr: 'تم إلغاء الرفع.',
        }),
      );
    };
    xhr.send(form);
  });
}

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
  options: UploadProgressOptions = {},
): Promise<ChecklistSlotDto> {
  const form = new FormData();
  form.append('file', file);
  const normalizedNote = normalizeNoteAr(noteAr);
  if (normalizedNote) {
    form.append('noteAr', normalizedNote);
  }
  const token = getAccessToken();
  const { status, bodyText } = await uploadWithProgress(
    `${getApiBaseUrl()}/checklist/slots/${slotId}/upload`,
    form,
    options,
    token ? { Authorization: `Bearer ${token}` } : {},
  );
  let json: {
    data?: ChecklistSlotDto;
    error?: { code: ApiClientError['code']; messageAr: string };
  } = {};
  try {
    json = JSON.parse(bodyText) as typeof json;
  } catch {
    // handled below
  }
  if (status < 200 || status >= 300 || !json.data) {
    throw new ApiClientError({
      status,
      code: json.error?.code ?? API_ERROR_CODES.INTERNAL_ERROR,
      messageAr:
        json.error?.messageAr ?? 'تعذر رفع الملف، يرجى المحاولة مرة أخرى.',
    });
  }
  return json.data;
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
  options: UploadProgressOptions = {},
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
      return uploadChecklistFileMultipart(slotId, file, normalizedNote, options);
    }
    throw err;
  }

  const form = new FormData();
  for (const [name, value] of Object.entries(intent.fields)) {
    form.append(name, value);
  }
  form.append('file', file);

  const cloudinaryResponse = await uploadWithProgress(
    intent.uploadUrl,
    form,
    options,
  );
  if (cloudinaryResponse.status < 200 || cloudinaryResponse.status >= 300) {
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

export async function addChecklistItem(
  facultyId: string,
  input: AddChecklistItemInput,
): Promise<ChecklistItemEditResultDto> {
  const res = await apiRequest<ChecklistItemEditResultDto>(
    `/checklist/faculties/${facultyId}/items`,
    { method: 'POST', body: input },
  );
  return res.data;
}

export async function renameChecklistItem(
  itemId: string,
  titleAr: string,
  scope: ChecklistItemScope,
): Promise<ChecklistItemEditResultDto> {
  const res = await apiRequest<ChecklistItemEditResultDto>(
    `/checklist/items/${itemId}`,
    { method: 'PATCH', body: { titleAr, scope } },
  );
  return res.data;
}

export async function removeChecklistItem(
  itemId: string,
  scope: ChecklistItemScope,
): Promise<ChecklistItemEditResultDto> {
  const res = await apiRequest<ChecklistItemEditResultDto>(
    `/checklist/items/${itemId}/remove`,
    { method: 'POST', body: { scope } },
  );
  return res.data;
}

export async function restoreChecklistItem(
  itemId: string,
  scope: ChecklistItemScope,
): Promise<ChecklistItemEditResultDto> {
  const res = await apiRequest<ChecklistItemEditResultDto>(
    `/checklist/items/${itemId}/restore`,
    { method: 'POST', body: { scope } },
  );
  return res.data;
}

export async function setChecklistItemDeadline(
  itemId: string,
  deadlineAt: string | null,
  scope: ChecklistItemScope,
): Promise<ChecklistItemEditResultDto> {
  const res = await apiRequest<ChecklistItemEditResultDto>(
    `/checklist/items/${itemId}/deadline`,
    { method: 'PATCH', body: { deadlineAt, scope } },
  );
  return res.data;
}

/** Report / ZIP downloads go through the authenticated blob path. */
export async function downloadChecklistReport(
  facultyId: string,
  facultyNameAr: string,
  format: 'pdf' | 'xlsx',
): Promise<void> {
  const blob = await apiFetchBlob(
    `/checklist/faculties/${facultyId}/report.${format}`,
  );
  triggerBlobDownload(blob, `تقرير ملف ${facultyNameAr}.${format}`);
}

export async function downloadChecklistFilesZip(
  facultyId: string,
  facultyNameAr: string,
): Promise<void> {
  const blob = await apiFetchBlob(
    `/checklist/faculties/${facultyId}/files.zip`,
  );
  triggerBlobDownload(blob, `ملفات ${facultyNameAr}.zip`);
}
