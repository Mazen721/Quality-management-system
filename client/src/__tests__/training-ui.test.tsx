import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TrainingCourseDto, TrainingListDto } from '@qms/shared';
import { TrainingCoursePage } from '@/features/training/TrainingCoursePage';
import { TrainingListPage } from '@/features/training/TrainingListPage';

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderPage(ui: React.ReactElement, route = '/training') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const COURSE_ID = '65f0000000000000000000c1';

const LIST: TrainingListDto = {
  courses: [
    {
      id: COURSE_ID,
      titleAr: 'دورة معايير الاعتماد الأكاديمي',
      lecturerNameAr: 'أ.د. سلوى عبد الرحمن حسن',
      placeAr: 'قاعة المؤتمرات الرئيسية',
      startsAt: new Date(Date.now() + 10 * 24 * 3600 * 1000).toISOString(),
      audience: 'FACULTY_MEMBERS',
      scope: 'UNIVERSITY',
      targetFacultyNamesAr: [],
      status: 'PUBLISHED',
      createdByNameAr: 'أ.د. سلوى عبد الرحمن حسن',
      isMine: false,
      evaluatorsCount: 0,
      overallAverage: null,
      attachmentsCount: 0,
    },
    {
      id: '65f0000000000000000000c2',
      titleAr: 'مسودة دورة مهارات التدريس',
      lecturerNameAr: 'د. مروة سامي الدسوقي',
      placeAr: null,
      startsAt: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString(),
      audience: 'ALL',
      scope: 'FACULTIES',
      targetFacultyNamesAr: ['كلية الهندسة'],
      status: 'DRAFT',
      createdByNameAr: 'د. مروة سامي الدسوقي',
      isMine: true,
      evaluatorsCount: 0,
      overallAverage: null,
      attachmentsCount: 0,
    },
  ],
  permissions: {
    canCreate: true,
    targetableFaculties: [
      { facultyId: '65f0000000000000000000a1', facultyNameAr: 'كلية الطب' },
    ],
    canTargetUniversity: true,
  },
};

const COURSE: TrainingCourseDto = {
  id: COURSE_ID,
  titleAr: 'ورشة إعداد الدراسة الذاتية',
  descriptionAr: 'ورشة عملية لوحدات الجودة.',
  lecturerNameAr: 'د. سامح عبد العزيز النجار',
  placeAr: 'قاعة التدريب',
  startsAt: new Date(Date.now() - 14 * 24 * 3600 * 1000).toISOString(),
  audience: 'ADMINISTRATIVE_STAFF',
  scope: 'FACULTIES',
  targetFaculties: [
    {
      facultyId: '65f0000000000000000000a2',
      facultyNameAr: 'كلية الآداب والعلوم الإنسانية',
    },
  ],
  status: 'PUBLISHED',
  externalFormUrl: 'https://forms.gle/example',
  extraLinkUrl: null,
  createdByNameAr: 'د. سامح عبد العزيز النجار',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  publishedAt: new Date().toISOString(),
  permissions: {
    canEdit: false,
    canPublish: false,
    canUnpublish: false,
    canDelete: false,
    canUploadAttachments: false,
    canEvaluate: true,
    evaluateBlockedReasonAr: null,
  },
  evaluationSummary: {
    evaluatorsCount: 3,
    averages: {
      overallRating: 4.7,
      lecturerRating: 4.3,
      contentRating: 4.3,
      organizationRating: 4.3,
      benefitRating: 4.7,
    },
  },
  myEvaluation: null,
  attachments: [
    {
      id: '65f0000000000000000000d1',
      kind: 'REPORT',
      originalFilename: 'تقرير-الورشة.pdf',
      fileFormat: 'PDF',
      byteSize: 2048,
      uploadedAt: new Date().toISOString(),
      uploadedByNameAr: 'د. سامح عبد العزيز النجار',
      canDelete: false,
    },
  ],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('003 training UI', () => {
  it('list shows courses, draft chip, filters and create button', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ success: true, data: LIST })),
    );
    renderPage(<TrainingListPage />);

    expect(
      await screen.findByText('دورة معايير الاعتماد الأكاديمي'),
    ).toBeTruthy();
    expect(screen.getByText('مسودة دورة مهارات التدريس')).toBeTruthy();
    expect(screen.getByText('مسودة')).toBeTruthy();
    expect(screen.getByText('للجامعة كلها')).toBeTruthy();
    expect(screen.getByText('دورة جديدة')).toBeTruthy();
    for (const label of ['الكل', 'القادمة', 'المنتهية', 'مسوداتي']) {
      expect(screen.getByRole('tab', { name: label })).toBeTruthy();
    }
  });

  it('course page shows evaluation averages, attachment and rating form', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ success: true, data: COURSE })),
    );
    renderPage(
      <Routes>
        <Route path="/training/:courseId" element={<TrainingCoursePage />} />
      </Routes>,
      `/training/${COURSE_ID}`,
    );

    expect(await screen.findByText('ورشة إعداد الدراسة الذاتية')).toBeTruthy();
    expect(screen.getByText(/عدد المقيمين/)).toBeTruthy();
    expect(screen.getByText('تقرير-الورشة.pdf')).toBeTruthy();
    expect(screen.getByText('نموذج تقييم الحاضرين')).toBeTruthy();
    expect(screen.getByText('قيّم الدورة')).toBeTruthy();
    expect(screen.getByText('إرسال التقييم')).toBeTruthy();
    expect(
      screen.getByRole('radio', { name: 'التقييم العام للدورة: 5 من 5' }),
    ).toBeTruthy();
  });
});
