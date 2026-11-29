# REST API Contract: Quality & Academic Accreditation Communication Management Platform

**Base URL**: `/api` (Local: `http://localhost:5000/api`, Production: `https://<railway-domain>/api`)
**Authentication**: `Authorization: Bearer <accessToken>` + HTTP-only Refresh Cookie (`qms_refresh_token` scoped to `/api/auth`)
**Shared Zod Validation**: All request bodies, query filters, and response DTOs validated via `@qms/shared`

---

## 1. Standard Response & Arabic Error Envelopes

### Success Envelope
```json
{
  "success": true,
  "data": {},
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 42,
    "totalPages": 3
  }
}
```

### Error Envelope (100% Formal Modern Standard Arabic `messageAr`)
```json
{
  "success": false,
  "error": {
    "code": "INVALID_STATE_TRANSITION",
    "messageAr": "لا يمكن اعتماد الوثيقة نهائياً قبل إتمام المراجعة الفنية من المراجع المختص.",
    "fieldErrors": {
      "noteAr": ["إدخال الملاحظة التوضيحية إلزامي عند إعادة الوثيقة للتعديل."]
    }
  }
}
```

| HTTP Status | Canonical `error.code` | When Returned |
| :--- | :--- | :--- |
| `400` | `VALIDATION_ERROR` / `FILE_CONSTRAINT_VIOLATION` | Zod validation failure, disallowed format (`!in ['PDF','DOCX','XLSX']`), or size `> maxFileSizeMb` |
| `401` | `UNAUTHENTICATED` / `SESSION_REVOKED` | Missing/expired token, deactivated account (`isActive=false`), or `tokenVersion` mismatch |
| `403` | `FORBIDDEN_ROLE` / `FORBIDDEN_SCOPE` | Role lacks permission or actor attempts cross-faculty / unrouted-submission access |
| `404` | `RESOURCE_NOT_FOUND` | Missing ID **or** hidden Event (`isVisibleToUnits=false`) accessed by `FACULTY_UNIT_DIRECTOR`/`REVIEWER` |
| `409` | `STATE_CONFLICT` / `ENTITY_HAS_HISTORY` | Optimistic concurrency mismatch, closed Event (`isClosed=true`), or hard-delete attempted on referenced entity |
| `422` | `INVALID_STATE_TRANSITION` | Transition violates `@qms/shared` 8-status transition matrix (`FR-026`) |

---

## 2. Health & Infrastructure

| Method | Path | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Railway healthcheck (`{ success: true, data: { status: "ok", db: "connected", timestamp } }`) |

---

## 3. Domain A — Auth, Users & Organizational Hierarchy

### 3.1 Authentication (`/api/auth`)

| Method | Path | Roles | Request (`@qms/shared`) | Response & Side Effects |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/login` | Public | `{ email, password }` | Verifies credentials & `isActive`; sets HTTP-only `qms_refresh_token` cookie (`SameSite=None; Secure` in prod, `Lax` in dev); returns `{ accessToken, user }`; writes `AUTH_LOGIN_SUCCESS` or `AUTH_LOGIN_FAILED` Audit Log. |
| `POST` | `/api/auth/refresh` | Refresh Cookie | Cookie `qms_refresh_token` | Rotates refresh token hash, verifies `isActive` & `tokenVersion`, returns `{ accessToken, user }`. |
| `POST` | `/api/auth/logout` | Authenticated | — | Clears `refreshTokenHash` & cookie; writes `AUTH_LOGOUT` Audit Log. |
| `GET` | `/api/auth/me` | Authenticated | — | Returns current `{ user }` profile with populated `faculty` summary. |
| `PATCH` | `/api/auth/change-password` | Authenticated | `{ currentPassword, newPassword }` | Verifies `currentPassword`, updates `passwordHash`, increments `tokenVersion`, rotates session, writes `AUTH_PASSWORD_CHANGED` Audit Log. |
| `GET` | `/api/auth/demo-accounts` | Public *(gated by `ENABLE_DEMO_LOGIN=true`)* | — | When `ENABLE_DEMO_LOGIN=true`, returns `{ accounts: [{ role, jobTitleAr, fullNameAr, email, facultyNameAr }] }` for active seeded accounts across all 4 roles; when `false`/unset, returns `404 RESOURCE_NOT_FOUND` (login screen hides demo buttons). |
| `POST` | `/api/auth/demo-login` | Public *(gated by `ENABLE_DEMO_LOGIN=true`)* | `{ email }` | When `ENABLE_DEMO_LOGIN=true`, signs in as the matching active seeded showcase account with no password, sets `qms_refresh_token` cookie, returns `{ accessToken, user }`, and logs `AUTH_DEMO_LOGIN`; when `false`/unset, returns `404 RESOURCE_NOT_FOUND`. |

### 3.2 User Administration (`/api/users`)

| Method | Path | Roles | Purpose & Query Scoping |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/users` | `SYSTEM_ADMIN` (full list), `CENTER_ADMIN` (`?role=REVIEWER&isActive=true` lookup for routing) | Paginated filterable user directory (`role`, `facultyId`, `isActive`, `search`). |
| `POST` | `/api/users` | `SYSTEM_ADMIN` | Provisions account (`fullNameAr`, `email`, `password`, `role`, `jobTitleAr`, `facultyId`); enforces active `facultyId` (`isActive=true`) iff `FACULTY_UNIT_DIRECTOR`; logs `USER_CREATED`. |
| `PATCH` | `/api/users/:id` | `SYSTEM_ADMIN` | Updates name, role, `jobTitleAr`, or active `facultyId`; if `role` or `facultyId` changes, increments `tokenVersion`, emits `auth:session_revoked`, and—if changing away from `REVIEWER`—flags active `UNDER_REVIEW` submissions (`requiresReviewerReassignment=true`) & alerts `CENTER_ADMIN`; logs `USER_UPDATED`. |
| `PATCH` | `/api/users/:id/status` | `SYSTEM_ADMIN` | `{ isActive: boolean }` — on `false`: increments `tokenVersion`, emits `auth:session_revoked` & revokes sockets, flags any `UNDER_REVIEW` submissions (`requiresReviewerReassignment=true`) & alerts `CENTER_ADMIN` (`FR-010`); logs `USER_STATUS_CHANGED`. |
| `POST` | `/api/users/:id/reset-password` | `SYSTEM_ADMIN` | `{ newPassword }` — updates hash, increments `tokenVersion`, logs `USER_PASSWORD_RESET`. |

### 3.3 Organizational Hierarchy (`/api/faculties` & `/api/programs`)

| Method | Path | Roles | Purpose & Scoping |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/faculties` | `SYSTEM_ADMIN`, `CENTER_ADMIN`, `FACULTY_UNIT_DIRECTOR` | `SYSTEM_ADMIN` & `CENTER_ADMIN`: all faculties (`?isActive=`). `FACULTY_UNIT_DIRECTOR`: restricted strictly to `[actor.facultyId]`. |
| `POST` | `/api/faculties` | `SYSTEM_ADMIN` | Creates Faculty (`nameAr`, `code`, `descriptionAr`), syncs never-published `UNIVERSITY_ALL_FACULTIES` draft events (`FR-018`), and logs `FACULTY_CREATED`. |
| `PATCH` | `/api/faculties/:id` | `SYSTEM_ADMIN` | Updates details or `isActive` (soft deactivation); triggers draft-event slot sync if never-published multi-target events exist (`FR-018`); logs `FACULTY_UPDATED`. |
| `DELETE` | `/api/faculties/:id` | `SYSTEM_ADMIN` | Allowed only if zero `programs`, `users`, `events` (`targetFacultyId`), and `submissions` reference `_id` (`409 ENTITY_HAS_HISTORY` otherwise per `FR-013`). |
| `GET` | `/api/programs` | `SYSTEM_ADMIN`, `CENTER_ADMIN`, `FACULTY_UNIT_DIRECTOR` | Filterable by `facultyId` & `isActive`; `FACULTY_UNIT_DIRECTOR` forced to `facultyId = actor.facultyId`. |
| `POST` | `/api/programs` | `SYSTEM_ADMIN` | Creates Program (`facultyId`, `nameAr`, `code`, `degreeTypeAr`), syncs never-published `ALL_PROGRAMS` draft events if parent Faculty is active (`FR-018`), and logs `PROGRAM_CREATED`. |
| `PATCH` | `/api/programs/:id` | `SYSTEM_ADMIN` | Updates details or `isActive`; syncs never-published `ALL_PROGRAMS` drafts (`FR-018`); logs `PROGRAM_UPDATED`. |
| `DELETE` | `/api/programs/:id` | `SYSTEM_ADMIN` | Allowed only if zero `events` (`targetProgramId`) and `submissions` (`programId`) reference `_id` (`FR-013`). |

---

## 4. Domain B — Document Upload Events (`/api/events`)

| Method | Path | Roles | Request / Behavior |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/events` | `CENTER_ADMIN`, `FACULTY_UNIT_DIRECTOR` | Paginated events with aggregated submission progress. `FACULTY_UNIT_DIRECTOR` query enforces `{ isVisibleToUnits: true }` + existence of `Submission` with `{ facultyId: actor.facultyId }`, computing progress strictly over `{ facultyId: actor.facultyId }`. |
| `GET` | `/api/events/:id` | `CENTER_ADMIN`, `FACULTY_UNIT_DIRECTOR` | Event details + scoped submissions summary (`404` if hidden for non-Center; `403 FORBIDDEN_SCOPE` if zero submissions belong to `actor.facultyId`; progress & slots scoped strictly to `actor.facultyId` for `FACULTY_UNIT_DIRECTOR`). |
| `POST` | `/api/events` | `CENTER_ADMIN` | Creates Event (`titleAr`, `documentCategoryAr`, `descriptionAr`, `dueDate`, `priority`, `scope`, `targetFacultyId?`, `targetProgramId?`, `allowedFormats`, `maxFileSizeMb`, `isVisibleToUnits`, `standardRef?`; resolves `targetFacultyId = program.facultyId` when `scope='SINGLE_PROGRAM'`), expands target `Submission` slots (`status='REQUIRED'`), and if `isVisibleToUnits=true` sets `hasBeenPublished=true` & dispatches `EVENT_PUBLISHED` notifications; logs `EVENT_CREATED`. |
| `PATCH` | `/api/events/:id` | `CENTER_ADMIN` | Updates editable fields (`titleAr`, `documentCategoryAr`, `descriptionAr`, `dueDate`, `priority`, `allowedFormats`, `maxFileSizeMb`, `standardRef`; `scope` editable only when `hasBeenPublished=false`); logs `EVENT_UPDATED`. |
| `PATCH` | `/api/events/:id/visibility` | `CENTER_ADMIN` | `{ isVisibleToUnits: boolean }` — first `true` sets `hasBeenPublished=true` and notifies targeted `FACULTY_UNIT_DIRECTOR`s; `false` hides immediately from units & reviewers (`FR-017`); logs `EVENT_VISIBILITY_CHANGED`. |
| `POST` | `/api/events/:id/sync-targets` | `CENTER_ADMIN` | Manual opt-in `تحديث الجهات المستهدفة` (`FR-018`) for published open `UNIVERSITY_ALL_FACULTIES` / `ALL_PROGRAMS` events: idempotently appends `REQUIRED` slots for newly activated Faculties/Programs, notifies newly targeted directors, returns `{ addedCount }`, logs `EVENT_TARGETS_SYNCED`. |
| `PATCH` | `/api/events/:id/closure` | `CENTER_ADMIN` | `{ isClosed: boolean, reasonAr?: string }` — locks (`إغلاق الحدث`) or reopens (`إعادة فتح الحدث`) all mutations across child submissions (`FR-019`), dispatches `EVENT_CLOSURE_CHANGED` notifications, logs `EVENT_CLOSED` / `EVENT_REOPENED`. |

---

## 5. Domains C & D — Submissions, Versions, Routing, State Machine & Notes (`/api/submissions`)

| Method | Path | Roles | Behavior & DB Query Filter |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/submissions` | `CENTER_ADMIN`, `FACULTY_UNIT_DIRECTOR`, `REVIEWER` | Paginated list filtered by `eventId`, `facultyId`, `programId`, `targetType`, `status`, `priority`, `isOverdue`, `requiresReviewerReassignment`. Mandatory DB filter: `FACULTY_UNIT_DIRECTOR -> { facultyId: actor.facultyId, eventId: { $in: visibleEventIds } }`; `REVIEWER -> { assignedReviewerId: actor.id, eventId: { $in: visibleEventIds } }`. |
| `GET` | `/api/submissions/:id` | `CENTER_ADMIN`, `FACULTY_UNIT_DIRECTOR`, `REVIEWER` | Enforces identical `facultyId` / `assignedReviewerId` + `event.isVisibleToUnits=true` checks (`404` if hidden, `403` if out of scope); returns Submission + parent Event rules + `versions[]` (`سجل الإصدارات`) + chronological `notes[]` (`المسار الزمني` with `eventSummaryAr` + optional/required `contentAr`) + allowed next transitions for current actor. |
| `POST` | `/api/submissions/:id/versions` | `FACULTY_UNIT_DIRECTOR` (owning `facultyId` only) | `multipart/form-data` (`file`, optional `uploadNoteAr`). Verifies `event.isVisibleToUnits && !event.isClosed` and `status in ['REQUIRED','UPLOADED_READY','NEEDS_MODIFICATION','REJECTED']`; validates magic bytes & `maxFileSizeMb`; stores immutable `v(N+1)` with SHA-256; transitions `status -> 'UPLOADED_READY'`; on `v2+`, copies active `assignedReviewerId` to `previousReviewerId` and resets `assignedReviewerId = null` (`FR-028`, `FR-029`); appends `UPLOAD_NOTE` timeline entry (`eventSummaryAr` + `uploadNoteAr`); notifies `CENTER_ADMIN` + emits `submission:updated`/`dashboard:invalidate`; logs `SUBMISSION_VERSION_UPLOADED`. |
| `GET` | `/api/submissions/:id/versions/:versionNumber/download` | `CENTER_ADMIN`, `FACULTY_UNIT_DIRECTOR` (scoped), `REVIEWER` (assigned) | Streams file from `IStorageProvider` (`?disposition=inline\|attachment`) after full RBAC + `event.isVisibleToUnits=true` verification (`FR-023`). |
| `PATCH` | `/api/submissions/:id/assign-reviewer` | `CENTER_ADMIN` | `{ reviewerId, noteAr? }` — verifies `event.isClosed === false`, `reviewer` is active `REVIEWER`, and `status in ['UPLOADED_READY', 'UNDER_REVIEW']`; sets `status = 'UNDER_REVIEW'`, `assignedReviewerId = reviewerId`, `previousReviewerId = reviewerId`, `requiresReviewerReassignment = false`; appends `REVIEWER_ASSIGNMENT` timeline entry; notifies `REVIEWER` & `FACULTY_UNIT_DIRECTOR` + emits `submission:updated`/`dashboard:invalidate`; logs `SUBMISSION_REVIEWER_ASSIGNED`. |
| `PATCH` | `/api/submissions/:id/status` | `CENTER_ADMIN`, `REVIEWER` (assigned, visible Event) | `{ toStatus, noteAr?, expectedCurrentStatus? }` — validates against `@qms/shared` state machine (`FR-026`–`FR-030`, including mandatory `noteAr` enforcement, Reviewer-only `REVIEWED`, Center-only `FINALLY_APPROVED` requiring `reviewedVersionNumber === currentVersionNumber`, Center `-> CANCELLED` across open non-approved statuses, and Center controlled recovery from `FINALLY_APPROVED`/`CANCELLED`); appends `submission_notes` milestone (`eventSummaryAr` + `noteAr`) + `audit_logs` + dispatches notifications & socket invalidations. |
| `POST` | `/api/submissions/:id/notes` | `CENTER_ADMIN`, `FACULTY_UNIT_DIRECTOR` (scoped), `REVIEWER` (assigned) | `{ contentAr, linkedVersionNumber? }` — appends standalone two-way note (`noteType='CONVERSATION'`, required `contentAr`) while `event.isClosed === false` (and `event.isVisibleToUnits === true` for non-Center); notifies counterpart actors + emits `submission:updated`; logs `SUBMISSION_NOTE_ADDED`. |

---

## 6. Domain E — Three-Level Real-Time Dashboards (`/api/dashboards`)

| Method | Path | Roles | Aggregation Payload |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/dashboards/university` | `CENTER_ADMIN` | Supports `?visibilityMode=published\|staged` (default `published`, `FR-031`). Returns overall completion % (`0%` when `0` non-cancelled slots), counts across all 8 statuses, urgent (`URGENT`) & overdue (`متأخر`) Events spotlight, and `facultyComparison[]` (`facultyId`, `nameAr`, `totalSlots`, `uploadedOrInReview`, `bottlenecksCount`, `finallyApprovedCount`, `overdueCount`, `completionRate`) (`FR-032`). |
| `GET` | `/api/dashboards/faculties/:facultyId` | `CENTER_ADMIN`, `FACULTY_UNIT_DIRECTOR` (`actor.facultyId === :facultyId`) | Supports `?visibilityMode=published\|staged` (`staged` restricted strictly to `CENTER_ADMIN`, `403` for Unit Director). Returns combined & split (`FACULTY` vs `PROGRAM`) status summaries, `programComparison[]` across the Faculty's active Programs, `pendingActionItems[]` (`REQUIRED`, `NEEDS_MODIFICATION`, `REJECTED`, overdue), and `recentNotes[]` (strictly filtered by `visibleEventIds` when `published`) (`FR-033`). |
| `GET` | `/api/dashboards/programs/:programId` | `CENTER_ADMIN`, `FACULTY_UNIT_DIRECTOR` (`program.facultyId === actor.facultyId`) | Supports `?visibilityMode=published\|staged` (`staged` restricted strictly to `CENTER_ADMIN`). Returns Program readiness score (`نسبة جاهزية البرنامج` = `FINALLY_APPROVED / total non-cancelled Program-targeted Submissions`, `0%` when `0` slots exist) + complete `documentMatrix[]` of matching Events targeting that Program (including `assignedReviewer` populated exclusively for `CENTER_ADMIN`) (`FR-034`). |

---

## 7. Domain F — Notifications, Exports & Immutable Audit Trail

| Method | Path | Roles | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/notifications` | Authenticated | Paginated recipient notifications (`?unreadOnly=true`), excluding both list items and `unreadCount` tied to currently hidden Events (`isVisibleToUnits=false`) for non-Center roles. |
| `PATCH` | `/api/notifications/:id/read` | Authenticated (owner) | Marks single notification `isRead = true`. |
| `PATCH` | `/api/notifications/read-all` | Authenticated | Marks all recipient's unread notifications `isRead = true`. |
| `GET` | `/api/reports/submissions/excel` | `CENTER_ADMIN`, `FACULTY_UNIT_DIRECTOR` (scoped) | Streams RTL `.xlsx` report filtered by `level` (`UNIVERSITY`/`FACULTY`/`PROGRAM`), `facultyId`, `programId`, `eventId`, `documentCategoryAr`, `status`, `priority`, `fromDate`, `toDate` (`FR-036`). For `FACULTY_UNIT_DIRECTOR`, rejects `level=UNIVERSITY` or cross-faculty `facultyId`/`programId` with `403 FORBIDDEN_SCOPE` and enforces `{ facultyId: actor.facultyId, eventId: { $in: visibleEventIds } }`. |
| `GET` | `/api/reports/submissions/pdf` | `CENTER_ADMIN`, `FACULTY_UNIT_DIRECTOR` (scoped) | Streams `Cairo`-shaped RTL `.pdf` executive report with identical query filters, RBAC/visibility scope enforcement, & `DESIGN.md` header (`FR-036`). |
| `GET` | `/api/audit-logs` | `SYSTEM_ADMIN`, `CENTER_ADMIN` | Paginated read-only Audit Trail searchable by `actorId`, `actorSearch` (name/email), `actorRole`, `actorJobTitleAr`, `action`, `entityType`, `entityId`, `facultyId`, `fromDate`, `toDate` (`FR-037`, `FR-038`). Zero `PUT`/`PATCH`/`DELETE` endpoints exist. |
| `GET` | `/api/audit-logs/export/:format` | `SYSTEM_ADMIN`, `CENTER_ADMIN` | Exports filtered Audit Trail as `excel` (`.xlsx`) or `pdf` (`.pdf`) (`FR-038`). |
