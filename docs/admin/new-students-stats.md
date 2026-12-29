# New Students: the numbers (families and students who joined)

Top of **الطلاب الجدد** (`/trials/new-students`): this month's new families and students, a supervisor filter,
a chosen period against the one before it, and a month-by-month table with a chart.

Route: `GET /api/v1/trials/new-students/stats?from=&to=&supervisorId=&months=` (`new_students.view`).
Code: `apps/api/src/new-students/new-students-stats.ts` (the rule, pure), `new-students-stats.service.ts` (the SQL),
`apps/admin-web/src/features/trials/NewStudentStats.tsx`.

## The rule: which day a student counts on

A student is counted **once**, on the day they **joined**. Never on the day someone typed them into Chat.

1. **Typed join day** (`chat.person_occasion.joined_on`, the "join day" on the student): it wins (only a day staff set, `joined_source = admin`; a backfilled day is the entry day and is ignored). It is how an old
   student moved into the system keeps the real month. Set with `POST /learners/:id/enrollment { joinedOn }`
   (the child's supervisor, the managers, the super admin: the existing `manage_enrollment` gate).
2. Otherwise the day (academy zone) of the student's **first subscription of any kind**, but only when that first
   subscription is a **paid** one (`payment_request`, `instalment_plan` or `payment`; voided ones are ignored). A student whose first credit is
   `carried_over`, `backfill` or `staff` is an old student: a later renewal is not a joining.
3. Otherwise **unknown**: counted in no month, shown apart as "تاريخ الانضمام غير معروف", with a button to set the day.

A **family** counts on the day its first student joined; a sibling who joins later adds a student, not a family.
A renewal or an added subject is never a new student. The payroll's own "first paid subscription" test uses the same idea.

## Who sees which families

Exactly the families `chat.staff_owns_family(viewer, family)` allows (super admin, Operations and Sales managers, the
children's supervisor or the one standing in for her, the family's Sales owner). The supervisor choices are drawn from
those families only; a supervisor outside them is refused. No phone, e-mail or sign-up code is returned.

## Not in the mobile app

The Flutter app has no New Students page (searched `lib/` and `test/`), so there is nothing to add there.
