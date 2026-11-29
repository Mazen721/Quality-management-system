# Phase 0 Research: Quality & Academic Accreditation Communication Management Platform

**Feature**: `001-qms-accreditation-platform`
**Date**: 2026-11-28
**Status**: Complete — All technical decisions resolved

---

## 1. Monorepo & Shared Contract Packaging (`npm` Workspaces + `@qms/shared`)

- **Decision**: Use native `npm` workspaces declared in a single root `package.json` (`"workspaces": ["shared", "server", "client"]`) with `shared/` published internally as `"name": "@qms/shared"`. Both `server/` and `client/` declare `"@qms/shared": "*"` in their `dependencies` and import exclusively from `@qms/shared` (barrel + subpath exports compiled to `shared/dist/` via `tsc` with `"type": "module"`, `"module": "NodeNext"`, `"moduleResolution": "NodeNext"`, and explicit `.js` internal relative specifiers; `client/` uses `"moduleResolution": "Bundler"` with `optimizeDeps: { include: ['@qms/shared'] }` in `vite.config.ts`), never via relative paths (`../../shared`).
- **Rationale**:
  - A single `npm install` at the repository root installs and deduplicates dependencies across all three packages into a deterministic root `package-lock.json`.
  - Compiling `@qms/shared` (`npm run build --workspace=@qms/shared`) produces standard ESM `.js` + `.d.ts` declarations in `shared/dist/`, working identically in Node.js production (`server/dist`), `tsx` watch mode, Vite production builds (`client/dist`), and Vitest test suites without fragile `tsc-alias` path-rewriting hacks.
  - Matches the project owner's proven Student Projects Platform pattern for Vercel (`client` workspace) + Railway (`server` workspace) deployments while complying with Constitution Principle II (no `pnpm`, Yarn, or `apps/*`/`packages/*` nesting).
- **Alternatives Considered**:
  - *Three unlinked folders with `../shared/*` TS path aliases*: Rejected per explicit owner architecture directive; requires duplicate installs (`3 × npm install`) and fragile post-compile alias rewriting in Node ESM.
  - *`pnpm` workspaces or Turborepo*: Rejected per Constitution Principle II prohibiting non-`npm` workspace managers.

---

## 2. Authentication, Session Revocation & Cross-Origin Cookie Strategy

- **Decision**: Implement dual-token authentication using:
  1. Short-lived **JWT Access Token** (`15m`, signed with `JWT_ACCESS_SECRET`), returned in JSON login/refresh responses, stored in client memory, and sent via `Authorization: Bearer <token>` on API requests and `socket.handshake.auth.token` on Socket.io connections.
  2. Rotating **HTTP-Only Refresh Token Cookie** (`7d`, signed with `JWT_REFRESH_SECRET` + `tokenVersion` and SHA-256 `refreshTokenHash` stored on the `User` document).
  - Cookie attributes: `httpOnly: true`, `secure: process.env.NODE_ENV === 'production'`, `sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax'`, `path: '/api/auth'`.
  - Express configured with `app.set('trust proxy', 1)` and strict `cors({ origin: process.env.CLIENT_URL, credentials: true })`.
  - Immediate session invalidation (`FR-010`): Incrementing `user.tokenVersion` + clearing `refreshTokenHash` + checking `user.isActive && user.tokenVersion === payload.tokenVersion` in auth middleware (and disconnecting active `user:<id>` sockets) revokes access immediately when `SYSTEM_ADMIN` deactivates an account or resets a password.
- **Rationale**:
  - Deploying `client/` on Vercel (`*.vercel.app`) and `server/` on Railway (`*.up.railway.app`) places frontend and API on distinct registrable domains; `SameSite=None; Secure` + `trust proxy = 1` is required for cross-origin HTTP-only refresh cookies over HTTPS, while `SameSite=Lax` works seamlessly over `http://localhost` during local development.
  - Checking `isActive` and `tokenVersion` on authenticated requests guarantees zero lingering access window after account deactivation without needing an external Redis dependency.
- **Alternatives Considered**:
  - *Storing long-lived JWTs in `localStorage`*: Rejected due to XSS token-theft exposure on institutional workstations.
  - *Stateful `express-session` (`connect-mongo`) cookies on every route*: Rejected because Socket.io handshakes and cross-origin CSRF protection are cleaner with Bearer access tokens + path-scoped `/api/auth` refresh cookies.

---

## 3. Private File Storage, OOXML/PDF Magic-Byte Verification & Railway Persistence

- **Decision**: Place file persistence behind `IStorageProvider` (`putStream`, `openReadStream`, `stat`, `exists`) in `server/src/providers/storage/`, implemented in Phase 1 by `LocalDiskStorageProvider` writing to `${STORAGE_LOCAL_DIR}/<YYYY>/<eventId>/<submissionId>/v<versionNumber>_<uuid>.<ext>` (defaulting locally to `server/storage/`, gitignored, and mounted to a persistent Railway Volume `/data/storage` in production).
  - Upload pipeline (`Multer` with strict `25 MB` byte ceiling -> verification -> atomic move):
    1. Reject immediately if size exceeds `Math.min(25, event.maxFileSizeMb) * 1024 * 1024`.
    2. Inspect magic bytes (`file-type` + lightweight ZIP central-directory header check for OOXML):
       - `PDF`: `%PDF-` header (`application/pdf`).
       - `DOCX`: PKZIP container containing `[Content_Types].xml` and `word/` entry (`application/vnd.openxmlformats-officedocument.wordprocessingml.document`).
       - `XLSX`: PKZIP container containing `[Content_Types].xml` and `xl/` entry (`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`).
    3. Verify detected format is included in `event.allowedFormats` (`['PDF' | 'DOCX' | 'XLSX']`).
    4. Compute `sha256Checksum` (`crypto.createHash('sha256')`) during stream write and persist immutably in `document_versions`.
    5. Serve downloads/previews (`inline` for PDF preview, `attachment` with RFC 5987 UTF-8 `filename*` encoding for Arabic filenames) solely through RBAC-guarded `/api/submissions/:submissionId/versions/:versionNumber/download`.
- **Rationale**:
  - Prevents renamed-executable spoofing (e.g., `.exe` or arbitrary `.zip` renamed to `.docx`).
  - Railway container filesystems are ephemeral across redeploys unless backed by a Volume; parameterizing `STORAGE_LOCAL_DIR=/data/storage` preserves uploaded accreditation versions across deployments while keeping S3/MinIO a zero-business-logic swap later.
- **Alternatives Considered**:
  - *Relying on browser-supplied `file.mimetype` or extension alone*: Rejected as trivially spoofable.
  - *Storing binary files as MongoDB GridFS blobs*: Rejected because streaming up to `25 MB` files directly from disk/object storage keeps MongoDB working-set RAM lean for aggregations.

---

## 4. Offline-Capable Arabic RTL `PDF` & `Excel` Report Generation

- **Decision**:
  - **PDF Exports**: Render dedicated semantic `<html lang="ar" dir="rtl">` report templates styled with `DESIGN.md` tokens (`#122f4a` navy header, `#c9a227` gold rule, `.status-badge` pills, `.bidi-ltr` codes, `tabular-nums`, and resolving `../client/src/assets/mnu-logo.png` from repo root with strict empty-slot fallback if absent) and locally embedded base64 `@font-face` `Cairo` `.woff2` weights (`400, 600, 700, 800` read directly from `@fontsource/cairo` in `server/package.json`), converted to A4 landscape/portrait PDF via a warm singleton `puppeteer-core` + `@sparticuz/chromium` instance in Linux production (with automatic local Chromium/Edge/Chrome detection in Windows/macOS development).
  - **Excel Exports**: Generate `.xlsx` buffers via `exceljs` with `worksheet.views = [{ rightToLeft: true }]`, frozen header row in `#122F4A` with white `Cairo` bold text, status-tinted cells, auto-sized RTL columns, and Arabic summary KPI block.
- **Rationale**:
  - Low-level PDF builders (`pdfkit`, `jspdf`) lack full HarfBuzz OpenType Arabic GSUB/GPOS contextual glyph shaping and BiDi reordering, resulting in disconnected or reversed Arabic letters when mixed with `.bidi-ltr` codes (`v2`, `QMS-01`). Headless Chromium shapes Arabic + `Cairo` identically to the browser UI with zero external CDN requests.
  - `@sparticuz/chromium` bundles self-contained Linux Chromium binaries compatible with serverless/container environments like Railway without requiring custom OS `apt-get` layers.
- **Alternatives Considered**:
  - *`pdfkit` / `jspdf` with manual `arabic-persian-reshaper`*: Rejected due to broken BiDi table wrapping, missing variable-weight `Cairo` GPOS kerning, and fragile multi-line cell pagination.
  - *Client-side `window.print()` only*: Rejected because `FR-036` and `SC-007` require downloadable server-verified `.pdf` and `.xlsx` files up to 500 rows within 10 seconds.

---

## 5. Real-Time Socket.io Room Topology & Non-Blocking SMTP Delivery

- **Decision**:
  - Attach `Socket.io` to the HTTP server with CORS restricted to `CLIENT_URL`. Authenticate handshakes via JWT Access Token, verify `user.isActive`, and join rooms:
    - `user:<userId>` (personal targeted alerts: reviewer assignment, note replies, deactivation kick)
    - `role:<role>` (e.g., `role:CENTER_ADMIN` for live University dashboard counters & incoming uploads)
    - `faculty:<facultyId>` (only for `FACULTY_UNIT_DIRECTOR`, for live Faculty/Program dashboard invalidation & published Event broadcasts)
  - Emit both `notification:new` (drives toast + unread badge increment) and `Invalidate` domain hints (`dashboard:invalidate`, `submission:updated`, `event:updated`) consumed by TanStack Query `queryClient.invalidateQueries(...)` so open dashboards update within `< 5s` (`SC-006`).
  - Wrap `Nodemailer` behind `IMailProvider` (`NodemailerProvider` when `SMTP_ENABLED=true`, `NoopLogMailProvider` when `SMTP_ENABLED=false`). Dispatch emails asynchronously *after* DB commit + Audit Log write; catch SMTP errors and update `Notification.emailStatus = 'FAILED'` + `emailError` without failing the HTTP response.
- **Rationale**:
  - Combining lightweight Socket.io invalidation signals with TanStack Query re-fetching guarantees RBAC query filters (`FR-004`–`FR-006`) are always re-evaluated on the server rather than pushing raw unfiltered payloads over WebSockets.
  - Non-blocking email dispatch satisfies the `Email Delivery Outage` edge case in `spec.md`.
- **Alternatives Considered**:
  - *Short-interval HTTP polling (`refetchInterval: 3000`)*: Rejected due to unnecessary load on MongoDB aggregation pipelines across idle tabs.

---

## 6. Concurrency Control, Idempotent Scope Expansion & Immutable Audit Pre-Hooks

- **Decision**:
  - Enforce a compound unique index on `submissions`: `{ eventId: 1, targetType: 1, facultyId: 1, programId: 1 }` (`unique: true`), making both initial scope expansion (`FR-015`) and manual `تحديث الجهات المستهدفة` sync (`FR-018`) strictly idempotent via `bulkWrite` `$setOnInsert`.
  - Enable `optimisticConcurrency: true` on `Submission` and `Event` schemas (or explicit `expectedVersion` / current-status CAS check in `findOneAndUpdate({ _id, status: expectedCurrentStatus })`) returning HTTP `409 Conflict` with Arabic message (`تغيرت حالة التسليم للتو من مستخدم آخر، يرجى تحديث الصفحة`) on race conditions.
  - Enforce `audit_logs` and `document_versions` immutability via Mongoose schema pre-hooks (`updateOne`, `updateMany`, `findOneAndUpdate`, `replaceOne`, `deleteOne`, `deleteMany`, `findOneAndDelete`) throwing an explicit `ImmutableRecordError`, verified by automated integration tests (`Principle IV` & `Principle VI`).
- **Rationale**:
  - Atomic compare-and-swap transitions (`{ _id, status: currentStatus }`) guarantee two concurrent clicks can never skip a state-machine rule or overwrite a simultaneously uploaded version.

---

## 7. Cloud Deployment Configuration (Vercel + Railway `npm` Workspaces)

- **Decision**:
  - **Vercel (`client/` workspace)**: Set Vercel Project `Root Directory = client` and commit `client/vercel.json` containing:
    - `installCommand`: `"cd .. && npm ci"`
    - `buildCommand`: `"cd .. && npm run build --workspace=@qms/shared && npm run build --workspace=client"`
    - `outputDirectory`: `"dist"`
    - SPA fallback rewrite `/(.*) -> /index.html`.
    *(Keep Vercel's default "Include source files outside of the Root Directory in the Build Step" enabled so root `package.json`, `package-lock.json`, and `shared/` are accessible during build.)*
  - **Railway (`server/` workspace)**: Deploy from repository root (`/`). Configure service build/deploy via Railway Infrastructure-as-Code (`.railway/railway.ts`) or Railway Dashboard Service Settings (note: legacy `railway.toml` / `railway.json` stops being read by Railway on `2026-12-01` for new services):
    - **Build Command**: `npm ci && npm run build --workspace=@qms/shared && npm run build --workspace=server`
    - **Start Command**: `npm run start --workspace=server`
    - **Healthcheck Path**: `/api/health`
    - **Persistent Volume**: Mount `/data/storage` and set `STORAGE_LOCAL_DIR=/data/storage`.
- **Rationale**:
  - Executes the exact root `npm` workspaces build pipeline (`@qms/shared` -> target workspace) on both platforms while respecting Railway's `2026-12-01` Config-as-Code cutoff.
- **Alternatives Considered**:
  - *Relying solely on deprecated `railway.toml`*: Rejected as primary mechanism because Railway sunsets legacy `railway.toml` on `2026-12-01`; documenting Service Settings + `.railway/railway.ts` IaC alongside exact workspace commands ensures uninterrupted production deploys.
