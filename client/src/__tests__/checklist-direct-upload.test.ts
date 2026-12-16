import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  openChecklistFile,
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

afterEach(() => {
  vi.restoreAllMocks();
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

    const file = new File(['fake-mp4-bytes'], 'evacuation.mp4', {
      type: 'video/mp4',
    });
    const result = await uploadChecklistFile('s1', file);
    expect(result.status).toBe('WAITING_REVIEW');
    expect(calls.map((c) => c.url)).toEqual([
      expect.stringContaining('/direct-upload-intent'),
      'https://api.cloudinary.com/v1_1/fake/video/upload',
      expect.stringContaining('/direct-upload-complete'),
    ]);
    const cloudinaryForm = calls[1].init?.body as FormData;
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

    const file = new File(['%PDF-1.4'], 'doc.pdf', {
      type: 'application/pdf',
    });
    const result = await uploadChecklistFile('s1', file);
    expect(result.status).toBe('WAITING_REVIEW');
    expect(urls).toHaveLength(2);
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
});
