import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CHECKLIST_STATUSES,
  type ChecklistFacultyPageDto,
  type ChecklistHomeDto,
  type ChecklistSlotDto,
} from '@qms/shared';
import { FacultiesHomePage } from '@/features/checklist/FacultiesHomePage';
import { FacultyChecklistPage } from '@/features/checklist/FacultyChecklistPage';

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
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
});
