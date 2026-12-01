# Phase 1 Data Model: Quality & Academic Accreditation Communication Management Platform

**Feature**: `001-qms-accreditation-platform`
**Date**: 2026-11-28
**Shared Contracts Package**: `@qms/shared` (`shared/src/`)
**Database Engine**: MongoDB 7+ with Mongoose 8+ (`strict: 'throw'`)

---

## 1. Canonical Domain Enums & Constants (`@qms/shared`)

All enum keys, Arabic display maps, and Zod schemas live in `shared/src/` and are imported by `server/` and `client/` via `@qms/shared`.

| Enum Name (`shared/src/enums/`) | Allowed Values | Arabic UI Mapping (`shared/src/constants/`) |
| :--- | :--- | :--- |
| `UserRole` | `'SYSTEM_ADMIN' \| 'CENTER_ADMIN' \| 'FACULTY_UNIT_DIRECTOR' \| 'REVIEWER'` | `مسؤول النظام` \| `إدارة المركز` \| `مدير وحدة الجودة بالكلية` \| `المراجع` |
| `UserJobTitleAr` | `'مسؤول النظام' \| 'مدير المركز' \| 'نائب مدير المركز' \| 'مدير وحدة الجودة بالكلية' \| 'المراجع'` | Stored verbatim on `User` and snapshotted into `submission_notes` & `audit_logs` (`FR-005`). |
| `EventPriority` | `'NORMAL' \| 'IMPORTANT' \| 'URGENT'` | `عادي` \| `مهم` \| `عاجل` |
| `EventScope` | `'UNIVERSITY_ALL_FACULTIES' \| 'SINGLE_FACULTY' \| 'SINGLE_PROGRAM' \| 'ALL_PROGRAMS'` | `مستوى الجامعة (جميع الكليات)` \| `كلية بعينها` \| `برنامج بعينه` \| `جميع البرامج` |
| `SubmissionTargetType` | `'FACULTY' \| 'PROGRAM'` | `مستوى الكلية` \| `مستوى البرنامج` |
| `AllowedFileFormat` | `'PDF' \| 'DOCX' \| 'XLSX'` | `PDF` \| `DOCX` \| `XLSX` |
| `SubmissionStatus` | `'REQUIRED' \| 'UPLOADED_READY' \| 'UNDER_REVIEW' \| 'REVIEWED' \| 'NEEDS_MODIFICATION' \| 'REJECTED' \| 'CANCELLED' \| 'FINALLY_APPROVED'` | Exact 8 statuses mapped to `DESIGN.md` §8.2 visual badge tokens (see Section 4). |
| `PolymorphicEntityType` | `'AUTH' \| 'USER' \| 'FACULTY' \| 'PROGRAM' \| 'EVENT' \| 'SUBMISSION' \| 'DOCUMENT_VERSION' \| 'SUBMISSION_NOTE' \| 'ACCREDITATION_STANDARD' \| 'FIELD_VISIT' \| 'ACCREDITATION_REPORT'` | Supports Phase-1 entities + reserved Phase-2 accreditation modules (`FR-039`). |
| `NotificationType` | `'EVENT_PUBLISHED' \| 'VERSION_UPLOADED' \| 'REVIEWER_ASSIGNED' \| 'STATUS_CHANGED' \| 'NOTE_ADDED' \| 'FINAL_APPROVED' \| 'EVENT_CLOSURE_CHANGED' \| 'REVIEWER_DEACTIVATED_ALERT'` | Maps 1-to-1 to the 8 `FR-035` trigger events. |

---

## 2. Entity Relationship Overview

```mermaid
erDiagram
    FACULTY ||--o{ PROGRAM : "contains"
    FACULTY ||--o{ USER : "affiliates (FACULTY_UNIT_DIRECTOR)"
    EVENT ||--o{ SUBMISSION : "expands into"
    FACULTY ||--o{ SUBMISSION : "owns (facultyId always set)"
    PROGRAM ||--o{ SUBMISSION : "targets (when targetType=PROGRAM)"
    USER ||--o{ SUBMISSION : "reviews (assignedReviewerId)"
    SUBMISSION ||--o{ DOCUMENT_VERSION : "versions (v1..vN)"
    SUBMISSION ||--o{ SUBMISSION_NOTE : "timeline notes"
    USER ||--o{ NOTIFICATION : "receives"
    USER ||--o{ AUDIT_LOG : "performs"
```

---

## 3. Mongoose Collections, Fields, Constraints & Indexes

### 3.1 `faculties` (`server/src/modules/hierarchy/faculty.model.ts`)

Represents a university college/faculty (`الكلية`). Soft-deactivated only when referenced (`FR-013`).

| Field | Type | Required | Constraints & Defaults |
| :--- | :--- | :--- | :--- |
| `_id` | `ObjectId` | Auto | Primary key |
| `nameAr` | `string` | Yes | Trimmed, `minLength: 3`, `maxLength: 150`, unique |
| `code` | `string` | Yes | Uppercase alphanumeric + `-`, `minLength: 2`, `maxLength: 20`, unique (rendered `.bidi-ltr`) |
| `descriptionAr` | `string \| null` | No | `maxLength: 500`, default `null` |
| `isActive` | `boolean` | Yes | Default `true` |
| `createdById` | `ObjectId` (`users`) | Yes | Immutable after insert |
| `createdAt` / `updatedAt` | `Date` | Auto | Mongoose timestamps |

- **Indexes**:
  - `{ code: 1 }` (`unique: true`)
  - `{ nameAr: 1 }` (`unique: true`)
  - `{ isActive: 1, nameAr: 1 }`
- **Lifecycle Hooks**:
  - Pre-delete (`deleteOne`, `findOneAndDelete`): Allowed **only** if zero records reference `_id` across `programs`, `users`, `events` (`targetFacultyId`), and `submissions`; otherwise throws Arabic domain error instructing `SYSTEM_ADMIN` to set `isActive = false` (`FR-013`).

---

### 3.2 `programs` (`server/src/modules/hierarchy/program.model.ts`)

Represents an academic program (`البرنامج الأكاديمي`) belonging to a single parent `Faculty`.

| Field | Type | Required | Constraints & Defaults |
| :--- | :--- | :--- | :--- |
| `_id` | `ObjectId` | Auto | Primary key |
| `facultyId` | `ObjectId` (`faculties`) | Yes | Must reference an existing `Faculty` |
| `nameAr` | `string` | Yes | Trimmed, `minLength: 3`, `maxLength: 160` |
| `code` | `string` | Yes | Uppercase alphanumeric + `-`, `minLength: 2`, `maxLength: 30`, unique |
| `degreeTypeAr` | `string` | No | Default `'بكالوريوس'`, `maxLength: 60` (e.g., `بكالوريوس`, `دراسات عليا`) |
| `isActive` | `boolean` | Yes | Default `true` |
| `createdById` | `ObjectId` (`users`) | Yes | Immutable after insert |
| `createdAt` / `updatedAt` | `Date` | Auto | Mongoose timestamps |

- **Indexes**:
  - `{ code: 1 }` (`unique: true`)
  - `{ facultyId: 1, nameAr: 1 }` (`unique: true` — unique program name within a Faculty)
  - `{ facultyId: 1, isActive: 1 }`
- **Lifecycle Hooks**:
  - Pre-delete (`deleteOne`, `findOneAndDelete`): Blocked if any `events` (`targetProgramId`) or `submissions` (`programId`) reference `_id` (`FR-013`).

---

### 3.3 `users` (`server/src/modules/users/user.model.ts`)

Institutional staff account provisioned exclusively by `SYSTEM_ADMIN` (`FR-007`–`FR-010`).

| Field | Type | Required | Constraints & Defaults |
| :--- | :--- | :--- | :--- |
| `_id` | `ObjectId` | Auto | Primary key |
| `fullNameAr` | `string` | Yes | Trimmed, `minLength: 3`, `maxLength: 120` |
| `email` | `string` | Yes | Lowercased, trimmed, valid email format, unique |
| `passwordHash` | `string` | Yes | `bcrypt` (`cost >= 12`), `select: false` (plaintext DTO validated in `@qms/shared` as `>= 8` chars with `>= 1` letter and `>= 1` digit) |
| `role` | `UserRole` | Yes | Enum (`SYSTEM_ADMIN`, `CENTER_ADMIN`, `FACULTY_UNIT_DIRECTOR`, `REVIEWER`) |
| `jobTitleAr` | `UserJobTitleAr` | Yes | Must match role: `CENTER_ADMIN` allows `'مدير المركز'` or `'نائب مدير المركز'`; others match canonical role title (`FR-005`) |
| `facultyId` | `ObjectId \| null` (`faculties`) | Conditional | **Required** (non-null **active** Faculty `isActive === true`) iff `role === 'FACULTY_UNIT_DIRECTOR'`; **MUST be `null`** for all other roles (`FR-009`) |
| `isActive` | `boolean` | Yes | Default `true` |
| `tokenVersion` | `number` | Yes | Integer, default `0` (incremented on deactivation, role/faculty mutation, password change, or password reset to revoke active JWTs immediately) |
| `refreshTokenHash` | `string \| null` | No | SHA-256 of active refresh token, `select: false`, default `null` |
| `lastLoginAt` | `Date \| null` | No | Default `null` |
| `createdAt` / `updatedAt` | `Date` | Auto | Mongoose timestamps |

- **Indexes**:
  - `{ email: 1 }` (`unique: true`)
  - `{ role: 1, isActive: 1 }`
  - `{ facultyId: 1, role: 1, isActive: 1 }`
- **Validation & Lifecycle Rules**:
  - Custom schema validator enforces `(role === 'FACULTY_UNIT_DIRECTOR') === (facultyId !== null)`, and `UsersService` verifies `Faculty.exists({ _id: facultyId, isActive: true })` whenever assigning/updating `facultyId`.
  - Pre-delete (`deleteOne`, `deleteMany`, `findOneAndDelete`): Blocked whenever `_id` is referenced across `submissions`, `document_versions`, `submission_notes`, `events`, `faculties`, `programs`, or `audit_logs` (`FR-013`).
  - Service-layer deactivation or role/scope-change hook (`isActive: true -> false`, or mutation of `role`/`facultyId`): increments `tokenVersion`, clears `refreshTokenHash`, emits `auth:session_revoked` & disconnects `user:<id>` sockets, and—if `role` was `'REVIEWER'` (deactivated or changed away from `'REVIEWER'`)—sets `requiresReviewerReassignment = true` on all `submissions` where `assignedReviewerId = user._id` and `status = 'UNDER_REVIEW'` and dispatches `REVIEWER_DEACTIVATED_ALERT` notifications to active `CENTER_ADMIN` users (`FR-010`, Clarification 3).

---

### 3.4 `events` (`server/src/modules/events/event.model.ts`)

Official Document Upload Event (`حدث رفع وثيقة`) managed by `CENTER_ADMIN` (`FR-014`–`FR-020`).

| Field | Type | Required | Constraints & Defaults |
| :--- | :--- | :--- | :--- |
| `_id` | `ObjectId` | Auto | Primary key |
| `titleAr` | `string` | Yes | Trimmed, `minLength: 5`, `maxLength: 200` |
| `documentCategoryAr` | `string` | Yes | Trimmed, `minLength: 2`, `maxLength: 100` (preset or custom Arabic category) |
| `descriptionAr` | `string` | Yes | Trimmed, `minLength: 5`, `maxLength: 4000` |
| `dueDate` | `Date` | Yes | Event due timestamp (overdue computed dynamically when `now > dueDate` and status not in `['FINALLY_APPROVED', 'CANCELLED']`) |
| `priority` | `EventPriority` | Yes | Default `'NORMAL'` (`عادي` / `مهم` / `عاجل`) |
| `scope` | `EventScope` | Yes | Immutable once `hasBeenPublished === true` |
| `targetFacultyId` | `ObjectId \| null` (`faculties`) | Conditional | Required in DTO when `scope === 'SINGLE_FACULTY'`; auto-resolved & persisted by `EventsService` from `program.facultyId` when `scope === 'SINGLE_PROGRAM'`; **MUST be `null`** for `UNIVERSITY_ALL_FACULTIES` and `ALL_PROGRAMS` |
| `targetProgramId` | `ObjectId \| null` (`programs`) | Conditional | Non-null iff `scope === 'SINGLE_PROGRAM'`; `null` for all other scopes |
| `allowedFormats` | `AllowedFileFormat[]` | Yes | Non-empty subset of `['PDF', 'DOCX', 'XLSX']`, default `['PDF', 'DOCX', 'XLSX']` (Clarification 4) |
| `maxFileSizeMb` | `number` | Yes | Integer `1 <= maxFileSizeMb <= 25`, default `25` (Clarification 4) |
| `isVisibleToUnits` | `boolean` | Yes | Default `false` (`ظاهر = true`, `غير ظاهر = false`) |
| `hasBeenPublished` | `boolean` | Yes | Default `false`; flips permanently to `true` the first time `isVisibleToUnits` becomes `true` (controls auto-sync vs manual `تحديث الجهات المستهدفة` per Clarification 1) |
| `firstPublishedAt` | `Date \| null` | No | Default `null` |
| `isClosed` | `boolean` | Yes | Default `false` (`مغلق = true`, `مفتوح = false` — manual lock per `FR-019`) |
| `closedAt` / `closedById` | `Date \| null` / `ObjectId \| null` | No | Set on manual closure; cleared on reopen |
| `standardRef` | `Object \| null` | No | Phase-2 hook (`{ standardId?: ObjectId, standardCode?: string, criterionCode?: string, domainNameAr?: string }`), default `null` (`FR-039`) |
| `createdById` | `ObjectId` (`users`) | Yes | Immutable after insert |
| `createdAt` / `updatedAt` | `Date` | Auto | Mongoose timestamps (`optimisticConcurrency: true`) |

- **Indexes**:
  - `{ isVisibleToUnits: 1, isClosed: 1, priority: 1, dueDate: 1 }`
  - `{ scope: 1, hasBeenPublished: 1, isClosed: 1 }`
  - `{ 'standardRef.standardCode': 1 }` (`sparse: true` — Phase-2 lookup)

---

### 3.5 `submissions` (`server/src/modules/submissions/submission.model.ts`)

Independent target fulfillment slot generated per targeted Faculty or Program (`FR-015`–`FR-030`).
**Critical Denormalization**: `facultyId` is **ALWAYS** populated—even when `targetType === 'PROGRAM'`—enabling single-field RBAC scoping (`{ facultyId: actor.facultyId }`) and fast `O(1)` index scans for Level-1 and Level-2 dashboards.

| Field | Type | Required | Constraints & Defaults |
| :--- | :--- | :--- | :--- |
| `_id` | `ObjectId` | Auto | Primary key |
| `eventId` | `ObjectId` (`events`) | Yes | Parent Document Upload Event |
| `targetType` | `SubmissionTargetType` | Yes | `'FACULTY'` or `'PROGRAM'` |
| `facultyId` | `ObjectId` (`faculties`) | Yes | Owning Faculty (for `PROGRAM` slots, equals `program.facultyId`) |
| `programId` | `ObjectId \| null` (`programs`) | Conditional | Non-null iff `targetType === 'PROGRAM'`; `null` when `targetType === 'FACULTY'` |
| `status` | `SubmissionStatus` | Yes | Default `'REQUIRED'` |
| `currentVersionNumber` | `number` | Yes | Integer `>= 0`, default `0` (`0` when no upload exists yet) |
| `currentVersionId` | `ObjectId \| null` (`document_versions`) | No | Default `null` |
| `assignedReviewerId` | `ObjectId \| null` (`users`) | No | Active Reviewer when routed (`UNDER_REVIEW`), retained through `REVIEWED`, `NEEDS_MODIFICATION`, `REJECTED`, `CANCELLED`, and `FINALLY_APPROVED`; **retained when `v2+` is uploaded after `NEEDS_MODIFICATION`/`REJECTED` (reviewer continuity — status returns to `UNDER_REVIEW` with the same Reviewer, `FR-028` as amended 2026-12-02)**; reset to `null` on such an upload only when that Reviewer is no longer active, with `requiresReviewerReassignment = true` so the Center re-routes it visibly |
| `previousReviewerId` | `ObjectId \| null` (`users`) | No | Copied from `assignedReviewerId` on routing and `v2+` re-upload; records the Reviewer who handled the previous version (`FR-028`) |
| `requiresReviewerReassignment` | `boolean` | Yes | Default `false`; set `true` if assigned Reviewer is deactivated while `status === 'UNDER_REVIEW'`, cleared on reassignment (`FR-010`) |
| `reviewedVersionNumber` | `number \| null` | No | Records which `currentVersionNumber` passed technical review (`status = 'REVIEWED'`) |
| `reviewedByReviewerId` | `ObjectId \| null` (`users`) | No | Must be non-null and `reviewedVersionNumber === currentVersionNumber` before `FINALLY_APPROVED` is allowed (`FR-026`, Clarification 2) |
| `reviewedAt` | `Date \| null` | No | Timestamp of `REVIEWED` decision |
| `finallyApprovedById` | `ObjectId \| null` (`users`) | No | `CENTER_ADMIN` who granted `FINALLY_APPROVED` |
| `finallyApprovedAt` | `Date \| null` | No | Timestamp of `FINALLY_APPROVED` |
| `lastUploadedAt` | `Date \| null` | No | Timestamp of latest version upload |
| `createdAt` / `updatedAt` | `Date` | Auto | Mongoose timestamps (`optimisticConcurrency: true`) |

- **Indexes**:
  - `{ eventId: 1, targetType: 1, facultyId: 1, programId: 1 }` (`unique: true` — guarantees zero duplicate slots on expansion or manual sync)
  - `{ facultyId: 1, status: 1, updatedAt: -1 }` (Faculty Unit Director workspace & Level-2 Dashboard)
  - `{ programId: 1, status: 1 }` (`sparse: true` — Level-3 Program Dashboard)
  - `{ assignedReviewerId: 1, status: 1, updatedAt: -1 }` (Reviewer queue)
  - `{ status: 1, requiresReviewerReassignment: 1 }` (Center routing & inactive-reviewer alert queue)

---

### 3.6 `document_versions` (`server/src/modules/submissions/document-version.model.ts`)

Immutable numbered attachment version (`v1`, `v2`, ...) (`FR-023`, `FR-024`, `Principle IV`).

| Field | Type | Required | Constraints & Defaults |
| :--- | :--- | :--- | :--- |
| `_id` | `ObjectId` | Auto | Primary key |
| `submissionId` | `ObjectId` (`submissions`) | Yes | Parent Submission |
| `eventId` | `ObjectId` (`events`) | Yes | Denormalized parent Event |
| `facultyId` | `ObjectId` (`faculties`) | Yes | Denormalized owning Faculty for RBAC verification |
| `versionNumber` | `number` | Yes | Sequential integer `>= 1` (`v1`, `v2`, ...) |
| `originalFilename` | `string` | Yes | Trimmed original filename (`maxLength: 255`, rendered `.bidi-ltr`) |
| `fileFormat` | `AllowedFileFormat` | Yes | `'PDF' \| 'DOCX' \| 'XLSX'` |
| `mimeType` | `string` | Yes | Verified canonical MIME type from magic bytes |
| `byteSize` | `number` | Yes | Integer `1 <= byteSize <= 26214400` (`25 MB`) |
| `sha256Checksum` | `string` | Yes | Lowercase 64-char hex SHA-256 digest |
| `storageProvider` | `'LOCAL' \| 'S3'` | Yes | Default `'LOCAL'` |
| `storageKey` | `string` | Yes | Relative key under storage root (`<YYYY>/<eventId>/<submissionId>/v<N>_<uuid>.<ext>`), `select: false` in public DTOs |
| `uploadNoteAr` | `string \| null` | No | Optional upload note (`minLength: 2` when non-null, `maxLength: 2000`), default `null` |
| `uploadedById` | `ObjectId` (`users`) | Yes | Uploading `FACULTY_UNIT_DIRECTOR` |
| `createdAt` | `Date` | Auto | Upload timestamp (`updatedAt: false`) |

- **Indexes**:
  - `{ submissionId: 1, versionNumber: -1 }` (`unique: true`)
- **Immutability Pre-Hooks**:
  - Mongoose pre-hooks on `updateOne`, `updateMany`, `findOneAndUpdate`, `replaceOne`, `deleteOne`, `deleteMany`, and `findOneAndDelete` unconditionally throw `ImmutableRecordError` (`لا يمكن تعديل أو حذف إصدارات الوثائق المؤرشفة`).

---

### 3.7 `submission_notes` (`server/src/modules/notes/submission-note.model.ts`)

Chronological two-way communication and status-transition rationale entries (`FR-025`).

| Field | Type | Required | Constraints & Defaults |
| :--- | :--- | :--- | :--- |
| `_id` | `ObjectId` | Auto | Primary key |
| `submissionId` | `ObjectId` (`submissions`) | Yes | Parent Submission |
| `eventId` | `ObjectId` (`events`) | Yes | Denormalized Event |
| `facultyId` | `ObjectId` (`faculties`) | Yes | Denormalized owning Faculty |
| `noteType` | `'UPLOAD_NOTE' \| 'REVIEWER_ASSIGNMENT' \| 'REVIEW_DECISION' \| 'CENTER_DECISION' \| 'CONVERSATION' \| 'ADMIN_RECOVERY'` | Yes | Categorizes timeline visual icon (`DESIGN.md` §8.4) |
| `eventSummaryAr` | `string` | Yes | Auto-generated formal Arabic milestone headline (`minLength: 3`, `maxLength: 300`, e.g., `'رفع الإصدار v1'`, `'اعتماد الوثيقة نهائياً'`) |
| `authorId` | `ObjectId` (`users`) | Yes | Authoring user |
| `authorRole` | `UserRole` | Yes | Snapshot at creation |
| `authorJobTitleAr` | `UserJobTitleAr` | Yes | Snapshot at creation (`مدير المركز` vs `نائب مدير المركز` preserved) |
| `contentAr` | `string \| null` | Conditional | Optional (`null`) on optional-note milestones (`UPLOAD_NOTE`, `REVIEWER_ASSIGNMENT`, `REVIEWED`, `FINALLY_APPROVED`); **required non-null** (`minLength: 2`, `maxLength: 4000`) on `CONVERSATION` notes and all mandatory-note transitions (`FR-025`, `FR-026`) |
| `linkedVersionNumber` | `number \| null` | No | Version (`v1`, `v2`...) evaluated or uploaded alongside this note |
| `fromStatus` | `SubmissionStatus \| null` | No | Populated when note accompanies a state transition |
| `toStatus` | `SubmissionStatus \| null` | No | Populated when note accompanies a state transition |
| `createdAt` | `Date` | Auto | Immutable creation timestamp (`updatedAt: false`) |

- **Indexes**:
  - `{ submissionId: 1, createdAt: 1 }`
  - `{ facultyId: 1, eventId: 1, createdAt: -1 }` (for recent review notes feed on Level-2 Faculty Dashboard `FR-033`, strictly filtered by `{ eventId: { $in: visibleEventIds } }` for non-Center roles per `FR-006`)

---

### 3.8 `notifications` (`server/src/modules/notifications/notification.model.ts`)

Recipient-scoped in-app and email tracking records (`FR-035`, `FR-039`).

| Field | Type | Required | Constraints & Defaults |
| :--- | :--- | :--- | :--- |
| `_id` | `ObjectId` | Auto | Primary key |
| `recipientUserId` | `ObjectId` (`users`) | Yes | Target recipient |
| `type` | `NotificationType` | Yes | One of 8 milestone types |
| `titleAr` | `string` | Yes | Concise Arabic title (`maxLength: 160`) |
| `bodyAr` | `string` | Yes | Formal Arabic message (`maxLength: 600`) |
| `entityType` | `PolymorphicEntityType` | Yes | `'EVENT'` or `'SUBMISSION'` in Phase 1 (extensible to Phase 2) |
| `entityId` | `ObjectId` | Yes | Polymorphic target ID |
| `eventId` | `ObjectId \| null` (`events`) | No | Used to filter out both list items and `unreadCount` if parent Event is `isVisibleToUnits = false` (`FR-006`) |
| `submissionId` | `ObjectId \| null` (`submissions`) | No | Optional direct submission link |
| `actionPath` | `string` | Yes | Internal SPA route (e.g., `/submissions/<id>` or `/events/<id>`) |
| `isRead` | `boolean` | Yes | Default `false` |
| `readAt` | `Date \| null` | No | Default `null` |
| `emailStatus` | `'PENDING' \| 'SENT' \| 'SKIPPED' \| 'FAILED'` | Yes | Tracks async SMTP delivery without blocking workflow |
| `emailError` | `string \| null` | No | Sanitized SMTP error diagnostic if `FAILED` |
| `createdAt` / `updatedAt` | `Date` | Auto | Mongoose timestamps |

- **Indexes**:
  - `{ recipientUserId: 1, isRead: 1, createdAt: -1 }`
  - `{ eventId: 1 }`

---

### 3.9 `audit_logs` (`server/src/modules/audit/audit-log.model.ts`)

Strictly append-only, tamper-evident institutional Audit Trail (`FR-037`–`FR-039`, `Principle IV`).

| Field | Type | Required | Constraints & Defaults |
| :--- | :--- | :--- | :--- |
| `_id` | `ObjectId` | Auto | Primary key |
| `actorId` | `ObjectId \| null` (`users`) | No | `null` only on failed unauthenticated login attempts |
| `actorEmail` | `string \| null` | No | Attempted or authenticated email |
| `actorNameAr` | `string` | Yes | Snapshot of `fullNameAr` (or `'محاولة دخول غير موثقة'`) |
| `actorRole` | `UserRole \| 'ANONYMOUS'` | Yes | Snapshot of role |
| `actorJobTitleAr` | `string` | Yes | Snapshot of exact Arabic title (`مدير المركز` vs `نائب مدير المركز`) |
| `action` | `string` | Yes | Canonical dot-key (e.g., `AUTH_LOGIN_SUCCESS`, `AUTH_LOGIN_FAILED`, `EVENT_CREATED`, `EVENT_VISIBILITY_CHANGED`, `EVENT_CLOSED`, `SUBMISSION_VERSION_UPLOADED`, `SUBMISSION_REVIEWER_ASSIGNED`, `SUBMISSION_STATUS_CHANGED`, `SUBMISSION_FINALLY_APPROVED`, `USER_DEACTIVATED`) |
| `summaryAr` | `string` | Yes | Human-readable formal Arabic description |
| `entityType` | `PolymorphicEntityType` | Yes | Polymorphic target entity type (`FR-039`) |
| `entityId` | `string` | Yes | Target ID stringified |
| `facultyId` | `ObjectId \| null` (`faculties`) | No | Optional denormalized Faculty reference for audit filtering |
| `beforeState` | `Record<string, unknown> \| null` | No | Sanitized prior state (passwords/tokens stripped) |
| `afterState` | `Record<string, unknown> \| null` | No | Sanitized resulting state |
| `ipAddress` | `string` | Yes | Resolved client IP (`req.ip` behind `trust proxy`) |
| `userAgent` | `string` | Yes | Trimmed `User-Agent` header (`maxLength: 500`) |
| `createdAt` | `Date` | Auto | Immutable UTC timestamp (`updatedAt: false`) |

- **Indexes**:
  - `{ createdAt: -1 }`
  - `{ entityType: 1, entityId: 1, createdAt: -1 }`
  - `{ actorId: 1, createdAt: -1 }`
  - `{ action: 1, createdAt: -1 }`
  - `{ actorRole: 1, createdAt: -1 }`
  - `{ actorJobTitleAr: 1, createdAt: -1 }`
- **Immutability Pre-Hooks (Mandatory per Constitution Principle IV)**:
  - Mongoose schema pre-hooks on `updateOne`, `updateMany`, `findOneAndUpdate`, `replaceOne`, `deleteOne`, `deleteMany`, and `findOneAndDelete` unconditionally throw `ImmutableAuditLogError` (`سجل التدقيق غير قابل للتعديل أو الحذف نهائياً`).

---

## 4. State Machine & `DESIGN.md` §8.2 Visual Badge Mapping (`@qms/shared`)

Defined in `shared/src/permissions/submission-state-machine.ts` as a pure, unit-tested transition validator invoked by both `server/` services and `client/` action visibility helpers (`StatusBadge` uses `DESIGN.md` §8.2 visual color/border/dot tokens while rendering the exact 8 `spec.md` Arabic text labels below):

| `SubmissionStatus` Enum | Exact Arabic Label (`spec.md`) | `DESIGN.md` §8.2 Visual Token | Allowed Outgoing Transitions (`Actor` & `Note Rule`) |
| :--- | :--- | :--- | :--- |
| `REQUIRED` | `مطلوب` | `draft` *(or `review_due` when overdue)* | `-> UPLOADED_READY` (`FACULTY_UNIT_DIRECTOR` via `v1` upload, optional note)<br>`-> CANCELLED` (`CENTER_ADMIN`, **mandatory note**) |
| `UPLOADED_READY` | `تم الرفع / جاهز للمراجعة` | `pending_review` | `-> UPLOADED_READY` (`FACULTY_UNIT_DIRECTOR` via `v2+` replacement upload, optional note)<br>`-> UNDER_REVIEW` (`CENTER_ADMIN` assigns active `REVIEWER`, optional note)<br>`-> NEEDS_MODIFICATION` (`CENTER_ADMIN` direct triage, **mandatory note**)<br>`-> REJECTED` (`CENTER_ADMIN` direct triage, **mandatory note**)<br>`-> CANCELLED` (`CENTER_ADMIN`, **mandatory note**) |
| `UNDER_REVIEW` | `تحت المراجعة` | `in_audit` | `-> UNDER_REVIEW` (`CENTER_ADMIN` reassigns active `REVIEWER`, optional note)<br>`-> REVIEWED` (Assigned `REVIEWER` **only**, optional note; stamps `reviewedVersionNumber = currentVersionNumber`)<br>`-> NEEDS_MODIFICATION` (Assigned `REVIEWER` or `CENTER_ADMIN`, **mandatory note**)<br>`-> REJECTED` (Assigned `REVIEWER` or `CENTER_ADMIN`, **mandatory note**)<br>`-> CANCELLED` (Assigned `REVIEWER` or `CENTER_ADMIN`, **mandatory note**) |
| `REVIEWED` | `تمت المراجعة` | `pending_approval` | `-> FINALLY_APPROVED` (`CENTER_ADMIN` **only**, requires `reviewedByReviewerId != null` & `reviewedVersionNumber === currentVersionNumber`, optional note)<br>`-> NEEDS_MODIFICATION` (`CENTER_ADMIN` **only**, **mandatory note**)<br>`-> CANCELLED` (`CENTER_ADMIN` **only**, **mandatory note**) |
| `NEEDS_MODIFICATION` | `بحاجة لتعديل` | `changes_requested` | `-> UNDER_REVIEW` (`FACULTY_UNIT_DIRECTOR` via `v2+` upload, optional note; reviewer continuity — same active Reviewer retained in `assignedReviewerId` & `previousReviewerId`, `FR-028` as amended 2026-12-02)<br>`-> UPLOADED_READY` (same upload, only when the previous Reviewer is no longer active; `assignedReviewerId = null`, `requiresReviewerReassignment = true`)<br>`-> CANCELLED` (`CENTER_ADMIN` **only**, **mandatory note**) |
| `REJECTED` | `مرفوض` | `rejected` | `-> UNDER_REVIEW` (`FACULTY_UNIT_DIRECTOR` via `v2+` upload, optional note; reviewer continuity — same active Reviewer retained in `assignedReviewerId` & `previousReviewerId`, `FR-028` as amended 2026-12-02)<br>`-> UPLOADED_READY` (same upload, only when the previous Reviewer is no longer active; `assignedReviewerId = null`, `requiresReviewerReassignment = true`)<br>`-> CANCELLED` (`CENTER_ADMIN` **only**, **mandatory note**) |
| `FINALLY_APPROVED` | `معتمد نهائياً` | `published` | Locked for units & reviewers. On open Event only: `-> NEEDS_MODIFICATION` (`CENTER_ADMIN` controlled recovery, **mandatory note**) |
| `CANCELLED` | `ملغي` | `archived` | Locked for units & reviewers. On open Event only: `-> REQUIRED` *(if `currentVersionNumber === 0`)* or `-> UPLOADED_READY` *(if `currentVersionNumber >= 1`)* (`CENTER_ADMIN` controlled restoration, **mandatory note**) |

**Global Precondition**: Every mutating transition on `Submission` requires `event.isClosed === false` (and for `FACULTY_UNIT_DIRECTOR` / `REVIEWER`, `event.isVisibleToUnits === true`).
