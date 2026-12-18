import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import {
  TRAINING_AUDIENCES,
  TRAINING_AUDIENCE_LABELS_AR,
  TRAINING_AUDIENCE_VALUES,
  TRAINING_COURSE_STATUSES,
  TRAINING_LIST_FILTERS,
  TRAINING_SCOPES,
  type TrainingAudience,
  type TrainingCourseStatus,
  type TrainingScope,
} from '@qms/shared';
import { LoadingSkeleton } from '@/components/shared/LoadingSkeleton';
import { Input, Label } from '@/components/ui/input';
import { Select, Textarea } from '@/components/ui/form-fields';
import { ApiClientError } from '@/lib/api-client';
import {
  createTrainingCourse,
  fetchTrainingCourse,
  fetchTrainingCourses,
  updateTrainingCourse,
} from './training.api';
import { toDateTimeLocalValue } from './training-format';

export function TrainingCourseFormPage() {
  const { courseId } = useParams();
  const isEdit = Boolean(courseId);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const listQuery = useQuery({
    queryKey: ['training-courses', TRAINING_LIST_FILTERS.ALL, 1],
    queryFn: () => fetchTrainingCourses(TRAINING_LIST_FILTERS.ALL, 1),
  });
  const courseQuery = useQuery({
    queryKey: ['training-course', courseId],
    queryFn: () => fetchTrainingCourse(courseId!),
    enabled: isEdit,
  });

  const [titleAr, setTitleAr] = useState('');
  const [descriptionAr, setDescriptionAr] = useState('');
  const [lecturerNameAr, setLecturerNameAr] = useState('');
  const [placeAr, setPlaceAr] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [audience, setAudience] = useState<TrainingAudience>(
    TRAINING_AUDIENCES.ALL,
  );
  const [scope, setScope] = useState<TrainingScope>(TRAINING_SCOPES.UNIVERSITY);
  const [targetFacultyIds, setTargetFacultyIds] = useState<string[]>([]);
  const [externalFormUrl, setExternalFormUrl] = useState('');
  const [extraLinkUrl, setExtraLinkUrl] = useState('');
  const [errorAr, setErrorAr] = useState<string | null>(null);

  const permissions = listQuery.data?.data.permissions;
  const targetableFaculties = permissions?.targetableFaculties ?? [];

  // One-time form initialisation when permissions/course arrive
  // (render-phase state adjustment, no effect).
  const [initialisedFor, setInitialisedFor] = useState<string | null>(null);
  const initKey = isEdit
    ? courseQuery.data
      ? `edit:${courseQuery.data.id}`
      : null
    : permissions
      ? `new:${permissions.canTargetUniversity ? 'centre' : 'faculty'}`
      : null;
  if (initKey && initKey !== initialisedFor) {
    setInitialisedFor(initKey);
    if (isEdit && courseQuery.data) {
      const course = courseQuery.data;
      setTitleAr(course.titleAr);
      setDescriptionAr(course.descriptionAr ?? '');
      setLecturerNameAr(course.lecturerNameAr);
      setPlaceAr(course.placeAr ?? '');
      setStartsAt(toDateTimeLocalValue(course.startsAt));
      setAudience(course.audience);
      setScope(course.scope);
      setTargetFacultyIds(course.targetFaculties.map((f) => f.facultyId));
      setExternalFormUrl(course.externalFormUrl ?? '');
      setExtraLinkUrl(course.extraLinkUrl ?? '');
    } else if (permissions && !permissions.canTargetUniversity) {
      setScope(TRAINING_SCOPES.FACULTIES);
      setTargetFacultyIds(
        permissions.targetableFaculties.map((f) => f.facultyId),
      );
    }
  }

  const saveMutation = useMutation({
    mutationFn: async (status: TrainingCourseStatus) => {
      const base = {
        titleAr: titleAr.trim(),
        descriptionAr: descriptionAr.trim() || null,
        lecturerNameAr: lecturerNameAr.trim(),
        placeAr: placeAr.trim() || null,
        startsAt: new Date(startsAt).toISOString(),
        audience,
        scope,
        targetFacultyIds:
          scope === TRAINING_SCOPES.UNIVERSITY ? [] : targetFacultyIds,
        externalFormUrl: externalFormUrl.trim() || null,
        extraLinkUrl: extraLinkUrl.trim() || null,
      };
      return isEdit
        ? updateTrainingCourse(courseId!, base)
        : createTrainingCourse({ ...base, status });
    },
    onSuccess: (course) => {
      void queryClient.invalidateQueries({ queryKey: ['training-courses'] });
      void queryClient.invalidateQueries({
        queryKey: ['training-course', course.id],
      });
      navigate(`/training/${course.id}`);
    },
    onError: (err) => {
      setErrorAr(
        err instanceof ApiClientError
          ? (Object.values(err.fieldErrors ?? {})[0]?.[0] ?? err.messageAr)
          : 'تعذر حفظ الدورة، حاول مرة أخرى.',
      );
    },
  });

  function submit(status: TrainingCourseStatus) {
    return (event: FormEvent) => {
      event.preventDefault();
      setErrorAr(null);
      if (!startsAt) {
        setErrorAr('لازم تحدد ميعاد الدورة.');
        return;
      }
      if (
        scope === TRAINING_SCOPES.FACULTIES &&
        targetFacultyIds.length === 0
      ) {
        setErrorAr('اختار كلية واحدة على الأقل، أو خلي الدورة للجامعة كلها.');
        return;
      }
      saveMutation.mutate(status);
    };
  }

  if (listQuery.isPending || (isEdit && courseQuery.isPending)) {
    return (
      <div className="mx-auto max-w-[860px]">
        <div className="mb-4 h-5 w-32 animate-pulse rounded bg-[#e2e8f0]" />
        <div className="mb-5 h-8 w-56 animate-pulse rounded bg-[#e2e8f0]" />
        <LoadingSkeleton variant="rows" count={5} />
      </div>
    );
  }

  const loadError = listQuery.error ?? courseQuery.error;
  if (loadError) {
    return (
      <div className="mx-auto max-w-xl rounded-[18px] border border-[#f3b8c6] bg-[#fff1f2] p-6 text-center">
        <p className="font-bold text-[#be123c]">
          {loadError instanceof ApiClientError
            ? loadError.messageAr
            : 'تعذر تحميل بيانات الدورة، حاول مرة أخرى.'}
        </p>
        <Link
          to="/training"
          className="mt-4 inline-block rounded-[11px] bg-navy px-5 py-2.5 font-extrabold text-white hover:bg-navy-light"
        >
          الرجوع للتدريب
        </Link>
      </div>
    );
  }

  const toggleFaculty = (facultyId: string) => {
    setTargetFacultyIds((current) =>
      current.includes(facultyId)
        ? current.filter((id) => id !== facultyId)
        : [...current, facultyId],
    );
  };

  return (
    <div className="mx-auto max-w-[860px]">
      <Link
        to={isEdit ? `/training/${courseId}` : '/training'}
        className="mb-4 inline-flex items-center gap-2 font-bold text-navy hover:underline"
      >
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
        {isEdit ? 'الرجوع للدورة' : 'الرجوع للتدريب'}
      </Link>
      <h1 className="mb-5 text-2xl font-black text-navy lg:text-[30px]">
        {isEdit ? 'تعديل الدورة التدريبية' : 'دورة تدريبية جديدة'}
      </h1>

      <form
        onSubmit={submit(TRAINING_COURSE_STATUSES.PUBLISHED)}
        className="space-y-5 rounded-[18px] border border-[#e2e8f0] bg-white p-5 shadow-card lg:p-7"
      >
        <div>
          <Label htmlFor="training-title">اسم الدورة *</Label>
          <Input
            id="training-title"
            value={titleAr}
            onChange={(e) => setTitleAr(e.target.value)}
            required
            minLength={3}
            placeholder="مثال: دورة معايير الاعتماد الأكاديمي"
          />
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <Label htmlFor="training-lecturer">اسم المحاضر *</Label>
            <Input
              id="training-lecturer"
              value={lecturerNameAr}
              onChange={(e) => setLecturerNameAr(e.target.value)}
              required
              minLength={3}
            />
          </div>
          <div>
            <Label htmlFor="training-place">مكان الدورة</Label>
            <Input
              id="training-place"
              value={placeAr}
              onChange={(e) => setPlaceAr(e.target.value)}
              placeholder="مثال: قاعة المؤتمرات الرئيسية"
            />
          </div>
          <div>
            <Label htmlFor="training-starts-at">ميعاد الدورة *</Label>
            <Input
              id="training-starts-at"
              type="datetime-local"
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
              required
            />
          </div>
          <div>
            <Label htmlFor="training-audience">الفئة المستهدفة *</Label>
            <Select
              id="training-audience"
              value={audience}
              onChange={(e) =>
                setAudience(e.target.value as TrainingAudience)
              }
            >
              {TRAINING_AUDIENCE_VALUES.map((value) => (
                <option key={value} value={value}>
                  {TRAINING_AUDIENCE_LABELS_AR[value]}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div>
          <Label htmlFor="training-description">تفاصيل الدورة</Label>
          <Textarea
            id="training-description"
            value={descriptionAr}
            onChange={(e) => setDescriptionAr(e.target.value)}
            rows={4}
            placeholder="اكتب تفاصيل الدورة وأهدافها"
          />
        </div>

        <fieldset>
          <legend className="mb-2 text-sm font-bold text-navy">
            الدورة دي لمين؟ *
          </legend>
          {permissions?.canTargetUniversity ? (
            <div className="mb-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setScope(TRAINING_SCOPES.UNIVERSITY)}
                className={
                  scope === TRAINING_SCOPES.UNIVERSITY
                    ? 'rounded-full bg-navy px-4 py-2 text-sm font-extrabold text-white'
                    : 'rounded-full border border-[#e2e8f0] bg-white px-4 py-2 text-sm font-bold text-navy hover:bg-navy-tint'
                }
              >
                الجامعة كلها
              </button>
              <button
                type="button"
                onClick={() => setScope(TRAINING_SCOPES.FACULTIES)}
                className={
                  scope === TRAINING_SCOPES.FACULTIES
                    ? 'rounded-full bg-navy px-4 py-2 text-sm font-extrabold text-white'
                    : 'rounded-full border border-[#e2e8f0] bg-white px-4 py-2 text-sm font-bold text-navy hover:bg-navy-tint'
                }
              >
                كليات معينة
              </button>
            </div>
          ) : null}
          {scope === TRAINING_SCOPES.FACULTIES ? (
            <div className="grid gap-2 sm:grid-cols-2">
              {targetableFaculties.map((faculty) => (
                <label
                  key={faculty.facultyId}
                  className="flex cursor-pointer items-center gap-2.5 rounded-[11px] border border-[#e2e8f0] px-3.5 py-2.5 font-semibold text-navy hover:bg-navy-tint"
                >
                  <input
                    type="checkbox"
                    checked={targetFacultyIds.includes(faculty.facultyId)}
                    onChange={() => toggleFaculty(faculty.facultyId)}
                    className="h-4 w-4 accent-[#122f4a]"
                  />
                  {faculty.facultyNameAr}
                </label>
              ))}
            </div>
          ) : (
            <p className="text-sm font-semibold text-[#64748b]">
              الدورة هتظهر عند كل الكليات.
            </p>
          )}
        </fieldset>

        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <Label htmlFor="training-form-url">
              لينك نموذج تقييم الحاضرين (اختياري)
            </Label>
            <Input
              id="training-form-url"
              type="url"
              dir="ltr"
              value={externalFormUrl}
              onChange={(e) => setExternalFormUrl(e.target.value)}
              placeholder="https://forms.gle/…"
            />
          </div>
          <div>
            <Label htmlFor="training-extra-url">لينك إضافي (اختياري)</Label>
            <Input
              id="training-extra-url"
              type="url"
              dir="ltr"
              value={extraLinkUrl}
              onChange={(e) => setExtraLinkUrl(e.target.value)}
              placeholder="https://…"
            />
          </div>
        </div>

        {errorAr ? (
          <p className="rounded-[11px] border border-[#f3b8c6] bg-[#fff1f2] px-4 py-3 font-bold text-[#be123c]">
            {errorAr}
          </p>
        ) : null}

        <div className="flex flex-wrap gap-3">
          {isEdit ? (
            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="rounded-[12px] bg-navy px-6 py-2.5 font-extrabold text-white transition-colors hover:bg-navy-light disabled:opacity-60"
            >
              {saveMutation.isPending ? 'جاري الحفظ…' : 'حفظ التعديلات'}
            </button>
          ) : (
            <>
              <button
                type="submit"
                disabled={saveMutation.isPending}
                className="rounded-[12px] bg-navy px-6 py-2.5 font-extrabold text-white transition-colors hover:bg-navy-light disabled:opacity-60"
              >
                {saveMutation.isPending ? 'جاري النشر…' : 'نشر'}
              </button>
              <button
                type="button"
                disabled={saveMutation.isPending}
                onClick={(event) =>
                  submit(TRAINING_COURSE_STATUSES.DRAFT)(event)
                }
                className="rounded-[12px] border border-navy bg-white px-6 py-2.5 font-extrabold text-navy transition-colors hover:bg-navy-tint disabled:opacity-60"
              >
                حفظ كمسودة
              </button>
            </>
          )}
        </div>
      </form>
    </div>
  );
}
