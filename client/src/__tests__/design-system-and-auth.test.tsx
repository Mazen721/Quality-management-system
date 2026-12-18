import { DirectionProvider, useDirection } from '@radix-ui/react-direction';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  API_ERROR_CODES,
  DESIGN_BADGE_TOKENS,
  SUBMISSION_STATUSES,
  SUBMISSION_STATUS_BADGE_MAP,
  SUBMISSION_STATUS_VALUES,
  USER_JOB_TITLES_AR,
  USER_ROLES,
  USER_ROLE_VALUES,
  type AuthUserDto,
  type UserRole,
} from '@qms/shared';
import { BrandLogoSlot } from '@/components/shared/BrandLogoSlot';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { AuthProvider } from '@/features/auth/AuthContext';
import { SESSION_MARKER_STORAGE_KEY } from '@/features/auth/session-marker';
import { LoginPage } from '@/features/auth/LoginPage';
import { ProtectedRoute } from '@/features/auth/ProtectedRoute';
import { AppShell } from '@/layouts/AppShell';
import {
  getDesktopNavItems,
  getMobileDockItems,
} from '@/lib/navigation';

function DirectionProbe() {
  const dir = useDirection();
  return <div data-testid="radix-direction">{dir}</div>;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function buildAuthUser(role: UserRole): AuthUserDto {
  return {
    id: '507f1f77bcf86cd799439011',
    fullNameAr: 'أ.د. اختبار النظام',
    email: 'tester@mnu.edu.eg',
    role,
    jobTitleAr:
      role === USER_ROLES.CENTER_ADMIN
        ? USER_JOB_TITLES_AR.CENTER_DEPUTY_DIRECTOR
        : USER_JOB_TITLES_AR.REVIEWER,
    facultyId:
      role === USER_ROLES.FACULTY_UNIT_DIRECTOR
        ? '507f1f77bcf86cd799439012'
        : null,
    faculty:
      role === USER_ROLES.FACULTY_UNIT_DIRECTOR
        ? {
            id: '507f1f77bcf86cd799439012',
            nameAr: 'كلية الهندسة',
            code: 'ENG',
          }
        : null,
    isActive: true,
    lastLoginAt: null,
  };
}

function renderWithAppProviders(ui: React.ReactElement, initialEntry = '/') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <DirectionProvider dir="rtl">
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[initialEntry]}>
          <AuthProvider>{ui}</AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </DirectionProvider>,
  );
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe('Phase 7 client verification: RTL DirectionProvider, 10-token StatusBadge, logo fallback, demo toggle & role navigation', () => {
  it('propagates RTL direction via Radix DirectionProvider', () => {
    render(
      <DirectionProvider dir="rtl">
        <DirectionProbe />
      </DirectionProvider>,
    );
    expect(screen.getByTestId('radix-direction').textContent).toBe('rtl');
  });

  it('renders all 10 DESIGN.md StatusBadge tokens with exact Arabic labels, colors, and borders', () => {
    for (const status of SUBMISSION_STATUS_VALUES) {
      const expected = SUBMISSION_STATUS_BADGE_MAP[status];
      const { container, unmount } = render(<StatusBadge status={status} />);
      const badge = container.querySelector('.status-badge') as HTMLElement;
      expect(badge.getAttribute('data-token')).toBe(expected.tokenKey);
      expect(badge.textContent).toBe(expected.labelAr);
      expect(badge.style.borderStyle).toBe(
        expected.dashedBorder ? 'dashed' : 'solid',
      );
      unmount();
    }

    const { container: overdueOnlyContainer, unmount: unmountOverdueOnly } =
      render(<StatusBadge overdueOnly />);
    const overdueOnlyBadge = overdueOnlyContainer.querySelector(
      '.status-badge',
    ) as HTMLElement;
    expect(overdueOnlyBadge.getAttribute('data-token')).toBe('review_due');
    expect(overdueOnlyBadge.textContent).toBe('متأخر');
    unmountOverdueOnly();

    const { container: requiredOverdueContainer } = render(
      <StatusBadge status={SUBMISSION_STATUSES.REQUIRED} isOverdue />,
    );
    const requiredOverdueBadge = requiredOverdueContainer.querySelector(
      '.status-badge',
    ) as HTMLElement;
    expect(requiredOverdueBadge.getAttribute('data-token')).toBe('review_due');
    expect(Object.keys(DESIGN_BADGE_TOKENS)).toHaveLength(10);
  });

  it.each(['mobile', 'desktop', 'auth'] as const)(
    'BrandLogoSlot (%s) keeps an empty slot with zero fallback SVG/text when asset is missing or fails to load',
    (size) => {
      const { container, unmount } = render(
        <BrandLogoSlot size={size} src={null} />,
      );
      expect(container.querySelector('img')).toBeNull();
      expect(container.querySelector('svg')).toBeNull();
      expect(container.textContent).toBe('');
      unmount();

      const { container: errContainer } = render(
        <BrandLogoSlot size={size} src="/missing-mnu-logo.png" />,
      );
      const img = errContainer.querySelector('img');
      expect(img).not.toBeNull();
      fireEvent.error(img!);
      expect(errContainer.querySelector('img')).toBeNull();
      expect(errContainer.querySelector('svg')).toBeNull();
      expect(errContainer.textContent).toBe('');
    },
  );

  it('toggles Showcase Demo Login visibility on 200 vs 404 and signs in to the role home route', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/auth/refresh')) {
        return jsonResponse(
          {
            success: false,
            error: {
              code: API_ERROR_CODES.UNAUTHENTICATED,
              messageAr: 'غير مصرح',
            },
          },
          401,
        );
      }
      if (url.endsWith('/auth/demo-accounts')) {
        return jsonResponse({
          success: true,
          data: {
            accounts: [
              {
                role: USER_ROLES.REVIEWER,
                jobTitleAr: 'مراجع جودة أكاديمية',
                fullNameAr: 'د. طارق منصور',
                email: 'reviewer1@mnu.edu.eg',
                facultyNameAr: null,
              },
            ],
          },
        });
      }
      if (url.endsWith('/auth/demo-login') && init?.method === 'POST') {
        return jsonResponse({
          success: true,
          data: {
            accessToken: 'demo-access-token',
            user: buildAuthUser(USER_ROLES.REVIEWER),
          },
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    renderWithAppProviders(
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/" element={<div>صفحة الكليات</div>} />
      </Routes>,
      '/login',
    );

    const demoButton = await screen.findByText('د. طارق منصور');
    fireEvent.click(demoButton);
    expect(await screen.findByText('صفحة الكليات')).toBeTruthy();

    cleanup();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/auth/refresh')) {
        return jsonResponse(
          {
            success: false,
            error: {
              code: API_ERROR_CODES.UNAUTHENTICATED,
              messageAr: 'غير مصرح',
            },
          },
          401,
        );
      }
      return jsonResponse(
        {
          success: false,
          error: {
            code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
            messageAr: 'غير مفعل',
          },
        },
        404,
      );
    });

    renderWithAppProviders(<LoginPage />, '/login');
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'دخول إلى المنصة' })).toBeTruthy();
    });
    expect(screen.queryByText('الدخول السريع للعرض التجريبي')).toBeNull();
  });

  it.each(USER_ROLE_VALUES)(
    'renders role-scoped desktop and mobile navigation items (<= 5 dock destinations) for %s',
    (role) => {
      const desktopItems = getDesktopNavItems(role);
      const mobileItems = getMobileDockItems(role);
      expect(mobileItems.length).toBeLessThanOrEqual(5);

      const { unmount } = render(
        <DirectionProvider dir="rtl">
          <MemoryRouter>
            <AppShell
              pageTitleAr="اختبار التنقل"
              user={{
                fullNameAr: 'مستخدم تجريبي',
                role,
                jobTitleAr: 'مسمى وظيفي',
              }}
            >
              <div>محتوى</div>
            </AppShell>
          </MemoryRouter>
        </DirectionProvider>,
      );

      const desktopNav = screen.getByRole('navigation', { name: 'التنقل الرئيسي' });
      const mobileNav = screen.getByRole('navigation', { name: 'التنقل السفلي' });

      for (const item of desktopItems) {
        expect(desktopNav.textContent).toContain(item.labelAr);
      }
      for (const item of mobileItems) {
        expect(mobileNav.textContent).toContain(item.mobileDockLabelAr);
      }
      unmount();
    },
  );

  it('blocks unauthorized roles inside ProtectedRoute with an Arabic access-denied view', async () => {
    window.localStorage.setItem(SESSION_MARKER_STORAGE_KEY, '1');
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/auth/refresh')) {
        return jsonResponse({
          success: true,
          data: {
            accessToken: 'reviewer-token',
            user: buildAuthUser(USER_ROLES.REVIEWER),
          },
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    renderWithAppProviders(
      <ProtectedRoute allowedRoles={[USER_ROLES.SYSTEM_ADMIN]}>
        <div>لوحة محمية</div>
      </ProtectedRoute>,
    );

    expect(
      await screen.findByText('غير مصرح لك بالوصول إلى هذه الصفحة'),
    ).toBeTruthy();
    expect(screen.queryByText('لوحة محمية')).toBeNull();
  });
});
