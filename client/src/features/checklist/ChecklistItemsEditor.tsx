import { useState } from 'react';
import {
  CHECKLIST_ITEM_TYPE_LABELS_AR,
  CHECKLIST_ITEM_TYPES,
  defaultChecklistYears,
  type ChecklistFacultyPageDto,
  type ChecklistItemDto,
  type ChecklistItemEditResultDto,
  type ChecklistItemScope,
  type ChecklistItemType,
} from '@qms/shared';
import { ModalSheet } from '@/components/ui/modal-sheet';
import { ApiClientError } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import {
  addChecklistItem,
  removeChecklistItem,
  renameChecklistItem,
  restoreChecklistItem,
  setChecklistItemDeadline,
} from './checklist.api';
import { formatChecklistDate } from './checklist-format';

const BTN =
  'inline-flex min-h-[40px] items-center justify-center rounded-[11px] px-4 py-2 text-sm font-extrabold transition-colors disabled:cursor-not-allowed disabled:opacity-60';
const BTN_GHOST = `${BTN} border-[1.5px] border-[#e2e8f0] bg-white text-navy hover:bg-navy-tint`;
const BTN_GOLD = `${BTN} bg-gold text-navy-dark hover:bg-gold-light`;
const BTN_DANGER = `${BTN} border-[1.5px] border-[#f3b8c6] bg-white text-[#be123c] hover:bg-[#fff1f2]`;
const INPUT =
  'w-full rounded-[10px] border border-[#e2e8f0] bg-white p-3 text-[15px] font-semibold text-navy-dark focus:border-gold focus:outline-none';

type PendingAction =
  | { kind: 'add' }
  | { kind: 'rename'; item: ChecklistItemDto; titleAr: string }
  | { kind: 'remove'; item: ChecklistItemDto }
  | { kind: 'restore'; item: ChecklistItemDto }
  | {
      kind: 'deadline';
      item: ChecklistItemDto;
      /** YYYY-MM-DD, or null to clear — deadlines are always optional. */
      deadlineAt: string | null;
    };

function errorMessageAr(err: unknown, fallback: string): string {
  return err instanceof ApiClientError ? err.messageAr : fallback;
}

function percentageAfter(
  page: ChecklistFacultyPageDto,
  deltaSlots: number,
  deltaApproved: number,
): number {
  const total = page.counts.total + deltaSlots;
  const approved = page.counts.approved + deltaApproved;
  return total > 0 ? Math.round((approved / total) * 100) : 0;
}

/**
 * Centre-only editor for this faculty's checklist items. Every action
 * chooses its scope (this faculty / all faculties); removals and
 * all-faculties actions go through a confirm that shows the percentage
 * effect first. Removed items stay listed so they can be restored with
 * their files intact.
 */
export function ChecklistItemsEditor({
  page,
  onDone,
}: {
  page: ChecklistFacultyPageDto;
  onDone: (messageAr: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<ChecklistItemScope>('faculty');
  const [busy, setBusy] = useState(false);
  const [errorAr, setErrorAr] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);

  const [newTitle, setNewTitle] = useState('');
  const [newType, setNewType] = useState<ChecklistItemType>(
    CHECKLIST_ITEM_TYPES.SINGLE,
  );
  const [newYears, setNewYears] = useState(defaultChecklistYears().join('، '));
  const [renameDrafts, setRenameDrafts] = useState<Record<string, string>>(
    {},
  );
  const [newDeadline, setNewDeadline] = useState('');
  const [deadlineDrafts, setDeadlineDrafts] = useState<
    Record<string, string>
  >({});

  const programSlotEstimate = new Set(
    page.slots
      .filter((slot) => slot.programId)
      .map((slot) => slot.programId),
  ).size;
  const parsedYears = newYears
    .split(/[,،]/)
    .map((year) => year.trim())
    .filter(Boolean);
  const newSlotEstimate =
    newType === CHECKLIST_ITEM_TYPES.SINGLE
      ? 1
      : newType === CHECKLIST_ITEM_TYPES.YEARLY
        ? parsedYears.length
        : programSlotEstimate;

  const summarize = (result: ChecklistItemEditResultDto): string => {
    const done = result.results.filter((r) => r.status === 'done');
    const skipped = result.results.filter((r) => r.status === 'skipped');
    const parts: string[] = [];
    if (done.length > 0) {
      parts.push(
        result.scope === 'all'
          ? `اتنفذ التعديل على ${done.length} كلية.`
          : done[0].messageAr,
      );
    }
    for (const row of skipped) {
      parts.push(`${row.facultyNameAr}: ${row.messageAr}`);
    }
    return parts.join(' ') || 'ما اتغيرش حاجة.';
  };

  const run = async (action: PendingAction) => {
    setBusy(true);
    setErrorAr(null);
    try {
      let result: ChecklistItemEditResultDto;
      if (action.kind === 'add') {
        result = await addChecklistItem(page.facultyId, {
          titleAr: newTitle.trim(),
          itemType: newType,
          years:
            newType === CHECKLIST_ITEM_TYPES.YEARLY ? parsedYears : undefined,
          deadlineAt: newDeadline || null,
          scope,
        });
        setNewTitle('');
        setNewDeadline('');
      } else if (action.kind === 'rename') {
        result = await renameChecklistItem(
          action.item.id,
          action.titleAr,
          scope,
        );
        setRenameDrafts((drafts) => {
          const next = { ...drafts };
          delete next[action.item.id];
          return next;
        });
      } else if (action.kind === 'remove') {
        result = await removeChecklistItem(action.item.id, scope);
      } else if (action.kind === 'deadline') {
        result = await setChecklistItemDeadline(
          action.item.id,
          action.deadlineAt,
          scope,
        );
        setDeadlineDrafts((drafts) => {
          const next = { ...drafts };
          delete next[action.item.id];
          return next;
        });
      } else {
        result = await restoreChecklistItem(action.item.id, scope);
      }
      setPending(null);
      onDone(summarize(result));
    } catch (err) {
      setErrorAr(
        errorMessageAr(err, 'تعذر تنفيذ تعديل البنود، حاول مرة أخرى.'),
      );
      setPending(null);
    } finally {
      setBusy(false);
    }
  };

  const requestAction = (action: PendingAction) => {
    setErrorAr(null);
    if (action.kind === 'add' && newTitle.trim().length < 2) {
      setErrorAr('لازم تكتب اسم البند الجديد الأول.');
      return;
    }
    if (
      action.kind === 'add' &&
      newType === CHECKLIST_ITEM_TYPES.YEARLY &&
      parsedYears.length === 0
    ) {
      setErrorAr('لازم تكتب سنة واحدة على الأقل للبند السنوي.');
      return;
    }
    // Confirm before removals and before anything touching all faculties.
    if (action.kind === 'remove' || scope === 'all') {
      setPending(action);
      return;
    }
    void run(action);
  };

  const confirmText = (action: PendingAction): string => {
    const scopeText =
      scope === 'all'
        ? 'التعديل هيتطبق على كل الكليات، وكل كلية هيوصل مديرها إشعار.'
        : `التعديل هيتطبق على ${page.facultyNameAr} بس، وهيوصل مديرها إشعار.`;
    if (action.kind === 'remove') {
      const after = percentageAfter(
        page,
        -action.item.slotCount,
        -action.item.approvedSlotCount,
      );
      return `هتحذف بند «${action.item.titleAr}». هيخرج من القائمة ومن النسبة: نسبة الكلية دي هتبقى ${after}% بدل ${page.counts.percentage}% (المعتمد ${page.counts.approved - action.item.approvedSlotCount} من ${page.counts.total - action.item.slotCount}). الملفات والنسخ محفوظة، وتقدر تسترجع البند في أي وقت بملفاته. ${scopeText}`;
    }
    if (action.kind === 'add') {
      const after = percentageAfter(page, newSlotEstimate, 0);
      return `هتضيف بند «${newTitle.trim()}» (${CHECKLIST_ITEM_TYPE_LABELS_AR[newType]}). هيزود حوالي ${newSlotEstimate} خانة جديدة في النسبة، فنسبة الكلية دي هتبقى حوالي ${after}% بدل ${page.counts.percentage}% لحد ما الخانات الجديدة تتعتمد. ${scopeText}`;
    }
    if (action.kind === 'restore') {
      const after = percentageAfter(
        page,
        action.item.slotCount,
        action.item.approvedSlotCount,
      );
      return `هتسترجع بند «${action.item.titleAr}» بملفاته وحالاته زي ما كانت. نسبة الكلية دي هتبقى ${after}% بدل ${page.counts.percentage}%. ${scopeText}`;
    }
    if (action.kind === 'deadline') {
      return action.deadlineAt
        ? `هتحدد موعد نهائي لبند «${action.item.titleAr}»: ${formatChecklistDate(action.deadlineAt)}. الكلية هيوصلها تذكير قبل الموعد، والنسبة مش هتتأثر. ${scopeText}`
        : `هتشيل الموعد النهائي من بند «${action.item.titleAr}»، وهيبقى من غير موعد. النسبة مش هتتأثر. ${scopeText}`;
    }
    return `هتغير اسم البند لـ«${action.titleAr}». النسبة مش هتتأثر. ${scopeText}`;
  };

  if (!page.permissions.canEditItems) return null;

  const activeItems = page.items.filter((item) => item.isActive);
  const removedItems = page.items.filter((item) => !item.isActive);

  return (
    <section className="mb-5 rounded-[18px] border border-[#e2e8f0] bg-white p-5 shadow-card lg:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-navy">بنود ملف الكلية</h2>
          <p className="mt-0.5 text-sm font-semibold text-[#64748b]">
            المركز يقدر يضيف بند، أو يحذفه، أو يغير اسمه — للكلية دي بس أو
            لكل الكليات.
          </p>
        </div>
        <button
          type="button"
          className={BTN_GOLD}
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
        >
          {open ? 'إخفاء تعديل البنود' : 'تعديل البنود'}
        </button>
      </div>

      {open ? (
        <div className="mt-4 space-y-5">
          <fieldset>
            <legend className="text-sm font-extrabold text-navy">
              تطبيق التعديل على
            </legend>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                aria-pressed={scope === 'faculty'}
                className={cn(
                  BTN,
                  scope === 'faculty'
                    ? 'bg-navy text-white'
                    : 'border-[1.5px] border-[#e2e8f0] bg-white text-navy hover:bg-navy-tint',
                )}
                onClick={() => setScope('faculty')}
              >
                الكلية دي بس
              </button>
              <button
                type="button"
                aria-pressed={scope === 'all'}
                className={cn(
                  BTN,
                  scope === 'all'
                    ? 'bg-navy text-white'
                    : 'border-[1.5px] border-[#e2e8f0] bg-white text-navy hover:bg-navy-tint',
                )}
                onClick={() => setScope('all')}
              >
                كل الكليات
              </button>
            </div>
          </fieldset>

          {errorAr ? (
            <p
              role="alert"
              className="rounded-[10px] border border-[#f3b8c6] bg-[#fff1f2] px-3 py-2 text-sm font-bold text-[#be123c]"
            >
              {errorAr}
            </p>
          ) : null}

          <div className="rounded-[12px] border border-[#e2e8f0] bg-[#f8fafc] p-4">
            <h3 className="font-black text-navy">إضافة بند جديد</h3>
            <div className="mt-3 grid gap-3 lg:grid-cols-[1fr_220px_auto]">
              <div>
                <label
                  htmlFor="new-item-title"
                  className="text-sm font-extrabold text-navy"
                >
                  اسم البند
                </label>
                <input
                  id="new-item-title"
                  className={cn(INPUT, 'mt-1')}
                  value={newTitle}
                  onChange={(event) => setNewTitle(event.target.value)}
                  maxLength={200}
                  placeholder="مثال: خطة خدمة المجتمع"
                />
              </div>
              <div>
                <label
                  htmlFor="new-item-type"
                  className="text-sm font-extrabold text-navy"
                >
                  نوع البند
                </label>
                <select
                  id="new-item-type"
                  className={cn(INPUT, 'mt-1')}
                  value={newType}
                  onChange={(event) =>
                    setNewType(event.target.value as ChecklistItemType)
                  }
                >
                  {Object.values(CHECKLIST_ITEM_TYPES).map((type) => (
                    <option key={type} value={type}>
                      {CHECKLIST_ITEM_TYPE_LABELS_AR[type]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  disabled={busy}
                  className={cn(BTN_GOLD, 'w-full lg:w-auto')}
                  onClick={() => requestAction({ kind: 'add' })}
                >
                  {busy ? 'جاري التنفيذ…' : 'إضافة البند'}
                </button>
              </div>
            </div>
            <div className="mt-3 max-w-[280px]">
              <label
                htmlFor="new-item-deadline"
                className="text-sm font-extrabold text-navy"
              >
                موعد نهائي (اختياري)
              </label>
              <input
                id="new-item-deadline"
                type="date"
                className={cn(INPUT, 'mt-1')}
                value={newDeadline}
                onChange={(event) => setNewDeadline(event.target.value)}
              />
              <p className="mt-1 text-xs font-semibold text-[#64748b]">
                سيبه فاضي لو البند من غير موعد؛ الموعد مش إجباري أبداً.
              </p>
            </div>
            {newType === CHECKLIST_ITEM_TYPES.YEARLY ? (
              <div className="mt-3">
                <label
                  htmlFor="new-item-years"
                  className="text-sm font-extrabold text-navy"
                >
                  السنوات (افصل بينها بفاصلة)
                </label>
                <input
                  id="new-item-years"
                  className={cn(INPUT, 'mt-1')}
                  value={newYears}
                  onChange={(event) => setNewYears(event.target.value)}
                />
                <p className="mt-1 text-xs font-semibold text-[#64748b]">
                  كل سنة هتبقى خانة لوحدها في النسبة.
                </p>
              </div>
            ) : null}
            {newType === CHECKLIST_ITEM_TYPES.PROGRAM ? (
              <p className="mt-2 text-xs font-semibold text-[#64748b]">
                كل برنامج نشط في الكلية هيبقى له خانة لوحده في النسبة.
              </p>
            ) : null}
          </div>

          <div>
            <h3 className="font-black text-navy">البنود الحالية</h3>
            <ul className="mt-2 divide-y divide-[#e2e8f0] rounded-[12px] border border-[#e2e8f0]">
              {activeItems.map((item) => (
                <li key={item.id} className="p-3.5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <p className="min-w-0 flex-1 basis-full font-extrabold text-navy-dark lg:basis-auto">
                      {item.groupNumber} · {item.titleAr}
                      <span className="ms-2 text-[13px] font-bold text-[#64748b]">
                        {CHECKLIST_ITEM_TYPE_LABELS_AR[item.itemType]} ·{' '}
                        {item.slotCount} خانة
                      </span>
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      className={BTN_DANGER}
                      onClick={() => requestAction({ kind: 'remove', item })}
                    >
                      حذف البند
                    </button>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <input
                      aria-label={`الاسم الجديد لبند ${item.titleAr}`}
                      className={cn(INPUT, 'min-w-0 flex-1 basis-[220px]')}
                      value={renameDrafts[item.id] ?? item.titleAr}
                      maxLength={200}
                      onChange={(event) =>
                        setRenameDrafts((drafts) => ({
                          ...drafts,
                          [item.id]: event.target.value,
                        }))
                      }
                    />
                    <button
                      type="button"
                      disabled={
                        busy ||
                        (renameDrafts[item.id] ?? item.titleAr).trim() ===
                          item.titleAr
                      }
                      className={BTN_GHOST}
                      onClick={() =>
                        requestAction({
                          kind: 'rename',
                          item,
                          titleAr: (
                            renameDrafts[item.id] ?? item.titleAr
                          ).trim(),
                        })
                      }
                    >
                      تغيير الاسم
                    </button>
                  </div>
                  <div className="mt-2 flex flex-wrap items-end gap-2">
                    <div>
                      <label
                        htmlFor={`deadline-${item.id}`}
                        className="text-sm font-extrabold text-navy"
                      >
                        موعد نهائي (اختياري)
                      </label>
                      <input
                        id={`deadline-${item.id}`}
                        type="date"
                        className={cn(INPUT, 'mt-1 w-[200px]')}
                        value={
                          deadlineDrafts[item.id] ??
                          (item.deadlineAt
                            ? item.deadlineAt.slice(0, 10)
                            : '')
                        }
                        onChange={(event) =>
                          setDeadlineDrafts((drafts) => ({
                            ...drafts,
                            [item.id]: event.target.value,
                          }))
                        }
                      />
                    </div>
                    <button
                      type="button"
                      disabled={
                        busy ||
                        !(deadlineDrafts[item.id] ?? '') ||
                        deadlineDrafts[item.id] ===
                          (item.deadlineAt?.slice(0, 10) ?? '')
                      }
                      className={BTN_GHOST}
                      onClick={() =>
                        requestAction({
                          kind: 'deadline',
                          item,
                          deadlineAt: deadlineDrafts[item.id] || null,
                        })
                      }
                    >
                      حفظ الموعد
                    </button>
                    {item.deadlineAt ? (
                      <>
                        <span className="pb-2 text-[13px] font-bold text-[#64748b]">
                          الموعد الحالي: {formatChecklistDate(item.deadlineAt)}
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          className={BTN_GHOST}
                          onClick={() =>
                            requestAction({
                              kind: 'deadline',
                              item,
                              deadlineAt: null,
                            })
                          }
                        >
                          شيل الموعد
                        </button>
                      </>
                    ) : (
                      <span className="pb-2 text-[13px] font-bold text-[#64748b]">
                        من غير موعد نهائي
                      </span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>

          {removedItems.length > 0 ? (
            <div>
              <h3 className="font-black text-navy">بنود محذوفة</h3>
              <p className="mt-0.5 text-sm font-semibold text-[#64748b]">
                البنود دي بره القائمة والنسبة، بس ملفاتها محفوظة وتقدر
                تسترجعها في أي وقت.
              </p>
              <ul className="mt-2 divide-y divide-[#e2e8f0] rounded-[12px] border border-dashed border-[#cbd5e1] bg-[#fbfcfe]">
                {removedItems.map((item) => (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3.5"
                  >
                    <p className="min-w-0 flex-1 basis-full font-extrabold text-[#475569] lg:basis-auto">
                      {item.titleAr}
                      <span className="ms-2 text-[13px] font-bold text-[#64748b]">
                        {CHECKLIST_ITEM_TYPE_LABELS_AR[item.itemType]} ·{' '}
                        {item.slotCount} خانة محفوظة · {item.filedSlotCount}{' '}
                        فيها ملفات
                      </span>
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      className={BTN_GHOST}
                      onClick={() => requestAction({ kind: 'restore', item })}
                    >
                      استرجاع البند
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}

      <ModalSheet
        open={pending !== null}
        onClose={() => setPending(null)}
        titleAr="تأكيد تعديل البنود"
      >
        {pending ? (
          <div>
            <p className="font-semibold leading-7 text-navy-dark">
              {confirmText(pending)}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                className={pending.kind === 'remove' ? BTN_DANGER : BTN_GOLD}
                onClick={() => void run(pending)}
              >
                {busy ? 'جاري التنفيذ…' : 'أيوه، نفّذ'}
              </button>
              <button
                type="button"
                disabled={busy}
                className={BTN_GHOST}
                onClick={() => setPending(null)}
              >
                إلغاء
              </button>
            </div>
          </div>
        ) : null}
      </ModalSheet>
    </section>
  );
}
