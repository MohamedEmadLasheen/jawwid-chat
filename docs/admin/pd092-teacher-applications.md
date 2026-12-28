# PD-92: Teacher applications (the application circle for new teachers)

Record: `docs/product/pd-registry/PD-92.md`. Migration: `supabase/migrations/20261228110000_chat_teacher_applications.sql`.
Code: `apps/api/src/teacher-file/applications/`. Tests: `apps/api/test/unit/teacher-applications/`, `apps/api/test/integration/pd092-teacher-applications.spec.ts`.

## The circle

1. A new teacher opens the public page `/apply` (Arabic, RTL, no app, no account), answers 4 short steps and submits.
2. They get a private tracking link `/apply/status/<token>` (shown on screen and e-mailed). It shows their own stages, the stage message and what they need to do.
3. The Teachers department (page **المعلمون الجدد**, Teachers → `/teachers/applicants`) reviews, schedules interviews and moves stages.
4. Entering **تحت التدريب** (or **تحت الاختبار** when training is skipped) creates the teacher account through the existing add-teacher flow
   (`TeacherOnboardingService.add`), with the sign-in code e-mailed the way the system already does.

Stages: `received` في انتظار المراجعة › `first_interview` في انتظار الانترفيو الأول › `second_interview` الانترفيو الثاني (skippable) ›
`training` تحت التدريب (only if needed) › `probation` تحت الاختبار (no fixed length) › `contract` تم التعاقد. `rejected` from any stage that is not final.

## Who may do what (decided in `teacher-application-gate.ts`, never in the route)

| | super admin | Teachers manager | Teachers member | any other department's manager / staff | applicant |
|---|---|---|---|---|---|
| list, open an application, notes, files | yes | yes | yes | no (403) | only their own tracking page |
| received → first interview, first → second interview, training → probation | yes | yes | yes | no | no |
| accept (interview → training/probation), contract, reject, confirm disabling an account | yes | yes | **no** | no | no |
| edit the form's questions and the saved texts, edit one applicant's message | yes | yes | yes | no | no |

Routes use `@SelfService()` (any signed-in caller), so the guard of the route layer cannot be what stops another department: the service does, with the department row of the caller.

## Public endpoints (`/api/v1/apply`, no sign-in)

| | |
|---|---|
| `GET /apply/form` | `{ formToken, minFillMs, steps[{step,title}], questions[{id,key,step,kind,label,help,options,required,locked}], limits }` |
| `POST /apply/uploads` | `{ formToken, questionKey, fileName, mimeType, byteSize }` → `{ uploadId, uploadUrl, method:'PUT', headers, expiresAt }`. The browser PUTs the bytes straight to storage (XHR, for progress). |
| `POST /apply/uploads/:id/complete` | `{ formToken }` → `{ ok }`; the API reads the stored bytes' first bytes and size; a mismatch deletes the object and answers 400. |
| `DELETE /apply/uploads/:id?formToken=` | removes a draft file |
| `POST /apply` | `{ formToken, website (honeypot, leave empty), answers: { [question key]: value } }` → `{ ok, trackingToken, trackingPath }`. File and video questions take `{ uploadIds: string[], links: string[] }`; yes/no a boolean; multichoice an array. A 400 carries `error.detail.field` and `fields[{field,message}]`; 409 = an open application with this e-mail exists; 429 = limits. |
| `GET /apply/status/:token` | the applicant's own page: `{ name, subject, submittedAt, stage, stageLabel, rejected, stages[{key,label,state:done|current|upcoming,reachedAt}], message{body,at}, interview{at,timeZone,meetingLink}, trialInstructions, visibleReason }`. Never the management-only reason, notes, staff names or other applicants. |

Spam and abuse: form token (HMAC, 3 h, minimum fill time), a honeypot field, the Redis login limiter per form session / e-mail / source IP, an
allow-list of upload types with size caps (image ≤ 10 MB, PDF ≤ 15 MB, video ≤ 200 MB), the stored bytes are sniffed, and
files are private (signed read URLs for staff only, 5 minutes). One open application per e-mail.

## Staff endpoints (`/api/v1/teacher-applications`)

`GET /access` · `GET /?stage=&subject=&q=` (`{items, counts, total, canManage}`) · `GET /:id` · `GET /:id/files/:fileId/url` · `POST /:id/notes {body}` ·
`POST /:id/stage {to, interviewAt?, timeZone?, meetingLink?, messageOverride?, visibleReason?, internalReason?, disableAccount?, sendEmail?}` ·
`PATCH /:id/interview {interviewAt, timeZone, meetingLink?, sendEmail?}` · `PUT /:id/message {body, sendEmail?}` · `POST /:id/message/send` ·
`POST /:id/disable-account` · `GET /by-teacher/:teacherId` · form: `GET|POST /form/questions`, `PATCH|DELETE /form/questions/:questionId`,
`POST /form/questions/reorder {order:[{id,step}]}`, `GET /form/texts`, `PUT /form/texts/:key {body}`.

Rejection has two fields: `visibleReason` (optional, shown to the applicant and added to their message) and `internalReason` (management only, never in
`/apply/status`, the e-mail or any applicant-facing response). If the applicant already has an account, `disableAccount` (true/false) is required: without it the API answers
409 `needsDisableConfirmation`, and with `true` the existing offboarding flow runs.

## Messages

Each stage change writes one `teacher_application_message` row (the text shown on the tracking page), e-mails it with the tracking link, and, once the
teacher account exists, schedules the app notification `teacher_application_stage`. The saved texts are `chat.teacher_application_text`
(the owner's wording; `{الاسم}` first name, `{الموعد}` interview time in its own time zone, `{الملاحظة}`/`{السبب}` for a visible rejection reason).
An applicant's own wording is a new message row (`edited = true`); the saved text never changes. `whatsappUrl` on the application is `wa.me/<number>?text=` with the
same text (message + trial instructions + meeting link + tracking link).

Trial lesson instructions are sent with the first interview: the subject's text, `trial.all`, and `trial.dialect` for every subject except English.

## Settings

`APPLY_PUBLIC_URL` (e.g. `https://admin.example.com`): the origin the tracking links in e-mails and WhatsApp use. Without it (outside local/test) the e-mails go without a link and the staff view shows none.
E-mail uses the existing `SMTP_URL` + `RECOVERY_MAIL_FROM` channel; with neither set the circle works and the e-mail is skipped (`emailed: false`).
Storage CORS: the bucket must allow `PUT` from the Admin Web origin (the public page uploads straight to storage).

## Known limits (stated, not hidden)

- Abandoned draft uploads (never submitted) stay in storage until a clean-up job removes them; none is written yet.
- Staff hiring is not built; the tables are named for teachers. The question/stage/message model is generic enough to copy later.
- The teacher's file shows a link back to the application (files and answers live with the application, not copied).
