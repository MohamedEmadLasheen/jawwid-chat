# People provisioning: adding, placing, suspending and closing people

Owner decisions, 2026-12-02. This amends PD-40 S1 (account creation) and adds the staff close (anonymise) action.
The Admin Web and the API implement it; the database enforces it (the SQL functions are the only writers).

## The model in one paragraph

A person's powers come from **two facts that are set together**: their tier (`chat.staff.role`) and their
**placement** in a department. A manager is `chat.department.manager_id`; a supervisor, a Sales member or a substitute
is a `chat.department_member` row. A supervisor with no placement holds nothing, which is why a supervisor added
without one saw an empty page. **"Add person" now makes the account, the placement and the first-login code in one
transaction**, so the first sign-in opens the department's working pages.

## Who adds whom

| Role | Adds | Where | Scope |
|---|---|---|---|
| Super admin | managers, supervisors (a department may be named), specialists, substitutes; creates departments and names each manager; places existing supervisors | Staff accounts → New account; Organization → Departments & substitutes | the whole organization |
| Department manager (Operations, Sales, Teachers) | specialists, supervisors, substitutes of **their own department**; never a manager | Staff accounts → New account | the department they run, fixed |
| Teachers manager / Teachers supervisor | teachers | Teachers → Add teacher | supervisor: for themself or none |
| Operations supervisor, Sales member | families, children | Families → Add family | their own families |
| Operations manager, Sales manager | families, on behalf of one of their own team | Families → Add family | their department's team |

Never: a manager creating a manager or reaching another department; anyone creating the super admin; a supervisor
creating accounts. The API's policy (`staff-account-policy.ts`) decides first; `chat.create_staff_account` and
`chat.may_administer_staff_account` decide again.

## First-login codes: where each person types theirs

| Person | Receives | Enters it |
|---|---|---|
| Staff (manager, supervisor, substitute, specialist) | the code shown once to whoever added them, and e-mailed | this Admin Web: "Forgot your password? Use a reset code" |
| Teacher | the same | the Jawwid app, sign-in screen: **"First time? Set up your account"** (the same button a parent uses; the app tells the two kinds of code apart itself) |
| Parent | a 6-digit sign-up code relayed by their supervisor on WhatsApp (no sender is connected; e-mail delivery waits for a later app release) | the Jawwid app: **"First time? Set up your account"**, with the same e-mail the family was entered with |

The code sheets say this and offer a **Copy WhatsApp message** button with the code filled in. The minimum password
length stays **4 characters for everyone** (owner decision 2026-10-27, re-confirmed 2026-12-02).

## One lifecycle

`invited` (first code not used yet) → `active` → `suspended` → `closed`.

- **Suspend / reactivate.** The super admin any staff account but their own and the super admin's; a manager the
  specialists and supervisors of their own department; Operations the parents; Teachers the teachers.
- **Close (anonymise).** The super admin only. Personal data goes (name becomes "Deleted user", e-mail freed for reuse,
  password, photo, profile, devices, department placement, role grants); the account and staff rows, payments, the audit
  trail and sent messages stay. A person who still holds work is refused with each thing named: a department seat
  (`department_manager`), children (`supervised_children`), families as Sales owner
  (`sales_owned_families`), backup links in force (`backup_links`). Hand those over first.
  - Staff: `POST /admin/staff-accounts/:staffId/erase` → `chat.erase_staff_account`.
  - Teachers: `POST /teacher-files/:teacherId/deletion-request/erase`, the same gate as the teacher's own deletion
    (lessons ahead, students assigned, payroll open).
  - Parents and teachers keep deleting their own account in the app (PD-56, store compliance), unchanged.
- The super admin's own account can never be closed, and nobody closes their own.

## Files

- Migration `supabase/migrations/20261202100000_chat_people_provisioning.sql` (forward-only; the previous API still
  works against it because the new function's extra argument has a default).
- API: `platform/staff-account-policy.ts`, `staff-accounts/*`, `account-deletion/account-deletion.service.ts`,
  `teacher-file/teacher-deletion-request.controller.ts`.
- Admin Web: `features/organization` (department cards, manager, team members), `features/staff-accounts` (tier and
  position, lifecycle, close, code guide), `features/teacher-files` (delete account, code guide),
  `features/intake` and `features/trials` (copy the parent's WhatsApp message).
- Tests: `test/unit/staff-accounts/staff-account-policy.spec.ts`, `test/integration/pd040-staff-accounts.spec.ts`,
  and the end-to-end `test/integration/people-provisioning-e2e.spec.ts`, which walks the whole flow from an empty
  organization.

## The manager runs the department (owner, 2026-12-02, the manager phase)

A regular manager runs his department with **no super admin step**. The super admin only creates the manager and names
him the department's manager; everything after is the manager and his people.

| The manager can | How | Limit |
|---|---|---|
| Add supervisors, substitutes, specialists | Staff accounts → New account | his own department; never a manager |
| Have them working at once | the account is placed, **reports to him** (`chat.staff_reporting_line`), and holds the department's powers | a person added before this release gets a line by the migration's backfill |
| Edit a team member's job title and introduction | Profile | his reporting line |
| Give tasks, including to a specialist | Tasks | his own team (`chat.work_task_standing` reads `department_member` and `department_account`) |
| Reassign families, one by one or a whole group | Organization → Children | his own supervisors |
| Hand a supervisor's whole book to one or two colleagues, for a while or for good, with the open tasks | Organization → Departments → ⋯ → "Hand over the whole book" | same department; a group of siblings goes to one colleague; Operations |
| (Substitute) add a family on the night shift | Families → Add family | she enters it as herself: it is hers; never on behalf of another supervisor |
| Take a temporary handover back | Organization → "Handovers in force" → Take back | children that moved on since stay where they are |
| Suspend, reactivate, issue a reset code | Staff accounts | his own department's specialists and supervisors |

A **supervisor** can hand over **her own** book (night shift, leave) to one or two colleagues of her department from her
home banner ("Hand over my children"), and take it back herself; her manager sees it. She never hands over anyone
else's, never across departments, and does not move tasks or the family owner (the manager's).

Rules kept in the database: a child may be supervised by a supervisor **or a substitute** of Operations
(`chat.guard_learner_supervision`); a supervisor's own handover and take-back pass the assigner guard only for her own
children, to a colleague of her department, with the handover on record
(`chat.may_hand_over_own_book`); every handover is in `chat.book_handover` (what, to whom, until when) and in the audit
trail (`book.handed_over`, `book.handover_taken_back`).

Still the super admin's alone: creating managers, role definitions and per-person denies, cross-department moves,
closing (anonymising) accounts, naming a department's manager, and any power across departments.

**Not done, and why.** (1) The delegable set (the ~11 keys a manager may grant a specialist) is unchanged: a key becomes
delegable only after its service rule is verified for a specialist who holds no children. (2) Teachers supervisors assign
teachers need no handover: the whole Teachers department reaches every teacher; the book handover is Operations'. (3) A temporary
handover is taken back by hand; nothing returns by itself on the due date.

Tests: `apps/api/test/integration/manager-runs-department-e2e.spec.ts` (4 supervisors × 50 families, 2 substitutes, a
specialist, whole/split/shared/self handovers, take-backs, privacy, suspend/reactivate) and
`apps/admin-web/src/features/organization/BookHandover.test.tsx`.

## Departments of the super admin's own (2026-12-03)

Organization -> Structure -> **New department** (super admin only): any name, a manager, then supervisors and
substitutes placed from the department's sheet. The department's kind is stored as `general:<slug>`
(migration `20261203100000`); any number may exist. It has **no built-in workflow and no tier-default access**
(the M2 rule, `chat.is_core_department_kind`): its manager and people hold only what the super admin grants them as
roles. A manager of such a department therefore cannot add accounts by default; whether he should is the owner's decision.
The cover / backup link and the book handover remain Operations' (PD-33).

## Private chats exist before anyone writes (2026-12-03)

The 1:1 between a supervisor and each messaging parent is opened with the relationship: first supervisor assignment,
family intake, family group, a teacher's supervisor assignment (`ConversationService.ensureDirects`, idempotent by
`direct_key`). Families set up before this release: `node dist/cli/direct-chats-backfill.js` (dry run) then `--apply`.

## Teacher working hours (owner, 2026-12-04)

Every lesson and trial lesson is booked **only inside a teacher's working hours** (`chat.teacher_availability`); a
teacher with none has no free time, so nothing can be booked with them.

| Who | Enters hours | Where |
|---|---|---|
| The teacher, for themself | `POST /teachers/me/availability` | Jawwid app: Settings → **My working hours** (teacher accounts only) |
| The teacher's Teachers supervisor, the Teachers manager, the super admin | `POST /teachers/:id/availability` | Admin Web: Teachers → Schedules → Working hours |

Whoever saves last wins (hours are replaced as a whole); the row records the writer (`created_by` staff, or
`created_by_teacher` = the teacher themself, which the database allows only for their own hours).

- **Times typed at registration are kept.** If setting a child's weekly times fails (no hours yet, or the time is not
  free) they are saved in `chat.learner_requested_time` with the reason, shown in the child's weekly-time dialog, and
  **set automatically the moment the teacher's hours make them possible** (saving hours, or a shift applied today).
- **A picker is never silently empty.** `GET /trials/slots`, `GET /learners/:id/free-slots` and
  `GET /learners/:id/schedule-options` return a `reason` (`no_hours`, `booked_up`, `no_free_time`, `locked`,
  `no_teacher`) and, when booked up, the next real free times (`later`); Admin Web says it in words.
- Migration `20261204100000_chat_teacher_hours_self_and_requested_times.sql`; rollback
  `db/rollback/20261204100000_chat_teacher_hours_self_and_requested_times.down.sql` (refuses while a teacher-written
  window exists). Tests: `apps/api/test/integration/teacher-hours.spec.ts`, `test/features/lessons/my_hours_test.dart`,
  `Pd31Scheduling.test.tsx`.

## Everything a family needs to start (owner, 2026-12-04)

- **Parent sign-up is one screen.** The parent's sign-up code is **issued when the academy registers the family** (family
  intake, New Students enrolment, or the moment a missing sign-in e-mail is recorded), e-mailed to the parent when the
  mail channel is configured, and shown to the staff who may read it out (the family card): it never arrives by e-mail
  only. The app screen takes e-mail, code, password and the ticks, with one button; "send me a new code" issues a new one.
- **A recorded payment opens the child's sessions, on every path** (`PaymentLedger.record`): bank transfer or cash
  entered by hand, a card payment, a request with no package. A payment that opens no package of its own opens **the
  child's next month: four weeks of their regular weekly times, at least four lessons**. A partial payment buys none
  until the request or instalment is paid in full; a payment for something other than lessons buys none; several children
  and none named: nothing is guessed (audited as `payment.sessions_not_opened`). Voiding the payment takes the lessons back.
  Migration `20261204110000`. **Not changed:** `SUBSCRIPTION_LOCK_ENFORCED` stays off in production, because Core's recurring
  card charges are invisible to Chat's ledger and enforcing it would lock families that did pay. Card payments record
  themselves once cards are unpaused (`billing.card_paused`) and the Stripe keys are set.
- **A scheduled call rings at its start time.** The worker starts it for its creator (`ScheduledCallService.ringDue`, every
  15 s, for ten minutes after the start), so every other member's phone rings as for any call; the creator takes their seat
  with Join, which returns the call they started.
- **Calls are the person's choice in Notification settings** (a real switch; off = no ring push to a closed app). Lessons,
  payments, tasks and system notices stay always-on, and the row says why and where the phone controls it.
- **A tapped notification** lands in the right chat (cold start, background, open); Android no longer hands the router any
  link; an unknown or stale chat goes back with "That chat is no longer available"; a tap older than two minutes is not replayed.
- **Unsent text survives the app being killed** (kept on the phone, per account, and sent when the app returns, under the
  same client message id so a message that did arrive is not delivered twice). Photos, files and voice notes are not kept.
- **Tests:** `apps/api/test/integration/persona-journeys-e2e.spec.ts` walks a parent with three, two and one child, an adult
  student, two teachers, a supervisor and the Teachers, Sales, Operations and Marketing managers from the first sign-in to a
  chat, a lesson and its report, a payment and a ringing call. There is no gender concept in the data, so the "man" and
  "woman" teachers differ only by name; an adult student is a family of one in which the adult is both contact and learner.

## Private chats: read by oversight, written only by their members (owner, 2026-12-05)

- **A private (1:1) chat between two other people is READ by the owner (and the manager of its supervisor), never written
  by them.** The server refuses a send into a direct conversation by anyone who is not a party to it and is only an
  observer (`NOT_CONVERSATION_MEMBER`, `AuthorizationService.canSend`). Members write in their own names; the supervisor's
  active cover (PD-33) and a seated colleague are unchanged. Groups are unchanged: the owner may still step into a group
  in their own name.
- **It is not presented as the observer's own conversation.** Admin Web and the app list it in its own section, last,
  tagged "Read only", named "A ↔ B" (never by the server's composed title), never counted as unread or as awaiting their
  reply; opened, it has a banner and no composer; every message keeps its own author's name. A failed send says why
  ("only the members of this private chat can write in it") and offers no retry.
- **Kept on purpose:** a teacher and a parent never get a private chat with each other (BR-1 / PD-7); they meet in the
  student group. The parent's private chat is with the supervisor; the teacher's is with the supervisor too. Staff-to-staff
  direct chats are not part of the MVP (use internal notes); the only staff private chats are supervisor↔teacher.
- **Private chats exist as soon as the people are in a group together:** the supervisor↔parent chat (family intake,
  enrolment, group creation, supervisor assignment) and the supervisor↔teacher chat (when the teacher is added to the
  group). `direct-chats-backfill` repairs older families.
- **Live updates banner (Admin Web):** "not connected to live updates" appears only after the connection has stayed down for
  five seconds, never as a flash when a page opens or a tab wakes.
- **A teacher's "+" menu in a lesson group always has "Write lesson report"**: the real report when a lesson is owed one,
  otherwise the entry says no lesson is owed one yet.
- **Notification settings open the phone's own notification settings** (a locked row and a button), because the phone has
  the last word; Calls is a real switch.
