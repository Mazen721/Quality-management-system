import {
  TRAINING_COURSE_STATUSES,
  TRAINING_SCOPES,
  type TrainingCourseListItemDto,
} from '@qms/shared';

const TRAINING_DATE_TIME_FORMATTER = new Intl.DateTimeFormat('ar-EG', {
  weekday: 'long',
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

export function formatTrainingDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return TRAINING_DATE_TIME_FORMATTER.format(date);
}

export function formatFileSize(byteSize: number): string {
  if (byteSize < 1024) return `${byteSize} بايت`;
  if (byteSize < 1024 * 1024) return `${Math.round(byteSize / 1024)} كيلوبايت`;
  return `${(byteSize / (1024 * 1024)).toFixed(1)} ميجابايت`;
}

/** Scope line: «للجامعة كلها» or the targeted faculty names. */
export function scopeLabelAr(course: {
  scope: string;
  targetFacultyNamesAr?: string[];
  targetFaculties?: Array<{ facultyNameAr: string }>;
}): string {
  if (course.scope === TRAINING_SCOPES.UNIVERSITY) return 'للجامعة كلها';
  const names =
    course.targetFacultyNamesAr ??
    course.targetFaculties?.map((f) => f.facultyNameAr) ??
    [];
  return names.length > 0 ? names.join('، ') : 'كليات محددة';
}

export function courseStateChip(course: TrainingCourseListItemDto): {
  labelAr: string;
  className: string;
} {
  if (course.status === TRAINING_COURSE_STATUSES.DRAFT) {
    return { labelAr: 'مسودة', className: 'bg-[#e2e8f0] text-[#475569]' };
  }
  if (new Date(course.startsAt).getTime() >= Date.now()) {
    return { labelAr: 'قادمة', className: 'bg-[#dcfce7] text-[#15803d]' };
  }
  return { labelAr: 'انتهت', className: 'bg-[#fef3c7] text-[#b45309]' };
}

/** datetime-local input value from an ISO string (local time). */
export function toDateTimeLocalValue(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
