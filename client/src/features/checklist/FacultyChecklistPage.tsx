import { Fragment, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CHECKLIST_STATUSES,
  type ChecklistFacultyPageDto,
  type ChecklistSlotDto,
} from '@qms/shared';
import { ApiClientError } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import {
  approveChecklistSlot,
  fetchChecklistFacultyPage,
  fetchChecklistVersions,
  openChecklistFile,
  requestChecklistModification,
  uploadChecklistFile,
} from './checklist.api';
import { formatChecklistDate } from './checklist-format';
import {
  CenterPill,
  CountsLine,
  ProgressBar,
  StatusPill,
} from './checklist-ui';

function errorMessageAr(err: unknown, fallback: string): string {
  return err instanceof ApiClientError ? err.messageAr : fallback;
}

const BTN =
  'inline-flex min-h-[40px] items-center justify-center rounded-[11px] px-4 py-2 text-sm font-extrabold transition-colors disabled:cursor-not-allowed disabled:opacity-60';
const BTN_GHOST = `${BTN} border-[1.5px] border-[#e2e8f0] bg-white text-navy hover:bg-navy-tint`;
const BTN_GOLD = `${BTN} bg-gold text-navy-dark hover:bg-gold-light`;
const BTN_APPROVE = `${BTN} bg-[#15803d] text-white hover:bg-[#166534]`;
const BTN_REJECT = `${BTN} border-[1.5px] border-[#f3b8c6] bg-white text-[#be123c] hover:bg-[#fff1f2]`;

function SlotRow({
  slot,
  page,
  busySlotId,
  onUploadClick,
  onApprove,
  onRequestModification,
}: {
  slot: ChecklistSlotDto;
  page: ChecklistFacultyPageDto;
  busySlotId: string | null;
  onUploadClick: (slot: ChecklistSlotDto) => void;
  onApprove: (slot: ChecklistSlotDto) => void;
  onRequestModification: (slot: ChecklistSlotDto, noteAr: string) => Promise<boolean>;
}) {
  const [modificationOpen, setModificationOpen] = useState(false);
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState<string | null>(null);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const versionsQuery = useQuery({
    queryKey: ['checklist-versions', slot.id],
    queryFn: () => fetchChecklistVersions(slot.id),
    enabled: versionsOpen,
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
              onClick={() => void openChecklistFile(slot.id)}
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

          {version && version.versionNumber > 1 ? (
            <button
              type="button"
              className={cn(BTN_GHOST, 'flex-1 lg:flex-none')}
              onClick={() => setVersionsOpen((open) => !open)}
            >
              الإصدارات ({version.versionNumber})
            </button>
          ) : null}
        </div>
      </div>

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
        <div className="mt-3 rounded-[12px] bg-[#f8fafc] p-4">
          {versionsQuery.isPending ? (
            <p className="text-sm font-bold text-[#64748b]">جاري تحميل الإصدارات…</p>
          ) : versionsQuery.isError ? (
            <p className="text-sm font-bold text-[#be123c]">
              {errorMessageAr(versionsQuery.error, 'تعذر تحميل الإصدارات.')}
            </p>
          ) : (
            <ul className="space-y-1.5">
              {versionsQuery.data.map((v) => (
                <li
                  key={v.versionNumber}
                  className="text-sm font-semibold text-[#475569]"
                >
                  الإصدار {v.versionNumber} — {v.originalFilename} ·{' '}
                  {formatChecklistDate(v.uploadedAt)}
                  {v.uploadedByNameAr ? ` · ${v.uploadedByNameAr}` : ''}
                  {v.isCurrent ? ' · الحالي' : ''}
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
  const [busySlotId, setBusySlotId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    kind: 'success' | 'error';
    textAr: string;
  } | null>(null);

  const pageQuery = useQuery({
    queryKey: ['checklist-faculty', facultyId],
    queryFn: () => fetchChecklistFacultyPage(facultyId),
  });

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['checklist-faculty', facultyId] }),
      queryClient.invalidateQueries({ queryKey: ['checklist-home'] }),
    ]);
  };

  const uploadMutation = useMutation({
    mutationFn: ({ slot, file }: { slot: ChecklistSlotDto; file: File }) =>
      uploadChecklistFile(slot.id, file),
    onMutate: ({ slot }) => setBusySlotId(slot.id),
    onSuccess: async (_dto, { slot }) => {
      setBanner({
        kind: 'success',
        textAr: slot.isUniversityPlan
          ? 'تم رفع الخطة الاستراتيجية للجامعة، وهتظهر دلوقتي في كل الكليات.'
          : 'تم رفع الملف، والبند بقى مستني مراجعة المركز.',
      });
      await invalidate();
    },
    onError: (err) =>
      setBanner({
        kind: 'error',
        textAr: errorMessageAr(err, 'تعذر رفع الملف، حاول مرة أخرى.'),
      }),
    onSettled: () => setBusySlotId(null),
  });

  const approveMutation = useMutation({
    mutationFn: (slot: ChecklistSlotDto) => approveChecklistSlot(slot.id),
    onMutate: (slot) => setBusySlotId(slot.id),
    onSuccess: async () => {
      setBanner({ kind: 'success', textAr: 'تم اعتماد البند.' });
      await invalidate();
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
      requestChecklistModification(slot.id, noteAr),
    onMutate: ({ slot }) => setBusySlotId(slot.id),
    onSuccess: async () => {
      setBanner({
        kind: 'success',
        textAr: 'تم إرسال طلب التعديل، والملاحظة باينة للكلية على البند.',
      });
      await invalidate();
    },
    onError: (err) =>
      setBanner({
        kind: 'error',
        textAr: errorMessageAr(err, 'تعذر إرسال طلب التعديل، حاول مرة أخرى.'),
      }),
    onSettled: () => setBusySlotId(null),
  });

  if (pageQuery.isPending) {
    return (
      <p className="py-16 text-center text-base font-bold text-[#64748b]">
        جاري تحميل ملف الكلية…
      </p>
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

  return (
    <div className="mx-auto max-w-[1180px]">
      {showBackLink ? (
        <Link
          to="/"
          className="mb-2 inline-flex items-center gap-1.5 font-extrabold text-navy-light hover:underline"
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

      <section className="overflow-hidden rounded-[18px] border border-[#e2e8f0] bg-white shadow-card">
        {page.slots.map((slot, index) => {
          const previous = page.slots[index - 1];
          const showGroupTitle =
            slot.isSubSlot &&
            (!previous || previous.groupNumber !== slot.groupNumber);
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
                onUploadClick={(target) => {
                  setUploadTarget(target);
                  setBanner(null);
                  // Set accept imperatively: state may not have rendered yet,
                  // and the previous slot could be document vs video.
                  if (fileInputRef.current) {
                    fileInputRef.current.accept =
                      target.fileKind === 'video'
                        ? 'video/mp4,.mp4'
                        : '.pdf,.docx,.xlsx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
                    fileInputRef.current.click();
                  }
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
            uploadMutation.mutate({ slot: uploadTarget, file });
          }
        }}
      />
    </div>
  );
}
