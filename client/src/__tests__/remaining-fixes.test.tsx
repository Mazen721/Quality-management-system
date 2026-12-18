import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ErrorBoundary,
  isChunkLoadError,
  maybeReloadForChunkError,
} from '@/components/shared/ErrorBoundary';
import { resolveNotificationTarget } from '@/features/notifications/notification-target';
import {
  apiRequest,
  fetchAllPages,
} from '@/lib/api-client';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  sessionStorage.clear();
});

function Boom(): never {
  throw new Error('render exploded');
}

describe('Arabic ErrorBoundary', () => {
  it('shows an Arabic message + reload button instead of a white screen', () => {
    const onReload = vi.fn();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <ErrorBoundary onReload={onReload}>
        <Boom />
      </ErrorBoundary>,
    );
    expect(screen.getByText('حصلت مشكلة في عرض الصفحة')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'تحديث الصفحة' }));
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it('auto-reloads once for chunk failures, guarded against loops', () => {
    const reload = vi.fn();
    const chunkError = new Error(
      'Failed to fetch dynamically imported module',
    );
    expect(isChunkLoadError(chunkError)).toBe(true);
    expect(maybeReloadForChunkError(chunkError, reload, 1_000_000)).toBe(true);
    expect(maybeReloadForChunkError(chunkError, reload, 1_001_000)).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(
      maybeReloadForChunkError(new Error('other'), reload, 9_999_000),
    ).toBe(false);
  });
});

describe('legacy notification links', () => {
  it('maps known routes to navigation and old routes to a notice', () => {
    expect(resolveNotificationTarget('/faculties/abc')).toEqual({
      kind: 'navigate',
      path: '/faculties/abc',
    });
    expect(resolveNotificationTarget('/training/abc')).toEqual({
      kind: 'navigate',
      path: '/training/abc',
    });
    const legacy = resolveNotificationTarget('/events/abc');
    expect(legacy.kind).toBe('legacy');
    expect(resolveNotificationTarget('/submissions/abc').kind).toBe('legacy');
    expect(resolveNotificationTarget('/dashboards').kind).toBe('legacy');
  });
});

describe('api timeout + fetchAllPages', () => {
  it('times out with a specific Arabic message', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          );
        }),
    );
    await expect(
      apiRequest('/checklist/faculties', { timeoutMs: 10 }),
    ).rejects.toMatchObject({
      messageAr: expect.stringContaining('الطلب أخد وقت طويل'),
    });
  });

  it('fetches every page past the first 100', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      const page = url.includes('page=2') ? 2 : 1;
      return new Response(
        JSON.stringify({
          success: true,
          data: page === 1 ? [{ id: 'a' }] : [{ id: 'b' }],
          meta: { page, limit: 100, total: 101, totalPages: 2 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    const { items, total } = await fetchAllPages<{ id: string }>('/users');
    expect(items.map((i) => i.id)).toEqual(['a', 'b']);
    expect(total).toBe(101);
  });
});
