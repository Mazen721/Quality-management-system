# Quickstart & Validation Guide: Quality & Academic Accreditation Communication Management Platform

**Feature**: `001-qms-accreditation-platform`
**References**: [spec.md](./spec.md) | [data-model.md](./data-model.md) | [rest-api.md](./contracts/rest-api.md) | [socket-events.md](./contracts/socket-events.md) | [DESIGN.md](../../DESIGN.md)

---

## 1. Prerequisites

- **Node.js**: `>= 20.11.0` LTS and `npm >= 10.x` (native `npm` workspaces — do **not** use `pnpm` or `yarn`)
- **MongoDB**: Local MongoDB `>= 7.0` (`mongodb://127.0.0.1:27017/mnu_qms`) or MongoDB Atlas / Railway MongoDB URI
- **Browser / Chromium**: Google Chrome or Microsoft Edge locally (used for responsive viewport checks and local Puppeteer PDF generation)

---

## 2. One-Command Workspace Installation

The repository uses a single root `package.json` with three `npm` workspaces: `shared` (`@qms/shared`), `server`, and `client`.

```bash
# Install all dependencies for shared/, server/, and client/ in one step from repo root
npm install

# Build @qms/shared TypeScript declarations & ESM bundle first
npm run build --workspace=@qms/shared
```

---

## 3. Environment Configuration (`.env.example`)

### 3.1 Backend (`server/.env` copied from `server/.env.example`)

```dotenv
NODE_ENV=development
PORT=5000
MONGODB_URI=mongodb://127.0.0.1:27017/mnu_qms

# JWT Secrets & Lifetimes
JWT_ACCESS_SECRET=replace-with-64-char-random-hex-secret
JWT_REFRESH_SECRET=replace-with-64-char-random-hex-secret
JWT_ACCESS_EXPIRES_IN=15m
JWT_REFRESH_EXPIRES_IN=7d

# CORS & Frontend Origin
CLIENT_URL=http://localhost:5173

# Showcase Quick-Login Mode (when false/omitted, demo endpoints return 404 & login buttons stay hidden)
ENABLE_DEMO_LOGIN=true

# Private Document Storage (outside public static root)
STORAGE_DRIVER=local
STORAGE_LOCAL_DIR=./storage

# SMTP Email Dispatch (set SMTP_ENABLED=false in local dev to log emails safely)
SMTP_ENABLED=false
SMTP_HOST=smtp.mnu.edu.eg
SMTP_PORT=587
SMTP_USER=qms-noreply@mnu.edu.eg
SMTP_PASS=replace-with-smtp-password
SMTP_FROM="مركز الجودة والاعتماد الأكاديمي <qms-noreply@mnu.edu.eg>"
```

### 3.2 Frontend (`client/.env` copied from `client/.env.example`)

```dotenv
VITE_API_URL=http://localhost:5000/api
VITE_SOCKET_URL=http://localhost:5000
```

---

## 4. Database Seeding & Local Development

```bash
# Seed initial Faculties, Academic Programs, and 4-role institutional demo accounts
npm run seed --workspace=server

# Terminal 1 — Start Express + Socket.io backend (http://localhost:5000)
npm run dev --workspace=server

# Terminal 2 — Start Vite RTL React frontend (http://localhost:5173)
npm run dev --workspace=client
```

### Seeded Institutional Verification Accounts (`server/src/seeds/`)
- **`SYSTEM_ADMIN` (`مسؤول النظام`)**: Manages faculties, programs, user accounts, and Audit Trail.
- **`CENTER_ADMIN` (`مدير المركز` & `نائب مدير المركز`)**: Two distinct accounts verifying identical Center permissions with distinct Arabic job titles in UI & Audit Logs (`FR-005`).
- **`FACULTY_UNIT_DIRECTOR` (`مدير وحدة الجودة بالكلية`)**: Scoped to a specific seeded Faculty (e.g., `كلية الهندسة`) and its child Academic Programs.
- **`REVIEWER` (`المراجع`)**: Two active reviewer accounts verifying assignment isolation and mid-review deactivation handoff.

---

## 5. Mandatory Quality & Verification Gates (`Constitution Principle VI`)

Every phase MUST pass all four gates across workspaces with zero errors:

```bash
# Run from repository root across @qms/shared, server, and client:
npm run typecheck
npm run lint
npm run build
npm test

# Or target individual workspaces explicitly:
npm run typecheck --workspace=@qms/shared
npm run typecheck --workspace=server && npm run lint --workspace=server && npm run build --workspace=server && npm test --workspace=server
npm run typecheck --workspace=client && npm run lint --workspace=client && npm run build --workspace=client && npm test --workspace=client
```

---

## 6. End-to-End Functional & Visual Validation Scenarios

1. **Multi-Target Scope & Visibility Gate (`US2`, `FR-015`–`FR-019`)**:
   - Sign in as `مدير المركز`, create a `مستوى الجامعة` Event as `غير ظاهر` -> verify `مدير وحدة الجودة بالكلية` sees nothing via UI or `GET /api/events`.
   - Toggle Event to `ظاهر` -> verify instant real-time notification (`notification:new`) and `مطلوب` slot visibility for each active Faculty.
   - Activate a new Faculty as `مسؤول النظام` -> verify published open Event does **not** auto-change completion % until `مدير المركز` clicks `تحديث الجهات المستهدفة` (`POST /api/events/:id/sync-targets`).
2. **Versioned Upload, Reviewer Gate & Final Approval (`US3`–`US4`, `FR-021`–`FR-030`)**:
   - Sign in as `مدير وحدة الجودة بالكلية`, upload `v1` (`PDF <= 25 MB`) for both a Faculty slot and a Program slot -> status becomes `تم الرفع / جاهز للمراجعة`.
   - Verify `مدير المركز` **cannot** jump directly to `معتمد نهائياً` (`422 INVALID_STATE_TRANSITION`), can directly triage to `بحاجة لتعديل` (mandatory Arabic note), or route to Reviewer 1 (`تحت المراجعة` — invisible to Reviewer 2).
   - Sign in as Reviewer 1, return as `بحاجة لتعديل` (mandatory note) -> Unit Director uploads `v2` (`v1` remains downloadable in `سجل الإصدارات`) -> Center re-routes with Reviewer 1 pre-selected -> Reviewer 1 marks `تمت المراجعة` -> `مدير المركز` grants `معتمد نهائياً`.
3. **3-Level Dashboards, Cairo Exports & Audit Immutability (`US5`–`US6`, `FR-031`–`FR-038`)**:
   - Verify University -> Faculty -> Program drill-downs update within `< 5s` on status changes (`SC-006`).
   - Download filtered `.xlsx` and `.pdf` reports (`GET /api/reports/submissions/excel` & `/pdf`) -> verify RTL layout, connected `Cairo` Arabic typography, and `.bidi-ltr` version tags.
   - Run `server` integration suite verifying Mongoose pre-hooks reject `updateOne` / `deleteOne` on `audit_logs` and `document_versions`.
4. **Mandatory `DESIGN.md` §9 Viewport Acceptance (`1440×900`, `390×844`, `360×740`)**:
   - Verify `document.documentElement.scrollWidth <= document.documentElement.clientWidth` across every route/modal, `44×44px` mobile touch targets, Mobile Bottom Dock gold active pill (`#c9a227` bg + `#0c2236` text), stacked mobile document cards below `768px`, and clean empty logo slot if `client/src/assets/mnu-logo.png` is temporarily renamed.

---

## 7. Production Deployment Guide (`npm` Workspaces: Vercel + Railway)

### 7.1 Backend (`server` workspace -> Railway)

Deploy from the **repository root (`/`)** so Railway has access to root `package.json`, `package-lock.json`, `shared/`, and `server/`.

> **Railway Config Note (`2026-12-01` cutoff)**: Legacy `railway.toml` / `railway.json` files stop being read by Railway on `2026-12-01`. Configure the service via **Railway Service Settings** (or `.railway/railway.ts` IaC) with the exact workspace commands below:

- **Root Directory**: `/` (repository root)
- **Build Command**:
  ```bash
  npm ci && npm run build --workspace=@qms/shared && npm run build --workspace=server
  ```
- **Start Command**:
  ```bash
  npm run start --workspace=server
  ```
- **Healthcheck Path**: `/api/health`
- **Persistent Volume**: Attach a Railway Volume mounted at `/data/storage` so uploaded `v1..vN` documents persist across deployments.
- **Required Railway Environment Variables**:
  - `NODE_ENV=production`
  - `PORT` *(injected automatically by Railway)*
  - `MONGODB_URI=<mongodb-connection-string>`
  - `JWT_ACCESS_SECRET=<strong-random-secret>`
  - `JWT_REFRESH_SECRET=<strong-random-secret>`
  - `JWT_ACCESS_EXPIRES_IN=15m`
  - `JWT_REFRESH_EXPIRES_IN=7d`
  - `CLIENT_URL=https://<your-vercel-domain>.vercel.app` *(exact origin, no trailing slash — pairs with `app.set('trust proxy', 1)` and `SameSite=None; Secure` refresh cookie)*
  - `STORAGE_DRIVER=local`
  - `STORAGE_LOCAL_DIR=/data/storage`
  - `SMTP_ENABLED=true` *(or `false` until SMTP credentials are provisioned)*, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`

### 7.2 Frontend (`client` workspace -> Vercel)

- **Vercel Project Settings**:
  - **Framework Preset**: `Vite`
  - **Root Directory**: `client` *(keep "Include source files outside of the Root Directory in the Build Step" enabled — Vercel's default)*
  - **Install Command**: `cd .. && npm ci`
  - **Build Command**: `cd .. && npm run build --workspace=@qms/shared && npm run build --workspace=client`
  - **Output Directory**: `dist`
- **`client/vercel.json`** (committed in repo for automatic build + SPA routing):
  ```json
  {
    "framework": "vite",
    "installCommand": "cd .. && npm ci",
    "buildCommand": "cd .. && npm run build --workspace=@qms/shared && npm run build --workspace=client",
    "outputDirectory": "dist",
    "rewrites": [
      { "source": "/(.*)", "destination": "/index.html" }
    ]
  }
  ```
- **Required Vercel Environment Variables**:
  - `VITE_API_URL=https://<your-railway-domain>.up.railway.app/api`
  - `VITE_SOCKET_URL=https://<your-railway-domain>.up.railway.app`
