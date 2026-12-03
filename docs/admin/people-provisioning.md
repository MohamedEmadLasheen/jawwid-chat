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
| Teacher | the same | the Jawwid app, sign-in screen: "Forgot your password? I have the first sign-in code or a reset code". **Not** "Create parent account" |
| Parent | a 6-digit sign-up code relayed by their supervisor on WhatsApp (no sender is connected; e-mail delivery waits for a later app release) | the Jawwid app: "Create parent account", with the same e-mail the family was entered with |

The code sheets say this and offer a **Copy WhatsApp message** button with the code filled in. The minimum password
length stays **4 characters for everyone** (owner decision 2026-10-27, re-confirmed 2026-12-02).

## One lifecycle

`invited` (first code not used yet) → `active` → `suspended` → `closed`.

- **Suspend / reactivate.** The super admin any staff account but their own and the super admin's; a manager the
  specialists and supervisors of their own department; Operations the parents; Teachers the teachers.
- **Close (anonymise).** The super admin only. Personal data goes (name becomes "Deleted user", e-mail freed for reuse,
  password, photo, profile, devices, department placement, role grants); the account and staff rows, payments, the audit
  trail and sent messages stay. A person who still holds work is refused with each thing named: a department seat
  (`department_manager`), children (`supervised_children`), teachers (`supervised_teachers`), families as Sales owner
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
teachers one by one (`POST /org/teachers/:teacherId/supervisor`); the book handover is Operations'. (3) A temporary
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
