import { Fragment, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CHECKLIST_STATUSES,
  CHECKLIST_VERSION_OUTCOMES,
  CHECKLIST_VERSION_OUTCOME_LABELS_AR,
  type ChecklistCountsDto,
  type ChecklistFacultyPageDto,
  type ChecklistSlotDto,
  type ChecklistVersionOutcome,
} from '@qms/shared';
import { LoadingSkeleton } from '@/components/shared/LoadingSkeleton';
import { ApiClientError } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import {
  approveChecklistSlot,
  downloadChecklistFilesZip,
  downloadChecklistReport,
  fetchChecklistFacultyPage,
  fetchChecklistVersions,
  openChecklistFile,
  openChecklistVersionFile,
  requestChecklistModification,
  uploadChecklistFile,
} from './checklist.api';
import {
  CHECKLIST_FILTER_OPTIONS,
  checklistFilterCounts,
  deadlineBadge,
  filterChecklistSlots,
  formatChecklistDate,
  formatChecklistDateTime,
  type ChecklistStatusFilter,
} from './checklist-format';
import { ChecklistItemsEditor } from './ChecklistItemsEditor';
import {
  CenterPill,
  CountsLine,
  ProgressBar,
  StatusPill,
} from './checklist-ui';

function recomputeCounts(slots: ChecklistSlotDto[]): ChecklistCountsDto {
  const counted = slots.filter((slot) => slot.countedInPercentage);
  const total = counted.length;
  const approved = counted.filter(
    (slot) => slot.status === CHECKLIST_STATUSES.APPROVED,
  ).length;
  const uploaded = counted.filter(
    (slot) => slot.currentVersion !== null,
  ).length;
  const waitingReview = counted.filter(
    (slot) => slot.status === CHECKLIST_STATUSES.WAITING_REVIEW,
  ).length;
  const needsModification = counted.filter(
    (slot) => slot.status === CHECKLIST_STATUSES.NEEDS_MODIFICATION,
  ).length;
  const missing = counted.filter(
    (slot) => slot.status === CHECKLIST_STATUSES.MISSING,
  ).length;
  return {
    total,
    approved,
    uploaded,
    waitingReview,
    needsModification,
    missing,
    percentage: total > 0 ? Math.round((approved / total) * 100) : 0,
  };
}

function errorMessageAr(err: unknown, fallback: string): string {
  return err instanceof ApiClientError ? err.messageAr : fallback;
}

const BTN =
  'inline-flex min-h-[40px] items-center justify-center rounded-[11px] px-4 py-2 text-sm font-extrabold transition-colors disabled:cursor-not-allowed disabled:opacity-60';
const BTN_GHOST = `${BTN} border-[1.5px] border-[#e2e8f0] bg-white text-navy hover:bg-navy-tint`;
const BTN_GOLD = `${BTN} bg-gold text-navy-dark hover:bg-gold-light`;
const BTN_APPROVE = `${BTN} bg-[#15803d] text-white hover:bg-[#166534]`;
const BTN_REJECT = `${BTN} border-[1.5px] border-[#f3b8c6] bg-white text-[#be123c] hover:bg-[#fff1f2]`;

const OUTCOME_STYLES: Record<ChecklistVersionOutcome, string> = {
  [CHECKLIST_VERSION_OUTCOMES.APPROVED]: 'bg-[#dcfce7] text-[#15803d]',
  [CHECKLIST_VERSION_OUTCOMES.MODIFICATION_REQUESTED]:
    'bg-[#ffe4e6] text-[#be123c]',
  [CHECKLIST_VERSION_OUTCOMES.WAITING_REVIEW]: 'bg-[#fef3c7] text-[#b45309]',
  [CHECKLIST_VERSION_OUTCOMES.SUPERSEDED]: 'bg-[#e8edf3] text-[#64748b]',
};

function SlotRow({
  slot,
  page,
  busySlotId,
  uploadProgress,
  onCancelUploadFile,
  isUploadTarget,
  uploadNote,
  onUploadClick,
  onUploadNoteChange,
  onChooseFile,
  onCancelUpload,
  onApprove,
  onRequestModification,
}: {
  slot: ChecklistSlotDto;
  page: ChecklistFacultyPageDto;
  busySlotId: string | null;
  uploadProgress: number | null;
  onCancelUploadFile: () => void;
  isUploadTarget: boolean;
  uploadNote: string;
  onUploadClick: (slot: ChecklistSlotDto) => void;
  onUploadNoteChange: (value: string) => void;
  onChooseFile: (slot: ChecklistSlotDto) => void;
  onCancelUpload: () => void;
  onApprove: (slot: ChecklistSlotDto) => void;
  onRequestModification: (slot: ChecklistSlotDto, noteAr: string) => Promise<boolean>;
}) {
  const [modificationOpen, setModificationOpen] = useState(false);
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState<string | null>(null);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [openErrorAr, setOpenErrorAr] = useState<string | null>(null);
  const versionsQuery = useQuery({
    queryKey: ['checklist-versions', slot.id],
    queryFn: () => fetchChecklistVersions(slot.id),
    enabled: versionsOpen,
    refetchOnWindowFocus: false,
  });

  const busy = busySlotId === slot.id;
  const canUploadThis = slot.isUniversityPlan
    ? page.permissions.canUploadUniversityPlan
    : page.permissions.canUpload;
  const version = slot.currentVersion;

  const meta = version
    ? `${version.originalFilename} · رُفع ${formatChecklistDate(version.uploadedAt)}${version.versionNumber > 1 ? ` · الإصدار ${version.versionNumber}` : ''}`
    : slot.isUniversityPlan
      ? 'لسه المركز ما رفعش الخطة الاستراتيجية للجامعة'
      : 'لسه ما اترفعش';

  return (
    <div
      className={cn(
        'border-b border-[#e2e8f0] px-4 py-4 last:border-b-0 lg:px-6',
        slot.isSubSlot && 'bg-[#fbfcfe] lg:ps-14',
      )}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div
          className={cn(
            'grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[10px] text-[15px] font-black',
            slot.isSubSlot
              ? 'bg-transparent text-[#64748b]'
              : 'bg-[#eef3f9] text-navy',
          )}
          aria-hidden="true"
        >
          {slot.isSubSlot ? '—' : slot.groupNumber}
        </div>

        <div className="min-w-0 flex-1 basis-[calc(100%-50px)] lg:basis-auto">
          <p className="text-[16.5px] font-extrabold text-navy-dark">
            {slot.titleAr}
          </p>
          <p className="mt-0.5 break-words text-[13.5px] font-semibold text-[#64748b]">
            {slot.isUniversityPlan && version
              ? `رفعها المركز · ${formatChecklistDate(version.uploadedAt)} · تظهر لكل الكليات ولا تدخل في النسبة`
              : meta}
          </p>
          {(() => {
            const badge = deadlineBadge(slot);
            return badge ? (
              <p
                className={cn(
                  'mt-1.5 inline-block rounded-[8px] px-2.5 py-1 text-[13px] font-extrabold',
                  badge.className,
                )}
              >
                {badge.labelAr}
              </p>
            ) : null;
          })()}
          {version?.uploadNoteAr ? (
            <p className="mt-1 text-[13.5px] font-semibold text-[#475569]">
              ملاحظة الرفع: {version.uploadNoteAr}
            </p>
          ) : null}
          {slot.reviewNoteAr &&
          slot.status === CHECKLIST_STATUSES.NEEDS_MODIFICATION ? (
            <p className="mt-2 inline-block rounded-[8px] bg-[#ffe4e6] px-2.5 py-1 text-[13.5px] font-bold text-[#be123c]">
              ملاحظة المركز: {slot.reviewNoteAr}
            </p>
          ) : null}
        </div>

        {slot.isUniversityPlan ? (
          <CenterPill />
        ) : (
          <StatusPill status={slot.status} />
        )}

        <div className="flex w-full flex-wrap gap-2 lg:w-auto">
          {version ? (
            <button
              type="button"
              className={cn(BTN_GHOST, 'flex-1 lg:flex-none')}
              onClick={() => {
                setOpenErrorAr(null);
                openChecklistFile(slot.id).catch((err: unknown) =>
                  setOpenErrorAr(
                    errorMessageAr(
                      err,
                      'تعذر فتح الملف؛ تأكد من الإنترنت وحاول مرة أخرى.',
                    ),
                  ),
                );
              }}
            >
              عرض الملف
            </button>
          ) : null}

          {canUploadThis ? (
            <button
              type="button"
              disabled={busy}
              className={cn(
                version ? BTN_GHOST : BTN_GOLD,
                'flex-1 lg:flex-none',
              )}
              onClick={() => onUploadClick(slot)}
            >
              {busy
                ? 'جاري الرفع…'
                : version
                  ? 'رفع نسخة جديدة'
                  : slot.fileKind === 'video'
                    ? 'رفع الفيديو'
                    : 'رفع ملف'}
            </button>
          ) : null}

          {page.permissions.canReview &&
          slot.status === CHECKLIST_STATUSES.WAITING_REVIEW ? (
            <>
              <button
                type="button"
                disabled={busy}
                className={cn(BTN_APPROVE, 'flex-1 lg:flex-none')}
                onClick={() => onApprove(slot)}
              >
                {busy ? 'جاري الاعتماد…' : 'اعتماد'}
              </button>
              <button
                type="button"
                disabled={busy}
                className={cn(BTN_REJECT, 'flex-1 lg:flex-none')}
                onClick={() => {
                  setModificationOpen((open) => !open);
                  setNoteError(null);
                }}
              >
                طلب تعديل
              </button>
            </>
          ) : null}

          <button
            type="button"
            aria-expanded={versionsOpen}
            className={cn(BTN_GHOST, 'flex-1 lg:flex-none')}
            onClick={() => setVersionsOpen((open) => !open)}
          >
            النسخ السابقة
            {slot.versionCount > 0 ? ` (${slot.versionCount})` : ''}
          </button>
        </div>
      </div>

      {busy && uploadProgress !== null ? (
        <div className="mt-3 rounded-[12px] border border-[#e2e8f0] bg-[#f8fafc] p-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-extrabold text-navy">
              جاري رفع الملف… {uploadProgress}%
            </p>
            <button
              type="button"
              className={BTN_REJECT}
              onClick={onCancelUploadFile}
            >
              إلغاء الرفع
            </button>
          </div>
          <div
            role="progressbar"
            aria-valuenow={uploadProgress}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="تقدم رفع الملف"
            className="mt-2 h-2.5 overflow-hidden rounded-full bg-[#e2e8f0]"
          >
            <div
              className="h-full rounded-full bg-gold transition-all"
              style={{ width: `${uploadProgress}%` }}
            />
          </div>
        </div>
      ) : null}

      {openErrorAr ? (
        <p
          role="alert"
          className="mt-3 rounded-[10px] border border-[#f3b8c6] bg-[#fff1f2] px-3 py-2 text-sm font-bold text-[#be123c]"
        >
          {openErrorAr}
        </p>
      ) : null}

      {isUploadTarget ? (
        <div className="mt-3 rounded-[12px] border border-[#e2e8f0] bg-[#f8fafc] p-4">
          <label
            htmlFor={`upload-note-${slot.id}`}
            className="text-sm font-extrabold text-navy"
          >
            ملاحظة الرفع (اختياري)
          </label>
          <p className="mt-0.5 text-xs font-semibold text-[#64748b]">
            لو فيه تعديلات أو توضيح للإصدار الجديد، اكتبه هنا عشان يظهر
            للمراجعين مع الملف.
          </p>
          <textarea
            id={`upload-note-${slot.id}`}
            name="noteAr"
            value={uploadNote}
            onChange={(event) => onUploadNoteChange(event.target.value)}
            rows={2}
            maxLength={2000}
            placeholder="مثال: نسخة محدّثة بعد ملاحظات المركز"
            className="mt-2 w-full rounded-[10px] border border-[#e2e8f0] bg-white p-3 text-[15px] font-semibold text-navy-dark focus:border-gold focus:outline-none"
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              className={BTN_GOLD}
              onClick={() => onChooseFile(slot)}
            >
              {busy ? 'جاري الرفع…' : 'اختيار الملف ورفعه'}
            </button>
            <button
              type="button"
              disabled={busy}
              className={BTN_GHOST}
              onClick={onCancelUpload}
            >
              إلغاء
            </button>
          </div>
        </div>
      ) : null}

      {modificationOpen ? (
        <div className="mt-3 rounded-[12px] border border-[#f3b8c6] bg-[#fff7f8] p-4">
          <label
            htmlFor={`mod-note-${slot.id}`}
            className="text-sm font-extrabold text-[#be123c]"
          >
            اكتب المطلوب تعديله، والملاحظة هتظهر للكلية على البند نفسه
          </label>
          <textarea
            id={`mod-note-${slot.id}`}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            rows={3}
            className="mt-2 w-full rounded-[10px] border border-[#e2e8f0] bg-white p-3 text-[15px] font-semibold text-navy-dark focus:border-gold focus:outline-none"
            placeholder="مثال: حدّثوا أعداد الطلاب لآخر عام جامعي قبل الاعتماد"
          />
          {noteError ? (
            <p className="mt-1 text-sm font-bold text-[#be123c]">{noteError}</p>
          ) : null}
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              disabled={busy}
              className={BTN_REJECT}
              onClick={() => {
                if (note.trim().length < 2) {
                  setNoteError('لازم تكتب ملاحظة التعديل عشان الكلية تعرف المطلوب.');
                  return;
                }
                void onRequestModification(slot, note.trim()).then((ok) => {
                  if (ok) {
                    setModificationOpen(false);
                    setNote('');
                  }
                });
              }}
            >
              {busy ? 'جاري الإرسال…' : 'إرسال طلب التعديل'}
            </button>
            <button
              type="button"
              className={BTN_GHOST}
              onClick={() => setModificationOpen(false)}
            >
              إلغاء
            </button>
          </div>
        </div>
      ) : null}

      {versionsOpen ? (
        <div className="mt-3 rounded-[12px] border border-[#e2e8f0] bg-[#f8fafc] p-4">
          <h3 className="font-black text-navy">النسخ السابقة</h3>
          {versionsQuery.isPending ? (
            <p className="mt-2 text-sm font-bold text-[#64748b]">
              جاري تحميل النسخ السابقة…
            </p>
          ) : versionsQuery.isError ? (
            <p className="mt-2 text-sm font-bold text-[#be123c]">
              {errorMessageAr(
                versionsQuery.error,
                'تعذر تحميل النسخ السابقة.',
              )}
            </p>
          ) : versionsQuery.data.length === 0 ? (
            <p className="mt-2 text-sm font-bold text-[#64748b]">
              لسه ما اترفعش أي ملف للبند ده، فمافيش نسخ سابقة.
            </p>
          ) : (
            <ul className="mt-3 space-y-2.5">
              {versionsQuery.data.map((v) => (
                <li
                  key={v.id}
                  className={cn(
                    'rounded-[10px] border bg-white p-3.5',
                    v.isCurrent
                      ? 'border-gold'
                      : 'border-[#e2e8f0]',
                  )}
                >
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <p className="min-w-0 flex-1 basis-full font-extrabold text-navy-dark lg:basis-auto">
                      النسخة {v.versionNumber} — {v.originalFilename}
                    </p>
                    {v.isCurrent ? (
                      <span className="inline-flex shrink-0 items-center rounded-full bg-gold px-3 py-1 text-[13px] font-extrabold text-navy-dark">
                        النسخة الحالية
                      </span>
                    ) : null}
                    <span
                      className={cn(
                        'inline-flex shrink-0 items-center rounded-full px-3 py-1 text-[13px] font-extrabold',
                        OUTCOME_STYLES[v.outcome],
                      )}
                    >
                      {CHECKLIST_VERSION_OUTCOME_LABELS_AR[v.outcome]}
                    </span>
                    <button
                      type="button"
                      className={BTN_GHOST}
                      onClick={() => {
                        setOpenErrorAr(null);
                        openChecklistVersionFile(
                          slot.id,
                          v.versionNumber,
                        ).catch((err: unknown) =>
                          setOpenErrorAr(
                            errorMessageAr(
                              err,
                              'تعذر فتح هذه النسخة؛ تأكد من الإنترنت وحاول مرة أخرى.',
                            ),
                          ),
                        );
                      }}
                    >
                      فتح الملف
                    </button>
                  </div>
                  <p className="mt-1.5 text-[13.5px] font-semibold text-[#64748b]">
                    رُفعت {formatChecklistDateTime(v.uploadedAt)}
                    {v.uploadedByNameAr ? ` · رفعها ${v.uploadedByNameAr}` : ''}
                  </p>
                  {v.uploadNoteAr ? (
                    <p className="mt-1 text-[13.5px] font-semibold text-[#475569]">
                      ملاحظة الرفع: {v.uploadNoteAr}
                    </p>
                  ) : null}
                  {v.reviewNoteAr ? (
                    <p className="mt-1.5 inline-block rounded-[8px] bg-[#ffe4e6] px-2.5 py-1 text-[13.5px] font-bold text-[#be123c]">
                      ملاحظة المركز على النسخة دي: {v.reviewNoteAr}
                      {v.reviewedByNameAr ? ` (${v.reviewedByNameAr})` : ''}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}

export function FacultyChecklistPage({
  facultyId,
  showBackLink = true,
}: {
  facultyId: string;
  showBackLink?: boolean;
}) {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadTarget, setUploadTarget] = useState<ChecklistSlotDto | null>(
    null,
  );
  const [uploadNote, setUploadNote] = useState('');
  const [busySlotId, setBusySlotId] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const [banner, setBanner] = useState<{
    kind: 'success' | 'error';
    textAr: string;
  } | null>(null);
  const [statusFilter, setStatusFilter] =
    useState<ChecklistStatusFilter>('ALL');
  const [downloading, setDownloading] = useState<string | null>(null);

  const pageQuery = useQuery({
    queryKey: ['checklist-faculty', facultyId],
    queryFn: () => fetchChecklistFacultyPage(facultyId),
    refetchOnWindowFocus: false,
  });

  const invalidate = () => {
    // The active faculty page is already patched with the authoritative slot
    // DTO via setQueryData, so mark it stale for a later visit without
    // immediately overwriting the instant update. Refresh the home summary
    // in the background so university totals settle too.
    void queryClient.invalidateQueries({
      queryKey: ['checklist-faculty', facultyId],
      refetchType: 'none',
    });
    void queryClient.invalidateQueries({ queryKey: ['checklist-home'] });
  };

  // Apply the slot DTO returned by the mutation immediately so uploads,
  // approvals and modification requests feel instant; the background
  // invalidation then reconciles the home summary and server counters.
  const applySlotToCache = (updatedSlot: ChecklistSlotDto) => {
    queryClient.setQueryData<ChecklistFacultyPageDto>(
      ['checklist-faculty', facultyId],
      (current) => {
        if (!current) return current;
        const slots = current.slots.map((slot) =>
          slot.id === updatedSlot.id ? updatedSlot : slot,
        );
        return {
          ...current,
          slots,
          counts: recomputeCounts(slots),
        };
      },
    );
  };

  const uploadMutation = useMutation({
    mutationFn: ({
      slot,
      file,
      noteAr,
    }: {
      slot: ChecklistSlotDto;
      file: File;
      noteAr?: string;
    }) => {
      const controller = new AbortController();
      uploadAbortRef.current = controller;
      setUploadProgress(0);
      return uploadChecklistFile(slot.id, file, noteAr, {
        signal: controller.signal,
        onProgress: setUploadProgress,
      });
    },
    onMutate: ({ slot }) => setBusySlotId(slot.id),
    onSuccess: (updatedSlot, { slot }) => {
      applySlotToCache(updatedSlot);
      setUploadTarget(null);
      setUploadNote('');
      setBanner({
        kind: 'success',
        textAr: slot.isUniversityPlan
          ? 'تم رفع الخطة الاستراتيجية للجامعة، وهتظهر دلوقتي في كل الكليات.'
          : 'تم رفع الملف، والبند بقى مستني مراجعة المركز.',
      });
      void queryClient.invalidateQueries({
        queryKey: ['checklist-versions', slot.id],
      });
      invalidate();
    },
    onError: (err) =>
      setBanner({
        kind: 'error',
        textAr: errorMessageAr(err, 'تعذر رفع الملف، حاول مرة أخرى.'),
      }),
    onSettled: () => {
      setBusySlotId(null);
      setUploadProgress(null);
      uploadAbortRef.current = null;
    },
  });

  const approveMutation = useMutation({
    mutationFn: (slot: ChecklistSlotDto) =>
      approveChecklistSlot(slot.id, slot.currentVersion?.id),
    onMutate: (slot) => setBusySlotId(slot.id),
    onSuccess: (updatedSlot) => {
      applySlotToCache(updatedSlot);
      setBanner({ kind: 'success', textAr: 'تم اعتماد البند.' });
      invalidate();
    },
    onError: (err) =>
      setBanner({
        kind: 'error',
        textAr: errorMessageAr(err, 'تعذر اعتماد البند، حاول مرة أخرى.'),
      }),
    onSettled: () => setBusySlotId(null),
  });

  const modificationMutation = useMutation({
    mutationFn: ({ slot, noteAr }: { slot: ChecklistSlotDto; noteAr: string }) =>
      requestChecklistModification(
        slot.id,
        noteAr,
        slot.currentVersion?.id,
      ),
    onMutate: ({ slot }) => setBusySlotId(slot.id),
    onSuccess: (updatedSlot) => {
      applySlotToCache(updatedSlot);
      setBanner({
        kind: 'success',
        textAr: 'تم إرسال طلب التعديل، والملاحظة باينة للكلية على البند.',
      });
      invalidate();
    },
    onError: (err) =>
      setBanner({
        kind: 'error',
        textAr: errorMessageAr(err, 'تعذر إرسال طلب التعديل، حاول مرة أخرى.'),
      }),
    onSettled: () => setBusySlotId(null),
  });

  const handleChooseFile = (target: ChecklistSlotDto) => {
    // Set accept imperatively: state may not have rendered yet, and the
    // previous slot could be document vs video.
    if (fileInputRef.current) {
      fileInputRef.current.accept =
        target.fileKind === 'video'
          ? 'video/mp4,.mp4'
          : '.pdf,.docx,.xlsx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      fileInputRef.current.click();
    }
  };

  if (pageQuery.isPending) {
    return (
      <div className="mx-auto max-w-[1180px]">
        <div className="mb-5 h-8 w-48 animate-pulse rounded bg-[#e2e8f0]" />
        <LoadingSkeleton variant="rows" count={6} />
      </div>
    );
  }

  if (pageQuery.isError) {
    return (
      <div className="mx-auto max-w-xl rounded-[18px] border border-[#f3b8c6] bg-[#fff1f2] p-6 text-center">
        <p className="font-bold text-[#be123c]">
          {errorMessageAr(pageQuery.error, 'تعذر تحميل ملف الكلية.')}
        </p>
        <button
          type="button"
          onClick={() => void pageQuery.refetch()}
          className="mt-4 rounded-[11px] bg-navy px-5 py-2.5 font-extrabold text-white hover:bg-navy-light"
        >
          إعادة المحاولة
        </button>
      </div>
    );
  }

  const page = pageQuery.data;
  const { counts } = page;
  const filterCounts = checklistFilterCounts(page.slots);
  const visibleSlots = filterChecklistSlots(page.slots, statusFilter);

  const runDownload = async (
    kind: 'pdf' | 'xlsx' | 'zip',
    action: () => Promise<void>,
  ) => {
    setDownloading(kind);
    setBanner(null);
    try {
      await action();
      setBanner({
        kind: 'success',
        textAr:
          kind === 'zip'
            ? 'تم تنزيل كل ملفات الكلية في ملف ZIP واحد.'
            : 'تم تنزيل التقرير.',
      });
    } catch (err) {
      setBanner({
        kind: 'error',
        textAr: errorMessageAr(
          err,
          kind === 'zip'
            ? 'تعذر تنزيل ملفات الكلية، حاول مرة أخرى.'
            : 'تعذر إنشاء التقرير، حاول مرة أخرى بعد قليل.',
        ),
      });
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div className="mx-auto max-w-[1180px]">
      {showBackLink ? (
        <Link
          to="/"
          className="mb-2 inline-flex min-h-11 items-center gap-1.5 font-extrabold text-navy-light hover:underline"
        >
          → كل الكليات
        </Link>
      ) : null}

      <div className="mb-5">
        <h1 className="text-2xl font-black text-navy lg:text-[30px]">
          {page.facultyNameAr}
        </h1>
        <p className="mt-1 font-semibold text-[#64748b]">
          ملف الكلية — كل البنود المطلوبة في مكان واحد
        </p>
      </div>

      {banner ? (
        <div
          role="status"
          className={cn(
            'mb-5 rounded-[14px] border p-4 font-bold',
            banner.kind === 'success'
              ? 'border-[#bbf7d0] bg-[#f0fdf4] text-[#15803d]'
              : 'border-[#f3b8c6] bg-[#fff1f2] text-[#be123c]',
          )}
        >
          {banner.textAr}
        </div>
      ) : null}

      <section className="mb-5 flex flex-col gap-4 rounded-[18px] border border-[#e2e8f0] bg-white p-5 shadow-card lg:flex-row lg:items-center lg:gap-7 lg:p-6">
        <div className="tabular-nums text-5xl font-black leading-none text-navy">
          {counts.percentage}
          <small className="text-[22px] text-gold">%</small>
        </div>
        <div className="flex-1">
          <p className="text-base font-extrabold text-navy-dark">
            نسبة اعتماد بنود الكلية
          </p>
          <CountsLine counts={counts} />
          <div className="mt-2.5">
            <ProgressBar percentage={counts.percentage} />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <StatusPill
            status={CHECKLIST_STATUSES.APPROVED}
            suffix={String(counts.approved)}
          />
          <StatusPill
            status={CHECKLIST_STATUSES.WAITING_REVIEW}
            suffix={String(counts.waitingReview)}
          />
          <StatusPill
            status={CHECKLIST_STATUSES.NEEDS_MODIFICATION}
            suffix={String(counts.needsModification)}
          />
          <StatusPill
            status={CHECKLIST_STATUSES.MISSING}
            suffix={String(counts.missing)}
          />
        </div>
      </section>

      <section
        aria-label="تنزيلات ملف الكلية"
        className="mb-5 flex flex-wrap items-center gap-2"
      >
        <button
          type="button"
          disabled={downloading !== null}
          className={BTN_GHOST}
          onClick={() =>
            void runDownload('pdf', () =>
              downloadChecklistReport(page.facultyId, page.facultyNameAr, 'pdf'),
            )
          }
        >
          {downloading === 'pdf' ? 'جاري تجهيز التقرير…' : 'تقرير PDF'}
        </button>
        <button
          type="button"
          disabled={downloading !== null}
          className={BTN_GHOST}
          onClick={() =>
            void runDownload('xlsx', () =>
              downloadChecklistReport(
                page.facultyId,
                page.facultyNameAr,
                'xlsx',
              ),
            )
          }
        >
          {downloading === 'xlsx' ? 'جاري تجهيز التقرير…' : 'تقرير Excel'}
        </button>
        {page.permissions.canReview || page.permissions.canUpload ? (
          <button
            type="button"
            disabled={downloading !== null}
            className={BTN_GHOST}
            onClick={() =>
              void runDownload('zip', () =>
                downloadChecklistFilesZip(page.facultyId, page.facultyNameAr),
              )
            }
          >
            {downloading === 'zip'
              ? 'جاري تجميع الملفات…'
              : 'تنزيل كل الملفات (ZIP)'}
          </button>
        ) : null}
      </section>

      <ChecklistItemsEditor
        page={page}
        onDone={(messageAr) => {
          setBanner({ kind: 'success', textAr: messageAr });
          void queryClient.invalidateQueries({
            queryKey: ['checklist-faculty', facultyId],
          });
          void queryClient.invalidateQueries({
            queryKey: ['checklist-home'],
          });
        }}
      />

      <div
        role="group"
        aria-label="تصفية البنود حسب الحالة"
        className="mb-3 flex flex-wrap gap-2"
      >
        {CHECKLIST_FILTER_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={statusFilter === option.value}
            onClick={() => setStatusFilter(option.value)}
            className={cn(
              'inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-extrabold transition-colors',
              statusFilter === option.value
                ? 'bg-navy text-white'
                : 'border-[1.5px] border-[#e2e8f0] bg-white text-navy hover:bg-navy-tint',
            )}
          >
            {option.labelAr}
            <span className="tabular-nums">{filterCounts[option.value]}</span>
          </button>
        ))}
      </div>

      <section className="overflow-hidden rounded-[18px] border border-[#e2e8f0] bg-white shadow-card">
        {visibleSlots.length === 0 ? (
          <p className="px-4 py-10 text-center font-bold text-[#64748b] lg:px-6">
            مافيش بنود بالحالة دي دلوقتي.
          </p>
        ) : null}
        {visibleSlots.map((slot, index) => {
          const previous = visibleSlots[index - 1];
          const showGroupTitle =
            slot.isSubSlot &&
            (!previous || previous.itemKey !== slot.itemKey);
          return (
            <Fragment key={slot.id}>
              {showGroupTitle ? (
                <div className="border-b border-[#e2e8f0] bg-[#fbfcfe] px-4 pb-1.5 pt-3.5 text-[15px] font-black text-navy lg:px-6">
                  {slot.groupNumber} · {slot.groupTitleAr}
                </div>
              ) : null}
              <SlotRow
                slot={slot}
                page={page}
                busySlotId={busySlotId}
                uploadProgress={
                  busySlotId === slot.id ? uploadProgress : null
                }
                onCancelUploadFile={() => uploadAbortRef.current?.abort()}
                isUploadTarget={uploadTarget?.id === slot.id}
                uploadNote={uploadNote}
                onUploadClick={(target) => {
                  setUploadTarget(target);
                  setUploadNote('');
                  setBanner(null);
                }}
                onUploadNoteChange={setUploadNote}
                onChooseFile={handleChooseFile}
                onCancelUpload={() => {
                  setUploadTarget(null);
                  setUploadNote('');
                }}
                onApprove={(target) => approveMutation.mutate(target)}
                onRequestModification={async (target, noteAr) => {
                  try {
                    await modificationMutation.mutateAsync({
                      slot: target,
                      noteAr,
                    });
                    return true;
                  } catch {
                    return false;
                  }
                }}
              />
            </Fragment>
          );
        })}
      </section>

      <input
        ref={fileInputRef}
        type="file"
        className="hidden"
        accept={
          uploadTarget?.fileKind === 'video'
            ? 'video/mp4,.mp4'
            : '.pdf,.docx,.xlsx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        }
        aria-label="اختيار ملف للرفع"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file && uploadTarget) {
            uploadMutation.mutate({
              slot: uploadTarget,
              file,
              noteAr: uploadNote.trim() || undefined,
            });
          }
        }}
      />
    </div>
  );
}
