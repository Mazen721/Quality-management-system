# Socket.io Real-Time Contract: Quality & Academic Accreditation Communication Management Platform

**Endpoint**: `VITE_SOCKET_URL` (Local: `http://localhost:5000`, Production: `https://<railway-domain>`)
**Namespace**: `/` (default namespace)
**Shared Payload Schemas**: `@qms/shared` (`shared/src/schemas/socket.schema.ts`)

---

## 1. Connection & JWT Handshake Authentication

Clients connect only when authenticated, passing the in-memory JWT Access Token:

```ts
const socket = io(VITE_SOCKET_URL, {
  auth: { token: accessToken },
  withCredentials: true,
  transports: ['websocket', 'polling'],
});
```

### Server Handshake Middleware Rules
1. Verify `auth.token` signature against `JWT_ACCESS_SECRET`.
2. Load `User` by `payload.sub`; reject connection (`connect_error` with Arabic message `'انتهت صلاحية الجلسة أو تم تعطيل الحساب'`) if `!user || !user.isActive || user.tokenVersion !== payload.tokenVersion`.
3. Automatically join the socket into strictly server-computed rooms (clients **cannot** request room joins):
   - `user:<user._id>` — all authenticated users
   - `role:<user.role>` — e.g., `role:CENTER_ADMIN`, `role:SYSTEM_ADMIN`
   - `faculty:<user.facultyId>` — joined **iff** `user.role === 'FACULTY_UNIT_DIRECTOR'` and `user.facultyId != null`

---

## 2. Server-to-Client Events (`ServerToClientEvents`)

| Event Name | Target Room(s) | Payload Shape (`@qms/shared`) | Client Behavior |
| :--- | :--- | :--- | :--- |
| `notification:new` | `user:<recipientUserId>` | `{ notificationId, type, titleAr, bodyAr, actionPath, createdAt, unreadCount }` | Increments top-bar gold unread counter (`#c9a227` pill with `#0c2236` text per `DESIGN.md` §7.2), displays RTL Arabic toast, and invalidates `['notifications']` query. |
| `submission:updated` | `role:CENTER_ADMIN`, `faculty:<submission.facultyId>` *(only if `event.isVisibleToUnits === true`)*, and `user:<assignedReviewerId>` *(if assigned & visible)* | `{ submissionId, eventId, facultyId, programId, status, currentVersionNumber, updatedAt }` | Invalidates `['submissions']`, `['submission', submissionId]`, and `['events', eventId]` queries so open detail timelines and status pills refresh within `< 5s` (`SC-006`). |
| `event:updated` | `role:CENTER_ADMIN`, plus `faculty:<targetedFacultyIds>` and `user:<assignedReviewerIds>` *(when `isVisibleToUnits === true` or transitioned `true -> false`)* | `{ eventId, isVisibleToUnits, isClosed, updatedAt }` | Invalidates `['events']`, `['submissions']`, and `['notifications']` queries; if a unit director or assigned reviewer is viewing an Event/Submission that just closed or became hidden, UI updates lock/visibility state and unread counters immediately. |
| `dashboard:invalidate` | `role:CENTER_ADMIN`, `faculty:<affectedFacultyId>` *(only for visible Events)* | `{ scope: 'UNIVERSITY' \| 'FACULTY' \| 'PROGRAM', facultyId?: string, programId?: string }` | Invalidates matching `['dashboards', ...]` TanStack Query keys so KPI counters and Recharts series re-fetch server-scoped aggregations in real time. |
| `auth:session_revoked` | `user:<deactivatedOrResetUserId>` | `{ reasonAr: string }` | Immediately clears client auth state, displays Arabic notice (`تم إنهاء الجلسة من قبل مسؤول النظام`), disconnects socket, and redirects to `/login` (`FR-010`). |

---

## 3. Visibility & RBAC Safety Guarantees

1. **Zero Sensitive Data Leakage in Broadcasts**: Invalidation events carry identifiers and status keys only; full entity data is always fetched through authenticated REST endpoints enforcing Mongoose RBAC query filters (`FR-004`–`FR-006`).
2. **Hidden Event Suppression (`FR-006`, `FR-017`)**: Mutations on an Event where `isVisibleToUnits === false` emit **only** to `role:CENTER_ADMIN`—never to `faculty:*` or `user:<reviewerId>`.
3. **Token Refresh Re-Bind**: When the client refreshes its `accessToken` via `POST /api/auth/refresh`, it updates `socket.auth = { token: newAccessToken }` for seamless reconnection.
