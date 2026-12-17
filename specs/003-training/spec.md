# Spec 003 — قسم التدريب (Training section)

Doctor's first modification after approving the simplified shape («كله زي الفل»,
2026-12-17). Mazen ordered implementation directly, no concept photos:
«اعمل دي الاول و بعدين نبقا نشوف باقي التعديلات، وابدا نفذ علطول».

## Binding decisions (Mazen, 2026-12-17)
1. «التدريب» top button beside «الكليات» — exactly two top items; not inside faculty pages.
2. Centre creates university-wide / one faculty / several faculties; faculty manager
   own faculty only; centre sees all and can edit/unpublish any.
3. Faculty manager sees own scope (own + centre courses targeted at their faculty,
   incl. multi-faculty) + university-wide. Centre sees all. Reviewer read-only
   (published courses, cannot create/evaluate). System admin: setup only.
4. Creator picks «حفظ كمسودة» (creator + centre only) or «نشر»; publish/unpublish later.
5. Evaluation both routes: optional external form link + results-analysis report
   attachment; in-system evaluation for account holders.
6. In-system: anyone who can see the published course, once only, except creator.
7. Fixed form: overall / lecturer / content / organization / benefit (1–5) + notes;
   averages + evaluator count on the course page.
8. Attachments uploaded to the platform (photos gallery + report + analysis report,
   existing storage/Cloudinary direct-upload path) plus optional link fields.
9. Training never affects faculty/university percentages (13 checklist items only).

## Course fields
Name, date/time, description, audience (الكل/أعضاء هيئة التدريس/الطلاب/الجهاز الإداري),
lecturer, place, scope (university / faculty list), status, external form link, extra link.

## Defaults chosen (flagged)
- Evaluation opens once the course date/time has passed.
- Publish notifies targeted faculty managers (all of them for university-wide);
  faculty-created courses also notify centre.
- Audit entries: create/update/publish/unpublish/delete/evaluate/attachment add+remove.
- List sorted upcoming first, then past (recent first), drafts last; filter
  الكل/القادمة/المنتهية/مسوداتي.
- Attachments: photos JPG/PNG/WEBP ≤10MB, reports PDF/DOCX/XLSX ≤25MB, magic-byte checked.
- Light idempotent demo seed: 4 courses (university upcoming, faculty past with
  photo/report/analysis + 3 evaluations, multi-faculty, draft).

## Routes
Client: /training, /training/new, /training/:id, /training/:id/edit.
API: /api/training/courses (+ publish/unpublish/evaluations/attachments).
