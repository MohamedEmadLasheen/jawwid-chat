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
- `POST /learners/:id/subjects {courseId, teacherId, supervisorId?, sameChat:boolean}` (`sameChat` only when teacher = the student's teacher: case B, links the student's chat; otherwise case A creates the subject's own student group chat with `conversation.subject_id`)
- `PATCH /learner-subjects/:id {teacherId?, supervisorId?: uuid|null}` (teacher change re-points the subject's open lessons and slots only)
- `POST /learner-subjects/:id/packages {lessons, planMonths?, startsOn?, note?}`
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
