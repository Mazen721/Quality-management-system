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
  type FacultyDto,
} from '@qms/shared';
import { AuthProvider } from '@/features/auth/AuthContext';
import { useAuth } from '@/features/auth/useAuth';
import { LoginPage } from '@/features/auth/LoginPage';
import { UserFormModal } from '@/features/users/UserFormModal';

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
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe('Phase 2 Auth & User UI behavior', () => {
  it('skips the refresh round trip when no session marker exists', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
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

    renderWithProviders(<BootProbe />);

    expect(screen.getByTestId('boot-state').textContent).toBe('guest');
    expect(fetchSpy).not.toHaveBeenCalled();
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
