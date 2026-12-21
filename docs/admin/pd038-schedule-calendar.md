# PD-38: the scheduling calendar

The academy's class schedule for the administration: day, week and month views
over every teacher, with shifts, empty in-shift time, supervisor colors,
combinable filters and a statistics bar. Approved by the department head on
2026-10-26. P1 is the API and the Admin Web academy view. P2 is the teacher's
own calendar in the app and on the teacher web portal.

## Rules

- **The source is the lessons system.** The calendar reads `chat.lesson` rows
  (PD-11 materialized lessons, PD-15 outcomes, PD-31 moves, PD-30 holds), PD-26
  leave and days off, and PD-11 availability. It never expands weekly slots
  itself.
- **Categories.**
  - *Full shift* defaults to 12:00–19:00 and *part shift* to 14:00–18:00, both
    Saturday to Thursday. The defaults live in the config keys
    `schedule.shift.full_shift` and `schedule.shift.part_shift`.
  - Each teacher's windows can be edited, and a split shift is two windows.
  - An *hourly* teacher's working hours are their availability.
  - A teacher with no pattern yet is `unset`: their availability shows as
    working hours, and their empty time is not shown in red.
- **Patterns are effective-dated.** `chat.teacher_work_pattern` holds a
  category, a time zone and `valid_from`/`valid_to`, with
  `chat.teacher_work_window` rows for the shift windows.
  - A change starts **today or later** (academy calendar). It closes the
    pattern in force on that day, so a past month keeps the shift it was
    worked under.
  - A change may not start before the latest pattern began.
  - "Also make these the bookable hours" is offered only for a shift that
    starts today, because bookable hours change at once. The shift and the
    hours are written in **one transaction**.
- **Working hours keep their history.** Availability is still replaced as a
  whole (PD-11), but a trigger archives the removed rows with the span they
  were in force (`chat.teacher_availability_archive`). The capacity reads the
  version in force on each day, so a past month's numbers do not move when
  the hours change. Days before the first recorded version use that first
  version.
- **Teachers who left.** After `left_at`, a teacher has no shift or hours, so
  no red empty time. A teacher who is inactive with no leaving date is not
  listed.
- **What fills a shift.** The shift is split into four parts, in this order:
  1. *Booked*: any lesson reserved for a student, whatever its outcome.
     Trials count; overlapping lessons are merged, so nothing is counted twice.
  2. *Paused*: a suspended lesson, either a staff suspension or a PD-30
     payment hold.
  3. *Leave*: approved leave and days off.
  4. *Empty*: what is left. This is the calendar's red.

  Booked time outside the shift is *outside* and is shown apart.
  `utilization = in-shift booked ÷ (shift − in-shift leave)`.
- **One definition per number.** `chat.calendar_capacity(org, teachers,
  from, to, zone)` computes everything above per teacher and per day of the
  viewer's zone, with multirange arithmetic, so DST is handled. The calendar's
  red blocks, the month cells, the statistics bar and the Teacher File's
  workload all read it.
  - The workload is one partition:
    `available = bookedWithin + pausedWithin + free`, plus `outside`.
  - `scheduledMinutes` keeps its PD-11 meaning (every lesson), so
    available − scheduled is not free.
  - The teacher's own `GET /stats/me` workload changes with it.
- **Performance.** For a month of 100 teachers (24,800 lessons), the capacity
  alone takes about 0.2 s, and stats and the month summary well under a second
  (measured in the integration spec).
  - Each read is **one statement**, so the capacity is computed once.
  - JIT is off for the capacity function.
  - The PD-30 superseded-hold check runs only for system holds.
- **Filters.**
  - *Teacher-level* filters (teacher, category, utilization band, empty hours)
    choose the rows.
  - *Lesson-level* filters (supervisor, student, status, kind, time of day)
    choose the highlighted lessons and the teaching numbers. Lessons that don't
    match are shown as "other bookings".
  - **Capacity always counts every lesson of a shown teacher.** `onlyMatching`
    (default on) hides teachers with no matching lesson.
- **Supervisor colors.** `chat.staff_calendar_color` stores one key from a
  palette of 12 for each Operations supervisor or the Operations Manager.
  The Operations Manager or the super admin sets it. No staff name appears in
  source code (G-20).

## Who sees what

| Viewer | Calendar | Children's names | Shifts | Colors |
|---|---|---|---|---|
| Super admin | academy | all | edit | edit |
| Teachers Manager | academy | all | edit | — |
| Teachers department member | academy with PD-35's strict switch off; with it on, **their assigned teachers only** (`staff_supervised_teacher_ids`; another teacher answers 404). The Teachers Manager always sees the academy | all, within scope | — | — |
| Operations Manager | academy | all | — | edit |
| Operations supervisor | academy capacity | own children only; other lessons are anonymous colored blocks | — | — |
| Teacher, parent, Sales | refused (`COMM.LESSON_DENIED`) | | | |

An Operations supervisor who filters by a child outside their scope gets
`COMM.LESSON_NOT_FOUND`. `GET /lessons/access` returns `calendar: true` to
everyone in the first five rows.

**Scope is the union of every basis a person holds.** No single check is final:
- An Operations Manager who also supervises teachers keeps the academy.
- An Operations supervisor who also supervises teachers keeps their own children, and their assigned teachers' lessons are named too.
- Reading and saving a work pattern use the same scope, so a teacher outside it is not found before anything is written.

The department guards make some of these combinations unreachable today. The rule is still proven in `test/unit/calendar/calendar-scope.spec.ts`.

## Lessons and figures: one rule

A lesson belongs to the window it **starts** in, which is the day it is drawn on. The calendar's lesson lists, the lesson counts, distinct students and teaching hours all follow this rule, and teaching hours count the whole lesson. Capacity (shift, booked, empty, leave) is by time: it keeps the part of a lesson that falls inside the window.

## API

All reads take `from` and `to` as days in the academy's zone (`to` is
exclusive; the window is at most 42 days). They also take the filters
`teacherIds`, `categories` (`full_shift,part_shift,hourly,unset`),
`supervisorIds` (uuids, or `none`), `learnerIds`, `statuses`
(`active,trial,paused,moved`; the default leaves out `moved`), `kinds`,
`weekdays` (ISO), `timeFrom`, `timeTo`, `utilization` (`lt50,50to80,gte80`),
`emptyMinutesGte` and `onlyMatching`. Lists are comma-separated.

| Route | Returns |
|---|---|
| `GET /calendar/options` | zone; viewer `{staffId, scope, canEditShifts, canEditColors}`; palette; teachers (with their current category); Operations supervisors with `colorKey`; the learners the viewer may filter by |
| `GET /calendar` | `teachers[]` (category, totals, utilization); `days[]` per teacher and day: `shift`, `work`, `leave`, `empty`, `free` as `[[from, to], …]`; `lessons[]` (status, `colorKey`, `matches`, `outsideShift`; named or `anonymous`) |
| `GET /calendar/summary` | `teachers[]`, plus `cells[]` per teacher and day: minutes, utilization, lesson and match counts |
| `GET /calendar/stats` | `teaching {lessons, bookedMinutes, heldMinutes}`; `students {distinct, trial, paused}`; `capacity {…minutes, utilization}`; `teachers[]` |
| `GET /teachers/:id/work-pattern` | `today` (the earliest start), patterns newest first, and the category defaults. A change's `reason` is shown to the Teachers department and the super admin only |
| `POST /teachers/:id/work-pattern` | `{category, timezone, validFrom, windows?, reason?, applyToAvailability?}`. For a shift, `windows` defaults to the category's default. `applyToAvailability` (default on) also makes the shift the bookable hours |
| `POST /org/staff/:id/calendar-color` | `{colorKey}`, or `null` to clear it |

## Admin Web (`/schedule`)

- **Navigation:** offered under People when `GET /lessons/access` says
  `calendar`. The super admin has it beside the portal's sections.
- **Views:**
  - Day (the front page, `/schedule` with no view; owner, 2026-12-19): the **day board**, on desktop and phone alike (a phone
    gets the same grid, smaller; never a list). Seven day buttons (Sat–Fri, opens on today) and the prev/next arrows pick the
    day. Teachers are thin rows grouped full-time, part-time, hourly, unset (each group a very pale tint); time runs across
    for 24 hours in 30-minute columns (lessons sit at their exact minute, so `:15` starts and 40/45-minute lessons are
    exact), on the 12-hour clock. One scroller holds both axes; the names and the time header stay put. It opens at the
    current time with a red now line. A strip above the rows counts lessons per half hour (tap lists them). Free red: hourly
    = the whole day, full/part time = inside the shift (work pattern; default 12–7 PM / 2–6 PM), unset = none; outside the
    shift is grey. Tools: hide teachers with no lessons, compact/detailed zoom, a display zone (Cairo, UAE, KSA, Qatar, UK,
    US Eastern/Central/Pacific; display only), and "who is free" (`/calendar/find-free`). A lesson tap shows Cairo and the
    chosen zone.
  - Week: Saturday–Friday, each cell a strip of that day.
  - Month: teacher × day heat cells from `/calendar/summary`; clicking a
    cell opens that day.
  - Times are on the academy's clock and labelled as such.
- **One state, in the URL:** the view, the date and every filter, so a
  filtered view can be shared. The calendar and the stats bar send the same
  query string.
- **Operations supervisors** open on their own students (`supervisorIds`
  defaults to them once per visit). Clearing the filter shows the academy.
- **Built in-house**, with no calendar library:
  - CSS grid with logical properties, so `dir="rtl"` mirrors the time axis;
  - rows use `content-visibility: auto`, so 100+ teachers stay cheap.
- **Legend**, matching the owner's reference:
  - supervisor chips (clicking one filters);
  - a red outline for empty time, grey for outside the shift, hatching
    for leave;
  - solid, dashed or dotted borders for active, trial or paused lessons.

  Every state is a shape as well as a color.
- **Palette:** `features/schedule/palette.tsx` holds every fill, border and
  text color for light and dark, and generates the CSS. `palette.test.ts`
  measures each one: text at least 4.5:1, borders at least 3:1.
- **Teacher File → Shift:** the category and windows by day, plus
  history. The Teachers Manager and the super admin can change it.
- **Organization → Operations → Schedule colors:** a swatch per supervisor.
  The Operations Manager and the super admin can change it.

## The teacher's own schedule (P2)

The teacher's own schedule appears in the app and on the teacher web portal (`/teacher/`), which are one Flutter codebase.

- **`GET /me/calendar?from&to`:** the caller's own schedule. The response carries:
  - their shift or working hours, leave, empty shift time and their lessons;
  - the period's figures (`teaching`, `students`, `totals`, `utilization`).
- **What it is computed from:**
  - The teacher is the caller, never a parameter. Every other query parameter is ignored, so no other teacher's lesson or student can be asked for.
  - The days are the teacher's **account zone** (`chat.actor_time_zone`, PD-22). Without one, the academy's zone (`schedule.timezone`) is used. Both come through `TimeZoneService`, the resolver every PD-22 reader uses.
  - The response names the zone it used, and **the app draws every time in that zone**, not the device's. A lesson therefore sits on the day the server put it on, and the figures card says "Times in …".
  - It is the same `chat.calendar_capacity` and the same one-statement shape as the academy views.
- **What a teacher never sees:**
  - Money: a PD-30 hold reads `paused` / `suspended`, with no note.
  - Supervisors or their colors.
  - Another teacher.

  Staff and parents are refused (`COMM.LESSON_DENIED`).
- **Schedule tab** (`teacher_schedule_screen.dart`): `List | Day | Week | Month`. The list stays the default.
  - **Day:** hours down the page. The shift is shaded, empty shift time is outlined in red, time outside the shift is grey, and leave is tinted. Lessons sit in their slots: solid for active, dashed for trial, dotted for paused, with a mark for a lesson outside the shift. Overlaps are shown side by side.
  - **Week:** Saturday–Friday strips with lesson counts and empty hours. A day opens the Day view.
  - **Month:** a grid starting on Saturday, with lesson counts and a red edge where shift time is empty. A day opens the Day view.
  - **Figures card:** hours of lessons and held, distinct students (+ trial), shift used, and empty and outside hours.
  - **Taps:** a lesson opens the same action sheet as the list (`openLessonActions`).
- **Layout:** logical positioning (`PositionedDirectional`) only, so Arabic mirrors. Each view is tested at 360 px in English and Arabic.

## Rollback

`db/rollback/20261026210000_pd038.down.sql` drops the patterns and the colors.
Lessons, availability and leave are untouched.

## Closed accounts are never on the schedule (2026-12-20)

`chat.calendar_lessons` (one definition for the window, month, stats, capacity and find-free) leaves out the lessons of a deleted child or family, of a child stopped for good (from the stop day), and the lessons still to be taught of a child whose package is locked (a renewal brings them back). A temporary pause stays drawn, as paused. Stopped and locked children keep their lessons (only the drawing changes). A deleted account's lessons and weekly times are deleted with it (PD-73, owner decision 2026-12-20; the read-side filter stays as a safety net). `npm run schedule:closed-accounts` (dry run; `--apply`) lists what is hidden and, with `--apply`, deletes the lessons and weekly times of accounts that were already deleted.

### A stopped family account (2026-12-20)

"إيقاف الحساب" (Accounts page) sets the parent account to suspended and closes its sessions; it never touched lessons. Now, when a family's last open parent account is stopped (suspended or deactivated), a row in `chat.family_schedule_hold` records the stop time, and `chat.calendar_lessons` leaves out the lessons still to be taught (no outcome) that start at or after it. Earlier lessons and any with an outcome stay on their days. Reactivating the account does NOT bring the lessons back: they stay hidden until a supervisor decides (continue the old lessons, or start new ones with new dates), which will set `released_at` on the hold in a later change. Nothing is deleted. A family with a second open parent account is not held.

### A reactivated account waits for a decision (2026-12-20)

When a stopped family's account is active again, `chat.family_schedule_hold` stays open: none of its lessons are on the schedule. The family shows in "Waiting for a decision" at the top of Teachers › Needs action, to everyone who may change a child's regular times (the child's primary supervisor, the backup, the manager, the super admin). The decision (`GET /reactivation-decisions`, `POST /reactivation-decisions/:id/continue` and `/new-subscription`):

- **Continue the old lessons.** Each child's weekly times are prefilled; keep them or change days, times and/or the teacher (a change of teacher is the ordinary transfer). The lessons not taken go back on the schedule; those whose day has already passed are closed as cancelled by an administrator ("account reactivated: not taken"), not deleted.
- **New subscription.** The old lessons not taken (no outcome, from the stop on) are deleted completely, with what hangs on them (`chat.delete_untaken_lessons`, audited), then the new weekly times and teacher are set. Every child needs times (an empty list for a child who does not return); nothing is deleted when they are missing or the new times are not free.

Either choice releases the hold (`decision`, `decided_by`, `decided_at`).

### Stopped families, second pass (2026-12-21)

- A coming lesson that already carries an apology (`student_apology`, `teacher_apology`) is hidden by the hold like one with no outcome (migration `20261226100000`); lessons that really happened stay. A new subscription deletes those coming apology lessons too.
- The "waiting for a decision" choice opens at once when an account is reactivated from Accounts (and the notice is also shown at the top of Accounts), not only on Teachers › Needs action.
