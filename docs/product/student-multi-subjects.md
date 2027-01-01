# Several subjects per private (1:1) student

Status: design after the code audit (2026-12-29). Branch `feat/student-multi-subjects`, from `production`.
Group lessons (#872) are a different feature and stay as they are.

## What the audit found
Everything on the money, lock and schedule side is keyed by `learner_id` alone:

| Area | Today | Assumption |
|---|---|---|
| Package ledger | `chat.learner_subscription` (many rows per learner already) | pooled into one balance (`learner_lessons_used`) |
| Lock | `chat.package_lock` PK `learner_id`; `chat.package_extra_grant` | one lock, one extras counter per learner |
| Chat lock | `conversation_package_closed`: closed when every learner with a package is closed | per learner |
| Teacher | `chat.learner.teacher_id` | one teacher; guards `guard_lesson`, `guard_learner_schedule_slot`, `materialize_lessons` compare to it |
| Chat | `conversation_one_group_per_learner` unique index | one student group per learner |
| Course/package size | `chat.learner_enrollment` PK `learner_id` | one course |
| Supervisor | `chat.learner_supervision` PK `learner_id` | one supervisor |
| Renewal | `chat.renewal_request` unique (learner, day) | one per child per day |
| Slots | `scheduling.service.ts` ends ALL a learner's slots | one schedule |
| Parent app | `/me/billing` one `subscriptions[]` row per child | summed counter |
| Pay tiers | `teacher_student_days`, `countStudents` | distinct learner per teacher: rule 3 already holds if teacher is found per subject |

## Design (additive; NULL = today's behaviour)
New table `chat.learner_subject` (id, organization_id, learner_id, course_id, teacher_id, conversation_id, supervisor_id null, ended_at).
Existing students have no rows: they keep working through `learner.teacher_id` (the "primary subject").
A nullable `subject_id` is added to: `lesson`, `learner_schedule_slot`, `learner_subscription`, `package_lock`,
`package_extra_grant`, `payment_request`, `renewal_request`, `conversation`.
Lock, balance and extras functions take an optional subject; without it they do what they do now.
Case A: one `learner_subject` + one student group chat per teacher. Case B: several subjects, same teacher, one chat;
the chat is closed only when all its subjects are closed (rule 1); one subject closed stops only that subject's lessons.
Rule 2: `learner_subject.supervisor_id` overrides `learner_supervision` for that subject only.
Rule 3: payroll counts distinct learner per teacher; the teacher lookup reads subjects as well as `learner.teacher_id`.

## Defaults chosen (owner delegated)
- Renewal and price are per package; renewing one never touches another.
- Operations and Sales add a subject/package with today's permissions.
- No commission at all for an added subject's packages (owner, 2026-12-29: "no commission for now"). The primary subject is unchanged.
- Old apps: `/me/billing` keeps one row per child with the summed legacy fields; per-subject packages come in a new optional
  `packages[]` array. Renewal without a subject keeps its old meaning.
- Stop/reactivate account stays whole-student (not asked per subject).

## Migration slots (unconfirmed by the lead)
20261229210000 (one migration: tables, columns, functions). Additive; rollback in `db/rollback/`.

## Built so far
Migration `20261229210000_chat_student_subjects.sql` (written, NOT yet run against a database). Owner, 2026-12-29: no commission for an added
subject's packages for now: the added-subject packages live in `chat.subject_package`, which the payroll award query never reads.
Decision: subject packages are a separate table (not a column on `learner_subscription`) so every existing balance, card, commission and
old-app flow stays byte-identical; the cost is a second small ledger, kept to the same shape.

## API contract (all new; nothing existing changes shape except optional fields)
Subject id `null` = the primary subject. Permissions: Operations, Sales, super admin as for adding a package today; extra lessons as
`chat.can_grant_subject_extra_lessons`.
- `GET  /learners/:id/subjects` -> `[{id, isPrimary, course:{id,name}|null (null for the primary subject of a student with no enrolment course; clients show a neutral label), teacher:{id,name}, supervisor:{id,name}|null, conversationId, package:{included,used,left,state:'open'|'closed'|'none'}, extrasLeft}]`
- `POST /learners/:id/subjects {courseId, teacherId, supervisorId?, sameChat:boolean, lessons, planMonths?, startsOn?, note?, schedule:[{weekday,time}], durationMinutes?}` (PD-102: the package and at least one weekly time are required; see the last section) (`sameChat` only when teacher = the student's teacher: case B, links the student's chat; otherwise case A creates the subject's own student group chat with `conversation.subject_id`)
- `PATCH /learner-subjects/:id {teacherId?, supervisorId?: uuid|null}` (teacher change re-points the subject's open lessons and slots only)
- `POST /learner-subjects/:id/packages {lessons, planMonths?, startsOn?, note?, schedule?, durationMinutes?}` (PD-102: `schedule` replaces the subject's weekly times; without it the subject must already have some)
- `POST /learner-subjects/:id/extra-lessons {lessons, reason}`
- Existing schedule-slot and lesson-create endpoints take optional `subjectId`.
- Lesson, schedule, report, remaining-counter and student-page payloads add optional `subject: {id|null, name} | null`, present only for a student who has added subjects (so an old student's payloads are unchanged).
- `/me/billing`: the legacy one-row-per-child fields stay (primary subject only); new optional `packages: [{subjectId|null, subjectName, lessonsIncluded, lessonsUsed, lessonsLeft, state}]` per child.

## QA fixes (2026-12-30)
- `GET /learners/:id/schedule-options?subjectId=` returns `current` for that subject only (no subjectId = the primary subject's times only).
- Re-saving a subject's own times is accepted (the free-time check now ignores the subject's own times).
- A clash with the student's other subject says `... clashes with another subject of the same student ...` (Admin shows Arabic/English copy), not "not a free time for this teacher".
- `GET /learners/:id/profile` `schedule[]` carries `subject` per weekly time for a student with added subjects.
- `packageClosure.children[]` carries `subject: {id|null, name}` for a student with added subjects, and the parent/teacher notices and the chat closing card name the subject(s). Unchanged for a student without added subjects.

## Registering a new student in several subjects (2026-12-30)

No migration: it reuses the #877 tables (`learner_subject`, `subject_package`, `payment_request.subject_id`).

**Where.** "Add a subject" sits under the first subject in the trial subscription form (sales), and in the manual "Add family / Add child" intake dialog. Up to 5 added subjects per child. One subject = today's page, unchanged.

**API.**
- `subjects: [{course, teacherId, supervisorId?, lessons, packagePrice, schedule}]` on the form child and on the intake child (`priced:false` in intake).
- `subjectSupervisors: [{child, subject, supervisorId}]` on trial Assign. The default is the first subject's supervisor.
- `GET`/`POST /learners/:id/registration-payment` (`billing.record`): one payment split across the packages in order, or an explicit split; a partial payment is allowed; or one subject at a time.

**Defaults chosen.**
- All of it is created in the same transaction as the enrolment/intake. A time the teacher cannot take, or a clash between subjects, refuses the whole save. The first subject's own times stay best-effort, as today.
- A subject taught by the student's own teacher shares the student's chat (one group, a package each). Other teachers get their own group (#877).
- A supervisor equal to the student's is stored as "follows the student".
- Each added subject has its own supervisor in both routes (trial Assign dialog, and the manual Add family / Add child screen); the default is the student's own. The manual screen offers the academy's Operations supervisors (`supervisors` in the intake options) and the server refuses any other id.
- The added subjects' package is a `subject_package`, so no commission and never a renewal. A trial-path package opens when it is paid in full; an intake package opens at once.
- Payment is a separate step after Assign. A subject whose package is already paid in full refuses a second registration payment.
- Counting: one enrolment per student, so one new student in the #879 statistics.
- The mobile app has no student-registration screen; it is unchanged.

## One subject list, and a package always comes with weekly times (PD-102, 2026-12-31)

Owner request after trying "Add subject" on a registered student's Subscription tab.

**The subject list.** It is the academy's `chat.course` rows (Operations types them; no list lives in code). Migration
`20261231150000_chat_course_list_complete` completes it, matching by Arabic-normalised name (ة=ه, أإآ=ا, ى=ي, no diacritics, spaces or leading ال)
so the live spellings are recognised and never duplicated:
- kept: قرآن، قرآن وتأسيس، قرآن وقاعدة نورانية، قرآن ولغة عربية;
- on their own: لغة عربية (today's "عربي" is renamed), تأسيس لغة عربية، قاعدة نورانية، إنجليزي (no "Quran and English");
- added: تربية إسلامية، كيمياء، فيزياء، أحياء، تاريخ، جغرافيا، تربية وطنية، رياضيات، علوم;
- retired from new choices (`is_active = false`, never deleted, every student/lesson/package keeps it): "قرآن وانجليزي" and the second spelling "قران".
New courses have no category (read as "other"): which course the student-count pay tier counts (PD-93) is Operations' call.
Every change is written to `chat.course_list_change`; `db/rollback/20261231150000_chat_course_list_complete.down.sql` undoes exactly that.
Every place that picks a subject now offers this one list (a searchable picker over the active courses): first registration (Add family /
intake), the trial route's subscription form, and "Add subject" on a registered student. A name already on a form that is not in the list stays selectable.
Teacher matching is not by course (there is no teacher-to-course table; the teacher-application subjects are a separate list), so the new
courses need nothing there; a subject's own chat is titled `<student> · <course> · Jawwid` from the course name as stored.

**Weekly times.** A subject has lessons only because it has weekly times (they are what the group, the lessons, the reports and the closing follow).
- Adding a subject takes, in one save: course, teacher, supervisor, lessons, plan, start date, weekly days and hours, lesson length. Package and times are
  saved with the subject in one transaction (`schedule` and `lessons` required; a clash or a teacher who is busy saves nothing).
- "Add package" shows the subject's current times, filled in and changeable; a subject with none asks for them (button "Set the times").
  The server refuses a package when the subject has no times and none were sent.
- One student cannot be in two lessons at once: the new times must not overlap another subject's (the main one included). The screen says it before
  saving, naming both subjects; the server says the same (400).
- `GET /learners/:id/subjects` now returns each subject's `times` and `durationMinutes`; a subject without times shows "no weekly times" on the Subjects card.
- Subjects added before this change may have no times (the old dialogs never asked); they show the warning and are fixed with "Set the times".


## PD-102: change lesson times from inside a group

The group info sheet has a "Change lesson times" (تغيير المواعيد) button next to change teacher / change supervisor. It lists each child of the group and, under each child, each subject with its days, hours and lesson length. Tick what changes and save: one request (`POST /schedule-batch`) applies every change together or none. The clash check runs on the final times, so two subjects can swap times; two subjects at the same time stay refused. Permission and rules are the same as changing times on the student's page (`schedule.manage` plus the per-child check): primary and backup supervisor, manager, super admin. Only upcoming, unreported lessons move; finished lessons, reports and the package count stay. One teacher still cannot hold two children at the same time (a slot is free only if no other child of that teacher has it).
