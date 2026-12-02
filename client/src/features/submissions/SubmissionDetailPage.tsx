import { useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  FolderCheck,
  Lock,
  UploadCloud,
  UserPlus,
} from 'lucide-react';
import {
  SUBMISSION_STATUSES,
  USER_ROLES,
  type AllowedStatusAction,
  type DocumentVersionDto,
  type SubmissionDetailDto,
  type SubmissionStatus,
} from '@qms/shared';
import { AuditTimeline } from '@/components/shared/AuditTimeline';
import { EmptyStateCard } from '@/components/shared/EmptyStateCard';
import { FileUploadDropzone } from '@/components/shared/FileUploadDropzone';
import { LoadingSkeleton } from '@/components/shared/LoadingSkeleton';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { VersionListCard } from '@/components/shared/VersionListCard';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Textarea } from '@/components/ui/form-fields';
import { useAuth } from '@/features/auth/useAuth';
import {
  EventClosureBadge,
  EventPriorityBadge,
} from '@/features/events/EventBadges';
import { formatArabicDateTime } from '@/features/events/event-formatters';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { AssignReviewerModal } from './AssignReviewerModal';
import { StatusTransitionModal } from './StatusTransitionModal';
import { StatusDotWord } from './SubmissionsTableCard';
import {
  InactiveReviewerAlertBadge,
  SubmissionTargetBadge,
} from './SubmissionScopeBadge';
import {
  openSubmissionVersionFile,
  uploadSubmissionVersion,
} from './submission-api';

function getActionButtonVariant(
  action: AllowedStatusAction,
): 'gold' | 'primary' | 'secondary' | 'danger' {
  if (action.toStatus === SUBMISSION_STATUSES.FINALLY_APPROVED) {
    return 'gold';
  }
  if (action.toStatus === SUBMISSION_STATUSES.REVIEWED) {
    return 'primary';
  }
  if (action.toStatus === SUBMISSION_STATUSES.REJECTED) {
    return 'danger';
  }
  return 'secondary';
}


const JOURNEY_STEPS_AR = [
  'الكلية ترفع الملف',
  'المركز يوجّهه لمراجع',
  'المراجع يراجع',
  'الاعتماد الأخير',
] as const;

function journeyState(status: string): { current: number; noteAr: string } {
  switch (status) {
    case 'REQUIRED':
      return { current: 0, noteAr: 'الملف لسه عند الكلية — مستني يترفع.' };
    case 'UPLOADED_READY':
      return {
        current: 1,
        noteAr: 'الملف اترفع ووصل المركز — مستني يتوجّه لمراجع.',
      };
    case 'UNDER_REVIEW':
      return { current: 2, noteAr: 'الملف عند المراجع دلوقتي — بيتراجع.' };
    case 'REVIEWED':
      return {
        current: 3,
        noteAr: 'المراجع خلّص وقبله — مستني الاعتماد الأخير من المركز.',
      };
    case 'NEEDS_MODIFICATION':
      return {
        current: 0,
        noteAr: 'الملف رجع للكلية عشان يتعدّل ويترفع من جديد.',
      };
    case 'FINALLY_APPROVED':
      return { current: 4, noteAr: 'الملف خلّص رحلته كلها واتعتمد نهائياً.' };
    case 'REJECTED':
      return {
        current: 2,
        noteAr: 'الملف اترفض — شوف آخر ملاحظة تحت عشان تعرف السبب.',
      };
    case 'CANCELLED':
      return { current: 0, noteAr: 'الملف ده اتلغى ومش مطلوب خلاص.' };
    default:
      return { current: 0, noteAr: '' };
  }
}

function JourneyStrip({ status }: { status: string }) {
  const { current, noteAr } = journeyState(status);
  return (
    <div className="border-t border-[#f1f5f9] px-4 py-4 lg:px-6">
      <div className="flex items-start">
        {JOURNEY_STEPS_AR.map((labelAr, idx) => {
          const done = idx < current;
          const isCurrent = idx === current;
          return (
            <div
              key={labelAr}
              className="relative flex flex-1 flex-col items-center text-center"
            >
              {idx > 0 && idx < JOURNEY_STEPS_AR.length - 1 ? (
                <span
                  className={`absolute top-4 right-1/2 h-0.5 w-full ${
                    idx <= current ? 'bg-navy' : 'bg-[#e2e8f0]'
                  }`}
                  aria-hidden="true"
                />
              ) : null}
              <span
                className={`relative z-10 flex h-8 w-8 items-center justify-center rounded-full text-xs font-extrabold ${
                  done
                    ? 'bg-navy text-white'
                    : isCurrent
                      ? 'bg-gold text-white ring-4 ring-[#f0e3b2]'
                      : 'bg-[#e2e8f0] text-[#64748b]'
                }`}
              >
                {done ? (
                  <Check className="h-4 w-4" aria-hidden="true" />
                ) : (
                  idx + 1
                )}
              </span>
              <span
                className={`mt-1.5 px-1 text-[0.6875rem] leading-snug font-bold lg:text-xs ${
                  isCurrent
                    ? 'text-navy-dark'
                    : done
                      ? 'text-navy'
                      : 'text-[#94a3b8]'
                }`}
              >
                {labelAr}
              </span>
            </div>
          );
        })}
      </div>
      <p className="mt-3 text-center text-sm font-semibold text-[#475569]">
        {noteAr}
      </p>
    </div>
  );
}

export function SubmissionDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadNoteAr, setUploadNoteAr] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadErrorAr, setUploadErrorAr] = useState<string | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);

  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [pendingAction, setPendingAction] =
    useState<AllowedStatusAction | null>(null);
  const [downloadingVersion, setDownloadingVersion] = useState<number | null>(
    null,
  );
  const [feedbackBanner, setFeedbackBanner] = useState<{
    kind: 'success' | 'error';
    messageAr: string;
  } | null>(null);

  const isReviewer = user?.role === USER_ROLES.REVIEWER;
  const backRoute = isReviewer ? '/reviews' : '/submissions';
  const backLabelAr = isReviewer
    ? 'العودة إلى قائمة المراجعات'
    : 'العودة إلى قائمة التسليمات';

  const detailQuery = useQuery({
    queryKey: ['submissions', 'detail', id],
    enabled: Boolean(id),
    queryFn: async () => {
      const res = await apiRequest<SubmissionDetailDto>(`/submissions/${id}`);
      return res.data;
    },
  });

  const invalidateAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['submissions', 'detail', id] }),
      queryClient.invalidateQueries({ queryKey: ['submissions'] }),
      queryClient.invalidateQueries({ queryKey: ['events'] }),
    ]);
  };

  const assignMutation = useMutation({
    mutationFn: async (params: {
      submissionId: string;
      reviewerId: string;
      noteAr: string | null;
    }) => {
      const res = await apiRequest<SubmissionDetailDto>(
        `/submissions/${params.submissionId}/assign-reviewer`,
        {
          method: 'PATCH',
          body: { reviewerId: params.reviewerId, noteAr: params.noteAr },
        },
      );
      return res.data;
    },
    onSuccess: async (updated) => {
      queryClient.setQueryData(['submissions', 'detail', id], updated);
      await invalidateAll();
      setFeedbackBanner({
        kind: 'success',
        messageAr: 'تم توجيه التسليم إلى المراجع بنجاح.',
      });
    },
  });

  const transitionMutation = useMutation({
    mutationFn: async (params: {
      toStatus: SubmissionStatus;
      noteAr: string | null;
      expectedCurrentStatus: SubmissionStatus;
    }) => {
      const res = await apiRequest<SubmissionDetailDto>(
        `/submissions/${id}/status`,
        {
          method: 'PATCH',
          body: params,
        },
      );
      return res.data;
    },
    onSuccess: async (updated) => {
      queryClient.setQueryData(['submissions', 'detail', id], updated);
      await invalidateAll();
      setFeedbackBanner({
        kind: 'success',
        messageAr: 'تم تحديث حالة التسليم وتوثيقها في السجل الزمني.',
      });
    },
  });

  const addNoteMutation = useMutation({
    mutationFn: async (contentAr: string) => {
      await apiRequest(`/submissions/${id}/notes`, {
        method: 'POST',
        body: { contentAr },
      });
    },
    onSuccess: async () => {
      await invalidateAll();
      setFeedbackBanner({
        kind: 'success',
        messageAr: 'تمت إضافة الملاحظة إلى المسار الزمني.',
      });
    },
  });

  const handleUploadSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!id || !selectedFile) {
      setUploadErrorAr('يرجى اختيار ملف الوثيقة أولاً قبل الرفع.');
      return;
    }

    const trimmedNote = uploadNoteAr.trim();
    if (trimmedNote.length === 1) {
      setUploadErrorAr('ملاحظة الرفع يجب أن لا تقل عن حرفين أو تُترك فارغة.');
      return;
    }

    const controller = new AbortController();
    uploadAbortRef.current = controller;
    setUploading(true);
    setUploadProgress(0);
    setUploadErrorAr(null);
    setFeedbackBanner(null);

    try {
      const updated = await uploadSubmissionVersion({
        submissionId: id,
        file: selectedFile,
        uploadNoteAr: trimmedNote || undefined,
        onProgress: setUploadProgress,
        signal: controller.signal,
      });
      queryClient.setQueryData(['submissions', 'detail', id], updated);
      await invalidateAll();
      setSelectedFile(null);
      setUploadNoteAr('');
      setFeedbackBanner({
        kind: 'success',
        messageAr: `تم رفع الإصدار v${updated.currentVersionNumber} بنجاح وأصبح جاهزاً للمراجعة.`,
      });
    } catch (err) {
      const message =
        err instanceof ApiClientError
          ? err.messageAr
          : 'تعذر رفع الإصدار، يرجى المحاولة مرة أخرى.';
      setUploadErrorAr(message);
    } finally {
      uploadAbortRef.current = null;
      setUploading(false);
    }
  };

  const handleVersionFile = async (
    version: DocumentVersionDto,
    mode: 'inline' | 'attachment',
  ) => {
    if (!id) return;
    setDownloadingVersion(version.versionNumber);
    setFeedbackBanner(null);
    try {
      await openSubmissionVersionFile({
        submissionId: id,
        versionNumber: version.versionNumber,
        filename: version.originalFilename,
        mode,
      });
    } catch (err) {
      setFeedbackBanner({
        kind: 'error',
        messageAr:
          err instanceof ApiClientError
            ? err.messageAr
            : 'تعذر فتح أو تحميل ملف الإصدار.',
      });
    } finally {
      setDownloadingVersion(null);
    }
  };

  if (detailQuery.isLoading) {
    return <LoadingSkeleton variant="cards" count={3} />;
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <EmptyStateCard
        icon={FolderCheck}
        titleAr="تعذر عرض تفاصيل التسليم"
        descriptionAr={
          detailQuery.error instanceof ApiClientError
            ? detailQuery.error.messageAr
            : 'التسليم المطلوب غير متاح أو ليس لديك صلاحية الوصول إليه.'
        }
        actionLabelAr={backLabelAr}
        onAction={() => navigate(backRoute)}
      />
    );
  }

  const detail = detailQuery.data;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to={backRoute}
          className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-navy hover:underline"
        >
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
          <span>{backLabelAr}</span>
        </Link>

        {!isReviewer ? (
          <Button asChild variant="secondary" size="sm">
            <Link to={`/events/${detail.eventId}`}>عرض تفاصيل الحدث</Link>
          </Button>
        ) : null}
      </div>

      {feedbackBanner ? (
        <div
          role={feedbackBanner.kind === 'error' ? 'alert' : 'status'}
          className={
            feedbackBanner.kind === 'error'
              ? 'flex items-start gap-2 rounded-[10px] border border-[#fca5a5] bg-[#fee2e2] px-4 py-3 text-sm text-[#7f1d1d]'
              : 'flex items-center gap-2 rounded-[12px] border border-[#86efac] bg-[#dcfce7] px-4 py-3 text-sm font-semibold text-[#14532d]'
          }
        >
          {feedbackBanner.kind === 'error' ? (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{feedbackBanner.messageAr}</span>
        </div>
      ) : null}

      {detail.event.isClosed ? (
        <div className="flex items-start gap-2 rounded-[10px] border border-[#cbd5e1] bg-surface-muted px-4 py-3 text-sm font-semibold text-[#475569]">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            تم إغلاق هذا الحدث من قبل إدارة المركز؛ جميع التعديلات ورفع
            الإصدارات موقوفة حالياً مع بقاء السجل والملفات متاحة للاطلاع
            والتحميل.
          </span>
        </div>
      ) : null}

      <Card>
        <CardHeader className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <StatusDotWord status={detail.status} />
            {detail.isOverdue ? (
              <span className="text-xs font-bold text-[#be123c]">متأخر</span>
            ) : null}
            <EventPriorityBadge priority={detail.event.priority} />
            {detail.requiresReviewerReassignment ? (
              <InactiveReviewerAlertBadge />
            ) : null}
          </div>

          <CardTitle className="text-xl text-navy-dark">
            {detail.event.titleAr}
          </CardTitle>
          <p className="text-sm text-[#475569]">{detail.event.descriptionAr}</p>
        </CardHeader>

        <JourneyStrip status={detail.status} />

        <CardContent className="grid gap-4 border-t border-[#f1f5f9] pt-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <span className="block text-xs text-[#64748b]">الكلية</span>
            <strong className="text-navy-dark">{detail.facultyNameAr}</strong>
          </div>
          <div>
            <span className="block text-xs text-[#64748b]">البرنامج</span>
            <strong className="text-navy-dark">
              {detail.programNameAr ?? 'على مستوى الكلية'}
            </strong>
          </div>
          <div>
            <span className="block text-xs text-[#64748b]">تاريخ الاستحقاق</span>
            <strong className="tabular-nums text-navy-dark">
              {formatArabicDateTime(detail.event.dueDate)}
            </strong>
          </div>
          <div>
            <span className="block text-xs text-[#64748b]">المراجع المسند</span>
            <strong className="text-navy-dark">
              {detail.assignedReviewer
                ? detail.assignedReviewer.fullNameAr
                : 'لم يُسند بعد'}
            </strong>
          </div>
        </CardContent>

        {(detail.canAssignReviewer || detail.allowedActions.length > 0) &&
        !detail.event.isClosed ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-[#f1f5f9] px-4 py-3.5 lg:px-6">
            <span className="text-xs font-bold text-[#64748b]">
              اللي تقدر تعمله دلوقتي:
            </span>
            {detail.canAssignReviewer ? (
              <Button
                type="button"
                variant={
                  detail.requiresReviewerReassignment ? 'gold' : 'primary'
                }
                onClick={() => setAssignModalOpen(true)}
              >
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                <span>
                  {detail.assignedReviewerId
                    ? 'إعادة توجيه المراجع'
                    : 'توجيه لمراجع'}
                </span>
              </Button>
            ) : null}
            {detail.allowedActions.map((action) => {
              const variant = getActionButtonVariant(action);
              return (
                <Button
                  key={action.toStatus}
                  type="button"
                  variant={variant}
                  // Neutral decision buttons (بحاجة لتعديل / ملغي) sit next to
                  // a solid red one — give them a defined border, a light
                  // fill and a subtle shadow so they clearly read as
                  // pressable buttons, with calm colors.
                  className={
                    variant === 'secondary'
                      ? 'border-[#94a3b8] bg-[#f8fafc] shadow-sm hover:border-[#64748b] hover:bg-[#eef2f7]'
                      : undefined
                  }
                  onClick={() => setPendingAction(action)}
                >
                  {action.toStatus === SUBMISSION_STATUSES.FINALLY_APPROVED ? (
                    <Award className="h-4 w-4" aria-hidden="true" />
                  ) : null}
                  <span>
                    {action.isRecovery
                      ? `استعادة: ${action.labelAr}`
                      : action.labelAr}
                  </span>
                </Button>
              );
            })}
          </div>
        ) : null}
      </Card>

      {detail.canUploadVersion ? (
        <section className="qms-card overflow-hidden">
          <div className="border-b border-[#e2e8f0] px-4 py-3.5">
            <h2 className="text-base font-bold text-navy-dark">
              {detail.currentVersionNumber === 0
                ? 'رفع الإصدار الأول من الوثيقة'
                : `رفع إصدار معدل جديد (v${detail.currentVersionNumber + 1})`}
            </h2>
          </div>

          <form onSubmit={handleUploadSubmit} className="space-y-4 p-4">
            <FileUploadDropzone
              allowedFormats={detail.event.allowedFormats}
              maxFileSizeMb={detail.event.maxFileSizeMb}
              selectedFile={selectedFile}
              onSelectFile={(file) => {
                setSelectedFile(file);
                setUploadErrorAr(null);
              }}
              uploading={uploading}
              uploadProgress={uploadProgress}
              onCancelUpload={() => uploadAbortRef.current?.abort()}
              externalErrorAr={uploadErrorAr}
            />

            <div>
              <label
                htmlFor="upload-version-note"
                className="mb-1.5 block text-sm font-semibold text-navy-dark"
              >
                ملاحظة الإصدار / ملخص التعديلات (اختياري)
              </label>
              <Textarea
                id="upload-version-note"
                value={uploadNoteAr}
                onChange={(e) => setUploadNoteAr(e.target.value)}
                placeholder="اذكر ملخصاً مختصراً لمحتوى الوثيقة أو التعديلات المنجزة..."
                rows={2}
                disabled={uploading}
              />
            </div>

            <div className="flex justify-end">
              <Button
                type="submit"
                disabled={uploading || !selectedFile}
              >
                <UploadCloud className="h-4 w-4" aria-hidden="true" />
                <span>
                  {uploading
                    ? 'جاري رفع الإصدار...'
                    : detail.currentVersionNumber === 0
                      ? 'رفع الإصدار الأول v1'
                      : `رفع الإصدار v${detail.currentVersionNumber + 1}`}
                </span>
              </Button>
            </div>
          </form>
        </section>
      ) : null}

      <VersionListCard
        versions={detail.versions}
        currentVersionNumber={detail.currentVersionNumber}
        submissionStatus={detail.status}
        downloadingVersion={downloadingVersion}
        onPreview={(version) => void handleVersionFile(version, 'inline')}
        onDownload={(version) => void handleVersionFile(version, 'attachment')}
      />

      <AuditTimeline
        notes={detail.notes}
        canAddNote={detail.canAddConversationNote}
        onAddNote={async (contentAr) => {
          await addNoteMutation.mutateAsync(contentAr);
        }}
        closedNoticeAr={
          detail.event.isClosed
            ? 'لا يمكن إضافة ملاحظات جديدة بعد إغلاق الحدث من إدارة المركز.'
            : null
        }
      />

      <AssignReviewerModal
        submission={assignModalOpen ? detail : null}
        onClose={() => setAssignModalOpen(false)}
        onConfirm={async (params) => {
          await assignMutation.mutateAsync(params);
        }}
      />

      <StatusTransitionModal
        action={pendingAction}
        currentStatus={detail.status}
        onClose={() => setPendingAction(null)}
        onConfirm={async ({ toStatus, noteAr }) => {
          await transitionMutation.mutateAsync({
            toStatus,
            noteAr,
            expectedCurrentStatus: detail.status,
          });
        }}
      />
    </div>
  );
}
