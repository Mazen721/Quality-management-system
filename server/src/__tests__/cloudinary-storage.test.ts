import { createHash } from 'node:crypto';
import { Writable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import {
  CloudinaryStorageProvider,
  type CloudinaryClientLike,
} from '../providers/storage/cloudinary.provider.js';

const CONFIG = {
  cloudName: 'demo-cloud',
  apiKey: 'test-api-key',
  apiSecret: 'test-api-secret',
  folder: 'mnu-quality',
};

function fakeClient() {
  const assets = new Map<
    string,
    { bytes: Buffer; resourceType: string; format: string }
  >();
  const sign = vi.fn(
    (params: Record<string, string | number | boolean>, secret: string) =>
      createHash('sha1')
        .update(
          `${Object.entries(params)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([k, v]) => `${k}=${v}`)
            .join('&')}${secret}`,
        )
        .digest('hex'),
  );
  const client: CloudinaryClientLike = {
    config: vi.fn(),
    uploader: {
      upload_stream: (options, callback) => {
        const chunks: Buffer[] = [];
        return new Writable({
          write(chunk, _encoding, done) {
            chunks.push(Buffer.from(chunk));
            done();
          },
          final(done) {
            const data = Buffer.concat(chunks);
            const publicId = String(options.public_id);
            const resourceType = String(options.resource_type);
            const format =
              resourceType === 'video'
                ? 'mp4'
                : (publicId.split('.').pop() ?? '');
            assets.set(publicId, { bytes: data, resourceType, format });
            callback(undefined, {
              public_id: publicId,
              resource_type: resourceType,
              type: 'authenticated',
              format,
              bytes: data.byteLength,
            });
            done();
          },
        });
      },
      destroy: vi.fn(async (publicId: string) => {
        assets.delete(publicId);
        return { result: 'ok' };
      }),
    },
    api: {
      resource: vi.fn(async (publicId: string, options) => {
        const asset = assets.get(publicId);
        if (!asset) throw new Error('not found');
        return {
          public_id: publicId,
          resource_type: String(options.resource_type),
          type: 'authenticated',
          format: asset.format,
          bytes: asset.bytes.byteLength,
        };
      }),
    },
    utils: {
      api_sign_request: sign,
      private_download_url: vi.fn(
        (publicId: string, format: string, options) =>
          `https://api.cloudinary.com/v1_1/demo-cloud/${String(options.resource_type)}/download?public_id=${encodeURIComponent(publicId)}&format=${format}&expires_at=${String(options.expires_at)}&signature=signed`,
      ),
    },
  };
  return { client, assets, sign };
}

describe('Cloudinary storage driver', () => {
  it('stores documents as authenticated raw with a canonical key', async () => {
    const { client } = fakeClient();
    const provider = new CloudinaryStorageProvider(CONFIG, { client });
    const data = Buffer.from('%PDF-1.4 test');
    const put = await provider.putBuffer(
      'checklist/slot1/v1-abc.pdf',
      data,
    );
    expect(put.storageKey).toBe(
      'cloudinary:authenticated:raw:mnu-quality/checklist/slot1/v1-abc.pdf',
    );
    expect(put.byteSize).toBe(data.byteLength);
    expect(put.sha256Checksum).toBe(
      createHash('sha256').update(data).digest('hex'),
    );
    expect(await provider.exists(put.storageKey!)).toBe(true);
    expect(await provider.stat(put.storageKey!)).toEqual({
      byteSize: data.byteLength,
    });
  });

  it('signs a direct video upload to the exact authenticated destination', async () => {
    const { client, sign } = fakeClient();
    const provider = new CloudinaryStorageProvider(CONFIG, { client });
    const signed = await provider.createSignedDirectUpload(
      'checklist/slot9/direct-xyz.mp4',
    );
    expect(signed.uploadUrl).toBe(
      'https://api.cloudinary.com/v1_1/demo-cloud/video/upload',
    );
    expect(signed.storageKey).toBe(
      'cloudinary:authenticated:video:mnu-quality/checklist/slot9/direct-xyz.mp4',
    );
    expect(signed.fields.public_id).toBe(
      'mnu-quality/checklist/slot9/direct-xyz',
    );
    expect(signed.fields.type).toBe('authenticated');
    expect(signed.fields.overwrite).toBe('false');
    expect(signed.fields.api_key).toBe(CONFIG.apiKey);
    expect(signed.fields.signature).toMatch(/^[a-f0-9]{40}$/);
    // The secret itself is never in the fields sent to the browser.
    expect(Object.values(signed.fields)).not.toContain(CONFIG.apiSecret);
    expect(sign).toHaveBeenCalledWith(
      expect.objectContaining({
        public_id: 'mnu-quality/checklist/slot9/direct-xyz',
        type: 'authenticated',
        overwrite: false,
      }),
      CONFIG.apiSecret,
    );
    expect(signed.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('verifies direct assets and mints signed download URLs', async () => {
    const { client, assets } = fakeClient();
    const provider = new CloudinaryStorageProvider(CONFIG, {
      client,
      fetchFn: async () => ({
        ok: true,
        status: 200,
        headers: { get: () => null },
        body: (async function* () {
          yield Buffer.from('%PDF-');
          yield Buffer.from('rest');
        })(),
      }),
    });
    assets.set('mnu-quality/checklist/slot1/direct-a.pdf', {
      bytes: Buffer.from('%PDF-rest'),
      resourceType: 'raw',
      format: 'pdf',
    });
    const key =
      'cloudinary:authenticated:raw:mnu-quality/checklist/slot1/direct-a.pdf';
    await expect(provider.verifyDirectUpload(key)).resolves.toEqual({
      storageKey: key,
      byteSize: 9,
      format: 'pdf',
      resourceType: 'raw',
    });

    const signed = await provider.createSignedDownloadUrl(key, 600);
    expect(signed.url).toContain('/raw/download?');
    expect(signed.url).toContain('signature=signed');
    expect(signed.expiresAt.getTime()).toBeGreaterThan(Date.now());

    const chunks: Buffer[] = [];
    for await (const chunk of provider.openReadStream(key)) {
      chunks.push(Buffer.from(chunk));
    }
    expect(Buffer.concat(chunks).toString()).toBe('%PDF-rest');

    await provider.deleteObject(key);
    expect(await provider.exists(key)).toBe(false);
  });

  it('refuses to construct without the Cloudinary trio', () => {
    const { client } = fakeClient();
    expect(
      () =>
        new CloudinaryStorageProvider(
          { ...CONFIG, apiSecret: '' },
          { client },
        ),
    ).toThrow(/Cloudinary/);
  });
});
