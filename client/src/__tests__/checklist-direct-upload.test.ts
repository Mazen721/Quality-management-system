import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  openChecklistFile,
  openChecklistVersionFile,
  uploadChecklistFile,
} from '@/features/checklist/checklist.api';

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify({ success: true, data }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function errorResponse(status: number, messageAr: string): Response {
  return new Response(
    JSON.stringify({
      success: false,
      error: { code: 'INTERNAL_ERROR', messageAr },
    }),
    { status, headers: { 'Content-Type': 'application/json' } },
  );
}

// Fake XHR: uploads now go through XMLHttpRequest for progress + cancel.
class FakeXHR {
  static instances: FakeXHR[] = [];
  upload: { onprogress: ((e: ProgressEvent) => void) | null } = {
    onprogress: null,
  };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  status = 200;
  responseText = JSON.stringify({
    success: true,
    data: { id: 's1', status: 'WAITING_REVIEW' },
  });
  url = '';
  body: FormData | null = null;
  headers: Record<string, string> = {};
  open(_method: string, url: string): void {
    this.url = url;
  }
  setRequestHeader(name: string, value: string): void {
    this.headers[name] = value;
  }
  send(body: FormData): void {
    this.body = body;
    FakeXHR.instances.push(this);
    this.upload.onprogress?.({
      lengthComputable: true,
      loaded: 50,
      total: 100,
    } as ProgressEvent);
    queueMicrotask(() => this.onload?.());
  }
  abort(): void {
    this.onabort?.();
  }
}

function installFakeXHR(): typeof FakeXHR {
  FakeXHR.instances = [];
  vi.stubGlobal('XMLHttpRequest', FakeXHR);
  return FakeXHR;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('checklist direct-to-Cloudinary upload (client)', () => {
  it('sends bytes browser → Cloudinary, then completes via the API', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input, init) => {
        const url = String(input);
        calls.push({ url, init });
        if (url.endsWith('/direct-upload-intent')) {
          return jsonResponse(
            {
              uploadUrl:
                'https://api.cloudinary.com/v1_1/fake/video/upload',
              storageKey:
                'cloudinary:authenticated:video:mnu-quality/checklist/s1/direct-a.mp4',
              fields: {
                api_key: 'fake-key',
                public_id: 'mnu-quality/checklist/s1/direct-a',
                signature: 'signed',
                timestamp: '123',
                type: 'authenticated',
              },
              expiresAt: new Date(Date.now() + 3600_000).toISOString(),
            },
            201,
          );
        }
        if (url.includes('api.cloudinary.com')) {
          return jsonResponse({ public_id: 'x' });
        }
        if (url.endsWith('/direct-upload-complete')) {
          return jsonResponse(
            { id: 's1', status: 'WAITING_REVIEW' },
            201,
          );
        }
        throw new Error(`Unexpected fetch: ${url}`);
      },
    );

    const xhr = installFakeXHR();
    const progress: number[] = [];
    const file = new File(['fake-mp4-bytes'], 'evacuation.mp4', {
      type: 'video/mp4',
    });
    const result = await uploadChecklistFile('s1', file, undefined, {
      onProgress: (percent) => progress.push(percent),
    });
    expect(result.status).toBe('WAITING_REVIEW');
    expect(calls.map((c) => c.url)).toEqual([
      expect.stringContaining('/direct-upload-intent'),
      expect.stringContaining('/direct-upload-complete'),
    ]);
    expect(xhr.instances).toHaveLength(1);
    expect(xhr.instances[0].url).toBe(
      'https://api.cloudinary.com/v1_1/fake/video/upload',
    );
    expect(progress).toContain(50);
    const cloudinaryForm = xhr.instances[0].body as FormData;
    expect(cloudinaryForm.get('signature')).toBe('signed');
    expect(cloudinaryForm.get('file')).toBeInstanceOf(File);
    // The multipart API upload endpoint is never touched.
    expect(calls.some((c) => c.url.endsWith('/slots/s1/upload'))).toBe(false);
  });

  it('falls back to multipart when direct upload is not enabled (local driver)', async () => {
    const urls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      urls.push(url);
      if (url.endsWith('/direct-upload-intent')) {
        return errorResponse(501, 'الرفع المباشر غير مفعّل');
      }
      if (url.endsWith('/upload')) {
        return jsonResponse({ id: 's1', status: 'WAITING_REVIEW' }, 201);
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    const xhr = installFakeXHR();
    const file = new File(['%PDF-1.4'], 'doc.pdf', {
      type: 'application/pdf',
    });
    const result = await uploadChecklistFile('s1', file);
    expect(result.status).toBe('WAITING_REVIEW');
    expect(urls).toHaveLength(1);
    expect(xhr.instances[0].url).toContain('/slots/s1/upload');
  });

  it('rejects >4.5MB with a clear Arabic error before Cloudinary is configured', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/direct-upload-intent')) {
        return errorResponse(
          501,
          'Cloudinary لسه مش مضبوط على السيرفر: الملفات الصغيرة هتترفع مؤقتًا',
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    const big = new File([new Uint8Array(5_000_000)], 'evacuation.mp4', {
      type: 'video/mp4',
    });
    await expect(uploadChecklistFile('s1', big)).rejects.toMatchObject({
      status: 413,
      messageAr: expect.stringContaining('Cloudinary'),
    });
  });

  it('passes the optional noteAr through direct-upload intent and complete', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      calls.push({ url, init });
      if (url.endsWith('/direct-upload-intent')) {
        return jsonResponse(
          {
            uploadUrl: 'https://api.cloudinary.com/v1_1/fake/raw/upload',
            storageKey: 'cloudinary:authenticated:raw:mnu-quality/checklist/s1/doc',
            fields: { signature: 'signed', file: 'ignored' },
            expiresAt: new Date(Date.now() + 3600_000).toISOString(),
          },
          201,
        );
      }
      if (url.includes('api.cloudinary.com')) {
        return jsonResponse({ public_id: 'x' });
      }
      if (url.endsWith('/direct-upload-complete')) {
        return jsonResponse({ id: 's1', status: 'WAITING_REVIEW' }, 201);
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    const file = new File(['%PDF-1.4'], 'doc.pdf', {
      type: 'application/pdf',
    });
    installFakeXHR();
    await uploadChecklistFile('s1', file, '  نسخة محدثة بعد المراجعة  ');

    const intentCall = calls.find((c) =>
      c.url.endsWith('/direct-upload-intent'),
    );
    const completeCall = calls.find((c) =>
      c.url.endsWith('/direct-upload-complete'),
    );
    expect(JSON.parse(String(intentCall?.init?.body))).toMatchObject({
      originalFilename: 'doc.pdf',
      noteAr: 'نسخة محدثة بعد المراجعة',
    });
    expect(JSON.parse(String(completeCall?.init?.body))).toMatchObject({
      storageKey: 'cloudinary:authenticated:raw:mnu-quality/checklist/s1/doc',
      noteAr: 'نسخة محدثة بعد المراجعة',
    });
  });

  it('passes noteAr in the multipart fallback form field', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/direct-upload-intent')) {
        return errorResponse(501, 'الرفع المباشر غير مفعّل');
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    const xhr = installFakeXHR();

    const file = new File(['%PDF-1.4'], 'doc.pdf', {
      type: 'application/pdf',
    });
    await uploadChecklistFile('s1', file, 'ملاحظة الرفع');

    expect(xhr.instances[0].body).toBeInstanceOf(FormData);
    expect(xhr.instances[0].body?.get('noteAr')).toBe('ملاحظة الرفع');
  });

  it('cancelling an upload rejects with a clear Arabic message', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/direct-upload-intent')) {
        return errorResponse(501, 'الرفع المباشر غير مفعّل');
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    installFakeXHR();
    const controller = new AbortController();
    controller.abort();
    const file = new File(['%PDF-1.4'], 'doc.pdf', {
      type: 'application/pdf',
    });
    await expect(
      uploadChecklistFile('s1', file, undefined, {
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ messageAr: 'تم إلغاء الرفع.' });
  });

  it('opens Cloudinary files via the signed file-url', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/file-url')) {
        return jsonResponse({
          url: 'https://res.cloudinary.com/fake/signed/file.pdf',
          expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    const open = vi
      .spyOn(window, 'open')
      .mockImplementation(() => null);
    await openChecklistFile('s1');
    expect(open).toHaveBeenCalledWith(
      'https://res.cloudinary.com/fake/signed/file.pdf',
      '_blank',
      'noopener',
    );
  });

  it('opens a historical version via /versions/:versionNumber/file-url', async () => {
    const urls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      urls.push(url);
      if (url.endsWith('/checklist/slots/s1/versions/2/file-url')) {
        return jsonResponse({
          url: 'https://res.cloudinary.com/fake/signed/v2.pdf',
          expiresAt: null,
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    const open = vi
      .spyOn(window, 'open')
      .mockImplementation(() => null);

    await openChecklistVersionFile('s1', 2);

    expect(urls).toEqual([
      expect.stringContaining('/checklist/slots/s1/versions/2/file-url'),
    ]);
    expect(open).toHaveBeenCalledWith(
      'https://res.cloudinary.com/fake/signed/v2.pdf',
      '_blank',
      'noopener',
    );
  });

  it('falls back to the historical version file endpoint when file-url is unavailable', async () => {
    const urls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      urls.push(url);
      if (url.endsWith('/checklist/slots/s1/versions/1/file-url')) {
        return errorResponse(404, 'غير متاح');
      }
      if (url.endsWith('/checklist/slots/s1/versions/1/file')) {
        return new Response(new Blob(['%PDF-1.4']), {
          status: 200,
          headers: { 'Content-Type': 'application/pdf' },
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    const createObjectUrl = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:history-v1');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const open = vi
      .spyOn(window, 'open')
      .mockImplementation(() => null);

    await openChecklistVersionFile('s1', 1);

    expect(urls).toEqual([
      expect.stringContaining('/checklist/slots/s1/versions/1/file-url'),
      expect.stringContaining('/checklist/slots/s1/versions/1/file'),
    ]);
    expect(createObjectUrl).toHaveBeenCalled();
    expect(open).toHaveBeenCalledWith(
      'blob:history-v1',
      '_blank',
      'noopener',
    );
  });
});
