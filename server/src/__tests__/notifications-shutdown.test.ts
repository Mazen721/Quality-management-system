import type http from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerGracefulShutdown } from '../index.js';
import { NotificationsService } from '../modules/notifications/notifications.service.js';

describe('graceful shutdown email flush', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('awaits pending notification emails before exiting', async () => {
    let releaseFlush!: () => void;
    const flushPromise = new Promise<void>((resolve) => {
      releaseFlush = resolve;
    });
    const waitSpy = vi
      .spyOn(NotificationsService, 'waitForPendingEmails')
      .mockReturnValue(flushPromise);
    const exitSpy = vi
      .spyOn(process, 'exit')
      .mockImplementation((() => undefined) as never);
    vi.spyOn(process, 'on').mockImplementation((() => process) as never);

    const fakeServer = {
      closeIdleConnections: vi.fn(),
      close: (callback?: (err?: Error) => void) => callback?.(),
    } as unknown as http.Server;

    const shutdown = registerGracefulShutdown(fakeServer);
    let finished = false;
    const shutdownPromise = shutdown('SIGTERM', 0).then(() => {
      finished = true;
    });

    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(waitSpy).toHaveBeenCalledTimes(1);
    expect(finished).toBe(false);
    expect(exitSpy).not.toHaveBeenCalled();

    releaseFlush();
    await shutdownPromise;
    expect(finished).toBe(true);
    expect(exitSpy).toHaveBeenCalledWith(0);
  });
});
