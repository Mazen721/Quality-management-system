# 002 — تبسيط منصة الجودة: قائمة بنود ثابتة لكل كلية

Date: 2026-12-16 · Branch: `002-simplify-checklist` · Status: implemented locally; Vercel-readiness added 2026-12-16 (deploy not authorised yet)

## Problem

The supervisor showed the platform to other doctors; they found it too complex,
unclear where to go, and hard to use. The supervisor sent a 1-page PDF with the
new shape and asked to remove things and make it simple. Concept photos were
approved as the visual reference
(`~/workspace/goals/quality-accreditation-communication-platform/files/quality-simplify-concepts/`).

## Settled decisions (with Mazen, 2026-12-16)

1. One user-facing path: **faculty → item → upload/view**. Upload events,
   submissions section, reports, dashboards, and reviewer assignment/queue are
   hidden from centre/faculty UI and their client routes are removed.
   System Admin keeps faculties/programs/users/audit-log setup screens.
   Accounts, RBAC, audit trail (SYSTEM_ADMIN only), file versioning (old
   versions never overwritten), and notifications keep working behind the scenes.
2. Centre home = university faculties only + overall university percentage on
   top. Faculty card: name, big %, progress bar,
   «معتمد X من Y بند · مرفوع Z من Y», one hint chip, enter button.
3. Faculty page = faculty % summary + the fixed 13-item list from the
   supervisor's PDF, in order:
   1. الخطة الاستراتيجية للجامعة — centre uploads **once**, shown view-only in
      every faculty page, badge «من المركز», excluded from faculty percentage.
   2. الخطة الاستراتيجية للكلية
   3. اللائحة الدراسية — المرحلة الجامعية الأولى
   4. اللائحة الدراسية — مرحلة الدراسات العليا
   5. الدراسة الذاتية للكلية (اللغة العربية)
   6. التقارير السنوية لآخر 3 سنوات — one slot per year (2024, 2025, 2026).
   7. فهرس الوثائق الداعمة بالعنوان والرقم كما في الدراسة الذاتية
   8. إجراءات اختيار مديري الوحدات
   9. فيديو تجربة الإخلاء لكل عام جامعي — one slot per academic year
      (2023/2024, 2024/2025, 2025/2026).
   10. الخطة التدريبية السنوية المعتمدة
   11. استراتيجيات التعليم والتعلم المعتمدة
   12. دليل الطالب
   13. البرامج — one file slot per actual program of the faculty, labelled with
       the program's real name (not fixed at 6, not its own page).
4. Every counted slot has exactly one of 4 statuses beside it:
   ناقص / مرفوع ومستني المراجعة / محتاج تعديل / معتمد.
   File name + upload date + notes beside each item.
5. Review/approval stays **inside the item**: centre clicks اعتماد or
   طلب تعديل on a waiting item; modification requires a note, visible to the
   faculty on the item. No reviewer assignment. Faculty manager uploads /
   re-uploads in the same slot; re-upload after محتاج تعديل returns the slot
   to مستني المراجعة. Faculty manager lands directly on their own faculty
   page only; cannot browse other faculties; cannot approve.
6. Headline percentage = approved slots / counted slots. Uploaded count shown
   small beside it. University % = total approved / total counted.
7. Notifications: centre on faculty upload/re-upload; faculty manager on
   approval and on modification request.
8. Reviewer role: read-only faculties/faculty view (no upload, no approve),
   so existing reviewer accounts are not broken. (Assumption, flagged.)
9. File types: documents PDF/DOCX/XLSX (existing validation/storage);
   evacuation video MP4 with a larger limit (100 MB). Specific Arabic errors.
10. Checklist slots sync idempotently.
11. Deployment target changed 2026-12-16 (Railway trial ended): frontend AND
    backend on Vercel, like CampusCare. Backend = serverless function
    (`server/api/index.ts` + `server/vercel.json`, lazy cached Mongoose,
    no listen(), no Socket.io — notifications are REST + 30s polling).
    MongoDB on Atlas (new `mnu_quality` DB). Files on Mazen's existing
    Cloudinary account via the storage-adapter abstraction
    (`STORAGE_DRIVER=cloudinary`, local driver kept for dev/tests).
    Because Vercel functions cap request bodies at ~4.5 MB, checklist
    uploads go browser → Cloudinary directly with a server-signed intent
    (documents and MP4 alike), then the API verifies the stored asset
    (Admin API + streamed magic-byte/size validation + SHA-256) before
    registering the version. Assets are `authenticated` delivery type;
    viewing uses short-lived signed URLs. Cloudinary account setting
    "Allow delivery of PDF and ZIP files" must be enabled for PDF viewing.
    Full steps/env names: `DEPLOY.md`. Deployment itself still needs
    Mazen's explicit push/deploy order; secrets are pasted by him in Vercel.
    First deploy goes WITHOUT Cloudinary (Mazen, 2026-12-16): the app boots
    and the demo works with no Cloudinary env vars, uploads fall back to
    ephemeral /tmp storage (small files work, may vanish on redeploy,
    >4.5 MB rejected with a clear Arabic error, never a crash), and the
    signed direct path activates once he adds the keys + redeploys.

## Scope

- New shared checklist types/template (`shared/src/schemas/checklist.schema.ts`).
- New server `checklist` module: slot + file-version models, lazy idempotent
  sync, summary/faculty reads, upload, approve, request-modification,
  current-file download, version history; audit + notifications on mutations.
- Hierarchy create/update hooks call the same sync (new faculty/program gets
  slots immediately; deactivated program's slot is hidden and uncounted,
  reactivation restores it with its file/status intact).
- Client: new `checklist` feature (faculties home + faculty page matching the
  concept), simplified navigation per role, routes `/` (role home) and
  `/faculties/:facultyId` (checklist page; distinct from admin `/faculties`).
  Old centre/faculty routes (events, submissions, reviews, dashboards,
  reports) removed from the client router; unknown/old paths redirect home.
- Dev seed (`seed.ts`) extended: 8 faculties like the concept, programs,
  faculty-manager accounts, checklist slots with varied statuses and real
  sample files, university plan uploaded by centre. Code-only change;
  `seed:production` untouched.
- Tests: server integration (sync idempotency, percentage math, permission
  matrix, approve/modification/re-upload flow, university-plan exclusion,
  file-type errors) + client (navigation simplification, faculty page
  rendering/statuses/percentage). Live local run + screenshots.
- Vercel readiness: Cloudinary storage driver + signed direct upload
  (intent/complete/file-url endpoints + client path with local multipart
  fallback), REST notification polling (Socket.io removed from client),
  serverless entry + cached Mongoose + env guards, `DEPLOY.md`, and tests
  for the driver, direct-upload flow, client path, and serverless entry.

## Out of scope

- Deleting old events/submissions/dashboards/reports server code or data.
  It stays in the codebase (API still mounted) but unreachable from the new
  UI; removing it is a later, separate decision. Historical submissions are
  NOT migrated into checklist slots.
- Training-courses section (set aside by this pivot; item 10 is a document).
- Push/deploy/merge. Local branch + commits only.

## Assumptions

- Sync approach: **lazy sync on checklist reads** (home + faculty page) plus
  explicit sync after faculty/program create/update. This makes an existing
  deployment self-heal on first visit after upgrade — no migration script or
  manual step — and upserts are `$setOnInsert` so uploaded files/statuses are
  never wiped or duplicated. Unique index `(facultyId, itemKey, subKey)`.
- Year slots are fixed labels for now (reports 2024–2026; evacuation
  2023/2024–2025/2026). Rolling them forward yearly is a future edit of the
  shared template; old year slots would remain until then.
- Inactive faculties are excluded from centre home and university totals.
- Centre may also upload on behalf of a faculty? **No** — only the faculty
  manager uploads counted slots; centre uploads only the university plan.
  (Keeps accountability clear; easy to relax later if the supervisor asks.)
- Approved slot can be re-uploaded by the faculty (new version) and returns
  to مستني المراجعة — a replaced approved document must be re-approved.
- Video limit 100 MB, documents 25 MB (existing platform cap).
