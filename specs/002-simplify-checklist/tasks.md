# 002 — Tasks

- [x] Spec written (decisions, scope, assumptions)
- [x] Shared: checklist statuses/labels/template/DTOs; CHECKLIST_SLOT entity type; build shared
- [x] Server: checklist models (slot, file version) + reference guards
- [x] Server: sync service (lazy + hierarchy hooks), summary/faculty reads, percentage math
- [x] Server: upload (docs + MP4), approve, request-modification, download, versions
- [x] Server: notifications + audit on checklist mutations; routes mounted
- [x] Client: checklist feature (faculties home, faculty page) matching concept
- [x] Client: navigation simplification + route changes (old routes removed/redirect)
- [x] Seed: dev seed shows new shape with varied statuses + sample files
- [x] Server tests: sync idempotency, percentages, permissions, flows, plan exclusion, file errors
- [x] Client tests: navigation, faculty page rendering/statuses/percentage
- [x] Typecheck + full suites sequentially (shared, server, client with API down)
- [x] Live local run: centre + faculty flows exercised end-to-end
- [x] Screenshots desktop + mobile (home + faculty), visually checked
- [x] Local commits on 002-simplify-checklist; final report

## Vercel readiness (steer 2026-12-16)
- [x] Checklist flow independent of local disk + Socket.io (REST polling notifications)
- [x] Cloudinary storage driver via adapter, env-selected; local kept for dev/tests
- [x] Signed direct-to-Cloudinary upload (intent + verify/complete + client path, docs + video)
- [x] Backend serverless entry (server/api + vercel.json, cached Mongoose, no listen)
- [x] DEPLOY.md (two Vercel projects, env names, Atlas, Cloudinary PDF setting, seed safety)
- [x] First deploy without Cloudinary: boots/demo work with no Cloudinary env,
      ephemeral /tmp fallback, >4.5MB clear Arabic error, DEPLOY.md env split
- [x] Full suites + typecheck/lint after Vercel changes; screenshots; final commits/report
      (shared 37/37, server 62/62, client 43/43; client lint still fails only on
      11 pre-existing errors in untouched old dashboards/submissions files)
