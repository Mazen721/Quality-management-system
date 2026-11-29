# Implementation Plan: Quality & Academic Accreditation Communication Management Platform — Phase 1 Master Plan

**Branch**: `001-qms-accreditation-platform` | **Date**: 2026-11-28 | **Spec**: [spec.md](./spec.md)

**Input**: Master Phase 1 feature specification from `specs/001-qms-accreditation-platform/spec.md`, [constitution.md](../../.specify/memory/constitution.md), and [DESIGN.md](../../DESIGN.md)

---

## Summary

Deliver the unified Phase 1 **Quality & Academic Accreditation Communication Management Platform (منصة إدارة التواصل والجودة والاعتماد الأكاديمي)** for Mansoura National University as a strict TypeScript MERN monorepo managed via native `npm` workspaces from a single root `package.json` (`shared/` as `@qms/shared`, `server/`, and `client/`). The platform digitizes the full institutional quality-assurance lifecycle—Organizational Hierarchy & 4-Role Provisioning, Multi-Target Document Upload Events (`4` scopes, `ظاهر`/`غير ظاهر` staging, manual closure), Private Versioned File Uploads (`PDF`/`DOCX`/`XLSX` `<= 25 MB` with SHA-256 checksums), Reviewer Routing & 8-Status Workflow State Machine with Two-Way Contextual Notes, 3-Tier Real-Time Aggregation Dashboards (`الجامعة` / `الكلية` / `البرنامج`), Dual-Channel Notifications (Socket.io + Nodemailer), Arabic RTL `Excel` & `Cairo`-shaped `PDF` Exports, and a tamper-evident Immutable Audit Trail—deployed with `client/` on Vercel and `server/` on Railway.

---

## Technical Context

**Language/Version**: TypeScript `5.6+` (`strict: true`, `noImplicitAny: true`, zero `any`) on Node.js `>= 20.11 LTS` (`npm >= 10` workspaces)

**Primary Dependencies**:
- **Root Workspace (`package.json`)**: `typescript`, `railway` (`devDependencies` for `.railway/railway.ts` IaC)
- **`@qms/shared` (`shared/`)**: `zod` (Arabic validation schemas, domain enums, 8-status transition matrix, RBAC permission maps, DTO types; ESM `"type": "module"` compiled with `"module": "NodeNext"`)
- **`server/`**: `express`, `mongoose`, `socket.io`, `multer`, `file-type`, `bcryptjs`, `jsonwebtoken`, `cookie-parser`, `cors`, `helmet`, `express-rate-limit`, `nodemailer`, `exceljs`, `puppeteer-core` + `@sparticuz/chromium`, `@fontsource/cairo` (offline-bundled `Cairo` `.woff2` weights embedded as base64 `@font-face` in HTML-to-PDF renderer + warm browser reuse; ESM `"type": "module"` with `"module": "NodeNext"`)
- **`client/`**: `react`, `react-dom`, `vite`, `react-router-dom`, `@tanstack/react-query`, `socket.io-client`, `tailwindcss` (logical RTL utilities), `@radix-ui/*` / `shadcn/ui` (`DirectionProvider dir="rtl"`), `@fontsource-variable/cairo`, `recharts`, `lucide-react`

**Storage**:
- **Primary Database**: MongoDB `7.0+` via Mongoose (`9` collections with strict indexes, optimistic concurrency, and immutable pre-hooks on `audit_logs` & `document_versions`)
- **Document Storage**: `IStorageProvider` abstraction backed by `LocalDiskStorageProvider` writing outside public web roots (`server/storage/` locally; persistent Railway Volume `/data/storage` in production)

**Testing**: `vitest` + `supertest` + `mongodb-memory-server` in `server/`; `vitest` + `@testing-library/react` in `client/`; pure unit tests in `@qms/shared`

**Target Platform**: Web application (Desktop `1440×900` + Mobile `390×844` & `360×740` responsive parity per `DESIGN.md`); `client` deployed to Vercel CDN, `server` deployed to Railway Linux container

**Project Type**: Full-stack TypeScript MERN web application (`npm` workspaces: `shared`, `server`, `client`)

**Performance Goals**:
- Live dashboard & notification updates delivered within `< 5s` of workflow mutations via Socket.io + TanStack Query invalidation (`SC-006`)
- Filtered RTL `Excel` and `Cairo`-shaped `PDF` exports up to `500` Submissions generated within `< 10s` (`SC-007`)
- Event scope expansion across active Faculties/Programs completed atomically in `< 2s` (`SC-001`)

**Constraints**:
- **100% Formal Modern Standard Arabic (`RTL`)**: Zero English UI copy across screens, validation errors, API `messageAr`, emails, `.xlsx`, and `.pdf` (`Principle I`)
- **Offline/Intranet Typography**: Bundled local `Cairo` `.woff2`/`.ttf` assets (`letter-spacing: 0`, `tabular-nums`, `.bidi-ltr` isolation); zero external Google Fonts CDN dependency
- **`DESIGN.md` Visual Supremacy**: Exact `#122f4a` navy / `#c9a227` gold (`#0c2236` text on gold) / `#f4f6f9` canvas palette, empty-slot fallback if `client/src/assets/mnu-logo.png` is missing, zero dark mode, zero horizontal overflow across `1440×900`, `390×844`, and `360×740`
- **Workspace Import Rule**: `client/` and `server/` MUST import shared contracts strictly via `@qms/shared`—never via relative paths such as `../../shared`

**Scale/Scope**: University-wide deployment (~10–25 Faculties, ~40–150 Academic Programs, ~100–500 institutional staff accounts, thousands of versioned accreditation documents and tens of thousands of append-only audit entries per academic year)

---

## Constitution Check

*GATE: Evaluated before Phase 0 research and re-verified after Phase 1 design (`data-model.md`, `contracts/`, `quickstart.md`).*

| Principle / Governance Gate | Status | Verification in Design Artifacts |
| :--- | :--- | :--- |
| **I. Arabic-Only RTL & Cairo Typography First** | **PASS** | `<html lang="ar" dir="rtl">` + Radix `DirectionProvider`; bundled `@fontsource-variable/cairo` + local `.woff2` for PDF; logical CSS utilities; 100% Arabic `messageAr` in `contracts/rest-api.md` & `@qms/shared` Zod schemas. |
| **II. Strict TypeScript MERN (`npm` Workspaces)** | **PASS** | Root `package.json` with `"workspaces": ["shared", "server", "client"]`; `@qms/shared` package imports only (zero `../../shared`, zero `pnpm`/Yarn/`apps/*`); `strict: true` & `noImplicitAny: true` across all three workspaces. |
| **III. 4-Role RBAC & Tenant/Scope Isolation** | **PASS** | Enforced at both Express middleware AND Mongoose query helpers (`facultyId` always stored on `submissions`, `assignedReviewerId` filter for `REVIEWER`, `isVisibleToUnits: true` filter hiding staged Events from units & reviewers). |
| **IV. Immutable Audit Trail & File Security** | **PASS** | `audit_logs` & `document_versions` enforce Mongoose `pre` hooks blocking all update/replace/delete methods; `LocalDiskStorageProvider` stores files outside public static roots with magic-byte checks, SHA-256 checksums, and RBAC streaming downloads. |
| **V. Extensible Modular Boundaries (Phase-2 Ready)** | **PASS** | 10 bounded domain slices in `server/src/modules/*` & `client/src/features/*`; polymorphic `entityType` + `entityId` on `audit_logs` & `notifications`; optional `standardRef` hook on `events`. |
| **VI. Verification & Code Quality Gates** | **PASS** | Root and workspace `typecheck`, `lint`, `build`, and `test` scripts + Supertest/Vitest integration tests covering RBAC isolation, 8-status transitions, and audit immutability. |
| **Visual Identity Authority (`DESIGN.md`)** | **PASS** | `DESIGN.md` untouched and treated as supreme UI spec: 10-token `.status-badge` mapping (`data-model.md` §4), Desktop Navy Top Bar + Mobile Bottom Dock with gold active pill, `mnu-logo.png` empty-slot fallback, and `1440×900` / `390×844` / `360×740` checks. |

---

## Project Structure

### Documentation (this feature)

```text
specs/001-qms-accreditation-platform/
├── plan.md                      # This file (/speckit-plan output)
├── research.md                  # Phase 0 architectural & stack decisions
├── data-model.md                # Phase 1 Mongoose schemas, indexes & state machine
├── quickstart.md                # Phase 1 workspace setup, validation & cloud deployment guide
├── contracts/
│   ├── rest-api.md              # REST endpoint & RBAC scoping specification
│   └── socket-events.md         # Socket.io JWT handshake & room invalidation contract
└── tasks.md                     # Phase 2 output (/speckit-tasks command - NOT created here)
```

### Source Code (repository root)

```text
package.json                     # Root npm workspaces: ["shared", "server", "client"], devDep `railway`, unified scripts
package-lock.json                # Single root lockfile generated via `npm install`
tsconfig.base.json               # Shared strict TypeScript compiler baseline (`strict: true`, `noImplicitAny: true`)
.railway/                        # Railway Infrastructure-as-Code (`railway.ts` + isolated `tsconfig.json`)
DESIGN.md                        # Read-only authoritative visual identity specification

shared/                          # Workspace package: `@qms/shared` (`"type": "module"`)
├── package.json                 # `"name": "@qms/shared"`, exports `./dist/index.js` + `./dist/index.d.ts`
├── tsconfig.json                # Extends base with `"module": "NodeNext"`, `"moduleResolution": "NodeNext"`
└── src/
    ├── index.ts                 # Public barrel export (sole import entry for client & server)
    ├── enums/                   # UserRole, EventPriority, EventScope, SubmissionStatus, AllowedFileFormat, etc.
    ├── constants/               # Formal Arabic labels, status badge token maps, category presets, error codes
    ├── permissions/             # 4-role RBAC capability matrix & pure 8-status transition validator
    ├── schemas/                 # Canonical Zod request/response schemas with Arabic validation messages
    └── __tests__/               # Unit tests for state machine & Zod contract invariants

server/                          # Workspace package: `server` (`"type": "module"`, Express + Mongoose + Socket.io)
├── package.json                 # Depends on `"@qms/shared": "*"`, `"@fontsource/cairo"`
├── tsconfig.json                # Extends base with `"module": "NodeNext"`, `"moduleResolution": "NodeNext"`
├── .env.example
├── storage/                     # Gitignored local private upload root (`<YYYY>/<eventId>/<submissionId>/...`)
└── src/
    ├── index.ts                 # HTTP + Socket.io bootstrap & graceful shutdown
    ├── app.ts                   # Express app (`trust proxy`, CORS, Helmet, cookies, routes, Arabic error handler)
    ├── config/                  # Validated env config, MongoDB connection, bundled Cairo font asset paths
    ├── middlewares/             # `authenticateJwt`, `requireRoles`, `scopeContext`, `uploadMiddleware`, `errorHandler`
    ├── providers/
    │   ├── storage/             # `IStorageProvider` + `LocalDiskStorageProvider` + magic-byte & SHA-256 verifier
    │   ├── mail/                # `IMailProvider` + `NodemailerProvider` + RTL Cairo HTML email templates
    │   └── socket/              # Socket.io server registry, JWT room joiner & scoped invalidation emitter
    ├── modules/
    │   ├── auth/                # Login, refresh rotation, logout, `/me`, self-service password change
    │   ├── users/               # Admin user CRUD, role/faculty validation, session revocation & reviewer handoff
    │   ├── hierarchy/           # `Faculty` & `Program` models, CRUD, soft-deactivation & draft-slot sync trigger
    │   ├── events/              # `Event` model, 4-scope slot expansion, visibility gate, manual `sync-targets` & lock
    │   ├── submissions/         # `Submission` & `DocumentVersion` models, uploads, downloads, routing & state machine
    │   ├── notes/               # `SubmissionNote` model & chronological two-way timeline service
    │   ├── dashboards/          # 3-tier MongoDB aggregation pipelines (University, Faculty, Program)
    │   ├── notifications/       # `Notification` model, unread counters & dual-channel orchestrator
    │   ├── reports/             # `ExcelJS` RTL `.xlsx` builder & Puppeteer/Chromium `Cairo` `.pdf` renderer
    │   └── audit/               # Append-only `AuditLog` model (immutable pre-hooks), service & export handlers
    ├── seeds/                   # Idempotent institutional seed script (`Faculties`, `Programs`, 4-role demo users)
    └── __tests__/               # Vitest + Supertest + mongodb-memory-server integration & security test suites

client/                          # Workspace package: `client` (`"type": "module"`, Vite + React + RTL Tailwind + shadcn/ui)
├── package.json                 # Depends on `"@qms/shared": "*"`
├── tsconfig.json                # Extends base with `"module": "ESNext"`, `"moduleResolution": "Bundler"`
├── vite.config.ts               # Vite config (`optimizeDeps: { include: ['@qms/shared'] }`) resolving `@qms/shared` in HMR & build
├── vercel.json                  # Workspace build commands (`cd .. && npm ci`, build shared + client) + SPA rewrites
├── .env.example
├── index.html                   # `<html lang="ar" dir="rtl">`
└── src/
    ├── main.tsx                 # App root wrapped in Radix `DirectionProvider dir="rtl"`, QueryClient & Auth/Socket
    ├── assets/
    │   └── mnu-logo.png         # Canonical university logo (with strict empty-slot `onError` wrapper per DESIGN.md)
    ├── styles/
    │   └── globals.css          # Bundled `@fontsource-variable/cairo`, DESIGN.md `:root` CSS tokens & `.bidi-ltr`
    ├── layouts/                 # Desktop Navy Top Bar (`>=1024px`) + Mobile Header & Gold-Pill Bottom Dock (`<1024px`)
    ├── components/
    │   ├── ui/                  # RTL-adapted shadcn/ui primitives (logical properties, `44px` mobile touch targets)
    │   └── shared/              # `BrandLogoSlot`, `StatusBadge` (10-token matrix), `BidiText`, `ResponsiveDataTable`,
    │                            # `FileUploadDropzone`, `VersionListCard`, `AuditTimeline`
    ├── lib/                     # Axios/fetch API client (silent token refresh), Socket.io hook, RBAC route guards
    ├── features/
    │   ├── auth/                # RTL login card & password change dialog
    │   ├── users/               # System Admin user provisioning, activation & password reset screens
    │   ├── hierarchy/           # System Admin Faculties & Academic Programs management
    │   ├── events/              # Center Event form, visibility/closure controls & `تحديث الجهات المستهدفة` action
    │   ├── submissions/         # Unit upload workspace, Reviewer queue, Center routing & Final Approval detail view
    │   ├── notes/               # Two-way contextual notes composer & chronological timeline view
    │   ├── dashboards/          # Level-1 University, Level-2 Faculty, and Level-3 Program Recharts dashboards
    │   ├── notifications/       # Top-bar unread bell popover & full notification center
    │   ├── reports/             # Scoped filter bar & `.xlsx` / `.pdf` export triggers
    │   └── audit/               # Read-only searchable Audit Trail explorer & export screen
    └── __tests__/               # Vitest + Testing Library component, RTL badge & role-guard tests
```

**Structure Decision**: Adopted the classic three-folder root layout (`shared/`, `server/`, `client/`) wired via native `npm` workspaces in root `package.json`. Shared enums, Arabic labels, state-machine rules, and Zod schemas are authored once in `@qms/shared` and imported by package name (`@qms/shared`) in both `server` and `client`—never via relative cross-directory paths.

---

## Deployment & Cross-Origin Infrastructure Architecture

### 1. Root `npm` Workspaces Build Graph
- Install once at repository root: `npm install` (or `npm ci` in CI/cloud builds).
- `@qms/shared` compiles first (`npm run build --workspace=@qms/shared`), emitting `shared/dist/index.js` + `shared/dist/index.d.ts` consumed by `server` and `client`.

### 2. Frontend on Vercel (`client/` Workspace)
- **Vercel Project Configuration** (mirrored in `client/vercel.json`):
  - `Root Directory`: `client` *(with Vercel's default "Include source files outside of the Root Directory in the Build Step" kept enabled)*
  - `Install Command`: `cd .. && npm ci`
  - `Build Command`: `cd .. && npm run build --workspace=@qms/shared && npm run build --workspace=client`
  - `Output Directory`: `dist`
  - SPA Rewrite: `{"source": "/(.*)", "destination": "/index.html"}`
- **Vercel Environment Variables**: `VITE_API_URL=https://<railway-domain>/api`, `VITE_SOCKET_URL=https://<railway-domain>`.

### 3. Backend on Railway (`server/` Workspace)
- **Railway Service Configuration** (deployed from repository root `/`; configured in Railway Service Settings or `.railway/railway.ts` IaC since Railway deprecates legacy `railway.toml` on `2026-12-01`):
  - `Build Command`: `npm ci && npm run build --workspace=@qms/shared && npm run build --workspace=server`
  - `Start Command`: `npm run start --workspace=server`
  - `Healthcheck Path`: `/api/health`
  - `Persistent Volume`: Mount at `/data/storage` with `STORAGE_LOCAL_DIR=/data/storage`
- **Cross-Origin Production Middleware**:
  - `app.set('trust proxy', 1)` so Express recognizes HTTPS behind Railway's reverse proxy.
  - `cors({ origin: process.env.CLIENT_URL, credentials: true })` matching the exact Vercel origin.
  - Refresh cookie attributes: `httpOnly: true`, `secure: NODE_ENV === 'production'`, `sameSite: NODE_ENV === 'production' ? 'none' : 'lax'`, `path: '/api/auth'`.

---

## Phased Engineering Roadmap (Phases 1–7)

Downstream task generation (`/speckit-tasks`) MUST follow this sequential 7-phase build order:

1. **Phase 1 — Workspace Foundation, `@qms/shared` Contracts, RTL `Cairo` Shell & Cloud Config**:
   - Root `package.json` (`workspaces: ["shared", "server", "client"]`), `tsconfig.base.json`, ESLint/Vitest setup.
   - Complete `@qms/shared` package (enums, Arabic constants, 8-status transition matrix, RBAC maps, Zod schemas + unit tests).
   - Express `/api/health` scaffold (`server/`), Vite + RTL `Cairo` + `DESIGN.md` CSS tokens + Responsive Navy Top Bar / Mobile Gold-Pill Bottom Dock shell (`client/`), `.env.example` files, and `client/vercel.json`.
2. **Phase 2 — Authentication, 4-Role RBAC, Immutable Audit Service & Organizational Hierarchy (`Domain A`)**:
   - Append-only `AuditLog` model (with Mongoose update/delete blocking pre-hooks) and `AuditService`.
   - JWT Access + Rotating HTTP-Only Refresh Cookie auth, immediate `tokenVersion` session revocation, 4-role RBAC middlewares, and `ENABLE_DEMO_LOGIN=true`-gated showcase demo login (`GET /api/auth/demo-accounts`, `POST /api/auth/demo-login`, and RTL login-page quick-login role buttons returning `404` / staying hidden when disabled).
   - `Faculty`, `Program`, and `User` CRUD with historical soft-deactivation guards (`FR-013`), System Admin UI screens, and idempotent institutional seed script (`npm run seed --workspace=server`).
3. **Phase 3 — Document Upload Events, 4-Scope Target Expansion, Visibility Gate & Manual Closure (`Domain B`)**:
   - `Event` & `Submission` models (`facultyId` always denormalized), atomic 4-scope target expansion, `غير ظاهر` auto-sync vs `ظاهر` manual opt-in `تحديث الجهات المستهدفة` (`FR-018`), visibility query gating (`FR-006`), manual closure/reopening (`FR-019`), and Center/Unit Event UI views.
4. **Phase 4 — Versioned Uploads, Reviewer Routing, 8-Status State Machine, Two-Way Notes & Final Approval (`Domains C & D`)**:
   - `LocalDiskStorageProvider` under `server/storage/`, `PDF`/`DOCX`/`XLSX` magic-byte & `1–25 MB` validation, SHA-256 checksums, immutable `DocumentVersion` records (`v1..vN`), and RBAC streaming downloads.
   - Reviewer assignment (`تحت المراجعة`), inactive-reviewer reassignment flag (`مراجع غير نشط — يتطلب إعادة التوجيه`), `@qms/shared` state-machine enforcement (direct Center triage, Reviewer `تمت المراجعة` gate before Center `معتمد نهائياً`, mandatory notes, iterative `v2+` default-reviewer loop, controlled Center recovery), chronological `SubmissionNote` timeline, and responsive upload/version/timeline UI components (`DESIGN.md` §8.2–§8.6).
5. **Phase 5 — Real-Time Socket.io Notifications & Non-Blocking Arabic SMTP Emails (`Domain F — Part 1`)**:
   - Authenticated Socket.io server (`user:*`, `role:*`, `faculty:*` rooms), `Notification` model, 8-trigger orchestrator (suppressed when `isVisibleToUnits=false`), `NodemailerProvider` with RTL `Cairo` HTML templates, top-bar unread counter badge, toast alerts, and live TanStack Query invalidation (`< 5s`).
6. **Phase 6 — 3-Tier Aggregation Dashboards, `Excel`/`PDF` Cairo Exports & Audit Trail Explorer (`Domains E & F — Part 2`)**:
   - MongoDB aggregation endpoints and Recharts UI views for Level-1 University (`مقارنة الكليات`), Level-2 Faculty (`مقارنة البرامج`), and Level-3 Program (`مصفوفة وثائق البرنامج`) dashboards (`DESIGN.md` §8.7).
   - Scoped `ExcelJS` RTL `.xlsx` and Puppeteer/Chromium bundled-`Cairo` `.pdf` executive report generators (`<= 500` rows in `< 10s`), plus read-only searchable Audit Trail UI & export.
7. **Phase 7 — Security Hardening, Automated Integration Tests & Mandatory `DESIGN.md` Viewport Verification**:
   - Rate limiting, Helmet headers, optimistic concurrency (`409`) handling, and comprehensive Supertest/Vitest integration tests covering 4-role cross-tenant isolation, illegal state-machine transitions, and `audit_logs`/`document_versions` immutability.
   - Full `DESIGN.md` §9 screen-by-screen responsive verification at `1440×900`, `390×844`, and `360×740` (zero horizontal overflow, `44×44px` tap targets, empty logo slot fallback) and passing `typecheck`, `lint`, `build`, and `test` gates across all workspaces.

---

## Complexity Tracking

> **Zero Constitution Check violations — all architectural choices conform directly to Constitution v2.0.0 and `DESIGN.md`.**

| Item | Rationale | Simpler Alternative Rejected Because |
| :--- | :--- | :--- |
| `IStorageProvider` & `IMailProvider` interfaces | Required by Constitution Principle IV & `spec.md` non-blocking email rule (`server/src/providers/`) | Direct `fs` / inline `nodemailer` calls couple domain services to local disk and external SMTP availability |
