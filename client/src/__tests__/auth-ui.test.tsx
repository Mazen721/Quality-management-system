import { StrictMode } from 'react';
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
  API_ERROR_CODES,
  USER_JOB_TITLES_AR,
  USER_ROLES,
  type AuthUserDto,
  type FacultyDto,
} from '@qms/shared';
import { AuthProvider } from '@/features/auth/AuthContext';
import { useAuth } from '@/features/auth/useAuth';
import { LoginPage } from '@/features/auth/LoginPage';
import { SESSION_MARKER_STORAGE_KEY } from '@/features/auth/session-marker';
import { UserFormModal } from '@/features/users/UserFormModal';
import { setAccessToken } from '@/lib/api-client';

function renderWithProviders(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <AuthProvider>{ui}</AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function BootProbe() {
  const { isBootstrapping, user } = useAuth();
  return (
    <div data-testid="boot-state">
      {isBootstrapping ? 'loading' : user ? 'user' : 'guest'}
    </div>
  );
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  cleanup();
  setAccessToken(null);
  window.localStorage.clear();
  vi.restoreAllMocks();
});

const SESSION_USER: AuthUserDto = {
  id: '507f1f77bcf86cd799439011',
  fullNameAr: 'أ.د. سلوى عبد الرحمن حسن',
  email: 'center.director@mnu.edu.eg',
  role: USER_ROLES.CENTER_ADMIN,
  jobTitleAr: USER_JOB_TITLES_AR.CENTER_DIRECTOR,
  facultyId: null,
  faculty: null,
  isActive: true,
  lastLoginAt: null,
};

describe('Phase 2 Auth & User UI behavior', () => {
  it('single-flights bootstrap refresh when StrictMode mounts effects twice', async () => {
    window.localStorage.setItem(SESSION_MARKER_STORAGE_KEY, '1');
    let refreshCalls = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/auth/refresh')) {
        refreshCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 25));
        return jsonResponse({
          success: true,
          data: {
            accessToken: 'fresh-access-token',
            user: SESSION_USER,
          },
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <StrictMode>
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <AuthProvider>
              <BootProbe />
            </AuthProvider>
          </MemoryRouter>
        </QueryClientProvider>
      </StrictMode>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('boot-state').textContent).toBe('user');
    });
    expect(refreshCalls).toBe(1);
  });

  it('renders guest immediately without a marker, then migrates a valid pre-marker session in the background', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/auth/refresh')) {
        return jsonResponse({
          success: true,
          data: {
            accessToken: 'token',
            user: SESSION_USER,
          },
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    renderWithProviders(<BootProbe />);

    // Not blocked on the refresh: guest UI renders first.
    expect(screen.getByTestId('boot-state').textContent).toBe('guest');
    // Valid cookie from before the marker existed -> signed in + marker set.
    await waitFor(() => {
      expect(screen.getByTestId('boot-state').textContent).toBe('user');
    });
    expect(window.localStorage.getItem(SESSION_MARKER_STORAGE_KEY)).toBe('1');
  });

  it('keeps the session marker on a transient network error during bootstrap', async () => {
    window.localStorage.setItem(SESSION_MARKER_STORAGE_KEY, '1');
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));

    renderWithProviders(<BootProbe />);

    await waitFor(() => {
      expect(screen.getByTestId('boot-state').textContent).toBe('guest');
    });
    // Marker survives: next load retries instead of forcing a login.
    expect(window.localStorage.getItem(SESSION_MARKER_STORAGE_KEY)).toBe('1');
  });

  it('clears the session marker only on definitive auth rejection', async () => {
    window.localStorage.setItem(SESSION_MARKER_STORAGE_KEY, '1');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse(
        {
          success: false,
          error: {
            code: API_ERROR_CODES.SESSION_REVOKED,
            messageAr: 'انتهت الجلسة',
          },
        },
        401,
      ),
    );

    renderWithProviders(<BootProbe />);

    await waitFor(() => {
      expect(screen.getByTestId('boot-state').textContent).toBe('guest');
    });
    expect(window.localStorage.getItem(SESSION_MARKER_STORAGE_KEY)).toBeNull();
  });

  it('shows showcase demo accounts when GET /api/auth/demo-accounts succeeds and hides them on 404', async () => {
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
      if (url.endsWith('/auth/demo-accounts')) {
        return jsonResponse({
          success: true,
          data: {
            accounts: [
              {
                role: USER_ROLES.CENTER_ADMIN,
                jobTitleAr: USER_JOB_TITLES_AR.CENTER_DIRECTOR,
                fullNameAr: 'أ.د. سلوى عبد الرحمن',
                email: 'center.director@mnu.edu.eg',
                facultyNameAr: null,
              },
            ],
          },
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    renderWithProviders(<LoginPage />);

    expect(
      await screen.findByText('الدخول السريع للعرض التجريبي'),
    ).toBeTruthy();
    expect(screen.getByText('أ.د. سلوى عبد الرحمن')).toBeTruthy();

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
            messageAr: 'خدمة الدخول التجريبي غير مفعلة.',
          },
        },
        404,
      );
    });

    renderWithProviders(<LoginPage />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'دخول إلى المنصة' })).toBeTruthy();
    });
    expect(screen.queryByText('الدخول السريع للعرض التجريبي')).toBeNull();
  });

  it('displays Arabic validation feedback on invalid login submission', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse(
        {
          success: false,
          error: {
            code: API_ERROR_CODES.UNAUTHENTICATED,
            messageAr: 'غير مصرح',
          },
        },
        401,
      ),
    );

    renderWithProviders(<LoginPage />);

    const submitButton = await screen.findByRole('button', {
      name: 'دخول إلى المنصة',
    });
    fireEvent.click(submitButton);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/[\u0600-\u06FF]/);
  });

  it('dynamically switches job title options and faculty selector based on selected role in UserFormModal', () => {
    const faculties: FacultyDto[] = [
      {
        id: '507f1f77bcf86cd799439011',
        nameAr: 'كلية الهندسة',
        code: 'ENG',
        descriptionAr: null,
        isActive: true,
        createdById: '507f1f77bcf86cd799439012',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ];

    render(
      <UserFormModal
        open
        editingUser={null}
        faculties={faculties}
        onClose={() => {}}
        onSubmit={async () => {}}
      />,
    );

    expect(screen.getByLabelText(/الكلية المرتبطة/)).toBeTruthy();

    const roleSelect = screen.getByLabelText(/الدور الوظيفي/);
    fireEvent.change(roleSelect, { target: { value: USER_ROLES.CENTER_ADMIN } });

    expect(screen.queryByLabelText(/الكلية المرتبطة/)).toBeNull();
    const titleSelect = screen.getByLabelText(/المسمى الوظيفي/);
    expect(titleSelect.textContent).toContain(USER_JOB_TITLES_AR.CENTER_DIRECTOR);
    expect(titleSelect.textContent).toContain(
      USER_JOB_TITLES_AR.CENTER_DEPUTY_DIRECTOR,
    );
  });
});
