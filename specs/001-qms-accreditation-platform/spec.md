# Feature Specification: Quality & Academic Accreditation Communication Management Platform — Phase 1 Master Specification (منصة إدارة التواصل والجودة والاعتماد الأكاديمي)

**Feature Branch**: `001-qms-accreditation-platform`

**Created**: 2026-11-28

**Status**: Draft

**Input**: User description: "Create ONE single, comprehensive master specification (`spec.md`) covering the entire Phase 1 end-to-end scope of the Quality & Academic Accreditation Communication Management Platform (منصة إدارة التواصل والجودة والاعتماد الأكاديمي) organized clearly by functional domains."

### Product Vision & Organizational Context

The **Quality & Academic Accreditation Communication Management Platform (منصة إدارة التواصل والجودة والاعتماد الأكاديمي)** is an institutional, Arabic-only (right-to-left, `Cairo` typeface) platform for Mansoura National University that digitizes, standardizes, and tracks the official document submission, technical review, iterative feedback, and final accreditation approval lifecycle between the **University Quality & Academic Accreditation Center (مركز الجودة والاعتماد الأكاديمي بالجامعة)** and **Faculty Quality Units (وحدات الجودة بالكليات)**.

It provides live operational visibility across three hierarchical tiers—**University (الجامعة)**, **Faculty (الكلية)**, and **Academic Program (البرنامج الأكاديمي)**—governed by four strictly isolated organizational roles and backed by an unalterable, tamper-evident **Audit Trail (سجل التدقيق)**:

| Role Identifier | Arabic Role Title | Scope & Core Responsibilities |
| :--- | :--- | :--- |
| **System Admin** | **مسؤول النظام** | Provisions user accounts (no public self-registration), assigns roles and faculty affiliations, activates/deactivates accounts, resets passwords, manages the Faculty and Academic Program hierarchy, and inspects/exports the Audit Trail. |
| **Center Director / Deputy Director** | **مدير المركز / نائب مدير المركز** | Creates and manages Document Upload Events, configures scope, visibility, due date, and priority, monitors incoming submissions across all three organizational tiers, routes submissions to Reviewers, grants **Final Approval (`معتمد نهائياً`)**, manually closes/reopens Events, exports executive reports, and inspects the Audit Trail. Both titles share identical Center permissions while displaying and logging each actor's distinct Arabic job title (`مدير المركز` vs `نائب مدير المركز`). |
| **Faculty Quality Unit Director** | **مدير وحدة الجودة بالكلية** | Bound to a single Faculty. Views published (`ظاهر`) Events targeting the University, their Faculty, All Programs (scoped strictly to programs under their Faculty), or a specific Program under their Faculty. Uploads initial and revised document attachments on behalf of **both their Faculty and every Academic Program within their Faculty**, participates in two-way contextual notes, exports scoped reports, and monitors Faculty-level and Program-level dashboards exclusively for their Faculty. |
| **Reviewer** | **المراجع** | Views and acts solely upon Submissions explicitly routed to them by the Center Director or Deputy Director. Inspects current and historical document versions, submits technical review decisions (`تمت المراجعة`, `بحاجة لتعديل`, `مرفوض`, `ملغي`), and authors review notes visible to the Center and the targeted Faculty Unit Director. |

## Clarifications

### Session 2026-11-28

- Q: When a new Faculty or Academic Program is created (or reactivated) while an open "All Faculties" (`مستوى الجامعة`) or "All Programs" (`جميع البرامج`) Event already exists, how should target Submission slots be handled? → A: Auto-sync while hidden (`غير ظاهر`); manual opt-in sync (`تحديث الجهات المستهدفة`) by Center Admin once published (`ظاهر`) and open.
- Q: Can the Center Director or Deputy Director (`مدير المركز / نائب مدير المركز`) directly return, reject, or grant Final Approval (`معتمد نهائياً`) on an uploaded Submission (`تم الرفع / جاهز للمراجعة`) without routing it to a Reviewer (`المراجع`) first? → A: Direct triage allowed (`بحاجة لتعديل`, `مرفوض`, `ملغي` with mandatory Arabic note without a Reviewer), whereas `معتمد نهائياً` strictly requires prior `تمت المراجعة` by an assigned Reviewer.
- Q: When the System Admin (`مسؤول النظام`) deactivates a Reviewer (`المراجع`) who currently holds active `تحت المراجعة` Submissions, how should those in-progress Submissions be handled? → A: Immediately deactivate the Reviewer, keep affected Submissions in `تحت المراجعة` flagged as `مراجع غير نشط — يتطلب إعادة التوجيه`, notify `CENTER_ADMIN` to reassign, and exclude the inactive Reviewer from default `v2+` re-routing pre-selection.
- Q: Which file extensions and maximum file-size limits may the Center Director or Deputy Director allow when configuring a Document Upload Event? → A: Configurable per Event strictly from the core document whitelist (`PDF`, `DOCX`, `XLSX`, at least one selected, defaulting to all three) with a configurable max file size between `1 MB` and `25 MB` (defaulting to `25 MB`).
- Q: Once an individual Submission reaches `معتمد نهائياً` (Final Approval) or `ملغي` (Cancelled) on an open Event, may the Center Director or Deputy Director reopen it if an error or required update is discovered? → A: Yes—locked strictly for Faculty Unit Directors and Reviewers, while `CENTER_ADMIN` (on an open Event, with a mandatory Arabic reason logged to the Audit Trail) may return `معتمد نهائياً` to `بحاجة لتعديل` and restore `ملغي` to `مطلوب` (no versions) or `تم الرفع / جاهز للمراجعة` (`v1+` exists).

---

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Organizational Hierarchy, User Provisioning & Role-Based Authentication (Domain A) (Priority: P1)

As a **System Admin (`مسؤول النظام`)**, I need to establish and maintain the university's active Faculties (`الكليات`) and their child Academic Programs (`البرامج الأكاديمية`), and provision institutional accounts assigned to the four exact roles (linking each Faculty Quality Unit Director to their specific Faculty and preserving distinct job titles for Center Director vs Deputy Director), so that authorized personnel can securely sign in, manage their own passwords, and access only the workspaces and data permitted by their role and organizational affiliation.

**Why this priority**: Every downstream workflow—event targeting, scoped submission generation, reviewer assignment, dashboard isolation, and audit attribution—depends on authenticated users, role boundaries, and the Faculty/Program hierarchy.

**Independent Test**: Can be fully tested by logging in as System Admin, creating two Faculties with two Academic Programs each, provisioning one account for each of the four roles, verifying each user can log in and change their password, verifying deactivated accounts cannot log in or retain active sessions, and confirming historical-safe soft deactivation of Faculties and Programs.

**Acceptance Scenarios**:

1. **Given** an unauthenticated visitor opens the platform, **When** they view the sign-in screen, **Then** the entire interface renders in formal Modern Standard Arabic (`RTL`, `Cairo` typography) following `DESIGN.md` with no public self-registration option, and invalid credentials return a clear Arabic error message while recording a failed authentication entry in the Audit Trail.
2. **Given** a logged-in System Admin manages the organizational structure, **When** they create Faculties (e.g., `كلية الهندسة`, `كلية الحاسبات والذكاء الاصطناعي`) and attach Academic Programs under each Faculty, **Then** each Faculty and Program becomes selectable for active operations and displays its active status and parent relationship.
3. **Given** a Faculty or Academic Program already has historical Submissions linked to it, **When** the System Admin attempts to remove it, **Then** the system blocks permanent deletion, guides the System Admin to deactivate (`تعطيل`) it instead, preserves all historical submissions and reports intact, and excludes the deactivated entity from future Event target generation.
4. **Given** the System Admin provisions a `مدير وحدة الجودة بالكلية` account, **When** they save the user record without selecting an assigned Faculty, **Then** validation rejects the submission in Arabic requiring exactly one Faculty affiliation; once assigned, that director's workspace is strictly confined to that Faculty and its Academic Programs.
5. **Given** an active user is signed in, **When** the System Admin deactivates their account or resets their password, **Then** the user's active session is invalidated, future sign-in with old credentials fails with an Arabic notice, and the administrative action is logged in the Audit Trail.

---

### User Story 2 - Document Upload Event Creation, Multi-Target Scope Expansion & Visibility Control (Domain B) (Priority: P1)

As a **Center Director or Deputy Director (`مدير المركز / نائب مدير المركز`)**, I need to create Document Upload Events (`أحداث رفع الوثائق`) specifying document category, instructions, due date, allowed file formats/size, priority (`عادي`, `مهم`, `عاجل`), visibility (`ظاهر` vs `غير ظاهر`), and organizational scope (`مستوى الجامعة`, `كلية بعينها`, `برنامج بعينه`, `جميع البرامج`), as well as manually close or reopen Events, so that independent submission slots are automatically generated for every targeted Faculty or Program and revealed to Faculty Quality Units only when ready.

**Why this priority**: Document Upload Events initiate the core institutional communication workflow and establish the individual target Submission records tracked across all faculties and programs.

**Independent Test**: Can be independently verified by signing in as Center Director, creating Events across all four scope types in both `غير ظاهر` (hidden) and `ظاهر` (visible) modes, confirming exact Submission slot generation per active Faculty/Program, verifying hidden Events are completely unseen by Faculty Unit Directors, toggling visibility to `ظاهر`, and testing manual Event closure (`إغلاق الحدث`) and reopening (`إعادة فتح الحدث`).

**Acceptance Scenarios**:

1. **Given** 6 active Faculties and 18 active Academic Programs exist in the university, **When** the Center Director creates an Event with scope `مستوى الجامعة (جميع الكليات)`, **Then** the system generates exactly 6 independent Submission slots (one per active Faculty), each initialized to status `مطلوب`; and **When** another Event is created with scope `جميع البرامج`, **Then** the system generates exactly 18 independent Submission slots (one per active Program across active Faculties), each initialized to `مطلوب`.
2. **Given** the Center Deputy Director creates an Event for `كلية بعينها` or `برنامج بعينه` with visibility set to `غير ظاهر`, **When** the targeted Faculty Unit Director signs in and inspects their events, dashboards, and notifications, **Then** zero trace of the hidden Event or its Submission slot appears anywhere, and no publication notifications are sent.
3. **Given** an Event is currently `غير ظاهر`, **When** the Center Director switches its visibility to `ظاهر`, **Then** the Event and its relevant Submission slots immediately become visible to the targeted Faculty Unit Director(s), dual-channel publication notifications are dispatched, and an Audit Trail entry records the visibility transition.
4. **Given** an active Event has submissions in various states, **When** the Center Director executes Manual Event Closure (`إغلاق الحدث`), **Then** the Event transitions to closed/locked (`مغلق`), preventing any new file uploads, status transitions, or reviewer routing across its submissions while preserving read/download access, and **When** the Center Director reopens the Event (`إعادة فتح الحدث`), **Then** workflow actions resume from each submission's prior status with full Audit Trail entries for both actions.

---

### User Story 3 - Faculty & Program Document Submission, Immutable Versioning & Two-Way Notes (Domain C) (Priority: P1)

As a **Faculty Quality Unit Director (`مدير وحدة الجودة بالكلية`)**, I need to view all visible submission requests targeting my Faculty and every Academic Program within my Faculty, upload required document files alongside contextual Arabic notes, upload revised versions (`v2`, `v3`...) without ever losing earlier files, and exchange chronological notes on each Submission, so that our Faculty fulfills both Faculty-level and Program-level quality requirements with complete revision traceability.

**Why this priority**: Uploading controlled quality evidence, maintaining an unbroken chain of document versions, and communicating context around each version are the core daily tasks of every Faculty Quality Unit.

**Independent Test**: Can be tested independently by logging in as a Faculty Unit Director, viewing separate indicators for Faculty-scoped vs Program-scoped requests within that Faculty, uploading `v1` for both a Faculty slot and a Program slot, confirming status advances from `مطلوب` to `تم الرفع / جاهز للمراجعة`, uploading a subsequent version `v2`, downloading both `v1` and `v2`, and exchanging chronological notes with the Center.

**Acceptance Scenarios**:

1. **Given** visible Events exist targeting the University, Faculty A, Program A1 (under Faculty A), and Faculty B, **When** Faculty A's Unit Director views their required submissions list, **Then** they see only the University-wide slot for Faculty A, the Faculty A slot, and the Program A1 slot—clearly badged to distinguish Faculty-level (`مستوى الكلية`) vs Program-level (`مستوى البرنامج: <اسم البرنامج>`) requests—and never see Faculty B's data.
2. **Given** a Submission slot is in status `مطلوب` on an open Event, **When** the targeted Faculty Unit Director uploads a valid file matching the Event's allowed formats and size limit along with an optional Arabic note, **Then** version `v1` is stored immutably, the note is attached to the timeline referencing `v1`, the Submission status automatically becomes `تم الرفع / جاهز للمراجعة`, and the Center Director/Deputy is notified.
3. **Given** a Submission already has version `v1` and requires an updated file (e.g., after `بحاجة لتعديل` or `مرفوض`, or before routing begins), **When** the Faculty Unit Director uploads a new file, **Then** the system creates version `v2` as the active current version while keeping `v1` intact in the Version List (`سجل الإصدارات`) for authorized download and inspection at any time.
4. **Given** a Faculty Unit Director attempts to upload a file whose format is disallowed by the Event or whose size exceeds the configured limit, **When** the upload is validated, **Then** the upload is rejected with an explicit Arabic validation message naming the violated constraint without altering the Submission's existing version or status.
5. **Given** an authorized actor (targeted Faculty Unit Director, assigned Reviewer, or Center Director/Deputy) posts a note on an open Submission, **When** any authorized participant views that Submission, **Then** the note appears in chronological order within the Two-Way Notes & Timeline (`سجل الملاحظات والمسار الزمني`), displaying the author's name, exact Arabic role/job title, timestamp, and associated version/status context.

---

### User Story 4 - Reviewer Routing, Status State Machine, Iterative Revisions & Final Approval (Domain D) (Priority: P1)

As a **Center Director/Deputy Director (`مدير المركز / نائب مدير المركز`)** and as a **Reviewer (`المراجع`)**, we need a structured review routing and state-machine workflow where the Center routes uploaded submissions to specific Reviewers, Reviewers evaluate documents and record formal review decisions (`تمت المراجعة`, `بحاجة لتعديل`, `مرفوض`, `ملغي`), revised uploads trigger an iterative re-review loop, and **only** the Center Director or Deputy Director grants **Final Approval (`معتمد نهائياً`)**, so that every accreditation document passes rigorous technical inspection and authoritative sign-off.

**Why this priority**: Enforcing who can transition a submission between each exact Arabic status—and requiring mandatory explanatory notes on negative or corrective transitions—is the central governance guarantee of the platform.

**Independent Test**: Can be tested end-to-end on a single Submission by routing a `تم الرفع / جاهز للمراجعة` submission to Reviewer 1 (verifying Reviewer 2 cannot see it), having Reviewer 1 return it as `بحاجة لتعديل` (verifying mandatory note enforcement), having the Faculty Unit Director upload `v2` (returning status to `تم الرفع / جاهز للمراجعة`), re-routing with default Reviewer 1 pre-selected, having Reviewer 1 mark `تمت المراجعة`, verifying Reviewer 1 cannot mark `معتمد نهائياً`, and having the Center Director either return it to `بحاجة لتعديل` or grant `معتمد نهائياً`.

**Acceptance Scenarios**:

1. **Given** a Submission is in `تم الرفع / جاهز للمراجعة`, **When** the Center Director or Deputy assigns it to a specific active Reviewer, **Then** the Submission status transitions to `تحت المراجعة`, the assigned Reviewer receives dual-channel notifications and gains access to the Submission, and unassigned Reviewers have zero visibility into that Submission.
2. **Given** a Submission is `تحت المراجعة` and opened by its assigned Reviewer, **When** the Reviewer selects `بحاجة لتعديل`, `مرفوض`, or `ملغي` without entering an explanatory Arabic note, **Then** the system blocks the transition and requires a non-empty Arabic note; once supplied, the status updates, the note is recorded against the evaluated version, and both the Center and the targeted Faculty Unit Director (for `بحاجة لتعديل` / `مرفوض` / `ملغي`) are notified.
3. **Given** a Submission was returned as `بحاجة لتعديل` or `مرفوض`, **When** the targeted Faculty Unit Director uploads a revised version (`v2+`), **Then** the Submission automatically returns to `تحت المراجعة` in the same Reviewer's queue (reviewer continuity, FR-028 as amended 2026-12-02) and the Reviewer is notified; only if that Reviewer is no longer active does it reset to `تم الرفع / جاهز للمراجعة`, flagged for the Center Director/Deputy to route to another Reviewer.
4. **Given** an assigned Reviewer completes technical verification and selects `تمت المراجعة`, **When** the status updates, **Then** the Reviewer can no longer grant `معتمد نهائياً` (that action is disabled/absent and blocked by permissions), and the Submission enters the Center's Final Approval queue.
5. **Given** a Submission is in `تمت المراجعة`, **When** the Center Director or Deputy reviews it, **Then** they can either grant **Final Approval (`معتمد نهائياً`)**—completing the workflow and locking further uploads—or return it to `بحاجة لتعديل` with a mandatory Arabic note explaining what remains incomplete.
6. **Given** a Submission is in `تم الرفع / جاهز للمراجعة` (not yet routed to a Reviewer), **When** the Center Director or Deputy screens it, **Then** they may directly return (`بحاجة لتعديل`), reject (`مرفوض`), or cancel (`ملغي`) it with a mandatory Arabic note, **but** any attempt to transition directly to `معتمد نهائياً` without prior `تمت المراجعة` by an assigned Reviewer is blocked.

---

### User Story 5 - Three-Level Real-Time Dashboards & Institutional Readiness Comparison (Domain E) (Priority: P2)

As a **Center Director/Deputy Director** or **Faculty Quality Unit Director**, I need live, interactive dashboards organized across three hierarchical levels—**University (`مستوى الجامعة`)**, **Faculty (`مستوى الكلية`)**, and **Program (`مستوى البرنامج`)**—with completion rates, status distributions, urgent/overdue spotlights, side-by-side Faculty and Program comparisons, and drill-down navigation, so leadership can immediately identify compliance bottlenecks and pending actions without manual spreadsheet aggregation.

**Why this priority**: Real-time multi-tier visibility transforms raw document workflows into actionable institutional intelligence for accreditation readiness across faculties and academic programs.

**Independent Test**: Can be tested by populating sample submissions across multiple Faculties and Programs in varied statuses and priorities, verifying the Center Director can view the University Dashboard, compare Faculties side-by-side, and drill down into any Faculty Dashboard and any Program Dashboard, while confirming a Faculty Unit Director sees only their own Faculty Dashboard and its child Program Dashboards with live metric updates whenever a submission status changes.

**Acceptance Scenarios**:

1. **Given** a Center Director/Deputy opens the **University-Level Dashboard (`مستوى الجامعة`)**, **Then** they view overall completion percentage, live submission counts across all 8 statuses, a spotlight list of Urgent (`عاجل`) and overdue (`متأخر`) Events, and a side-by-side **Faculty Comparison (`مقارنة الكليات`)** displaying each active Faculty's completion rate, status breakdown, and overdue count with one-click drill-down to that Faculty's dashboard.
2. **Given** a Center Director drills into a Faculty or a Faculty Unit Director opens their **Faculty-Level Dashboard (`مستوى الكلية`)**, **Then** they view aggregated status metrics covering both Faculty-scoped and Program-scoped submissions for that Faculty, a side-by-side comparison of all Academic Programs under that Faculty (with drill-down to each Program), a prioritized action queue (`مطلوب`, `بحاجة لتعديل`, `مرفوض`), and the latest review notes.
3. **Given** an authorized user opens a **Program-Level Dashboard (`مستوى البرنامج`)**, **Then** they view that Academic Program's overall readiness score and a complete document status matrix listing every visible Event targeting that Program along with current status, latest version, assigned reviewer (for Center users), due date, and last update timestamp.
4. **Given** a Faculty Unit Director attempts to navigate directly to the University-Level Dashboard or to another Faculty's or outside Program's dashboard, **Then** access is denied in Arabic and only their own Faculty and its Programs remain accessible.

---

### User Story 6 - Dual-Channel Notifications, Arabic Reports/Exports & Immutable Audit Trail (Domain F) (Priority: P2)

As an institutional stakeholder (**Center Director/Deputy**, **Faculty Unit Director**, **Reviewer**, or **System Admin**), I need instant in-app and email notifications on key workflow milestones, filterable Arabic RTL `Excel` and `PDF` reports (`Cairo` font), and a searchable, tamper-evident **Audit Trail (`سجل التدقيق`)**, so no deadline or feedback is missed, official committee reports can be exported on demand, and every action across the platform remains permanently accountable.

**Why this priority**: Timely alerts prevent accreditation delays, formatted Arabic exports serve formal university council and committee meetings, and immutable audit logging satisfies institutional governance mandates.

**Independent Test**: Can be tested by triggering each notification-worthy workflow event and verifying real-time unread counters, click-through links, and Arabic emails; generating filtered `.xlsx` and `.pdf` reports at University, Faculty, and Program scopes and inspecting Arabic text shaping and RTL layout; and searching/exporting Audit Trail records while confirming no actor (including System Admin) can edit or delete any logged audit entry.

**Acceptance Scenarios**:

1. **Given** a workflow milestone occurs on a visible Event (event published as `ظاهر`, file `v1` or `v2+` uploaded, reviewer assigned, review decision recorded, two-way note added, `معتمد نهائياً` granted, or event closed/reopened), **When** the action commits, **Then** targeted recipients immediately see an incremented unread counter in their in-app notification bell (linking directly to the relevant Event or Submission) and receive a formal Arabic email notification.
2. **Given** a Center Director/Deputy (for any scope) or a Faculty Unit Director (scoped to their Faculty and its Programs) applies report filters (organizational level, Faculty, Program, Event, status, priority, date range), **When** they export to `Excel (.xlsx)` or `PDF (.pdf)`, **Then** the generated file downloads with 100% Arabic headers, right-to-left sheet/page direction, properly shaped connected Arabic script rendered in `Cairo` typography (for PDF), accurate summary KPIs, and university branding compliant with `DESIGN.md`.
3. **Given** a System Admin or Center Director/Deputy opens the **Audit Trail (`سجل التدقيق`)**, **When** they filter by actor, role/job title, action type, target entity, or date range, **Then** they see chronological entries showing who performed what action, in which exact Arabic role/title, from what session origin, when, and what state changed, and can export the filtered Audit Trail—while zero UI or system capability exists to modify or delete any Audit Trail entry.

---

### Edge Cases

- **Deactivating a Faculty or Program with Open Submissions**: Deactivating a Faculty automatically prevents both the Faculty and its child Programs from receiving new Event Submission slots in future Events; existing Submissions on open Events remain viewable to Center Admins and can either be completed or marked `ملغي` with an explanatory note, while all historical records and reports remain intact.
- **Deactivating a Reviewer Assigned to Active `تحت المراجعة` Submissions**: Deactivating a Reviewer account succeeds immediately without blocking `SYSTEM_ADMIN`; any `تحت المراجعة` submissions currently assigned to that Reviewer remain in `تحت المراجعة`, display an urgent reassignment flag (`مراجع غير نشط — يتطلب إعادة التوجيه`) in the Center's queue, trigger a notification to `CENTER_ADMIN` to reassign an active Reviewer without losing prior notes or versions, and clear the deactivated Reviewer from default pre-selection on future `v2+` re-uploads.
- **Hidden Event Edited Before First Publication**: While an Event has never been published and remains `غير ظاهر`, newly created or reactivated Faculties/Programs matching its scope (`مستوى الجامعة` or `جميع البرامج`) automatically synchronize into its `مطلوب` target slots (and deactivated unsubmitted slots are pruned) with zero notifications sent until visibility transitions to `ظاهر`. Once an Event has been published (`ظاهر`) and remains open (`مفتوح`), newly created or reactivated Faculties/Programs are NOT added automatically; instead, `CENTER_ADMIN` can trigger a manual opt-in action (`تحديث الجهات المستهدفة`) on that Event to generate `مطلوب` slots and notify those newly included units. If a previously published (`ظاهر`) Event is temporarily switched back to `غير ظاهر`, it disappears from Faculty Unit Director and Reviewer views without deleting any already-uploaded versions or notes.
- **Manual Event Closure Mid-Upload or Mid-Review**: If the Center closes an Event (`إغلاق الحدث`) while a Faculty Unit Director or Reviewer still has a Submission screen open and attempts to submit a file or status change, the system rejects the action gracefully with a clear Arabic notice (`تم إغلاق هذا الحدث من قبل إدارة المركز ولا يقبل تعديلات حالياً`) and refreshes the locked state.
- **Overdue Due Date vs Manual Closure**: Passing an Event's Due Date (`تاريخ الاستحقاق`) flags any Submission not yet in `معتمد نهائياً` or `ملغي` as Overdue (`متأخر`) across dashboards and lists, **without** blocking late uploads or review actions unless the Center Director/Deputy explicitly closes/locks the Event (`إغلاق الحدث`).
- **Simultaneous Status Change or Re-Upload**: Optimistic concurrency checks prevent conflicting simultaneous actions—for example, if the Center routes a submission to `تحت المراجعة` at the exact moment a Faculty Unit Director attempts to replace an unreviewed upload, or if two Center leaders act on the same submission simultaneously, the second request receives an Arabic state-conflict prompt to refresh rather than silently overwriting state.
- **Email Delivery Outage**: If the external mail server is temporarily unreachable or slow, the primary user action (upload, status transition, event publication) and the in-app notification MUST still succeed without failing the user's request, while recording the email delivery failure status for operational visibility.
- **Missing Brand Logo Asset (`DESIGN.md` §2.2)**: If the university logo file (`client/src/assets/mnu-logo.png`) is absent on disk or fails to load, headers and PDF/print layouts MUST render a clean, empty layout slot without broken image icons, substituted emblems, SVGs, or monograms.
- **Compact Mobile Screens (`360×740` & `390×844`) & Long Bidirectional Tokens**: Long Latin/numeric filenames (e.g., `QMS-ENG-SELF-STUDY-2026-REV04.pdf`), document codes, version tags (`v12`), and email addresses MUST isolate left-to-right punctuation cleanly inside Arabic sentences and truncate/wrap without causing horizontal page overflow on `360px` viewports.

---

## Requirements *(mandatory)*

### Functional Requirements

#### Cross-Cutting: Arabic RTL Experience, Visual Governance (`DESIGN.md`) & Scope Isolation

- **FR-001**: The platform MUST present 100% of its user interface, navigation, status badges, validation errors, confirmation dialogs, toast messages, empty states, chart axes/tooltips, emails, `Excel` sheets, and `PDF` reports in formal Modern Standard Arabic (`اللغة العربية الفصحى الواضحة`) with right-to-left (`RTL`) directionality and `Cairo` typography (bundled locally so intranet/offline environments operate without external font network dependencies).
- **FR-002**: Every screen, component, color token, status pill, responsive data table/card transformation, timeline, upload dropzone, and navigation shell (Desktop Navy Top Bar `>= 1024px`; Mobile Compact Header + Mobile Bottom Dock with Gold Active Pill `< 1024px`) MUST conform strictly to `DESIGN.md` at the project root as the authoritative visual specification and pass layout/usability verification at `1440×900`, `390×844`, and `360×740` viewports with zero horizontal overflow.
- **FR-003**: Technical Latin/numeric strings (reference codes, version labels such as `v1`, filenames, file extensions, email addresses) MUST render with bidirectional isolation so hyphens, dots, and numbers never scramble surrounding Arabic text.
- **FR-004**: The platform MUST enforce strict role-based and organizational-scope access control across all data reads, mutations, downloads, dashboards, and exports for the exact four roles:
  1. `SYSTEM_ADMIN` (`مسؤول النظام`)
  2. `CENTER_ADMIN` (`مدير المركز` / `نائب مدير المركز`)
  3. `FACULTY_UNIT_DIRECTOR` (`مدير وحدة الجودة بالكلية` — strictly isolated to their single assigned Faculty and the Academic Programs belonging to that Faculty)
  4. `REVIEWER` (`المراجع` — strictly isolated to Submissions explicitly assigned/routed to their user account)
- **FR-005**: Both **Center Director (`مدير المركز`)** and **Center Deputy Director (`نائب مدير المركز`)** accounts MUST exercise identical `CENTER_ADMIN` functional permissions while storing, displaying in the UI, and logging in the Audit Trail each user's distinct Arabic job title.
- **FR-006**: Hidden Events (`غير ظاهر`) and all Submissions, versions, and notes belonging to hidden Events MUST be completely invisible and inaccessible to `FACULTY_UNIT_DIRECTOR` and `REVIEWER` accounts across all lists, direct links, dashboards, searches, and exports.

#### Domain A: Authentication, User Management & Organizational Hierarchy

- **FR-007**: The system MUST authenticate users via institutional email and password, maintain secure persistent sessions across page reloads, support explicit sign-out, disallow public self-registration, and optionally expose an environment-gated **Showcase Demo Login (`الدخول السريع للحسابات التجريبية`)** mode displaying one-click sign-in buttons on the login screen for the seeded accounts across all 4 roles without a password when explicitly enabled—and remaining completely hidden in the UI and returning not-found responses when disabled.
- **FR-008**: Every authenticated user MUST be able to change their own password after verifying their current password; `SYSTEM_ADMIN` MUST be able to provision new user accounts, edit user profile/role/job title/faculty assignments, reset any user's password, and activate or deactivate user accounts.
- **FR-009**: Provisioning or updating a `FACULTY_UNIT_DIRECTOR` account MUST require assigning exactly one active Faculty; provisioning `SYSTEM_ADMIN`, `CENTER_ADMIN`, or `REVIEWER` accounts MUST NOT bind them to a single Faculty scope.
- **FR-010**: Deactivating a user account MUST immediately revoke that user's active session(s) and block subsequent sign-in attempts with a clear Arabic message while preserving all historical uploads, notes, reviews, and Audit Trail entries authored by that user; if a deactivated user is a `REVIEWER` holding active `تحت المراجعة` Submissions, deactivation MUST proceed immediately while flagging those Submissions as `مراجع غير نشط — يتطلب إعادة التوجيه` and alerting `CENTER_ADMIN` to reassign them.
- **FR-011**: `SYSTEM_ADMIN` MUST be able to create, view, edit, activate, and deactivate **Faculties (`الكليات`)** (including Arabic name, unique code, optional description, and active status).
- **FR-012**: `SYSTEM_ADMIN` MUST be able to create, view, edit, activate, and deactivate **Academic Programs (`البرامج الأكاديمية`)** linked to a parent Faculty (including Arabic name, unique code, degree/type label if applicable, parent Faculty, and active status).
- **FR-013**: The system MUST prevent permanent deletion of any Faculty, Academic Program, or User record referenced by any existing Submission, Document Version, Note, or Audit Trail entry, enforcing soft deactivation (`غير نشط`) instead so historical institutional records remain unbroken.

#### Domain B: Document Upload Events & Multi-Target Expansion

- **FR-014**: `CENTER_ADMIN` (`مدير المركز / نائب مدير المركز`) MUST be able to create and edit **Document Upload Events (`أحداث رفع الوثائق`)** containing:
  - Arabic Event Title (`عنوان الحدث`)
  - Document Category / Type (`نوع / تصنيف الوثيقة`, e.g., `الدراسة الذاتية`, `تقرير البرنامج`, `توصيف المقررات`, `تقرير المقررات`, `خطة التحسين`, or custom Arabic category)
  - Detailed Arabic Instructions / Description (`الوصف والتعليمات`)
  - Event / Due Date (`تاريخ الاستحقاق`)
  - Allowed File Formats (selectable per Event strictly from the institutional whitelist `PDF`, `DOCX`, and `XLSX`—minimum one format required, defaulting to all three `PDF, DOCX, XLSX`) and Maximum File Size Limit (configurable per Event from `1 MB` to a hard ceiling of `25 MB`, defaulting to `25 MB`)
  - Priority (`الأولوية`): `عادي` (Normal), `مهم` (Important), or `عاجل` (Urgent)
  - Visibility (`حالة الظهور`): `ظاهر` (Visible to targeted units) or `غير ظاهر` (Hidden staged/draft mode)
  - Target Scope (`النطاق`): one of four exact modes (`مستوى الجامعة (جميع الكليات)`, `كلية بعينها`, `برنامج بعينه`, `جميع البرامج`)
  - Optional Phase-2 Accreditation Metadata Reference (e.g., optional standard/criterion tag)
- **FR-015**: Upon Event creation, the system MUST automatically expand the selected Scope into independent **Submission (`التسليم المستهدف`)** slots initialized to status `مطلوب`:
  1. `مستوى الجامعة (جميع الكليات)` -> generates one independent Submission slot for every currently active Faculty.
  2. `كلية بعينها` -> generates one Submission slot for the selected active Faculty.
  3. `برنامج بعينه` -> generates one Submission slot for the selected active Academic Program (linked to its parent Faculty).
  4. `جميع البرامج` -> generates one independent Submission slot for every currently active Academic Program belonging to an active Faculty.
- **FR-016**: Each generated Submission slot MUST independently track its own target entity (Faculty or Academic Program + parent Faculty), status, uploaded document versions, assigned Reviewer, two-way notes, timestamps, and final approval metadata—actions on one Faculty's or Program's Submission MUST NEVER alter sibling Submissions under the same Event.
- **FR-017**: When an Event is created as `غير ظاهر` or toggled from `ظاهر` to `غير ظاهر`, the system MUST suppress unit-facing notifications and hide the Event and its Submissions from `FACULTY_UNIT_DIRECTOR` and `REVIEWER` views; when toggled to `ظاهر` for the first time, the system MUST immediately expose the Event to targeted Faculty Unit Directors and dispatch publication notifications.
- **FR-018**: For multi-target Events (`مستوى الجامعة` and `جميع البرامج`), while an Event has not yet been published (`غير ظاهر` draft state), creating, reactivating, or deactivating Faculties or Academic Programs MUST automatically synchronize unsubmitted `مطلوب` Submission slots to match active units; once an Event has been published (`ظاهر`) and remains open (`مفتوح`), newly created or reactivated Faculties/Programs MUST NOT be added automatically, and the Event view MUST expose an explicit `CENTER_ADMIN` opt-in action (`تحديث الجهات المستهدفة`) that appends missing `مطلوب` Submission slots, notifies the newly targeted Faculty Unit Directors, and logs an Audit Trail entry.
- **FR-019**: `CENTER_ADMIN` MUST be able to manually close/lock an Event (`إغلاق الحدث`) at any time—freezing all file uploads, reviewer routing, status changes, and new notes across its child Submissions while preserving read/download/export access—and manually reopen a closed Event (`إعادة فتح الحدث`) when needed, logging both actions in the Audit Trail.
- **FR-020**: Passing an Event's Due Date (`تاريخ الاستحقاق`) while the Event remains open (`مفتوح`) MUST visually and analytically flag any Submission not in `معتمد نهائياً` or `ملغي` as Overdue (`متأخر`) without blocking uploads or reviews unless the Event is manually closed.

#### Domain C: Submissions, Document Versioning & Two-Way Notes

- **FR-021**: `FACULTY_UNIT_DIRECTOR` MUST view a unified, filterable workspace of visible Submissions belonging to their Faculty and all Academic Programs under their Faculty, with unmistakable visual badges distinguishing **Faculty-Level Requests (`طلب على مستوى الكلية`)** from **Program-Level Requests (`طلب على مستوى البرنامج — <اسم البرنامج>`)**, filterable by target level, specific Program, status, priority, and overdue state.
- **FR-022**: For any open Event's Submission belonging to their Faculty (or a Program within their Faculty) whose status permits upload (`مطلوب`, `تم الرفع / جاهز للمراجعة`, `بحاجة لتعديل`, or `مرفوض`), the `FACULTY_UNIT_DIRECTOR` MUST be able to upload a document attachment on behalf of that Faculty or Program along with an optional Arabic upload note (`ملاحظة المرفق`).
- **FR-023**: Every uploaded file MUST be validated against both the global security whitelist (`PDF`, `DOCX`, `XLSX` and `<= 25 MB` verified by file content/type as well as extension) and the specific Event's configured subset of allowed formats and max file size before acceptance, stored securely outside public unauthenticated access with an integrity checksum, and downloadable/previewable exclusively by users authorized for that specific Submission (`CENTER_ADMIN`, the owning Faculty's `FACULTY_UNIT_DIRECTOR`, and—while/after assigned—the routed `REVIEWER`).
- **FR-024**: Document uploads on a Submission MUST enforce **strict sequential immutable versioning** (`v1`, `v2`, `v3`, ...):
  - Uploading a new file increments the version counter by 1 and designates the new upload as the active current version (`الإصدار الحالي`).
  - Prior versions (`v1` .. `vN-1`) MUST NEVER be overwritten, mutated, or deleted, preserving original filename, file size, integrity fingerprint, uploader name and role, upload timestamp, and upload note.
  - All authorized viewers of a Submission MUST be able to inspect the complete **Version List (`سجل الإصدارات`)** and download any historical or current version.
- **FR-025**: Each Submission MUST provide a **Two-Way Contextual Notes & Activity Timeline (`نظام الملاحظات ثنائي الاتجاه والمسار الزمني`)** displaying, in chronological order, all status transitions, version uploads, reviewer assignments, and written notes exchanged among `FACULTY_UNIT_DIRECTOR`, assigned `REVIEWER`, and `CENTER_ADMIN`, explicitly linking each note to the version number and status transition (if any) it accompanied, as well as supporting standalone follow-up notes while the Event is open.

#### Domain D: Review Routing, Status State Machine & Final Approval

- **FR-026**: Every Submission MUST adhere strictly to the following **8 exact Arabic statuses** and valid role-governed state transitions (aligned visually to `DESIGN.md` §8.2 workflow badge tokens):

| Current Status | Target Next Status | Authorized Actor(s) | Trigger / Business Rule | Mandatory Note? |
| :--- | :--- | :--- | :--- | :--- |
| *(Event Scope Expansion)* | `مطلوب` | `CENTER_ADMIN` (automated on Event creation) | Initial Submission slot generated for target Faculty or Program. | No |
| `مطلوب` | `تم الرفع / جاهز للمراجعة` | `FACULTY_UNIT_DIRECTOR` (owning Faculty) | Uploads initial document version (`v1`). | Optional |
| `تم الرفع / جاهز للمراجعة` | `تم الرفع / جاهز للمراجعة` | `FACULTY_UNIT_DIRECTOR` (owning Faculty) | Uploads replacement version (`v2+`) before Center routes to a Reviewer. | Optional |
| `تم الرفع / جاهز للمراجعة` | `تحت المراجعة` | `CENTER_ADMIN` | Routes/assigns the Submission to a specific active `REVIEWER`. | Optional |
| `تم الرفع / جاهز للمراجعة` | `بحاجة لتعديل` | `CENTER_ADMIN` | Direct Center initial screening returns incomplete upload without Reviewer routing. | **Yes (Mandatory)** |
| `تم الرفع / جاهز للمراجعة` | `مرفوض` | `CENTER_ADMIN` | Direct Center initial screening rejects non-compliant upload without Reviewer routing. | **Yes (Mandatory)** |
| `تحت المراجعة` | `تحت المراجعة` | `CENTER_ADMIN` | Reassigns the Submission to a different active `REVIEWER`. | Optional |
| `تحت المراجعة` | `تمت المراجعة` | Assigned `REVIEWER` ONLY | Technical inspection passed; ready for Center final sign-off. | Optional |
| `تحت المراجعة` | `بحاجة لتعديل` | Assigned `REVIEWER` (or `CENTER_ADMIN`) | Revisions required from Faculty Quality Unit. | **Yes (Mandatory)** |
| `تحت المراجعة` | `مرفوض` | Assigned `REVIEWER` (or `CENTER_ADMIN`) | Document fundamentally non-compliant / rejected. | **Yes (Mandatory)** |
| `تحت المراجعة` | `ملغي` | Assigned `REVIEWER` or `CENTER_ADMIN` | Submission requirement cancelled/waived. | **Yes (Mandatory)** |
| `مطلوب` / `تم الرفع / جاهز للمراجعة` / `تمت المراجعة` / `بحاجة لتعديل` / `مرفوض` | `ملغي` | `CENTER_ADMIN` | Center cancels/waives an open target slot (including slots of deactivated Faculties/Programs). | **Yes (Mandatory)** |
| `تمت المراجعة` | `معتمد نهائياً` | **`CENTER_ADMIN` ONLY** | Official Center Final Approval (strictly requires prior `تمت المراجعة` by an assigned `REVIEWER`). | Optional |
| `تمت المراجعة` | `بحاجة لتعديل` | **`CENTER_ADMIN` ONLY** | Center identifies missing items prior to final approval and returns to unit. | **Yes (Mandatory)** |
| `بحاجة لتعديل` | `تم الرفع / جاهز للمراجعة` | `FACULTY_UNIT_DIRECTOR` (owning Faculty) | Uploads revised version (`v2+`) addressing feedback (iterative loop). | Optional |
| `مرفوض` | `تم الرفع / جاهز للمراجعة` | `FACULTY_UNIT_DIRECTOR` (owning Faculty) | Uploads replacement version (`v2+`) after rejection (iterative loop). | Optional |
| `معتمد نهائياً` | `بحاجة لتعديل` | **`CENTER_ADMIN` ONLY** | Controlled administrative reopen/return on an open Event if post-approval updates are required. | **Yes (Mandatory)** |
| `ملغي` | `مطلوب` *(if 0 versions)* / `تم الرفع / جاهز للمراجعة` *(if v1+ exists)* | **`CENTER_ADMIN` ONLY** | Controlled administrative restoration of a cancelled slot on an open Event. | **Yes (Mandatory)** |

- **FR-027**: Any attempt to execute a status transition not listed in **FR-026**—including any attempt by `CENTER_ADMIN` to grant `معتمد نهائياً` directly from `مطلوب`, `تم الرفع / جاهز للمراجعة`, or `تحت المراجعة` without prior `تمت المراجعة` by an assigned `REVIEWER`—or any transition attempted by an unauthorized role, without a required mandatory note, or while the parent Event is manually closed (`مغلق`), MUST be rejected with an explicit Arabic validation/authorization error.
- **FR-028**: When a `FACULTY_UNIT_DIRECTOR` uploads a revised version (`v2+`) from `بحاجة لتعديل` or `مرفوض`, the system MUST keep the previously assigned `REVIEWER` assigned automatically (retained in both `assignedReviewerId` and `previousReviewerId`) and return the Submission directly to `تحت المراجعة` in that Reviewer's queue, notifying the Reviewer that the new version awaits him — no Center re-routing step. Only if that Reviewer account is no longer active does the system clear `assignedReviewerId` to `null`, return the status to `تم الرفع / جاهز للمراجعة`, and flag the Submission `requiresReviewerReassignment` so the Center routes it visibly. `CENTER_ADMIN` may still reassign the Submission to a different active Reviewer at any time via the routing action. _(Amended 2026-12-02 by owner decision — reviewer continuity replaces mandatory re-routing; the original rule cleared the assignment on every v2+ upload and left the Submission invisibly parked until the Center re-routed it.)_
- **FR-029**: `REVIEWER` users MUST have a dedicated review queue strictly scoped at the database query level to Submissions where `assignedReviewerId === currentUser.id` (on visible Events), filterable by `تحت المراجعة` (awaiting their action) vs completed reviews (`تمت المراجعة`, `بحاجة لتعديل`, `مرفوض`, `ملغي`, `معتمد نهائياً` while still assigned), and MUST NEVER be able to grant `معتمد نهائياً` or view unrouted Submissions (`مطلوب` or `تم الرفع / جاهز للمراجعة`).
- **FR-030**: Once a Submission reaches `معتمد نهائياً` or `ملغي`, all file uploads and status actions by `FACULTY_UNIT_DIRECTOR` and `REVIEWER` MUST be strictly locked; while the parent Event remains open (`مفتوح`), `CENTER_ADMIN` alone MAY execute a controlled administrative recovery (`معتمد نهائياً` -> `بحاجة لتعديل`, or `ملغي` -> `مطلوب` when `0` versions exist / `تم الرفع / جاهز للمراجعة` when `v1+` exists) only with a mandatory Arabic reason recorded in both the Submission timeline and the Audit Trail, notifying the owning `FACULTY_UNIT_DIRECTOR`.

#### Domain E: Three-Level Real-Time Dashboards

- **FR-031**: All dashboard metrics, counters, comparisons, and pending queues MUST reflect live workflow changes in real time (without requiring manual full-page refreshes when submissions are uploaded, routed, reviewed, or approved) and compute metrics exclusively over published (`ظاهر`) Events unless toggled by `CENTER_ADMIN` to inspect staged drafts separately.
- **FR-032**: **Level 1 — University-Level Dashboard (`لوحة متابعة مستوى الجامعة`)** MUST be accessible to `CENTER_ADMIN` and display:
  - University-wide overall completion percentage (ratio of `معتمد نهائياً` to total non-cancelled target Submissions across active Events).
  - Total Submission counts broken down across each of the 8 workflow statuses.
  - Urgent (`عاجل`) and Overdue (`متأخر`) Events spotlight with days remaining / days overdue and completion progress bars.
  - **Side-by-Side Faculty Comparison (`مقارنة أداء الكليات`)** comparing all active Faculties across total required slots, uploaded/in-review counts, returned/rejected bottleneck counts (`بحاجة لتعديل` + `مرفوض`), `معتمد نهائياً` count, overdue count, and completion percentage, with one-click drill-down into any Faculty's Level-2 Dashboard.
- **FR-033**: **Level 2 — Faculty-Level Dashboard (`لوحة متابعة مستوى الكلية`)** MUST be accessible to `CENTER_ADMIN` (for any Faculty) and to `FACULTY_UNIT_DIRECTOR` (strictly for their assigned Faculty) and display:
  - Faculty overall completion rate and status summary across both Faculty-scoped Submissions and all Program-scoped Submissions belonging to that Faculty (with the ability to view combined or split Faculty vs Program totals).
  - **Program Comparison (`مقارنة البرامج الأكاديمية بالكلية`)** comparing readiness/completion rates and pending bottlenecks across every Academic Program within that Faculty, with one-click drill-down into each Program's Level-3 Dashboard.
  - Prioritized Pending Action Items (`مطلوب`, `بحاجة لتعديل`, `مرفوض`, plus overdue highlights) and a feed of recent review notes and status updates for that Faculty.
- **FR-034**: **Level 3 — Program-Level Dashboard (`لوحة متابعة مستوى البرنامج`)** MUST be accessible to `CENTER_ADMIN` (for any Program) and to `FACULTY_UNIT_DIRECTOR` (strictly for Programs belonging to their assigned Faculty) and display:
  - The Academic Program's accreditation/submission readiness score (`نسبة جاهزية البرنامج`, computed as the ratio of `معتمد نهائياً` to total non-cancelled Submissions targeting that Program, defaulting to `0%` when zero non-cancelled slots exist).
  - A complete **Program Document Status Matrix (`مصفوفة وثائق البرنامج`)** listing every Event targeting that Program, its document category, priority, due date, current status badge, latest version tag (`vN`), assigned reviewer (displayed exclusively to `CENTER_ADMIN`), last action timestamp, and direct navigation to the Submission detail and timeline.

#### Domain F: Notifications, Reports/Exports, Immutable Audit Trail & Phase-2 Extensibility

- **FR-035**: The platform MUST deliver **Dual-Channel Notifications**—both instant real-time in-app notifications (unread counter badge in the top bar, notification center list, mark-as-read / mark-all-as-read controls, and direct click-through navigation to the target Event or Submission) AND formal Arabic email notifications—upon the following triggers (strictly suppressed whenever the parent Event is `غير ظاهر`):
  1. Event published as `ظاهر` (sent to targeted `FACULTY_UNIT_DIRECTOR`s).
  2. Initial (`v1`) or revised (`v2+`) document uploaded (sent to `CENTER_ADMIN`s).
  3. Submission routed/assigned to a Reviewer (sent to the assigned `REVIEWER` and owning `FACULTY_UNIT_DIRECTOR`).
  4. Review status changed by Reviewer or Center (`تمت المراجعة` -> `CENTER_ADMIN` & `FACULTY_UNIT_DIRECTOR`; `بحاجة لتعديل` / `مرفوض` / `ملغي` -> `FACULTY_UNIT_DIRECTOR` & `CENTER_ADMIN`).
  5. New two-way note posted on a Submission (sent to the relevant counterpart participants on that Submission).
  6. Final Approval (`معتمد نهائياً`) granted by Center (sent to owning `FACULTY_UNIT_DIRECTOR` and the Reviewer who reviewed it).
  7. Event manually closed (`إغلاق الحدث`) or reopened (`إعادة فتح الحدث`) (sent to targeted `FACULTY_UNIT_DIRECTOR`s and active assigned `REVIEWER`s on that Event).
  8. Assigned Reviewer account deactivated while holding active `تحت المراجعة` Submissions (sent to `CENTER_ADMIN`s listing the affected Submissions requiring reassignment).
- **FR-036**: Authorized users (`CENTER_ADMIN` across University, Faculty, and Program levels; `FACULTY_UNIT_DIRECTOR` strictly within their Faculty and its Programs) MUST be able to generate and download filtered **Arabic RTL Reports** in both **`Excel (.xlsx)`** and **`PDF (.pdf)`** formats, filterable by organizational level (`الجامعة` / `الكلية` / `البرنامج`), specific Faculty, specific Program, Event, Document Category, Status, Priority, and Date Range, with properly connected Arabic characters rendered in `Cairo` font and institutional header styling per `DESIGN.md`.
- **FR-037**: Every state-changing action across the platform—authentication sign-in/sign-out/failures, password changes/resets, user creation/updates/activation changes, Faculty/Program creation/updates/deactivation, Event creation/edits/visibility toggles/closure/reopening, file version uploads, reviewer assignments/reassignments, status transitions, note creation, and final approvals—MUST record an entry in an append-only **Audit Trail (`سجل التدقيق`)** capturing actor identity, exact Arabic role/job title, action type, target entity type and identifier, human-readable Arabic summary, before/after state changes, session origin metadata (IP address and browser/device agent), and timestamp.
- **FR-038**: Audit Trail entries MUST be strictly immutable (impossible to edit, overwrite, or delete by any user role, including `SYSTEM_ADMIN`), searchable and filterable by `SYSTEM_ADMIN` and `CENTER_ADMIN` (by date range, actor, role/job title, action category, and target entity), and exportable to Arabic `Excel` and `PDF`.
- **FR-039**: Entity linkages across Audit Trail entries, Notifications, Attachments/Versions, and Event metadata MUST use extensible entity-type + entity-identifier references and optional accreditation standard hooks so future **Phase 2** capabilities—**Accreditation Standards (`إدارة المعايير`)**, **Field Visits (`الزيارات الميدانية`)**, and **Accreditation Reports (`تقارير الاعتماد`)**—can be added without restructuring Phase 1 workflows or historical records.

---

### Key Entities *(include if feature involves data)*

- **User (`المستخدم`)**: Institutional staff member provisioned by System Admin; holds full Arabic name, email, credentials, active status, assigned role (`SYSTEM_ADMIN`, `CENTER_ADMIN`, `FACULTY_UNIT_DIRECTOR`, `REVIEWER`), distinct Arabic job title (preserving `مدير المركز` vs `نائب مدير المركز`), and—for `FACULTY_UNIT_DIRECTOR`—mandatory reference to a single `Faculty`.
- **Faculty (`الكلية`)**: University college/faculty unit containing Arabic name, unique institutional code, optional description, active/inactive lifecycle state, and child `Academic Program` collection.
- **Academic Program (`البرنامج الأكاديمي`)**: Degree/academic program belonging to exactly one parent `Faculty`, holding Arabic name, unique code, program classification, and active/inactive lifecycle state.
- **Document Upload Event (`حدث رفع وثيقة`)**: Official quality/accreditation request created by Center leadership; defines Arabic title, document category, instructions, due date, allowed file formats and max size, priority (`عادي`, `مهم`, `عاجل`), visibility (`ظاهر` / `غير ظاهر`), closure state (`مفتوح` / `مغلق`), target scope (`مستوى الجامعة`, `كلية بعينها`, `برنامج بعينه`, `جميع البرامج`), optional specific target reference, optional Phase-2 accreditation standard metadata, and creator/timestamp metadata.
- **Submission (`التسليم المستهدف`)**: Independent fulfillment slot generated per targeted `Faculty` or `Academic Program` under an `Event`; tracks target level (`كلية` vs `برنامج`), owning `Faculty` (and `Academic Program` when program-scoped), current Arabic workflow status (1 of 8 exact statuses), active version pointer, current and previous assigned `Reviewer`, final approval actor and timestamp, and last-updated metadata.
- **Document Version (`إصدار الوثيقة`)**: Immutable numbered file record (`v1`, `v2`, ...) belonging to a `Submission`; stores sequential version number, original filename, file format, byte size, integrity checksum, private storage reference, uploader `User`, upload timestamp, and optional upload note.
- **Submission Note (`ملاحظة المراجعة والتواصل`)**: Chronological two-way communication or transition rationale entry attached to a `Submission`; captures author `User` and Arabic job title, note text in Arabic, linked `Document Version` number (when applicable), associated status transition (`fromStatus` -> `toStatus`, when applicable), and timestamp.
- **Notification (`الإشعار`)**: Recipient-specific alert linked to a target entity (`Event` or `Submission`), holding Arabic title and message body, notification category, read/unread status, read timestamp, and email dispatch status.
- **Audit Log Entry (`قيد سجل التدقيق`)**: Append-only, tamper-evident governance record capturing actor `User` (if authenticated), Arabic role/job title snapshot, action key and Arabic label, polymorphic target (`entityType` + `entityId`), sanitized `before` and `after` state snapshots, session origin metadata, and immutable timestamp.

---

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A Center Director or Deputy Director can create and publish a University-wide or All-Programs Document Upload Event—automatically generating all independent Faculty or Program Submission slots—in under **2 minutes**, with 100% accuracy between active target entities and generated slots.
- **SC-002**: A Faculty Quality Unit Director can locate a pending Faculty-level or Program-level request, upload a compliant document version (`v1` or revised `v2+`), and record a contextual note in under **90 seconds** on both desktop and mobile devices.
- **SC-003**: **100%** of user-facing screens, validation prompts, notifications, emails, `Excel` sheets, and `PDF` reports render exclusively in formal Modern Standard Arabic (`RTL`, `Cairo` typography) with **zero** English UI labels and **zero** horizontal viewport overflow across `1440×900`, `390×844`, and `360×740` screen sizes.
- **SC-004**: **100%** of unauthorized cross-scope access attempts—including a Faculty Unit Director requesting another Faculty's submissions/dashboards, a Reviewer requesting an unrouted submission or attempting to grant `معتمد نهائياً`, or either role requesting a `غير ظاهر` (hidden) Event—are blocked with zero data leakage.
- **SC-005**: **100%** of document re-uploads preserve all prior versions (`v1` through `vN-1`) intact and downloadable by authorized participants, with zero overwrites or data loss across iterative review cycles.
- **SC-006**: Live updates to Submission statuses, new document uploads, and in-app notifications appear on active Center, Faculty, and Reviewer views within **5 seconds** of the triggering action without requiring manual page reloads.
- **SC-007**: Filtered University, Faculty, and Program `Excel (.xlsx)` and `PDF (.pdf)` executive reports for datasets of up to 500 Submissions generate and begin downloading within **10 seconds**, preserving proper connected Arabic glyph shaping and right-to-left table structure.
- **SC-008**: **100%** of state-changing actions across all six functional domains produce a complete, searchable Audit Trail entry, and **100%** of attempts to alter or delete existing Audit Trail records are rejected.

---

## Assumptions

- **Institutional Deployment & Network Profile**: The platform operates for university personnel on desktop computers, tablets, and smartphones over campus intranet or standard internet connections; bundling `Cairo` font assets locally guarantees full visual fidelity even when external internet access is restricted.
- **Attachment Whitelist & Size Bounds**: Platform uploads are strictly bounded to `PDF`, `DOCX`, and `XLSX` files up to a hard maximum of `25 MB` (aligned with `DESIGN.md` §8.5); within those bounds, Center leadership may restrict an individual Event to a narrower subset (e.g., `PDF`-only) or a smaller size cap (`1–25 MB`), defaulting to all three formats and `25 MB`.
- **Single Faculty per Unit Director, Multiple Staff Supported**: Each `FACULTY_UNIT_DIRECTOR` user account belongs to exactly one Faculty (which automatically covers all Academic Programs under that Faculty); if a Faculty has both a Unit Director and an authorized deputy/coordinator, System Admin may provision more than one `FACULTY_UNIT_DIRECTOR` account assigned to that same Faculty if needed by the institution.
- **Overdue vs Closed Event Semantics**: Passing an Event's Due Date highlights incomplete Submissions as Overdue (`متأخر`) for executive tracking and escalation, whereas hard freezing of uploads and status transitions occurs only when Center leadership explicitly executes Manual Event Closure (`إغلاق الحدث`) (or on an individual Submission once it reaches `معتمد نهائياً` or `ملغي`).
- **Non-Blocking Email Dispatch**: Outbound email notifications are dispatched asynchronously via institutional mail relay settings; temporary mail server unavailability logs a delivery warning without rolling back or blocking the user's primary workflow transaction or in-app notification.
- **Password Policy Baseline**: User passwords enforce a standard institutional minimum of at least 8 characters mixing letters and numbers (or stronger symbols), hashed securely at rest, with mandatory current-password verification on self-service password change.
