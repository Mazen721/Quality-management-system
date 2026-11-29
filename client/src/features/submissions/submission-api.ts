import { API_ERROR_CODES, type SubmissionDetailDto } from '@qms/shared';
import {
  ApiClientError,
  apiFetchBlob,
  getAccessToken,
  getApiBaseUrl,
  refreshAccessToken,
  type ApiErrorResponse,
  type ApiSuccessResponse,
} from '@/lib/api-client';

function sendXhrUpload(params: {
  url: string;
  formData: FormData;
  token: string | null;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', params.url, true);
    xhr.withCredentials = true;
    if (params.token) {
      xhr.setRequestHeader('Authorization', `Bearer ${params.token}`);
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        params.onProgress?.((event.loaded / event.total) * 100);
      }
    };

    const abortHandler = () => {
      xhr.abort();
      reject(
        new ApiClientError({
          status: 0,
          code: API_ERROR_CODES.VALIDATION_ERROR,
          messageAr: 'تم إلغاء عملية رفع الملف.',
        }),
      );
    };

    if (params.signal) {
      if (params.signal.aborted) {
        abortHandler();
        return;
      }
      params.signal.addEventListener('abort', abortHandler, { once: true });
    }

    xhr.onload = () => {
      params.signal?.removeEventListener('abort', abortHandler);
      resolve({ status: xhr.status, text: xhr.responseText });
    };

    xhr.onerror = () => {
      params.signal?.removeEventListener('abort', abortHandler);
      reject(
        new ApiClientError({
          status: 0,
          code: API_ERROR_CODES.INTERNAL_ERROR,
          messageAr: 'تعذر الاتصال بالخادم أثناء رفع الملف.',
        }),
      );
    };

    xhr.send(params.formData);
  });
}

export async function uploadSubmissionVersion(params: {
  submissionId: string;
  file: File;
  uploadNoteAr?: string;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}): Promise<SubmissionDetailDto> {
  const formData = new FormData();
  formData.append('file', params.file);
  if (params.uploadNoteAr && params.uploadNoteAr.trim()) {
    formData.append('uploadNoteAr', params.uploadNoteAr.trim());
  }

  const url = `${getApiBaseUrl()}/submissions/${params.submissionId}/versions`;
  let response = await sendXhrUpload({
    url,
    formData,
    token: getAccessToken(),
    onProgress: params.onProgress,
    signal: params.signal,
  });

  if (response.status === 401) {
    const newToken = await refreshAccessToken();
    if (newToken) {
      response = await sendXhrUpload({
        url,
        formData,
        token: newToken,
        onProgress: params.onProgress,
        signal: params.signal,
      });
    }
  }

  if (response.status < 200 || response.status >= 300) {
    try {
      const parsed = JSON.parse(response.text) as Partial<ApiErrorResponse>;
      if (parsed.error) {
        throw new ApiClientError({
          status: response.status,
          code: parsed.error.code,
          messageAr: parsed.error.messageAr,
          fieldErrors: parsed.error.fieldErrors,
        });
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        throw err;
      }
    }
    throw new ApiClientError({
      status: response.status,
      code: API_ERROR_CODES.INTERNAL_ERROR,
      messageAr: 'تعذر رفع إصدار الوثيقة، يرجى المحاولة مرة أخرى.',
    });
  }

  const success = JSON.parse(
    response.text,
  ) as ApiSuccessResponse<SubmissionDetailDto>;
  return success.data;
}

export async function openSubmissionVersionFile(params: {
  submissionId: string;
  versionNumber: number;
  filename: string;
  mode: 'inline' | 'attachment';
}): Promise<void> {
  const blob = await apiFetchBlob(
    `/submissions/${params.submissionId}/versions/${params.versionNumber}/download?disposition=${params.mode}`,
  );
  const blobUrl = URL.createObjectURL(blob);

  if (params.mode === 'inline') {
    window.open(blobUrl, '_blank', 'noopener,noreferrer');
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
    return;
  }

  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = params.filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 10_000);
}
