# DESIGN.md — Visual Identity & UI System Specification

> **Status:** Authoritative Single Source of Truth  
> **Scope:** Complete visual identity, layout architecture, component anatomy, RTL rules, and viewport verification standards for the University Quality Management System (نظام إدارة الجودة).

Every specification, implementation plan, component, stylesheet, and visual test in this repository MUST conform to this document. Do not introduce alternate palettes, secondary fonts, English UI copy, or substitute brand assets.

---

## 1. Design Philosophy & Family Lineage

This platform belongs to the **Mansoura National University (جامعة المنصورة الأهلية)** institutional software family and shares the exact visual DNA of the University **Lost & Found** system, adapted for formal quality assurance, document control, accreditation workflows, and audit traceability:

1. **Institutional Authority & Clarity:** Deep navy (`#122f4a`) anchors navigation and primary actions; warm academic gold (`#c9a227`) signals active location, priority highlights, and institutional distinction; crisp white cards (`#ffffff`) sit cleanly atop a calm cool-gray canvas (`#f4f6f9`).
2. **Arabic-First, Full RTL Native:** Built exclusively in Arabic (`dir="rtl"`, `lang="ar"`) using the **Cairo** typeface across every surface, table, badge, form, and chart.
3. **Traceable Dense Information, Zero Clutter:** Quality management screens handle versioned documents, multi-stage approvals, and audit histories. Visual hierarchy relies on spacing, tabular alignment, and semantic status badges rather than decorative chrome.
4. **Mobile-First Parity:** Every workflow—reviewing documents, inspecting audit trails, uploading revisions, and reading compliance charts—must pass strict layout and usability verification at both **390×844** and **360×740** viewports alongside desktop.

---

## 2. Brand Identity & University Logo Rules

### 2.1 Canonical Logo Asset
- **Exact File Path:** `client/src/assets/mnu-logo.png`
- **Usage Locations:**
  - Desktop Navy Top Bar (inline-start / right side of bar): height `40px`, `width: auto`, `object-fit: contain`.
  - Mobile Compact Top Header (inline-start / right side): height `32px`, `width: auto`, `object-fit: contain`.
  - Authentication Card Header & Official Print/Export Headers: height `56px`, `width: auto`, `object-fit: contain`.

### 2.2 Strict Missing-Asset Policy (Non-Negotiable)
- **NEVER invent, generate, draw, or substitute a logo** if `client/src/assets/mnu-logo.png` does not exist on disk or fails to load at runtime.
- Forbidden substitutes include: inline SVGs, shields, graduation caps, Lucide/FontAwesome icons, initials/monograms (`MNU` / `ج م`), placeholder images, or broken browser `<img>` icons.
- **Required Fallback Behavior:** Reserve a clean layout wrapper (e.g., `.brand-logo-slot` with `min-width: 32px; height: 32px` on mobile, `min-width: 40px; height: 40px` on desktop) that remains **completely empty** (render nothing or hide the `<img>` via `onError` state) when the file is absent, keeping adjacent Arabic title typography properly aligned without layout shift.

---

## 3. Language, Directionality & RTL Architecture

### 3.1 Root Document Attributes
```html
<html lang="ar" dir="rtl">
```
- **Arabic-Only Interface:** 100% of UI labels, navigation items, button text, table headers, status badges, filter chips, empty states, confirmation dialogs, toast notifications, form validation messages, and chart legends/tooltips MUST be written in clear, formal Modern Standard Arabic (العربية الفصحى المؤسسية).
- **Zero English UI Copy:** Do not mix English words into headings, badges, or buttons.

### 3.2 Bidirectional (`bidi`) Isolation for Technical Tokens
Technical strings that are inherently Latin/numeric—such as document reference codes (`QMS-POL-014`), semantic version tags (`v2.1`), file extensions/names (`SOP-Lab-Safety.pdf`), ISO clauses (`ISO 9001:2015`), and email addresses—MUST be isolated so punctuation and hyphens never scramble inside Arabic sentences:

```css
.bidi-ltr {
  direction: ltr;
  unicode-bidi: isolate;
  display: inline-block;
}
```

### 3.3 Logical CSS Properties Mandatory
All layout, spacing, border, and positioning rules MUST use CSS Logical Properties (or their RTL-safe equivalents) rather than physical left/right coordinates:
- Use `margin-inline-start` / `margin-inline-end` instead of `margin-left` / `margin-right`.
- Use `padding-inline-start` / `padding-inline-end` instead of `padding-left` / `padding-right`.
- Use `inset-inline-start` / `inset-inline-end` instead of `left` / `right`.
- Use `border-inline-start` (e.g., for callout accent bars and timeline rails) instead of `border-left`.
- Use `text-align: start` instead of `text-align: left`.

### 3.4 Icon Mirroring Rules
- **Mirror in RTL (`transform: scaleX(-1)`):** Directional arrows, breadcrumb chevrons, pagination next/previous chevrons, back buttons, external-link arrows, and slide-over drawer exit arrows.
- **Do NOT Mirror:** Checkmarks, clock hands, search magnifiers (`🔍`), upload/download vertical arrows, document/file glyphs, lock icons, and warning triangles.

---

## 4. Color System & CSS Tokens

### 4.1 Core Brand & Surface Palette
All colors derive from the Lost & Found institutional palette. Declare these exact custom properties on `:root`:

```css
:root {
  /* Core Brand — Navy */
  --color-navy: #122f4a;          /* Primary brand, desktop top bar, primary buttons */
  --color-navy-dark: #0c2236;     /* Deep hover/active state, primary body headings, mobile dock surface */
  --color-navy-light: #1d4568;    /* Primary button hover, interactive secondary navy accents, chart series */
  --color-navy-tint: #eaf0f6;     /* Subtle navy wash for selected rows, info banners, icon wells */

  /* Core Brand — Gold */
  --color-gold: #c9a227;          /* Signature accent, mobile dock active pill, active borders, chart series */
  --color-gold-light: #e6c65c;    /* Gold hover state, dark-surface active text/indicators, chart series */
  --color-gold-tint: #fcf6e3;     /* Soft gold background for pending badges, dropzone drag-over, callouts */

  /* Backgrounds & Surfaces */
  --color-bg-app: #f4f6f9;        /* Global application background behind all cards */
  --color-surface: #ffffff;       /* Cards, tables, modals, drawers, dropdown menus, inputs */
  --color-surface-muted: #f8fafc; /* Table headers, subtle metadata strips, idle upload dropzones */

  /* Typography Colors */
  --color-text-primary: #0c2236;  /* Main headings & body text on white/#f4f6f9 (AAA contrast > 14:1) */
  --color-text-secondary: #475569;/* Supporting descriptions, table metadata, secondary labels (AA > 7:1) */
  --color-text-muted: #64748b;    /* Timestamps, helper hints, placeholders (AA >= 4.6:1 on white) */
  --color-text-on-navy: #ffffff;  /* Text & icons on #122f4a and #0c2236 */
  --color-text-on-gold: #0c2236;  /* MANDATORY dark text on #c9a227 & #e6c65c pills/buttons (contrast ~7.1:1) */

  /* Borders & Dividers */
  --color-border: #e2e8f0;        /* Default card border, table row dividers */
  --color-border-strong: #cbd5e1; /* Form input borders, timeline rail, dashed upload border */
  --color-focus-ring: rgba(201, 162, 39, 0.45); /* Accessible keyboard focus halo */

  /* Semantic Feedback & Workflow Tokens */
  --color-success-fg: #14532d;
  --color-success-bg: #dcfce7;
  --color-success-border: #86efac;
  --color-success-solid: #15803d;

  --color-warning-fg: #78350f;
  --color-warning-bg: #fef3c7;
  --color-warning-border: #fcd34d;
  --color-warning-solid: #b45309;

  --color-danger-fg: #7f1d1d;
  --color-danger-bg: #fee2e2;
  --color-danger-border: #fca5a5;
  --color-danger-solid: #b91c1c;

  --color-info-fg: #122f4a;
  --color-info-bg: #e0ecf7;
  --color-info-border: #93badc;
  --color-info-solid: #1d4568;

  --color-neutral-fg: #334155;
  --color-neutral-bg: #f1f5f9;
  --color-neutral-border: #cbd5e1;
}
```

### 4.2 Contrast & Accessibility Guardrails
- **Never place white (`#ffffff`) text on `#c9a227` or `#e6c65c`:** White on `#c9a227` yields ~2.35:1 (fails WCAG AA). Always pair `#c9a227` and `#e6c65c` backgrounds with `--color-navy-dark` (`#0c2236`) text and icons (~7.1:1 AAA).
- **Gold on Navy:** On `#122f4a` or `#0c2236` surfaces (desktop top bar, mobile dock), use `#e6c65c` for small gold text/labels (~8.2:1) and `#c9a227` for pill fills, underline bars (`3px`), or graphic accents (~5.6:1).
- **No Dark Mode Toggle:** The platform uses a single authoritative light-canvas + navy-chrome identity (`#f4f6f9` canvas, `#ffffff` cards, `#122f4a` navigation).

---

## 5. Typography (`Cairo` Only)

### 5.1 Font Family Rule
- **Exclusive Typeface:** `'Cairo', sans-serif` across the entire application—headings, paragraphs, form inputs, buttons, badges, tables, SVG/Canvas chart labels, and print stylesheets.
- Load `Cairo` weights `400`, `500`, `600`, `700`, and `800` (subset `arabic`, `latin` for numbers/codes) via self-hosted `@font-face` or Google Fonts with `font-display: swap`.
- Explicitly assign `font-family: inherit` to `button`, `input`, `select`, `textarea`, and chart configuration objects so browser default fonts (`Tahoma`, `Arial`, `Times`) never leak in.

### 5.2 Arabic Typography Rules (Mandatory)
1. **`letter-spacing: 0` Always:** Never apply positive or negative `letter-spacing` (`tracking-wide`, `tracking-tight`, etc.) to any element—letter-spacing severs Arabic cursive ligatures.
2. **Line Height Clearance:** Cairo has tall ascenders and deep descenders. Never set `line-height` below `1.35` on headings or `1.6` on body copy, or text will clip inside badges and buttons.
3. **Tabular Numerals:** Apply `font-variant-numeric: tabular-nums;` to KPI numbers, document version numbers, dates, file sizes, and table numeric columns so digits align vertically.

### 5.3 Type Scale

| Token / Role | Desktop Size | Mobile (`<= 390px`) | Weight | Line Height | Usage |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `display-kpi` | `1.875rem` (`30px`) | `1.5rem` (`24px`) | `800` | `1.25` | Dashboard KPI counters |
| `h1` (Page Title) | `1.5rem` (`24px`) | `1.25rem` (`20px`) | `700` | `1.35` | Screen primary header |
| `h2` (Section / Card Title) | `1.125rem` (`18px`) | `1.0625rem` (`17px`) | `700` | `1.4` | Card headers, modal titles |
| `h3` (Sub-heading) | `1rem` (`16px`) | `0.9375rem` (`15px`) | `600` | `1.45` | Sub-sections, empty state titles |
| `body` | `0.9375rem` (`15px`) | `0.875rem` (`14px`) | `400` / `500` | `1.65` | Default prose, table cells, inputs (`16px` min on mobile inputs to prevent iOS auto-zoom) |
| `body-sm` | `0.8125rem` (`13px`) | `0.8125rem` (`13px`) | `500` | `1.55` | Secondary metadata, audit timestamps, helper text |
| `caption / badge` | `0.75rem` (`12px`) | `0.75rem` (`12px`) | `600` / `700` | `1.4` | Status badges, version tags, mobile dock labels |

> **Mobile Input Zoom Prevention:** On viewports `< 768px`, `<input>`, `<select>`, and `<textarea>` elements MUST render at `font-size: 1rem` (`16px`) so mobile browsers do not force viewport zoom on focus.

---

## 6. Spacing, Radius, Elevation & Breakpoints

### 6.1 Spacing & Radii Tokens
```css
:root {
  --radius-sm: 6px;     /* Version tags, inline code chips, checkboxes */
  --radius-md: 10px;    /* Buttons, form inputs, dropdown items, upload file rows */
  --radius-lg: 14px;    /* Standard white cards, KPI cards, dropzones */
  --radius-xl: 18px;    /* Modals, bottom sheets */
  --radius-pill: 9999px;/* Status badges, mobile dock active gold pill */

  --shadow-card: 0 1px 3px rgba(12, 34, 54, 0.06), 0 1px 2px rgba(12, 34, 54, 0.04);
  --shadow-card-hover: 0 6px 16px rgba(12, 34, 54, 0.09);
  --shadow-topbar: 0 2px 8px rgba(12, 34, 54, 0.18);
  --shadow-dock: 0 -2px 12px rgba(12, 34, 54, 0.22);
  --shadow-modal: 0 20px 40px rgba(12, 34, 54, 0.24);
}
```

### 6.2 Responsive Breakpoints
- **Compact Mobile Baseline:** `360px` width (`360×740` verification target)
- **Standard Mobile Baseline:** `390px` width (`390×844` verification target)
- **Tablet (`md`):** `768px`
- **Desktop Shell Switch (`lg`):** `1024px` (switches from Mobile Top Header + Mobile Bottom Dock to Desktop Navy Top Bar)
- **Max Content Container:** `1360px` centered with `padding-inline: 24px` on desktop, `padding-inline: 16px` at `390px`, and `padding-inline: 12px` at `360px`.

---

## 7. Application Shell & Navigation Architecture

### 7.1 Global Canvas & White Cards
- **App Canvas:** `background-color: var(--color-bg-app)` (`#f4f6f9`), `min-height: 100dvh`.
- **White Cards (`.qms-card`):**
  - `background: #ffffff`
  - `border: 1px solid var(--color-border)` (`#e2e8f0`)
  - `border-radius: var(--radius-lg)` (`14px`)
  - `box-shadow: var(--shadow-card)`
  - Padding: `20px 24px` on desktop (`>= 1024px`), `16px` on `390px` mobile, `14px` on `360px` mobile.

### 7.2 Desktop Navy Top Bar (`>= 1024px`)
- **Surface:** Sticky top (`top: 0; z-index: 40`), height `64px`, background `var(--color-navy)` (`#122f4a`), bottom accent border `2px solid rgba(201, 162, 39, 0.35)`, `box-shadow: var(--shadow-topbar)`.
- **Inline-Start (Right):**
  - University logo slot (`client/src/assets/mnu-logo.png`, `40px` height; empty slot if file missing) + vertical divider `1px solid rgba(255,255,255,0.16)` + Platform Title (`نظام إدارة الجودة` in `#ffffff`, `Cairo 700`, `1.0625rem`).
- **Center / Primary Nav Items:**
  - Horizontal flex row (`gap: 6px`).
  - **Inactive Item:** Text `rgba(255, 255, 255, 0.82)`, `Cairo 600`, `0.9375rem`, `padding: 8px 14px`, `border-radius: 8px`. Hover: `background: var(--color-navy-light)` (`#1d4568`), text `#ffffff`.
  - **Active Item:** Background `var(--color-navy-dark)` (`#0c2236`), text `var(--color-gold-light)` (`#e6c65c`), bottom indicator bar `3px solid var(--color-gold)` (`#c9a227`) or pill highlight.
- **Inline-End (Left):**
  - Notification trigger (with `#c9a227` unread badge count in `#0c2236` text), user role/unit pill (`background: #1d4568`, text `#ffffff`), and user profile menu.

### 7.3 Mobile Top Header & Mobile Bottom Dock (`< 1024px`)

#### Mobile Top Header
- Sticky top (`height: 56px`, `z-index: 40`), background `var(--color-navy)` (`#122f4a`), `padding-inline: 12px`.
- Displays: Logo slot (`32px` height; empty if missing) + truncated current screen title (`#ffffff`, `Cairo 700`, `1rem`, `text-overflow: ellipsis`) + notification bell & profile avatar (`44×44px` tap targets) on inline-end.

#### Mobile Bottom Dock with Gold Active Pill
- Fixed bottom (`inset-inline: 0; bottom: 0; z-index: 50`), background `var(--color-navy-dark)` (`#0c2236`), top border `1px solid var(--color-navy-light)` (`#1d4568`), `box-shadow: var(--shadow-dock)`.
- Height: `64px` plus `padding-bottom: env(safe-area-inset-bottom, 0px)`.
- **Maximum Destinations:** 4 to 5 items (e.g., `الرئيسية`, `الوثائق`, `المراجعات`, `التقارير`, `حسابي`) distributed evenly in CSS Grid (`grid-template-columns: repeat(N, minmax(0, 1fr))`).
- **Inactive Dock Item:** Icon (`20px`) + single-line Arabic label (`0.6875rem`–`0.75rem` / `11px`–`12px`, `Cairo 600`, `white-space: nowrap`) in `rgba(255, 255, 255, 0.72)`. Minimum tap area `44×44px`.
- **Active Dock Item (Gold Active Pill):**
  - Renders a pill container (`border-radius: var(--radius-pill)`, `background-color: var(--color-gold)` `#c9a227`, hover/press `#e6c65c`).
  - Foreground icon and text inside the gold pill MUST be `var(--color-navy-dark)` (`#0c2236`) with `Cairo 700` weight.
  - On `360px` width, pill horizontal padding compresses cleanly (`padding: 5px 10px` around icon+label stack or `4px 12px` around icon pill above `#e6c65c` label—prefer unified compact gold pill `padding: 6px 10px` containing icon + short single-word Arabic label so 5 items fit within `360px` with zero truncation).
- **Mandatory Page Bottom Clearance:** Main scroll container on `< 1024px` MUST include `padding-bottom: calc(80px + env(safe-area-inset-bottom, 0px))` so cards, pagination, and form submit buttons never hide behind the dock.

---

## 8. Platform Component Specifications

### 8.1 Buttons & Action Hierarchy

| Variant | Background | Text / Icon | Border | Hover / Active | Usage |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Primary (Navy)** | `#122f4a` | `#ffffff` | `1px solid #122f4a` | Hover `#1d4568`, Active `#0c2236` | Primary workflow submit, save, create document |
| **Accent CTA (Gold)** | `#c9a227` | `#0c2236` (`700`) | `1px solid #c9a227` | Hover `#e6c65c`, Active `#b38f1f` | Final approval action, highlighted primary CTA on navy banners |
| **Secondary (Outline)** | `#ffffff` | `#122f4a` (`600`) | `1px solid #cbd5e1` | Hover `#f4f6f9`, Border `#122f4a` | Cancel, filter trigger, download, secondary actions |
| **Subtle / Ghost** | `transparent` | `#122f4a` | `none` | Hover `#eaf0f6` | Table row icon actions, card header links |
| **Danger (Reject/Delete)**| `#b91c1c` | `#ffffff` | `1px solid #b91c1c` | Hover `#991b1b` | Reject document, revoke publication, delete draft |

- **Sizing:** Default height `42px` desktop / `44px` mobile (`padding-inline: 16px`, `border-radius: 10px`, `Cairo 600`, `0.875rem`). Disabled state: `opacity: 0.55; cursor: not-allowed`.

---

### 8.2 Document Status Badges (Complete Workflow Matrix)

Every document, corrective action, or review request in the platform MUST render its lifecycle state using this standardized pill component (`.status-badge`):

- **Anatomy:** `display: inline-flex; align-items: center; gap: 6px; height: 26px; padding-inline: 10px; border-radius: 9999px; font-size: 0.75rem; font-weight: 700; white-space: nowrap; border: 1px solid <border>;`
- **Indicator Dot:** Leading `6px × 6px` rounded circle (`border-radius: 50%`) colored with the status indicator token.

| Workflow Status Key | Arabic UI Label | Background | Text Color | Border Color | Dot Color | Meaning / Stage |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `draft` | **مسودة** | `#f1f5f9` | `#334155` | `#cbd5e1` | `#64748b` | Authoring in progress; visible only to author/unit |
| `submitted` / `pending_review` | **قيد المراجعة** | `#fcf6e3` | `#78350f` | `#e6c65c` | `#c9a227` | Submitted and awaiting initial quality review |
| `in_audit` / `technical_review` | **قيد التدقيق الفني** | `#eaf0f6` | `#122f4a` | `#93badc` | `#1d4568` | Under specialist or internal audit committee inspection |
| `changes_requested` / `returned` | **مُعاد للتعديل** | `#ffedd5` | `#9a3412` | `#fdba74` | `#ea580c` | Returned to author with required revisions |
| `pending_approval` | **بانتظار الاعتماد** | `#fef3c7` | `#0c2236` | `#c9a227` | `#c9a227` | Cleared review; awaiting final authority sign-off |
| `approved` | **معتمد** | `#dcfce7` | `#14532d` | `#86efac` | `#16a34a` | Officially approved; ready for controlled distribution |
| `published` / `effective` | **ساري ومعتمد** | `#122f4a` | `#e6c65c` | `#122f4a` | `#e6c65c` | Active controlled master document in circulation |
| `review_due` / `expiring` | **مستحق للمراجعة الدورية** | `#ffe4e6` | `#881337` | `#fda4af` | `#e11d48` | Periodic review date reached or approaching |
| `rejected` | **مرفوض** | `#fee2e2` | `#7f1d1d` | `#fca5a5` | `#dc2626` | Formally rejected; workflow terminated |
| `superseded` / `archived` | **ملغى / مؤرشف** | `#f8fafc` | `#475569` | `#cbd5e1` (dashed) | `#94a3b8` | Replaced by a newer version; retained read-only for audit |

> If a feature specification introduces a sub-status, map it to one of the 10 visual tokens above rather than inventing ad-hoc colors.

---

### 8.3 Data Tables & Mobile Document Cards

Quality registers (سجل الوثائق المعتمدة, قوائم المراجعة, سجلات عدم المطابقة) require high scannability on desktop and zero horizontal clipping on `390×844` and `360×740`.

#### Desktop Data Table (`>= 768px`)
- **Container:** `.qms-card` with `padding: 0; overflow: hidden`.
- **Integrated Toolbar (Top of Card):** `padding: 16px 20px`, `border-bottom: 1px solid #e2e8f0`, flex row containing RTL search input (`ابحث باسم الوثيقة أو الكود...`), status/department `<select>` filters, and active filter count reset link.
- **Table Header (`<thead>`):**
  - `background: var(--color-surface-muted)` (`#f8fafc`), `border-bottom: 2px solid #e2e8f0`.
  - Cells (`<th>`): `padding: 12px 16px`, `text-align: start`, `color: var(--color-navy-dark)` (`#0c2236`), `Cairo 700`, `0.8125rem`, `white-space: nowrap`. Sortable headers highlight active sort arrow in `#c9a227`.
- **Table Body (`<tbody>`):**
  - Rows (`<tr>`): `border-bottom: 1px solid #e2e8f0`, transition `background-color 120ms ease`. Hover: `background-color: #f4f6f9`. Selected row: `background-color: #eaf0f6`.
  - Cells (`<td>`): `padding: 14px 16px`, `vertical-align: middle`, `color: #0c2236`, `0.875rem`.
  - **Code & Version Cells:** Wrap values in `.bidi-ltr` with `tabular-nums` (`QMS-SOP-04`, `v2.0`).
  - **Title Cell:** Primary title in `Cairo 600` (`#122f4a` clickable link), optional sub-line for owning college/department (`#64748b`, `0.75rem`).
- **Table Footer / Pagination:** `padding: 12px 20px`, `background: #ffffff`, flex space-between showing Arabic count (`عرض ١ إلى ١٠ من أصل ٤٢ وثيقة`) and page buttons (active page button `#122f4a` text `#ffffff`, `36×36px`).

#### Mobile Responsive Transformation (`< 768px` — Verified at `390px` & `360px`)
- **Primary Pattern — Stacked Document Cards:** Do NOT squish 6+ columns into a `360px` viewport or force full-page horizontal scroll. Below `768px`, data tables render each record as a compact white card (`padding: 14px`, `gap: 10px`, `border: 1px solid #e2e8f0`, `border-radius: 12px`):
  1. **Row 1 (Header):** Document code chip (`.bidi-ltr`, `#eaf0f6` bg, `#122f4a` text) on inline-start + `.status-badge` on inline-end.
  2. **Row 2 (Title):** Document Arabic title (`Cairo 700`, `0.9375rem`, `#0c2236`, max 2 lines with `line-clamp: 2`).
  3. **Row 3 (Metadata Grid):** 2-column compact key-value strip (`الإصدار: v2.1` | `الجهة: كلية الهندسة` | `آخر تحديث: ٢٠٢٦/١١/٢٨`) in `#475569`, `0.8125rem`.
  4. **Row 4 (Actions):** Touch-friendly action strip (`height: 40px–44px` buttons) separated by `border-top: 1px solid #f1f5f9`.
- **Fallback for Dense Comparison Matrices Only:** If a specific matrix strictly requires tabular columns on mobile, wrap `<table>` in `.table-scroll-x { overflow-x: auto; max-width: 100%; -webkit-overflow-scrolling: touch; }` inside the card so the outer viewport (`body`) never scrolls horizontally.

---

### 8.4 Audit-Trail Timeline (سجل التدقيق والمسار الزمني)

Every workflow transition, comment, upload, approval, rejection, and download event renders in an immutable-style vertical RTL timeline:

- **Layout:** Vertical list inside a white `.qms-card`. The continuous vertical rail (`width: 2px; background: #cbd5e1`) sits on **inline-start (the right side)** at `inset-inline-start: 15px` relative to the `32px` node column.
- **Event Node (`32×32px` circle, `z-index: 1`):**
  - **Current / Latest Event:** Background `#122f4a`, `3px solid #c9a227` outer ring, `#e6c65c` icon inside.
  - **Approved / Published Event:** Background `#dcfce7`, border `2px solid #16a34a`, `#14532d` check icon.
  - **Returned / Rejected Event:** Background `#fee2e2`, border `2px solid #dc2626`, `#7f1d1d` alert/return icon.
  - **Standard / Historical Event (Created, Uploaded, Commented):** Background `#ffffff`, border `2px solid #1d4568`, `#122f4a` action icon.
- **Event Body (Inline-End of Node, `padding-inline-start: 14px`, `padding-bottom: 20px`):**
  - **Header Line:** Flex wrap (`gap: 8px`) with Action Title in `Cairo 700` (`#0c2236`, e.g., `اعتماد الوثيقة نهائياً`) + Version pill (`v2.0` in `.bidi-ltr`) + Timestamp (`tabular-nums`, `#64748b`, `0.75rem`, pushed to inline-end on desktop, wrapping cleanly onto a second line at `360px`).
  - **Actor Line:** Actor full name (`Cairo 600`, `#122f4a`) + Role/Unit badge (`مدير وحدة ضمان الجودة`, `#475569`, `0.8125rem`).
  - **Reviewer Note / Audit Reason Callout (when present):**
    - `margin-top: 8px; padding: 10px 12px; background: #f8fafc; border-radius: 8px; border: 1px solid #e2e8f0; border-inline-start: 3px solid #c9a227;`
    - Text in `#0c2236`, `0.875rem`. Rejection reasons substitute `border-inline-start-color: #dc2626` and `background: #fffafa`.

---

### 8.5 File Upload Zones (منطقة رفع الملفات والمرفقات)

Used for uploading controlled documents, evidence attachments, and signed accreditation forms:

- **Dropzone Container (Idle State):**
  - `background: var(--color-surface-muted)` (`#f8fafc`)
  - `border: 2px dashed var(--color-border-strong)` (`#cbd5e1`)
  - `border-radius: var(--radius-lg)` (`14px`)
  - `padding: 28px 20px` on desktop, `20px 14px` on `360px`/`390px` mobile.
  - Centered stack: `44×44px` circular icon well (`background: #eaf0f6`, `#122f4a` upload icon) + Primary prompt (`اسحب الملف وأفلته هنا، أو اضغط للاختيار من جهازك` in `Cairo 700`, `#0c2236`, `0.9375rem`) + Constraints subtext (`الصيغ المسموحة: PDF, DOCX, XLSX — الحد الأقصى ٢٥ ميجابايت` in `#64748b`, `0.8125rem`).
  - Entire zone is keyboard-focusable (`role="button"` / native `<label>` wrapping `<input type="file">`) and tap-friendly on mobile without relying on drag-and-drop.
- **Hover & Drag-Active State:**
  - `border-color: var(--color-gold)` (`#c9a227`), `border-style: solid`, `background: var(--color-gold-tint)` (`#fcf6e3`).
- **Uploading Progress State:**
  - Displays filename (`.bidi-ltr` with `text-overflow: ellipsis`), numeric percentage (`٧٤٪` / `74%` `tabular-nums`), cancel button (`44×44px` hit target), and a `8px` rounded track (`#e2e8f0`) with a progress fill gradient or solid `#122f4a` accented by `#c9a227` on completion.
- **Validation Error State:**
  - `border: 2px solid #dc2626`, `background: #fef2f2`, clear Arabic error text (`حجم الملف يتجاوز الحد المسموح (٢٥ ميجابايت)` or `صيغة الملف غير مدعومة`) in `#7f1d1d` with an immediate retry button.
- **Attached File Row / Card:**
  - White surface (`#ffffff`), `border: 1px solid #e2e8f0`, `border-radius: 10px`, `padding: 10px 12px`, flex row (`align-items: center; gap: 10px`):
  - File extension badge (`PDF` in `#fee2e2`/`#991b1b`, `DOCX` in `#eaf0f6`/`#122f4a`, `XLSX` in `#dcfce7`/`#14532d`, `36×36px`, `Cairo 700`, `0.6875rem`) + Filename container (`min-width: 0; flex: 1` so long filenames truncate via `overflow: hidden; text-overflow: ellipsis; white-space: nowrap` at `360px` instead of stretching the card!) + File size + Replace/Delete icon buttons (`44×44px` tap target on mobile).

---

### 8.6 Version Lists (سجل إصدارات الوثيقة)

Displays the controlled revision chain of a document from latest active release down to initial baseline:

- **Container:** White `.qms-card` header (`سجل الإصدارات`) with total revision count pill (`٤ إصدارات`).
- **Current / Effective Version Item (Highlighted Top Row):**
  - `background: #fcf6e3` (subtle gold wash) or `#ffffff` with `border: 1px solid #e6c65c` and `border-inline-start: 4px solid #c9a227`, `border-radius: 10px`, `padding: 14px 16px`.
  - Includes `.status-badge` (`الإصدار الحالي المعتمد` — `#122f4a` bg, `#e6c65c` text).
- **Historical / Superseded Version Items:**
  - `background: #ffffff`, `border: 1px solid #e2e8f0`, `border-radius: 10px`, `padding: 12px 16px`.
- **Item Anatomy:**
  1. **Version Pill:** `.bidi-ltr` monospace/tabular badge (`v3.0`, `background: #122f4a`, `color: #ffffff` for current; `background: #f1f5f9`, `color: #334155` for archived; `Cairo 700`, `0.8125rem`, `padding: 2px 10px`, `border-radius: 6px`).
  2. **Metadata Line:** Release date (`tabular-nums`), uploader/approver name, and file size.
  3. **Change Summary (`ملخص التعديلات`):** 1–2 lines in `#334155`, `0.875rem` describing what changed in this revision.
  4. **Action Controls:** `معاينة` (Preview) and `تحميل` (Download) buttons (`height: 36px` desktop, `40px–44px` full-width or 2-column flex row on `360px` mobile so buttons never collide with version badges).

---

### 8.7 Dashboard KPI Cards & Charts

#### KPI Summary Cards
- White `.qms-card` (`border-radius: 14px`, `padding: 18px 20px`), optional top or inline-start accent (`border-inline-start: 4px solid #122f4a` for standard metrics, `4px solid #c9a227` for highlighted compliance rate).
- **Layout:** Icon container (`44×44px`, `border-radius: 12px`, `#eaf0f6` bg with `#122f4a` icon or `#fcf6e3` bg with `#0c2236` icon) + Arabic KPI label (`#475569`, `Cairo 600`, `0.875rem`) + Value (`display-kpi`, `#0c2236`, `tabular-nums`) + Delta/Status sub-line (e.g., `+١٢٪ عن الربع السابق` in `#14532d`).
- **Grid:** 4 columns on `>= 1280px`, 2 columns on `768px–1279px`, 2 compact columns or 1 full-width column on `360px–390px` (use 1 column if KPI labels exceed 3 Arabic words; use 2 columns with `gap: 10px` only for concise counters that fit cleanly without wrapping numbers).

#### Dashboard Charts Palette & Rules
All charts (bar, stacked bar, donut/pie, line/area compliance trends) live inside white `.qms-card` containers with an Arabic card title, date-range/unit filter, and explicit empty-state fallback (`لا توجد بيانات كافية لعرض الرسم البياني`).

- **Ordered Categorical Series Palette (Non-Status Comparisons, e.g., Documents per College):**
  1. `#122f4a` (Primary Navy)
  2. `#c9a227` (Brand Gold)
  3. `#1d4568` (Navy Light)
  4. `#e6c65c` (Gold Light)
  5. `#3b6b8c` (Steel Slate Blue — harmonized mid-tone)
  6. `#94a3b8` (Cool Neutral Slate — "Other / أخرى")
- **Semantic Workflow Distribution Palette (Status Breakdown Charts):**
  - Published / Approved (`ساري / معتمد`): `#122f4a` or `#15803d` (keep consistent with legend)
  - Pending Review / Approval (`قيد المراجعة / بانتظار الاعتماد`): `#c9a227`
  - In Technical Audit (`قيد التدقيق الفني`): `#1d4568`
  - Returned for Edits (`مُعاد للتعديل`): `#ea580c`
  - Rejected / Overdue (`مرفوض / متأخر`): `#b91c1c`
  - Draft / Archived (`مسودة / مؤرشف`): `#94a3b8`
- **RTL & Typography Chart Rules:**
  - Explicitly set `fontFamily: 'Cairo, sans-serif'` on X-axis ticks, Y-axis ticks, data labels, legends, and tooltips.
  - Gridlines: horizontal dashed `1px dashed #e2e8f0`; remove heavy outer chart borders.
  - Y-axis placed on the **right (`orientation="right"`)** for RTL reading comfort, with time/categories progressing logically or clearly labeled.
  - Tooltips: White card (`#ffffff`), `border: 1px solid #cbd5e1`, `border-radius: 10px`, `box-shadow: var(--shadow-card-hover)`, `dir="rtl"`, Arabic labels + `tabular-nums` counts.
  - **Mobile Chart Sizing (`390×844` & `360×740`):** Always wrap charts in responsive `width: 100%` containers (`height: 240px–280px` on mobile). Place donut/pie legends **below** the chart in a wrapped flex/grid list (`gap: 8px 14px`) on `< 768px`—never beside the chart—so `360px` width never clips slice percentages or Arabic labels.

---

### 8.8 Forms, Modals, Empty States & Feedback

- **Form Controls (`<input>`, `<select>`, `<textarea>`):**
  - Height `44px` (inputs/selects), `background: #ffffff`, `border: 1px solid #cbd5e1`, `border-radius: 10px`, `padding-inline: 12px`, `color: #0c2236`.
  - Focus state: `outline: none; border-color: #122f4a; box-shadow: 0 0 0 3px var(--color-focus-ring);`
  - Labels: Placed above input (`margin-bottom: 6px`), `Cairo 600`, `0.875rem`, `#0c2236`. Required asterisk `*` in `#b91c1c`.
- **Modals & Mobile Bottom Sheets:**
  - Backdrop: `rgba(12, 34, 54, 0.55)` with `backdrop-filter: blur(2px)`.
  - Desktop (`>= 768px`): Centered white card (`max-width: 560px`, `border-radius: 18px`, `box-shadow: var(--shadow-modal)`).
  - Mobile (`390×844` & `360×740`): Anchored bottom sheet (`width: 100%`, `max-height: 88dvh`, `border-radius: 18px 18px 0 0`, internal scrollable body + sticky bottom footer with `env(safe-area-inset-bottom)`).
- **Empty, Loading & Error States:**
  - **Loading:** Skeleton shimmer bars (`#e2e8f0` to `#f1f5f9`) matching card/table geometry—never blank white screens.
  - **Empty State:** Centered inside white `.qms-card` (`padding: 40px 20px`), `#eaf0f6` circular icon well, clear Arabic heading (`لا توجد وثائق مطابقة لمعايير البحث`), explanatory subtext, and primary navy CTA button when actionable.

---

## 9. Mandatory Viewport Verification Standard (`390×844` & `360×740`)

Every screen, modal, form, workflow state, and empty/error state MUST be visually and programmatically verified at **both** mobile viewports in addition to desktop (`1280×800` / `1440×900`) before any UI task is marked complete:

1. **Standard Mobile Viewport:** **`390 × 844`** CSS pixels (`deviceScaleFactor: 3`, touch enabled)
2. **Compact Mobile Viewport:** **`360 × 740`** CSS pixels (`deviceScaleFactor: 2` or `3`, touch enabled)

### Screen-by-Screen Acceptance Checklist
A screen FAILS design verification if any of the following occur at `1440×900`, `390×844`, or `360×740`:

- [ ] **Zero Horizontal Overflow:** `document.documentElement.scrollWidth <= document.documentElement.clientWidth` holds true across every route and open drawer/modal.
- [ ] **Logo Rule Honored:** Header references `client/src/assets/mnu-logo.png` and renders a clean, empty, non-broken slot when the file is absent—zero invented icons, SVGs, or monograms.
- [ ] **Arabic & Cairo Exclusivity:** Zero English UI words, zero fallback system fonts (`Arial`/`Times`), and `letter-spacing: 0` on all Arabic text.
- [ ] **Palette Fidelity:** Canvas is `#f4f6f9`, cards are `#ffffff`, desktop top bar is `#122f4a`, mobile dock active pill is `#c9a227` with `#0c2236` foreground text/icon.
- [ ] **Bottom Dock Clearance (`390×844` & `360×740`):** All 4–5 dock items fit inside `360px` without label clipping or wrapping onto two lines, and scrolling to the bottom of the page reveals the final card/button completely above the dock.
- [ ] **Touch Target Ergonomics:** Every interactive button, dock item, filter trigger, file action, and pagination control measures at least `44 × 44 px` (or `40px` min height with `>= 8px` vertical separation) on mobile.
- [ ] **Long Token Resilience at `360px`:** Long Arabic titles wrap cleanly, while long `.bidi-ltr` filenames, emails, and document codes (`QMS-ENG-SOP-2026-0098-REV3.pdf`) truncate or wrap without pushing cards wider than `360px`.
- [ ] **Component Completeness:** Status badges match the 10-state workflow matrix, data tables transform cleanly on mobile, audit-trail rails sit on the RTL right (`inline-start`), upload zones support tap + progress + error states, version lists highlight the active release, and charts render legible Arabic `Cairo` labels without overlap.
