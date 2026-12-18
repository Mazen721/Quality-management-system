import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CHECKLIST_STATUSES,
  type ChecklistFacultyPageDto,
  type ChecklistHomeDto,
  type ChecklistSlotDto,
  type ChecklistVersionDto,
} from '@qms/shared';
import { FacultiesHomePage } from '@/features/checklist/FacultiesHomePage';
import { FacultyChecklistPage } from '@/features/checklist/FacultyChecklistPage';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderPage(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const HOME: ChecklistHomeDto = {
  university: {
    total: 36,
    approved: 25,
    uploaded: 31,
    waitingReview: 4,
    needsModification: 1,
    missing: 5,
    percentage: 69,
  },
  faculties: [
    {
      facultyId: '65f0000000000000000000a1',
      facultyNameAr: 'كلية الطب',
      counts: {
        total: 18,
        approved: 14,
        uploaded: 16,
        waitingReview: 2,
        needsModification: 0,
        missing: 2,
        percentage: 78,
      },
    },
    {
      facultyId: '65f0000000000000000000a2',
      facultyNameAr: 'كلية الآداب والعلوم الإنسانية',
      counts: {
        total: 18,
        approved: 11,
        uploaded: 15,
        waitingReview: 3,
        needsModification: 1,
        missing: 3,
        percentage: 61,
      },
    },
  ],
};

function slot(partial: Partial<ChecklistSlotDto>): ChecklistSlotDto {
  return {
    id: '65f0000000000000000000b1',
    facultyId: '65f0000000000000000000a2',
    programId: null,
    itemKey: 'faculty-strategic-plan',
    subKey: '',
    groupNumber: 2,
    groupTitleAr: 'الخطة الاستراتيجية للكلية',
    titleAr: 'الخطة الاستراتيجية للكلية',
    isSubSlot: false,
    fileKind: 'document',
    countedInPercentage: true,
    isUniversityPlan: false,
    status: CHECKLIST_STATUSES.APPROVED,
    currentVersion: {
      id: '65f0000000000000000000f1',
      versionNumber: 1,
      originalFilename: 'الخطة.pdf',
      fileFormat: 'PDF',
      byteSize: 2048,
      uploadedAt: '2026-11-18T09:00:00.000Z',
      uploadedByNameAr: 'د. سامح',
      uploadNoteAr: null,
    },
    reviewNoteAr: null,
    reviewNoteAt: null,
    updatedAt: '2026-11-18T09:00:00.000Z',
    ...partial,
  };
}

const FACULTY_PAGE: ChecklistFacultyPageDto = {
  facultyId: '65f0000000000000000000a2',
  facultyNameAr: 'كلية الآداب والعلوم الإنسانية',
  counts: HOME.faculties[1].counts,
  permissions: { canUpload: false, canReview: true, canUploadUniversityPlan: true },
  slots: [
    slot({
      id: '65f0000000000000000000b0',
      facultyId: null,
      itemKey: 'university-strategic-plan',
      groupNumber: 1,
      groupTitleAr: 'الخطة الاستراتيجية للجامعة',
      titleAr: 'الخطة الاستراتيجية للجامعة',
      countedInPercentage: false,
      isUniversityPlan: true,
    }),
    slot({}),
    slot({
      id: '65f0000000000000000000b2',
      itemKey: 'postgrad-bylaw',
      groupNumber: 4,
      groupTitleAr: 'اللائحة الدراسية — مرحلة الدراسات العليا',
      titleAr: 'اللائحة الدراسية — مرحلة الدراسات العليا',
      status: CHECKLIST_STATUSES.WAITING_REVIEW,
    }),
    slot({
      id: '65f0000000000000000000b3',
      itemKey: 'self-study',
      groupNumber: 5,
      groupTitleAr: 'الدراسة الذاتية للكلية (اللغة العربية)',
      titleAr: 'الدراسة الذاتية للكلية (اللغة العربية)',
      status: CHECKLIST_STATUSES.NEEDS_MODIFICATION,
      reviewNoteAr: 'حدّثوا أعداد الطلاب لآخر عام جامعي',
    }),
    slot({
      id: '65f0000000000000000000b4',
      itemKey: 'unit-manager-selection',
      groupNumber: 8,
      groupTitleAr: 'إجراءات اختيار مديري الوحدات',
      titleAr: 'إجراءات اختيار مديري الوحدات',
      status: CHECKLIST_STATUSES.MISSING,
      currentVersion: null,
    }),
  ],
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('002 checklist client UI', () => {
  it('faculties home shows university percentage and faculty cards with counts + hint', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/checklist/faculties')) {
        return jsonResponse({ success: true, data: HOME });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    renderPage(<FacultiesHomePage />);

    expect(await screen.findByText('النسبة الإجمالية للجامعة')).toBeTruthy();
    expect(screen.getByText('69%')).toBeTruthy();
    expect(screen.getByText('كلية الطب')).toBeTruthy();
    expect(screen.getByText('كلية الآداب والعلوم الإنسانية')).toBeTruthy();
    expect(screen.getByText(/محتاج تعديل 1/)).toBeTruthy();
    expect(screen.getAllByText('دخول الكلية')).toHaveLength(2);
  });

  it('faculty page shows percentage, four statuses, centre plan badge, review actions and note', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/checklist/faculties/')) {
        return jsonResponse({ success: true, data: FACULTY_PAGE });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    renderPage(
      <FacultyChecklistPage facultyId="65f0000000000000000000a2" />,
    );

    expect(
      await screen.findByText('كلية الآداب والعلوم الإنسانية'),
    ).toBeTruthy();
    expect(screen.getByText('نسبة اعتماد بنود الكلية')).toBeTruthy();
    expect(screen.getByText('من المركز')).toBeTruthy();
    expect(screen.getAllByText(/معتمد/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/مستني المراجعة/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/محتاج تعديل/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/ناقص/).length).toBeGreaterThan(0);
    expect(
      screen.getByText(/ملاحظة المركز: حدّثوا أعداد الطلاب/),
    ).toBeTruthy();
    // Centre review actions appear on the waiting item only.
    expect(screen.getByText('اعتماد')).toBeTruthy();
    expect(screen.getByText('طلب تعديل')).toBeTruthy();
    await waitFor(() =>
      expect(screen.queryByText('رفع ملف')).toBeNull(),
    );
  });

  it('allows an optional upload note and sends noteAr with multipart upload', async () => {
    let uploadForm: FormData | null = null;
    let uploadedSlot: ChecklistSlotDto | null = null;
    const pageWithUpload: ChecklistFacultyPageDto = {
      ...FACULTY_PAGE,
      permissions: {
        ...FACULTY_PAGE.permissions,
        canUpload: true,
      },
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/checklist/faculties/')) {
        const slots = pageWithUpload.slots.map((item) =>
          uploadedSlot && item.id === uploadedSlot.id ? uploadedSlot : item,
        );
        return jsonResponse({
          success: true,
          data: { ...pageWithUpload, slots },
        });
      }
      if (url.endsWith('/direct-upload-intent')) {
        return jsonResponse(
          {
            success: false,
            error: {
              code: 'INTERNAL_ERROR',
              messageAr: 'الرفع المباشر غير مفعّل',
            },
          },
          501,
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    // Multipart upload goes through XHR (progress + cancel).
    class FakeXHR {
      upload: { onprogress: ((e: ProgressEvent) => void) | null } = {
        onprogress: null,
      };
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      status = 201;
      responseText = '';
      open(): void {}
      setRequestHeader(): void {}
      send(body: FormData): void {
        uploadForm = body;
        uploadedSlot = slot({
          id: '65f0000000000000000000b4',
          itemKey: 'unit-manager-selection',
          groupNumber: 8,
          groupTitleAr: 'إجراءات اختيار مديري الوحدات',
          titleAr: 'إجراءات اختيار مديري الوحدات',
          status: CHECKLIST_STATUSES.WAITING_REVIEW,
          currentVersion: {
            id: '65f0000000000000000000f2',
            versionNumber: 1,
            originalFilename: 'plan.pdf',
            fileFormat: 'PDF',
            byteSize: 8,
            uploadedAt: '2026-11-18T10:00:00.000Z',
            uploadedByNameAr: 'د. سامح',
            uploadNoteAr: 'نسخة أولى للمراجعة',
          },
        });
        this.responseText = JSON.stringify({
          success: true,
          data: uploadedSlot,
        });
        queueMicrotask(() => this.onload?.());
      }
      abort(): void {
        this.onabort?.();
      }
    }
    vi.stubGlobal('XMLHttpRequest', FakeXHR);

    renderPage(
      <FacultyChecklistPage facultyId="65f0000000000000000000a2" />,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'رفع ملف' }));

    const noteInput = await screen.findByLabelText('ملاحظة الرفع (اختياري)');
    fireEvent.change(noteInput, { target: { value: 'نسخة أولى للمراجعة' } });
    fireEvent.click(
      screen.getByRole('button', { name: 'اختيار الملف ورفعه' }),
    );

    const fileInput = screen.getByLabelText('اختيار ملف للرفع');
    const file = new File(['%PDF-1.4'], 'plan.pdf', {
      type: 'application/pdf',
    });
    Object.defineProperty(fileInput, 'files', {
      configurable: true,
      value: [file],
    });
    fireEvent.change(fileInput);

    await waitFor(() => {
      expect(uploadForm).toBeInstanceOf(FormData);
      expect(uploadForm?.get('noteAr')).toBe('نسخة أولى للمراجعة');
    });
    expect(
      await screen.findByText(/ملاحظة الرفع: نسخة أولى للمراجعة/),
    ).toBeTruthy();
  });

  it('opens a historical version file when its version row is clicked', async () => {
    const baseSlot = FACULTY_PAGE.slots[1];
    const pageWithVersions: ChecklistFacultyPageDto = {
      ...FACULTY_PAGE,
      slots: FACULTY_PAGE.slots.map((item) =>
        item.id === baseSlot.id && item.currentVersion
          ? {
              ...item,
              currentVersion: {
                ...item.currentVersion,
                versionNumber: 2,
              },
            }
          : item,
      ),
    };
    const versions: ChecklistVersionDto[] = [
      {
        versionNumber: 2,
        originalFilename: 'الخطة.pdf',
        fileFormat: 'PDF',
        byteSize: 2048,
        uploadedAt: '2026-11-18T09:00:00.000Z',
        uploadedByNameAr: 'د. سامح',
        uploadNoteAr: null,
        isCurrent: true,
      },
      {
        versionNumber: 1,
        originalFilename: 'الخطة-القديمة.pdf',
        fileFormat: 'PDF',
        byteSize: 1800,
        uploadedAt: '2026-10-01T09:00:00.000Z',
        uploadedByNameAr: 'د. سامح',
        uploadNoteAr: null,
        isCurrent: false,
      },
    ];

    const requestedUrls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      requestedUrls.push(url);
      if (url.includes('/checklist/faculties/')) {
        return jsonResponse({ success: true, data: pageWithVersions });
      }
      if (url.includes('/versions/1/file-url')) {
        return jsonResponse({
          success: true,
          data: {
            url: 'https://res.cloudinary.com/fake/signed/plan-v1.pdf',
            expiresAt: null,
          },
        });
      }
      if (url.endsWith(`/checklist/slots/${baseSlot.id}/versions`)) {
        return jsonResponse({ success: true, data: versions });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);

    renderPage(
      <FacultyChecklistPage facultyId="65f0000000000000000000a2" />,
    );

    fireEvent.click(
      await screen.findByRole('button', { name: /الإصدارات \(2\)/ }),
    );
    const historyButton = await screen.findByRole('button', {
      name: /الإصدار 1 — الخطة-القديمة\.pdf/,
    });
    fireEvent.click(historyButton);

    await waitFor(() => {
      expect(open).toHaveBeenCalledWith(
        'https://res.cloudinary.com/fake/signed/plan-v1.pdf',
        '_blank',
        'noopener',
      );
    });
    expect(
      requestedUrls.some((url) =>
        url.includes(`/checklist/slots/${baseSlot.id}/versions/1/file-url`),
      ),
    ).toBe(true);
  });
});
