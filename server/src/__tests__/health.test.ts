import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API_ERROR_CODES } from '@qms/shared';
import { createApp } from '../app.js';

describe('server health and Arabic error envelopes', () => {
  let server: http.Server;
  let baseUrl: string;

  beforeAll(async () => {
    const app = createApp();
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Failed to resolve ephemeral test server port.');
    }
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('GET /api/health returns 200 with standard success envelope', async () => {
    const response = await fetch(`${baseUrl}/api/health`);
    expect(response.status).toBe(200);

    const payload = (await response.json()) as {
      success: boolean;
      data: { status: string; db: string; timestamp: string };
    };
    expect(payload.success).toBe(true);
    expect(payload.data.status).toBe('ok');
    expect(typeof payload.data.timestamp).toBe('string');
  });

  it('unknown routes return 404 with Arabic RESOURCE_NOT_FOUND envelope', async () => {
    const response = await fetch(`${baseUrl}/api/non-existent-endpoint`);
    expect(response.status).toBe(404);

    const payload = (await response.json()) as {
      success: boolean;
      error: { code: string; messageAr: string };
    };
    expect(payload.success).toBe(false);
    expect(payload.error.code).toBe(API_ERROR_CODES.RESOURCE_NOT_FOUND);
    expect(payload.error.messageAr).toMatch(/[\u0600-\u06FF]/);
  });
});
