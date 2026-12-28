# PD-92 QA run (local data only, 2026-12-28)

Stack: API built from this branch, Postgres 17 and Redis in Docker, a local SMTP catcher, Admin Web on Vite. Synthetic people only.

| Check | Result |
|---|---|
| API unit tests | 4061 passed |
| Admin Web tests / typecheck | 2480 passed / clean |
| `pd092-teacher-applications.spec.ts` (HTTP: form, tracking, permissions, full circle, skipped training, two rejections, form editing, private files) | 19 passed |
| Public form in real browsers | iPhone 14 (WebKit), Pixel 7 (Chrome): 4 steps, real image + video upload, tracking link; iOS Simulator Safari and Android emulator Chrome open the form and tracking page |
| Full circle through the staff UI | Sara: received → first interview → second → training (account created) → probation → contract. Omar: first interview → probation (training skipped, account created). Huda: rejected with a visible reason. Layla: rejected with none |
| Applicant page after each move | text is the owner's wording, word for word; the visible reason appears only when written |
| Management-only reason | not in the tracking API, the tracking page or any of the 15 e-mails caught |
| Permissions (live API) | super admin, Teachers manager, Teachers supervisor: list, open, note = allowed. Operations manager, Sales manager, a teacher, a parent: 403. No token: 401. Unknown tracking link: 404 |
| Admin Web inside the app's الإدارة tab | opened with `?embedded=1` on iPhone and Pixel sizes: no web bottom bar, menu reaches People → المعلمون الجدد |

Not run: the Flutter app itself (no app build before approval); the real app notification after the account exists (covered by the API test, not seen on a device); the Teachers-member "cannot accept or reject" case was run in the HTTP spec only.

Fixed during this run: hero title was dark on dark; the tracking timeline line crossed the text (class name clash with the staff page, whose classes are now `tap-*`); the staff Messages tab overflowed on phones; text links used `--accent`; staff writes missing from the legal ungated list; app-spec and workflow wiring for `APPLY_PUBLIC_URL` / `APPLY_ORGANIZATION_ID`.
