import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  EMAIL_DELIVERY_STATUSES,
  NOTIFICATION_TYPES,
  POLYMORPHIC_ENTITY_TYPES,
  type NotificationDto,
} from '@qms/shared';
import { NotificationBellPopover } from '@/features/notifications/NotificationBellPopover';
import { NotificationsPage } from '@/features/notifications/NotificationsPage';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderWithQueryAndRouter(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const SAMPLE_NOTIFICATION: NotificationDto = {
  id: '65f000000000000000000001',
  recipientUserId: '65f000000000000000000010',
  type: NOTIFICATION_TYPES.EVENT_PUBLISHED,
  titleAr: 'حدث رفع وثيقة جديد',
  bodyAr: 'تم نشر حدث رفع الدراسة الذاتية للعام الجامعي.',
  entityType: POLYMORPHIC_ENTITY_TYPES.EVENT,
  entityId: '65f000000000000000000099',
  eventId: '65f000000000000000000099',
  submissionId: null,
  actionPath: '/events/65f000000000000000000099',
  isRead: false,
  readAt: null,
  emailStatus: EMAIL_DELIVERY_STATUSES.SKIPPED,
  emailError: null,
  createdAt: '2026-11-29T10:00:00.000Z',
  updatedAt: '2026-11-29T10:00:00.000Z',
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Phase 5 client notifications UI', () => {
  it('renders gold unread badge on NotificationBellPopover and marks all as read via API', async () => {
    let unreadCount = 2;
    let items: NotificationDto[] = [SAMPLE_NOTIFICATION];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/notifications/read-all') && init?.method === 'PATCH') {
        unreadCount = 0;
        items = items.map((item) => ({ ...item, isRead: true }));
        return jsonResponse({
          success: true,
          data: { modifiedCount: 1, unreadCount: 0 },
        });
      }
      if (url.includes('/notifications')) {
        return jsonResponse({
          success: true,
          data: { items, unreadCount },
          meta: { page: 1, limit: 8, total: items.length, totalPages: 1 },
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    renderWithQueryAndRouter(<NotificationBellPopover />);

    const badge = await screen.findByTestId('unread-notifications-badge');
    expect(badge.textContent).toBe('2');
    expect(badge.className).toContain('bg-gold');
    expect(badge.className).toContain('text-navy-dark');

    fireEvent.click(screen.getByRole('button', { name: 'الإشعارات' }));
    expect(await screen.findByText('حدث رفع وثيقة جديد')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'تحديد الكل كمقروء' }));

    await waitFor(() => {
      expect(screen.queryByTestId('unread-notifications-badge')).toBeNull();
    });
  });

  it('filters unread notifications and displays Arabic empty state on NotificationsPage', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('unreadOnly=true')) {
        return jsonResponse({
          success: true,
          data: { items: [], unreadCount: 0 },
          meta: { page: 1, limit: 15, total: 0, totalPages: 1 },
        });
      }
      return jsonResponse({
        success: true,
        data: {
          items: [{ ...SAMPLE_NOTIFICATION, isRead: true }],
          unreadCount: 0,
        },
        meta: { page: 1, limit: 15, total: 1, totalPages: 1 },
      });
    });

    renderWithQueryAndRouter(<NotificationsPage />);

    expect(await screen.findByText('حدث رفع وثيقة جديد')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'غير المقروءة فقط' }));

    expect(
      await screen.findByText('لا توجد إشعارات غير مقروءة'),
    ).toBeTruthy();
  });
});
