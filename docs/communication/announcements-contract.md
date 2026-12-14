# Announcements (Notifications center, phase 1): API contract

Base: Admin Web API, same auth as `/stories`. All bodies JSON. The client never sends an actor id or a recipient.

## Who may do what (decided server-side on every route, `AuthorizationService.announcementSendScope` / `announcementReadScope`)

| Caller | Send (facts, estimate, test, create) | Read (list, one, log, log/senders) |
|---|---|---|
| Super admin | yes, scope `org` (whole organization, unchanged) | all senders (`scope: "org"`) |
| **Supervisor**: any active staff member with at least one learner in `chat.learner_supervision` (`supervisor_id`), whatever their staff role | yes, scope `supervisor` (see below) | her own sends only (`scope: "own"`) |
| Department manager (`chat.department.manager_id`) | **no** (403 `COMM.ANNOUNCEMENT_FORBIDDEN`) | the sends of the supervisors in HIS department only (`scope: "department"`) |
| Backup supervisor, supervisor-less admin/coverage, teacher, parent, finance/technical/academic | no (403) | no (403) |
| No token | 401 | 401 |

`@Requires('stories.publish')` is only the staff permission layer in front (every family-facing staff role holds it, so no supervisor
is locked out; no new permission key). Role never decides: a supervisor is a fact read from the database.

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
Same shape as `GET /stories/audience/facts` (countries, plans, child counts available) so the builder can offer real values, plus `scope: 'org' | 'supervisor'`.
Super admin only (phase 2): `payTypes: { shift: number, hourly: number, unknown: number }`, COUNTS of the active teachers by their current pay type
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
super admin all; department manager only campaigns created by staff of his department; supervisor only her own. A campaign outside the scope is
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
`assigned_families` is now `chat.learner_supervision` (it still read the legacy `chat.family.owner_id`). Super admin, managers and every non-supervisor keep today's behaviour.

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
  status: 'sending' | 'sent',
  counts: { targeted, pushScheduled, pushSent, pushDelivered /* provider accepted */, pushFailed, inboxCreated, read } }
```
`pushSent/pushDelivered/pushFailed` are derived from `chat.notification` delivery rows linked to the campaign's items.
"Delivered" means the push provider accepted it; opened/tapped are phase 6.

# Phase 2 (Notifications center): saved segments, templates, teachers pay-type filter, recipients list

Same auth as above (every route `@Requires('stories.publish')` in front, decided in the service). Every caller who may SEND may use the saved lists:
the super admin and a supervisor. Everyone else: 403 `COMM.ANNOUNCEMENT_FORBIDDEN`; no token 401. A body never carries a recipient, an actor, a count or a category.
Announcement category only; nothing here ever emits anything (saving is not sending) and nothing is marketing.

## Visibility rule (saved segments and templates alike)
| Caller | Sees / changes | `scope` on the item |
|---|---|---|
| Super admin | the organization's SHARED list (what any super admin of the organization saved) | `org` |
| Supervisor | ONLY her own list; private, never visible to the super admin, her department manager, her backup or another supervisor | `own` |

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
The sent campaign stores the audience with `payType`, so `GET /announcements`, `/:id` and `/log` show it. A supervisor, manager, teacher, parent or any other caller can never use it (403).

## POST /announcements/audience/recipients  (super admin only)
Body `{ audience, limit?, cursor? }` (`limit` 1..200, default 50; `cursor` = the previous `nextCursor`) -> 201 (a POST, like estimate)
```
{ total: number, nextCursor: string | null,
  entries: [{ id, name, kind: 'teacher' | 'contact' }] }     // sorted by name then id
```
Who the audience reaches NOW (the same resolution as a send, before device / opt-out), names and kind only: no pay type, no pay figure, no phone or email, no per-person delivery state.
Works for any audience (teachers filter, families, everyone). Supervisor: 403 `ANNOUNCEMENT_SCOPE_FORBIDDEN`; any other non-sender: 403 `ANNOUNCEMENT_FORBIDDEN`; bad cursor 400 `ANNOUNCEMENT_MESSAGE_INVALID`.
Uses `payType` -> one `announcement.paytype_read` audit row per request.

## Status codes at a glance
POST estimate / recipients / segments / templates / announcements / test: 201. GET: 200. PATCH: 200. DELETE: 200 `{ deleted: true }`.
