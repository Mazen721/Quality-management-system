---
description: "Dependency-ordered Phase 1–7 engineering task list for the Quality & Academic Accreditation Communication Management Platform"
---

# Tasks: Quality & Academic Accreditation Communication Management Platform — Phase 1 Master Plan

**Input**: Design documents from `/specs/001-qms-accreditation-platform/` (`spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/rest-api.md`, `contracts/socket-events.md`, `quickstart.md`) + `DESIGN.md` + `.specify/memory/constitution.md`

**Prerequisites**: Node.js `>= 20.11 LTS`, `npm >= 10` workspaces, MongoDB `>= 7.0`

**Tests**: Automated Vitest + Supertest integration, RBAC, state-machine, storage-versioning, and audit-immutability tests are MANDATORY per Constitution Principle VI and `spec.md` (`SC-001`–`SC-008`).

**Organization**: Structured into the **7 sequential engineering phases** defined in `plan.md`, mapping every user-facing phase cleanly to User Stories `US1`–`US6` from `spec.md` so each phase delivers a buildable, independently verifiable increment.

## Format: `- [ ] [TaskID] [P?] [Story?] Description with exact file path`

- **`[P]`**: Safe to execute in parallel (touches independent files with no dependency on incomplete sibling tasks)
- **`[US1]`–`[US6]`**: Traceability tag mapping user-story phase tasks to `spec.md` User Stories (`US1`–`US6`); omitted on Phase 1 (Setup/Foundation) and Phase 7 (Polish/Verification)
- **Package Manager**: Use `npm` exclusively (root `npm install`, `npm run <script> --workspace=<pkg>`, or `cd server && npm run ...` / `cd client && npm run ...` — never `pnpm` or `yarn`, and always import shared code via `@qms/shared`, never relative `../../shared`)

---

## Phase 1: Setup & Core Foundation (`shared/`, `server/`, `client/`, `@qms/shared` Contracts, RTL `Cairo` Shell & Cloud Config)

**Purpose**: Initialize the 3-workspace `npm` monorepo (`@qms/shared`, `server`, `client`), author all canonical shared enums/constants/state-machine/Zod contracts, scaffold Express `/api/health` and the RTL `Cairo` `DESIGN.md` application shell, and add Vercel/Railway deployment configs.

**⚠️ CRITICAL**: Complete Phase 1 before starting Phase 2 (`US1`).

- [X] T001 Initialize root `npm` workspaces manifest (`"workspaces": ["shared", "server", "client"]`, `"railway"` in `devDependencies` for IaC, unified `build`, `dev:server`, `dev:client`, `typecheck`, `lint`, `test`, and `seed` scripts), root `.gitignore` (`node_modules`, `dist`, `server/storage/*`, `.env`), and strict shared compiler baseline (`strict: true`, `noImplicitAny: true`) in `package.json`, `.gitignore`, and `tsconfig.base.json`
- [X] T002 [P] Scaffold workspace package manifests (`"type": "module"` across workspaces; `"module": "NodeNext"` & `"moduleResolution": "NodeNext"` with explicit `.js` internal relative specifiers in `shared` & `server`; `"moduleResolution": "Bundler"` & `optimizeDeps: { include: ['@qms/shared'] }` in `client/vite.config.ts`; `@fontsource/cairo` in `server/package.json` for offline PDF font embedding), ESLint configs, Vitest configs, and environment templates (`ENABLE_DEMO_LOGIN`, `MONGODB_URI`, `JWT_*`, `CLIENT_URL`, `STORAGE_*`, `SMTP_*`, `VITE_API_URL`, `VITE_SOCKET_URL`) in `shared/package.json`, `shared/tsconfig.json`, `server/package.json`, `server/tsconfig.json`, `server/.env.example`, `client/package.json`, `client/tsconfig.json`, `client/vite.config.ts`, and `client/.env.example`
- [X] T003 [P] Configure cloud deployment manifests for Vercel (`client` workspace build + SPA rewrites) and Railway (`server` workspace build/start/healthcheck `/api/health` + `/data/storage` volume config + isolated IaC TypeScript config per `quickstart.md` §7) in `client/vercel.json`, `.railway/railway.ts`, and `.railway/tsconfig.json`
- [X] T004 Implement canonical domain enums (`UserRole`, `UserJobTitleAr`, `EventPriority`, `EventScope`, `SubmissionTargetType`, `AllowedFileFormat`, `SubmissionStatus`, `PolymorphicEntityType`, `NotificationType` per `data-model.md` §1) in `shared/src/enums/index.ts`
- [X] T005 [P] Implement formal Modern Standard Arabic display label maps, document category presets, canonical API error codes, and the `StatusBadge` mapping pairing the exact 8 `SubmissionStatus` Arabic text labels (`مطلوب`, `تم الرفع / جاهز للمراجعة`, `تحت المراجعة`, `تمت المراجعة`, `بحاجة لتعديل`, `مرفوض`, `ملغي`, `معتمد نهائياً`, plus `متأخر`) with the 10 `DESIGN.md` §8.2 visual color/border/dot tokens (`per data-model.md §1 & §4`) in `shared/src/constants/arabic-labels.ts` and `shared/src/constants/error-codes.ts`
- [X] T006 [P] Implement the pure 4-role RBAC permission map and 8-status workflow transition validator (enforcing mandatory note rules, Reviewer-only `REVIEWED`, Center-only `FINALLY_APPROVED` requiring prior `REVIEWED` on current version, direct Center triage, Center `-> CANCELLED` across open non-approved statuses including `REVIEWED`/`NEEDS_MODIFICATION`/`REJECTED`, and open-Event Center recovery per `data-model.md` §4 and `spec.md` `FR-026`–`FR-030`) in `shared/src/permissions/rbac.ts` and `shared/src/permissions/submission-state-machine.ts`
- [X] T007 Implement canonical Zod request/query/DTO validation schemas with 100% Arabic validation error messages across Domains A–F (including `>= 8` char letter+digit password policy, `{ email }` demo-login body, `SINGLE_PROGRAM` `targetProgramId` validation, `uploadNoteAr` `minLength: 2` when non-null, `?visibilityMode=published|staged` dashboard query, `documentCategoryAr` report filter, and `actorJobTitleAr` + `actorSearch` audit filters) and re-export all shared modules through the package barrel in `shared/src/schemas/auth.schema.ts`, `shared/src/schemas/hierarchy.schema.ts`, `shared/src/schemas/user.schema.ts`, `shared/src/schemas/event.schema.ts`, `shared/src/schemas/submission.schema.ts`, `shared/src/schemas/report-audit.schema.ts`, `shared/src/schemas/socket.schema.ts`, and `shared/src/index.ts`
- [X] T008 Write unit tests verifying all `@qms/shared` 8-status transitions (including `CENTER_ADMIN` `-> CANCELLED` from `REVIEWED`/`NEEDS_MODIFICATION`/`REJECTED`), mandatory-note guards, RBAC helpers, and Arabic Zod error messages in `shared/src/__tests__/submission-state-machine.test.ts` and `shared/src/__tests__/schemas.test.ts`
- [X] T009 [P] Implement validated server environment loader, MongoDB Mongoose connection manager, standard Arabic JSON envelope helpers, Zod validation middleware, global Arabic error handler, and Express bootstrap (`trust proxy = 1`, `CLIENT_URL` CORS with `credentials: true`, Helmet, `cookie-parser`, `GET /api/health`) in `server/src/config/env.ts`, `server/src/config/db.ts`, `server/src/middlewares/validateRequest.ts`, `server/src/middlewares/errorHandler.ts`, `server/src/app.ts`, and `server/src/index.ts`
- [X] T010 [P] Configure RTL HTML root (`<html lang="ar" dir="rtl">`), bundled `@fontsource-variable/cairo` (`letter-spacing: 0`, `tabular-nums`, `16px` mobile form inputs), `DESIGN.md` §4–§6 `:root` CSS tokens (`#122f4a` navy, `#c9a227` gold with `#0c2236` text, `#f4f6f9` canvas, `#ffffff` `.qms-card`, `.bidi-ltr`), and logical RTL Tailwind config in `client/index.html`, `client/src/styles/globals.css`, and `client/tailwind.config.ts`
- [X] T011 [P] Build shared `DESIGN.md` UI primitives—`BrandLogoSlot` (referencing `client/src/assets/mnu-logo.png` with strict empty-slot `onError` fallback and zero invented icons per `DESIGN.md` §2.2), `StatusBadge` (applying `DESIGN.md` §8.2 visual tokens while rendering the exact 8 `@qms/shared` Arabic status labels), `BidiText`, Arabic `EmptyStateCard`, `LoadingSkeleton`, and RTL-adapted `shadcn/ui` controls (`44px` mobile touch targets)—in `client/src/components/shared/BrandLogoSlot.tsx`, `client/src/components/shared/StatusBadge.tsx`, `client/src/components/shared/BidiText.tsx`, `client/src/components/shared/EmptyStateCard.tsx`, `client/src/components/shared/LoadingSkeleton.tsx`, and `client/src/components/ui/`
- [X] T012 Implement the responsive application shell (`DESIGN.md` §7 Desktop Navy Top Bar `>= 1024px` + Mobile Compact Header & Fixed Bottom Dock `< 1024px` strictly capped at `<= 5` single-word Arabic destinations per role—placing secondary links like `CENTER_ADMIN` `سجل التدقيق` in the profile/more sheet—with `#c9a227` gold active pill, `#0c2236` foreground, and safe bottom clearance), Radix `DirectionProvider dir="rtl"`, TanStack `QueryClientProvider`, and API client with silent refresh interceptor in `client/src/layouts/AppShell.tsx`, `client/src/lib/api-client.ts`, `client/src/App.tsx`, and `client/src/main.tsx`

**Checkpoint**: Root `npm install`, `npm run build`, `npm run typecheck`, and `npm test --workspace=@qms/shared` pass; `GET /api/health` returns `200` and `client/` renders the RTL `Cairo` shell.

---

## Phase 2: User Story 1 — Authentication, 4-Role RBAC, Immutable Audit Service, Hierarchy Admin & Showcase Demo Login (`Domain A`, Priority: P1) 🎯 MVP

**Goal**: Deliver tamper-evident Audit Trail persistence, JWT + HTTP-only refresh cookie authentication, `ENABLE_DEMO_LOGIN=true` showcase quick-login for all 4 seeded roles, 4-role RBAC + scope isolation middlewares, Faculty & Academic Program hierarchy CRUD (with soft-deactivation history protection), System Admin user provisioning/session revocation, and institutional seed data.

**Independent Test**: Run `npm run seed --workspace=server`, sign in via credentials and via Showcase Demo Login buttons (`ENABLE_DEMO_LOGIN=true`; verify `404` & hidden UI when `false`), manage Faculties, Programs, and Users as `مسؤول النظام`, confirm soft-deactivation blocks login and flags active Reviewer items, and verify `audit_logs` rejects updates/deletes.

### Backend Models, Services & Endpoints (`US1`)

- [X] T013 [US1] Create append-only `AuditLog` Mongoose model citing canonical constraints from `data-model.md` §3.9 (`audit_logs._id`, `audit_logs.actorId`, `audit_logs.actorEmail`, `audit_logs.actorNameAr`, `audit_logs.actorRole`, `audit_logs.actorJobTitleAr`, `audit_logs.action`, `audit_logs.summaryAr`, `audit_logs.entityType`, `audit_logs.entityId`, `audit_logs.facultyId`, `audit_logs.beforeState`, `audit_logs.afterState`, `audit_logs.ipAddress`, `audit_logs.userAgent`, `audit_logs.createdAt`) with Mongoose pre-hooks blocking all update/replace/delete operations, plus `AuditService.record(...)` in `server/src/modules/audit/audit-log.model.ts` and `server/src/modules/audit/audit.service.ts`
- [X] T014 [P] [US1] Create `Faculty` Mongoose model citing canonical constraints from `data-model.md` §3.1 (`faculties._id`, `faculties.nameAr`, `faculties.code`, `faculties.descriptionAr`, `faculties.isActive`, `faculties.createdById`, `faculties.createdAt`, `faculties.updatedAt`) with reference-checked pre-delete guard across `programs`, `users`, `events`, and `submissions` (`FR-013`) in `server/src/modules/hierarchy/faculty.model.ts`
- [X] T015 [P] [US1] Create `Program` Mongoose model citing canonical constraints from `data-model.md` §3.2 (`programs._id`, `programs.facultyId`, `programs.nameAr`, `programs.code`, `programs.degreeTypeAr`, `programs.isActive`, `programs.createdById`, `programs.createdAt`, `programs.updatedAt`) with reference-checked pre-delete guard across `events` and `submissions` (`FR-013`) in `server/src/modules/hierarchy/program.model.ts`
- [X] T016 [P] [US1] Create `User` Mongoose model citing canonical constraints from `data-model.md` §3.3 (`users._id`, `users.fullNameAr`, `users.email`, `users.passwordHash`, `users.role`, `users.jobTitleAr`, `users.facultyId`, `users.isActive`, `users.tokenVersion`, `users.refreshTokenHash`, `users.lastLoginAt`, `users.createdAt`, `users.updatedAt`) enforcing `(role === 'FACULTY_UNIT_DIRECTOR') === (facultyId !== null)`, preserving `مدير المركز` vs `نائب مدير المركز` job titles, and blocking hard-deletes via Mongoose pre-delete guard (`FR-013`) in `server/src/modules/users/user.model.ts`
- [X] T017 [US1] Implement `authenticateJwt` (verifying `user.isActive` & `tokenVersion`), `requireRoles(...)`, and `buildScopeFilter(...)` defense-in-depth query helper middlewares (enforcing `facultyId` for `FACULTY_UNIT_DIRECTOR`, `assignedReviewerId` for `REVIEWER`, and resolving `visibleEventIds` where `isVisibleToUnits: true` for non-Center roles) in `server/src/middlewares/auth.middleware.ts` and `server/src/middlewares/rbac.middleware.ts`
- [X] T018 [US1] Implement authentication controller/service (`POST /api/auth/login`, `POST /api/auth/refresh`, `POST /api/auth/logout`, `GET /api/auth/me`, `PATCH /api/auth/change-password`) with cross-origin `qms_refresh_token` cookie flags (`SameSite=None; Secure` in production, `Lax` in dev), `@qms/shared` Zod validation, and `AuditService` logging in `server/src/modules/auth/auth.service.ts`, `server/src/modules/auth/auth.controller.ts`, and `server/src/modules/auth/auth.routes.ts`
- [X] T019 [US1] Implement Showcase Demo Login endpoints (`GET /api/auth/demo-accounts` and `POST /api/auth/demo-login` accepting `{ email }` per `contracts/rest-api.md` §3.1) gated strictly by `process.env.ENABLE_DEMO_LOGIN === 'true'`—returning seeded accounts across all 4 roles (`SYSTEM_ADMIN`, `CENTER_ADMIN`, `FACULTY_UNIT_DIRECTOR`, `REVIEWER`) for passwordless one-click sign-in with `AUTH_DEMO_LOGIN` audit logging when enabled, and returning `404 RESOURCE_NOT_FOUND` when disabled—in `server/src/modules/auth/demo-auth.controller.ts` and `server/src/modules/auth/auth.routes.ts`
- [X] T020 [P] [US1] Implement Faculty & Academic Program CRUD services, controllers, and routes (`/api/faculties`, `/api/programs` restricted on `GET` to `SYSTEM_ADMIN`, `CENTER_ADMIN`, and `FACULTY_UNIT_DIRECTOR` per `contracts/rest-api.md` §3.3) with `@qms/shared` Zod validation, `FACULTY_UNIT_DIRECTOR` query scoping, soft-deactivation enforcement (`409 ENTITY_HAS_HISTORY` on referenced delete), and `AuditService` recording in `server/src/modules/hierarchy/hierarchy.service.ts`, `server/src/modules/hierarchy/hierarchy.controller.ts`, and `server/src/modules/hierarchy/hierarchy.routes.ts`
- [X] T021 [P] [US1] Implement User Administration CRUD (verifying `Faculty.exists({ _id: facultyId, isActive: true })` for `FACULTY_UNIT_DIRECTOR`), role/faculty mutation handling (`tokenVersion` increment + Reviewer reassignment handoff when changing role away from `REVIEWER`), activation/deactivation (`tokenVersion` increment + flagging active `UNDER_REVIEW` submissions with `requiresReviewerReassignment = true` when a `REVIEWER` is deactivated per `FR-010`), and password-reset endpoints (`/api/users` per `contracts/rest-api.md` §3.2) with `@qms/shared` Zod validation and `AuditService` recording in `server/src/modules/users/users.service.ts`, `server/src/modules/users/users.controller.ts`, and `server/src/modules/users/users.routes.ts`
- [X] T022 [US1] Create idempotent institutional seed script populating Faculties, Academic Programs, and showcase accounts for all 4 roles (including distinct `مدير المركز` and `نائب مدير المركز` accounts, Faculty Unit Directors, and 2 Reviewers) in `server/src/seeds/seed.ts`

### Frontend Screens & Tests (`US1`)

- [X] T023 [US1] Implement client Auth context, protected role route guards, RTL Arabic Login page (`DESIGN.md` §2.1 & §8.8 card layout + conditional Showcase Demo Login quick-login buttons for all 4 roles querying `GET /api/auth/demo-accounts` and staying completely hidden on `404`), and self-service password-change modal in `client/src/features/auth/AuthContext.tsx`, `client/src/features/auth/ProtectedRoute.tsx`, `client/src/features/auth/LoginPage.tsx`, and `client/src/features/auth/ChangePasswordModal.tsx`
- [X] T024 [P] [US1] Build `SYSTEM_ADMIN` Faculties & Academic Programs management views (100% Arabic copy, `Cairo` typography, desktop table + `< 768px` stacked mobile cards per `DESIGN.md` §8.3, create/edit modals, soft-deactivation confirmations, and Arabic loading/empty/error states) in `client/src/features/hierarchy/FacultiesPage.tsx`, `client/src/features/hierarchy/ProgramsPage.tsx`, and `client/src/features/hierarchy/HierarchyModals.tsx`
- [X] T025 [P] [US1] Build `SYSTEM_ADMIN` User Management directory & provisioning/edit/reset-password/activation dialogs (enforcing Faculty selector for `مدير وحدة الجودة بالكلية` and job-title selector `مدير المركز` / `نائب مدير المركز` for `CENTER_ADMIN`, with Arabic loading/empty/error states) in `client/src/features/users/UsersPage.tsx` and `client/src/features/users/UserFormModal.tsx`
- [X] T026 [US1] Write Vitest + Supertest integration tests verifying login/refresh/logout, `ENABLE_DEMO_LOGIN` on (`200`) vs off (`404`), immediate session revocation upon deactivation, `audit_logs` Mongoose pre-hook immutability (`updateOne`/`deleteOne` blocked), and soft-deactivation protection in `server/src/__tests__/auth-users-audit.integration.test.ts`

**Checkpoint**: `US1` MVP is complete and independently testable across backend and RTL frontend.

---

## Phase 3: User Story 2 — Document Upload Events, 4-Scope Target Expansion, Visibility Gate & Manual Event Closure (`Domain B`, Priority: P1)

**Goal**: Enable `CENTER_ADMIN` (`مدير المركز / نائب مدير المركز`) to create and manage Document Upload Events across all 4 scopes (`مستوى الجامعة`, `كلية بعينها`, `برنامج بعينه`, `جميع البرامج`), automatically generate independent `Submission` slots, stage hidden drafts (`غير ظاهر`) invisible to units/reviewers, trigger manual target sync (`تحديث الجهات المستهدفة`) on published open events, and manually close/reopen Events (`إغلاق / إعادة فتح الحدث`).

**Independent Test**: Create Events for each of the 4 scopes in `غير ظاهر` mode, verify `FACULTY_UNIT_DIRECTOR` receives `0` results/404, toggle to `ظاهر`, verify exact `Submission` slot counts and overdue flags, activate a new Faculty and run `POST /api/events/:id/sync-targets`, and test manual Event lock/reopen.

### Backend Models, Services & Endpoints (`US2`)

- [X] T027 [P] [US2] Create `Event` Mongoose model citing canonical constraints from `data-model.md` §3.4 (`events._id`, `events.titleAr`, `events.documentCategoryAr`, `events.descriptionAr`, `events.dueDate`, `events.priority`, `events.scope`, `events.targetFacultyId`, `events.targetProgramId`, `events.allowedFormats`, `events.maxFileSizeMb`, `events.isVisibleToUnits`, `events.hasBeenPublished`, `events.firstPublishedAt`, `events.isClosed`, `events.closedAt`, `events.closedById`, `events.standardRef`, `events.createdById`, `events.createdAt`, `events.updatedAt`) in `server/src/modules/events/event.model.ts`
- [X] T028 [P] [US2] Create `Submission` Mongoose model citing canonical constraints from `data-model.md` §3.5 (`submissions._id`, `submissions.eventId`, `submissions.targetType`, `submissions.facultyId`, `submissions.programId`, `submissions.status`, `submissions.currentVersionNumber`, `submissions.currentVersionId`, `submissions.assignedReviewerId`, `submissions.previousReviewerId`, `submissions.requiresReviewerReassignment`, `submissions.reviewedVersionNumber`, `submissions.reviewedByReviewerId`, `submissions.reviewedAt`, `submissions.finallyApprovedById`, `submissions.finallyApprovedAt`, `submissions.lastUploadedAt`, `submissions.createdAt`, `submissions.updatedAt`) with compound unique index `{ eventId, targetType, facultyId, programId }` and always-populated `facultyId` in `server/src/modules/submissions/submission.model.ts`
- [X] T029 [US2] Implement `EventsService` supporting atomic 4-scope `Submission` slot expansion (`FR-015`, auto-resolving `events.targetFacultyId = program.facultyId` on `SINGLE_PROGRAM`), automatic slot sync on never-published `غير ظاهر` drafts wired into `hierarchy.service.ts` on `Faculty`/`Program` create & `isActive` update (`FR-018`), manual opt-in `syncTargets` (`تحديث الجهات المستهدفة`) on published open multi-target Events (`FR-018`), visibility toggling (`FR-017`), manual closure/reopening (`FR-019`), dynamic overdue computation (`FR-020`), and `AuditService` recording in `server/src/modules/events/events.service.ts` and `server/src/modules/hierarchy/hierarchy.service.ts`
- [X] T030 [US2] Implement Events REST controller & routes (`GET /api/events`, `GET /api/events/:id`, `POST /api/events`, `PATCH /api/events/:id`, `PATCH /api/events/:id/visibility`, `POST /api/events/:id/sync-targets`, `PATCH /api/events/:id/closure` per `contracts/rest-api.md` §4) enforcing `@qms/shared` Zod validation, query-level invisibility of `isVisibleToUnits=false` events (`FR-006`), and strict `actor.facultyId` target/progress scoping (`403 FORBIDDEN_SCOPE` if Event has zero slots for `actor.facultyId`) in `server/src/modules/events/events.controller.ts` and `server/src/modules/events/events.routes.ts`

### Frontend Screens & Tests (`US2`)

- [X] T031 [US2] Build Center Events list, Event creation/edit drawer/modal (supporting all 4 scopes, `PDF`/`DOCX`/`XLSX` format checkboxes, `1–25 MB` limit, priority pills, `ظاهر`/`غير ظاهر` switch, optional `standardRef`), `تحديث الجهات المستهدفة` sync button, and manual `إغلاق الحدث` / `إعادة فتح الحدث` controls in `client/src/features/events/CenterEventsPage.tsx`, `client/src/features/events/EventFormModal.tsx`, and `client/src/features/events/EventDetailPage.tsx`
- [X] T032 [P] [US2] Build `FACULTY_UNIT_DIRECTOR` visible Events overview screen with priority, due-date/overdue (`متأخر`), closed (`مغلق`) badges, responsive mobile cards, and Arabic loading/empty/error states in `client/src/features/events/FacultyEventsPage.tsx`
- [X] T033 [US2] Write Vitest + Supertest integration tests verifying 4-scope `Submission` generation counts, strict invisibility (`404` & empty list) of `isVisibleToUnits=false` events to `FACULTY_UNIT_DIRECTOR` and `REVIEWER`, `غير ظاهر` auto-sync vs `ظاهر` manual `sync-targets`, and manual Event closure locking in `server/src/__tests__/events-visibility-scope.integration.test.ts`

**Checkpoint**: `US1` and `US2` work end-to-end with verified multi-target expansion and visibility isolation.

---

## Phase 4: User Stories 3 & 4 — Versioned File Uploads (`LocalDiskStorageProvider`), Reviewer Routing, 8-Status State Machine, Two-Way Notes & Final Approval (`Domains C & D`, Priority: P1)

**Goal**: Enable `FACULTY_UNIT_DIRECTOR` to upload sequential immutable document versions (`v1`, `v2`...) for both their Faculty and all Programs under their Faculty (`US3`), exchange chronological two-way notes (`US3`), and enable `CENTER_ADMIN` and assigned `REVIEWER`s to route, review, return/reject with mandatory notes, iterate revisions, and grant Center-exclusive Final Approval `معتمد نهائياً` (`US4`).

**Independent Test**: Upload `v1` for a Faculty slot and a Program slot, verify magic-byte validation and SHA-256 storage under `server/storage/`, route to Reviewer 1 (confirm Reviewer 2 gets `403`/`404`), return as `بحاجة لتعديل` (verify mandatory note), upload `v2` (confirm `v1` remains intact on disk and downloadable), re-route with default Reviewer 1 pre-selected, mark `تمت المراجعة`, confirm direct Center bypass to `معتمد نهائياً` without `تمت المراجعة` is rejected, and grant `معتمد نهائياً` as `CENTER_ADMIN`.

### Backend Storage, Models, Services & Endpoints (`US3` & `US4`)

- [X] T034 [P] [US3] Implement `IStorageProvider`, `LocalDiskStorageProvider` writing outside public web roots (`<YYYY>/<eventId>/<submissionId>/v<N>_<uuid>.<ext>`), SHA-256 stream hasher, and `PDF`/`DOCX`/`XLSX` magic-byte & OOXML signature verifier (`<= 25 MB` & per-Event `allowedFormats`/`maxFileSizeMb` per `FR-023`) in `server/src/providers/storage/storage.interface.ts`, `server/src/providers/storage/local-disk.provider.ts`, and `server/src/providers/storage/file-validator.ts`
- [X] T035 [P] [US3] Create immutable `DocumentVersion` Mongoose model citing canonical constraints from `data-model.md` §3.6 (`document_versions._id`, `document_versions.submissionId`, `document_versions.eventId`, `document_versions.facultyId`, `document_versions.versionNumber`, `document_versions.originalFilename`, `document_versions.fileFormat`, `document_versions.mimeType`, `document_versions.byteSize`, `document_versions.sha256Checksum`, `document_versions.storageProvider`, `document_versions.storageKey`, `document_versions.uploadNoteAr`, `document_versions.uploadedById`, `document_versions.createdAt`) with Mongoose pre-hooks blocking all update/replace/delete operations in `server/src/modules/submissions/document-version.model.ts`
- [X] T036 [P] [US3] Create `SubmissionNote` Mongoose model citing canonical constraints from `data-model.md` §3.7 (`submission_notes._id`, `submission_notes.submissionId`, `submission_notes.eventId`, `submission_notes.facultyId`, `submission_notes.noteType`, `submission_notes.eventSummaryAr`, `submission_notes.authorId`, `submission_notes.authorRole`, `submission_notes.authorJobTitleAr`, `submission_notes.contentAr`, `submission_notes.linkedVersionNumber`, `submission_notes.fromStatus`, `submission_notes.toStatus`, `submission_notes.createdAt`) supporting `'REVIEWER_ASSIGNMENT'` and conditional nullable `contentAr` on optional-note milestones in `server/src/modules/notes/submission-note.model.ts`
- [X] T037 [US3] Implement `SubmissionsUploadService` & streaming download handler (`POST /api/submissions/:id/versions`, `GET /api/submissions/:id/versions/:versionNumber/download`, `POST /api/submissions/:id/notes` per `contracts/rest-api.md` §5) enforcing Faculty/Program ownership (`submission.facultyId === actor.facultyId`) and `event.isVisibleToUnits === true`, sequential `v1..vN` creation, transition to `UPLOADED_READY`, resetting `assignedReviewerId = null` on `v2+` while copying active Reviewer into `previousReviewerId` (`FR-028`, `FR-029`), `UPLOAD_NOTE` / `CONVERSATION` timeline persistence, and `AuditService` logging in `server/src/modules/submissions/submissions-upload.service.ts` and `server/src/modules/notes/notes.service.ts`
- [X] T038 [US4] Implement `SubmissionsWorkflowService` (`GET /api/submissions`, `GET /api/submissions/:id`, `PATCH /api/submissions/:id/assign-reviewer`, `PATCH /api/submissions/:id/status` per `contracts/rest-api.md` §5) enforcing DB-level RBAC scoping (`facultyId` for Unit Directors, `assignedReviewerId` for Reviewers, and `{ eventId: { $in: visibleEventIds } }` for non-Center roles), optimistic concurrency (`409 STATE_CONFLICT`), `@qms/shared` 8-status transition validation (`422 INVALID_STATE_TRANSITION`, including Center `-> CANCELLED` across open non-approved statuses), inactive-reviewer flag clearing, `submission_notes` milestone recording (`eventSummaryAr` + optional/mandatory `contentAr`), and `AuditService` logging in `server/src/modules/submissions/submissions-workflow.service.ts`, `server/src/modules/submissions/submissions.controller.ts`, and `server/src/modules/submissions/submissions.routes.ts`

### Frontend Components, Workspaces & Tests (`US3` & `US4`)

- [X] T039 [P] [US3] Build reusable `DESIGN.md` §8.4–§8.6 submission components—`FileUploadDropzone` (idle, gold drag-over, progress bar, Arabic error & attached-file extension badges `PDF`/`DOCX`/`XLSX`), `VersionListCard` (`سجل الإصدارات` highlighting current version in `.bidi-ltr` with `الإصدار الحالي` prior to approval vs `الإصدار الحالي المعتمد` when `FINALLY_APPROVED` + historical preview/download buttons), and RTL `AuditTimeline` (`سجل الملاحظات والمسار الزمني` with right-side rail, `eventSummaryAr` header, optional/mandatory `contentAr` callout & two-way note composer)—in `client/src/components/shared/FileUploadDropzone.tsx`, `client/src/components/shared/VersionListCard.tsx`, and `client/src/components/shared/AuditTimeline.tsx`
- [X] T040 [US3] Build `FACULTY_UNIT_DIRECTOR` Submissions Workspace clearly badging `طلب على مستوى الكلية` vs `طلب على مستوى البرنامج — <اسم البرنامج>`, Program/status/overdue filters, desktop table + `< 768px` stacked mobile cards, and Arabic loading/empty/error states in `client/src/features/submissions/FacultySubmissionsPage.tsx`
- [X] T041 [P] [US4] Build `REVIEWER` Assigned Queue (`قائمة المراجعات المسندة`, filtered by `تحت المراجعة` vs completed reviews) and `CENTER_ADMIN` Submissions Triage & Routing Queue (including `مراجع غير نشط — يتطلب إعادة التوجيه` filter badge and pre-selected active `previousReviewerId` routing modal) in `client/src/features/submissions/ReviewerQueuePage.tsx`, `client/src/features/submissions/CenterSubmissionsPage.tsx`, and `client/src/features/submissions/AssignReviewerModal.tsx`
- [X] T042 [US4] Build the unified role-aware Submission Detail & Review Action screen (`SubmissionDetailPage`) integrating version upload/history, two-way notes timeline, Reviewer decision controls (`تمت المراجعة`, `بحاجة لتعديل`, `مرفوض`, `ملغي` with mandatory Arabic note modal), Center direct triage, `معتمد نهائياً` Final Approval CTA (`#c9a227` gold button with `#0c2236` text per `DESIGN.md` §8.1), and Center controlled recovery actions in `client/src/features/submissions/SubmissionDetailPage.tsx` and `client/src/features/submissions/StatusTransitionModal.tsx`
- [X] T043 [US4] Write Vitest + Supertest integration tests verifying: (1) cross-faculty & unassigned-reviewer `403`/`404` access denial on submissions and version downloads, (2) `v1` binary preservation in `server/storage/` when `v2` is uploaded + `document_versions` immutability, and (3) all valid/invalid 8-status transitions (`422` on missing mandatory notes, Reviewer attempting `FINALLY_APPROVED`, or Center attempting `FINALLY_APPROVED` before `REVIEWED`, and `409` on closed Event) in `server/src/__tests__/submissions-versioning-rbac-statemachine.integration.test.ts`

**Checkpoint**: Core accreditation document lifecycle (`US1`–`US4`) operates end-to-end across all 4 roles.

---

## Phase 5: User Story 6 (Part 1) — Real-Time Socket.io Notifications & Non-Blocking Arabic SMTP Emails (`Domain F — Notifications`, Priority: P2)

**Goal**: Deliver instant real-time in-app notifications (Socket.io JWT rooms + top-bar unread bell + toast alerts + live TanStack Query invalidation `< 5s`) and non-blocking Arabic RTL `Cairo` HTML emails via `NodemailerProvider` across all 8 workflow triggers (`FR-035`), strictly suppressed when an Event is hidden (`غير ظاهر`).

**Independent Test**: Connect two browser sessions (`CENTER_ADMIN` and `FACULTY_UNIT_DIRECTOR`), publish an Event / upload a version / assign a Reviewer / post a note / grant `معتمد نهائياً`, and verify real-time unread bell increments, click-through navigation, `< 5s` live view refresh without manual reload, hidden-event suppression, and resilient non-blocking behavior when SMTP is offline or `SMTP_ENABLED=false`.

- [X] T044 [P] [US6] Create `Notification` Mongoose model citing canonical constraints from `data-model.md` §3.8 (`notifications._id`, `notifications.recipientUserId`, `notifications.type`, `notifications.titleAr`, `notifications.bodyAr`, `notifications.entityType`, `notifications.entityId`, `notifications.eventId`, `notifications.submissionId`, `notifications.actionPath`, `notifications.isRead`, `notifications.readAt`, `notifications.emailStatus`, `notifications.emailError`, `notifications.createdAt`, `notifications.updatedAt`) in `server/src/modules/notifications/notification.model.ts`
- [X] T045 [P] [US6] Implement Socket.io JWT handshake server joining `user:<id>`, `role:<role>`, and `faculty:<facultyId>` rooms and emitting `notification:new`, `submission:updated`, `event:updated` (including `user:<assignedReviewerIds>` when visible or transitioning `true -> false`), `dashboard:invalidate`, and `auth:session_revoked` (suppressing unit/reviewer emissions when `isVisibleToUnits=false` per `contracts/socket-events.md`) in `server/src/providers/socket/socket.provider.ts`
- [X] T046 [P] [US6] Implement `IMailProvider`, `NodemailerProvider` (`SMTP_ENABLED` toggle), and formal Modern Standard Arabic RTL `Cairo` HTML email templates in `server/src/providers/mail/mail.interface.ts`, `server/src/providers/mail/nodemailer.provider.ts`, and `server/src/providers/mail/arabic-email.templates.ts`
- [X] T047 [US6] Implement `NotificationsService` orchestrating all 8 `FR-035` milestone triggers (non-blocking async SMTP with `emailStatus`/`emailError` tracking and excluding hidden-Event items from both list & `unreadCount`), wire both `NotificationsService` and `SocketProvider` invalidation/revocation emitters (`auth:session_revoked`, `event:updated`, `submission:updated`, `dashboard:invalidate`) into `users`, `events`, `submissions`, and `notes` services, and expose `/api/notifications`, `/api/notifications/:id/read`, and `/api/notifications/read-all` (`contracts/rest-api.md` §7) in `server/src/modules/notifications/notifications.service.ts`, `server/src/modules/notifications/notifications.controller.ts`, `server/src/modules/notifications/notifications.routes.ts`, `server/src/modules/users/users.service.ts`, `server/src/modules/events/events.service.ts`, `server/src/modules/submissions/submissions-upload.service.ts`, `server/src/modules/submissions/submissions-workflow.service.ts`, and `server/src/modules/notes/notes.service.ts`
- [X] T048 [US6] Implement `useRealtimeSocket` client hook (auto-reconnecting on token refresh, displaying RTL Arabic toasts, handling `auth:session_revoked`, and invalidating TanStack Query keys including `['notifications']` on `event:updated`), top-bar unread notification popover (`#c9a227` badge with `#0c2236` text per `DESIGN.md` §7.2), and full Notification Center page in `client/src/lib/useRealtimeSocket.ts`, `client/src/features/notifications/NotificationBellPopover.tsx`, and `client/src/features/notifications/NotificationsPage.tsx`

**Checkpoint**: Real-time notifications, live query invalidation (`< 5s`), and non-blocking Arabic email dispatch operate across all workflow transitions.

---

## Phase 6: User Stories 5 & 6 (Part 2) — 3-Tier MongoDB Aggregation Dashboards, ExcelJS RTL Exports, Cairo Arabic PDF Reports & Audit Trail Viewer UI (`Domains E & F`, Priority: P2)

**Goal**: Deliver the three real-time institutional dashboards (`مستوى الجامعة`, `مستوى الكلية`, `مستوى البرنامج`) with side-by-side Faculty/Program comparisons and drill-downs (`US5`), scoped Arabic RTL `.xlsx` and `Cairo`-shaped `.pdf` executive exports (`US6`), and the searchable read-only Audit Trail explorer (`US6`).

**Independent Test**: Verify University -> Faculty -> Program drill-down metrics and `FACULTY_UNIT_DIRECTOR` dashboard isolation (`403` on University or outside Faculty/Program dashboards), export filtered `.xlsx` and `.pdf` reports (`<= 500` rows in `< 10s`) verifying connected Arabic `Cairo` shaping and RTL layout, and filter/export the read-only Audit Trail as `SYSTEM_ADMIN` and `CENTER_ADMIN`.

### Three-Tier Dashboards (`US5`)

- [X] T049 [US5] Implement MongoDB aggregation pipelines and scoped REST endpoints for `GET /api/dashboards/university`, `GET /api/dashboards/faculties/:facultyId`, and `GET /api/dashboards/programs/:programId` (`contracts/rest-api.md` §6, enforcing `actor.facultyId` isolation, `?visibilityMode=published|staged` with `staged` restricted strictly to `CENTER_ADMIN`, `visibleEventIds` filtering on `recentNotes[]`, `FINALLY_APPROVED / total non-cancelled` completion & Program readiness formulas with `0%` fallback on zero slots, and Center-only `assignedReviewer` on `documentMatrix[]`) in `server/src/modules/dashboards/dashboards.service.ts`, `server/src/modules/dashboards/dashboards.controller.ts`, and `server/src/modules/dashboards/dashboards.routes.ts`
- [X] T050 [P] [US5] Build reusable `DESIGN.md` §8.7 dashboard KPI summary cards (`tabular-nums`, navy/gold accents) and RTL Recharts wrappers (`Cairo` font on axes/tooltips, right-aligned Y-axis `orientation="right"`, `DESIGN.md` categorical & semantic palettes, mobile bottom-stacked legends, and Arabic empty-chart fallback `لا توجد بيانات كافية لعرض الرسم البياني`) in `client/src/features/dashboards/components/KpiStatCard.tsx` and `client/src/features/dashboards/components/RtlCharts.tsx`
- [X] T051 [US5] Build Level-1 University Dashboard (`لوحة متابعة مستوى الجامعة` with `CENTER_ADMIN` published/staged-draft toggle, Urgent/Overdue spotlight & `مقارنة أداء الكليات` drill-down), Level-2 Faculty Dashboard (`لوحة متابعة مستوى الكلية` with combined vs split Faculty/Program summary toggle, `مقارنة البرامج الأكاديمية`, pending action queue & recent notes), and Level-3 Program Dashboard (`لوحة متابعة مستوى البرنامج` with readiness score & `مصفوفة وثائق البرنامج` displaying `assignedReviewer` for Center users only) in `client/src/features/dashboards/UniversityDashboardPage.tsx`, `client/src/features/dashboards/FacultyDashboardPage.tsx`, and `client/src/features/dashboards/ProgramDashboardPage.tsx`

### Arabic Reports/Exports & Audit Trail Explorer (`US6`)

- [X] T052 [P] [US6] Implement `ExcelReportBuilder` (`ExcelJS` `rightToLeft: true`, `#122F4A` header row, `Cairo` styling, summary KPIs) and `PdfReportRenderer` (warm singleton `puppeteer-core` + `@sparticuz/chromium` rendering RTL HTML templates `< 10s` for `500` rows with base64 `@font-face` `Cairo` `.woff2` from `@fontsource/cairo`, `.bidi-ltr` codes, and resolving `../client/src/assets/mnu-logo.png` with strict empty-slot fallback per `DESIGN.md` §2.2) in `server/src/modules/reports/excel-report.builder.ts` and `server/src/modules/reports/pdf-report.renderer.ts`
- [X] T053 [US6] Implement scoped Reports & Audit Trail REST endpoints (`GET /api/reports/submissions/excel`, `GET /api/reports/submissions/pdf` supporting `documentCategoryAr` and enforcing `403 FORBIDDEN_SCOPE` + `{ facultyId: actor.facultyId, eventId: { $in: visibleEventIds } }` for `FACULTY_UNIT_DIRECTOR`; `GET /api/audit-logs`, `GET /api/audit-logs/export/:format` supporting `actorJobTitleAr` & `actorSearch` per `contracts/rest-api.md` §7, ensuring zero mutating routes exist on `/api/audit-logs`) in `server/src/modules/reports/reports.controller.ts`, `server/src/modules/reports/reports.routes.ts`, `server/src/modules/audit/audit.controller.ts`, and `server/src/modules/audit/audit.routes.ts`
- [X] T054 [P] [US6] Build the scoped Reports & Export Center UI (level/Faculty/Program/Event/Document Category/status/priority/date filters + `.xlsx` & `.pdf` download actions with Arabic loading/error feedback) in `client/src/features/reports/ReportsPage.tsx`
- [X] T055 [P] [US6] Build the read-only `SYSTEM_ADMIN` & `CENTER_ADMIN` Audit Trail Explorer UI (`سجل التدقيق`, filterable by actor, role/job title, action, entity type, and date range, expandable `beforeState`/`afterState` diff drawer, and `.xlsx`/`.pdf` export buttons) in `client/src/features/audit/AuditLogsPage.tsx`

**Checkpoint**: All 6 User Stories (`US1`–`US6`) across Domains A–F are feature-complete.

---

## Phase 7: Polish, Security Hardening, Cross-Cutting Integration Tests & Mandatory `DESIGN.md` Viewport Verification

**Purpose**: Harden API security, verify cross-domain RBAC/export/dashboard/notification edge cases via automated tests, validate `DESIGN.md` §9 responsive acceptance across `1440×900`, `390×844`, and `360×740`, and pass all Constitution Principle VI build/lint/typecheck/test gates.

- [X] T056 [P] Add endpoint rate limiting (`express-rate-limit` on `/api/auth/*` and upload/export routes), payload size guards, sensitive-field redaction in `AuditService` snapshots, and graceful HTTP/Socket/MongoDB/Chromium shutdown handlers in `server/src/middlewares/rateLimiter.ts`, `server/src/modules/audit/audit.service.ts`, and `server/src/index.ts`
- [X] T057 [P] Write Vitest + Supertest integration tests for 3-level dashboard RBAC isolation, hidden-event notification suppression, non-blocking SMTP failure handling, and scoped `.xlsx`/`.pdf`/audit-log export verification in `server/src/__tests__/dashboards-notifications-reports.integration.test.ts`
- [X] T058 [P] Write frontend Vitest + Testing Library tests verifying RTL `DirectionProvider`, `StatusBadge` 10-token rendering, `BrandLogoSlot` missing-asset empty-slot fallback (`DESIGN.md` §2.2), Showcase Demo Login visibility toggle (`ENABLE_DEMO_LOGIN` `200` vs `404`), and role-guarded navigation items in `client/src/__tests__/design-system-and-auth.test.tsx`
- [X] T059 Execute full `DESIGN.md` §9 screen-by-screen responsive & RTL audit across `1440×900`, `390×844`, and `360×740` viewports (confirming `scrollWidth <= clientWidth` zero horizontal overflow, `44×44px` touch targets, 5-item Mobile Bottom Dock gold pill fit at `360px`, `.bidi-ltr` filename truncation, and zero English UI strings) and resolve any layout regressions in `client/src/`
- [X] T060 Run all mandatory Constitution Principle VI quality gates (`npm run typecheck`, `npm run lint`, `npm run build`, and `npm test` across `@qms/shared`, `server`, and `client`) and verify every scenario in `specs/001-qms-accreditation-platform/quickstart.md`

---

## Dependencies & Execution Order

### Sequential Phase Dependencies

1. **Phase 1 (Setup & Core Foundation)**: Starts immediately — blocks all subsequent phases until `@qms/shared` builds and server/client shells compile.
2. **Phase 2 (`US1` — Auth, RBAC, Audit, Hierarchy & Demo Login)**: Depends on Phase 1 — establishes users, roles, faculties/programs, and `AuditService` required by Phases 3–6.
3. **Phase 3 (`US2` — Document Upload Events & Multi-Target Expansion)**: Depends on Phase 2 — creates `Event` and target `Submission` records consumed by Phase 4.
4. **Phase 4 (`US3` & `US4` — Versioned Uploads, Routing, State Machine, Notes & Final Approval)**: Depends on Phase 3 — implements the core attachment, review, and approval workflow.
5. **Phase 5 (`US6` Part 1 — Real-Time Socket.io & SMTP Notifications)**: Depends on Phases 2–4 — wires live Socket.io and email alerts into user, event, submission, and note events.
6. **Phase 6 (`US5` & `US6` Part 2 — 3-Tier Dashboards, Excel/PDF Exports & Audit Explorer)**: Depends on Phases 3–5 — aggregates live workflow data and renders Arabic executive exports & audit views (`US5` dashboards and `US6` exports/audit UI can run in parallel within Phase 6).
7. **Phase 7 (Polish, Security Hardening & `DESIGN.md` Verification)**: Depends on Phases 1–6 completion.

### User Story Dependency Graph

```text
Phase 1 (Setup & @qms/shared)
   └──► US1 (Domain A: Auth, Users, Hierarchy, Audit, Demo Login) [P1 - MVP]
           └──► US2 (Domain B: Events, 4-Scope Slots, Visibility, Closure) [P1]
                   └──► US3 (Domain C: Uploads, v1..vN Versioning, Two-Way Notes) [P1]
                           └──► US4 (Domain D: Routing, 8-Status Machine, Final Approval) [P1]
                                   ├──► US5 (Domain E: 3-Level Live Dashboards) [P2]
                                   └──► US6 (Domain F: Socket/SMTP Alerts, Excel/PDF, Audit UI) [P2]
```

---

## Parallel Execution Examples

### Phase 1 (`@qms/shared` + Server/Client Scaffolds)
```text
# After T001 & T004:
Task T005: Arabic labels & DESIGN.md status badge maps in shared/src/constants/arabic-labels.ts
Task T006: RBAC & 8-status transition validator in shared/src/permissions/submission-state-machine.ts

# After T007 (@qms/shared barrel ready):
Task T009: Express bootstrap & Arabic error handler in server/src/app.ts
Task T010: Cairo font & DESIGN.md CSS tokens in client/src/styles/globals.css
Task T011: BrandLogoSlot, StatusBadge & BidiText primitives in client/src/components/shared/
```

### Phase 2 (`US1` Models & Admin Views)
```text
# Models in parallel:
Task T014: Faculty model in server/src/modules/hierarchy/faculty.model.ts
Task T015: Program model in server/src/modules/hierarchy/program.model.ts
Task T016: User model in server/src/modules/users/user.model.ts

# Admin UI screens in parallel:
Task T024: Faculties & Programs UI in client/src/features/hierarchy/
Task T025: Users management UI in client/src/features/users/UsersPage.tsx
```

### Phase 4 (`US3` & `US4` Storage, Models & UI Components)
```text
Task T034: LocalDiskStorageProvider & magic-byte validator in server/src/providers/storage/
Task T035: Immutable DocumentVersion model in server/src/modules/submissions/document-version.model.ts
Task T036: SubmissionNote model in server/src/modules/notes/submission-note.model.ts
Task T039: FileUploadDropzone, VersionListCard & AuditTimeline in client/src/components/shared/
```

### Phase 6 (`US5` Dashboards & `US6` Exports/Audit Explorer)
```text
Task T050: KPI cards & RTL Recharts wrappers in client/src/features/dashboards/components/
Task T052: ExcelJS & Puppeteer Cairo PDF builders in server/src/modules/reports/
Task T054: Reports & Export UI in client/src/features/reports/ReportsPage.tsx
Task T055: Read-only Audit Trail UI in client/src/features/audit/AuditLogsPage.tsx
```

---

## Implementation Strategy

### MVP First (`Phase 1` + `Phase 2 / US1`)
1. Complete **Phase 1** (`@qms/shared`, server `/api/health`, RTL `Cairo` shell).
2. Complete **Phase 2 (`US1`)** (JWT + cookie auth, `ENABLE_DEMO_LOGIN` showcase buttons, Faculty/Program/User admin, immutable `AuditLog` + seed script).
3. Validate `US1` independently (`npm test --workspace=server`) before starting Event & Submission workflows.

### Incremental End-to-End Delivery (`Phases 3–7`)
1. **Phases 3 & 4 (`US2`–`US4`)**: Deliver the complete P1 operational core (Event publishing -> Unit `v1..vN` uploads -> Reviewer routing & decisions -> Center `معتمد نهائياً` approval).
2. **Phases 5 & 6 (`US5`–`US6`)**: Layer real-time Socket.io/SMTP notifications, 3-tier executive dashboards, Cairo `.pdf`/`.xlsx` exports, and Audit Trail explorer.
3. **Phase 7**: Execute security hardening, full integration suite, and `1440×900` / `390×844` / `360×740` `DESIGN.md` viewport sign-off.
