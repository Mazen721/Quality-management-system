import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  CalendarDays,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  MapPin,
  Pencil,
  Star,
  Trash2,
  Upload,
  User,
} from 'lucide-react';
import {
  TRAINING_ATTACHMENT_KINDS,
  TRAINING_ATTACHMENT_KIND_LABELS_AR,
  TRAINING_ATTACHMENT_KIND_VALUES,
  TRAINING_AUDIENCE_LABELS_AR,
  TRAINING_COURSE_STATUSES,
  TRAINING_EVALUATION_QUESTIONS,
  type TrainingAttachmentDto,
  type TrainingAttachmentKind,
  type TrainingCourseDto,
  type TrainingEvaluationQuestionKey,
} from '@qms/shared';
import { LoadingSkeleton } from '@/components/shared/LoadingSkeleton';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/form-fields';
import { ModalSheet } from '@/components/ui/modal-sheet';
import { ApiClientError } from '@/lib/api-client';
import {
  deleteTrainingAttachment,
  deleteTrainingCourse,
  evaluateTrainingCourse,
  fetchTrainingCourse,
  openTrainingAttachment,
  publishTrainingCourse,
  unpublishTrainingCourse,
  uploadTrainingAttachment,
} from './training.api';
import {
  formatFileSize,
  formatTrainingDateTime,
  scopeLabelAr,
} from './training-format';

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof ApiClientError ? err.messageAr : fallback;
}

function AttachmentDeleteConfirmModal({
  attachment,
  errorAr,
  isDeleting,
  onCancel,
  onConfirm,
}: {
  attachment: TrainingAttachmentDto | null;
  errorAr: string | null;
  isDeleting: boolean;
  onCancel: () => void;
  onConfirm: (attachment: TrainingAttachmentDto) => void;
}) {
  return (
    <ModalSheet
      open={Boolean(attachment)}
      onClose={() => {
        if (!isDeleting) onCancel();
      }}
      titleAr="تأكيد حذف المرفق"
    >
      {attachment ? (
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-[#334155]">
            هل أنت متأكد من حذف «{attachment.originalFilename}»؟ لا يمكن التراجع
            عن هذا الإجراء.
          </p>
          {errorAr ? (
            <div
              role="alert"
              className="rounded-[10px] border border-[#fca5a5] bg-[#fee2e2] px-3.5 py-2.5 text-sm text-[#7f1d1d]"
            >
              {errorAr}
            </div>
          ) : null}
          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="secondary"
              disabled={isDeleting}
              onClick={onCancel}
            >
              إلغاء
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={isDeleting}
              onClick={() => onConfirm(attachment)}
            >
              {isDeleting ? 'جاري الحذف...' : 'حذف المرفق'}
            </Button>
          </div>
        </div>
      ) : null}
    </ModalSheet>
  );
}

function RatingPicker({
  labelAr,
  value,
  onChange,
}: {
  labelAr: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="min-w-36 font-bold text-navy">{labelAr}</span>
      <div className="flex gap-1" role="radiogroup" aria-label={labelAr}>
        {[1, 2, 3, 4, 5].map((rating) => (
          <button
            key={rating}
            type="button"
            role="radio"
            aria-checked={value === rating}
            aria-label={`${labelAr}: ${rating} من 5`}
            onClick={() => onChange(rating)}
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg hover:bg-navy-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
          >
            <Star
              className={
                rating <= value
                  ? 'h-6 w-6 fill-gold text-gold'
                  : 'h-6 w-6 text-[#cbd5e1]'
              }
              aria-hidden="true"
            />
          </button>
        ))}
      </div>
      <span className="tabular-nums text-sm font-semibold text-[#64748b]">
        {value > 0 ? `${value} من 5` : 'اختار تقييم'}
      </span>
    </div>
  );
}

export function TrainingCoursePage() {
  const { courseId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadKind, setUploadKind] = useState<TrainingAttachmentKind>(
    TRAINING_ATTACHMENT_KINDS.PHOTO,
  );
  const [ratings, setRatings] = useState<
    Record<TrainingEvaluationQuestionKey, number>
  >({
    overallRating: 0,
    lecturerRating: 0,
    contentRating: 0,
    organizationRating: 0,
    benefitRating: 0,
  });
  const [notesAr, setNotesAr] = useState('');
  const [actionErrorAr, setActionErrorAr] = useState<string | null>(null);
  const [noticeAr, setNoticeAr] = useState<string | null>(null);
  const [pendingAttachmentDelete, setPendingAttachmentDelete] =
    useState<TrainingAttachmentDto | null>(null);

  const courseQuery = useQuery({
    queryKey: ['training-course', courseId],
    queryFn: () => fetchTrainingCourse(courseId!),
    enabled: Boolean(courseId),
    refetchOnWindowFocus: false,
  });

  const applyCourse = (course: TrainingCourseDto) => {
    queryClient.setQueryData(['training-course', course.id], course);
    void queryClient.invalidateQueries({ queryKey: ['training-courses'] });
  };

  const statusMutation = useMutation({
    mutationFn: (action: 'publish' | 'unpublish') =>
      action === 'publish'
        ? publishTrainingCourse(courseId!)
        : unpublishTrainingCourse(courseId!),
    onSuccess: (course) => {
      applyCourse(course);
      setNoticeAr(
        course.status === TRAINING_COURSE_STATUSES.PUBLISHED
          ? 'الدورة اتنشرت وبقت ظاهرة في نطاقها.'
          : 'الدورة رجعت مسودة ومش ظاهرة غير ليك وللمركز.',
      );
    },
    onError: (err) =>
      setActionErrorAr(errorMessage(err, 'تعذر تغيير حالة الدورة.')),
  });

  const deleteMutation = useMutation({
    mutationFn: () => deleteTrainingCourse(courseId!),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['training-courses'] });
      navigate('/training');
    },
    onError: (err) =>
      setActionErrorAr(errorMessage(err, 'تعذر حذف الدورة.')),
  });

  const uploadMutation = useMutation({
    mutationFn: (file: File) =>
      uploadTrainingAttachment(courseId!, uploadKind, file),
    onSuccess: (course) => {
      applyCourse(course);
      setNoticeAr('المرفق اترفع على الدورة.');
    },
    onError: (err) =>
      setActionErrorAr(errorMessage(err, 'تعذر رفع المرفق.')),
  });

  const deleteAttachmentMutation = useMutation({
    mutationFn: (attachmentId: string) =>
      deleteTrainingAttachment(courseId!, attachmentId),
    onSuccess: (course) => {
      applyCourse(course);
      setPendingAttachmentDelete(null);
      setActionErrorAr(null);
      setNoticeAr('المرفق اتحذف.');
    },
    onError: (err) =>
      setActionErrorAr(errorMessage(err, 'تعذر حذف المرفق.')),
  });

  const requestAttachmentDelete = (attachment: TrainingAttachmentDto) => {
    setActionErrorAr(null);
    setNoticeAr(null);
    setPendingAttachmentDelete(attachment);
  };

  const evaluateMutation = useMutation({
    mutationFn: () =>
      evaluateTrainingCourse(courseId!, {
        ...ratings,
        notesAr: notesAr.trim() || null,
      }),
    onSuccess: (course) => {
      applyCourse(course);
      setNoticeAr('تقييمك اتسجل، شكرًا.');
    },
    onError: (err) =>
      setActionErrorAr(errorMessage(err, 'تعذر تسجيل التقييم.')),
  });

  if (courseQuery.isPending) {
    return (
      <div className="mx-auto max-w-[980px]">
        <div className="mb-4 h-5 w-32 animate-pulse rounded bg-[#e2e8f0]" />
        <LoadingSkeleton variant="rows" count={5} />
      </div>
    );
  }

  if (courseQuery.isError || !courseQuery.data) {
    return (
      <div className="mx-auto max-w-xl rounded-[18px] border border-[#f3b8c6] bg-[#fff1f2] p-6 text-center">
        <p className="font-bold text-[#be123c]">
          {errorMessage(courseQuery.error, 'تعذر تحميل الدورة.')}
        </p>
        <Link
          to="/training"
          className="mt-4 inline-flex min-h-11 items-center rounded-[11px] bg-navy px-5 py-2.5 font-extrabold text-white hover:bg-navy-light"
        >
          الرجوع للتدريب
        </Link>
      </div>
    );
  }

  const course = courseQuery.data;
  const photos = course.attachments.filter(
    (a) => a.kind === TRAINING_ATTACHMENT_KINDS.PHOTO,
  );
  const documents = course.attachments.filter(
    (a) => a.kind !== TRAINING_ATTACHMENT_KINDS.PHOTO,
  );
  const allRated = TRAINING_EVALUATION_QUESTIONS.every(
    (q) => ratings[q.key] >= 1,
  );

  const openAttachment = (attachmentId: string) => {
    setActionErrorAr(null);
    openTrainingAttachment(course.id, attachmentId).catch((err: unknown) =>
      setActionErrorAr(errorMessage(err, 'تعذر فتح المرفق.')),
    );
  };

  return (
    <div className="mx-auto max-w-[980px]">
      <Link
        to="/training"
        className="mb-4 inline-flex min-h-11 items-center gap-2 font-bold text-navy hover:underline"
      >
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
        الرجوع للتدريب
      </Link>

      <section className="rounded-[18px] border border-[#e2e8f0] bg-white p-5 shadow-card lg:p-7">
        <div className="flex flex-wrap items-start gap-3">
          <h1 className="flex-1 text-2xl font-black leading-snug text-navy">
            {course.titleAr}
          </h1>
          <span
            className={
              course.status === TRAINING_COURSE_STATUSES.DRAFT
                ? 'rounded-full bg-[#e2e8f0] px-3 py-1 text-[13px] font-extrabold text-[#475569]'
                : 'rounded-full bg-[#dcfce7] px-3 py-1 text-[13px] font-extrabold text-[#15803d]'
            }
          >
            {course.status === TRAINING_COURSE_STATUSES.DRAFT
              ? 'مسودة'
              : 'معلنة'}
          </span>
        </div>

        <div className="mt-4 space-y-1.5 font-semibold text-[#475569]">
          <p className="flex items-center gap-2">
            <CalendarDays className="h-4 w-4 text-gold" aria-hidden="true" />
            {formatTrainingDateTime(course.startsAt)}
          </p>
          <p className="flex items-center gap-2">
            <User className="h-4 w-4 text-gold" aria-hidden="true" />
            المحاضر: {course.lecturerNameAr}
          </p>
          {course.placeAr ? (
            <p className="flex items-center gap-2">
              <MapPin className="h-4 w-4 text-gold" aria-hidden="true" />
              {course.placeAr}
            </p>
          ) : null}
        </div>

        <p className="mt-3 font-bold text-navy">
          {scopeLabelAr(course)}
          <span className="font-semibold text-[#64748b]">
            {' '}
            · الفئة المستهدفة: {TRAINING_AUDIENCE_LABELS_AR[course.audience]}
            {course.createdByNameAr
              ? ` · أنشأها ${course.createdByNameAr}`
              : ''}
          </span>
        </p>

        {course.descriptionAr ? (
          <p className="mt-4 whitespace-pre-line leading-relaxed text-navy-dark">
            {course.descriptionAr}
          </p>
        ) : null}

        <div className="mt-4 flex flex-wrap gap-3">
          {course.externalFormUrl ? (
            <a
              href={course.externalFormUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-[11px] border border-navy px-4 py-2 font-extrabold text-navy hover:bg-navy-tint"
            >
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              نموذج تقييم الحاضرين
            </a>
          ) : null}
          {course.extraLinkUrl ? (
            <a
              href={course.extraLinkUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-[11px] border border-navy px-4 py-2 font-extrabold text-navy hover:bg-navy-tint"
            >
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              لينك إضافي
            </a>
          ) : null}
        </div>

        {course.permissions.canEdit ? (
          <div className="mt-5 flex flex-wrap gap-2.5 border-t border-[#e2e8f0] pt-4">
            <Link
              to={`/training/${course.id}/edit`}
              className="inline-flex items-center gap-2 rounded-[11px] border border-navy px-4 py-2 font-extrabold text-navy hover:bg-navy-tint"
            >
              <Pencil className="h-4 w-4" aria-hidden="true" />
              تعديل
            </Link>
            {course.permissions.canPublish ? (
              <button
                type="button"
                disabled={statusMutation.isPending}
                onClick={() => statusMutation.mutate('publish')}
                className="rounded-[11px] bg-navy px-5 py-2 font-extrabold text-white hover:bg-navy-light disabled:opacity-60"
              >
                نشر الدورة
              </button>
            ) : null}
            {course.permissions.canUnpublish ? (
              <button
                type="button"
                disabled={statusMutation.isPending}
                onClick={() => statusMutation.mutate('unpublish')}
                className="rounded-[11px] border border-navy px-4 py-2 font-extrabold text-navy hover:bg-navy-tint disabled:opacity-60"
              >
                إرجاع لمسودة
              </button>
            ) : null}
            <button
              type="button"
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (
                  window.confirm(
                    `متأكد إنك عايز تحذف دورة «${course.titleAr}» بمرفقاتها وتقييماتها؟`,
                  )
                ) {
                  deleteMutation.mutate();
                }
              }}
              className="inline-flex items-center gap-2 rounded-[11px] border border-[#f3b8c6] px-4 py-2 font-extrabold text-[#be123c] hover:bg-[#fff1f2] disabled:opacity-60"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              حذف
            </button>
          </div>
        ) : null}
      </section>

      {noticeAr ? (
        <p className="mt-4 rounded-[11px] border border-[#bbf7d0] bg-[#f0fdf4] px-4 py-3 font-bold text-[#15803d]">
          {noticeAr}
        </p>
      ) : null}
      {actionErrorAr ? (
        <p
          role="alert"
          className="fixed inset-x-4 bottom-24 z-50 mx-auto max-w-xl rounded-[11px] border border-[#f3b8c6] bg-[#fff1f2] px-4 py-3 font-bold text-[#be123c] shadow-modal lg:bottom-6"
        >
          {actionErrorAr}
        </p>
      ) : null}

      <section className="mt-5 rounded-[18px] border border-[#e2e8f0] bg-white p-5 shadow-card lg:p-7">
        <h2 className="text-lg font-black text-navy">مرفقات الدورة</h2>
        <p className="mt-1 text-sm font-semibold text-[#64748b]">
          صور الدورة وتقريرها وتقرير تحليل نتائج التقييم
        </p>

        {photos.length > 0 ? (
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {photos.map((photo) => (
              <div
                key={photo.id}
                className="rounded-[12px] border border-[#e2e8f0] p-3"
              >
                <button
                  type="button"
                  onClick={() => openAttachment(photo.id)}
                  className="flex w-full flex-col items-center gap-2 py-3 font-bold text-navy hover:underline"
                >
                  <ImageIcon className="h-8 w-8 text-gold" aria-hidden="true" />
                  <span className="break-all text-sm">
                    {photo.originalFilename}
                  </span>
                </button>
                <div className="flex items-center justify-between text-xs font-semibold text-[#64748b]">
                  <span>{formatFileSize(photo.byteSize)}</span>
                  {photo.canDelete ? (
                    <button
                      type="button"
                      aria-label={`حذف ${photo.originalFilename}`}
                      disabled={deleteAttachmentMutation.isPending}
                      onClick={() => requestAttachmentDelete(photo)}
                      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[#be123c] hover:bg-[#fff1f2] disabled:opacity-60"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        ) : null}

        {documents.length > 0 ? (
          <ul className="mt-4 divide-y divide-[#e2e8f0]">
            {documents.map((doc) => (
              <li key={doc.id} className="flex items-center gap-3 py-3">
                <FileText
                  className="h-5 w-5 shrink-0 text-gold"
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => openAttachment(doc.id)}
                    className="inline-flex min-h-11 items-center break-all text-start font-bold text-navy hover:underline"
                  >
                    {doc.originalFilename}
                  </button>
                  <p className="text-xs font-semibold text-[#64748b]">
                    {TRAINING_ATTACHMENT_KIND_LABELS_AR[doc.kind]} ·{' '}
                    {formatFileSize(doc.byteSize)}
                    {doc.uploadedByNameAr
                      ? ` · رفعها ${doc.uploadedByNameAr}`
                      : ''}
                  </p>
                </div>
                {doc.canDelete ? (
                  <button
                    type="button"
                    aria-label={`حذف ${doc.originalFilename}`}
                    disabled={deleteAttachmentMutation.isPending}
                    onClick={() => requestAttachmentDelete(doc)}
                    className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[#be123c] hover:bg-[#fff1f2] disabled:opacity-60"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}

        {course.attachments.length === 0 ? (
          <p className="mt-4 font-semibold text-[#64748b]">
            لسه مفيش مرفقات على الدورة دي.
          </p>
        ) : null}

        {course.permissions.canUploadAttachments ? (
          <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-[#e2e8f0] pt-4">
            <label htmlFor="training-upload-kind" className="font-bold text-navy">
              نوع المرفق
            </label>
            <select
              id="training-upload-kind"
              value={uploadKind}
              onChange={(e) =>
                setUploadKind(e.target.value as TrainingAttachmentKind)
              }
              className="rounded-[11px] border border-[#cbd5e1] bg-white px-3 py-2 font-semibold text-navy"
            >
              {TRAINING_ATTACHMENT_KIND_VALUES.map((kind) => (
                <option key={kind} value={kind}>
                  {TRAINING_ATTACHMENT_KIND_LABELS_AR[kind]}
                </option>
              ))}
            </select>
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              accept={
                uploadKind === TRAINING_ATTACHMENT_KINDS.PHOTO
                  ? '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp'
                  : '.pdf,.docx,.xlsx'
              }
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) {
                  setActionErrorAr(null);
                  setNoticeAr(null);
                  uploadMutation.mutate(file);
                }
              }}
            />
            <button
              type="button"
              disabled={uploadMutation.isPending}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-[11px] bg-navy px-5 py-2 font-extrabold text-white hover:bg-navy-light disabled:opacity-60"
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              {uploadMutation.isPending ? 'جاري الرفع…' : 'رفع مرفق'}
            </button>
            <span className="text-xs font-semibold text-[#64748b]">
              الصور JPG/PNG/WEBP لحد 10 ميجابايت، والتقارير PDF/DOCX/XLSX لحد
              25 ميجابايت
            </span>
          </div>
        ) : null}
      </section>

      <section className="mt-5 rounded-[18px] border border-[#e2e8f0] bg-white p-5 shadow-card lg:p-7">
        <h2 className="text-lg font-black text-navy">تقييم الدورة</h2>
        {course.evaluationSummary.evaluatorsCount > 0 ? (
          <div className="mt-3 space-y-1.5">
            <p className="font-bold text-navy">
              عدد المقيمين:{' '}
              <span className="tabular-nums">
                {course.evaluationSummary.evaluatorsCount}
              </span>
            </p>
            {TRAINING_EVALUATION_QUESTIONS.map((question) => (
              <p
                key={question.key}
                className="flex items-center gap-2 font-semibold text-[#475569]"
              >
                <Star
                  className="h-4 w-4 fill-gold text-gold"
                  aria-hidden="true"
                />
                {question.labelAr}:{' '}
                <span className="tabular-nums font-extrabold text-navy">
                  {course.evaluationSummary.averages[question.key] ?? '—'}
                </span>{' '}
                من 5
              </p>
            ))}
          </div>
        ) : (
          <p className="mt-2 font-semibold text-[#64748b]">
            لسه مفيش تقييمات جوه السيستم على الدورة دي.
          </p>
        )}

        {course.myEvaluation ? (
          <p className="mt-4 rounded-[11px] bg-navy-tint px-4 py-3 font-bold text-navy">
            انت قيمت الدورة دي: التقييم العام{' '}
            <span className="tabular-nums">
              {course.myEvaluation.overallRating}
            </span>{' '}
            من 5، والمحاضر{' '}
            <span className="tabular-nums">
              {course.myEvaluation.lecturerRating}
            </span>{' '}
            من 5.
          </p>
        ) : course.permissions.canEvaluate ? (
          <form
            className="mt-5 space-y-4 border-t border-[#e2e8f0] pt-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!allRated) {
                setActionErrorAr('قيّم كل الأسئلة من 1 لـ5 قبل الإرسال.');
                return;
              }
              setActionErrorAr(null);
              evaluateMutation.mutate();
            }}
          >
            <p className="font-extrabold text-navy">قيّم الدورة</p>
            {TRAINING_EVALUATION_QUESTIONS.map((question) => (
              <RatingPicker
                key={question.key}
                labelAr={question.labelAr}
                value={ratings[question.key]}
                onChange={(value) =>
                  setRatings((current) => ({
                    ...current,
                    [question.key]: value,
                  }))
                }
              />
            ))}
            <div>
              <label
                htmlFor="training-evaluation-notes"
                className="mb-1.5 block text-sm font-bold text-navy"
              >
                ملاحظات (اختياري)
              </label>
              <Textarea
                id="training-evaluation-notes"
                value={notesAr}
                onChange={(e) => setNotesAr(e.target.value)}
                rows={3}
              />
            </div>
            <button
              type="submit"
              disabled={evaluateMutation.isPending}
              className="rounded-[12px] bg-navy px-6 py-2.5 font-extrabold text-white hover:bg-navy-light disabled:opacity-60"
            >
              {evaluateMutation.isPending ? 'جاري الإرسال…' : 'إرسال التقييم'}
            </button>
          </form>
        ) : course.permissions.evaluateBlockedReasonAr ? (
          <p className="mt-4 font-semibold text-[#64748b]">
            {course.permissions.evaluateBlockedReasonAr}
          </p>
        ) : null}
      </section>

      <AttachmentDeleteConfirmModal
        attachment={pendingAttachmentDelete}
        errorAr={actionErrorAr}
        isDeleting={deleteAttachmentMutation.isPending}
        onCancel={() => setPendingAttachmentDelete(null)}
        onConfirm={(attachment) =>
          deleteAttachmentMutation.mutate(attachment.id)
        }
      />
    </div>
  );
}
