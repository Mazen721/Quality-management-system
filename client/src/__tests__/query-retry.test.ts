import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { API_ERROR_CODES } from '@qms/shared';
import { ApiClientError, shouldRetryApiRequest } from '@/lib/api-client';

function apiError(status: number): ApiClientError {
  return new ApiClientError({
    status,
    code: API_ERROR_CODES.INTERNAL_ERROR,
    messageAr: 'خطأ اختبار',
  });
}

describe('query retry policy', () => {
  it.each([403, 404] as const)(
    'does not retry %s responses',
    async (status) => {
      const queryClient = new QueryClient({
        defaultOptions: {
          queries: {
            retry: shouldRetryApiRequest,
            retryDelay: 0,
          },
        },
      });
      const queryFn = vi.fn(async () => {
        throw apiError(status);
      });

      await expect(
        queryClient.fetchQuery({
          queryKey: ['no-retry', status],
          queryFn,
        }),
      ).rejects.toBeInstanceOf(ApiClientError);
      expect(queryFn).toHaveBeenCalledTimes(1);
    },
  );

  it('retries transient failures at most once', async () => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: shouldRetryApiRequest,
          retryDelay: 0,
        },
      },
    });
    const queryFn = vi.fn(async () => {
      throw apiError(503);
    });

    await expect(
      queryClient.fetchQuery({ queryKey: ['retry-once'], queryFn }),
    ).rejects.toBeInstanceOf(ApiClientError);
    expect(queryFn).toHaveBeenCalledTimes(2);
    expect(shouldRetryApiRequest(1, new Error('network'))).toBe(false);
  });
});
