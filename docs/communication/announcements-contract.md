# Announcements (Notifications center, phase 1): API contract

Base: Admin Web API, same auth as `/stories`. All bodies JSON. The client never sends an actor id or a recipient.

## Who may do what (decided server-side on every route, `AuthorizationService.announcementSendScope` / `announcementReadScope`)

Owner decision 2026-12-14 (amended): department managers send too. Send scope (`scope` in facts and in the `announcement.sent` audit row):

| Caller | Send (facts, estimate, test, create, saved segments / templates) | Read (list, one, log, log/senders) |
|---|---|---|
| Super admin | yes, `scope: "org"` (anyone, unchanged) | all senders (`scope: "org"`) |
| **Operations manager** (`chat.department.manager_id` of the department with `kind = 'operations'`) | yes, `scope: "operations_manager"`: **families only**, the whole organization | his OWN sends plus his department members' (`scope: "department"`) |
| **Teachers manager** (department `kind = 'teachers'`) | yes, `scope: "teachers_manager"`: **teachers only**, the whole organization | his OWN sends plus his department members' (`scope: "department"`) |
| Manager of any other department (Sales, ...) | **no** (403 `COMM.ANNOUNCEMENT_FORBIDDEN`) | his department members' sends and his own (`scope: "department"`, unchanged: read only) |
| **Supervisor**: any active staff member with at least one learner in `chat.learner_supervision` (`supervisor_id`), whatever their staff role | yes, `scope: "supervisor"` (own families only, unchanged) | her own sends only (`scope: "own"`) |
| Backup supervisor, admin / coverage with no learners, teacher, parent, finance / technical / academic | no (403) | no (403) |
| No token | 401 | 401 |

`@Requires('stories.publish')` is only the staff permission layer in front (no new permission key). A supervisor is a fact read from the database.

### How a department manager is identified (decision)
By the **department kind**, the stable CHECK-constrained key of `chat.department` (`'operations' | 'teachers' | 'sales'`, unique per organization), joined through `chat.department.manager_id`
(`managedDepartmentKind` in `platform/supervisor-scope.ts`). Never by a display name or a staff-role label. SQL already guarantees a manager is an active staff member with the `manager` role and runs at most one department.
Precedence: a manager scope WINS over a supervisor scope (never a union); in practice the two do not overlap (a manager is never a department member, and only an Operations supervisor holds learners). A manager of Sales (or any other kind) is refused even if he somehow held learners.

### Manager clamp rules (every send route: facts, estimate, recipients, test, create, resume, saved segments / templates)
- **Operations manager:** `who` must be `families` (otherwise 403 `COMM.ANNOUNCEMENT_SCOPE_FORBIDDEN`). Plan / children / country filters allowed (they narrow inside all families). No `payType` (403 scope forbidden).
- **Teachers manager:** `who` must be `teachers` (families / everyone -> 403 `COMM.ANNOUNCEMENT_SCOPE_FORBIDDEN`). The shift / hourly `payType` filter is **refused (403 scope forbidden)**: it needs the audited pay read approved for the super admin only. No `announcement.paytype_read` row is ever written for a manager.
- Both: announcement category only (never marketing), no approval step, no `recipients` list (`POST /announcements/audience/recipients` stays super admin only: 403 scope forbidden), test send reaches only the sender.
- **Facts** return only the manager's audience: Operations manager `{ scope: "operations_manager", families, contacts, countries, plans, children, ..., teachers: 0 }` (no pay types, no `rateLimit`); Teachers manager `{ scope: "teachers_manager", teachers: N, families: 0, contacts: 0, countries: [], ... }` (no `payTypes`). No org-wide cross numbers.
- **Per-family rate limit does NOT apply to managers** (like the super admin): a manager send reaches every family and `skippedRateLimited` / `rateLimit` are absent. Risk, accepted and documented: an Operations manager can send many announcements to all families in a row (each is logged with him as the sender and audited). His sends are NOT counted against the supervisors' per-family allowance (the limit query excludes campaigns created by any department manager), so a manager's blast cannot lock supervisors out.
- **Resume** (a repeated key of a campaign still `sending`) re-resolves under the creator's CURRENT scope: a manager creator resumes under his manager scope; an audience that no longer fits his scope, or a creator who is no longer Operations / Teachers manager (e.g. moved), delivers nothing more and the campaign is finished with what was sent.
- **Idempotency key:** for every non-super-admin sender (supervisor or manager) a key already used by another sender -> 400 `COMM.ANNOUNCEMENT_KEY_INVALID`.
- **Saved segments / templates:** a manager's are private to him (`scope: "own"`, exactly like a supervisor's; the super admin's shared list never shows them and vice versa; another manager's id is 404 `ANNOUNCEMENT_SAVED_NOT_FOUND`). A saved filter is never trusted: it is re-clamped to the manager's audience at save, estimate and create (a stored `everyone` filter used by the Operations manager -> 403 scope forbidden).
- **Log scope for a manager** (`GET /announcements`, `/:id`, `/log`, `/log/senders`, `scope: "department"`): his OWN sends (announcements and stories) plus those of the members of his department (`chat.department_member`); `senderId` must be inside that set (else 404). The senders list includes himself. Another department's sends are 404 / absent. The super admin sees all senders (`scope: "org"`).

### Supervisor scope: how a supervisor's students are defined
A supervisor's families are the families having at least one learner whose `chat.learner_supervision.supervisor_id` is HER (the PRIMARY
supervisor). It is read from `chat.learner_supervision` directly, NOT from `chat.staff_reaches_family`, because that function also admits
an active backup and the department manager, and neither of them sends for a supervisor's families. A family shared by two supervisors
(children of different supervisors) is in BOTH scopes. A supervisor who loses all her learners is no longer a supervisor (403).
In supervisor scope: families only (never teachers, never `everyone`), only her families, announcement category only (never marketing), no approval step.
`who: "teachers"` or `"everyone"` -> 403 `COMM.ANNOUNCEMENT_SCOPE_FORBIDDEN`. Plan / children / country filters may still narrow INSIDE her families.
Facts and estimate are computed over this same set; no organization-wide number is ever returned to her.
`POST /announcements` with an `idempotencyKey` already used by another sender -> 400 `ANNOUNCEMENT_KEY_INVALID` (a supervisor never reads or resumes someone else's campaign).

## Audience object (`audience`)
```
{ who: 'families' | 'teachers' | 'everyone',
  planMonths: (1|3|6|12)[], children: (1|2|3|4)[], countries: string[] /* ISO alpha-2 */,
  payType?: 'shift' | 'hourly' }   // phase 2: teachers only, super admin only (see "Teachers pay-type filter")
```
The Stories `StorySegmentFilter` (validated by `parseSegmentFilter`; plan/children/country narrow `families` only) plus the phase-2 `payType`.
`payType` is omitted when absent (all teachers). With `who` other than `teachers` -> 400 `ANNOUNCEMENT_AUDIENCE_INVALID`; any other value -> 400 the same.
A supervisor sending `who: teachers` (with or without `payType`) is refused 403 `ANNOUNCEMENT_SCOPE_FORBIDDEN` as before.
`families` = active family contacts with `can_message`; `teachers` = active, not left; `everyone` = both. Staff are not targets in phase 1.

## GET /announcements/audience/facts
Same shape as `GET /stories/audience/facts` (countries, plans, child counts available) so the builder can offer real values, plus `scope: 'org' | 'supervisor' | 'operations_manager' | 'teachers_manager'`.
Super admin only (phase 2; absent for a manager): `payTypes: { shift: number, hourly: number, unknown: number }`, COUNTS of the active teachers by their current pay type
(`shift + hourly + unknown = teachers`). Absent for a supervisor. Audited (`announcement.paytype_read`, purpose `facts`).
For a supervisor the body also carries `rateLimit: { max, windowHours }` (the configured per-family limit, see below). Everything is over her own families: `families`, `contacts`, `countries`, `plans`, `children` count only them; `teachers` is `0`.

## POST /announcements/audience/estimate
Body: `{ audience }` -> 200
```
{ matched: number,            // people the filter selects
  reachable: number,          // of matched: have >= 1 active device token
  optedIn: number,            // of reachable: announcement push not switched off
  willReceive: number,        // reachable AND optedIn (what a send reaches by push)
  inboxOnly: number,          // matched - willReceive: they still get the in-app entry
  excluded: { noDevice: number, optedOut: number, unknownCountry?: number, unknownPlan?: number,
              unknownPayType?: number },   // unknownPayType: only when payType was asked for (teachers with no pay terms in force; excluded)
  families: number,
  rateLimit?: { max: number, windowHours: number },   // supervisor scope only: the configured per-family limit
  skippedRateLimited?: number }   // supervisor scope only: families left out because they are at the per-family limit (see below); 0 when none
```
Counts only, no names or ids. For a supervisor the counts are over her own families, AFTER the rate-limit skip (so `matched` is who will actually be addressed).
Invalid audience -> 400 `ANNOUNCEMENT_AUDIENCE_INVALID`. Supervisor with `who` other than `families` -> 403 `ANNOUNCEMENT_SCOPE_FORBIDDEN`.

## POST /announcements/test
Body: `{ message }` -> 200 `{ sent: true, deliveries: number }`. Sends ONLY to the caller (the super admin's own account), in the
caller's locale, category announcement, dedupe key per (campaign-less) test id. Audited. Never touches the audience.

## POST /announcements
Body: `{ audience, message, idempotencyKey }` -> 201 `Campaign`. Creates the campaign, resolves the audience at this moment,
emits one announcement notification item (+ push where reachable and not opted out, quiet hours respected) per recipient.
A repeated `idempotencyKey` returns the same campaign, never sends twice. Empty audience -> 400 `ANNOUNCEMENT_AUDIENCE_EMPTY`.
Audited (`announcement.sent`, `after.scope` = `org|supervisor`, `after.skippedRateLimited` for supervisors).
Supervisor scope additionally: families at the per-family limit are skipped (not an error; the 201 body carries `skippedRateLimited: <families skipped>`,
only present for supervisors; `counts.targeted` is who was actually addressed). If EVERY family is at the limit -> 429 `ANNOUNCEMENT_RATE_LIMITED`
(`error.detail.skippedRateLimited`), nothing is created. Resuming a campaign that is still `sending` re-resolves under the creator's CURRENT scope:
a supervisor now reaches only her current families, never anyone outside; a creator who is no longer active sends nothing and the campaign is finished
(`sent`) with what was delivered before; the super admin's resume is org-wide as before.

### Per-family rate limit (supervisor sends only)
A family receives at most `announcement.supervisor_family_max` (default 3) announcements sent by supervisors (any sender who is not the super admin)
within the rolling `announcement.supervisor_family_window_hours` (default 24). Counted from the notification items (`refs.campaignId` -> campaign -> sender),
per family (a family's several contacts count once). Super admin sends are not counted and not limited. Both keys are `chat.config` values.
Stories are NOT rate limited in this change (no per-supervisor daily cap: certificate stories are published through the same path); follow-up.

## GET /announcements  and  GET /announcements/:id
`Campaign[]` newest first (paged: `?limit=&cursor=`, next cursor in the `X-Next-Cursor` header), or one. Visibility = the caller's read scope:
super admin all; department manager only campaigns created by himself or by staff of his department; supervisor only her own. A campaign outside the scope is
`404 ANNOUNCEMENT_NOT_FOUND` (never 403), for both the list (absent) and `:id`.

## GET /announcements/log  (the sent log: announcements AND published stories)
Query: `limit` (1..50, default 20), `cursor` (opaque, from the previous `nextCursor`), `senderId` (a staff id; must be inside the caller's scope, else 404
`ANNOUNCEMENT_NOT_FOUND`), `kind` (`announcement` | `story`; else 400 `ANNOUNCEMENT_MESSAGE_INVALID`). The scope is DERIVED from the caller; there is no `scope=` parameter. -> 200
```
{ scope: 'org' | 'department' | 'own',
  nextCursor: string | null,
  entries: [{
    kind: 'announcement' | 'story',
    id: string,                         // campaign id / story id
    at: string,                         // ISO. announcement: created_at; story: published_at. Newest first, one cursor over both kinds
    sender: { id, name },
    audience: { targeted: number, families: number | null },   // families is null for a story (not stored)
    text: { title: { ar, en }, body: { ar, en },               // announcement ('' for a language left out); '' / '' for a story
            storyBody: string | null, mediaKind: string | null },  // story only (the story's one text, and image|video|audio|null)
    counts: { targeted, pushScheduled, pushSent, pushDelivered, pushFailed, inboxCreated, read },
                // announcement: as Campaign.counts. story: targeted = recipients, read = people who viewed it, the push fields are 0
    status: string                      // announcement: 'sending' | 'sent'. story: 'published' | 'expired' | 'deleted'
  }] }
```
Super admin: every sender in the organization (all published stories, including certificate stories). Department manager: senders = the staff in the
department he manages (`chat.department_member`); a supervisor removed from the department drops out of his log. Supervisor: herself only.

## GET /announcements/log/senders  (the filter options)
-> 200 `{ scope: 'org'|'department'|'own', senders: [{ id, name }] }` sorted by name. Super admin: everyone who ever sent an announcement or published a story.
Department manager: the staff of his department. Supervisor: `[herself]`. Use `id` as `senderId` in `/announcements/log`.

## Action log
`announcement.sent` / `announcement.test_sent` / `story.published` audit rows already appear in `GET staff/:id/action-log` with raw `action` keys
(`entity` `announcement` / `story`); turning them into readable labels is an Admin Web copy task (no server change).

## Stories (same scope rule, `/stories`)
READS: for a supervisor, `GET /stories` (publisher list), `GET /stories/:id`, `/stories/:id/analytics` and `/stories/:id/viewers` return only stories SHE authored; anyone else's is 404 `STORY_NOT_FOUND`
(list: absent). Super admin: all; managers and every non-supervisor role: unchanged. The department manager's view of his supervisors' stories is `GET /announcements/log`.

A supervisor posting a story (`POST /stories`, `POST /stories/:id/publish`) addresses her own families only: `all_families`, `assigned_families` and a `families` segment
resolve to exactly her families; `all_teachers`, `teacher`, a `teachers`/`everyone` segment and a class group are refused (400 `COMM.STORY_AUDIENCE_INVALID`); a `family`,
`contact` or student-group clause must be one of her families (a backup's or manager's reach does not count). `GET /stories/audience/facts` is clamped to her families too.
`assigned_families` is now `chat.learner_supervision` (it still read the legacy `chat.family.owner_id`). The super admin keeps today's behaviour.

### Story audiences by role (owner 2026-12-14, amended; `StoryAudienceResolver.reachOf`, refusals are 400 `COMM.STORY_AUDIENCE_INVALID`, before anything resolves)
Who may publish at all is unchanged (`canPublishStory`: the family-facing staff roles and the super admin). What each may address:

| Author | Allowed clauses | Refused |
|---|---|---|
| Super admin | everything (unchanged) | |
| **Operations manager** | `all_families`, `assigned_families` (empty), `segment` with `who: families` (plan / children / country), `family` / `contact` (any family of the organization), a **student group** (families' members only) | `all_teachers`, `teacher`, `segment` `teachers` / `everyone`, class groups |
| **Teachers manager** | `all_teachers`, `teacher`, `segment` with `who: teachers` | everything that reaches a family: `all_families`, `assigned_families`, `segment` families / everyone, `family`, `contact`, any `conversation` |
| Supervisor | her own families only (unchanged, see above) | |
| Any other staff member with no learners (admin / coverage with no `learner_supervision` rows, backup) | **NO broadcast**: `all_families`, `all_teachers` and every `segment` are refused. Targeted clauses stay: `family`, `contact`, `conversation`, `teacher` that are within her existing reach (`chat.staff_reaches_family`), and `assigned_families` (resolves to nobody) | the broadcast clauses |
| Manager of another department (Sales) | **unchanged: today's behaviour** (still broadcasts to everyone). FLAGGED FOR THE OWNER: the brief said "no manager role" loses broadcast but did not name the other managers; keeping their behaviour is the safest consistent reading and a one-line change in `reachOf` if the owner wants them narrowed. | |

`GET /stories/audience/facts` follows the same reach: the Operations manager gets `teachers: 0`, the Teachers manager gets zeros for families / contacts and the real teacher count, a supervisor only her families. **Certificate Stories** (`CertificateService.publishStory`, an explicit act whose audience the certificate CATEGORY fixes, e.g. all teachers) are server-flagged trusted (`TrustedStoryCaller.certificate`, never read from a request body): they keep that category audience for a no-learner admin and for the Operations / Teachers manager; a supervisor stays clamped. Stories are not rate limited. Every story is audited `story.published` (sender = `published_by`) and appears in the sender's and his department manager's `GET /announcements/log`. Reads of stories (list, open, viewers) are unchanged for managers.

## Message object (`message`)
```
{ title: { ar?: string, en?: string },   // up to 80 chars each
  body:  { ar?: string, en?: string },   // up to 300 chars each
  // Arabic only, English only, or both. A language is written whole (title AND body) or left out; at least one is written.
  // One language: everyone gets it. Both: each person gets their app language (Arabic when unknown).
  link?: { kind: 'none' | 'open_payments' | 'view_lesson' | 'open_stories' | 'open_calls' } }  // typed screen kind, NEVER a URL
```
A stored campaign returns both keys, with '' for a language left out. Test send follows the same rule. `link.kind` maps to an existing
`ActionKind`; `none` is a plain announcement. Unknown kind -> 400 `ANNOUNCEMENT_MESSAGE_INVALID`.

## Campaign
```
{ id, createdAt, createdBy: { id, name }, audience, message, linkKind,
  status: 'scheduled' | 'sending' | 'sent' | 'cancelled' | 'skipped',   // scheduled / cancelled / skipped: phase 4
  schedule: { mode: 'now' | 'at' | 'local', at, localDate, localTime, acceptQuietShift, fireAt, firedAt, cancelledAt, cancelledBy },  // phase 4
  counts: { targeted, pushScheduled, pushSent, pushDelivered /* provider accepted */, pushFailed, inboxCreated, read } }
```
`pushSent/pushDelivered/pushFailed` are derived from `chat.notification` delivery rows linked to the campaign's items.
"Delivered" means the push provider accepted it; opened/tapped are phase 6.

# Phase 2 (Notifications center): saved segments, templates, teachers pay-type filter, recipients list

Same auth as above (every route `@Requires('stories.publish')` in front, decided in the service). Every caller who may SEND may use the saved lists:
the super admin, a supervisor, the Operations manager and the Teachers manager. Everyone else (incl. other managers): 403 `COMM.ANNOUNCEMENT_FORBIDDEN`; no token 401. A body never carries a recipient, an actor, a count or a category.
Announcement category only; nothing here ever emits anything (saving is not sending) and nothing is marketing.

## Visibility rule (saved segments and templates alike)
| Caller | Sees / changes | `scope` on the item |
|---|---|---|
| Super admin | the organization's SHARED list (what any super admin of the organization saved) | `org` |
| Supervisor, Operations manager, Teachers manager | ONLY their own list; private, never visible to the super admin, a department manager, a backup or anyone else | `own` |

Another owner's item, another organization's item, a malformed id and an id of the other list are all `404 ANNOUNCEMENT_SAVED_NOT_FOUND` (never 403).
Names: 1 to 60 characters after trimming (runs of spaces collapse), unique per list case-insensitively (409 `ANNOUNCEMENT_SAVED_DUPLICATE`), at most 50 per list (409 `ANNOUNCEMENT_SAVED_LIMIT`).
Create / update / delete are audited (`announcement.segment_saved|updated|deleted`, `announcement.template_saved|updated|deleted`).

## Saved segments (a filter, never a recipient list and never a count)
```
SavedSegment = { id, name, audience /* the Audience object, as validated */, scope: 'org'|'own',
                 createdBy: { id, name }, createdAt, updatedAt }
```
- `GET /announcements/segments` -> 200 `SavedSegment[]` (sorted by name; at most 50, no paging).
- `POST /announcements/segments` body `{ name, audience }` -> 201 `SavedSegment`. Bad filter 400 `ANNOUNCEMENT_AUDIENCE_INVALID`; unknown field / bad name 400 `ANNOUNCEMENT_SAVED_INVALID`;
  a supervisor saving `who: teachers|everyone` 403 `ANNOUNCEMENT_SCOPE_FORBIDDEN`.
- `PATCH /announcements/segments/:id` body `{ name?, audience? }` (at least one) -> 200 `SavedSegment`.
- `DELETE /announcements/segments/:id` -> 200 `{ deleted: true }`.

REUSE with one tap: the client loads `audience` into the builder and calls `POST /announcements/audience/estimate` with it, so the live count is recomputed. The server stores the filter only.
A supervisor's saved filter is NEVER trusted at use time: estimate / create re-clamp every audience to her families as of now, and refuse a wider one (403 `ANNOUNCEMENT_SCOPE_FORBIDDEN`),
so a stale or forged saved filter cannot widen her reach.

## Templates (title + text, optional link kind)
```
SavedTemplate = { id, name, message: { title: { ar, en }, body: { ar, en }, link: { kind } }, linkKind,
                  scope: 'org'|'own', createdBy: { id, name }, createdAt, updatedAt }   // '' for a language left out
```
- `GET /announcements/templates` -> 200 `SavedTemplate[]`.
- `POST /announcements/templates` body `{ name, message }` -> 201. `message` is EXACTLY the send `message` object (one language or both, title 80 / body 300, typed link kind): 400 `ANNOUNCEMENT_MESSAGE_INVALID`.
- `PATCH /announcements/templates/:id` body `{ name?, message? }` (at least one) -> 200 `SavedTemplate`.
- `DELETE /announcements/templates/:id` -> 200 `{ deleted: true }`.

REUSE: the client loads `message` into the composer (and sends it later with `POST /announcements`).

## Teachers pay-type filter (super admin only)
`audience: { who: 'teachers', payType: 'shift' | 'hourly' }`. The pay type is the teacher's CURRENT salary type in payroll (the latest pay terms whose effective month has begun in the academy calendar;
`shift` = fixed monthly salary, `hourly` = per-hour). Teachers with no terms in force (none, or only future-dated) are NOT matched and are reported as `excluded.unknownPayType` in the estimate.
NARROW AUDITED READ: only the classification (teacher id, `shift`|`hourly`) is read, through `src/teacher-file/teacher-pay-types.reader.ts`; amounts, rates, currency are never selected, so no response, DTO,
log, audit payload or error can contain a pay figure. Payroll RLS / grants are untouched (no request role gains a grant; the API reads it as it always did). Every request that uses the read writes ONE audit row
`announcement.paytype_read` (entity `announcement_audience`, `after: { purpose: 'estimate'|'recipients'|'create'|'resume'|'facts', payType, matched, unknownPayType, fields: ['salary_type'] }`, no identities).
The sent campaign stores the audience with `payType`, so `GET /announcements`, `/:id` and `/log` show it. A supervisor, a department manager (including the Teachers manager: 403 `ANNOUNCEMENT_SCOPE_FORBIDDEN`, no audit row), teacher, parent or any other caller can never use it.

## POST /announcements/audience/recipients  (super admin only)
Body `{ audience, limit?, cursor? }` (`limit` 1..200, default 50; `cursor` = the previous `nextCursor`) -> 201 (a POST, like estimate)
```
{ total: number, nextCursor: string | null,
  entries: [{ id, name, kind: 'teacher' | 'contact' }] }     // sorted by name then id
```
Who the audience reaches NOW (the same resolution as a send, before device / opt-out), names and kind only: no pay type, no pay figure, no phone or email, no per-person delivery state.
Works for any audience (teachers filter, families, everyone). A supervisor or a department manager (Operations / Teachers): 403 `ANNOUNCEMENT_SCOPE_FORBIDDEN`; any other non-sender: 403 `ANNOUNCEMENT_FORBIDDEN`; bad cursor 400 `ANNOUNCEMENT_MESSAGE_INVALID`.
Uses `payType` -> one `announcement.paytype_read` audit row per request.

## Status codes at a glance
POST estimate / recipients / segments / templates / announcements / test: 201. GET: 200. PATCH: 200. DELETE: 200 `{ deleted: true }`.

# Phase 4 (Notifications center): scheduled announcements

Same roles, same audiences, same per-family limit (supervisors only; managers exempt), same `stories.publish` permission layer and
`announcementSendScope` service check as a send now. Announcement category only, never marketing, no approval step.

## The schedule object (create, edit, estimate)
```
schedule?: {
  mode: 'now' | 'at' | 'local',     // absent = 'now' (today's behaviour, nothing changes)
  at?: ISO string WITH offset,      // mode 'at': one moment for everyone, e.g. "2026-12-20T18:00:00+02:00" (a bare local time is 400)
  localDate?: 'YYYY-MM-DD',         // mode 'local': deliver at this local date ...
  localTime?: 'HH:mm',              // ... and 24 h time in EACH recipient's own zone (chat.actor_time_zone; no zone known = Africa/Cairo)
  acceptQuietShift?: boolean }      // mode 'at' only matters: accept that recipients in their night get 08:00 instead
```
Unknown fields, a field of another mode, a bad date or time: 400 `COMM.ANNOUNCEMENT_SCHEDULE_INVALID`. The moment (mode `at`) or the EARLIEST
recipient moment (mode `local`) must be at least 5 minutes and at most 180 days ahead, else 400 `COMM.ANNOUNCEMENT_SCHEDULE_INVALID`.

## Quiet hours (decision, exact)
Announcements are never delivered between **00:00 and 07:59 local to the recipient** (fixed window, not the per-person setting).
- **mode `local`**, chosen `localTime` inside 00:00-07:59: **refused**, 400 `COMM.ANNOUNCEMENT_QUIET_HOURS`, nothing saved (also by the estimate). 08:00 is allowed.
- **mode `at`**: recipients whose local time at that moment is inside 00:00-07:59 are moved to **08:00 of their local day**. The save refuses with
  409 `COMM.ANNOUNCEMENT_QUIET_SHIFT_NOT_ACCEPTED` (`error.detail = { quietShifted, recipients, fallbackToCairo, zones }`) unless `schedule.acceptQuietShift: true`.
  The estimate returns the same count first (`schedule.quietShifted`, `schedule.quietShiftNeedsAccept`).
- **mode `now`**: unchanged (no extra window; the notification pipeline's own rules apply).
- A person's OWN stricter quiet hours are still applied afterwards by the notification pipeline when the item is emitted (`respectQuietHours: true`): it can only move the push later, never earlier.
- At fire time the same rule is applied again to each recipient (see "Late firing"), so no delivery instant ever lands inside 00:00-07:59 local.

## POST /announcements/audience/estimate   (body `{ audience, schedule? }`)
Unchanged counts, plus when `schedule.mode` is `at` or `local`:
```
schedule: { mode, fireAt /* ISO: when the worker fires it */, quietShiftNeedsAccept: boolean, quietHours: { start: '00:00', end: '08:00' },
  perZone: [{ zone: 'Africa/Cairo', recipients: 120, fallback: 118 }, { zone: 'Asia/Dubai', recipients: 9, fallback: 0 }],   // recipients per zone actually used
  fallbackToCairo: 118,            // recipients with no known zone, delivered on Cairo time (also counted in perZone Africa/Cairo.fallback)
  quietShifted: 0,                 // recipients moved to 08:00 local (mode at)
  firstDeliveryAt, lastDeliveryAt: ISO | null }   // the planned delivery window
```
Errors: 400 `COMM.ANNOUNCEMENT_SCHEDULE_INVALID`, 400 `COMM.ANNOUNCEMENT_QUIET_HOURS`. (The preview never returns the 409; it reports `quietShiftNeedsAccept`.)

## POST /announcements   (body adds `schedule?`)  -> 201
`mode: 'now'` or absent: exactly as before (`status: 'sent'`). `mode: 'at' | 'local'`: the campaign is saved with `status: 'scheduled'` (nothing is sent, no
items exist yet) and the response is the Campaign plus `preview` (the same object as `estimate.schedule`) and `skippedRateLimited?`. `counts.targeted` is an
estimate. Same `idempotencyKey` rules (a repeat returns the same campaign). Legal-gated like create. Audit `announcement.scheduled`.
Errors: as create, plus `COMM.ANNOUNCEMENT_SCHEDULE_INVALID`, `COMM.ANNOUNCEMENT_QUIET_HOURS` (400), `COMM.ANNOUNCEMENT_QUIET_SHIFT_NOT_ACCEPTED` (409).
`schedule.fireAt` of the campaign: mode `at` = the chosen moment; mode `local` = the earliest recipient moment (the worker fires then; later zones are emitted with their own later instants).

## PATCH /announcements/:id   (edit while scheduled)  -> 200 Campaign (+ `preview`)
Body `{ message?, audience?, schedule? }`, at least one; unknown field 400 `COMM.ANNOUNCEMENT_MESSAGE_INVALID`. The merged campaign is validated by the very rules of create
under the caller's CURRENT scope (audience clamp, window, quiet hours, `acceptQuietShift` not restated = as before). `schedule: { mode: 'now' }` sends it immediately (response `status: 'sent'`).
Only the **creator** may edit (anyone else, the super admin included: 404 `COMM.ANNOUNCEMENT_NOT_FOUND`). Not scheduled any more (already fired, cancelled, skipped): 409 `COMM.ANNOUNCEMENT_NOT_SCHEDULED`
(`error.detail.status`). The write is one conditional UPDATE (`status = 'scheduled' AND send_at > now()`), so it cannot race the worker. Legal-gated like create. Audit `announcement.schedule_updated` (before / after).

## POST /announcements/:id/cancel  -> 201 Campaign (`status: 'cancelled'`, `schedule.cancelledAt`, `schedule.cancelledBy`)
Nothing is ever sent. The creator, or the super admin for anyone's campaign; everyone else 404. Already fired / cancelled / skipped: 409 `COMM.ANNOUNCEMENT_NOT_SCHEDULED`. Not legal-gated (it only stops a delivery). Audit `announcement.schedule_cancelled`.

## Lists
`GET /announcements?status=scheduled|sending|sent|cancelled|skipped` (bad value 400 `COMM.ANNOUNCEMENT_MESSAGE_INVALID`); ordering and cursor unchanged (newest created first).
`GET /announcements/log` entries carry `status` (the five values above) and `sendAt` (ISO for a scheduled campaign, else null). Visibility is unchanged (own / department / org).

## How it fires (worker)
The worker ticks every 30 s (`ANNOUNCEMENT_SCHEDULE_MS`). One conditional `UPDATE ... SET status = 'sending' WHERE status = 'scheduled' AND send_at <= now ... FOR UPDATE SKIP LOCKED RETURNING`
claims each due campaign, so it fires exactly once however many ticks / workers run; items have dedupe keys `announcement:<campaign>:<recipient>`. A campaign left `sending` by a crash
(lease 5 minutes) is claimed again and finished. Then:
- **The audience is resolved at FIRE time**, under the creator's CURRENT scope and clamp (the estimate at save time is informational). A supervisor who lost students sends only to the families she supervises then;
  an inactive creator, a creator who lost the right to send, an empty audience, or every family at the rate limit sends nothing and the campaign ends `status: 'skipped'` (audit `announcement.skipped`, `after.reason` = `creator_inactive | creator_out_of_scope | audience_empty | rate_limited`).
- **The per-family limit** (supervisors, 3 per rolling 24 h) is checked at fire time. Scheduled campaigns that have not fired yet do not count toward it.
- Each recipient is emitted with their own `scheduledAt` (the Center entry and the push go then): mode `at` = the moment; mode `local` = the chosen date and time in their zone (unknown = Africa/Cairo), DST-safe (Intl, no fixed offsets).
- **Late firing (decision):** if a recipient's moment has already passed when the campaign fires (worker down, late tick, a family whose zone changed to an earlier one), they get it **immediately**, unless "now" is inside 00:00-07:59 for them, then at 08:00 local.
- Finishes `status: 'sent'` (`counts.targeted` = the real number), audit `announcement.sent` with `after.scheduled: true, mode, fallbackToCairo, quietShifted, firedLate`.
- After it fires, edit / cancel are 409 even if some far-zone recipients' items are still waiting for their own later instant (a local-mode campaign fires at its earliest zone).

## Statuses
`scheduled` (waiting, editable, cancellable) -> `sending` (claimed, seconds) -> `sent`; `scheduled` -> `cancelled`; `sending` -> `skipped`. Existing campaigns are `sending` / `sent` only.
