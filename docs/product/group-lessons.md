# Group lessons (PD-94): design and contract

Owner request 2026-12-28. This file is the contract every part of the work follows. Code name: **lesson group** (`LessonGroup`,
`lesson_group`, `/lesson-groups`). The word "group" alone already means a chat group in this repository. Arabic UI: **جروب**
(monthly group) and **كورس** (course); the academy is always **جَوِّد**.

## What exists after the database migration (20261228200000, already in this branch)
- `chat.lesson_group` (kind monthly|course, name, subject, teacher, ONE `supervisor_id`, optional `max_students`, `price_minor`,
  course dates and `lessons_total`, `trial_mode` none|private|group, `closed_at`).
- `chat.lesson_group_member` (learner, own `price_minor`, `price_kind` normal|grant|offer, `joined_on`, `left_on`, `renewal_on`).
- `chat.lesson_group_slot` weekly times; `chat.materialize_group_lessons(from, until)` makes ONE lesson per occurrence
  (the worker must call it next to `chat.materialize_lessons`).
- A group lesson is ONE `chat.lesson` row: `group_id` set, `learner_id` NULL, `kind = 'regular'`. The teacher double-booking
  constraint, "a held lesson has exactly one report" and the one-report-per-lesson key apply unchanged.
- `chat.lesson_attendance(lesson_id, learner_id, present, counted, private_note)`: one line per student. Absent students are
  `present=false, counted=true` (the lesson is counted, no make-up). The lesson's own outcome is the whole group's
  (held / teacher_apology / teacher_no_show / admin_cancelled / rescheduled). `student_no_show` and `student_apology` are
  refused on a group lesson by the database.
- `chat.lesson_group_credit` = a student's own ledger (lessons bought/granted/carried + the price paid, for "by value").
  `chat.lesson_group_lessons_left(member_id)`. A payment request with `lesson_group_member_id` + `lesson_group_lessons` credits
  the member's ledger when paid (trigger), so payments, receipts, department tag (sales/operations) and money-in books are the
  EXISTING flow. Such a request keeps `lessons_included` NULL so the private package is never credited.
- `chat.lesson_group_pay`: the group's hourly rate for its teacher (append-only; only the teacher-file finance gate reads or writes).
- `chat.lesson_substitute`: a substitute teacher for ONE lesson. `guard_lesson` allows a group lesson's teacher to change only
  with a row here written in the same transaction (`txid = txid_current()`).
- `chat.learner_busy(learner, from, to, except_group)` and `chat.lesson_group_clashes(group, from, to)`: students' clashes.
- `chat.lesson_owes_makeup` is false for group lessons. `lesson_counts` stays as is; payroll tells group lessons apart by
  `lesson.group_id IS NOT NULL`.
- `chat.trial_prospect.lesson_group_id`: a trial for the whole group.

## Rules (owner)
1. **Types.** Monthly group (cheaper version of a subject, monthly subscription). Course: start and end date, set number of
   lessons, one price. Name, subject, teacher, one responsible supervisor, times, optional max size (editable, no system limit),
   price. Minimum size **2**: a group can exist with fewer, but with 1 student left the responsible supervisor is alerted and
   nothing is moved automatically.
2. **Who manages.** Operations and Sales (and the super admin) create groups, add/remove students, set price, grants, offers.
   The teacher's hourly rate for a group: ONLY the Teachers department manager or the super admin (`canViewFinance` gate +
   `teacher_files.finance` key). Operations and Sales never see it, nor any group pay.
3. **Schedule.** One block, a clearly different shape AND colour from private lessons (not a supervisor colour, not red = free,
   not orange = clash, not the blue/grey states). Label e.g. "فقه، 6 طلاب"; opening it lists the students. Clash checks cover
   the teacher and every student. Appears in each student's schedule and in every existing schedule view. Mobile keeps the true
   grid.
4. **Price.** Per student fixed; one student may be lower or zero, marked "منحة" (grant) or "عرض" (offer). Monthly: each
   student renews on their own date (`renewal_on`). A late joiner pays only for the remaining lessons (course: lessons left
   in the course; monthly: lessons left in the current cycle). Payments use the existing payments/accounting flow with the
   existing sales and renewal credit rules. A grant is recorded as a credit with source `staff` (NOT a payment), so a zero price
   never becomes the family's "first paid subscription".
5. **Attendance and report.** ONE report per group lesson (what was covered, homework) posted ONCE to all the group's parents.
   Everyone present by default; the teacher unticks the absent. Optional private note per student, visible ONLY to that
   student's parent and the staff who already see that student's reports; it is never in the group card or group chat. An
   absent student's lesson is counted, no make-up. A parent never sees another student's price, grant, offer, absence or note.
6. **Teacher absence.** Default: the lesson is postponed for the whole group (a new lesson, nobody loses a lesson, no make-up
   owed per student). The responsible supervisor may choose a substitute teacher instead (`lesson_substitute`). Existing teacher
   absence rules still apply (leave approval etc.).
7. **Pay.** Group hours are paid at the group's own hourly rate, once per lesson whatever the number of students, only when the
   report is submitted. NO +10 EGP bonus (KPI or by name) on group hours. Group lessons and students are NOT counted in the
   rate-by-number-of-students tiers (branch feat/teacher-rate-by-students, PD-92, not ours). The payslip shows group hours on
   their own line (`group_hours`) with their rate. Full/part-time salaries unchanged.
8. **Group chat.** One chat per group (conversation type `class_group`, already allowed by the database, nothing creates it yet,
   old apps already render it as a group): the teacher, all the group's parents, the responsible supervisor, plus management
   as in existing chats. Membership follows the group when a student joins or leaves. The contact-sharing block applies.
   Existing per-student chats stay. Parents must not see each other's names beyond what is unavoidable: hide the member list,
   read receipts and "seen by" between parents.
9. **Moving.** Private to group, group to private, group to group: remaining lessons carry over by VALUE
   (remaining lessons x price per lesson of what they bought), the student may pay extra for more lessons, the calculation is
   shown BEFORE confirming (preview then confirm). Nothing automatic.
10. **Trials.** Per group: none, a private trial, or one trial for the whole group. A student who took a private trial can then
    subscribe to a group. The teacher is paid for a group trial, at the group rate, if at least one student subscribes. Private
    trial rules stay.

## API contract (REST, Arabic error messages like the rest of the API)
Module `apps/api/src/lesson-groups/` (groups, members, slots, prices, moves) and extensions in `apps/api/src/lessons/`.

```
POST   /lesson-groups                       create (kind, name, subject, teacherId, supervisorId, maxStudents?, priceMinor, currency?, startsOn?, endsOn?, lessonsTotal?, trialMode?, slots[])
GET    /lesson-groups?status=&teacherId=    list: id, name, kind, subject, teacher, supervisor, studentCount, maxStudents, priceMinor (staff)
GET    /lesson-groups/:id                   detail: members (learner, priceMinor, priceKind, renewalOn, lessonsLeft) for staff; slots; alerts[]
PATCH  /lesson-groups/:id                   name, maxStudents, priceMinor, supervisorId, trialMode, closed
PUT    /lesson-groups/:id/slots             replace weekly times (clash-checked against the teacher AND every student)
POST   /lesson-groups/:id/members           {learnerId, priceKind, priceMinor?, joinOn?}: late-join proration returned
GET    /lesson-groups/:id/join-preview?learnerId=&joinOn=   {lessonsLeft, pricePerLessonMinor, amountDueMinor}
DELETE /lesson-groups/:id/members/:learnerId
POST   /lesson-groups/:id/payment-requests  {learnerId, lessons?}: through the EXISTING payments service
POST   /lesson-groups/moves/preview         {learnerId, from:{type, groupId?}, to:{type, groupId?}} -> remaining value, new lessons, extra to pay
POST   /lesson-groups/moves                 same body + {extraLessons?, confirm:true}
GET|PUT /lesson-groups/:id/teacher-rate     {hourlyRate, currency, effectiveFrom}  (finance gate only)
POST   /lessons/:id/substitute              {teacherId, reason?}  responsible supervisor / managers
POST   /lessons/:id/postpone                postpone the whole group's lesson (default on teacher absence)
POST   /lessons/:id/group-report            {covered, homework, absentLearnerIds[], notes[{learnerId, note}]}  teacher
GET    /lessons/:id/group                   students and attendance (staff/teacher: all; family: own line only, no prices, no others)
```
Permission keys: reuse the existing catalogue; add `lesson_groups.view` / `lesson_groups.manage` if a route spec demands a key
(bundle for Operations, Sales, super admin; NOT for teachers/parents). The teacher rate stays on `teacher_files.finance`.

## Privacy checklist (tests required)
- A parent's lesson list/DTO for a group lesson contains the group name, student COUNT, time, and this student's own attendance
  and private note only. Never other students' names, prices, offers, absences, notes.
- The group card/chat message never contains prices, absences or private notes.
- Operations and Sales responses never contain `lesson_group_pay`.

## Old app versions
A group lesson row has `learnerId = null` like a trial. The server sends a compatibility title (group name + count) in
`learnerName` for old teacher builds. Unknown chat card kinds are avoided: the report is the existing `lesson_report` card.

## End-to-end test, 2026-12-29 (fixes and open questions)
Fixed: changing a group's teacher (coming lessons follow, past ones stay); a cancelled day is not revived by a weekly-time change;
the edit dialog now changes the teacher and the weekly times; the supervisor and student pickers asked `/learners?limit=200` (the server
allows 100, so they were empty); "Request payment" now asks for a number of lessons (a renewal at 0 left was refused); paying a group request
no longer ALSO opened a private package (`PaymentLedger.openSessions`); the Teachers manager can reach the teacher-rate panel; moving to
private lessons asks for the private lesson price and the move calculation shows the real fields; "needs renewal" badge at 0 or fewer lessons.
Numbers (payslip and lessons left, before/after each case): `apps/api/test/integration/group-lessons-numbers-pd094.spec.ts`.
Open for the owner: the renewal date is set only at join (1st of next month) and never moves after a payment; a granted student has no way to
receive lessons after the first cycle (a grant cannot be paid for, and there is no "grant more lessons" button); a lesson reported after the month's
slip is approved is not paid in that slip.

## Courses with several subjects, several supervisors, substitutes (2026-12-29)

- **Subjects.** A course may have several subjects. The group's own `subject`/`teacher_id` stay the FIRST subject, so existing groups are unchanged; each extra subject is a row of `chat.lesson_group_subject` (own teacher, own weekly times through `lesson_group_slot.subject_id`). A group lesson must be taught by its subject's teacher (`chat.group_lesson_teacher_ok`, enforced in `guard_lesson`). Two subjects of one group never overlap in time. The same teacher may teach several subjects, in one course or across courses; nothing is unique per teacher.
- **Pay.** Unchanged in kind: each held lesson with a report is paid once, to the teacher on the lesson, at the rate in force that day. `lesson_group_pay.teacher_id` (optional) gives one teacher their own rate in the group; a teacher without one is paid the group's rate. A substitute is paid for the lesson they gave; the original teacher is not.
- **Substitutes.** One lesson: `POST /lessons/:id/substitute` (as before). A FIXED substitute per subject (`substitute_teacher_id`, optional, never the subject's own teacher) is only suggested and preselected in that step (`suggestedSubstitute` on `GET /lessons/:id/group`); nothing is changed by itself.
- **Supervisors.** The first supervisor stays `lesson_group.supervisor_id` (+ `supervisor_responsibility` note); extras are `chat.lesson_group_supervisor` rows. Every listed supervisor can read the group, its lessons and calendar and is in its chat. The written responsibility is a note, not a permission; managing a group is still Operations, Sales and the super admin. `chat.lesson_group_supervisor_ids(group)` lists them all.
- **API.** `POST/PATCH/DELETE /lesson-groups/:id/subjects[/:subjectId]`; `supervisors: [{staffId, responsibility}]` and `subjects: [...]` on create; `supervisors`, `subject`, `substituteTeacherId` on PATCH; `teacherId` on the teacher-rate PUT.
