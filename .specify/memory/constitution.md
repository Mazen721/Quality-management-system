<!--
Sync Impact Report
- Version change: 1.0.0 → 2.0.0
- Modified principles:
  - II. End-to-End Strict TypeScript MERN Architecture (updated per project-owner directive to use root `npm` workspaces `["shared", "server", "client"]` with `@qms/shared` workspace package and single root `npm install`, forbidding relative `../../shared` imports while retaining prohibition on `pnpm`, Yarn, and `apps/*`/`packages/*` nesting)
  - Development Workflow & Architectural Constraints (updated package management rule to root `npm` workspaces)
- Added sections: None
- Removed sections: None
- Templates requiring updates:
  - ✅ .specify/templates/plan-template.md (aligned)
  - ✅ .specify/templates/spec-template.md (aligned)
  - ✅ .specify/templates/tasks-template.md (aligned)
- Follow-up TODOs: None
-->
# Quality & Academic Accreditation Communication Management Platform (منصة إدارة التواصل والجودة والاعتماد الأكاديمي) Constitution

## Core Principles

### I. Arabic-Only RTL & Cairo Typography First (NON-NEGOTIABLE)

- Every user-facing surface—including the entire web UI, form validation messages, API user-facing
  error payloads, transactional emails, Excel workbooks, and PDF exports—MUST be authored 100% in
  formal Modern Standard Arabic (اللغة العربية الفصحى الواضحة). English UI labels and
  mixed-direction screens MUST NOT be introduced.
- The root HTML document MUST declare `lang="ar"` and `dir="rtl"` and wrap the React component tree
  in an explicit RTL `DirectionProvider`.
- The `Cairo` typeface (`@fontsource-variable/cairo` and/or locally bundled `.ttf`/`.woff2` font
  assets) MUST be the sole typeface across all headings, body copy, form controls, Recharts axes
  and tooltips, tables, and generated PDF reports so intranet/offline deployments operate with zero
  external CDN dependence. Arabic text MUST keep `letter-spacing: 0` at all times.
- All CSS and Tailwind styling MUST use CSS logical properties (`ms-*`, `me-*`, `ps-*`, `pe-*`,
  `start-*`, `end-*`, `text-start`, `border-s-*`, `margin-inline-*`, `padding-inline-*`,
  `inset-inline-*`) instead of physical `left`/`right` utilities. Inherently Latin or numeric
  tokens (document codes, version tags, filenames, emails) MUST be isolated via `.bidi-ltr`
  (`direction: ltr; unicode-bidi: isolate`).

**Rationale**: Institutional quality assurance and academic accreditation workflows at Mansoura
National University operate exclusively in formal Arabic, often within restricted campus networks.
Native RTL layout primitives and locally bundled Cairo fonts eliminate directional regressions,
severed Arabic ligatures, and external network failure modes.

### II. End-to-End Strict TypeScript MERN Architecture

- The repository MUST follow the classic three-folder root structure managed via `npm` workspaces
  from a single root `package.json` (`"workspaces": ["shared", "server", "client"]`; `pnpm`, Yarn
  workspaces, and `apps/` or `packages/` monorepo nesting MUST NOT be used):
  - `client/` — Vite + React + TypeScript frontend workspace (`package.json` & `tsconfig.json`),
    importing shared contracts strictly via `@qms/shared`.
  - `server/` — Node.js LTS + Express + TypeScript backend workspace (`package.json` &
    `tsconfig.json`), importing shared contracts strictly via `@qms/shared`.
  - `shared/` — Root-level TypeScript workspace package (`"name": "@qms/shared"`) housing domain
    enums, Arabic status and priority constants, RBAC permission maps, and Zod validation schemas
    as the single source of truth; relative cross-package imports (such as `../../shared`) are
    strictly prohibited.
- TypeScript configurations across `client/`, `server/`, and `shared/` MUST enforce `strict: true`
  and `noImplicitAny: true`, with zero `any` type escapes (`as any`, `: any`, or `@ts-ignore`).
- The backend stack MUST comprise Express, TypeScript, MongoDB with Mongoose, Socket.io, and
  Nodemailer.
- The frontend stack MUST comprise Vite, React, TypeScript, Tailwind CSS, shadcn/ui (Radix RTL),
  TanStack Query, and Recharts.

**Rationale**: Managing `shared/`, `server/`, and `client/` as native `npm` workspaces from a
single root `package.json` enables one-command `npm install` at the repository root and clean
`@qms/shared` package imports across dev, build, Vercel, and Railway without external monorepo tool
bloat.

### III. Strict Role-Based Access Control (RBAC) & Tenant/Scope Isolation

- Access control MUST enforce the exact four institutional roles at BOTH the Express API middleware
  layer AND the Mongoose database query filter layer (UI-level element hiding MUST NEVER be relied
  upon as a security control):
  - `SYSTEM_ADMIN` (مسؤول النظام) — Platform-wide administrative, user, hierarchy, and audit
    oversight.
  - `CENTER_ADMIN` (مدير المركز / نائب المدير) — University Quality Assurance Center management
    across faculties, events, reviewer routing, and final approvals.
  - `FACULTY_UNIT_DIRECTOR` (مدير وحدة الجودة بالكلية) — Strictly scoped at the query filter level
    to their assigned `facultyId` and the `Program` entities belonging to that `facultyId`.
  - `REVIEWER` (المراجع) — Strictly scoped at the query filter level to `Submission` records
    explicitly assigned/routed to their `userId`.
- Unpublished or hidden events (`isVisibleToUnits = false`) MUST be filtered out at the API
  database query layer for both `FACULTY_UNIT_DIRECTOR` and `REVIEWER`, preventing enumeration or
  direct-ID access.

**Rationale**: Accreditation evidence and pre-release quality events contain sensitive faculty
evaluations. Enforcing tenant and assignment filters directly in database queries prevents IDOR
leaks even if a route handler is called directly.

### IV. Immutable Audit Trail & File Security

- Every state-changing operation—including authentication events, user and hierarchy changes, event
  creation/visibility toggles/closing, document version uploads, reviewer assignments, workflow
  status transitions, review notes, and final approvals—MUST record an entry in an append-only
  `audit_logs` collection capturing actor ID, role, action key, target entity (`entityType` +
  `entityId`), sanitized before/after state snapshots, client IP, user-agent, and UTC timestamp.
- Records in `audit_logs` and historical `document_versions` MUST NEVER be mutated or deleted.
  Mongoose schema pre-hooks on `audit_logs` MUST explicitly reject all update, replace, and delete
  operations (`updateOne`, `updateMany`, `findOneAndUpdate`, `replaceOne`, `deleteOne`,
  `deleteMany`, `findOneAndDelete`).
- Uploaded files MUST be stored outside any public static web root under `server/storage/` behind a
  clean `IStorageProvider` interface. The default local-disk provider MUST compute and persist
  SHA-256 checksums, enforce server-side MIME/magic-byte and extension whitelists, and serve files
  exclusively through authenticated, RBAC-verified streaming endpoints so S3/MinIO storage can be
  swapped in without changing domain logic.

**Rationale**: Academic accreditation audits require tamper-evident chain-of-custody records for
every submission revision and administrative decision, alongside strict confidentiality for
uploaded evidence files.

### V. Extensible Modular Boundaries (Phase-2 Ready)

- Backend domain logic under `server/src/modules/` and frontend feature code under
  `client/src/features/` MUST be partitioned into cohesive, bounded domain slices: `auth`, `users`,
  `hierarchy`, `events`, `submissions`, `notes`, `dashboards`, `notifications`, `reports`, and
  `audit`.
- Cross-cutting subsystems—specifically Audit Logs, Notifications, and File Storage—MUST reference
  records polymorphically via `entityType` + `entityId`, and Event schemas MUST include optional
  standard-reference metadata hooks so Phase-2 domains (Accreditation Standards إدارة المعايير,
  Field Visits الزيارات الميدانية, and Accreditation Reports تقارير الاعتماد) integrate cleanly
  without destructive schema migrations or architectural rewrites.

**Rationale**: Decoupled feature slices and polymorphic infrastructure contracts keep Phase-1
delivery focused while preserving clean extension seams for upcoming accreditation modules.

### VI. Verification & Code Quality Gates

- Every implementation phase MUST pass `npm run typecheck`, `npm run lint`, `npm run build`, and
  `npm test` with zero errors in both `server/` and `client/` before the phase is considered
  complete.
- Automated integration test suites MUST explicitly verify:
  1. RBAC role permissions and cross-faculty / cross-reviewer query isolation (`403`/`404` on
     out-of-scope access and hidden events).
  2. Submission workflow state-machine guardrails (rejecting illegal status transitions).
  3. Immutability enforcement on `audit_logs` and `document_versions`.

**Rationale**: Continuous type, build, and integration-test gates catch regressions in security
scoping, shared contracts, and workflow integrity before changes merge.

## Visual Identity & Design System Authority

- `DESIGN.md` at the repository root is the authoritative single source of truth for all UI,
  branding, color tokens, typography scales, component anatomy, and responsive layout decisions.
- Contributors and agents MUST NOT invent an alternate visual identity and MUST NOT modify,
  overwrite, or regenerate `DESIGN.md`. Whenever any specification, plan, task, or prompt conflicts
  with `DESIGN.md` on a visual or UI matter, `DESIGN.md` prevails unconditionally.
- All UI implementations MUST adhere to `DESIGN.md` mandates, including:
  - **Institutional Palette**: Deep navy (`#122f4a`), warm academic gold (`#c9a227` paired
    exclusively with dark `#0c2236` foreground text/icons—never white on gold), cool-gray canvas
    (`#f4f6f9`), crisp white cards (`#ffffff`), and zero dark-mode toggles.
  - **Strict Logo Asset Policy**: Reference `client/src/assets/mnu-logo.png` only; if absent or
    unreachable at runtime, render an empty layout slot with zero invented SVGs, icons, or
    monograms.
  - **Responsive Shell & Viewport Parity**: Desktop Navy Top Bar (`>= 1024px`) and Mobile Compact
    Header + Mobile Bottom Dock with Gold Active Pill (`< 1024px`). Every screen, modal, table/card
    view, and chart MUST pass verification at `1440×900`, `390×844`, and `360×740` with zero
    horizontal overflow (`scrollWidth <= clientWidth`) and minimum `44×44px` mobile touch targets.

## Development Workflow & Architectural Constraints

- **Shared-First Contract Changes**: Any new or modified API payload, enum, workflow status, RBAC
  permission, or validation rule MUST first be defined in `shared/` with Arabic validation messages
  before updating `server/` handlers or `client/` forms and queries.
- **Root `npm` Workspaces Management**: A single `npm install` at the repository root installs and
  hoists dependencies across `shared/`, `server/`, and `client/` via root `package.json`
  workspaces; both `client/` and `server/` MUST import shared code solely via `@qms/shared` (never
  relative `../../shared` paths), and non-`npm` workspace managers (`pnpm-workspace.yaml`, Yarn
  workspaces, Turborepo/Nx `apps/*` layouts) are prohibited.
- **Defense-in-Depth Query Helpers**: Repository/service queries in `server/src/modules/` MUST
  accept the authenticated actor context and apply mandatory scope filters (`facultyId`,
  `assignedReviewerId`, `isVisibleToUnits`) by construction rather than relying on caller-supplied
  query parameters.

## Governance

- **Supremacy**: This Constitution supersedes all ad-hoc conventions, templates, and implementation
  shortcuts across the repository, working in tandem with `DESIGN.md` for visual governance.
- **Amendment Procedure**: Any amendment to this Constitution requires (1) a documented rationale
  identifying the affected principles, (2) an impact assessment covering `shared/`, `server/`, and
  `client/`, (3) explicit approval by the project owner, and (4) a migration plan if existing code
  or specifications are affected.
- **Versioning Policy**: `CONSTITUTION_VERSION` follows Semantic Versioning (`MAJOR.MINOR.PATCH`):
  - `MAJOR`: Backward-incompatible removal or redefinition of a Core Principle or security mandate.
  - `MINOR`: Addition of a new Core Principle, governance section, or materially expanded mandate.
  - `PATCH`: Wording clarifications, formatting refinements, or typo fixes with no semantic change.
- **Compliance Review**: Every feature specification (`/speckit-specify`), implementation plan
  (`/speckit-plan`), task list (`/speckit-tasks`), pull request, and code review MUST verify
  compliance with Principles I–VI and `DESIGN.md`. Unjustified deviations block phase completion.

**Version**: 2.0.0 | **Ratified**: 2026-11-28 | **Last Amended**: 2026-11-28
