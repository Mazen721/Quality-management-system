import {
  API_ERROR_CODES,
  type CreateTrainingCourseInput,
  type CreateTrainingEvaluationInput,
  type TrainingAttachmentKind,
  type TrainingCourseDto,
  type TrainingDirectUploadIntentDto,
  type TrainingListDto,
  type TrainingListFilter,
  type UpdateTrainingCourseInput,
} from '@qms/shared';
import {
  ApiClientError,
  apiFetchBlob,
  apiRequest,
  type ApiPaginationMeta,
} from '@/lib/api-client';

export interface TrainingListResponse {
  data: TrainingListDto;
  meta?: ApiPaginationMeta;
}

export async function fetchTrainingCourses(
  filter: TrainingListFilter,
  page = 1,
): Promise<TrainingListResponse> {
  const res = await apiRequest<TrainingListDto>(
    `/training/courses?filter=${filter}&page=${page}`,
  );
  return { data: res.data, meta: res.meta };
}

export async function fetchTrainingCourse(
  courseId: string,
): Promise<TrainingCourseDto> {
  const res = await apiRequest<TrainingCourseDto>(
    `/training/courses/${courseId}`,
  );
  return res.data;
}

export async function createTrainingCourse(
  input: CreateTrainingCourseInput,
): Promise<TrainingCourseDto> {
  const res = await apiRequest<TrainingCourseDto>('/training/courses', {
    method: 'POST',
    body: input,
  });
  return res.data;
}

export async function updateTrainingCourse(
  courseId: string,
  input: UpdateTrainingCourseInput,
): Promise<TrainingCourseDto> {
  const res = await apiRequest<TrainingCourseDto>(
    `/training/courses/${courseId}`,
    { method: 'PATCH', body: input },
  );
  return res.data;
}

export async function publishTrainingCourse(
  courseId: string,
): Promise<TrainingCourseDto> {
  const res = await apiRequest<TrainingCourseDto>(
    `/training/courses/${courseId}/publish`,
    { method: 'POST', body: {} },
  );
  return res.data;
}

export async function unpublishTrainingCourse(
  courseId: string,
): Promise<TrainingCourseDto> {
  const res = await apiRequest<TrainingCourseDto>(
    `/training/courses/${courseId}/unpublish`,
    { method: 'POST', body: {} },
  );
  return res.data;
}

export async function deleteTrainingCourse(courseId: string): Promise<void> {
  await apiRequest(`/training/courses/${courseId}`, { method: 'DELETE' });
}

export async function evaluateTrainingCourse(
  courseId: string,
  input: CreateTrainingEvaluationInput,
): Promise<TrainingCourseDto> {
  const res = await apiRequest<TrainingCourseDto>(
    `/training/courses/${courseId}/evaluations`,
    { method: 'POST', body: input },
  );
  return res.data;
}

async function uploadAttachmentMultipart(
  courseId: string,
  kind: TrainingAttachmentKind,
  file: File,
): Promise<TrainingCourseDto> {
  const form = new FormData();
  form.append('kind', kind);
  form.append('file', file);
  const res = await apiRequest<TrainingCourseDto>(
    `/training/courses/${courseId}/attachments`,
    { method: 'POST', body: form },
  );
  return res.data;
}

/**
 * Same upload path as checklist files: signed direct-to-Cloudinary upload
 * when available (bypasses the Vercel body cap), multipart fallback locally.
 */
export async function uploadTrainingAttachment(
  courseId: string,
  kind: TrainingAttachmentKind,
  file: File,
): Promise<TrainingCourseDto> {
  let intent: TrainingDirectUploadIntentDto;
  try {
    const res = await apiRequest<TrainingDirectUploadIntentDto>(
      `/training/courses/${courseId}/attachments/direct-upload-intent`,
      {
        method: 'POST',
        body: { kind, originalFilename: file.name, byteSize: file.size },
      },
    );
    intent = res.data;
  } catch (err) {
    if (err instanceof ApiClientError && err.status === 501) {
      if (err.messageAr.includes('Cloudinary') && file.size > 4_500_000) {
        throw new ApiClientError({
          status: 413,
          code: API_ERROR_CODES.FILE_CONSTRAINT_VIOLATION,
          messageAr:
            'الملف أكبر من 4.5 ميجابايت، وCloudinary لسه مش مضبوط على السيرفر، فالرفع مش هيعدي دلوقتي. جرّب ملف أصغر، أو استنى لحد ما مفاتيح Cloudinary تتضاف.',
        });
      }
      return uploadAttachmentMultipart(courseId, kind, file);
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

  const completed = await apiRequest<TrainingCourseDto>(
    `/training/courses/${courseId}/attachments/direct-upload-complete`,
    {
      method: 'POST',
      body: {
        kind,
        storageKey: intent.storageKey,
        originalFilename: file.name,
        byteSize: file.size,
      },
    },
  );
  return completed.data;
}

export async function deleteTrainingAttachment(
  courseId: string,
  attachmentId: string,
): Promise<TrainingCourseDto> {
  const res = await apiRequest<TrainingCourseDto>(
    `/training/courses/${courseId}/attachments/${attachmentId}`,
    { method: 'DELETE' },
  );
  return res.data;
}

export async function openTrainingAttachment(
  courseId: string,
  attachmentId: string,
): Promise<void> {
  try {
    const res = await apiRequest<{ url: string | null }>(
      `/training/courses/${courseId}/attachments/${attachmentId}/file-url`,
    );
    if (res.data.url) {
      window.open(res.data.url, '_blank', 'noopener');
      return;
    }
  } catch {
    // Fall through to the blob path, which surfaces its own Arabic error.
  }
  const blob = await apiFetchBlob(
    `/training/courses/${courseId}/attachments/${attachmentId}/file`,
  );
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
